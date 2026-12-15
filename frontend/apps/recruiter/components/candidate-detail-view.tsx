"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { formatDistanceToNow, format } from "date-fns";
import {
  ArrowLeft,
  Briefcase,
  CalendarClock,
  Download,
  ExternalLink,
  Mail,
  MapPin,
  Phone,
  Send,
} from "lucide-react";
import { toast } from "sonner";

import { cn } from "@/lib/utils/cn";
import { Button } from "@/components/ui/button";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { Avatar } from "@/components/ui/avatar";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { AsyncContent, LoadingRows } from "@/components/states";
import { EmptyState } from "@/components/states/empty-state";
import { ErrorState } from "@/components/states/error-state";
import { BackendPendingState } from "@/components/states/backend-pending-state";
import { isBackendPending } from "@/lib/api/errors";
import { Skeleton } from "@/components/ui/skeleton";
import { ROUTES } from "@/lib/config/routes";
import { RecruiterCopilot } from "@/components/shared/recruiter-copilot";
import { InterviewIntelligence } from "@/components/shared/interview-intelligence";
import { CommunicationComposer } from "@/components/shared/communication-composer";
import { matchScoreBand, WORK_AUTH_LABEL } from "@/lib/config/brand";
import {
  CandidateProvenanceCard,
  SourceBadge,
} from "@/apps/recruiter/components/candidate-provenance";
import { downloadCsv } from "@/lib/utils/export-csv";
import {
  candidatesService,
  interviewsService,
  requirementsService,
  submissionsService,
  recruitmentKeys,
} from "@/lib/api/services/recruitment.services";
import type {
  Candidate,
  Interview,
  Requirement,
  Submission,
} from "@/lib/api/contracts/recruitment";
import { FitLedger } from "@/apps/recruiter/components/fit-checks";
import { assessFit } from "@/lib/utils/fit";
import { toPublicReqId } from "@/lib/utils/req-id";
import { contactEmail } from "@/lib/utils/contact";
import { CandidateEmailsCard } from "@/apps/recruiter/components/candidate-emails-card";

const CANDIDATE_ENDPOINT = "GET /candidates/:id";


/**
 * Match quality.
 *
 * Same proportional-bar language as the candidates table and the dashboard
 * funnel, scaled up because this is the one screen where the score is the
 * headline rather than a column.
 *
 * `matchScore` is a bare 0–100 number in the contract. There is no accompanying
 * reasoning, skill breakdown, or confidence field anywhere in the API, so this
 * reports the score and its band and stops there. Inventing "Why this candidate
 * matches" copy would be presenting a fabrication as a system output — on the
 * screen where a recruiter is deciding about a real person.
 */
function MatchQuality({ score }: { score: number | null }) {
  if (score === null) {
    return (
      <div>
        <p className="type-label">AI match</p>
        <p className="type-metric text-muted-foreground mt-1">Not scored</p>
        <p className="type-caption mt-1">
          The matching engine has not evaluated this candidate yet.
        </p>
      </div>
    );
  }

  const band = matchScoreBand(score);

  return (
    <div>
      <p className="type-label">AI match</p>
      <p className={cn("type-metric mt-1", band.className)}>{score}%</p>
      <div
        className="bg-muted mt-2 h-1.5 w-full overflow-hidden rounded-[var(--radius-pill)]"
        role="img"
        aria-label={`${band.label} match, ${score} percent`}
      >
        <div
          className="bg-primary h-full rounded-[var(--radius-pill)]"
          style={{ width: `${score}%` }}
        />
      </div>
      <p className="type-caption mt-1.5">{band.label} match</p>
    </div>
  );
}

/** A labelled fact. Dividers and spacing carry the structure, not more cards. */
function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="py-2.5">
      <dt className="type-label">{label}</dt>
      <dd className="text-foreground mt-0.5 text-sm">{children}</dd>
    </div>
  );
}

/**
 * History, composed from records that carry their own timestamps.
 *
 * There is no candidate activity endpoint. Rather than leave the question
 * "what has happened to this person?" unanswered, this merges the submissions
 * and interviews the API does return and orders them by time. Every row is a
 * real record with a real date — nothing is synthesised to fill the gaps, and
 * the list is simply shorter when less has happened.
 */
type HistoryEvent = {
  id: string;
  at: string;
  icon: typeof Send;
  title: string;
  detail: string;
  actor: string | null;
};

