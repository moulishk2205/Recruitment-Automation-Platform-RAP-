"use client";

import { useEffect, useState } from "react";
import { Check } from "lucide-react";

import { cn } from "@/lib/utils/cn";

/**
 * The sign-in panel's one proof asset: a small, looping picture of what RAP
 * does with a requirement. It reads the job description, searches its
 * sources, ranks what it found and hands the shortlist to the recruiter.
 *
 * Honest by construction. Nothing is fetched before sign-in, the people are
 * abstract bars rather than invented names, and there are no scores. Only real
 * RAP vocabulary appears: the fields the parser extracts, the sources RAP
 * actually searches, the skill tally and the match bands from the shortlist.
 *
 * Motion is transform and opacity only. The loop stops when the tab is hidden,
 * when the panel is not on screen (below lg it is not rendered), and entirely
 * under prefers-reduced-motion, which shows the finished state instead.
 */

type Phase = "read" | "search" | "rank" | "review" | "reset";

interface Frame {
  phase: Phase;
  /** Extracted fields shown so far. */
  fields: number;
  /** Sources finished searching. The next one is the one being searched. */
  sources: number;
  /** Candidate rows that have arrived. */
  rows: number;
}

const FIELDS = ["Skills", "Location", "Experience", "Work authorization"] as const;
const SOURCES = ["GitHub", "Hacker News", "Talent pool", "Resume inbox"] as const;

const STEPS: readonly { phase: Exclude<Phase, "reset">; label: string; status: string }[] = [
  { phase: "read", label: "Read", status: "Reading the job description" },
  { phase: "search", label: "Search", status: "Searching 4 sources" },
  { phase: "rank", label: "Rank", status: "Ranking by fit" },
  { phase: "review", label: "Review", status: "Ready for your review" },
];

/**
 * Four abstract candidates, in the order they arrive. `rank` is where each
 * settles once ranked; `listed` is how many of the 3 required skills the tally
 * shows. Bands follow the tally so the picture stays internally consistent.
 */
const ROWS = [
  { rank: 2, listed: 2, band: "Strong", name: "46%", handle: "30%" },
  { rank: 0, listed: 3, band: "Excellent", name: "38%", handle: "26%" },
  { rank: 3, listed: 1, band: "Moderate", name: "52%", handle: "34%" },
  { rank: 1, listed: 3, band: "Excellent", name: "34%", handle: "28%" },
] as const;

const FINAL: Frame = { phase: "review", fields: 4, sources: 4, rows: 4 };
const START: Frame = { phase: "read", fields: 0, sources: 0, rows: 0 };

/** [ms from cycle start, change]. The last entry restarts the cycle. */
const TIMELINE: readonly [number, Partial<Frame>][] = [
  [550, { fields: 1 }],
  [850, { fields: 2 }],
  [1150, { fields: 3 }],
  [1450, { fields: 4 }],
  [2300, { phase: "search" }],
  [2850, { sources: 1, rows: 1 }],
  [3400, { sources: 2, rows: 2 }],
  [3950, { sources: 3, rows: 3 }],
  [4500, { sources: 4, rows: 4 }],
  [5000, { phase: "rank" }],
  [6500, { phase: "review" }],
  [9400, { phase: "reset" }],
];
const CYCLE_MS = 10_000;

/** Row pitch in px; rows are positioned by transform so ranking can animate. */
const ROW_PITCH = 40;

function useStageFrame(): Frame {
  const [frame, setFrame] = useState<Frame>(START);

  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    const wide = window.matchMedia("(min-width: 1024px)");
    let timers: ReturnType<typeof setTimeout>[] = [];

    const stop = () => {
      for (const t of timers) clearTimeout(t);
      timers = [];
    };

    const run = () => {
      stop();
      if (reduce.matches) {
        setFrame(FINAL);
        return;
      }
      if (document.hidden || !wide.matches) return;

      setFrame(START);
      for (const [at, change] of TIMELINE) {
        timers.push(setTimeout(() => setFrame((f) => ({ ...f, ...change })), at));
      }
      timers.push(setTimeout(run, CYCLE_MS));
    };

    run();
    document.addEventListener("visibilitychange", run);
    reduce.addEventListener("change", run);
    wide.addEventListener("change", run);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", run);
      reduce.removeEventListener("change", run);
      wide.removeEventListener("change", run);
    };
  }, []);

  return frame;
}

