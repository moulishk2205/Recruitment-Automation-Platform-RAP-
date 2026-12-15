"use client";

import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { ROUTES } from "@/lib/config/routes";

import {
  ActivityPanel,
  DeskStrip,
  FocusPanel,
  FocusPanelSkeleton,
  FunnelPanel,
  PipelinePanel,
  QuietSection,
  type AttentionItem,
  type DeskFigure,
} from "@/apps/recruiter/components/dashboard-panels";
import { PageHeader } from "@/components/shared/page-header";
import { AsyncContent, LoadingChart, LoadingRows } from "@/components/states";
import { Skeleton } from "@/components/ui/skeleton";
import { analyticsKeys, analyticsService } from "@/lib/api/services/analytics.service";
import {
  candidatesService,
  recruitmentKeys,
  requirementsService,
} from "@/lib/api/services/recruitment.services";
import { SourcingEffectivenessPanel } from "@/components/shared/sourcing-effectiveness-panel";
import type { DashboardSummary } from "@/lib/api/contracts/dashboard";
import type { Candidate, Requirement } from "@/lib/api/contracts/recruitment";
import { NewRequirementDialog } from "@/apps/recruiter/components/new-requirement-dialog";
import { useAuth } from "@/hooks/use-auth";
import { toPublicReqId } from "@/lib/utils/req-id";

const DASHBOARD_ENDPOINT = "GET /analytics/recruiter/dashboard";

/** Page cap for the attention query; at the cap, counts are shown as minimums. */
const ATTENTION_PAGE = 100;

/** Requirement states where an empty shortlist is a job left undone. */
const WORKING_STATUSES = new Set<Requirement["status"]>([
  "OPEN",
  "ASSIGNED",
  "ACCEPTED",
  "SOURCING",
  "SHORTLISTED",
]);

/** One staggered entrance for the page, level by level, done inside ~300ms. */
const enter = (ms: number) => ({ "--enter-delay": `${ms}ms` }) as React.CSSProperties;

function metric(data: DashboardSummary, key: string): number {
  return Number(data.metrics.find((m) => m.key === key)?.value ?? 0);
}

/**
 * The figures in the desk strip, in the order work flows.
 *
 * "Candidates found" is the sum of the status split already in the payload.
 * The API's "Active candidates" counts only people in progress or shortlisted,
 * which is a fair definition but read as "0" beside fifteen fresh candidates;
 * showing both, labelled for what they are, removes the contradiction.
 */
function deskFigures(data: DashboardSummary): DeskFigure[] {
  const found = data.pipeline.reduce((sum, d) => sum + d.count, 0);
  const fresh = data.pipeline.find((d) => d.status === "NEW")?.count ?? 0;
  const submissions = metric(data, "submissions");
  const interviews = metric(data, "interviews");
  const rate = metric(data, "submission_to_interview");

  return [
    {
      key: "open",
      label: "Open requirements",
      value: metric(data, "open_requirements"),
      href: ROUTES.recruiter.requirements,
    },
    {
      key: "found",
      label: "Candidates found",
      value: found,
      note: fresh > 0 ? `${fresh.toLocaleString()} not reviewed yet` : null,
      href: ROUTES.recruiter.candidates,
    },
    {
      key: "worked",
      label: "Being worked",
      value: metric(data, "active_candidates"),
      note: "In progress or shortlisted",
    },
    { key: "submissions", label: "Submissions", value: submissions },
    {
      key: "interviews",
      label: "Interviews",
      value: interviews,
      note: submissions > 0 ? `${rate}% of submissions` : null,
    },
    { key: "placements", label: "Placements", value: metric(data, "placements") },
  ];
}

function attentionItems(
  requirements: readonly Requirement[],
  candidates: readonly Candidate[],
): AttentionItem[] {
  const newByReq = new Map<string, number>();
  const anyByReq = new Map<string, number>();
  for (const c of candidates) {
    if (!c.requirementId) continue;
    anyByReq.set(c.requirementId, (anyByReq.get(c.requirementId) ?? 0) + 1);
    if (c.status === "NEW") newByReq.set(c.requirementId, (newByReq.get(c.requirementId) ?? 0) + 1);
  }

  const review: AttentionItem[] = [];
  const empty: AttentionItem[] = [];
  for (const r of requirements) {
    const reqId = toPublicReqId(r.reference);
    const base = { reqId, title: r.title, client: r.clientName };
    const fresh = newByReq.get(r.id) ?? 0;
    if (fresh > 0) {
      review.push({
        ...base,
        id: `review-${r.id}`,
        kind: "review",
        count: fresh,
        href: ROUTES.recruiter.requirementDetail(reqId),
      });
    } else if (!anyByReq.has(r.id) && WORKING_STATUSES.has(r.status)) {
      empty.push({
        ...base,
        id: `empty-${r.id}`,
        kind: "empty",
        count: 0,
        href: ROUTES.recruiter.requirementDetail(reqId),
      });
    }
  }
  review.sort((a, b) => b.count - a.count);
  return [...review, ...empty].slice(0, 6);
}

