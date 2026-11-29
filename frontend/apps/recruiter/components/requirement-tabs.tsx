"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";

import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import type { Candidate, Requirement } from "@/lib/api/contracts/recruitment";
import { toUserMessage } from "@/lib/api/errors";
import { emailKeys, outreachService } from "@/lib/api/services/email.services";
import { ROUTES } from "@/lib/config/routes";
import { OutreachStatusBadge } from "@/apps/recruiter/components/outreach-status";

/** Every email sent for this requirement, newest first. */
export function RequirementOutreach({ reqId, candidates }: { reqId: string; candidates: readonly Candidate[] }) {
  const emails = useQuery({
    queryKey: emailKeys.outreach({ requirementId: reqId }),
    queryFn: () => outreachService.list({ requirementId: reqId }),
  });
  const names = new Map(candidates.map((c) => [c.id, `${c.firstName} ${c.lastName}`.trim()]));

  if (emails.isLoading) return <p className="text-muted-foreground text-sm">Loading…</p>;
  if (emails.isError) return <p className="text-destructive text-sm">{toUserMessage(emails.error)}</p>;
  if ((emails.data ?? []).length === 0) {
    return (
      <p className="text-muted-foreground border-border rounded-md border border-dashed p-6 text-sm">
        No emails sent for this requirement yet. Select candidates in the shortlist and choose{" "}
        <strong>Email candidates</strong>.
      </p>
    );
  }

  return (
    <Card>
      <CardContent className="p-0">
        <table className="w-full text-sm">
          <thead className="text-muted-foreground border-border border-b text-left text-xs">
            <tr>
              <th className="px-4 py-2 font-medium">Candidate</th>
              <th className="px-4 py-2 font-medium">Subject</th>
              <th className="px-4 py-2 font-medium">Sent</th>
              <th className="px-4 py-2 font-medium">Status</th>
            </tr>
          </thead>
          <tbody className="divide-border divide-y">
            {(emails.data ?? []).map((email) => (
              <tr key={email.id}>
                <td className="px-4 py-2">
                  <Link className="hover:underline" href={ROUTES.recruiter.candidateDetail(email.candidateId)}>
                    {names.get(email.candidateId) || email.toEmail || "Candidate"}
                  </Link>
                  {email.toEmail ? <p className="text-muted-foreground text-xs">{email.toEmail}</p> : null}
                </td>
                <td className="max-w-xs truncate px-4 py-2">{email.subject || "(no subject)"}</td>
                <td className="text-muted-foreground px-4 py-2 text-xs whitespace-nowrap">
                  {new Date(email.sentAt).toLocaleString()}
                  {email.sentByName ? <span className="block">by {email.sentByName}</span> : null}
                </td>
                <td className="px-4 py-2">
                  <OutreachStatusBadge status={email.status} />
                  {email.error ? <p className="text-muted-foreground mt-1 text-xs">{email.error}</p> : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </CardContent>
    </Card>
  );
}

const EMPLOYMENT_LABEL: Record<string, string> = {
  FULL_TIME: "Full-time",
  CONTRACT: "Contract",
  W2: "W2",
  C2C: "C2C",
  TEMP_1099: "1099",
};

/** The requirement as entered: what sourcing and outreach are based on. */
export function RequirementDetails({ requirement }: { requirement: Requirement }) {
  const rate =
    requirement.rateMin != null || requirement.rateMax != null
      ? `${requirement.rateMin ?? "?"}–${requirement.rateMax ?? "?"} ${requirement.currency}/hr`
      : "Not set";

  const rows: [string, React.ReactNode][] = [
    ["Client", requirement.clientName],
    ["Location", `${requirement.location}${requirement.remote ? " · Remote" : ""}`],
    ["Employment", EMPLOYMENT_LABEL[requirement.employmentType] ?? requirement.employmentType],
    ["Openings", `${requirement.submittedCount} submitted of ${requirement.openings}`],
    ["Minimum experience", requirement.minExperienceYears != null ? `${requirement.minExperienceYears} years` : "Not set"],
    ["Rate", rate],
    ["Target close", requirement.targetCloseDate ? new Date(requirement.targetCloseDate).toLocaleDateString() : "Not set"],
    ["Owner", requirement.ownerName ?? "Unassigned"],
    ["Created", new Date(requirement.createdAt).toLocaleDateString()],
  ];

  return (
    <Card className="max-w-3xl">
      <CardContent className="space-y-6 pt-6">
        <dl className="grid gap-x-8 gap-y-3 text-sm sm:grid-cols-2">
          {rows.map(([label, value]) => (
            <div key={label} className="flex justify-between gap-4 sm:block">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="font-medium">{value}</dd>
            </div>
          ))}
        </dl>
        <div className="space-y-2">
          <p className="text-muted-foreground text-sm">Skills searched for</p>
          {requirement.skills.length ? (
            <div className="flex flex-wrap gap-1.5">
              {requirement.skills.map((skill) => (
                <Badge key={skill} variant="neutral">
                  {skill}
                </Badge>
              ))}
            </div>
          ) : (
            <p className="text-sm">None listed. Sourcing uses the job title only.</p>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
