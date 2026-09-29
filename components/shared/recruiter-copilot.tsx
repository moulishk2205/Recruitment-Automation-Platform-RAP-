"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useMutation } from "@tanstack/react-query";
import { AlertTriangle, ArrowUp, Sparkles, User } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils/cn";
import { copilotService } from "@/lib/api/services/ai.service";
import type { CopilotAnswer } from "@/lib/api/contracts/ai";
import { ROUTES } from "@/lib/config/routes";

/** One exchange in the session. */
interface Turn {
  question: string;
  answer?: CopilotAnswer;
  error?: string;
  pending: boolean;
}

/**
 * Suggested questions.
 *
 * Deliberately the questions the Copilot can actually answer from RAP data —
 * offering prompts it would have to guess at would teach recruiters to expect
 * answers the system cannot ground.
 */
const SUGGESTIONS = [
  "Why is this candidate ranked #1?",
  "Which candidates need attention?",
  "Show candidates with strong Java but weak AWS",
  "Compare the top two candidates",
  "What should I do next?",
  "Why was this candidate rejected?",
] as const;

export interface RecruiterCopilotProps {
  /** Scopes the candidate pool the Copilot may reason over. */
  requirementId?: string;
  /** Frames questions around one candidate; the full pool is still used. */
  candidateId?: string;
  requirementTitle?: string;
  className?: string;
}

/**
 * Recruiter Copilot.
 *
 * Every answer comes from the backend, which loads the requirement's candidates
 * and hands them to the AI service. Nothing is answered locally, and nothing is
 * cached across questions — so an answer can only ever cite candidates that
 * exist.
 *
 * The panel shows which candidates an answer referenced and links to them, so a
 * recruiter can check the claim against the record instead of taking the prose
 * on trust.
 */
export function RecruiterCopilot({
  requirementId,
  candidateId,
  requirementTitle,
  className,
}: RecruiterCopilotProps) {
  const [question, setQuestion] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  const ask = useMutation({
    mutationFn: (q: string) =>
      copilotService.ask({ question: q, requirementId, candidateId }),
    onMutate: (q) => {
      setTurns((prev) => [...prev, { question: q, pending: true }]);
    },
    onSuccess: (answer) => {
      setTurns((prev) =>
        prev.map((t, i) => (i === prev.length - 1 ? { ...t, answer, pending: false } : t)),
      );
    },
    onError: (error: unknown) => {
      // Surfaced as a failed turn rather than a toast: the recruiter needs to
      // see which question failed, and an unanswered question must never look
      // like an answered one.
      const message =
        error instanceof Error ? error.message : "The Copilot could not answer.";
      setTurns((prev) =>
        prev.map((t, i) =>
          i === prev.length - 1 ? { ...t, error: message, pending: false } : t,
        ),
      );
    },
  });

  function submit(value: string) {
    const trimmed = value.trim();
    if (!trimmed || ask.isPending) return;
    setQuestion("");
    ask.mutate(trimmed);
    inputRef.current?.focus();
  }

  return (
    <section
      aria-label="Recruiter Copilot"
      className={cn("glass-card flex flex-col rounded-xl", className)}
    >
      <header className="flex items-center gap-3 border-b border-border/60 p-4">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-teal-500 to-cyan-500 text-white shadow-lg shadow-teal-500/25">
          <Sparkles className="size-4" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="font-heading text-sm font-semibold">Recruiter Copilot</h2>
          <p className="text-muted-foreground truncate text-xs">
            {requirementTitle
              ? `Answers grounded in ${requirementTitle}`
              : "Answers grounded in this requirement's candidates"}
          </p>
        </div>
      </header>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
        {turns.length === 0 ? (
          <div className="space-y-3">
            <p className="text-muted-foreground text-sm">
              Ask about this requirement&rsquo;s candidates. The Copilot only uses
              RAP data — it will say so when something cannot be answered.
            </p>
            <div className="flex flex-wrap gap-2">
              {SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => submit(s)}
                  className="border-border hover:border-primary/50 hover:bg-muted/50 rounded-full border px-3 py-1.5 text-xs transition-colors"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {turns.map((turn, index) => (
          <div key={index} className="space-y-2">
            <div className="flex justify-end">
              <p className="bg-primary/10 max-w-[85%] rounded-2xl rounded-br-sm px-3.5 py-2 text-sm">
                {turn.question}
              </p>
            </div>

            {turn.pending ? (
              <div className="text-muted-foreground flex items-center gap-2 text-sm">
                <Spinner size="xs" />
                Checking the candidate data…
              </div>
            ) : null}

            {turn.error ? (
              <div className="flex items-start gap-2 rounded-lg bg-rose-500/10 p-3 text-sm text-rose-700 dark:text-rose-300">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <span>{turn.error}</span>
              </div>
            ) : null}

            {turn.answer ? (
              <div className="bg-muted/40 space-y-3 rounded-2xl rounded-bl-sm p-3.5">
                <p className="text-sm whitespace-pre-wrap">{turn.answer.answer}</p>

                {turn.answer.referencedCandidateIds.length > 0 ? (
                  <div className="space-y-1.5">
                    <p className="text-muted-foreground text-xs font-medium">
                      Based on these candidates
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {turn.answer.referencedCandidateIds.map((id) => (
                        <Link
                          key={id}
                          href={ROUTES.recruiter.candidateDetail(id)}
                          className="border-border hover:border-primary/50 hover:bg-background inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-colors"
                        >
                          <User className="size-3" aria-hidden="true" />
                          <span className="font-mono">{id}</span>
                        </Link>
                      ))}
                    </div>
                  </div>
                ) : null}

                {/*
                  Provenance. `deterministic` means the answer was assembled from
                  the data by rules with no model involved — worth distinguishing
                  from a generated phrasing.
                */}
                {turn.answer.meta ? (
                  <p className="text-muted-foreground text-[11px]">
                    {turn.answer.meta.model === "deterministic"
                      ? "Answered directly from RAP data"
                      : `Phrased by ${turn.answer.meta.model} from RAP data`}
                  </p>
                ) : null}
              </div>
            ) : null}
          </div>
        ))}
      </div>

      <form
        className="flex items-center gap-2 border-t border-border/60 p-3"
        onSubmit={(event) => {
          event.preventDefault();
          submit(question);
        }}
      >
        <input
          ref={inputRef}
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          placeholder="Ask about these candidates…"
          aria-label="Ask the Copilot"
          className="bg-background/60 border-border focus:border-primary/50 min-w-0 flex-1 rounded-lg border px-3 py-2 text-sm outline-none transition-colors"
        />
        <Button
          type="submit"
          size="sm"
          disabled={!question.trim() || ask.isPending}
          aria-label="Send question"
        >
          {ask.isPending ? <Spinner size="xs" /> : <ArrowUp className="size-4" />}
        </Button>
      </form>
    </section>
  );
}
