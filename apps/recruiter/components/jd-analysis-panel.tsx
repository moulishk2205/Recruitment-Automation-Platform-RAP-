"use client";

import { useState } from "react";
import { Sparkles, WandSparkles } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { features } from "@/lib/config/features";

export interface ParsedJd {
  title?: string;
  skillsText?: string;
  description?: string;
}

/**
 * "Analyse JD" — the seam where the AI requirement-analysis agent will plug in.
 *
 * The surrounding workflow is complete today: a recruiter can paste a JD and
 * push it into the form. What is deferred is only the *intelligence* — extracting
 * title, skills, seniority and salary from prose. Until `features.aiJdAnalysis`
 * is enabled, the panel offers a plain "use this text as the description" action
 * and says plainly that parsing is not connected.
 *
 * Deliberately never blocks: the requirement form is fully usable if this panel
 * is ignored entirely.
 */
export function JdAnalysisPanel({ onApply }: { onApply: (parsed: ParsedJd) => void }) {
  const [jd, setJd] = useState("");
  const [expanded, setExpanded] = useState(false);

  if (!expanded) {
    return (
      <button
        type="button"
        onClick={() => setExpanded(true)}
        className="border-primary/30 bg-primary/5 hover:bg-primary/10 focus-visible:outline-ring flex w-full cursor-pointer items-center gap-3 rounded-lg border border-dashed p-3 text-left transition-colors focus-visible:outline-2"
      >
        <span className="bg-primary/10 text-primary flex size-8 shrink-0 items-center justify-center rounded-md">
          <WandSparkles className="size-4" aria-hidden="true" />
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

  return (
    <div className="border-primary/30 bg-primary/5 space-y-3 rounded-lg border border-dashed p-4">
      <div className="flex items-start gap-3">
        <span className="bg-primary/10 text-primary flex size-8 shrink-0 items-center justify-center rounded-md">
          <WandSparkles className="size-4" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">Job description</p>
          <p className="text-muted-foreground text-xs">
            {features.aiJdAnalysis
              ? "The requirement agent will extract title, skills, seniority and rate."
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
      />

      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={jd.trim().length === 0}
          onClick={() => {
            // Without the AI service there is no extraction to do; carrying the
            // text into the description is honest and still useful.
            onApply({ description: jd.trim() });
            setExpanded(false);
          }}
        >
          <Sparkles aria-hidden="true" />
          {features.aiJdAnalysis ? "Analyse and pre-fill" : "Use as description"}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setExpanded(false)}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
