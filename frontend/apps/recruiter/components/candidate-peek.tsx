"use client";

import { useEffect, useRef, useState, type CSSProperties, type Ref } from "react";
import Link from "next/link";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { formatDistanceToNow } from "date-fns";
import {
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  Mail,
  PanelRightClose,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { cn } from "@/lib/utils/cn";
import { Button } from "@/components/ui/button";
import { Avatar } from "@/components/ui/avatar";
import { StatusBadge } from "@/components/ui/badge";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { FitLedger } from "@/apps/recruiter/components/fit-checks";
import {
  CandidateProvenanceCard,
  SourceBadge,
} from "@/apps/recruiter/components/candidate-provenance";
import { candidateSecondaryLine } from "@/apps/recruiter/components/candidate-columns";
import { candidatesService, recruitmentKeys } from "@/lib/api/services/recruitment.services";
import { analyticsKeys } from "@/lib/api/services/analytics.service";
import type { Candidate, CandidateStatus, Requirement } from "@/lib/api/contracts/recruitment";
import { matchScoreBand } from "@/lib/config/brand";
import { ROUTES } from "@/lib/config/routes";
import { assessFit } from "@/lib/utils/fit";
import { contactEmail } from "@/lib/utils/contact";

const STATUS_VERB: Record<CandidateStatus, string> = {
  NEW: "Moved back to New",
  IN_PROGRESS: "Marked in progress",
  SHORTLISTED: "Shortlisted",
  REJECTED: "Rejected",
};

/** True when a keypress belongs to a text field, not to the panel. */
function typingInField(event: KeyboardEvent): boolean {
  const el = event.target as HTMLElement | null;
  if (!el) return false;
  return (
    el.isContentEditable ||
    el.tagName === "INPUT" ||
    el.tagName === "TEXTAREA" ||
    el.tagName === "SELECT"
  );
}

/**
 * Review one candidate without leaving the shortlist.
 *
 * Opening a full profile for each of fifteen candidates is fifteen page loads
 * and fifteen trips back to find your place. The panel keeps the list in view,
 * shows what a decision needs (score, fit checks, contact, source), and moves
 * to the next person after a decision, which is how a reviewer works down a
 * list. J and K step through the list; Escape closes.
 *
 * When the recruiter needs the whole list back without losing their place,
 * the panel tucks into a bookmark tab on the right edge: same person, same
 * position, full-width table. The tab (or any row) brings it back.
 */
export function CandidatePeek({
  candidate,
  requirement,
  reqId,
  index,
  total,
  onStep,
  onClose,
  tucked,
  onTuck,
  onUntuck,
}: {
  candidate: Candidate | null;
  requirement: Requirement;
  reqId: string;
  index: number;
  total: number;
  /** -1 previous, +1 next. */
  onStep: (delta: -1 | 1) => void;
  onClose: () => void;
  /** Panel folded into the edge tab, keeping the candidate and position. */
  tucked: boolean;
  onTuck: () => void;
  onUntuck: () => void;
}) {
  const queryClient = useQueryClient();
  const open = candidate !== null && !tucked;
  const tabRef = useRef<HTMLButtonElement>(null);

  // Hold the last candidate so the panel slides out with its content instead
  // of going blank the moment the URL forgets who was open.
  const [held, setHeld] = useState(candidate);
  if (candidate && candidate !== held) setHeld(candidate);
  const shown = candidate ?? held;

  useEffect(() => {
    if (!open) return;
    function onKey(event: KeyboardEvent) {
      if (event.metaKey || event.ctrlKey || event.altKey || typingInField(event)) return;
      if (event.key === "j" || event.key === "J") {
        event.preventDefault();
        onStep(1);
      } else if (event.key === "k" || event.key === "K") {
        event.preventDefault();
        onStep(-1);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onStep]);

  const setStatus = useMutation({
    mutationFn: (vars: { id: string; status: CandidateStatus; previous: CandidateStatus }) =>
      candidatesService.updateStatus(reqId, vars.id, vars.status),
    onSuccess: (_updated, vars) => {
      void queryClient.invalidateQueries({
        queryKey: recruitmentKeys.requirementCandidates(reqId, {}),
        exact: false,
      });
      void queryClient.invalidateQueries({ queryKey: recruitmentKeys.candidate(vars.id) });
      void queryClient.invalidateQueries({ queryKey: analyticsKeys.recruiterDashboard() });
      void queryClient.invalidateQueries({ queryKey: ["candidates"], exact: false });

      const name = candidate ? `${candidate.firstName} ${candidate.lastName}` : "Candidate";
      toast.success(`${STATUS_VERB[vars.status]}: ${name}`, {
        action:
          vars.previous !== vars.status
            ? {
                label: "Undo",
                onClick: () =>
                  setStatus.mutate({ id: vars.id, status: vars.previous, previous: vars.status }),
              }
            : undefined,
      });
    },
    onError: (error: unknown) => {
      toast.error("Could not update the candidate", {
        description: error instanceof Error ? error.message : "The request was rejected.",
      });
    },
  });

  function decide(status: CandidateStatus) {
    if (!candidate) return;
    // Pressing the active decision again takes it back to New.
    const next = candidate.status === status ? "NEW" : status;
    setStatus.mutate({ id: candidate.id, status: next, previous: candidate.status });
    // Deciding moves on: the next person is the next job. Undoing does not.
    if (next !== "NEW" && index < total - 1) onStep(1);
  }

  return (
    <>
      <Sheet open={open} onOpenChange={(next) => (next ? null : onClose())}>
        <SheetContent
          aria-describedby="peek-description"
          // Keep focus on the panel, not the first button, so J/K work at once.
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            (event.currentTarget as HTMLElement | null)?.focus();
          }}
          // Tucked: focus follows the panel into its tab, so the keyboard
          // user can bring it straight back.
          onCloseAutoFocus={(event) => {
            if (!tucked) return;
            event.preventDefault();
            tabRef.current?.focus();
          }}
          // Reaching for the list behind tucks the panel rather than throwing
          // the review away. A toast's Undo is not "the list": leave it alone.
          onInteractOutside={(event) => {
            event.preventDefault();
            const target = event.target as Element | null;
            if (target?.closest?.("[data-sonner-toaster]")) return;
            onTuck();
          }}
          tabIndex={-1}
        >
          {shown ? (
            <PeekBody
              key={shown.id}
              candidate={shown}
              requirement={requirement}
              index={index}
              total={total}
              onStep={onStep}
              onClose={onClose}
              onTuck={onTuck}
              onDecide={decide}
              pending={setStatus.isPending}
            />
          ) : null}
        </SheetContent>
      </Sheet>

      {candidate ? (
        <PeekTab
          ref={tabRef}
          candidate={candidate}
          index={index}
          total={total}
          shown={tucked}
          onOpen={onUntuck}
          onClose={onClose}
        />
      ) : null}
    </>
  );
}

/** Stagger delay for one part of the tab's entrance. */
const tabItem = (ms: number) => ({ "--tab-delay": `${ms}ms` }) as CSSProperties;

/**
 * The panel, folded into a bookmark on the right edge.
 *
 * Arrives just after the panel has left (see `.peek-tab` in globals.css), so
 * it reads as what the panel leaves behind rather than a second widget.
 */
function PeekTab({
  ref,
  candidate,
  index,
  total,
  shown,
  onOpen,
  onClose,
}: {
  ref: Ref<HTMLButtonElement>;
  candidate: Candidate;
  index: number;
  total: number;
  shown: boolean;
  onOpen: () => void;
  onClose: () => void;
}) {
  const fullName = `${candidate.firstName} ${candidate.lastName}`;
  return (
    <div
      className={cn(
        "peek-tab bg-card border-border fixed top-1/2 right-0 z-40 flex w-11 -translate-y-1/2 flex-col items-center",
        "overflow-hidden rounded-l-xl border border-r-0 shadow-[-14px_0_32px_-18px_rgba(15,23,42,0.4)]",
      )}
      data-shown={shown}
      inert={!shown}
    >
      <button
        ref={ref}
        type="button"
        onClick={onOpen}
        className={cn(
          "group flex w-full cursor-pointer flex-col items-center gap-2.5 px-1.5 pt-3 pb-3.5 outline-none",
          "hover:bg-muted/60 focus-visible:bg-muted/60 transition-colors",
          "focus-visible:ring-ring focus-visible:ring-2 focus-visible:ring-inset",
        )}
        aria-label={`Back to reviewing ${fullName}, ${index + 1} of ${total}`}
        title="Back to review"
      >
        <ChevronLeft
          className="peek-tab-item text-muted-foreground size-4 transition-transform duration-200 group-hover:-translate-x-0.5"
          style={tabItem(250)}
          aria-hidden="true"
        />
        <span className="peek-tab-item" style={tabItem(290)}>
          <Avatar name={fullName} src={candidate.avatarUrl} size="sm" />
        </span>
        <span
          className="peek-tab-item text-foreground max-h-36 truncate text-xs font-medium [writing-mode:vertical-rl]"
          style={tabItem(330)}
        >
          {fullName}
        </span>
        <span
          className="peek-tab-item type-caption tabular-nums [writing-mode:vertical-rl]"
          style={tabItem(370)}
        >
          {index + 1} of {total}
        </span>
      </button>
      <span className="bg-border h-px w-6 shrink-0" aria-hidden="true" />
      <button
        type="button"
        onClick={onClose}
        className={cn(
          "peek-tab-item text-muted-foreground hover:text-foreground hover:bg-muted/60 flex h-9 w-full cursor-pointer items-center justify-center outline-none transition-colors",
          "focus-visible:ring-ring focus-visible:ring-2 focus-visible:ring-inset",
        )}
        style={tabItem(410)}
        aria-label="Close review panel"
        title="Close"
      >
        <X className="size-3.5" aria-hidden="true" />
      </button>
    </div>
  );
}

function PeekBody({
  candidate,
  requirement,
  index,
  total,
  onStep,
  onClose,
  onTuck,
  onDecide,
  pending,
}: {
  candidate: Candidate;
  requirement: Requirement;
  index: number;
  total: number;
  onStep: (delta: -1 | 1) => void;
  onClose: () => void;
  onTuck: () => void;
  onDecide: (status: CandidateStatus) => void;
  pending: boolean;
}) {
  const fullName = `${candidate.firstName} ${candidate.lastName}`;
  const fit = assessFit(candidate, requirement);
  const email = contactEmail(candidate.email);
  const band = candidate.matchScore !== null ? matchScoreBand(candidate.matchScore) : null;
  const shortlisted = candidate.status === "SHORTLISTED";
  const rejected = candidate.status === "REJECTED";

  return (
    <>
      {/* Header: position in the list, stepping, close. */}
      <div className="border-border flex shrink-0 items-center justify-between gap-2 border-b px-5 py-2.5">
        <p className="type-caption tabular-nums" aria-live="polite">
          {index + 1} of {total}
        </p>
        <div className="flex items-center gap-0.5">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => onStep(-1)}
            disabled={index === 0}
            aria-label="Previous candidate (K)"
            title="Previous (K)"
          >
            <ChevronUp aria-hidden="true" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => onStep(1)}
            disabled={index >= total - 1}
            aria-label="Next candidate (J)"
            title="Next (J)"
          >
            <ChevronDown aria-hidden="true" />
          </Button>
          <span className="bg-border mx-1.5 h-4 w-px" aria-hidden="true" />
          <Button
            variant="ghost"
            size="icon"
            onClick={onTuck}
            aria-label="Tuck panel away"
            title="Tuck away (keeps your place)"
          >
            <PanelRightClose aria-hidden="true" />
          </Button>
          <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close panel">
            <X aria-hidden="true" />
          </Button>
        </div>
      </div>

      <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto">
        {/* Identity */}
        <div className="enter-fade px-5 pt-5 pb-4">
          <div className="flex items-start gap-3.5">
            <Avatar name={fullName} src={candidate.avatarUrl} size="lg" />
            <div className="min-w-0 flex-1">
              <SheetTitle className="font-heading text-foreground text-xl leading-tight font-semibold tracking-[-0.012em] text-balance">
                {fullName}
              </SheetTitle>
              <SheetDescription id="peek-description" className="text-muted-foreground mt-1 truncate text-sm">
                {candidateSecondaryLine(candidate)}
              </SheetDescription>
              <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                <StatusBadge status={candidate.status} />
                {candidate.source ? <SourceBadge source={candidate.source} /> : null}
              </div>
            </div>
          </div>
        </div>

        {/* Score: the number the list was sorted by, with its band in words. */}
        <div className="border-border mx-5 flex items-end justify-between gap-4 border-y py-4">
          <div>
            <p className="type-label">AI match</p>
            {candidate.matchScore !== null && band ? (
              <p className="mt-1 flex items-baseline gap-2">
                <span className="type-metric text-foreground">{candidate.matchScore}%</span>
                <span className={cn("text-sm font-medium", band.className)}>{band.label}</span>
              </p>
            ) : (
              <p className="text-muted-foreground mt-1 text-sm">Not scored yet</p>
            )}
          </div>
          {candidate.sourcedAt ? (
            <p className="type-caption pb-1 text-right">
              Found{" "}
              {formatDistanceToNow(new Date(candidate.sourcedAt), { addSuffix: true })}
            </p>
          ) : null}
        </div>

        <section className="px-5 py-5" aria-labelledby="peek-fit">
          <h3 id="peek-fit" className="type-title text-foreground mb-3">
            Fit for this requirement
          </h3>
          <FitLedger fit={fit} />
        </section>

        <section className="border-border border-t px-5 py-5" aria-labelledby="peek-contact">
          <h3 id="peek-contact" className="type-title text-foreground mb-2">
            Contact
          </h3>
          {email ? (
            <a
              href={`mailto:${email}`}
              className="text-foreground hover:text-primary focus-visible:outline-ring inline-flex items-center gap-2 rounded text-sm break-all transition-colors focus-visible:outline-2 focus-visible:outline-offset-2"
            >
              <Mail className="text-muted-foreground size-3.5 shrink-0" aria-hidden="true" />
              {email}
            </a>
          ) : (
            <p className="text-muted-foreground text-sm">
              No public email.
              {candidate.sourceUrl
                ? " Their source profile below is the way to reach them."
                : " Add one from their résumé or profile before reaching out."}
            </p>
          )}
        </section>

        <div className="px-5 pb-6">
          <CandidateProvenanceCard candidate={candidate} />
        </div>
      </div>

      {/* Decision bar. The full profile is a link, not a third button: it
          leaves the list, the other two keep you in it. */}
      <div className="border-border bg-card flex shrink-0 items-center justify-between gap-3 border-t px-5 py-3">
        <Link
          href={ROUTES.recruiter.candidateDetail(candidate.id)}
          className="text-muted-foreground hover:text-foreground focus-visible:outline-ring inline-flex items-center gap-1 rounded text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2"
        >
          Full profile
          <ArrowUpRight className="size-3.5" aria-hidden="true" />
        </Link>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="md"
            onClick={() => onDecide("REJECTED")}
            disabled={pending}
            aria-pressed={rejected}
            className={cn(rejected && "text-destructive border-destructive/40")}
          >
            {rejected ? <Check aria-hidden="true" /> : null}
            {rejected ? "Rejected" : "Reject"}
          </Button>
          <Button
            variant={shortlisted ? "secondary" : "primary"}
            size="md"
            onClick={() => onDecide("SHORTLISTED")}
            disabled={pending}
            aria-pressed={shortlisted}
          >
            {shortlisted ? <Check aria-hidden="true" /> : null}
            {shortlisted ? "Shortlisted" : "Shortlist"}
          </Button>
        </div>
      </div>
    </>
  );
}
