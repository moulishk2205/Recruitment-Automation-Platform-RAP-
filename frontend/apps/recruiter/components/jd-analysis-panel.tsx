"use client";

import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { FileText, Loader2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import type { ParsedJobDescription } from "@/lib/api/contracts/ai";
import type { CreateRequirementValues } from "@/lib/api/contracts/mutations";
import { toUserMessage } from "@/lib/api/errors";
import { aiRequirementService } from "@/lib/api/services/ai.service";
import { features } from "@/lib/config/features";

type EmploymentType = CreateRequirementValues["employmentType"];

/** Form values a pasted JD can pre-fill. Absent means "leave the field alone". */
export interface ParsedJd {
  title?: string;
  location?: string;
  remote?: boolean;
  employmentType?: EmploymentType;
  minExperienceYears?: number;
  rateMin?: number;
  rateMax?: number;
  currency?: string;
  skillsText?: string;
  description?: string;
}

/**
 * Pay above this is read as an annual salary. The form's rate fields are
 * hourly, so an annual band is left for the recruiter rather than pre-filled
 * as a nonsense hourly rate.
 */
const HOURLY_RATE_CEILING = 500;

const TAX_TERM_TO_EMPLOYMENT: Record<string, EmploymentType> = {
  W2: "W2",
  C2C: "C2C",
  "1099": "TEMP_1099",
  TEMP_1099: "TEMP_1099",
};

function employmentTypeFrom(parsed: ParsedJobDescription): EmploymentType | undefined {
  // An explicit single tax term is the most specific signal for US staffing.
  const fromTax = new Set(
    (parsed.taxTerms ?? [])
      .map((t) => TAX_TERM_TO_EMPLOYMENT[t.toUpperCase().replace(/[^A-Z0-9_]/g, "")])
      .filter((t): t is EmploymentType => Boolean(t)),
  );
  if (fromTax.size === 1) return [...fromTax][0];

  const text = (parsed.employmentType ?? "").toLowerCase();
  if (/\bc2c\b|corp[\s-]*to[\s-]*corp/.test(text)) return "C2C";
  if (/\bw-?2\b/.test(text)) return "W2";
  if (/1099/.test(text)) return "TEMP_1099";
  if (/contract|temporary|\btemp\b/.test(text)) return "CONTRACT";
  if (/full[\s-]*time|permanent|\bfte\b/.test(text)) return "FULL_TIME";
  return undefined;
}

function remoteFrom(workMode: string | null | undefined): boolean | undefined {
  if (!workMode) return undefined;
  const mode = workMode.toLowerCase();
  if (/hybrid/.test(mode)) return false;
  if (/remote/.test(mode)) return true;
  return /on[\s-]*site|onsite|in[\s-]*office/.test(mode) ? false : undefined;
}

function uniqueSkills(parsed: ParsedJobDescription): string[] {
  const ordered = [...parsed.mandatorySkills, ...parsed.preferredSkills];
  const source = ordered.length > 0 ? ordered : parsed.skills;
  const seen = new Set<string>();
  return source
    .map((s) => s.trim())
    .filter((s) => s && !seen.has(s.toLowerCase()) && seen.add(s.toLowerCase()));
}

/**
 * Map the agent's extraction onto the form, conservatively: a field is only
 * pre-filled when the JD stated it and it fits the form's meaning. The pasted
 * text always becomes the description, so nothing is lost.
 */
export function toFormPrefill(parsed: ParsedJobDescription, jdText: string): ParsedJd {
  const prefill: ParsedJd = { description: jdText };

  if (parsed.title?.trim()) prefill.title = parsed.title.trim();

  const remote = remoteFrom(parsed.workMode);
  if (remote !== undefined) prefill.remote = remote;

  const location = parsed.location?.trim();
  if (location) prefill.location = location;
  else if (remote) prefill.location = "Remote";

  const employmentType = employmentTypeFrom(parsed);
  if (employmentType) prefill.employmentType = employmentType;

  if (typeof parsed.minExperienceYears === "number" && parsed.minExperienceYears >= 0) {
    prefill.minExperienceYears = parsed.minExperienceYears;
  }

  // The agent may annotate the unit on the currency ("USD/hr", "USD per year").
  const currencyText = parsed.currency?.trim() ?? "";
  const annual = /\/\s*y(ea)?r|annum|annual|per\s+year/i.test(currencyText);
  const hourly = /\/\s*h(ou)?r|hourly|per\s+hour/i.test(currencyText);
  const pay = [parsed.salaryMin, parsed.salaryMax].filter(
    (v): v is number => typeof v === "number" && v > 0,
  );
  if (pay.length > 0 && !annual && (hourly || Math.max(...pay) <= HOURLY_RATE_CEILING)) {
    if (typeof parsed.salaryMin === "number" && parsed.salaryMin > 0) prefill.rateMin = parsed.salaryMin;
    if (typeof parsed.salaryMax === "number" && parsed.salaryMax > 0) prefill.rateMax = parsed.salaryMax;
    const code = currencyText.toUpperCase().match(/\b([A-Z]{3})\b/)?.[1];
    if (code) prefill.currency = code;
  }

  const skills = uniqueSkills(parsed);
  if (skills.length > 0) prefill.skillsText = skills.join(", ");

  return prefill;
}

const FIELD_LABELS: Partial<Record<keyof ParsedJd, string>> = {
  title: "title",
  location: "location",
  remote: "remote",
  employmentType: "employment type",
  minExperienceYears: "experience",
  rateMin: "rate",
  skillsText: "skills",
};

/**
 * "Start from a job description": the recruiter pastes a JD and the
 * requirement agent pre-fills the form.
 *
 * Deliberately never blocks: if the AI service is unavailable the recruiter can
 * still carry the text into the description and fill the form by hand, and the
 * form is fully usable if this panel is ignored entirely.
 */
export function JdAnalysisPanel({ onApply }: { onApply: (parsed: ParsedJd) => void }) {
  const [jd, setJd] = useState("");
  const [expanded, setExpanded] = useState(false);

  const analyse = useMutation({
    mutationFn: (text: string) => aiRequirementService.parseJobDescription(text),
    onSuccess: (parsed, text) => {
      const prefill = toFormPrefill(parsed, text);
      onApply(prefill);
      setExpanded(false);

      const filled = (Object.keys(FIELD_LABELS) as (keyof ParsedJd)[])
        .filter((key) => prefill[key] !== undefined)
        .map((key) => FIELD_LABELS[key]);
      toast.success("Form pre-filled from the job description", {
        description:
          filled.length > 0
            ? `Filled ${filled.join(", ")}. Review every field before creating.`
            : "Nothing structured could be extracted; the text was added as the description.",
      });
    },
  });

  const applyAsDescription = () => {
    onApply({ description: jd.trim() });
    setExpanded(false);
  };

  if (!expanded) {
    return (
      <button
        type="button"
        onClick={() => setExpanded(true)}
        className="border-primary/30 bg-primary/5 hover:bg-primary/10 focus-visible:outline-ring flex w-full cursor-pointer items-center gap-3 rounded-lg border border-dashed p-3 text-left transition-colors focus-visible:outline-2"
      >
        <span className="bg-primary/10 text-primary flex size-8 shrink-0 items-center justify-center rounded-md">
          <FileText className="size-4" aria-hidden="true" />
        </span>
        <span className="min-w-0">
          <span className="block text-sm font-medium">Start from a job description</span>
          <span className="text-muted-foreground block text-xs">
            Paste a JD to pre-fill this form
            {features.aiJdAnalysis ? "" : " — AI extraction is not connected yet"}
          </span>
        </span>
      </button>
    );
  }

  const text = jd.trim();

  return (
    <div className="border-primary/30 bg-primary/5 space-y-3 rounded-lg border border-dashed p-4">
      <div className="flex items-start gap-3">
        <span className="bg-primary/10 text-primary flex size-8 shrink-0 items-center justify-center rounded-md">
          <FileText className="size-4" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">Job description</p>
          <p className="text-muted-foreground text-xs">
            {features.aiJdAnalysis
              ? "The requirement agent extracts title, location, employment type, experience, rate and skills. You review every field before saving."
              : "AI extraction is not connected yet — the text is copied into the description so nothing is lost."}
          </p>
        </div>
      </div>

      <Textarea
        rows={5}
        value={jd}
        onChange={(event) => setJd(event.target.value)}
        placeholder="Paste the full job description here…"
        aria-label="Job description to analyse"
        disabled={analyse.isPending}
      />

      {analyse.isError ? (
        <p role="alert" className="text-destructive text-xs">
          Could not analyse the job description: {toUserMessage(analyse.error)} You can still use
          the text as the description and fill the form by hand.
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        {features.aiJdAnalysis ? (
          <>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={text.length < 20 || analyse.isPending}
              onClick={() => analyse.mutate(text)}
            >
              {analyse.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
              {analyse.isPending ? "Analysing…" : "Analyse and pre-fill"}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={text.length === 0 || analyse.isPending}
              onClick={applyAsDescription}
            >
              Use as description only
            </Button>
          </>
        ) : (
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={text.length === 0}
            onClick={applyAsDescription}
          >
            Use as description
          </Button>
        )}
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={analyse.isPending}
          onClick={() => setExpanded(false)}
        >
          Cancel
        </Button>
      </div>
    </div>
  );
}
