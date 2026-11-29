import { Inject, Injectable } from '@nestjs/common';
import { CANDIDATE_REPOSITORY } from '@rap/candidate';
import type { Candidate, CandidateRepository } from '@rap/candidate';
import { RequirementService } from '@rap/employer';
import type { CandidateContext } from '@rap/integrations';

/**
 * The talent pool: every person RAP has found, across all requirements.
 *
 * Candidates are stored per requirement (one row per person per requirement,
 * each with its own match score). The pool folds those rows into one entry per
 * person, so the same developer sourced for two roles appears once with both
 * matches, and so a new requirement can rank people RAP already knows before
 * searching outside ("rediscovery").
 */

const PLACEHOLDER_DOMAIN = '@sourced.local';
/** Upper bound on rows read for the pool; RAP is single-team scale today. */
const MAX_ROWS = 5000;
/** People sent to the AI service as the internal pool for one sourcing run. */
const MAX_POOL_CONTEXTS = 300;

export interface TalentPoolMatch {
  candidateId: string;
  requirementId: string;
  reference: string;
  title: string;
  matchScore: number | null;
  status: string;
}

export interface TalentPoolPerson {
  /** Stable identity: real email, else source URL, else LinkedIn, else row id. */
  key: string;
  /** The row with the best match score; used for links and actions. */
  candidateId: string;
  candidateIds: string[];
  firstName: string;
  lastName: string;
  email: string | null;
  headline: string | null;
  location: string | null;
  skills: string[];
  sources: string[];
  sourceUrl: string | null;
  lastFoundAt: string;
  matches: TalentPoolMatch[];
}

function realEmail(candidate: Candidate): string | null {
  const email = candidate.email?.trim().toLowerCase();
  return email && !email.endsWith(PLACEHOLDER_DOMAIN) ? email : null;
}

function normaliseUrl(url: string): string {
  return url.trim().toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/\/+$/, '');
}

export function identityKey(candidate: Candidate): string {
  const email = realEmail(candidate);
  if (email) return `email:${email}`;
  if (candidate.sourceUrl) return `url:${normaliseUrl(candidate.sourceUrl)}`;
  if (candidate.linkedin) return `linkedin:${normaliseUrl(candidate.linkedin)}`;
  return `row:${candidate.id}`;
}

/** `REQ-2026-0011` -> `RQ-26-0000011`, as the UI shows it. */
function publicReqId(reference: string): string {
  const match = /^REQ-(\d{4})-(\d+)$/i.exec(reference);
  return match ? `RQ-${match[1]!.slice(-2)}-${match[2]!.padStart(7, '0')}` : reference;
}

@Injectable()
export class TalentPoolService {
  constructor(
    @Inject(CANDIDATE_REPOSITORY) private readonly candidates: CandidateRepository,
    private readonly requirements: RequirementService,
  ) {}

  /** Everyone in the pool, most recently found first, optionally filtered. */
  async list(search?: string): Promise<TalentPoolPerson[]> {
    const groups = this.group(await this.rows());
    const titles = await this.requirementTitles(groups);
    const people = [...groups.entries()].map(([key, rows]) => this.toPerson(key, rows, titles));

    const term = search?.trim().toLowerCase();
    const filtered = term
      ? people.filter((p) =>
          [p.firstName, p.lastName, p.email, p.headline, p.location, ...p.skills]
            .filter(Boolean)
            .some((v) => String(v).toLowerCase().includes(term)),
        )
      : people;
    return filtered.sort((a, b) => b.lastFoundAt.localeCompare(a.lastFoundAt));
  }

  /**
   * People to rank for a requirement before searching outside: everyone in the
   * pool who is not already attached to it. With `candidateIds`, only the
   * people those rows belong to (the talent pool's "Add to requirement").
   */
  async contextsFor(requirementId: string, candidateIds?: readonly string[]): Promise<CandidateContext[]> {
    const groups = this.group(await this.rows());
    const wanted = candidateIds?.length ? new Set(candidateIds) : null;
    const contexts: CandidateContext[] = [];

    for (const rows of groups.values()) {
      if (rows.some((r) => r.requirementId === requirementId)) continue;
      if (wanted && !rows.some((r) => wanted.has(r.id))) continue;
      const best = this.best(rows);
      contexts.push({
        id: best.id,
        fullName: [best.firstName, best.lastName].filter(Boolean).join(' ').trim() || undefined,
        email: realEmail(best) ?? undefined,
        phone: best.phone ?? undefined,
        location: best.location ?? undefined,
        headline: best.headline ?? undefined,
        totalExperienceYears: best.experienceYears,
        skills: this.skills(rows),
        originalSource: best.source ?? undefined,
        sourceUrl: best.sourceUrl ?? undefined,
      });
      if (contexts.length >= MAX_POOL_CONTEXTS) break;
    }
    return contexts;
  }

  private async rows(): Promise<Candidate[]> {
    const page = await this.candidates.list({ page: 1, pageSize: MAX_ROWS, sortBy: 'updatedAt', sortOrder: 'desc' });
    return page.items;
  }

  private group(rows: Candidate[]): Map<string, Candidate[]> {
    const groups = new Map<string, Candidate[]>();
    for (const row of rows) {
      const key = identityKey(row);
      groups.set(key, [...(groups.get(key) ?? []), row]);
    }
    return groups;
  }

  private best(rows: Candidate[]): Candidate {
    return [...rows].sort(
      (a, b) => (b.matchScore ?? -1) - (a.matchScore ?? -1) || b.updatedAt.localeCompare(a.updatedAt),
    )[0]!;
  }

  private skills(rows: Candidate[]): string[] {
    const seen = new Map<string, string>();
    for (const row of rows) for (const skill of row.skills ?? []) {
      const k = skill.toLowerCase();
      if (!seen.has(k)) seen.set(k, skill);
    }
    return [...seen.values()].slice(0, 12);
  }

  private async requirementTitles(groups: Map<string, Candidate[]>) {
    const ids = new Set<string>();
    for (const rows of groups.values()) for (const r of rows) if (r.requirementId) ids.add(r.requirementId);
    const titles = new Map<string, { reference: string; title: string }>();
    for (const id of ids) {
      const requirement = await this.requirements.getEntity(id).catch(() => null);
      if (requirement) titles.set(id, { reference: publicReqId(requirement.reference), title: requirement.title });
    }
    return titles;
  }

  private toPerson(
    key: string,
    rows: Candidate[],
    titles: Map<string, { reference: string; title: string }>,
  ): TalentPoolPerson {
    const best = this.best(rows);
    const matches: TalentPoolMatch[] = rows
      .filter((r) => r.requirementId && titles.has(r.requirementId))
      .map((r) => ({
        candidateId: r.id,
        requirementId: r.requirementId!,
        reference: titles.get(r.requirementId!)!.reference,
        title: titles.get(r.requirementId!)!.title,
        matchScore: r.matchScore,
        status: r.status,
      }))
      .sort((a, b) => (b.matchScore ?? -1) - (a.matchScore ?? -1));

    return {
      key,
      candidateId: best.id,
      candidateIds: rows.map((r) => r.id),
      firstName: best.firstName,
      lastName: best.lastName,
      email: realEmail(best),
      headline: best.headline,
      location: best.location,
      skills: this.skills(rows),
      sources: [...new Set(rows.map((r) => r.source).filter((s): s is NonNullable<typeof s> => Boolean(s)))],
      sourceUrl: best.sourceUrl,
      lastFoundAt: rows.map((r) => r.sourcedAt ?? r.createdAt).sort().at(-1)!,
      matches,
    };
  }
}
