import { Inject, Injectable } from '@nestjs/common';
import {
  AUDIT_RECORDER,
  AuditAction,
  AuditRecorder,
  AuthenticatedActor,
  CandidateStatus,
  ConflictException,
  generateId,
  PaginatedResult,
  ResourceNotFoundException,
} from '@rap/shared';
import { Candidate } from './domain/candidate.entity';
import { CANDIDATE_REPOSITORY, CandidateRepository } from './domain/candidate.repository';
import { CreateCandidateDto } from './dto/create-candidate.dto';
import { DedupCheckDto, UpdateCandidateDto, UpdateConsentDto } from './dto/update-candidate.dto';
import { ListCandidatesQueryDto } from './dto/list-candidates.query.dto';
import {
  CandidateSensitiveView,
  CandidateView,
  toCandidateSensitiveView,
  toCandidateView,
} from './dto/candidate.response';

/**
 * Candidate application service (RAP §5E). Owns profile CRUD, consent, and
 * dedup. Read/update/export emit audit events; sensitive fields are only
 * revealed to callers holding candidate:read_sensitive. AI matching is delegated
 * to the AI boundary (Phase 6) — never decided here.
 */
@Injectable()
export class CandidateService {
  constructor(
    @Inject(CANDIDATE_REPOSITORY) private readonly repo: CandidateRepository,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
  ) {}

  async create(dto: CreateCandidateDto, actor?: AuthenticatedActor): Promise<CandidateSensitiveView> {
    if (await this.repo.findByEmail(dto.email)) {
      throw new ConflictException(`A candidate with email '${dto.email}' already exists.`);
    }
    const now = new Date().toISOString();
    const candidate: Candidate = {
      id: generateId(),
      firstName: dto.firstName,
      lastName: dto.lastName,
      email: dto.email.trim().toLowerCase(),
      phone: dto.phone ?? null,
      headline: dto.headline ?? null,
      location: dto.location ?? null,
      timeZone: dto.timeZone ?? null,
      avatarUrl: null,
      status: CandidateStatus.NEW,
      matchScore: null,
      experienceYears: dto.experienceYears ?? null,
      skills: dto.skills ?? [],
      workAuthorization: dto.workAuthorization ?? null,
      workAuthExpiry: null,
      noticePeriodDays: dto.noticePeriodDays ?? null,
      source: dto.source ?? null,
      linkedin: dto.linkedin ?? null,
      // Provenance is written by sourcing ingestion only, never by a client.
      sourceUrl: null,
      sourcedAt: null,
      provenance: [],
      requirementId: dto.requirementId ?? null,
      onProject: false,
      lastProjectEndDate: null,
      relocation: dto.relocation ?? false,
      travelPercent: dto.travelPercent ?? null,
      references: [],
      resumeCleaned: false,
      vendorId: null,
      ssnLast4: null,
      consentGiven: false,
      communicationPreferences: { email: true, sms: false },
      ownerId: actor?.id ?? null,
      createdAt: now,
      updatedAt: now,
    };
    const created = await this.repo.create(candidate);
    return toCandidateSensitiveView(created);
  }

  async list(query: ListCandidatesQueryDto): Promise<PaginatedResult<CandidateView>> {
    const result = await this.repo.list({
      page: query.page,
      pageSize: query.pageSize,
      search: query.search,
      status: query.status,
      workAuthorization: query.workAuthorization,
      source: query.source,
      skill: query.skill,
      minExperienceYears: query.minExperienceYears,
      sortBy: query.sortBy,
      sortOrder: query.sortOrder,
    });
    return { ...result, items: result.items.map(toCandidateView) };
  }

  async getById(
    id: string,
    canReadSensitive: boolean,
    actor?: AuthenticatedActor,
  ): Promise<CandidateView | CandidateSensitiveView> {
    const candidate = await this.getEntityOrThrow(id);
    await this.audit.record({
      action: AuditAction.CANDIDATE_READ,
      actorId: actor?.id ?? null,
      targetType: 'Candidate',
      targetId: id,
      metadata: { sensitive: canReadSensitive },
    });
    return canReadSensitive ? toCandidateSensitiveView(candidate) : toCandidateView(candidate);
  }

  /** Domain entity accessor for other services (pipeline/compliance). */
  async getEntity(id: string): Promise<Candidate> {
    return this.getEntityOrThrow(id);
  }

  /** Resolve a candidate by email — used to link a CANDIDATE user to their record. */
  async findEntityByEmail(email: string): Promise<Candidate | null> {
    return this.repo.findByEmail(email);
  }

  async updateEntity(id: string, patch: Partial<Candidate>, actor?: AuthenticatedActor): Promise<Candidate> {
    const updated = await this.repo.update(id, patch);
    if (!updated) throw new ResourceNotFoundException('Candidate', id);
    await this.audit.record({
      action: AuditAction.CANDIDATE_UPDATED,
      actorId: actor?.id ?? null,
      targetType: 'Candidate',
      targetId: id,
    });
    return updated;
  }

  /** Candidate status histogram for analytics dashboards. */
  async statusCounts(): Promise<Record<string, number>> {
    const all = await this.repo.list({ page: 1, pageSize: 1000 });
    const counts: Record<string, number> = {};
    for (const c of all.items) counts[c.status] = (counts[c.status] ?? 0) + 1;
    return counts;
  }

  /** Most-recently updated candidates (for dashboard activity feeds). */
  async recent(limit: number): Promise<Candidate[]> {
    const all = await this.repo.list({ page: 1, pageSize: limit, sortBy: 'updatedAt', sortOrder: 'desc' });
    return all.items;
  }

