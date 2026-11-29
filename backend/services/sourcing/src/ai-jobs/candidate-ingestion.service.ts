import { Inject, Injectable, Logger } from '@nestjs/common';
import { createHash } from 'node:crypto';
import {
  CANDIDATE_REPOSITORY,
  Candidate,
  CandidateIdentityKeys,
  CandidateProvenanceEntry,
  CandidateRepository,
} from '@rap/candidate';
import {
  CandidateSource,
  CandidateStatus,
  ProvenanceMethod,
  WorkAuthorization,
  generateId,
} from '@rap/shared';

/** One `provenance[]` entry as the AI service reports it. Read defensively. */
export interface RankedCandidateProvenancePayload {
  source?: string | null;
  sourceCandidateId?: string | number | null;
  sourceUrl?: string | null;
  retrievedAt?: string | null;
  method?: string | null;
  evidence?: string | null;
}

/**
 * One ranked candidate as the AI service reports it in `AiJob.output`.
 *
 * Every field is optional and read defensively: the agents service's
 * `_serialise_orchestration` has grown over time, so an older job's stored
 * output is leaner than a current one and must still ingest.
 */
export interface RankedCandidatePayload {
  rank?: number;
  /** The real name, or null. Never a handle or an invented name. */
  fullName?: string | null;
  email?: string | null;
  phone?: string | null;
  /** LinkedIn URL as the agents now send it; `profileUrl` is the older name. */
  linkedin?: string | null;
  profileUrl?: string | null;
  location?: string | null;
  totalExperience?: number | null;
  experienceYears?: number | null;
  skills?: string[];
  finalScore?: number;
  matchScore?: number;
  complianceScore?: number;
  recommendation?: string | null;
  matchedSkills?: string[];
  missingSkills?: string[];
  compliancePassed?: boolean | null;
  /** Primary source identifier (the first provenance entry). */
  source?: string | null;
  /** Id on that platform: HN comment id, GitHub login, file sha256[:16]. */
  sourceCandidateId?: string | null;
  /** Exact page the person was found on; null for files. */
  sourceUrl?: string | null;
  /** ISO-8601 UTC, when RAP retrieved it. */
  sourcedAt?: string | null;
  /** Platform username (HN user / GitHub login); display fallback for a missing name. */
  handle?: string | null;
  github?: string | null;
  /** One entry per contributing source after the AI service's cross-source dedupe. */
  provenance?: RankedCandidateProvenancePayload[] | null;
  headline?: string | null;
  currentCompany?: string | null;
  currentDesignation?: string | null;
  workAuthorization?: string | null;
  noticePeriod?: string | null;
}

export interface IngestionOutcome {
  created: number;
  updated: number;
  skippedSynthetic: number;
  skippedUnusable: number;
  /** Rows lost to a mapping/persistence error; the rest of the batch survives. */
  failed: number;
}

type SourceId = { source: string; sourceCandidateId: string };

/**
 * Persists candidates produced by an AI sourcing run.
 *
 * Without this the run's results lived only inside `AiJob.output`: the recruiter
 * saw a count, but the candidate table stayed empty and nothing could be opened,
 * shortlisted or contacted. This is the step that turns a sourcing result into
 * records the rest of RAP can work with.
 *
 * Deliberately NOT `CandidateService.create`: that enforces a globally unique
 * email, which is wrong for sourcing — many sourced profiles carry no email at
 * all, and the same person legitimately appears under several requirements.
 * Deduplication here is by strong identifier **within the requirement** — email,
 * phone, LinkedIn URL, the page the person was found on (`sourceUrl`) and their
 * id on a source (`source` + `sourceCandidateId`) — via
 * `findDuplicateInRequirement` (business rule §11). Re-running sourcing on a
 * requirement therefore refreshes the existing people rather than creating a
 * second copy of each, and a person found again on a new source gains that
 * source in `provenance` instead of a second row.
 *
 * Synthetic candidates are **not persisted**. The agents service no longer has a
 * mock provider, but a row labelled `MOCK` or carrying a reserved example address
 * is still refused here as a backstop: fabricated people must never reach
 * recruiters or analytics.
 */
