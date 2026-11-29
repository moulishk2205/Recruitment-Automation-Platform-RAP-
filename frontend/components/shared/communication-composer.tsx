"use client";

import { useEffect, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { AlertTriangle, Copy, FileText, Mail, MessageSquare } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils/cn";
import { communicationService } from "@/lib/api/services/ai.service";
import type {
  CommunicationChannel,
  CommunicationPurpose,
} from "@/lib/api/contracts/ai";

const PURPOSES: ReadonlyArray<{ value: CommunicationPurpose; label: string }> = [
  { value: "initial_outreach", label: "Initial outreach" },
  { value: "follow_up", label: "Follow-up" },
  { value: "interview_invitation", label: "Interview invitation" },
  { value: "status_update", label: "Status update" },
  { value: "re_engagement", label: "Re-engagement" },
  { value: "rejection", label: "Rejection" },
];

export interface CommunicationComposerProps {
  candidateId: string;
  requirementId?: string;
  candidateName?: string;
  className?: string;
}

/**
 * Draft candidate communication.
 *
 * **Drafting only — this component cannot send.** The backend endpoint it calls
 * has no delivery path, and the UI never claims otherwise: the draft is
 * explicitly labelled as unsent, and the only actions are copy and edit.
 *
 * That separation is deliberate rather than incidental. Delivery is owned by
 * the backend's notification service and first outreach requires a human to
 * approve it; a "Send" button here would either lie or bypass that rule.
 */
export function CommunicationComposer({
  candidateId,
  requirementId,
  candidateName,
  className,
}: CommunicationComposerProps) {
  const [channel, setChannel] = useState<CommunicationChannel>("EMAIL");
  const [purpose, setPurpose] = useState<CommunicationPurpose>("initial_outreach");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");

  const generate = useMutation({
    mutationFn: () =>
      communicationService.draft({ candidateId, requirementId, channel, purpose }),
    onSuccess: (draft) => {
      setSubject(draft.subject ?? "");
      setBody(draft.body);
    },
  });

  // A channel or purpose change invalidates the draft on screen. Leaving stale
  // text under a new selection would misrepresent what was generated.
  useEffect(() => {
    setSubject("");
    setBody("");
    generate.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channel, purpose, candidateId]);

  async function copy() {
    const text = channel === "EMAIL" && subject ? `${subject}\n\n${body}` : body;
    try {
      await navigator.clipboard.writeText(text);
      toast.success("Draft copied");
    } catch {
      toast.error("Could not copy to the clipboard");
    }
  }

  return (
    <section
      aria-label="Candidate communication"
      className={cn("glass-card space-y-4 rounded-lg p-5", className)}
    >
      <header>
        <h2 className="font-heading text-sm font-semibold">Communication</h2>
        <p className="text-muted-foreground text-xs">
          Draft a message
          {candidateName ? ` to ${candidateName}` : ""}. Review before sending.
        </p>
      </header>

      <div className="flex flex-wrap gap-3">
        <div className="space-y-1.5">
          <label className="text-muted-foreground text-xs font-medium">Channel</label>
          <div className="flex gap-1.5">
            {(["EMAIL", "SMS"] as const).map((value) => {
              const Icon = value === "EMAIL" ? Mail : MessageSquare;
              return (
                <button
                  key={value}
                  type="button"
                  onClick={() => setChannel(value)}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs transition-colors",
                    channel === value
                      ? "border-primary/50 bg-primary/10 text-foreground"
                      : "border-border text-muted-foreground hover:bg-muted/50",
                  )}
                >
                  <Icon className="size-3.5" aria-hidden="true" />
                  {value === "EMAIL" ? "Email" : "SMS"}
                </button>
              );
            })}
          </div>
        </div>

        <div className="min-w-[12rem] flex-1 space-y-1.5">
          <label
            htmlFor="communication-purpose"
            className="text-muted-foreground text-xs font-medium"
          >
            Purpose
          </label>
          <select
            id="communication-purpose"
            value={purpose}
            onChange={(event) =>
              setPurpose(event.target.value as CommunicationPurpose)
            }
            className="bg-background/60 border-border w-full rounded-lg border px-3 py-1.5 text-sm"
          >
            {PURPOSES.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      <Button
        size="sm"
        onClick={() => generate.mutate()}
        disabled={generate.isPending}
      >
        {generate.isPending ? <Spinner size="xs" /> : <FileText className="size-4" />}
        {body ? "Regenerate draft" : "Generate draft"}
      </Button>

      {generate.isError ? (
        <div className="flex items-start gap-2 rounded-lg bg-rose-500/10 p-3 text-sm text-rose-700 dark:text-rose-300">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>
            {generate.error instanceof Error
              ? generate.error.message
              : "The draft could not be generated."}
          </span>
        </div>
      ) : null}

      {body ? (
        <div className="space-y-3">
          {channel === "EMAIL" ? (
            <div className="space-y-1.5">
              <label
                htmlFor="draft-subject"
                className="text-muted-foreground text-xs font-medium"
              >
                Subject
              </label>
              <input
                id="draft-subject"
                value={subject}
                onChange={(event) => setSubject(event.target.value)}
                className="bg-background/60 border-border w-full rounded-lg border px-3 py-2 text-sm"
              />
            </div>
          ) : null}

          <div className="space-y-1.5">
            <label
              htmlFor="draft-body"
              className="text-muted-foreground text-xs font-medium"
            >
              Message
              {channel === "SMS" ? (
                <span
                  className={cn(
                    "ml-2 tabular-nums",
                    body.length > 320 ? "text-rose-600" : "",
                  )}
                >
                  {body.length}/320
                </span>
              ) : null}
            </label>
            <textarea
              id="draft-body"
              value={body}
              onChange={(event) => setBody(event.target.value)}
              rows={channel === "SMS" ? 4 : 12}
              className="bg-background/60 border-border w-full rounded-lg border px-3 py-2 font-mono text-sm leading-relaxed"
            />
          </div>

          {/*
            Unambiguous status. The recruiter must never be able to believe a
            message reached the candidate when only a draft exists.
          */}
          <div className="flex flex-wrap items-center gap-2 rounded-lg bg-amber-500/10 p-3 text-sm text-amber-800 dark:text-amber-200">
            <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
            <span className="flex-1">
              This is a draft. Nothing has been sent to the candidate.
            </span>
            <Button size="sm" variant="secondary" onClick={copy}>
              <Copy className="size-3.5" aria-hidden="true" />
              Copy
            </Button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