export function AuthStage() {
  const frame = useStageFrame();
  const { phase } = frame;
  const stepIndex = Math.max(
    0,
    STEPS.findIndex((s) => s.phase === phase),
  );
  const status = (phase === "reset" ? STEPS[STEPS.length - 1] : STEPS[stepIndex])?.status ?? "";
  const ranked = phase === "rank" || phase === "review";
  const fading = phase === "reset";

  return (
    <div className="w-full max-w-[30rem]">
      {/* Screen readers get the point of the picture, not the picture. */}
      <p className="sr-only">
        RAP reads a job description, searches GitHub, Hacker News, your talent pool and your
        resume inbox, then ranks the candidates it finds for you to review.
      </p>

      <div aria-hidden="true" className="stage-window">
        {/* Title bar: what RAP is doing right now. */}
        <div className="flex h-11 items-center justify-between border-b border-white/[0.07] px-4">
          <span className="text-[0.6875rem] font-medium tracking-[0.08em] text-white/45 uppercase">
            Requirement
          </span>
          <span className="flex items-center gap-2 text-xs text-white/70">
            <span
              className={cn(
                "size-1.5 rounded-full",
                phase === "review" ? "bg-brand-teal" : "bg-brand-gold stage-pulse",
              )}
            />
            <span key={status} className="stage-swap">
              {status}
            </span>
          </span>
        </div>

        <div className={cn("stage-body space-y-3.5 p-4", fading && "opacity-0")}>
          {/* Read: the description is scanned and its fields come out. */}
          <section className="space-y-2.5">
            <div className={cn("stage-scan space-y-1.5", phase === "read" && "is-scanning")}>
              <span className="block h-1.5 w-[92%] rounded-full bg-white/[0.09]" />
              <span className="block h-1.5 w-[78%] rounded-full bg-white/[0.09]" />
              <span className="block h-1.5 w-[64%] rounded-full bg-white/[0.09]" />
            </div>
            <div className="flex flex-wrap gap-1.5">
              {FIELDS.map((field, i) => (
                <span
                  key={field}
                  className={cn(
                    "stage-chip rounded-[5px] px-2 py-0.5 text-[0.6875rem] text-white/80 ring-1 ring-white/[0.12] ring-inset",
                    i < frame.fields && "is-in",
                  )}
                >
                  {field}
                </span>
              ))}
            </div>
          </section>

          {/* Search: each source lights up while it is searched, then ticks. */}
          <section className="flex flex-wrap gap-x-4 gap-y-1.5 border-y border-white/[0.06] py-3">
            {SOURCES.map((source, i) => {
              const done = i < frame.sources;
              const active = phase === "search" && i === frame.sources;
              return (
                <span
                  key={source}
                  className={cn(
                    "flex items-center gap-1.5 text-xs transition-colors duration-300",
                    done ? "text-white/80" : active ? "text-white" : "text-white/35",
                  )}
                >
                  <span className="grid size-3.5 place-items-center">
                    {done ? (
                      <Check className="text-brand-teal stage-pop size-3.5" strokeWidth={2.5} />
                    ) : (
                      <span
                        className={cn(
                          "size-1.5 rounded-full",
                          active ? "bg-brand-gold stage-pulse" : "bg-white/20",
                        )}
                      />
                    )}
                  </span>
                  {source}
                </span>
              );
            })}
          </section>

          {/* Rank: rows arrive as found, then move into order. */}
          <section className="relative" style={{ height: ROW_PITCH * ROWS.length - 8 }}>
            {ROWS.map((row, i) => {
              const slot = ranked ? row.rank : i;
              const top = ranked && row.rank === 0 && phase === "review";
              return (
                <div
                  key={i}
                  className={cn(
                    "stage-row absolute inset-x-0 top-0 flex h-8 items-center gap-3 rounded-md px-2.5",
                    i < frame.rows && "is-in",
                    top && "is-top",
                  )}
                  style={{ transform: `translate3d(0, ${slot * ROW_PITCH}px, 0)` }}
                >
                  <span className="size-6 shrink-0 rounded-full bg-white/[0.08]" />
                  <span className="flex min-w-0 flex-1 flex-col gap-1">
                    <span
                      className="block h-1.5 rounded-full bg-white/[0.16]"
                      style={{ width: row.name }}
                    />
                    <span
                      className="block h-1 rounded-full bg-white/[0.07]"
                      style={{ width: row.handle }}
                    />
                  </span>
                  {/* The shortlist's skill tally: one mark per required skill. */}
                  <span className="flex gap-[3px]">
                    {[0, 1, 2].map((m) => (
                      <span
                        key={m}
                        className={cn(
                          "h-3 w-[5px] rounded-[1.5px] transition-colors duration-500",
                          ranked && m < row.listed
                            ? "bg-brand-teal"
                            : "shadow-[inset_0_0_0_1px_rgba(255,255,255,0.22)]",
                        )}
                        style={{ transitionDelay: ranked ? `${m * 90}ms` : "0ms" }}
                      />
                    ))}
                  </span>
                  <span
                    className={cn(
                      "w-16 text-right text-[0.6875rem] transition-opacity duration-500",
                      row.band === "Moderate" ? "text-white/50" : "text-brand-teal",
                      ranked ? "opacity-100" : "opacity-0",
                    )}
                  >
                    {row.band}
                  </span>
                </div>
              );
            })}
          </section>
        </div>
      </div>

      {/* Step rail, in step with the window above. */}
      <div aria-hidden="true" className="mt-4">
        <div className="relative h-px bg-white/10">
          <span
            className="stage-rail bg-brand-gold absolute inset-y-0 left-0 w-1/4"
            style={{ transform: `translate3d(${stepIndex * 100}%, 0, 0)` }}
          />
        </div>
        <ol className="mt-3 grid grid-cols-4 text-xs">
          {STEPS.map((step, i) => (
            <li
              key={step.phase}
              className={cn(
                "transition-colors duration-300",
                i === stepIndex ? "text-white" : i < stepIndex ? "text-white/55" : "text-white/30",
              )}
            >
              <span className="mr-1.5 font-mono text-[0.625rem] text-white/30">0{i + 1}</span>
              {step.label}
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
