"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronRight, Download, Link2, Mail, Search, Upload } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { DataToolbar } from "@/components/shared/data-toolbar";
import { DataTable } from "@/components/shared/data-table";
import {
  MATCH_BANDS,
  matchBandOf,
  missingFactsNote,
  REQUIREMENT_CANDIDATE_COLUMNS,
  requirementShortlistColumns,
} from "@/apps/recruiter/components/candidate-columns";
import { CandidatePeek } from "@/apps/recruiter/components/candidate-peek";
import { EmptyState, ErrorState, LoadingCards, LoadingTable } from "@/components/states";
import { AiSourcingProgress } from "@/components/shared/ai-sourcing-progress";
import { RecruiterCopilot } from "@/components/shared/recruiter-copilot";
import { ImportUrlsDialog } from "@/apps/recruiter/components/import-urls-dialog";
import { UploadResumesDialog } from "@/apps/recruiter/components/upload-resumes-dialog";
import { XraySearchMenu } from "@/apps/recruiter/components/xray-search-menu";
import {
  candidatesService,
  recruitmentKeys,
  requirementsService,
} from "@/lib/api/services/recruitment.services";
import type { Candidate, Requirement } from "@/lib/api/contracts/recruitment";
import { aiKeys, aiSourcingService } from "@/lib/api/services/ai.service";
import { isTerminal } from "@/lib/api/contracts/ai";
import { downloadCsv } from "@/lib/utils/export-csv";
import { matchesReqId, toPublicReqId } from "@/lib/utils/req-id";
import { ROUTES } from "@/lib/config/routes";
import { Skeleton } from "@/components/ui/skeleton";
import { contactEmail } from "@/lib/utils/contact";
import { EmailCandidatesDialog } from "@/apps/recruiter/components/email-candidates-dialog";
import { PipelineView } from "@/apps/recruiter/components/pipeline-view";
import {
  RequirementDetails,
  RequirementOutreach,
} from "@/apps/recruiter/components/requirement-tabs";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

/** "ON_HOLD" → "On hold". */
const humanise = (value: string) =>
  value.charAt(0) + value.slice(1).toLowerCase().replace(/_/g, " ");

const STATUS_OPTIONS = [
  { value: "NEW", label: "New" },
  { value: "IN_PROGRESS", label: "In progress" },
  { value: "SHORTLISTED", label: "Shortlisted" },
  { value: "REJECTED", label: "Rejected" },
] as const;

/**
 * A requirement's dedicated candidate workspace.
 *
 * One component serves every requirement — the `reqId` route parameter selects
 * which. Candidates shown here are scoped to this requirement only; search,
 * filters and export never reach across requirements.
 *
 * Scoping is done by the backend. `GET /requirements/:reqId/candidates` applies
 * the requirement, the filters and the free-text search in one query, so this
 * screen no longer downloads the whole candidate table to narrow it in the
 * browser — and there is only one implementation of "which candidates match".
 */
