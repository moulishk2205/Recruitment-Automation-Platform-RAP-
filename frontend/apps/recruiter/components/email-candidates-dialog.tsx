"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Select } from "@/components/ui/select";
import { isMailConfigured, type OutreachSendResult } from "@/lib/api/contracts/email";
import { toUserMessage } from "@/lib/api/errors";
import {
  emailKeys,
  emailTemplatesService,
  mailSettingsService,
  outreachService,
} from "@/lib/api/services/email.services";
import { SENDER_SETTINGS_HREF, TEMPLATE_SETTINGS_HREF } from "@/apps/recruiter/components/outreach-status";

export interface EmailCandidatesDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  candidateIds: readonly string[];
  /** Public RQ id or UUID. Without it, each candidate's own requirement is used. */
  requirementId?: string;
}

/**
 * Send one personalised email to each selected candidate.
 *
 * Nothing is sent until the recruiter presses the button that states the
 * exact number of emails and the sending address. The preview is the server's
 * own rendering, so what is shown is what goes out.
 */
export function EmailCandidatesDialog({ open, onOpenChange, candidateIds, requirementId }: EmailCandidatesDialogProps) {
  const queryClient = useQueryClient();
  const settings = useQuery({ queryKey: emailKeys.mailSettings(), queryFn: mailSettingsService.get, enabled: open });
  const templates = useQuery({ queryKey: emailKeys.templates(), queryFn: emailTemplatesService.list, enabled: open });

  const [templateId, setTemplateId] = useState<string>("");
  const [index, setIndex] = useState(0);
  const [result, setResult] = useState<OutreachSendResult | null>(null);
  // One key per opening: a retried or double-clicked send is never sent twice.
  const idempotencyKey = useMemo(() => (open ? crypto.randomUUID() : ""), [open]);

  useEffect(() => {
    if (open) {
      setResult(null);
      setIndex(0);
    }
  }, [open]);
  useEffect(() => {
    if (!templateId && templates.data?.[0]) setTemplateId(templates.data[0].id);
  }, [templates.data, templateId]);

  const configured = isMailConfigured(settings.data) && (settings.data?.hasPassword ?? false);
  const previewRequest = { templateId, candidateIds, requirementId };
  const preview = useQuery({
    queryKey: emailKeys.preview(previewRequest),
    queryFn: () => outreachService.preview(previewRequest),
    enabled: open && Boolean(templateId) && candidateIds.length > 0,
  });

  const recipients = preview.data?.recipients ?? [];
  const sendable = recipients.filter((r) => r.sendable);
  const current = recipients[Math.min(index, Math.max(recipients.length - 1, 0))];

  const send = useMutation({
    mutationFn: () => outreachService.send({ ...previewRequest, idempotencyKey }),
    onSuccess: (sent) => {
      setResult(sent);
      void queryClient.invalidateQueries({ queryKey: ["email", "outreach"] });
    },
  });

  const names = new Map(recipients.map((r) => [r.candidateId, r.name]));
  const count = sendable.length;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="xl">
        <DialogHeader>
          <DialogTitle>Email {candidateIds.length} {candidateIds.length === 1 ? "candidate" : "candidates"}</DialogTitle>
          <DialogDescription>
            Each person gets their own copy with their name and details filled in.
          </DialogDescription>
        </DialogHeader>

        <DialogBody className="space-y-4">
          {settings.isLoading || templates.isLoading ? (
            <p className="text-muted-foreground text-sm">Loading…</p>
          ) : !configured ? (
            <p className="text-sm">
              Set up the address emails are sent from before sending.{" "}
              <Link className="text-primary underline" href={SENDER_SETTINGS_HREF}>
                Open sender settings
              </Link>
            </p>
          ) : (templates.data ?? []).length === 0 ? (
            <p className="text-sm">
              Add an email template first.{" "}
              <Link className="text-primary underline" href={TEMPLATE_SETTINGS_HREF}>
                Open email templates
              </Link>
            </p>
          ) : result ? (
            <SendSummary result={result} names={names} />
          ) : (
            <>
              <div className="grid gap-1.5 sm:max-w-sm">
                <label htmlFor="outreach-template" className="text-sm font-medium">
                  Template
                </label>
                <Select
                  id="outreach-template"
                  value={templateId}
                  onChange={(event) => {
                    setTemplateId(event.target.value);
                    setIndex(0);
                  }}
                  options={(templates.data ?? []).map((t) => ({ value: t.id, label: t.name }))}
                />
              </div>

              {preview.isLoading ? (
                <p className="text-muted-foreground text-sm">Preparing each email…</p>
              ) : preview.isError ? (
                <p className="text-destructive text-sm">{toUserMessage(preview.error)}</p>
              ) : (
                <div className="grid gap-4 md:grid-cols-[minmax(0,240px)_1fr]">
                  <ul className="border-border max-h-80 divide-y overflow-auto rounded-md border text-sm">
                    {recipients.map((r, i) => (
                      <li key={r.candidateId}>
                        <button
                          type="button"
                          onClick={() => setIndex(i)}
                          className={`w-full px-3 py-2 text-left ${i === index ? "bg-muted" : "hover:bg-muted/50"}`}
                        >
                          <span className="block truncate font-medium">{r.name}</span>
                          <span className={`block truncate text-xs ${r.sendable ? "text-muted-foreground" : "text-warning"}`}>
                            {r.sendable ? r.email : `Skipped: ${r.reason}`}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>

                  {current ? (
                    <div className="border-border min-w-0 rounded-md border">
                      <div className="border-border flex items-center justify-between gap-2 border-b px-3 py-2 text-xs">
                        <span className="text-muted-foreground truncate">
                          To: {current.email ?? "no address"} · {index + 1} of {recipients.length}
                        </span>
                        <span className="flex gap-1">
                          <Button size="icon" variant="ghost" aria-label="Previous recipient" disabled={index === 0}
                            onClick={() => setIndex((i) => Math.max(0, i - 1))} className="size-7">
                            <ChevronLeft aria-hidden="true" />
                          </Button>
                          <Button size="icon" variant="ghost" aria-label="Next recipient" disabled={index >= recipients.length - 1}
                            onClick={() => setIndex((i) => Math.min(recipients.length - 1, i + 1))} className="size-7">
                            <ChevronRight aria-hidden="true" />
                          </Button>
                        </span>
                      </div>
                      <div className="space-y-2 p-3 text-sm">
                        <p className="font-medium">{current.subject || "(no subject)"}</p>
                        <p className="whitespace-pre-wrap">{current.body}</p>
                      </div>
                    </div>
                  ) : null}
                </div>
              )}

              {send.isError ? <p className="text-destructive text-sm">{toUserMessage(send.error)}</p> : null}
            </>
          )}
        </DialogBody>

        <DialogFooter>
          {result ? (
            <Button onClick={() => onOpenChange(false)}>Done</Button>
          ) : (
            <>
              <Button variant="ghost" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              {configured && (templates.data ?? []).length > 0 ? (
                <Button disabled={count === 0 || preview.isLoading} loading={send.isPending} onClick={() => send.mutate()}>
                  Send {count} {count === 1 ? "email" : "emails"} from {settings.data?.fromEmail}
                </Button>
              ) : null}
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function SendSummary({ result, names }: { result: OutreachSendResult; names: Map<string, string> }) {
  return (
    <div className="space-y-3 text-sm">
      {result.dryRun ? (
        <p className="bg-muted rounded-md p-3">
          Dry run: RAP rendered and logged these emails but did not deliver them (EMAIL_DRY_RUN is on).
        </p>
      ) : null}
      <p>
        <strong>{result.sent}</strong> sent · <strong>{result.skipped.length}</strong> skipped ·{" "}
        <strong>{result.failed.length}</strong> failed
      </p>
      {result.failed.length > 0 ? (
        <ul className="text-destructive list-disc space-y-1 pl-5">
          {result.failed.map((f) => (
            <li key={f.candidateId}>
              {names.get(f.candidateId) ?? f.candidateId}: {f.error}
            </li>
          ))}
        </ul>
      ) : null}
      {result.skipped.length > 0 ? (
        <ul className="text-muted-foreground list-disc space-y-1 pl-5">
          {result.skipped.map((s) => (
            <li key={s.candidateId}>
              {names.get(s.candidateId) ?? s.candidateId}: {s.reason}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
