"use client";

import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, Pencil, ShieldCheck, UserPlus } from "lucide-react";
import { formatDistanceToNow, parseISO } from "date-fns";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Avatar } from "@/components/ui/avatar";
import { PageHeader } from "@/components/shared/page-header";
import { DataToolbar } from "@/components/shared/data-toolbar";
import { DataTable, type DataColumn } from "@/components/shared/data-table";
import { Can } from "@/components/auth/can";
import { adminKeys, adminUsersService } from "@/lib/api/services/admin.services";
import type { AdminUser } from "@/lib/api/contracts/admin";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { matchesSearch } from "@/lib/utils/client-filters";
import { downloadCsv } from "@/lib/utils/export-csv";
import { toUserMessage } from "@/lib/api/errors";
import {
  AssignRolesDialog,
  CreateUserDialog,
  EditUserDialog,
} from "@/apps/admin/components/user-form-dialog";

const ENDPOINT = "GET /users";

/** Mirrors the backend Role enum exactly — an unknown value is a 400. */
const ROLE_OPTIONS = [
  { value: "RECRUITER", label: "Recruiter" },
  { value: "RESOURCE_MANAGER", label: "Resource manager" },
  { value: "ACCOUNT_MANAGER", label: "Account manager" },
  { value: "EMPLOYER", label: "Employer" },
  { value: "CANDIDATE", label: "Candidate" },
  { value: "SUPPORT", label: "Support" },
  { value: "AUDITOR", label: "Auditor" },
  { value: "ADMIN", label: "Admin" },
  { value: "SUPER_ADMIN", label: "Super admin" },
] as const;

const STATUS_OPTIONS = [
  { value: "ACTIVE", label: "Active" },
  { value: "INACTIVE", label: "Inactive" },
  { value: "SUSPENDED", label: "Suspended" },
  { value: "PENDING", label: "Pending" },
] as const;

function statusVariant(status: string) {
  if (status === "ACTIVE") return "success" as const;
  if (status === "SUSPENDED") return "danger" as const;
  if (status === "PENDING") return "warning" as const;
  return "neutral" as const;
}

/** Activate / deactivate, gated on `user:manage`. */
function StatusToggle({ user }: { user: AdminUser }) {
  const queryClient = useQueryClient();
  const active = user.status === "ACTIVE";

  const mutation = useMutation({
    mutationFn: () =>
      active ? adminUsersService.deactivate(user.id) : adminUsersService.activate(user.id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["admin", "users"] });
      toast.success(active ? "User deactivated" : "User activated", { description: user.email });
    },
    onError: (error) =>
      toast.error("Could not change status", { description: toUserMessage(error) }),
  });

  return (
    <Button
      variant={active ? "ghost" : "secondary"}
      size="sm"
      loading={mutation.isPending}
      onClick={() => mutation.mutate()}
    >
      {active ? "Deactivate" : "Activate"}
    </Button>
  );
}

