import { Inject, Injectable } from '@nestjs/common';
import { RequirementService } from '@rap/employer';
import { PipelineService, SubmissionService } from '@rap/recruiter';
import { generateId, ResourceNotFoundException, SubmissionStatus } from '@rap/shared';
import { UsersService } from '../users/users.service';
import { TEAM_REPOSITORY, Team, TeamRepository } from './teams.entities';

export interface TeamView {
  id: string;
  name: string;
  managerId: string;
  managerName: string;
  memberCount: number;
  createdAt: string;
}

export interface RecruiterPerformance {
  recruiterId: string;
  recruiterName: string;
  periodFrom: string;
  periodTo: string;
  requirementsAssigned: number;
  submissions: number;
  submissionsApproved: number;
  submissionsRejected: number;
  interviews: number;
  offers: number;
  placements: number;
  approvalRate: number;
  avgTimeToSubmitHours: number | null;
}

export interface TeamMetrics {
  teamId: string;
  periodFrom: string;
  periodTo: string;
  submissions: number;
  interviews: number;
  placements: number;
  fillRate: number;
  avgTimeToFillDays: number | null;
  members: Array<{ recruiterId: string; recruiterName: string; submissions: number; placements: number }>;
}

const ALL_TIME = { from: '1970-01-01T00:00:00.000Z', to: new Date(0).toISOString() };

@Injectable()
export class TeamsService {
  constructor(
    @Inject(TEAM_REPOSITORY) private readonly repo: TeamRepository,
    private readonly users: UsersService,
    private readonly pipeline: PipelineService,
    private readonly requirements: RequirementService,
    private readonly submissions: SubmissionService,
  ) {}

  private async userName(id: string): Promise<string> {
    const u = await this.users.findEntityById(id);
    return u ? `${u.firstName} ${u.lastName}` : id;
  }

  private async toTeamView(team: Team): Promise<TeamView> {
    const members = await this.repo.members(team.id);
    return {
      id: team.id,
      name: team.name,
      managerId: team.managerId,
      managerName: await this.userName(team.managerId),
      memberCount: members.length,
      createdAt: team.createdAt,
    };
  }

  async list(): Promise<TeamView[]> {
    const teams = await this.repo.list();
    return Promise.all(teams.map((t) => this.toTeamView(t)));
  }

  async getById(id: string): Promise<TeamView> {
    return this.toTeamView(await this.getEntityOrThrow(id));
  }

  async create(input: { name: string; managerId: string }): Promise<TeamView> {
    const team = await this.repo.create({
      id: generateId(),
      name: input.name,
      managerId: input.managerId,
      createdAt: new Date().toISOString(),
    });
    return this.toTeamView(team);
  }

  async addMember(teamId: string, userId: string): Promise<TeamView> {
    await this.getEntityOrThrow(teamId);
    await this.repo.addMember({ teamId, userId, addedAt: new Date().toISOString() });
    return this.getById(teamId);
  }

  async removeMember(teamId: string, userId: string): Promise<TeamView> {
    await this.getEntityOrThrow(teamId);
    await this.repo.removeMember(teamId, userId);
    return this.getById(teamId);
  }

  async recruiterPerformance(recruiterId: string): Promise<RecruiterPerformance> {
    const stages = await this.pipeline.stageCounts({ recruiterId });
    const reqs = await this.requirements.list({ page: 1, pageSize: 500, assignedRecruiterId: recruiterId });
    const interviews = (stages.INTERVIEW_SCHEDULED ?? 0) + (stages.INTERVIEW_COMPLETED ?? 0);
    const offers = (stages.OFFER_PENDING ?? 0) + (stages.OFFER_EXTENDED ?? 0);
    const placements = stages.PLACED ?? 0;
    const rejected = stages.REJECTED ?? 0;
    const submitted =
      (stages.SUBMITTED ?? 0) + (stages.CLIENT_REVIEW ?? 0) + interviews + offers + placements + rejected;
    const approved = interviews + offers + placements;
    const approvalRate = approved + rejected > 0 ? Math.round((approved / (approved + rejected)) * 100) : 0;

    return {
      recruiterId,
      recruiterName: await this.userName(recruiterId),
      periodFrom: ALL_TIME.from,
      periodTo: new Date().toISOString(),
      requirementsAssigned: reqs.total,
      submissions: submitted,
      submissionsApproved: approved,
      submissionsRejected: rejected,
      interviews,
      offers,
      placements,
      approvalRate,
      avgTimeToSubmitHours: null,
    };
  }

  async teamMetrics(teamId: string): Promise<TeamMetrics> {
    await this.getEntityOrThrow(teamId);
    const members = await this.repo.members(teamId);
    const perf = await Promise.all(members.map((m) => this.recruiterPerformance(m.userId)));
    const submissions = perf.reduce((s, p) => s + p.submissions, 0);
    const interviews = perf.reduce((s, p) => s + p.interviews, 0);
    const placements = perf.reduce((s, p) => s + p.placements, 0);
    return {
      teamId,
      periodFrom: ALL_TIME.from,
      periodTo: new Date().toISOString(),
      submissions,
      interviews,
      placements,
      fillRate: submissions > 0 ? Math.round((placements / submissions) * 100) : 0,
      avgTimeToFillDays: null,
      members: perf.map((p) => ({
        recruiterId: p.recruiterId,
        recruiterName: p.recruiterName,
        submissions: p.submissions,
        placements: p.placements,
      })),
    };
  }

  async pendingApprovals(): Promise<unknown[]> {
    const result = await this.submissions.list({
      page: 1,
      pageSize: 1000,
      status: SubmissionStatus.PENDING_RM_APPROVAL,
    } as never);
    return result.items;
  }

  private async getEntityOrThrow(id: string): Promise<Team> {
    const team = await this.repo.findById(id);
    if (!team) throw new ResourceNotFoundException('Team', id);
    return team;
  }
}
