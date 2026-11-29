import { Inject, Injectable } from '@nestjs/common';
import { AuthenticatedActor, generateId } from '@rap/shared';
import { RequirementService } from '../requirements/requirement.service';
import { EmployerProfile } from './employer-profile.entity';
import {
  EMPLOYER_PROFILE_REPOSITORY,
  EmployerProfileRepository,
} from './employer-profile.repository';
import { UpdateEmployerProfileDto } from './employer.dto';

interface EmployerPrincipal extends AuthenticatedActor {
  organizationId?: string | null;
  email?: string;
}

/**
 * Employer/client profile + client-facing dashboard (RAP §5D). Requirement
 * metrics are sourced from RequirementService (same domain, no cycle).
 */
@Injectable()
export class EmployerService {
  constructor(
    @Inject(EMPLOYER_PROFILE_REPOSITORY) private readonly repo: EmployerProfileRepository,
    private readonly requirements: RequirementService,
  ) {}

  async getMyProfile(user: EmployerPrincipal): Promise<EmployerProfile> {
    const existing = await this.repo.findByUserId(user.id);
    if (existing) return existing;
    // Return a default profile derived from the user until they save one.
    const now = new Date().toISOString();
    return {
      id: generateId(),
      userId: user.id,
      organizationId: user.organizationId ?? user.id,
      companyName: '',
      website: null,
      industry: null,
      location: null,
      about: null,
      primaryContactName: null,
      contactEmail: user.email ?? null,
      contactPhone: null,
      logoUrl: null,
      createdAt: now,
      updatedAt: now,
    };
  }

  async updateMyProfile(user: EmployerPrincipal, dto: UpdateEmployerProfileDto): Promise<EmployerProfile> {
    const current = await this.getMyProfile(user);
    const merged: EmployerProfile = {
      ...current,
      ...dto,
      userId: user.id,
      organizationId: current.organizationId,
      updatedAt: new Date().toISOString(),
    };
    return this.repo.upsert(merged);
  }

  async dashboard(user: EmployerPrincipal): Promise<{
    organizationId: string;
    requirements: Awaited<ReturnType<RequirementService['metricsForEmployer']>>;
  }> {
    const profile = await this.getMyProfile(user);
    const organizationId = profile.organizationId;
    const requirements = await this.requirements.metricsForEmployer(organizationId);
    return { organizationId, requirements };
  }
}