@Injectable()
export class CandidateIngestionService {
  private readonly logger = new Logger(CandidateIngestionService.name);

  /** Provenance values that identify non-real candidates. */
  private static readonly SYNTHETIC_SOURCES = new Set(['MOCK']);

  constructor(@Inject(CANDIDATE_REPOSITORY) private readonly candidates: CandidateRepository) {}

  async ingest(
    requirementId: string,
    payload: RankedCandidatePayload[],
    ownerId?: string | null,
  ): Promise<IngestionOutcome> {
    const outcome: IngestionOutcome = {
      created: 0,
      updated: 0,
      skippedSynthetic: 0,
      skippedUnusable: 0,
      failed: 0,
    };

    for (const row of payload ?? []) {
      try {
        if (this.isSynthetic(row)) {
          outcome.skippedSynthetic += 1;
          continue;
        }

        const now = new Date().toISOString();
        const name = this.splitName(row.fullName);
        const handle = this.text(row.handle);
        // Never invent a name: with no real name the platform handle is shown
        // as-is, and is replaced once a source reports the real name.
        const firstName = name.firstName || handle || '';
        const lastName = name.firstName ? name.lastName : '';
        const realEmail = row.email?.trim().toLowerCase() || null;
        // Only a linkedin.com URL may land in `linkedin`; an HN or GitHub page in
        // that column would be shown to recruiters as the person's LinkedIn.
        const linkedin = this.linkedInUrl(row.linkedin) ?? this.linkedInUrl(row.profileUrl);
        const phone = row.phone ?? null;

        const provenance = this.provenance(row, now);
        const primaryId = this.primaryId(row, provenance);
        const sourceUrl = this.text(row.sourceUrl) ?? provenance[0]?.sourceUrl ?? null;
        const sourcedAt =
          this.isoOrNull(row.sourcedAt) ?? this.isoOrNull(this.rawProvenance(row)[0]?.retrievedAt);
        // The column holds known sources only; the raw value stays in provenance.
        const source = this.candidateSource(row.source ?? provenance[0]?.source);

        // A candidate with no name, no handle and no email cannot be contacted
        // or merged later; storing it would only create an unreachable row.
        if (!realEmail && !firstName) {
          outcome.skippedUnusable += 1;
          continue;
        }

        /*
         * Resolve the email up front — real, else a stable synthetic — and dedup
         * on that value.
         *
         * The placeholder is derived from the requirement plus the person's
         * strongest identifier, so it is the same string on every run. A random
         * placeholder would make each re-run look like a new person and quietly
         * fill the requirement with duplicates of every contact-less profile.
         * Source ids come before the name: two different people who share a
         * name must not share a placeholder, or the email match merges them.
         */
        const email =
          realEmail ??
          this.placeholderEmail(
            requirementId,
            linkedin ??
              (primaryId ? `${primaryId.source}:${primaryId.sourceCandidateId}` : null) ??
              sourceUrl ??
              row.fullName ??
              handle ??
              '',
          );

        const existing = await this.candidates.findDuplicateInRequirement(
          requirementId,
          this.identityKeys(row, { email, phone, linkedin, sourceUrl, provenance, primaryId }),
        );

        if (existing) {
          // Refresh the scores and any field the run learned; never overwrite an
          // existing value with a blank one.
          const patch: Partial<Candidate> = {
            matchScore: this.matchScore(row) ?? existing.matchScore,
            experienceYears: row.experienceYears ?? row.totalExperience ?? existing.experienceYears,
            skills: row.skills?.length ? row.skills : existing.skills,
            headline: row.headline ?? row.currentDesignation ?? existing.headline,
            location: row.location ?? existing.location,
            linkedin: existing.linkedin ?? linkedin,
            provenance: this.mergeProvenance(existing.provenance ?? [], provenance),
            updatedAt: now,
          };

          /*
           * The primary source is where the person was first found; a later run
           * adds sources to `provenance` without repointing it. A row with no
           * provenance yet (created manually, or before provenance existed)
           * takes this run's primary — unless it already names a different
           * source, which would leave `source` and `sourceUrl` disagreeing.
           */
          const hasPrimary =
            (existing.provenance?.length ?? 0) > 0 ||
            (existing.source != null && existing.source !== source);
          if (!hasPrimary) {
            patch.source = existing.source ?? source;
            patch.sourceUrl = existing.sourceUrl ?? sourceUrl;
            patch.sourcedAt = existing.sourcedAt ?? sourcedAt;
          }

          // A single-token name is either a mononym or a handle standing in for
          // the name; a source that reports the full real name replaces it.
          if (name.firstName && name.lastName && !existing.lastName) {
            patch.firstName = name.firstName;
            patch.lastName = name.lastName;
          }

          await this.candidates.update(existing.id, patch);
          outcome.updated += 1;
          continue;
        }

        await this.candidates.create({
          id: generateId(),
          requirementId,
          firstName: firstName || 'Unknown',
          lastName,
          email,
          phone,
          headline: row.headline ?? row.currentDesignation ?? null,
          location: row.location ?? null,
          timeZone: null,
          avatarUrl: null,
          status: CandidateStatus.NEW,
          matchScore: this.matchScore(row),
          experienceYears: row.experienceYears ?? row.totalExperience ?? null,
          skills: row.skills ?? [],
          workAuthorization: this.workAuthorization(row.workAuthorization),
          workAuthExpiry: null,
          noticePeriodDays: this.noticeDays(row.noticePeriod),
          // Provenance is preserved: a recruiter must be able to see which source
          // surfaced this person, on which page, and when.
          source,
          linkedin,
          sourceUrl,
          sourcedAt,
          provenance,
          onProject: false,
          lastProjectEndDate: null,
          relocation: false,
          travelPercent: null,
          references: [],
          resumeCleaned: false,
          vendorId: null,
          ssnLast4: null,
          consentGiven: false,
          communicationPreferences: { email: true, sms: false },
          ownerId: ownerId ?? null,
          createdAt: now,
          updatedAt: now,
        });

        outcome.created += 1;
      } catch (error) {
        // One malformed candidate must not cost the recruiter the rest of the
        // shortlist. Name only the error type — the row carries candidate PII.
        outcome.failed += 1;
        this.logger.warn(
          `Skipped one sourced candidate for requirement ${requirementId}: ` +
            `${(error as Error)?.name ?? 'error'}`,
        );
      }
    }

    if (outcome.skippedSynthetic > 0) {
      this.logger.log(
        `Skipped ${outcome.skippedSynthetic} synthetic candidate(s) — they are ` +
          `never written to the candidate table.`,
      );
    }

    this.logger.log(
      `Ingested candidates for requirement ${requirementId}: ` +
        `${outcome.created} created, ${outcome.updated} updated, ` +
        `${outcome.failed} failed.`,
    );

    return outcome;
  }

