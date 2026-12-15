"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Download, Mail } from "lucide-react";
import { toast } from "sonner";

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
import { PageHeader } from "@/components/shared/page-header";
import { DataToolbar } from "@/components/shared/data-toolbar";
import { DataTable, type DataColumn } from "@/components/shared/data-table";
import { AddCandidateDialog } from "@/apps/recruiter/components/add-candidate-dialog";
import { EmailCandidatesDialog } from "@/apps/recruiter/components/email-candidates-dialog";
import { SourceBadge } from "@/apps/recruiter/components/candidate-provenance";
import type { TalentPoolPerson } from "@/lib/api/contracts/talent-pool";
import type { CandidateSource } from "@/lib/api/contracts/recruitment";
import { talentPoolKeys, talentPoolService } from "@/lib/api/services/talent-pool.service";
import { recruitmentKeys, requirementsService } from "@/lib/api/services/recruitment.services";
import { aiSourcingService } from "@/lib/api/services/ai.service";
import { toUserMessage } from "@/lib/api/errors";
import { ROUTES } from "@/lib/config/routes";
import { downloadCsv } from "@/lib/utils/export-csv";
import { toPublicReqId } from "@/lib/utils/req-id";

const name = (p: TalentPoolPerson) => `${p.firstName} ${p.lastName}`.trim() || "Unnamed";