  async update(id: string, dto: UpdateCandidateDto, actor?: AuthenticatedActor): Promise<CandidateSensitiveView> {
    await this.getEntityOrThrow(id);
    const updated = await this.repo.update(id, { ...dto });
    if (!updated) throw new ResourceNotFoundException('Candidate', id);
    await this.audit.record({
      action: AuditAction.CANDIDATE_UPDATED,
      actorId: actor?.id ?? null,
      targetType: 'Candidate',
      targetId: id,
    });
    return toCandidateSensitiveView(updated);
  }

  async updateConsent(id: string, dto: UpdateConsentDto): Promise<CandidateSensitiveView> {
    const candidate = await this.getEntityOrThrow(id);
    const updated = await this.repo.update(id, {
      consentGiven: dto.consentGiven ?? candidate.consentGiven,
      communicationPreferences: {
        email: dto.email ?? candidate.communicationPreferences.email,
        sms: dto.sms ?? candidate.communicationPreferences.sms,
      },
    });
    if (!updated) throw new ResourceNotFoundException('Candidate', id);
    return toCandidateSensitiveView(updated);
  }

  /** Deduplication check (RAP §5F / §8). Deterministic; no AI needed. */
  async dedupCheck(dto: DedupCheckDto): Promise<{ duplicate: boolean; matches: CandidateView[] }> {
    const matches: Candidate[] = [];
    if (dto.email) {
      const byEmail = await this.repo.findByEmail(dto.email);
      if (byEmail) matches.push(byEmail);
    }
    if (dto.name || dto.phone) {
      const all = await this.repo.list({ page: 1, pageSize: 100, search: dto.name });
      for (const c of all.items) {
        if (dto.phone && c.phone && c.phone.replace(/\D/g, '') === dto.phone.replace(/\D/g, '')) {
          if (!matches.find((m) => m.id === c.id)) matches.push(c);
        } else if (dto.name && !matches.find((m) => m.id === c.id)) {
          matches.push(c);
        }
      }
    }
    return { duplicate: matches.length > 0, matches: matches.map(toCandidateView) };
  }

  // ---- Requirement-scoped operations (recruiter workflow v2) ----

  async listForRequirement(
    requirementId: string,
    query: ListCandidatesQueryDto,
  ): Promise<PaginatedResult<CandidateView>> {
    const result = await this.repo.list({
      page: query.page,
      pageSize: query.pageSize,
      search: query.search,
      status: query.status,
      workAuthorization: query.workAuthorization,
      source: query.source,
      skill: query.skill,
      minExperienceYears: query.minExperienceYears,
      requirementId,
      // A requirement's candidate list is a shortlist: best match first.
      sortBy: query.sortBy ?? 'matchScore',
      sortOrder: query.sortOrder,
    });
    return { ...result, items: result.items.map(toCandidateView) };
  }

  /**
   * Create (or dedup-merge) a candidate within a requirement (business rule §11).
   * If the same person already exists for that requirement, the existing row is
   * updated and returned instead of inserting a duplicate.
   */
  async createForRequirement(
    requirementId: string,
    dto: CreateCandidateDto,
    actor?: AuthenticatedActor,
  ): Promise<{ candidate: CandidateSensitiveView; deduped: boolean }> {
    const existing = await this.repo.findDuplicateInRequirement(requirementId, {
      email: dto.email,
      phone: dto.phone ?? null,
      linkedin: dto.linkedin ?? null,
    });
    if (existing) {
      const updated = await this.repo.update(existing.id, {
        headline: dto.headline ?? existing.headline,
        skills: dto.skills ?? existing.skills,
        linkedin: dto.linkedin ?? existing.linkedin,
      });
      return { candidate: toCandidateSensitiveView(updated ?? existing), deduped: true };
    }
    const created = await this.create({ ...dto, requirementId }, actor);
    return { candidate: created, deduped: false };
  }

  async getInRequirement(
    requirementId: string,
    candidateId: string,
    canReadSensitive: boolean,
    actor?: AuthenticatedActor,
  ): Promise<CandidateView | CandidateSensitiveView> {
    const candidate = await this.getEntityOrThrow(candidateId);
    if (candidate.requirementId !== requirementId) {
      throw new ResourceNotFoundException('Candidate', candidateId);
    }
    await this.audit.record({
      action: AuditAction.CANDIDATE_READ,
      actorId: actor?.id ?? null,
      targetType: 'Candidate',
      targetId: candidateId,
      metadata: { requirementId, sensitive: canReadSensitive },
    });
    return canReadSensitive ? toCandidateSensitiveView(candidate) : toCandidateView(candidate);
  }

  async updateInRequirement(
    requirementId: string,
    candidateId: string,
    dto: UpdateCandidateDto,
    actor?: AuthenticatedActor,
  ): Promise<CandidateSensitiveView> {
    const candidate = await this.getEntityOrThrow(candidateId);
    if (candidate.requirementId !== requirementId) {
      throw new ResourceNotFoundException('Candidate', candidateId);
    }
    return this.update(candidateId, dto, actor);
  }

  async removeFromRequirement(requirementId: string, candidateId: string): Promise<void> {
    const candidate = await this.getEntityOrThrow(candidateId);
    if (candidate.requirementId !== requirementId) {
      throw new ResourceNotFoundException('Candidate', candidateId);
    }
    await this.repo.delete(candidateId);
  }

  private async getEntityOrThrow(id: string): Promise<Candidate> {
    const candidate = await this.repo.findById(id);
    if (!candidate) throw new ResourceNotFoundException('Candidate', id);
    return candidate;
  }
}