export function AdminUsersView() {
  const [search, setSearch] = useState("");
  const [role, setRole] = useState("");
  const [status, setStatus] = useState("");
  const [editing, setEditing] = useState<AdminUser | null>(null);
  const [assigning, setAssigning] = useState<AdminUser | null>(null);

  // role and status are real backend filters; free-text search is not modelled
  // by ListUsersQueryDto, so it narrows the loaded rows locally.
  const query = useQuery({
    queryKey: adminKeys.users({ role, status }),
    queryFn: () => adminUsersService.list({ role, status }),
  });

  const filtered = useMemo(
    () =>
      (query.data ?? []).filter((row) =>
        matchesSearch(row, search, ["firstName", "lastName", "email", "jobTitle"]),
      ),
    [query.data, search],
  );

  const view = { ...query, data: filtered };

  const columns: readonly DataColumn<AdminUser>[] = [
    {
      id: "user",
      header: "User",
      cell: (row) => (
        <div className="flex min-w-0 items-center gap-3">
          <Avatar name={`${row.firstName} ${row.lastName}`} src={row.avatarUrl} size="md" />
          <div className="min-w-0">
            <p className="text-foreground truncate font-medium">
              {row.firstName} {row.lastName}
            </p>
            <p className="text-muted-foreground truncate text-xs">{row.email}</p>
          </div>
        </div>
      ),
    },
    {
      id: "roles",
      header: "Roles",
      cell: (row) => (
        <div className="flex flex-wrap gap-1">
          {row.roles.map((r) => (
            <Badge key={r} variant="primary">
              {r.replaceAll("_", " ")}
            </Badge>
          ))}
        </div>
      ),
    },
    {
      id: "jobTitle",
      header: "Job title",
      hideOnMobile: true,
      cell: (row) => <span className="text-muted-foreground">{row.jobTitle ?? "—"}</span>,
    },
    {
      id: "lastLogin",
      header: "Last login",
      hideOnMobile: true,
      cell: (row) => (
        <span className="text-muted-foreground">
          {row.lastLoginAt ? `${formatDistanceToNow(parseISO(row.lastLoginAt))} ago` : "Never"}
        </span>
      ),
    },
    {
      id: "status",
      header: "Status",
      cell: (row) => <Badge variant={statusVariant(row.status)}>{row.status}</Badge>,
    },
    {
      id: "actions",
      header: "",
      className: "text-right",
      cell: (row) => (
        <div className="flex items-center justify-end gap-1">
          <Can permission={PERMISSIONS.USER_MANAGE}>
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Edit ${row.firstName} ${row.lastName}`}
              onClick={() => setEditing(row)}
            >
              <Pencil aria-hidden="true" />
            </Button>
          </Can>
          <Can permission={PERMISSIONS.ROLE_MANAGE}>
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Assign roles for ${row.firstName} ${row.lastName}`}
              onClick={() => setAssigning(row)}
            >
              <ShieldCheck aria-hidden="true" />
            </Button>
          </Can>
          <Can permission={PERMISSIONS.USER_MANAGE}>
            <StatusToggle user={row} />
          </Can>
        </div>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Users"
        description="Every account on the platform, and the roles that grant its access."
        actions={
          <>
            <Button
              variant="ghost"
              size="md"
              disabled={filtered.length === 0}
              onClick={() => {
                downloadCsv("users", filtered, [
                  { header: "First name", value: (u) => u.firstName },
                  { header: "Last name", value: (u) => u.lastName },
                  { header: "Email", value: (u) => u.email },
                  { header: "Roles", value: (u) => u.roles.join("; ") },
                  { header: "Job title", value: (u) => u.jobTitle },
                  { header: "Status", value: (u) => u.status },
                  { header: "MFA", value: (u) => (u.mfaEnabled ? "Yes" : "No") },
                  { header: "Last login", value: (u) => u.lastLoginAt },
                  { header: "Created", value: (u) => u.createdAt },
                ]);
                toast.success(`Exported ${filtered.length} user(s)`);
              }}
            >
              <Download aria-hidden="true" />
              <span className="hidden sm:inline">Export</span>
            </Button>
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
          </>
        }
      />

      <div className="space-y-4">
        <DataToolbar
          searchValue={search}
          onSearchChange={setSearch}
          searchPlaceholder="Search by name, email or job title…"
          filters={[
            { id: "role", label: "Role", options: ROLE_OPTIONS, value: role, onChange: setRole },
            {
              id: "status",
              label: "Status",
              options: STATUS_OPTIONS,
              value: status,
              onChange: setStatus,
            },
          ]}
        />

        <DataTable
          columns={columns}
          query={view}
          resource="Users"
          endpoint={ENDPOINT}
          rowKey={(row) => row.id}
          emptyTitle="No users match these filters"
          emptyDescription="Adjust the filters, or create a new account."
        />
      </div>

      <EditUserDialog
        user={editing}
        open={editing !== null}
        onOpenChange={(open) => !open && setEditing(null)}
      />
      <AssignRolesDialog
        user={assigning}
        open={assigning !== null}
        onOpenChange={(open) => !open && setAssigning(null)}
      />
    </>
  );
}
