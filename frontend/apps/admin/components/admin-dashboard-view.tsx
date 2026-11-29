"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { formatDistanceToNow, parseISO } from "date-fns";
import { CheckCircle2, ShieldAlert, UserPlus, Users } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/shared/page-header";
import { AsyncContent, LoadingCards, LoadingRows } from "@/components/states";
import { Can } from "@/components/auth/can";
import { adminKeys, adminUsersService, auditService } from "@/lib/api/services/admin.services";
import type { AdminUser, AuditLog } from "@/lib/api/contracts/admin";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { ROUTES } from "@/lib/config/routes";
import { CreateUserDialog } from "@/apps/admin/components/user-form-dialog";

/**
 * Administrator overview.
 *
 * Metrics are derived from the two collections the platform actually exposes
 * (users and audit logs) rather than a bespoke admin-stats endpoint, which does
 * not exist. When one is added, swap the derivation for the call.
 */
export function AdminDashboardView() {
  const users = useQuery({
    queryKey: adminKeys.users(),
    queryFn: () => adminUsersService.list(),
  });

  const audit = useQuery({
    queryKey: adminKeys.auditLogs(),
    queryFn: () => auditService.list(),
  });

  return (
    <>
      <PageHeader
        title="Administration"
        description="Platform access, activity and configuration."
        actions={
          <Can permission={PERMISSIONS.USER_MANAGE}>
            <CreateUserDialog
              trigger={
                <Button size="md">
                  <UserPlus aria-hidden="true" />
                  New user
                </Button>
              }
            />
          </Can>
        }
      />

      <div className="space-y-4">
        <AsyncContent
          query={users}
          resource="User statistics"
          endpoint="GET /users"
          loading={<LoadingCards count={4} />}
        >
          {(data: readonly AdminUser[]) => {
            const active = data.filter((u) => u.status === "ACTIVE").length;
            const admins = data.filter((u) =>
              u.roles.some((r) => r === "ADMIN" || r === "SUPER_ADMIN"),
            ).length;
            const mfa = data.filter((u) => u.mfaEnabled).length;

            const tiles = [
              { label: "Total users", value: data.length },
              { label: "Active", value: active },
              { label: "Administrators", value: admins },
              { label: "MFA enabled", value: `${mfa}/${data.length}` },
            ];

            return (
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
            );
          }}
        </AsyncContent>

        <div className="grid gap-4 lg:grid-cols-3">
          {/* Role distribution */}
          <Card>
            <CardHeader>
              <CardTitle>Roles</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <AsyncContent
                query={users}
                resource="Role distribution"
                endpoint="GET /users"
                loading={
                  <div className="p-5">
                    <LoadingRows rows={4} />
                  </div>
                }
                dense
              >
                {(data: readonly AdminUser[]) => {
                  const counts = new Map<string, number>();
                  for (const u of data) {
                    for (const r of u.roles) counts.set(r, (counts.get(r) ?? 0) + 1);
                  }
                  const rows = [...counts.entries()].sort((a, b) => b[1] - a[1]);

                  return (
                    <ul className="divide-border divide-y">
                      {rows.map(([role, count]) => (
                        <li
                          key={role}
                          className="flex items-center justify-between gap-3 px-5 py-3"
                        >
                          <span className="flex items-center gap-2 text-sm">
                            <Users
                              className="text-muted-foreground size-4 shrink-0"
                              aria-hidden="true"
                            />
                            {role.replaceAll("_", " ")}
                          </span>
                          <span className="text-sm font-semibold tabular-nums">{count}</span>
                        </li>
                      ))}
                    </ul>
                  );
                }}
              </AsyncContent>
            </CardContent>
          </Card>

          {/* Recent audit activity */}
          <Card className="lg:col-span-2">
            <CardHeader className="flex-row items-center justify-between space-y-0">
              <CardTitle>Recent activity</CardTitle>
              <Button variant="text" size="sm" asChild>
                <Link href={ROUTES.admin.auditLogs}>View all</Link>
              </Button>
            </CardHeader>
            <CardContent className="p-0">
              <AsyncContent
                query={audit}
                resource="Audit activity"
                endpoint="GET /admin/audit-logs"
                loading={
                  <div className="p-5">
                    <LoadingRows rows={5} />
                  </div>
                }
                dense
              >
                {(logs: readonly AuditLog[]) => (
                  <ul className="divide-border divide-y">
                    {logs.slice(0, 8).map((log) => (
                      <li key={log.id} className="flex items-center gap-3 px-5 py-3">
                        {log.success ? (
                          <CheckCircle2
                            className="text-success size-4 shrink-0"
                            aria-hidden="true"
                          />
                        ) : (
                          <ShieldAlert
                            className="text-destructive size-4 shrink-0"
                            aria-hidden="true"
                          />
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-mono text-xs">{log.action}</p>
                          <p className="text-muted-foreground truncate text-xs">
                            {log.actorId ?? "system"}
                            {log.actorRoles.length > 0 ? ` · ${log.actorRoles.join(", ")}` : ""}
                          </p>
                        </div>
                        <span className="text-muted-foreground shrink-0 text-xs">
                          {formatDistanceToNow(parseISO(log.timestamp))} ago
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </AsyncContent>
            </CardContent>
          </Card>
        </div>

        {/* Fast path to the highest-risk accounts */}
        <Card>
          <CardHeader>
            <CardTitle>Privileged accounts</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <AsyncContent
              query={users}
              resource="Privileged accounts"
              endpoint="GET /users"
              loading={
                <div className="p-5">
                  <LoadingRows rows={3} />
                </div>
              }
              dense
            >
              {(data: readonly AdminUser[]) => {
                const privileged = data.filter((u) =>
                  u.roles.some((r) => r === "ADMIN" || r === "SUPER_ADMIN"),
                );
                if (privileged.length === 0) {
                  return (
                    <p className="text-muted-foreground px-5 py-8 text-center text-sm">
                      No administrator accounts.
                    </p>
                  );
                }
                return (
                  <ul className="divide-border divide-y">
                    {privileged.map((u) => (
                      <li key={u.id} className="flex items-center gap-3 px-5 py-3">
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium">
                            {u.firstName} {u.lastName}
                          </p>
                          <p className="text-muted-foreground truncate text-xs">{u.email}</p>
                        </div>
                        {u.roles.map((r) => (
                          <Badge key={r} variant="primary">
                            {r.replaceAll("_", " ")}
                          </Badge>
                        ))}
                        <Badge variant={u.mfaEnabled ? "success" : "warning"}>
                          MFA {u.mfaEnabled ? "on" : "off"}
                        </Badge>
                      </li>
                    ))}
                  </ul>
                );
              }}
            </AsyncContent>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
