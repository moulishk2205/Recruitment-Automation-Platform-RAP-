import { Inject, Injectable } from '@nestjs/common';
import { RequirementService } from '@rap/employer';
import { AuthenticatedActor, PaginatedResult, PipelineStage } from '@rap/shared';
import { PipelineService } from '../pipeline/pipeline.service';
import {
  RECRUITER_PROFILE_REPOSITORY,
  RecruiterProfile,
  RecruiterProfileRepository,
} from './recruiter-profile.entity';
import { MyRequirementsQueryDto, UpdateRecruiterProfileDto } from './recruiter.dto';

/** Recruiter self-service application service (RAP §5C /recruiters). */
@Injectable()
export class RecruiterService {
  constructor(
    @Inject(RECRUITER_PROFILE_REPOSITORY) private readonly profiles: RecruiterProfileRepository,
    private readonly requirements: RequirementService,
    private readonly pipeline: PipelineService,
  ) {}

  async getMyProfile(actor: AuthenticatedActor): Promise<RecruiterProfile> {
    const existing = await this.profiles.findByUserId(actor.id);
    if (existing) return existing;
    // Synthesize a default profile on first access.
    const now = new Date().toISOString();
    return this.profiles.upsert({
      id: `rp-${actor.id}`,
      userId: actor.id,
      displayName: actor.email?.split('@')[0] ?? actor.id,
      email: actor.email ?? '',
      phone: null,
      timeZone: null,
      specializations: [],
      weeklyTarget: 10,
      createdAt: now,
      updatedAt: now,
    });
  }

  async updateMyProfile(actor: AuthenticatedActor, dto: UpdateRecruiterProfileDto): Promise<RecruiterProfile> {
    const current = await this.getMyProfile(actor);
    return this.profiles.upsert({
      ...current,
      displayName: dto.displayName ?? current.displayName,
      phone: dto.phone ?? current.phone,
      timeZone: dto.timeZone ?? current.timeZone,
      specializations: dto.specializations ?? current.specializations,
      weeklyTarget: dto.weeklyTarget ?? current.weeklyTarget,
      updatedAt: new Date().toISOString(),
    });
  }

  myRequirements(actor: AuthenticatedActor, query: MyRequirementsQueryDto): Promise<PaginatedResult<unknown>> {
    return this.requirements.list({
      page: query.page,
      pageSize: query.pageSize,
      search: query.search,
      status: query.status,
      assignedRecruiterId: actor.id,
      sortBy: query.sortBy,
      sortOrder: query.sortOrder,
    });
  }

  async dashboard(actor: AuthenticatedActor) {
    const assigned = await this.requirements.list({
      page: 1,
      pageSize: 1000,
      assignedRecruiterId: actor.id,
    });
    const byReqStatus: Record<string, number> = {};
    for (const r of assigned.items as Array<{ domainStatus: string }>) {
      byReqStatus[r.domainStatus] = (byReqStatus[r.domainStatus] ?? 0) + 1;
    }
    const stageCounts = await this.pipeline.stageCounts({ recruiterId: actor.id });
    return {
      requirements: { total: assigned.total, byStatus: byReqStatus },
      pipeline: { total: Object.values(stageCounts).reduce((a, b) => a + b, 0), byStage: stageCounts },
    };
  }

  async performance(actor: AuthenticatedActor) {
    const stageCounts = await this.pipeline.stageCounts({ recruiterId: actor.id });
    const profile = await this.getMyProfile(actor);
    const submissions =
      (stageCounts[PipelineStage.SUBMITTED] ?? 0) + (stageCounts[PipelineStage.CLIENT_REVIEW] ?? 0);
    const interviews =
      (stageCounts[PipelineStage.INTERVIEW_SCHEDULED] ?? 0) +
      (stageCounts[PipelineStage.INTERVIEW_COMPLETED] ?? 0);
    const placements = stageCounts[PipelineStage.PLACED] ?? 0;
    return {
      weeklyTarget: profile.weeklyTarget,
      submissions,
      interviews,
      placements,
      submissionToInterviewRate: submissions > 0 ? Math.round((interviews / submissions) * 100) : 0,
      interviewToPlacementRate: interviews > 0 ? Math.round((placements / interviews) * 100) : 0,
    };
  }
}
