"use client";

import { useQuery } from "@tanstack/react-query";
import { Database } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/shared/page-header";
import { AsyncContent, LoadingCards } from "@/components/states";
import { adminKeys, masterDataService } from "@/lib/api/services/admin.services";
import type { MasterData } from "@/lib/api/contracts/admin";

/** Render one reference list as chips; nested objects fall back to their label. */
function ValueList({ values }: { values: readonly unknown[] }) {
  if (values.length === 0) {
    return <p className="text-muted-foreground text-sm">Empty.</p>;
  }
  return (
    <div className="flex flex-wrap gap-1.5">
      {values.map((value, index) => {
        const label =
          typeof value === "string" || typeof value === "number"
            ? String(value)
            : typeof value === "object" && value !== null
              ? String(
                  (value as Record<string, unknown>).label ??
                    (value as Record<string, unknown>).name ??
                    (value as Record<string, unknown>).code ??
                    (value as Record<string, unknown>).id ??
                    JSON.stringify(value),
                )
              : String(value);
        return (
          <Badge key={`${label}-${index}`} variant="neutral">
            {label}
          </Badge>
        );
      })}
    </div>
  );
}

/**
 * Platform reference data — visa types, tax terms, skills, job categories,
 * states, time zones. Read-only: the backend exposes no write endpoints for
 * these, so presenting an editor would imply a capability that does not exist.
 */
export function MasterDataView() {
  const query = useQuery({
    queryKey: adminKeys.masterData(),
    queryFn: () => masterDataService.get(),
  });

  return (
    <>
      <PageHeader
        title="Master data"
        description="Reference lists that drive dropdowns and validation across the platform."
      />

      <AsyncContent
        query={query}
        resource="Master data"
        endpoint="GET /admin/master-data"
        loading={<LoadingCards count={6} />}
      >
        {(data: MasterData) => {
          const entries = Object.entries(data);
          if (entries.length === 0) {
            return (
              <Card>
                <CardContent className="text-muted-foreground p-8 text-center text-sm">
                  No reference data returned.
                </CardContent>
              </Card>
            );
          }

          return (
            <div className="grid gap-4 lg:grid-cols-2">
              {entries.map(([key, value]) => {
                const values = Array.isArray(value) ? value : [value];
                return (
                  <Card key={key}>
                    <CardHeader className="flex-row items-center justify-between space-y-0">
                      <CardTitle className="flex items-center gap-2">
                        <Database className="text-muted-foreground size-4" aria-hidden="true" />
                        {key.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase())}
                      </CardTitle>
                      <Badge variant="neutral">{values.length}</Badge>
                    </CardHeader>
                    <CardContent>
                      <ValueList values={values} />
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          );
        }}
      </AsyncContent>
    </>
  );
}
