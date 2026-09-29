"use client";

import { useQuery } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHeader } from "@/components/shared/page-header";
import { DataTable, type DataColumn } from "@/components/shared/data-table";
import { operationsKeys, operationsService } from "@/lib/api/services/operations.services";
import type { SlaBreach, SlaPolicy } from "@/lib/api/contracts/operations";
import { cn } from "@/lib/utils/cn";

function breachVariant(status: SlaBreach["status"]) {
  if (status === "BREACHED") return "danger" as const;
  if (status === "AT_RISK") return "warning" as const;
  if (status === "RESOLVED") return "neutral" as const;
  return "success" as const;
}

function severityVariant(sev: string) {
  if (sev === "CRITICAL" || sev === "HIGH") return "danger" as const;
  if (sev === "MEDIUM") return "warning" as const;
  return "neutral" as const;
}

const breachColumns: readonly DataColumn<SlaBreach>[] = [
  {
    id: "entity",
    header: "Item",
    cell: (row) => (
      <div className="min-w-0">
        <p className="text-foreground truncate font-medium">{row.entityLabel}</p>
        <p className="text-muted-foreground truncate text-xs">
          {row.entityType} · {row.policyName}
        </p>
      </div>
    ),
  },
  {
    id: "owner",
    header: "Owner",
    hideOnMobile: true,
    cell: (row) => <span className="text-muted-foreground">{row.ownerName ?? "Unassigned"}</span>,
  },
  {
    id: "elapsed",
    header: "Elapsed / target",
    cell: (row) => {
      const pct = Math.min(100, Math.round((row.elapsedHours / row.targetHours) * 100));
      return (
        <div className="flex items-center gap-2">
          <div className="bg-muted h-1.5 w-16 overflow-hidden rounded-full">
            <div
              className={cn(
                "h-full rounded-full",
                row.status === "BREACHED"
                  ? "bg-destructive"
                  : row.status === "AT_RISK"
                    ? "bg-warning"
                    : "bg-success",
              )}
              style={{ width: `${pct}%` }}
              aria-hidden="true"
            />
          </div>
          <span className="text-xs tabular-nums">
            {row.elapsedHours}h / {row.targetHours}h
          </span>
        </div>
      );
    },
  },
  {
    id: "due",
    header: "Due",
    hideOnMobile: true,
    cell: (row) => (
      <span className="text-muted-foreground text-xs whitespace-nowrap">
        {format(parseISO(row.dueAt), "d MMM HH:mm")}
      </span>
    ),
  },
  {
    id: "status",
    header: "Status",
    cell: (row) => (
      <Badge variant={breachVariant(row.status)}>{row.status.replace("_", " ")}</Badge>
    ),
  },
];

const policyColumns: readonly DataColumn<SlaPolicy>[] = [
  {
    id: "name",
    header: "Policy",
    cell: (row) => (
      <div className="min-w-0">
        <p className="truncate font-medium">{row.name}</p>
        <p className="text-muted-foreground truncate text-xs">
          {row.entityType} · {row.fromStatus.replaceAll("_", " ")} →{" "}
          {row.toStatus.replaceAll("_", " ")}
        </p>
      </div>
    ),
  },
  {
    id: "target",
    header: "Target",
    cell: (row) => <span className="tabular-nums">{row.targetHours}h</span>,
  },
  {
    id: "warn",
    header: "Warn at",
    hideOnMobile: true,
    cell: (row) => <span className="tabular-nums">{row.warnAtPercent}%</span>,
  },
  {
    id: "severity",
    header: "Severity",
    cell: (row) => <Badge variant={severityVariant(row.severity)}>{row.severity}</Badge>,
  },
  {
    id: "active",
    header: "State",
    cell: (row) => (
      <Badge variant={row.active ? "success" : "neutral"}>{row.active ? "Active" : "Paused"}</Badge>
    ),
  },
];

export function SlaView() {
  const breaches = useQuery({
    queryKey: operationsKeys.slaBreaches(),
    queryFn: () => operationsService.listSlaBreaches(),
  });
  const policies = useQuery({
    queryKey: operationsKeys.slaPolicies(),
    queryFn: () => operationsService.listSlaPolicies(),
  });

  const rows = breaches.data ?? [];
  const tiles = [
    { label: "Breached", value: rows.filter((r) => r.status === "BREACHED").length },
    { label: "At risk", value: rows.filter((r) => r.status === "AT_RISK").length },
    { label: "On track", value: rows.filter((r) => r.status === "ON_TRACK").length },
    { label: "Policies", value: policies.data?.length ?? "—" },
  ];

  return (
    <>
      <PageHeader
        title="Service levels"
        description="Where delivery is running late, and the policies that define late."
      />

      <div className="space-y-4">
        {breaches.isSuccess ? (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {tiles.map((tile) => (
              <Card key={tile.label}>
                <CardContent className="space-y-1 p-5">
                  <p className="text-muted-foreground text-xs font-medium tracking-wide uppercase">
                    {tile.label}
                  </p>
                  <p className="font-heading text-2xl font-bold tabular-nums">{tile.value}</p>
                </CardContent>
              </Card>
            ))}
          </div>
        ) : null}

        <Tabs defaultValue="breaches">
          <TabsList>
            <TabsTrigger value="breaches">Breaches &amp; risk</TabsTrigger>
            <TabsTrigger value="policies">Policies</TabsTrigger>
          </TabsList>

          <TabsContent value="breaches">
            <DataTable
              columns={breachColumns}
              query={breaches}
              resource="SLA breaches"
              endpoint="GET /operations/sla-breaches"
              rowKey={(row) => row.id}
              emptyTitle="Everything is on track"
              emptyDescription="No SLA is currently at risk or breached."
            />
          </TabsContent>

          <TabsContent value="policies">
            <DataTable
              columns={policyColumns}
              query={policies}
              resource="SLA policies"
              endpoint="GET /operations/sla-policies"
              rowKey={(row) => row.id}
              emptyTitle="No policies configured"
            />
          </TabsContent>
        </Tabs>
      </div>
    </>
  );
}