  // ------------------------------------------------------------------

  private isSynthetic(row: RankedCandidatePayload): boolean {
    const sources = [row.source, ...this.rawProvenance(row).map((p) => p?.source)];
    if (sources.some((s) => s && CandidateIngestionService.SYNTHETIC_SOURCES.has(s))) {
      return true;
    }
    // Addresses on the IANA-reserved example.com / .invalid can never belong to
    // a real person.
    const email = row.email?.toLowerCase() ?? '';
    return email.endsWith('@example.com') || email.endsWith('.invalid');
  }

  private splitName(fullName?: string | null): {
    firstName: string;
    lastName: string;
  } {
    const parts = (fullName ?? '').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return { firstName: '', lastName: '' };
    if (parts.length === 1) return { firstName: parts[0], lastName: '' };
    return { firstName: parts[0], lastName: parts.slice(1).join(' ') };
  }

  /**
   * Every strong identifier this row carries.
   *
   * Besides the contact keys: the page the person was found on and each
   * source's id for them, from the row and from every provenance entry, so a
   * person found again — on the same source or on another one already merged
   * into their row — resolves to that row. A GitHub profile the person linked
   * themselves (e.g. in an HN post) is the same person as that GitHub account.
   */
  private identityKeys(
    row: RankedCandidatePayload,
    known: {
      email: string;
      phone: string | null;
      linkedin: string | null;
      sourceUrl: string | null;
      provenance: CandidateProvenanceEntry[];
      primaryId: SourceId | null;
    },
  ): CandidateIdentityKeys {
    const sourceIds: SourceId[] = known.provenance.map((p) => ({
      source: p.source,
      sourceCandidateId: p.sourceCandidateId,
    }));
    if (known.primaryId) sourceIds.push(known.primaryId);

    const sourceUrls = [known.sourceUrl, ...known.provenance.map((p) => p.sourceUrl)];
    const githubLogin = this.githubLogin(row.github);
    if (githubLogin) {
      sourceIds.push({ source: CandidateSource.GITHUB, sourceCandidateId: githubLogin });
      sourceUrls.push(`https://github.com/${githubLogin}`);
    }

    return {
      email: known.email,
      phone: known.phone,
      linkedin: known.linkedin,
      sourceUrls: [...new Set(sourceUrls.filter((u): u is string => !!u))],
      sourceIds: sourceIds.filter(
        (id, i) =>
          sourceIds.findIndex(
            (o) => o.source === id.source && o.sourceCandidateId === id.sourceCandidateId,
          ) === i,
      ),
    };
  }

