"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { AlertTriangle, ClipboardCheck, Timer, Users } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/shared/page-header";
import { AsyncContent, LoadingCards, LoadingRows } from "@/components/states";
import { operationsKeys, operationsService } from "@/lib/api/services/operations.services";
import { recruitmentKeys, submissionsService } from "@/lib/api/services/recruitment.services";
import type { Escalation, RecruiterWorkload, SlaBreach } from "@/lib/api/contracts/operations";
import type { Submission } from "@/lib/api/contracts/recruitment";
import { ROUTES } from "@/lib/config/routes";

/**
 * Operations control centre.
 *
 * Every tile answers "what needs me right now?" — the review queue depth, SLA
 * pressure, and open escalations. All figures come from real endpoints.
 */
export function OperationsDashboardView() {
  const submissions = useQuery({
    queryKey: recruitmentKeys.submissions(),
    queryFn: () => submissionsService.list(),
  });
  const breaches = useQuery({
    queryKey: operationsKeys.slaBreaches(),
    queryFn: () => operationsService.listSlaBreaches(),
  });
  const escalations = useQuery({
    queryKey: operationsKeys.escalations(),
    queryFn: () => operationsService.listEscalations(),
  });
  const workload = useQuery({
    queryKey: operationsKeys.workload(),
    queryFn: () => operationsService.listWorkload(),
  });

  const pending = (submissions.data ?? []).filter(
    (s: Submission) => s.domainStatus === "PENDING_RM_APPROVAL",
  ).length;
  const breached = (breaches.data ?? []).filter((b: SlaBreach) => b.status === "BREACHED").length;
  const atRisk = (breaches.data ?? []).filter((b: SlaBreach) => b.status === "AT_RISK").length;
  const openEsc = (escalations.data ?? []).filter(
    (e: Escalation) => e.status !== "RESOLVED",
  ).length;

  const tiles = [
    {
      label: "Awaiting approval",
      value: pending,
      icon: ClipboardCheck,
      href: ROUTES.operations.reviews,
      urgent: pending > 0,
    },
    {
      label: "SLA breached",
      value: breached,
      icon: Timer,
      href: ROUTES.operations.sla,
      urgent: breached > 0,
    },
    {
      label: "SLA at risk",
      value: atRisk,
      icon: Timer,
      href: ROUTES.operations.sla,
      urgent: false,
    },
    {
      label: "Open escalations",
      value: openEsc,
      icon: AlertTriangle,
      href: ROUTES.operations.escalations,
      urgent: openEsc > 0,
    },
  ];

  const ready = submissions.isSuccess && breaches.isSuccess && escalations.isSuccess;

  return (
    <>
      <PageHeader
        title="Operations"
        description="The quality gate between recruiters and clients."
        actions={
          <Button size="md" asChild>
            <Link href={ROUTES.operations.reviews}>
              <ClipboardCheck aria-hidden="true" />
              Open review queue
            </Link>
          </Button>
        }
      />

      <div className="space-y-4">
        {ready ? (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {tiles.map((tile) => {
              const Icon = tile.icon;
              return (
                <Link
                  key={tile.label}
                  href={tile.href}
                  className="focus-visible:outline-ring rounded-lg focus-visible:outline-2"
                >
                  <Card className="hover:border-primary/40 h-full transition-colors">
                    <CardContent className="space-y-1 p-5">
                      <p className="text-muted-foreground flex items-center gap-1.5 text-xs font-medium tracking-wide uppercase">
                        <Icon className="size-3.5" aria-hidden="true" />
                        {tile.label}
                      </p>
                      <p
                        className={`font-heading text-2xl font-bold tabular-nums ${
                          tile.urgent ? "text-destructive" : ""
                        }`}
                      >
                        {tile.value}
                      </p>
                    </CardContent>
                  </Card>
                </Link>
              );
            })}
          </div>
        ) : (
          <LoadingCards count={4} />
        )}

        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader className="flex-row items-center justify-between space-y-0">
              <CardTitle>Team capacity</CardTitle>
              <Button variant="text" size="sm" asChild>
                <Link href={ROUTES.operations.workload}>View all</Link>
              </Button>
            </CardHeader>
            <CardContent className="p-0">
              <AsyncContent
                query={workload}
                resource="Workload"
                endpoint="GET /operations/workload"
                loading={
                  <div className="p-5">
                    <LoadingRows rows={3} />
                  </div>
                }
                dense
              >
                {(rows: readonly RecruiterWorkload[]) => (
                  <ul className="divide-border divide-y">
                    {rows.map((row) => (
                      <li key={row.recruiterId} className="flex items-center gap-3 px-5 py-3">
                        <Users
                          className="text-muted-foreground size-4 shrink-0"
                          aria-hidden="true"
                        />
                        <span className="min-w-0 flex-1 truncate text-sm">{row.recruiterName}</span>
                        <span className="text-muted-foreground text-xs tabular-nums">
                          {row.activeRequirements} reqs · {row.pendingSubmissions} subs
                        </span>
                        {row.slaBreached > 0 ? (
                          <Badge variant="danger">{row.slaBreached}</Badge>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                )}
              </AsyncContent>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex-row items-center justify-between space-y-0">
              <CardTitle>Escalations</CardTitle>
              <Button variant="text" size="sm" asChild>
                <Link href={ROUTES.operations.escalations}>View all</Link>
              </Button>
            </CardHeader>
            <CardContent className="p-0">
              <AsyncContent
                query={escalations}
                resource="Escalations"
                endpoint="GET /operations/escalations"
                loading={
                  <div className="p-5">
                    <LoadingRows rows={3} />
                  </div>
                }
                empty={
                  <p className="text-muted-foreground px-5 py-10 text-center text-sm">
                    No escalations.
                  </p>
                }
                dense
              >
                {(rows: readonly Escalation[]) => (
                  <ul className="divide-border divide-y">
                    {rows.map((row) => (
                      <li key={row.id} className="flex items-center gap-3 px-5 py-3">
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm">{row.reason}</p>
                          <p className="text-muted-foreground truncate text-xs">
                            {row.entityType} · {row.entityId}
                          </p>
                        </div>
                        <Badge
                          variant={
                            row.severity === "CRITICAL" || row.severity === "HIGH"
                              ? "danger"
                              : "warning"
                          }
                        >
                          {row.severity}
                        </Badge>
                      </li>
                    ))}
                  </ul>
                )}
              </AsyncContent>
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  );
}
