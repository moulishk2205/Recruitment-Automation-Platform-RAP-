"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CalendarRange, Download } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/shared/page-header";
import { AsyncContent, LoadingCards, LoadingChart } from "@/components/states";
import { analyticsKeys, analyticsService } from "@/lib/api/services/analytics.service";
import { SourcingEffectivenessPanel } from "@/components/shared/sourcing-effectiveness-panel";
import type { DashboardSummary } from "@/lib/api/contracts/dashboard";
import { rangeToIsoFrom, type ReportRange } from "@/lib/utils/client-filters";

const ENDPOINT = "GET /analytics/recruiter/dashboard";

const RANGE_OPTIONS = [
  { value: "7d", label: "Last 7 days" },
  { value: "30d", label: "Last 30 days" },
  { value: "90d", label: "Last quarter" },
  { value: "12m", label: "Last 12 months" },
] as const;

/** Report panels a recruiter expects; each renders its own pending state. */
const PANELS = [
  { id: "funnel", title: "Conversion funnel", description: "Sourced through to placed." },
  { id: "time-to-fill", title: "Time to fill", description: "Median days by requirement." },
  { id: "source-quality", title: "Source effectiveness", description: "Placements by channel." },
  {
    id: "match-accuracy",
    title: "AI match accuracy",
    description: "Predicted vs. actual outcomes.",
  },
] as const;

export function ReportsView() {
  const [range, setRange] = useState<ReportRange>("30d");

  // The endpoint validates `from` with @IsISO8601(); sending the raw preset
  // ("30d") is rejected with a 400, so presets are resolved to an instant here.
  //
  // Memoised on `range` deliberately: resolving it inline would call `new Date()`
  // on every render, producing a new query key each time and driving an infinite
  // fetch loop. `rangeToIsoFrom` also truncates to the start of the day, so the
  // key stays stable across remounts within a session.
  const from = useMemo(() => rangeToIsoFrom(range), [range]);

  const query = useQuery({
    queryKey: analyticsKeys.recruiterDashboard({ from }),
    queryFn: () => analyticsService.getRecruiterDashboard({ from }),
  });

  return (
    <>
      <PageHeader
        title="Reports"
        description="Performance and hiring analytics across your desk."
        actions={
          <>
            <Button variant="ghost" size="md">
              <Download aria-hidden="true" />
              <span className="hidden sm:inline">Export CSV</span>
            </Button>
            <Button variant="secondary" size="md">
              <CalendarRange aria-hidden="true" />
              <span className="hidden sm:inline">Schedule report</span>
            </Button>
          </>
        }
      />

      <div className="space-y-4">
        <div className="max-w-xs">
          <Select
            aria-label="Reporting period"
            options={RANGE_OPTIONS}
            value={range}
            onChange={(event) => setRange(event.target.value as ReportRange)}
          />
        </div>

        <AsyncContent
          query={query}
          resource="Summary metrics"
          endpoint={ENDPOINT}
          loading={<LoadingCards count={4} />}
        >
          {(data: DashboardSummary) => (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {data.metrics.map((metric) => (
                <Card key={metric.key}>
                  <CardContent className="space-y-1 p-5">
                    <p className="text-muted-foreground text-xs font-medium tracking-wide uppercase">
                      {metric.label}
                    </p>
                    <p className="font-heading text-2xl font-bold tabular-nums">{metric.value}</p>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </AsyncContent>

        <SourcingEffectivenessPanel />

        <div className="grid gap-4 lg:grid-cols-2">
          {PANELS.map((panel) => (
            <Card key={panel.id}>
              <CardHeader>
                <CardTitle>{panel.title}</CardTitle>
                <p className="text-muted-foreground text-xs">{panel.description}</p>
              </CardHeader>
              <CardContent className="p-0">
                <AsyncContent
                  query={query}
                  resource={panel.title}
                  endpoint={ENDPOINT}
                  loading={<LoadingChart />}
                  dense
                >
                  {() => (
                    <div className="text-muted-foreground p-5 text-sm">
                      This endpoint returns summary figures, not a time series.
                      Trend charts appear once the analytics service exposes
                      series data.
                    </div>
                  )}
                </AsyncContent>
              </CardContent>
            </Card>
          ))}
        </div>
      </div>
    </>
  );
}