  /** The row's own `source` + `sourceCandidateId`, else the first provenance entry's. */
  private primaryId(
    row: RankedCandidatePayload,
    provenance: CandidateProvenanceEntry[],
  ): SourceId | null {
    const source = this.text(row.source);
    const sourceCandidateId = this.idText(row.sourceCandidateId);
    if (source && sourceCandidateId) {
      return { source: this.candidateSource(source) ?? source, sourceCandidateId };
    }
    const first = provenance[0];
    return first ? { source: first.source, sourceCandidateId: first.sourceCandidateId } : null;
  }

  /**
   * Normalise the reported provenance entries.
   *
   * An entry needs a source, an id on it, and how it was obtained — without
   * those it identifies nothing. Known source/method values are normalised;
   * unknown ones are kept verbatim, because provenance is the raw record of
   * where a person came from even when the `source` column cannot hold it.
   * `retrievedAt` falls back to the row's `sourcedAt`, then to when the backend
   * received the result (an honest upper bound for an older payload).
   */
  private provenance(row: RankedCandidatePayload, receivedAt: string): CandidateProvenanceEntry[] {
    const entries: CandidateProvenanceEntry[] = [];
    for (const raw of this.rawProvenance(row)) {
      if (!raw || typeof raw !== 'object') continue;
      const source = this.text(raw.source);
      const sourceCandidateId = this.idText(raw.sourceCandidateId);
      const method = this.text(raw.method);
      if (!source || !sourceCandidateId || !method) continue;
      entries.push({
        source: this.candidateSource(source) ?? source,
        sourceCandidateId,
        sourceUrl: this.text(raw.sourceUrl),
        retrievedAt: this.isoOrNull(raw.retrievedAt) ?? this.isoOrNull(row.sourcedAt) ?? receivedAt,
        method: this.known(ProvenanceMethod, method) ?? method,
        evidence: this.text(raw.evidence) ?? '',
      });
    }
    return this.mergeProvenance([], entries);
  }

  /**
   * Union by `source` + `sourceCandidateId`. Existing order is kept so the
   * first-found source stays first; an entry seen again is refreshed in place
   * with the newer retrieval.
   */
  private mergeProvenance(
    existing: CandidateProvenanceEntry[],
    incoming: CandidateProvenanceEntry[],
  ): CandidateProvenanceEntry[] {
    const merged = [...existing];
    for (const entry of incoming) {
      const i = merged.findIndex(
        (p) => p.source === entry.source && p.sourceCandidateId === entry.sourceCandidateId,
      );
      if (i === -1) merged.push(entry);
      else merged[i] = entry;
    }
    return merged;
  }