export function DashboardView() {
  const { user } = useAuth();
  const hour = new Date().getHours();
  const partOfDay = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const greeting = user ? `${partOfDay}, ${user.firstName}` : partOfDay;

  const query = useQuery({
    queryKey: analyticsKeys.recruiterDashboard(),
    queryFn: () => analyticsService.getRecruiterDashboard(),
  });

  const requirements = useQuery({
    queryKey: recruitmentKeys.requirements(),
    queryFn: () => requirementsService.list(),
  });

  // One request for every candidate, grouped here by requirement. Fetching
  // each requirement's shortlist instead would be one request per row.
  const candidates = useQuery({
    queryKey: recruitmentKeys.candidates({ pageSize: ATTENTION_PAGE }),
    queryFn: () => candidatesService.list({ pageSize: ATTENTION_PAGE }),
  });

  const attention = useMemo(
    () =>
      requirements.data && candidates.data
        ? attentionItems(requirements.data, candidates.data)
        : null,
    [requirements.data, candidates.data],
  );
  const partial = (candidates.data?.length ?? 0) >= ATTENTION_PAGE;

  return (
    <>
      <PageHeader
        title={greeting}
        description="Here is where your desk stands today."
        actions={<NewRequirementDialog triggerVariant="outline" />}
      />

      {/* Level 1: what is waiting on you. The only tinted surface on the page. */}
      <div className="enter-rise" style={enter(0)}>
        {attention === null ? (
          requirements.isError || candidates.isError ? (
            <div className="ring-border rounded-xl p-6 ring-1 ring-inset">
              <p className="text-foreground text-sm font-medium">
                Couldn&apos;t load what is waiting on you
              </p>
              <p className="type-caption mt-1">
                Requirements or candidates didn&apos;t load. Reload the page to try again.
              </p>
            </div>
          ) : (
            <FocusPanelSkeleton />
          )
        ) : (
          <FocusPanel items={attention} partial={partial} />
        )}
      </div>

      {/* Level 2: the desk in figures. Reference, so smaller and unboxed. */}
      <section aria-label="Desk figures" className="enter-fade mt-9" style={enter(80)}>
        <AsyncContent
          query={query}
          resource="Hiring metrics"
          endpoint={DASHBOARD_ENDPOINT}
          loading={<Skeleton className="h-16 w-full rounded-lg" />}
        >
          {(data: DashboardSummary) => <DeskStrip figures={deskFigures(data)} />}
        </AsyncContent>
      </section>

      {/* Level 3: context. Quiet sections, separated by space and one rule. */}
      <div
        className="border-border enter-fade mt-10 grid gap-x-12 gap-y-10 border-t pt-8 lg:grid-cols-12"
        style={enter(140)}
      >
        <QuietSection
          title="Hiring funnel"
          description="Stage-to-stage conversion. The largest drop is where to look first."
          className="lg:col-span-5"
        >
          <AsyncContent
            query={query}
            resource="Funnel data"
            endpoint={DASHBOARD_ENDPOINT}
            loading={<LoadingChart />}
            dense
          >
            {(data: DashboardSummary) => <FunnelPanel stages={data.funnel} />}
          </AsyncContent>
        </QuietSection>

        <QuietSection title="Candidates by status" className="lg:col-span-3">
          <AsyncContent
            query={query}
            resource="Pipeline distribution"
            endpoint={DASHBOARD_ENDPOINT}
            loading={<LoadingChart />}
            dense
          >
            {(data: DashboardSummary) => <PipelinePanel distribution={data.pipeline} />}
          </AsyncContent>
        </QuietSection>

        {/* A record of work already done, so it sits last in the row. */}
        <QuietSection
          title="Recent activity"
          description="By you and by RAP's agents."
          className="lg:col-span-4"
        >
          <AsyncContent
            query={query}
            resource="Activity feed"
            endpoint={DASHBOARD_ENDPOINT}
            loading={<LoadingRows rows={4} />}
            dense
          >
            {(data: DashboardSummary) => (
              <ActivityPanel entries={data.recentActivity.slice(0, 5)} />
            )}
          </AsyncContent>
        </QuietSection>
      </div>

      {/* Measured from real completed sourcing runs; empty until one finishes. */}
      <div className="border-border mt-10 border-t pt-8">
        <SourcingEffectivenessPanel bare />
      </div>
    </>
  );
}
