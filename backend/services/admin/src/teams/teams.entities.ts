import { Injectable } from '@nestjs/common';
import { InMemoryStore } from '@rap/shared';

/** Team + membership (gap analysis §5.4). Manager → recruiter hierarchy. */
export interface Team {
  id: string;
  name: string;
  managerId: string;
  createdAt: string;
}

export interface TeamMember {
  teamId: string;
  userId: string;
  addedAt: string;
}

export interface TeamRepository {
  create(t: Team): Promise<Team>;
  findById(id: string): Promise<Team | null>;
  list(): Promise<Team[]>;
  addMember(m: TeamMember): Promise<void>;
  removeMember(teamId: string, userId: string): Promise<void>;
  members(teamId: string): Promise<TeamMember[]>;
}

export const TEAM_REPOSITORY = Symbol('TEAM_REPOSITORY');

@Injectable()
export class InMemoryTeamRepository implements TeamRepository {
  private readonly teams = new InMemoryStore<Team>();
  private readonly memberships = new InMemoryStore<TeamMember & { id: string }>();

  async create(t: Team) { return this.teams.create(t); }
  async findById(id: string) { return this.teams.findById(id) ?? null; }
  async list() { return this.teams.findAll(); }

  async addMember(m: TeamMember): Promise<void> {
    // UNIQUE (teamId, userId)
    this.memberships.create({ ...m, id: `${m.teamId}:${m.userId}` });
  }
  async removeMember(teamId: string, userId: string): Promise<void> {
    this.memberships.delete(`${teamId}:${userId}`);
  }
  async members(teamId: string): Promise<TeamMember[]> {
    return this.memberships.filter((m) => m.teamId === teamId);
  }
}