/** Headline, else email, else the GitHub login they were found under. */
function personLine(p: TalentPoolPerson): string {
  if (p.headline) return p.headline;
  if (p.email) return p.email;
  const login = p.sourceUrl?.match(/github\.com\/([^/?#]+)/i)?.[1];
  if (login) return `@${login} on GitHub`;
  return "No public email";
}

const COLUMNS: readonly DataColumn<TalentPoolPerson>[] = [
  {
    id: "person",
    header: "Person",
    sortValue: (p) => name(p).toLowerCase(),
    cell: (p) => (
      <div className="min-w-0">
        <p className="truncate font-medium">{name(p)}</p>
        <p className="text-muted-foreground truncate text-xs">{personLine(p)}</p>
      </div>
    ),
  },
  {
    id: "matches",
    header: "Matched to",
    sortValue: (p) => Math.max(-1, ...p.matches.map((m) => m.matchScore ?? -1)),
    cell: (p) =>
      p.matches.length === 0 ? (
        <span className="text-muted-foreground text-xs">Not on a requirement</span>
      ) : (
        <ul className="space-y-0.5 text-xs">
          {p.matches.slice(0, 3).map((m) => (
            <li key={m.candidateId} className="flex max-w-[18rem] items-baseline gap-1.5 whitespace-nowrap">
              <Link
                href={ROUTES.recruiter.requirementCandidates(m.reference)}
                onClick={(event) => event.stopPropagation()}
                title={`${m.reference} · ${m.title}`}
                className="min-w-0 truncate hover:underline"
              >
                <span className="font-mono">{m.reference}</span>{" "}
                <span className="text-muted-foreground">{m.title}</span>
              </Link>
              {m.matchScore != null ? <span className="shrink-0 tabular-nums">{m.matchScore}%</span> : null}
            </li>
          ))}
          {p.matches.length > 3 ? <li className="text-muted-foreground">+{p.matches.length - 3} more</li> : null}
        </ul>
      ),
  },
  {
    id: "location",
    header: "Location",
    hideOnMobile: true,
    sortValue: (p) => p.location ?? "",
    cell: (p) => <span className="text-sm">{p.location ?? "—"}</span>,
  },
  {
    id: "skills",
    header: "Skills",
    hideOnMobile: true,
    cell: (p) => (
      <span className="text-muted-foreground text-xs">{p.skills.slice(0, 4).join(", ") || "—"}</span>
    ),
  },
  {
    id: "source",
    header: "Found on",
    hideOnMobile: true,
    cell: (p) => (
      <div className="flex flex-wrap gap-1">
        {p.sources.map((s) => (
          <SourceBadge key={s} source={s as CandidateSource} />
        ))}
      </div>
    ),
  },
  {
    id: "found",
    header: "Last found",
    hideOnMobile: true,
    sortValue: (p) => p.lastFoundAt,
    cell: (p) => <span className="text-muted-foreground text-xs">{new Date(p.lastFoundAt).toLocaleDateString()}</span>,
  },
];

/**
 * Everyone RAP has found, one row per person across all requirements. Use it
 * to look someone up, email people, or put them forward for another role
 * ("Add to requirement") without searching outside again.
 */
export function TalentPoolView() {
  const router = useRouter();
  const pool = useQuery({ queryKey: talentPoolKeys.all, queryFn: talentPoolService.list });
  const [search, setSearch] = useState("");
  const [source, setSource] = useState("");
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [emailIds, setEmailIds] = useState<string[]>([]);
  const [addPeople, setAddPeople] = useState<TalentPoolPerson[]>([]);

  const sources = useMemo(
    () => [...new Set((pool.data ?? []).flatMap((p) => p.sources))].sort(),
    [pool.data],
  );
  const rows = useMemo(() => {
    const term = search.trim().toLowerCase();
    return (pool.data ?? []).filter(
      (p) =>
        (!source || p.sources.includes(source)) &&
        (!term ||
          [name(p), p.email, p.headline, p.location, ...p.skills, ...p.matches.map((m) => m.title)]
            .filter(Boolean)
            .some((v) => String(v).toLowerCase().includes(term))),
    );
  }, [pool.data, search, source]);
  const view = { ...pool, data: rows };
  const byKey = new Map(rows.map((p) => [p.key, p]));

  return (
    <>
      <PageHeader
        title="Talent pool"
        description="Everyone RAP has found, one row per person, with every requirement they match."
        actions={<AddCandidateDialog />}
      />

      <div className="space-y-4">
        <DataToolbar
          searchValue={search}
          onSearchChange={setSearch}
          searchPlaceholder="Search name, skill, location or role…"
          filters={[
            {
              id: "source",
              label: "Found on",
              options: sources.map((s) => ({ value: s, label: s.replace(/_/g, " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase()) })),
              value: source,
              onChange: setSource,
            },
          ]}
          actions={
            <Button
              variant="ghost"
              size="md"
              disabled={rows.length === 0}
              onClick={() => {
                downloadCsv("talent-pool", rows, [
                  { header: "Name", value: (p: TalentPoolPerson) => name(p) },
                  { header: "Email", value: (p: TalentPoolPerson) => p.email ?? "" },
                  { header: "Location", value: (p: TalentPoolPerson) => p.location },
                  { header: "Skills", value: (p: TalentPoolPerson) => p.skills.join("; ") },
                  { header: "Matched to", value: (p: TalentPoolPerson) => p.matches.map((m) => m.reference).join("; ") },
                  { header: "Found on", value: (p: TalentPoolPerson) => p.sources.join("; ") },
                  { header: "Source URL", value: (p: TalentPoolPerson) => p.sourceUrl },
                ]);
                toast.success(`Exported ${rows.length} ${rows.length === 1 ? "person" : "people"}`);
              }}
            >
              <Download aria-hidden="true" />
              <span className="hidden sm:inline">Export</span>
            </Button>
          }
        />

        <DataTable
          columns={COLUMNS}
          query={view}
          resource="People"
          endpoint="GET /talent-pool"
          rowKey={(p) => p.key}
          onRowClick={(p) => router.push(ROUTES.recruiter.candidateDetail(p.candidateId))}
          selection={{
            selected,
            onChange: setSelected,
            actions: (keys) => {
              const people = [...keys].map((k) => byKey.get(k)).filter((p): p is TalentPoolPerson => Boolean(p));
              return (
                <>
                  <Button size="sm" onClick={() => setEmailIds(people.map((p) => p.candidateId))}>
                    <Mail aria-hidden="true" />
                    Email {people.length} {people.length === 1 ? "person" : "people"}
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setAddPeople(people)}>
                    Add to requirement
                  </Button>
                </>
              );
            },
          }}
          emptyTitle={pool.data?.length ? "No one matches these filters" : "Your talent pool is empty"}
          emptyDescription={
            pool.data?.length
              ? "Clear the search or filter."
              : "People appear here once you find candidates for a requirement."
          }
        />
      </div>

      <EmailCandidatesDialog
        open={emailIds.length > 0}
        onOpenChange={(open) => {
          if (!open) setEmailIds([]);
        }}
        candidateIds={emailIds}
      />
      <AddToRequirementDialog
        people={addPeople}
        onClose={() => {
          setAddPeople([]);
          setSelected(new Set());
        }}
      />
    </>
  );
}

/**
 * Rank the chosen people against another requirement. They are scored by the
 * same engine as a search and appear in that requirement's shortlist.
 */
function AddToRequirementDialog({ people, onClose }: { people: TalentPoolPerson[]; onClose: () => void }) {
  const router = useRouter();
  const open = people.length > 0;
  const requirements = useQuery({
    queryKey: recruitmentKeys.requirements(),
    queryFn: () => requirementsService.list(),
    enabled: open,
  });
  const [requirementId, setRequirementId] = useState("");
  const requirement = requirements.data?.find((r) => r.id === requirementId);

  const add = useMutation({
    mutationFn: () =>
      aiSourcingService.start(requirementId, { scope: "pool", candidateIds: people.map((p) => p.candidateId) }),
    onSuccess: () => {
      const reference = requirement ? toPublicReqId(requirement.reference) : "";
      toast.success(`Adding ${people.length} ${people.length === 1 ? "person" : "people"} to ${reference}`, {
        description: "They are being scored now and will appear in its shortlist.",
      });
      onClose();
      if (reference) router.push(ROUTES.recruiter.requirementCandidates(reference));
    },
  });

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? null : onClose())}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add to requirement</DialogTitle>
          <DialogDescription>
            {people.length} {people.length === 1 ? "person" : "people"} will be scored against the requirement
            and added to its shortlist.
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-3">
          <Select
            aria-label="Requirement"
            placeholder="Choose a requirement"
            value={requirementId}
            onChange={(event) => setRequirementId(event.target.value)}
            options={(requirements.data ?? []).map((r) => ({
              value: r.id,
              label: `${toPublicReqId(r.reference)} · ${r.title}`,
            }))}
          />
          {add.isError ? <p className="text-destructive text-sm">{toUserMessage(add.error)}</p> : null}
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!requirementId} loading={add.isPending} onClick={() => add.mutate()}>
            Add {people.length} to {requirement ? toPublicReqId(requirement.reference) : "requirement"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
