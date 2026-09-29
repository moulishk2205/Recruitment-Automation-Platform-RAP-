"use client";

import { useQuery } from "@tanstack/react-query";
import { Briefcase, CalendarDays, Send, Sparkles, TrendingUp, Users } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  ActivityPanel,
  FunnelPanel,
  PipelinePanel,
} from "@/apps/recruiter/components/dashboard-panels";
import { PageHeader } from "@/components/shared/page-header";
import { AsyncContent, LoadingCards, LoadingChart, LoadingRows } from "@/components/states";
import { analyticsKeys, analyticsService } from "@/lib/api/services/analytics.service";
import { SourcingEffectivenessPanel } from "@/components/shared/sourcing-effectiveness-panel";
import type { DashboardSummary } from "@/lib/api/contracts/dashboard";
import { NewRequirementDialog } from "@/apps/recruiter/components/new-requirement-dialog";
import { features } from "@/lib/config/features";
import { AiCopilotCard } from "@/components/shared/ai-copilot-card";
import { StatTile } from "@/components/shared/stat-tile";
import { useAuth } from "@/hooks/use-auth";

const DASHBOARD_ENDPOINT = "GET /analytics/recruiter/dashboard";

/** Icon per metric key, falling back to a neutral trend icon. */
const METRIC_ICONS: Record<string, typeof Briefcase> = {
  open_requirements: Briefcase,
  active_candidates: Users,
  submissions: Send,
  interviews: CalendarDays,
};

export function DashboardView() {
  const { user } = useAuth();
  const hour = new Date().getHours();
  const partOfDay = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const greeting = user ? `${partOfDay}, ${user.firstName}` : partOfDay;

  const query = useQuery({
    queryKey: analyticsKeys.recruiterDashboard(),
    queryFn: () => analyticsService.getRecruiterDashboard(),
  });

  return (
    <>
      <PageHeader
        title={greeting}
        description="Here is where your desk stands today."
        actions={
          <>
            <Button
              variant="secondary"
              size="md"
              onClick={() =>
                toast.info("AI sourcing is not connected yet", {
                  description:
                    "The sourcing agent will search LinkedIn, Dice and Monster and import matches into your pipeline.",
                })
              }
              title={
                features.aiSourcing
                  ? "Run AI sourcing"
                  : "AI sourcing becomes available once the agent service is connected"
              }
            >
              <Sparkles aria-hidden="true" />
              Run AI sourcing
            </Button>
            <NewRequirementDialog />
          </>
        }
      />

      <div className="space-y-4">
        <AiCopilotCard confidence={null} />

        {/* KPI row */}
        <AsyncContent
          query={query}
          resource="Hiring metrics"
          endpoint={DASHBOARD_ENDPOINT}
          loading={<LoadingCards count={4} />}
        >
          {(data: DashboardSummary) => (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {data.metrics.map((metric) => (
                <StatTile
                  key={metric.key}
                  glass
                  icon={METRIC_ICONS[metric.key] ?? TrendingUp}
                  label={metric.label}
                  value={metric.value}
                  changePercent={metric.changePercent}
                />
              ))}
            </div>
          )}
        </AsyncContent>

        {/* Where are candidates right now?

            The funnel gets two of three columns because it is the panel a
            recruiter reads first and acts on — it is the one that says where
            people are stuck. The status split beside it answers a narrower
            question and is sized accordingly. Equal-width panels would imply
            equal importance and leave the eye with nowhere to land. */}
        <div className="grid gap-4 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <CardHeader>
              <CardTitle>Hiring funnel</CardTitle>
              <CardDescription>
                Stage-to-stage conversion. The largest drop is where to look first.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              <AsyncContent
                query={query}
                resource="Funnel data"
                endpoint={DASHBOARD_ENDPOINT}
                loading={<LoadingChart />}
                dense
              >
                {(data: DashboardSummary) => <FunnelPanel stages={data.funnel} />}
              </AsyncContent>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Candidates by status</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <AsyncContent
                query={query}
                resource="Pipeline distribution"
                endpoint={DASHBOARD_ENDPOINT}
                loading={<LoadingChart />}
                dense
              >
                {(data: DashboardSummary) => <PipelinePanel distribution={data.pipeline} />}
              </AsyncContent>
            </CardContent>
          </Card>
        </div>

        {/* What has RAP done on my behalf?

            Last, deliberately. It is a record of work already completed, so it
            belongs below the two panels that ask the recruiter to act. */}
        <Card>
          <CardHeader>
            <CardTitle>Recent activity</CardTitle>
            <CardDescription>
              Actions taken across your desk, by you and by RAP&apos;s agents.
            </CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            <AsyncContent
              query={query}
              resource="Activity feed"
              endpoint={DASHBOARD_ENDPOINT}
              loading={
                <div className="p-5">
                  <LoadingRows rows={4} />
                </div>
              }
              dense
            >
              {(data: DashboardSummary) => <ActivityPanel entries={data.recentActivity} />}
            </AsyncContent>
          </CardContent>
        </Card>
      </div>

      {/* Measured from real completed sourcing runs; empty until one finishes. */}
      <SourcingEffectivenessPanel className="mt-6" />
    </>
  );
}