function buildHistory(
  submissions: readonly Submission[],
  interviews: readonly Interview[],
): HistoryEvent[] {
  const events: HistoryEvent[] = [
    ...submissions.map((s) => ({
      id: `sub-${s.id}`,
      at: s.submittedAt,
      icon: Send,
      title: `Submitted to ${s.clientName}`,
      detail: s.requirementTitle,
      actor: s.submittedBy,
    })),
    ...interviews.map((i) => ({
      id: `int-${i.id}`,
      at: i.scheduledAt,
      icon: CalendarClock,
      title: `Round ${i.round} ${i.mode.toLowerCase()} interview`,
      detail: `${i.requirementTitle} · ${i.status.toLowerCase()}`,
      actor: i.interviewers.length > 0 ? i.interviewers.join(", ") : null,
    })),
  ];

  return events.sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());
}

export function CandidateDetailView({ candidateId }: { candidateId: string }) {
  const candidateQuery = useQuery({
    queryKey: recruitmentKeys.candidate(candidateId),
    queryFn: () => candidatesService.getById(candidateId),
  });

  // Both endpoints accept a candidateId filter, so this is a real server-side
  // narrowing rather than fetching everything and discarding most of it.
  const submissionsQuery = useQuery({
    queryKey: recruitmentKeys.submissions({ candidateId } as never),
    queryFn: () => submissionsService.list({ candidateId }),
  });

  const interviewsQuery = useQuery({
    queryKey: recruitmentKeys.interviews({ candidateId } as never),
    queryFn: () => interviewsService.list({ candidateId }),
  });

  // Either source failing means the merged history is incomplete, so it is
  // reported rather than silently rendering the half that succeeded — a
  // timeline missing every interview is worse than one that says it failed.
  const historyError = submissionsQuery.error ?? interviewsQuery.error;

  /*
   * The requirement this candidate is being considered for.
   *
   * Taken from their most recent submission: the candidate DTO carries no
   * requirement id, and submissions are the actual candidate↔requirement link.
   * It scopes the Copilot's candidate pool and gives the interview and message
   * drafts their job context, so the recruiter never pastes an id by hand.
   */
  /*
   * The requirement the candidate was sourced against. The candidate record
   * carries it directly (it was always sent; the contract now keeps it), so the
   * page can hold this person against that requirement's asks.
   */
  const sourcedForId = candidateQuery.data?.requirementId ?? null;
  const requirementQuery = useQuery({
    queryKey: recruitmentKeys.requirement(sourcedForId ?? "none"),
    queryFn: () => requirementsService.getById(sourcedForId!),
    enabled: sourcedForId !== null,
  });
  const requirement: Requirement | null = requirementQuery.data ?? null;

  const linkedRequirementId =
    submissionsQuery.data?.[0]?.requirementId ?? sourcedForId ?? undefined;

  return (
    <div className="enter-fade space-y-6">
      <Link
        href={
          requirement
            ? `${ROUTES.recruiter.requirementDetail(toPublicReqId(requirement.reference))}?candidate=${candidateId}`
            : ROUTES.recruiter.candidates
        }
        className={cn(
          "text-muted-foreground hover:text-foreground inline-flex items-center gap-1.5 text-sm",
          "transition-colors duration-[var(--duration-fast)] ease-[var(--ease-out)]",
          "focus-visible:outline-ring rounded focus-visible:outline-2 focus-visible:outline-offset-2",
        )}
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        {requirement ? (
          <>
            Back to <span className="font-mono">{toPublicReqId(requirement.reference)}</span> shortlist
          </>
        ) : (
          "Talent pool"
        )}
      </Link>

      <AsyncContent
        query={candidateQuery}
        resource="Candidate"
        endpoint={CANDIDATE_ENDPOINT}
        loading={
          <div className="space-y-4">
            <div className="flex items-center gap-4">
              <Skeleton className="size-16 rounded-full" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-6 w-56" />
                <Skeleton className="h-4 w-72" />
              </div>
            </div>
            <Skeleton className="h-40 w-full rounded-lg" />
          </div>
        }
      >
        {(candidate: Candidate) => {
          const fullName = `${candidate.firstName} ${candidate.lastName}`;

          return (
            <>
              {/* Identity. No card — the page itself is this person's record, so
                  wrapping the header in a panel would only add an edge. */}
              <header className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
                <div className="flex min-w-0 items-start gap-4">
                  <Avatar name={fullName} src={candidate.avatarUrl} size="lg" />
                  <div className="min-w-0 space-y-2">
                    <div>
                      <h1 className="type-heading text-foreground truncate">{fullName}</h1>
                      {candidate.headline ? (
                        <p className="text-muted-foreground mt-0.5 text-sm">{candidate.headline}</p>
                      ) : null}
                    </div>

                    <div className="text-muted-foreground flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                      {candidate.location ? (
                        <span className="inline-flex items-center gap-1.5">
                          <MapPin className="size-3.5 shrink-0" aria-hidden="true" />
                          {candidate.location}
                        </span>
                      ) : null}
                      {/* Contact details are rendered as real mail/tel links.
                          There is no messaging endpoint, so this hands off to
                          the recruiter's own client rather than implying RAP
                          can send on their behalf. */}
                      {contactEmail(candidate.email) ? (
                        <a
                          href={`mailto:${candidate.email}`}
                          className="hover:text-foreground focus-visible:outline-ring inline-flex items-center gap-1.5 rounded transition-colors focus-visible:outline-2 focus-visible:outline-offset-2"
                        >
                          <Mail className="size-3.5 shrink-0" aria-hidden="true" />
                          {candidate.email}
                        </a>
                      ) : (
                        <span className="inline-flex items-center gap-1.5">
                          <Mail className="size-3.5 shrink-0" aria-hidden="true" />
                          No public email
                        </span>
                      )}
                      {candidate.phone ? (
                        <a
                          href={`tel:${candidate.phone}`}
                          className="hover:text-foreground focus-visible:outline-ring inline-flex items-center gap-1.5 rounded transition-colors focus-visible:outline-2 focus-visible:outline-offset-2"
                        >
                          <Phone className="size-3.5 shrink-0" aria-hidden="true" />
                          {candidate.phone}
                        </a>
                      ) : null}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      <StatusBadge status={candidate.status} />
                      {candidate.source ? <SourceBadge source={candidate.source} /> : null}
                      {candidate.workAuthorization ? (
                        <Badge variant="neutral">
                          {WORK_AUTH_LABEL[candidate.workAuthorization]}
                        </Badge>
                      ) : null}
                    </div>
                  </div>
                </div>

                {/* Export is the only candidate-scoped action the service layer
                    can actually perform. There is no status mutation, no notes
                    endpoint, and no messaging endpoint, so no button claims
                    otherwise. */}
                <Button
                  variant="outline"
                  size="md"
                  className="shrink-0"
                  onClick={() => {
                    downloadCsv(`candidate-${candidate.id}`, [candidate], [
                      { header: "First name", value: (c: Candidate) => c.firstName },
                      { header: "Last name", value: (c: Candidate) => c.lastName },
                      { header: "Email", value: (c: Candidate) => contactEmail(c.email) ?? "" },
                      { header: "Phone", value: (c: Candidate) => c.phone },
                      { header: "Headline", value: (c: Candidate) => c.headline },
                      { header: "Location", value: (c: Candidate) => c.location },
                      { header: "Status", value: (c: Candidate) => c.status },
                      { header: "Match score", value: (c: Candidate) => c.matchScore },
                      { header: "Experience (yrs)", value: (c: Candidate) => c.experienceYears },
                      { header: "Work auth", value: (c: Candidate) => c.workAuthorization },
                      { header: "Source", value: (c: Candidate) => c.source },
                      { header: "Source URL", value: (c: Candidate) => c.sourceUrl },
                      { header: "Skills", value: (c: Candidate) => c.skills.join("; ") },
                    ]);
                    toast.success("Candidate exported");
                  }}
                >
                  <Download aria-hidden="true" />
                  Export
                </Button>
              </header>

              <div className="grid gap-6 lg:grid-cols-3">
                {/* Primary column */}
                <div className="space-y-6 lg:col-span-2">
                  {requirement ? (
                    <Card>
                      <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0">
                        <div className="min-w-0">
                          <CardTitle>Fit for this requirement</CardTitle>
                          <Link
                            href={ROUTES.recruiter.requirementDetail(
                              toPublicReqId(requirement.reference),
                            )}
                            className="text-muted-foreground hover:text-primary focus-visible:outline-ring mt-1 inline-flex max-w-full items-center gap-1.5 truncate rounded text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2"
                          >
                            <span className="text-primary font-mono text-xs font-semibold">
                              {toPublicReqId(requirement.reference)}
                            </span>
                            <span className="truncate">
                              {requirement.title} · {requirement.clientName}
                            </span>
                          </Link>
                        </div>
                        {candidate.matchScore !== null ? (
                          <div className="shrink-0 text-right">
                            <p className="type-label">AI match</p>
                            <p
                              className={cn(
                                "type-metric",
                                matchScoreBand(candidate.matchScore).className,
                              )}
                            >
                              {candidate.matchScore}%
                            </p>
                            <p className="type-caption">
                              {matchScoreBand(candidate.matchScore).label}
                            </p>
                          </div>
                        ) : null}
                      </CardHeader>
                      <CardContent className="pt-0">
                        <FitLedger fit={assessFit(candidate, requirement)} />
                        {(() => {
                          const required = new Set(
                            requirement.skills.map((s) => s.trim().toLowerCase()),
                          );
                          const other = candidate.skills.filter(
                            (s) => !required.has(s.trim().toLowerCase()),
                          );
                          return other.length > 0 ? (
                            <div className="border-border mt-4 border-t pt-3">
                              <p className="type-label mb-1.5">Other skills on their profile</p>
                              <ul className="flex flex-wrap gap-1.5">
                                {other.map((skill) => (
                                  <li key={skill}>
                                    <Badge variant="neutral">{skill}</Badge>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          ) : null;
                        })()}
                      </CardContent>
                    </Card>
                  ) : (
                  <section>
                    <h2 className="type-title text-foreground mb-2">Skills</h2>
                    {candidate.skills.length > 0 ? (
                      <ul className="flex flex-wrap gap-1.5">
                        {candidate.skills.map((skill) => (
                          <li key={skill}>
                            <Badge variant="neutral">{skill}</Badge>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="type-caption">No skills recorded for this candidate.</p>
                    )}
                  </section>
                  )}

                  <Card>
                    <CardHeader>
                      <CardTitle>History</CardTitle>
                    </CardHeader>
                    <CardContent className="p-0">
                      {submissionsQuery.isPending || interviewsQuery.isPending ? (
                        <div className="p-5">
                          <LoadingRows rows={3} />
                        </div>
                      ) : historyError ? (
                        // History draws on two endpoints, so it cannot use
                        // AsyncContent (which is typed to a single query).
                        // The branch it would have taken is reproduced here so
                        // an unreachable backend still reads as "not wired up
                        // yet" rather than as a failure.
                        isBackendPending(historyError) ? (
                          <BackendPendingState
                            resource="Candidate history"
                            endpoint="GET /submissions · GET /interviews"
                            dense
                          />
                        ) : (
                          <ErrorState
                            error={historyError}
                            dense
                            onRetry={() => {
                              void submissionsQuery.refetch();
                              void interviewsQuery.refetch();
                            }}
                          />
                        )
                      ) : (
                        (() => {
                          const events = buildHistory(
                            submissionsQuery.data ?? [],
                            interviewsQuery.data ?? [],
                          );

                          if (events.length === 0) {
                            return (
                              <EmptyState
                                dense
                                icon={Briefcase}
                                title="Nothing recorded yet"
                                description="Submissions and interviews for this candidate will appear here."
                              />
                            );
                          }

                          return (
                            <ul className="divide-border divide-y">
                              {events.map((event) => {
                                const Icon = event.icon;
                                return (
                                  <li key={event.id} className="flex items-start gap-3 px-5 py-3">
                                    <span className="bg-muted text-muted-foreground mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-[var(--radius-md)]">
                                      <Icon className="size-3.5" aria-hidden="true" />
                                    </span>
                                    <div className="min-w-0 flex-1">
                                      <p className="text-foreground text-sm">{event.title}</p>
                                      <p className="type-caption">{event.detail}</p>
                                      <p className="type-caption flex flex-wrap items-center gap-x-1.5">
                                        {event.actor ? (
                                          <>
                                            <span>{event.actor}</span>
                                            <span aria-hidden="true">·</span>
                                          </>
                                        ) : null}
                                        <time dateTime={event.at} title={format(new Date(event.at), "PPpp")}>
                                          {formatDistanceToNow(new Date(event.at), {
                                            addSuffix: true,
                                          })}
                                        </time>
                                      </p>
                                    </div>
                                  </li>
                                );
                              })}
                            </ul>
                          );
                        })()
                      )}
                    </CardContent>
                  </Card>
                </div>

                {/* Secondary column */}
                <div className="space-y-6">
                  <Card>
                    <CardContent className="space-y-5 p-5">
                      {requirement ? null : <MatchQuality score={candidate.matchScore} />}

                      {/* US staffing facts. "Notice period" sat here: an
                          Indian-market field no US desk screens on. Tax terms
                          and pay rate would belong here too, but no candidate
                          record carries them yet, so no empty slot claims to. */}
                      <dl
                        className={cn(
                          "divide-border divide-y",
                          requirement ? "-my-2.5" : "border-t pt-1",
                        )}
                      >
                        <Fact label="Work authorization">
                          {candidate.workAuthorization ? (
                            WORK_AUTH_LABEL[candidate.workAuthorization]
                          ) : (
                            <span className="text-muted-foreground">Not found</span>
                          )}
                        </Fact>
                        <Fact label="Experience">
                          {candidate.experienceYears !== null ? (
                            `${candidate.experienceYears} years`
                          ) : (
                            <span className="text-muted-foreground">Not found</span>
                          )}
                        </Fact>
                        <Fact label="Last updated">
                          {formatDistanceToNow(new Date(candidate.updatedAt), { addSuffix: true })}
                        </Fact>
                      </dl>
                    </CardContent>
                  </Card>

                  {/* Provenance sits beside the score: before deciding about a
                      sourced person, the recruiter checks where RAP found them
                      and can open that page. */}
                  <CandidateProvenanceCard candidate={candidate} />
                  <CandidateEmailsCard candidateId={candidate.id} />

                  <Card>
                    <CardHeader>
                      <CardTitle>Client submissions</CardTitle>
                    </CardHeader>
                    <CardContent className="p-0">
                      <AsyncContent
                        query={submissionsQuery}
                        resource="Submissions"
                        endpoint="GET /submissions"
                        loading={
                          <div className="p-5">
                            <LoadingRows rows={2} />
                          </div>
                        }
                        dense
                        empty={
                          <EmptyState
                            dense
                            icon={Briefcase}
                            title="Not submitted to a client yet"
                            description="Each submission of this candidate to a client will be listed here."
                          />
                        }
                      >
                        {(submissions: Submission[]) => (
                          <ul className="divide-border divide-y">
                            {submissions.map((submission) => (
                              <li key={submission.id} className="px-5 py-3">
                                {submission.requirementId ? (
                                  <Link
                                    href={ROUTES.recruiter.requirementDetail(
                                      submission.requirementId,
                                    )}
                                    className="group focus-visible:outline-ring block rounded focus-visible:outline-2 focus-visible:outline-offset-2"
                                  >
                                    <p className="text-foreground group-hover:text-primary text-sm font-medium transition-colors">
                                      {submission.requirementTitle}
                                      <ExternalLink
                                        className="ml-1 inline size-3 opacity-0 transition-opacity group-hover:opacity-100"
                                        aria-hidden="true"
                                      />
                                    </p>
                                    <p className="type-caption">{submission.clientName}</p>
                                  </Link>
                                ) : (
                                  <>
                                    <p className="text-foreground text-sm font-medium">
                                      {submission.requirementTitle}
                                    </p>
                                    <p className="type-caption">{submission.clientName}</p>
                                  </>
                                )}
                              </li>
                            ))}
                          </ul>
                        )}
                      </AsyncContent>
                    </CardContent>
                  </Card>
                </div>
              </div>

              {/*
                Recruiter intelligence for this candidate.
                Everything below is scoped to this person and, where relevant,
                to the requirement they were sourced against — so the recruiter
                never has to carry an id between screens.
              */}
              <div className="grid gap-6 lg:grid-cols-2">
                <InterviewIntelligence
                  candidateId={candidateId}
                  requirementId={linkedRequirementId}
                  candidateName={fullName}
                />
                <CommunicationComposer
                  candidateId={candidateId}
                  requirementId={linkedRequirementId}
                  candidateName={fullName}
                />
              </div>

              {/*
                The Copilot needs the requirement to have a candidate pool to
                reason over. Without one it can only answer "no data", so it is
                shown only when this candidate is attached to a requirement.
              */}
              {linkedRequirementId ? (
                <RecruiterCopilot
                  requirementId={linkedRequirementId}
                  candidateId={candidateId}
                  className="h-[32rem]"
                />
              ) : null}
            </>
          );
        }}
      </AsyncContent>
    </div>
  );
}
