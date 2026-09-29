"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Video } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHeader } from "@/components/shared/page-header";
import { DataToolbar } from "@/components/shared/data-toolbar";
import { AsyncContent, LoadingRows } from "@/components/states";
import { interviewsService, recruitmentKeys } from "@/lib/api/services/recruitment.services";
import type { Interview } from "@/lib/api/contracts/recruitment";
import { matchesInterviewScope, matchesSearch } from "@/lib/utils/client-filters";
import { ScheduleInterviewDialog } from "@/apps/recruiter/components/schedule-interview-dialog";

const ENDPOINT = "GET /interviews";

const MODE_OPTIONS = [
  { value: "VIDEO", label: "Video" },
  { value: "PHONE", label: "Phone" },
  { value: "ONSITE", label: "Onsite" },
] as const;

type Scope = "upcoming" | "today" | "past";

export function InterviewsView() {
  const [scope, setScope] = useState<Scope>("upcoming");
  const [search, setSearch] = useState("");
  const [mode, setMode] = useState("");

  // The API's `status` is the interview *state* enum (SCHEDULED, CONFIRMED, …).
  // Upcoming/Today/Past is a time window it does not model, and sending
  // `status=upcoming` is rejected with a 400 — so scope, mode and search all
  // narrow the loaded rows locally.
  const query = useQuery({
    queryKey: recruitmentKeys.interviews(),
    queryFn: () => interviewsService.list(),
  });

  const filtered = useMemo(
    () =>
      (query.data ?? []).filter(
        (row) =>
          matchesInterviewScope(row.scheduledAt, scope) &&
          (mode === "" || row.mode === mode) &&
          matchesSearch(row, search, [
            "candidateName",
            "requirementTitle",
            "clientName",
            "interviewers",
          ]),
      ),
    [query.data, scope, mode, search],
  );

  const view = { ...query, data: filtered };

  return (
    <>
      <PageHeader
        title="Interviews"
        description="Scheduled conversations across your active requirements."
        actions={<ScheduleInterviewDialog />}
      />

      <div className="space-y-4">
        <Tabs value={scope} onValueChange={(value) => setScope(value as Scope)}>
          <TabsList>
            <TabsTrigger value="upcoming">Upcoming</TabsTrigger>
            <TabsTrigger value="today">Today</TabsTrigger>
            <TabsTrigger value="past">Past</TabsTrigger>
          </TabsList>
        </Tabs>

        <DataToolbar
          searchValue={search}
          onSearchChange={setSearch}
          searchPlaceholder="Search by candidate or requirement…"
          filters={[
            { id: "mode", label: "Mode", options: MODE_OPTIONS, value: mode, onChange: setMode },
          ]}
        />

        <Card>
          <CardHeader>
            <CardTitle>
              {scope === "upcoming" ? "Upcoming" : scope === "today" ? "Today" : "Past"} interviews
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <AsyncContent
              query={view}
              resource="Interviews"
              endpoint={ENDPOINT}
              loading={
                <div className="p-5">
                  <LoadingRows rows={4} />
                </div>
              }
              empty={
                <p className="text-muted-foreground px-5 py-12 text-center text-sm">
                  No interviews in this view.
                </p>
              }
              dense
            >
              {(interviews: readonly Interview[]) => (
                <ul className="divide-border divide-y">
                  {interviews.map((interview) => (
                    <li key={interview.id} className="flex items-center gap-4 px-5 py-4">
                      <div className="min-w-0 flex-1">
                        <p className="text-foreground truncate font-medium">
                          {interview.candidateName}
                        </p>
                        <p className="text-muted-foreground truncate text-xs">
                          {interview.requirementTitle} · {interview.clientName}
                        </p>
                      </div>
                      <Badge variant="neutral">Round {interview.round}</Badge>
                      <Badge variant="primary">{interview.mode}</Badge>
                      {interview.meetingUrl ? (
                        <Button variant="ghost" size="icon" aria-label="Join meeting">
                          <Video aria-hidden="true" />
                        </Button>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </AsyncContent>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