export function RequirementWorkspaceView({ reqId }: { reqId: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const [search, setSearch] = useState(searchParams.get("q") ?? "");
  const [status, setStatus] = useState(searchParams.get("status") ?? "");
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [emailIds, setEmailIds] = useState<string[]>([]);
  const [tab, setTab] = useState(searchParams.get("tab") ?? "shortlist");
  const queryClient = useQueryClient();
  /** Set once the recruiter starts a run, so the progress panel is shown. */
  const [watchingJob, setWatchingJob] = useState(false);
  /**
   * Which manual-sourcing dialog is open. Owned here rather than by each
   * dialog because two places open them (the toolbar and the empty state) and
   * because a dialog must outlive the empty state it was opened from: the first
   * import fills the list, which swaps the empty state for the table.
   */
  const [dialog, setDialog] = useState<"urls" | "upload" | null>(null);

  /*
   * Search now travels to the server, so it is debounced: without this every
   * keystroke would be its own request and its own cache entry. 250ms is below
   * the point where typing feels like it is waiting, and well above a burst of
   * fast keystrokes.
   */
  const [debouncedSearch, setDebouncedSearch] = useState(search);
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 250);
    return () => clearTimeout(timer);
  }, [search]);

  /*
   * Filter state lives in the URL, matching the global Candidates page, so a
   * filtered requirement view can be reloaded, bookmarked, or handed to a
   * colleague. `replace` keeps one history entry rather than one per keystroke.
   */
  useEffect(() => {
    const params = new URLSearchParams();
    if (search) params.set("q", search);
    if (status) params.set("status", status);
    const keep = searchParams.get("candidate");
    if (keep) params.set("candidate", keep);
    const tabParam = searchParams.get("tab");
    if (tabParam) params.set("tab", tabParam);
    const next = params.toString();
    if (next === searchParams.toString()) return;
    router.replace(next ? `${pathname}?${next}` : pathname, { scroll: false });
  }, [search, status, pathname, router, searchParams]);

  const requirements = useQuery({
    queryKey: recruitmentKeys.requirements(),
    queryFn: () => requirementsService.list(),
  });

  const requirement: Requirement | undefined = useMemo(
    () => (requirements.data ?? []).find((r) => r.id === reqId || matchesReqId(r, reqId)),
    [requirements.data, reqId],
  );

  /*
   * The scoped endpoint resolves `reqId` itself — it accepts the public
   * RQ-YY-NNNNNNN reference as well as the internal id — so this no longer
   * waits for the requirement lookup before it can run.
   */
  const candidates = useQuery({
    queryKey: recruitmentKeys.requirementCandidates(reqId, {
      status,
      search: debouncedSearch,
    }),
    queryFn: () =>
      candidatesService.listForRequirement(reqId, {
        status: status || undefined,
        search: debouncedSearch || undefined,
      }),
  });

  // The server already applied the requirement, the status filter and the
  // search, so what came back is exactly what the table shows and what an
  // export should contain. No second, client-side notion of 'matching'.
  const rows = useMemo(() => candidates.data ?? [], [candidates.data]);
  const view = candidates;
  const publicId = requirement ? toPublicReqId(requirement.reference) : reqId;

  /*
   * Candidate presentation comes from the shared module, so this table and the
   * global Candidates table are the same table with a different query behind
   * it. It previously kept its own copy, which had drifted: raw work-auth
   * enums, no sorting, no selection, and no way to open the candidate.
   *
   * REQ_ID, email and phone are dropped rather than restyled. Every row in a
   * requirement-scoped list carries the same REQ_ID, so the column repeats one
   * value down the page; contact details belong on the candidate's own record,
   * which is now one click away.
   */
  const columns = useMemo(
    () => (requirement ? requirementShortlistColumns(requirement, rows) : REQUIREMENT_CANDIDATE_COLUMNS),
    [requirement, rows],
  );
  const groups = useMemo(() => ({ of: matchBandOf, order: MATCH_BANDS }), []);

  /*
   * Side panel. The open candidate lives in the URL (?candidate=) so a reload,
   * the Back button and a pasted link all land on the same person.
   */
  const peekId = searchParams.get("candidate");
  const [order, setOrder] = useState<readonly string[]>([]);
  const onRowsOrdered = useCallback((keys: readonly string[]) => {
    setOrder((prev) =>
      prev.length === keys.length && prev.every((k, i) => k === keys[i]) ? prev : keys,
    );
  }, []);
  const setPeek = useCallback(
    (id: string | null) => {
      const params = new URLSearchParams(searchParams.toString());
      if (id) params.set("candidate", id);
      else params.delete("candidate");
      const next = params.toString();
      router.replace(next ? `${pathname}?${next}` : pathname, { scroll: false });
    },
    [pathname, router, searchParams],
  );
  // Tucked is a view choice, not a location, so it stays out of the URL: a
  // reload or a shared link opens the panel. It is held against the candidate
  // it was tucked on, so it clears in the same render the URL does; a plain
  // flag would briefly reopen the panel while the URL caught up.
  const [tuckedId, setTuckedId] = useState<string | null>(null);
  if (peekId === null && tuckedId !== null) setTuckedId(null);
  const peekTucked = peekId !== null && tuckedId === peekId;
  const peekIndex = peekId ? order.indexOf(peekId) : -1;
  const peekCandidate = peekId ? (rows.find((r) => r.id === peekId) ?? null) : null;
  const stepPeek = useCallback(
    (delta: -1 | 1) => {
      if (peekIndex < 0) return;
      const nextId = order[peekIndex + delta];
      if (nextId) setPeek(nextId);
    },
    [order, peekIndex, setPeek],
  );

  /**
   * The requirement's latest sourcing job.
   *
   * Polled only while a job is in flight — a finished job cannot change, so
   * continuing to poll would be pure load. `refetchInterval` returning false
   * stops it.
   */
  const sourcingJob = useQuery({
    queryKey: aiKeys.sourcingJob(reqId),
    queryFn: () => aiSourcingService.latestForRequirement(reqId),
    refetchInterval: (query) => {
      const job = query.state.data;
      if (!job) return false;
      return isTerminal(job.status) ? false : 2000;
    },
  });

  const job = sourcingJob.data ?? null;
  const jobRunning = job !== null && !isTerminal(job.status);

  /*
   * When a run finishes, the candidate list is stale: the AI service has just
   * written new candidates against this requirement. Invalidate rather than
   * merging the job output into the table, so the table keeps exactly one
   * source of truth — the backend.
   */
  useEffect(() => {
    if (job && job.status === "SUCCEEDED") {
      queryClient.invalidateQueries({
        queryKey: recruitmentKeys.requirementCandidates(reqId, {}),
        exact: false,
      });
    }
  }, [job?.status, job?.id, queryClient, reqId]);

  /**
   * Start a real sourcing run.
   *
   * This previously advanced a stepper on a `setTimeout` and then reported that
   * nothing was connected. It now creates an AiJob on the backend, which
   * dispatches the full requirement context to the AI service and reports
   * completion back through the job callback.
   */
  const startSourcing = useMutation({
    mutationFn: (scope: "all" | "pool" = "all") => aiSourcingService.start(reqId, { scope }),
    onSuccess: (result) => {
      setWatchingJob(true);
      void sourcingJob.refetch();

      if (result.dispatched) {
        toast.success("Searching for candidates", {
          description: `Searching candidate sources for ${publicId}.`,
        });
      } else {
        // Honest about the degraded case: the job exists and is queued, but the
        // AI service did not accept it.
        toast.warning("Sourcing queued", {
          description: result.note ?? "The AI service is not reachable; the job is queued.",
        });
      }
    },
    onError: (error: unknown) => {
      toast.error("Could not start the search", {
        description: error instanceof Error ? error.message : "The request was rejected.",
      });
    },
  });

  /* ----------------------------------------------------------- header ---- */
  const header = (
    <div className="mb-6 space-y-3">
      <nav aria-label="Breadcrumb">
        <ol className="text-muted-foreground flex items-center gap-1.5 text-xs">
          <li>
            <Link
              href={ROUTES.recruiter.requirements}
              className="hover:text-foreground transition-colors"
            >
              Requirements
            </Link>
          </li>
          <ChevronRight className="size-3" aria-hidden="true" />
          <li className="text-foreground font-mono font-medium">{publicId}</li>
        </ol>
      </nav>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-1">
          <p className="text-primary font-mono text-sm font-semibold">{publicId}</p>
          {requirements.isPending ? (
            <Skeleton className="h-9 w-72" />
          ) : (
            <h1 className="font-heading truncate text-4xl font-extrabold tracking-tight">
              {requirement?.title ?? "Requirement not found"}
            </h1>
          )}
          {requirement ? (
            <p className="text-muted-foreground text-sm">
              Requirement from{" "}
              <span className="text-foreground font-medium">{requirement.clientName}</span>
              {" · "}
              {requirement.location}
              {requirement.remote ? " · Remote" : ""}
              {" · "}
              {requirement.openings} opening{requirement.openings === 1 ? "" : "s"}
            </p>
          ) : null}
        </div>

        {requirement ? (
          <div className="flex shrink-0 items-center gap-2">
            {/* Sentence case: "OPEN" and "MEDIUM" were raw enum values. */}
            <Badge variant="primary">{humanise(requirement.status)}</Badge>
            <Badge
              variant={
                requirement.priority === "CRITICAL" || requirement.priority === "HIGH"
                  ? "warning"
                  : "neutral"
              }
            >
              {humanise(requirement.priority)} priority
            </Badge>
          </div>
        ) : null}
      </div>
    </div>
  );

  /*
   * Manual sourcing, beside "Run AI Sourcing": links the recruiter found
   * (Add from URL), files they downloaded (Upload resumes), and ready-made web
   * searches that open in their own browser (X-ray search).
   */
  const manualSourcingActions = requirement ? (
    <>
      <Button
        variant="outline"
        size="md"
        onClick={() => setDialog("urls")}
        aria-label="Add from URL"
        title="Import candidates from public web pages"
      >
        <Link2 aria-hidden="true" />
        <span className="hidden sm:inline">Add from URL</span>
      </Button>
      <Button
        variant="outline"
        size="md"
        onClick={() => setDialog("upload")}
        aria-label="Upload resumes"
        title="Add résumé files to the inbox the next sourcing run reads"
      >
        <Upload aria-hidden="true" />
        <span className="hidden sm:inline">Upload resumes</span>
      </Button>
      <XraySearchMenu requirement={requirement} />
    </>
  ) : null;

  const dialogs = (
    <>
      <ImportUrlsDialog
        open={dialog === "urls"}
        onOpenChange={(open) => setDialog(open ? "urls" : null)}
        reqId={reqId}
        requirementLabel={publicId}
        onOpenUpload={() => setDialog("upload")}
      />
      <UploadResumesDialog
        open={dialog === "upload"}
        onOpenChange={(open) => setDialog(open ? "upload" : null)}
        onRunSourcing={() => {
          setDialog(null);
          startSourcing.mutate("all");
        }}
        sourcingStarting={startSourcing.isPending}
        sourcingRunning={jobRunning}
      />
    </>
  );

  /* ------------------------------------------------------------ states --- */
  if (requirements.isPending) {
    return (
      <>
        {header}
        <LoadingCards count={1} />
        <div className="mt-4">
          <LoadingTable rows={5} columns={6} />
        </div>
      </>
    );
  }

  if (requirements.isError) {
    return (
      <>
        {header}
        <ErrorState error={requirements.error} onRetry={() => void requirements.refetch()} />
      </>
    );
  }

  if (!requirement) {
    return (
      <>
        {header}
        <EmptyState
          icon={Search}
          title={`No requirement matches ${reqId}`}
          description="It may have been closed, or the link may be incorrect."
          action={{ label: "Back to Requirements", onClick: () => history.back() }}
        />
      </>
    );
  }

  // Show the progress panel while a run is in flight, and for the run the
  // recruiter just started so they see its outcome rather than a silent return
  // to the table.
  const progressContent =
    job && (jobRunning || watchingJob) ? (
      <>
        <AiSourcingProgress job={job} reqId={publicId} />
        {isTerminal(job.status) ? (
          <div className="mt-4">
            <Button variant="secondary" size="sm" onClick={() => setWatchingJob(false)}>
              View candidates
            </Button>
          </div>
        ) : null}
      </>
    ) : null;

  const hasCandidates = (candidates.data ?? []).length > 0;

  const shortlistContent = (
    <>
      {!hasCandidates && candidates.isSuccess ? (
        // First entry into a requirement: one obvious next action, with the
        // manual routes beneath it for sources the run can't reach.
        <div className="border-border rounded-lg border border-dashed py-16">
          <EmptyState
            icon={Search}
            title="No candidates have been sourced yet"
            description={`Find candidates searches public sources and your talent pool for ${requirement.title}.`}
            action={{
              label: "Find candidates",
              onClick: () => startSourcing.mutate("all"),
            }}
          />
          <div className="flex flex-col items-center gap-2 px-6">
            <p className="text-muted-foreground text-sm">Or add candidates yourself</p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              {manualSourcingActions}
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-end gap-2">
            {manualSourcingActions}
            <Button
              variant="outline"
              size="md"
              onClick={() => startSourcing.mutate("pool")}
              disabled={startSourcing.isPending || jobRunning}
              title="Rank people already in RAP against this requirement. No outside search."
            >
              Check talent pool
            </Button>
            <Button
              size="md"
              onClick={() => startSourcing.mutate("all")}
              disabled={startSourcing.isPending || jobRunning}
              title={
                jobRunning
                  ? "A sourcing run is already in progress for this requirement"
                  : "Search public sources and your talent pool for this requirement"
              }
            >
              <Search aria-hidden="true" />
              {jobRunning
                ? "Search in progress"
                : startSourcing.isPending
                  ? "Starting…"
                  : "Find candidates"}
            </Button>
          </div>

          <DataToolbar
            searchValue={search}
            onSearchChange={setSearch}
            searchPlaceholder="Search within this requirement…"
            filters={[
              {
                id: "status",
                label: "Status",
                options: STATUS_OPTIONS,
                value: status,
                onChange: setStatus,
              },
            ]}
            actions={
              <>
                <Button
                  variant="ghost"
                  size="md"
                  disabled={rows.length === 0}
                  onClick={() => {
                    downloadCsv(`candidates-${publicId}`, rows, [
                      { header: "REQ_ID", value: () => publicId },
                      { header: "First name", value: (c: Candidate) => c.firstName },
                      { header: "Last name", value: (c: Candidate) => c.lastName },
                      { header: "AI match", value: (c: Candidate) => c.matchScore },
                      { header: "Experience (yrs)", value: (c: Candidate) => c.experienceYears },
                      { header: "Location", value: (c: Candidate) => c.location },
                      { header: "Work auth", value: (c: Candidate) => c.workAuthorization },
                      { header: "Email", value: (c: Candidate) => contactEmail(c.email) ?? "" },
                      { header: "Phone", value: (c: Candidate) => c.phone },
                      { header: "Status", value: (c: Candidate) => c.status },
                      { header: "Source", value: (c: Candidate) => c.source },
                      { header: "Source URL", value: (c: Candidate) => c.sourceUrl },
                    ]);
                    toast.success(
                      `Exported ${rows.length} ${rows.length === 1 ? "candidate" : "candidates"} for ${publicId}`,
                    );
                  }}
                >
                  <Download aria-hidden="true" />
                  <span className="hidden sm:inline">Export</span>
                </Button>
              </>
            }
          />

          <DataTable
            columns={columns}
            query={view}
            resource="Candidates"
            endpoint="GET /candidates"
            rowKey={(row) => row.id}
            // The same canonical detail route the global Candidates list uses.
            // One candidate, one record, regardless of how it was reached.
            // Opens the side panel; the full profile is one link away inside
            // it. Keeps the recruiter's place in the list.
            onRowClick={(row) => {
              setTuckedId(null);
              setPeek(row.id);
            }}
            groups={groups}
            activeRowKey={peekId}
            onRowsOrdered={onRowsOrdered}
            footnote={missingFactsNote(rows)}
            selection={{
              selected,
              onChange: setSelected,
              // Export only, matching the global list: the backend exposes no
              // bulk mutation, so no bulk button claims one.
              actions: (ids) => (
                <>
                  <Button size="sm" onClick={() => setEmailIds([...ids])}>
                    <Mail aria-hidden="true" />
                    Email {ids.size} {ids.size === 1 ? "candidate" : "candidates"}
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      const chosen = rows.filter((r) => ids.has(r.id));
                      downloadCsv(`candidates-${publicId}-selected`, chosen, [
                        { header: "REQ_ID", value: () => publicId },
                        { header: "First name", value: (c: Candidate) => c.firstName },
                        { header: "Last name", value: (c: Candidate) => c.lastName },
                        { header: "Email", value: (c: Candidate) => contactEmail(c.email) ?? "" },
                        { header: "AI match", value: (c: Candidate) => c.matchScore },
                        { header: "Status", value: (c: Candidate) => c.status },
                      ]);
                      toast.success(
                        `Exported ${chosen.length} ${chosen.length === 1 ? "candidate" : "candidates"}`,
                      );
                    }}
                  >
                    <Download aria-hidden="true" />
                    Export selected
                  </Button>
                </>
              ),
            }}
            emptyTitle="No candidates match these filters"
            emptyDescription="Adjust the filters, or find candidates, add from URL or upload resumes."
          />
          <CandidatePeek
            candidate={peekCandidate}
            requirement={requirement}
            reqId={reqId}
            index={Math.max(peekIndex, 0)}
            total={order.length}
            onStep={stepPeek}
            onClose={() => setPeek(null)}
            tucked={peekTucked}
            onTuck={() => setTuckedId(peekId)}
            onUntuck={() => setTuckedId(null)}
          />
          <EmailCandidatesDialog
            open={emailIds.length > 0}
            onOpenChange={(open) => {
              if (!open) setEmailIds([]);
            }}
            candidateIds={emailIds}
            requirementId={reqId}
          />

          {/*
            Copilot, scoped to this requirement.
            It sits with the candidate table on purpose: the questions a
            recruiter asks ("why is this one first?", "who should I contact?")
            are about the rows they are looking at, and sending them to a
            separate page would mean carrying ids across screens.
          */}
          <RecruiterCopilot
            requirementId={reqId}
            requirementTitle={requirement?.title}
            className="h-[30rem]"
          />
        </div>
      )}
    </>
  );

  const shortlistCount = (candidates.data ?? []).length;

  return (
    <>
      {header}
      {dialogs}
      <Tabs
        value={tab}
        onValueChange={(next) => {
          setTab(next);
          const params = new URLSearchParams(searchParams.toString());
          if (next === "shortlist") params.delete("tab");
          else params.set("tab", next);
          router.replace(`${pathname}${params.size ? `?${params}` : ""}`, { scroll: false });
        }}
      >
        <TabsList>
          <TabsTrigger value="shortlist">
            Shortlist{shortlistCount ? ` (${shortlistCount})` : ""}
          </TabsTrigger>
          <TabsTrigger value="pipeline">Pipeline</TabsTrigger>
          <TabsTrigger value="outreach">Outreach</TabsTrigger>
          <TabsTrigger value="details">Details</TabsTrigger>
        </TabsList>
        <TabsContent value="shortlist" className="mt-4">
          {progressContent ?? shortlistContent}
        </TabsContent>
        <TabsContent value="pipeline" className="mt-4">
          <PipelineView requirementId={requirement.id} />
        </TabsContent>
        <TabsContent value="outreach" className="mt-4">
          <RequirementOutreach reqId={reqId} candidates={candidates.data ?? []} />
        </TabsContent>
        <TabsContent value="details" className="mt-4">
          <RequirementDetails requirement={requirement} />
        </TabsContent>
      </Tabs>
    </>
  );
}
