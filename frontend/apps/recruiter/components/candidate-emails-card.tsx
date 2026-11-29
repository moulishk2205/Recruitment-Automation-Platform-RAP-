"use client";

import { useQuery } from "@tanstack/react-query";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { toUserMessage } from "@/lib/api/errors";
import { emailKeys, outreachService } from "@/lib/api/services/email.services";
import { OutreachStatusBadge } from "@/apps/recruiter/components/outreach-status";

/** Every outreach email RAP sent (or skipped) for this candidate, newest first. */
export function CandidateEmailsCard({ candidateId }: { candidateId: string }) {
  const emails = useQuery({
    queryKey: emailKeys.outreach({ candidateId }),
    queryFn: () => outreachService.list({ candidateId }),
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Emails</CardTitle>
      </CardHeader>
      <CardContent>
        {emails.isLoading ? (
          <p className="text-muted-foreground text-sm">Loading…</p>
        ) : emails.isError ? (
          <p className="text-destructive text-sm">{toUserMessage(emails.error)}</p>
        ) : (emails.data ?? []).length === 0 ? (
          <p className="text-muted-foreground text-sm">No emails sent to this candidate yet.</p>
        ) : (
          <ul className="divide-border divide-y text-sm">
            {(emails.data ?? []).map((email) => (
              <li key={email.id} className="flex items-start justify-between gap-3 py-2">
                <div className="min-w-0">
                  <p className="truncate font-medium">{email.subject || "(no subject)"}</p>
                  <p className="text-muted-foreground text-xs">
                    {new Date(email.sentAt).toLocaleString()}
                    {email.sentByName ? ` · by ${email.sentByName}` : ""}
                    {email.toEmail ? ` · to ${email.toEmail}` : ""}
                  </p>
                  {email.error ? <p className="text-muted-foreground mt-0.5 text-xs">{email.error}</p> : null}
                </div>
                <OutreachStatusBadge status={email.status} />
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
