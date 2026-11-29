"use client";

import { useQuery } from "@tanstack/react-query";
import { Activity, CheckCircle2, RefreshCw, XCircle } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/shared/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { env } from "@/lib/config/env";

interface HealthResult {
  ok: boolean;
  status: number;
  body: string;
}

/**
 * Liveness and readiness.
 *
 * `/health` and `/health/ready` are excluded from the API's `/api/v1` prefix,
 * so they are probed against the origin rather than through `apiClient` — which
 * always prefixes. These are unauthenticated by design.
 */
async function probe(path: string): Promise<HealthResult> {
  const origin = env.apiBaseUrl.replace(/\/api\/v\d+\/?$/, "");
  const response = await fetch(`${origin}${path}`, { method: "GET" });
  const body = await response.text();
  return { ok: response.ok, status: response.status, body: body.slice(0, 300) };
}

function ProbeCard({
  title,
  description,
  path,
}: {
  title: string;
  description: string;
  path: string;
}) {
  const query = useQuery({
    queryKey: ["admin", "health", path],
    queryFn: () => probe(path),
    // Health is a point-in-time reading; keep it fresh but not chatty.
    refetchInterval: 30_000,
    retry: false,
  });

  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between space-y-0">
        <div className="space-y-1">
          <CardTitle className="flex items-center gap-2">
            <Activity className="text-muted-foreground size-4" aria-hidden="true" />
            {title}
          </CardTitle>
          <p className="text-muted-foreground text-xs">{description}</p>
        </div>
        {query.isPending ? (
          <Skeleton className="h-6 w-16 rounded-full" />
        ) : query.isSuccess && query.data.ok ? (
          <Badge variant="success">
            <CheckCircle2 className="size-3" aria-hidden="true" />
            Healthy
          </Badge>
        ) : (
          <Badge variant="danger">
            <XCircle className="size-3" aria-hidden="true" />
            {query.isSuccess ? `HTTP ${query.data.status}` : "Unreachable"}
          </Badge>
        )}
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-muted-foreground font-mono text-xs">GET {path}</p>
        {query.isSuccess ? (
          <pre className="bg-muted max-h-32 scrollbar-thin overflow-auto rounded-md p-3 font-mono text-xs">
            {query.data.body || "(empty response)"}
          </pre>
        ) : query.isError ? (
          <p className="text-destructive text-xs">
            Could not reach the API. Check that the backend is running and that
            NEXT_PUBLIC_API_BASE_URL is correct.
          </p>
        ) : null}
        <Button
          variant="outline"
          size="sm"
          loading={query.isFetching}
          onClick={() => void query.refetch()}
        >
          <RefreshCw aria-hidden="true" />
          Re-check
        </Button>
      </CardContent>
    </Card>
  );
}

export function SystemHealthView() {
  return (
    <>
      <PageHeader
        title="System health"
        description="Live liveness and readiness probes against the API."
      />

      <div className="grid gap-4 lg:grid-cols-2">
        <ProbeCard
          title="Liveness"
          description="The API process is running and accepting connections."
          path="/health"
        />
        <ProbeCard
          title="Readiness"
          description="Dependencies are reachable and the API can serve traffic."
          path="/health/ready"
        />
      </div>

      <Card className="mt-4">
        <CardHeader>
          <CardTitle>Environment</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-3 sm:grid-cols-2">
            <div>
              <dt className="text-muted-foreground text-xs font-medium tracking-wide uppercase">
                API base URL
              </dt>
              <dd className="font-mono text-sm break-all">
                {env.apiBaseUrl || "(not configured)"}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground text-xs font-medium tracking-wide uppercase">
                Request timeout
              </dt>
              <dd className="font-mono text-sm">{env.apiTimeoutMs} ms</dd>
            </div>
            <div>
              <dt className="text-muted-foreground text-xs font-medium tracking-wide uppercase">
                Idle timeout
              </dt>
              <dd className="font-mono text-sm">{env.sessionIdleTimeoutMinutes} min</dd>
            </div>
            <div>
              <dt className="text-muted-foreground text-xs font-medium tracking-wide uppercase">
                Token refresh leeway
              </dt>
              <dd className="font-mono text-sm">{env.tokenRefreshLeewaySeconds} s</dd>
            </div>
          </dl>
        </CardContent>
      </Card>
    </>
  );
}
