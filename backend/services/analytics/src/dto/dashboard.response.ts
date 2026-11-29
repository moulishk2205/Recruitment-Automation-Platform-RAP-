/**
 * Analytics DTOs mirroring the frontend contracts (lib/api/contracts/dashboard.ts).
 * The recruiter dashboard endpoint returns DashboardSummary verbatim.
 */
export type MetricFormat = 'number' | 'percent' | 'duration_days' | 'currency';

export interface DashboardMetric {
  key: string;
  label: string;
  value: number;
  changePercent: number | null;
  format: MetricFormat;
}

export type FunnelStageName = 'SOURCED' | 'SCREENED' | 'SUBMITTED' | 'INTERVIEWED' | 'OFFERED' | 'PLACED';

export interface FunnelStage {
  stage: FunnelStageName;
  count: number;
}

export type PipelineDistributionStatus = 'NEW' | 'IN_PROGRESS' | 'SHORTLISTED' | 'REJECTED';

export interface PipelineDistribution {
  status: PipelineDistributionStatus;
  count: number;
}

export type ActivityType =
  | 'REQUIREMENT_CREATED'
  | 'CANDIDATE_SOURCED'
  | 'RESUME_PARSED'
  | 'MATCH_COMPLETED'
  | 'INTERVIEW_SCHEDULED'
  | 'OFFER_RELEASED';

export interface ActivityEntry {
  id: string;
  type: ActivityType;
  message: string;
  occurredAt: string;
  actor: string | null;
  agent: string | null;
}

export interface DashboardSummary {
  metrics: DashboardMetric[];
  funnel: FunnelStage[];
  pipeline: PipelineDistribution[];
  recentActivity: ActivityEntry[];
}
