"use client";

import { useTheme } from "next-themes";
import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHeader } from "@/components/shared/page-header";
import { BackendPendingState } from "@/components/states/backend-pending-state";
import { useAuth } from "@/hooks/use-auth";
import { ROLE_PERMISSIONS } from "@/lib/rbac/permissions";
import { EmailTemplatesCard } from "@/apps/recruiter/components/email-templates-card";
import { SenderEmailCard } from "@/apps/recruiter/components/sender-email-card";

const TABS = ["profile", "templates", "preferences", "notifications", "security", "access"] as const;

export function SettingsView() {
  const { user, roles, permissions } = useAuth();
  const requested = useSearchParams().get("tab");
  const initialTab = (TABS as readonly string[]).includes(requested ?? "") ? requested! : "profile";

  return (
    <>
      <PageHeader title="Settings" description="Your profile, preferences, and access." />

      <Tabs defaultValue={initialTab}>
        <TabsList>
          <TabsTrigger value="profile">Profile</TabsTrigger>
          <TabsTrigger value="templates">Email templates</TabsTrigger>
          <TabsTrigger value="preferences">Preferences</TabsTrigger>
          <TabsTrigger value="notifications">Notifications</TabsTrigger>
          <TabsTrigger value="security">Security</TabsTrigger>
          <TabsTrigger value="access">Access</TabsTrigger>
        </TabsList>

        {/* Profile — form structure is final; persistence needs PATCH /auth/me */}
        <TabsContent value="profile" className="space-y-6">
          <Card className="max-w-2xl">
            <CardHeader>
              <CardTitle>Profile</CardTitle>
              <CardDescription>How you appear to colleagues and candidates.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="firstName">First name</Label>
                  <Input id="firstName" defaultValue={user?.firstName ?? ""} readOnly />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="lastName">Last name</Label>
                  <Input id="lastName" defaultValue={user?.lastName ?? ""} readOnly />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="email">Work email</Label>
                <Input id="email" type="email" defaultValue={user?.email ?? ""} readOnly />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="jobTitle">Job title</Label>
                <Input id="jobTitle" defaultValue={user?.jobTitle ?? ""} readOnly />
              </div>
              <p className="text-muted-foreground text-xs">
                Ask an administrator to change your name, email or job title.
              </p>
            </CardContent>
          </Card>
          <SenderEmailCard />
        </TabsContent>

        <TabsContent value="templates">
          <EmailTemplatesCard />
        </TabsContent>

        {/* Preferences — theme is genuinely functional; it is client-side state */}
        <TabsContent value="preferences">
          <Card className="max-w-2xl">
            <CardHeader>
              <CardTitle>Preferences</CardTitle>
              <CardDescription>Local display settings, applied immediately.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <ThemePreference />
              <div className="space-y-1.5">
                <Label htmlFor="density">Table density</Label>
                <Select
                  id="density"
                  options={[
                    { value: "comfortable", label: "Comfortable" },
                    { value: "compact", label: "Compact" },
                  ]}
                  defaultValue="comfortable"
                />
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="notifications">
          <Card className="max-w-2xl">
            <CardHeader>
              <CardTitle>Notifications</CardTitle>
              <CardDescription>
                Channels and triggers for candidate and interview activity.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              <BackendPendingState
                resource="Notification preferences"
                endpoint="GET /notifications/preferences"
              />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="security">
          <Card className="max-w-2xl">
            <CardHeader>
              <CardTitle>Security</CardTitle>
              <CardDescription>
                Password, multi-factor authentication, and sessions.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="border-border flex items-center justify-between rounded-lg border p-4">
                <div>
                  <p className="text-sm font-medium">Multi-factor authentication</p>
                  <p className="text-muted-foreground text-xs">
                    {user?.mfaEnabled ? "Enabled on your account." : "Not enabled."}
                  </p>
                </div>
                <Badge variant={user?.mfaEnabled ? "success" : "neutral"}>
                  {user?.mfaEnabled ? "On" : "Off"}
                </Badge>
              </div>
              <div className="border-border flex items-center justify-between rounded-lg border p-4">
                <div>
                  <p className="text-sm font-medium">Password</p>
                  <p className="text-muted-foreground text-xs">
                    Rotation requires <code className="font-mono">POST /auth/change-password</code>.
                  </p>
                </div>
                <Button variant="outline" size="sm" disabled>
                  Change
                </Button>
              </div>
              <div className="border-border rounded-lg border">
                <BackendPendingState
                  resource="Active sessions"
                  endpoint="GET /auth/sessions"
                  dense
                />
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Access — derived from the local RBAC map, so it is real today */}
        <TabsContent value="access">
          <Card className="max-w-2xl">
            <CardHeader>
              <CardTitle>Access</CardTitle>
              <CardDescription>
                Roles assigned to you and the permissions they grant.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <p className="text-muted-foreground text-xs font-semibold tracking-wide uppercase">
                  Roles
                </p>
                <div className="flex flex-wrap gap-2">
                  {roles.length > 0 ? (
                    roles.map((role) => (
                      <Badge key={role} variant="primary">
                        {role}
                      </Badge>
                    ))
                  ) : (
                    <span className="text-muted-foreground text-sm">None assigned.</span>
                  )}
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-muted-foreground text-xs font-semibold tracking-wide uppercase">
                  Permissions ({permissions.size})
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {[...permissions].sort().map((permission) => (
                    <code
                      key={permission}
                      className="bg-muted text-muted-foreground rounded px-1.5 py-0.5 font-mono text-xs"
                    >
                      {permission}
                    </code>
                  ))}
                </div>
                {roles.length > 0 ? (
                  <p className="text-muted-foreground pt-1 text-xs">
                    Resolved from the role map ({ROLE_PERMISSIONS[roles[0]!]?.length ?? 0} for{" "}
                    {roles[0]}). The backend remains the authority on every call.
                  </p>
                ) : null}
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </>
  );
}

function ThemePreference() {
  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  return (
    <div className="space-y-1.5">
      <Label htmlFor="theme">Theme</Label>
      <Select
        id="theme"
        options={[
          { value: "light", label: "Light" },
          { value: "dark", label: "Dark" },
          { value: "system", label: "Match system" },
        ]}
        value={mounted ? (theme ?? "light") : "light"}
        onChange={(event) => setTheme(event.target.value)}
      />
    </div>
  );
}