  /** A known `CandidateSource`, else null (the column never holds a raw value). */
  private candidateSource(value?: string | null): CandidateSource | null {
    return this.known(CandidateSource, value);
  }

  private known<T extends string>(vocabulary: Record<string, T>, value?: string | null): T | null {
    const normalised = value?.trim().toUpperCase();
    if (!normalised) return null;
    return (Object.values(vocabulary) as string[]).includes(normalised) ? (normalised as T) : null;
  }

  /** The value as-is when its host is linkedin.com (or a subdomain), else null. */
  private linkedInUrl(value?: string | null): string | null {
    const host = this.host(value);
    return host && (host === 'linkedin.com' || host.endsWith('.linkedin.com'))
      ? value!.trim()
      : null;
  }

  /**
   * The login from a GitHub profile link (or a bare login). A repository link
   * names a project, not this person, so only `github.com/<login>` counts.
   */
  private githubLogin(value?: string | null): string | null {
    const raw = value?.trim();
    if (!raw) return null;
    const login = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
    if (login.test(raw)) return raw;
    const host = this.host(raw);
    if (host !== 'github.com' && host !== 'www.github.com') return null;
    const segments = new URL(this.withScheme(raw)).pathname.split('/').filter(Boolean);
    return segments.length === 1 && login.test(segments[0]) ? segments[0] : null;
  }

  private host(value?: string | null): string | null {
    const raw = value?.trim();
    if (!raw) return null;
    try {
      return new URL(this.withScheme(raw)).hostname.toLowerCase();
    } catch {
      return null;
    }
  }

  private withScheme(value: string): string {
    return /^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : `https://${value}`;
  }

  private rawProvenance(row: RankedCandidatePayload): RankedCandidateProvenancePayload[] {
    return Array.isArray(row.provenance) ? row.provenance : [];
  }

  private text(value: unknown): string | null {
    return typeof value === 'string' && value.trim() ? value.trim() : null;
  }

  /** Platform ids arrive as strings, but an HN item id may still be a number. */
  private idText(value: unknown): string | null {
    return typeof value === 'number' && Number.isFinite(value) ? String(value) : this.text(value);
  }

  /** Parseable timestamp -> ISO-8601 UTC; anything else -> null, never epoch. */
  private isoOrNull(value: unknown): string | null {
    const raw = this.text(value);
    if (!raw) return null;
    const time = Date.parse(raw);
    return Number.isNaN(time) ? null : new Date(time).toISOString();
  }

  /**
   * The score a recruiter sees on the candidate row.
   *
   * `finalScore` is the ranking agent's blended figure (match + compliance) and
   * is what the shortlist is ordered by, so it is the honest headline number;
   * `matchScore` is the fallback for older payloads that carried only that.
   * Clamped because a stored percentage outside 0–100 renders as a broken bar.
   */
  private matchScore(row: RankedCandidatePayload): number | null {
    const value = row.finalScore ?? row.matchScore;
    return typeof value === 'number' && Number.isFinite(value)
      ? Math.max(0, Math.min(100, Math.round(value)))
      : null;
  }

  private workAuthorization(value?: string | null): WorkAuthorization | null {
    // Stored as a string column; enum validity is enforced elsewhere.
    return value ? (value as WorkAuthorization) : null;
  }

  /** "30 Days" -> 30. Unparseable text stays null rather than becoming 0. */
  private noticeDays(value?: string | null): number | null {
    if (!value) return null;
    const match = /(\d+)/.exec(value);
    return match ? Number.parseInt(match[1], 10) : null;
  }

  /**
   * Stable, obviously-synthetic address for a profile that carries no email.
   *
   * `email` is required on `Candidate`, and inventing a plausible-looking real
   * address would be worse than an obvious placeholder: someone would eventually
   * mail it. The real person stays reachable via `linkedin` or `sourceUrl`.
   */
  private placeholderEmail(requirementId: string, key: string): string {
    const hash = createHash('sha1').update(`${requirementId}|${key}`).digest('hex').slice(0, 12);
    return `sourced-${hash}@sourced.local`;
  }
}
