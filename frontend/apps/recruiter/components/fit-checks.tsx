"use client";

import { Check, CircleAlert, CircleDashed, MapPin } from "lucide-react";

import { cn } from "@/lib/utils/cn";
import { WORK_AUTH_LABEL } from "@/lib/config/brand";
import type { CandidateFit } from "@/lib/utils/fit";

/**
 * Fit checks, the shortlist's signature element.
 *
 * A recruiter scanning fifteen candidates who all score 75% has no way to tell
 * them apart from the score alone. The tally answers the next question, "which
 * of the requirement's skills does this person actually list?", in a shape the
 * eye reads before the words: one mark per required skill, filled when listed,
 * hollow when not. It is a checklist, which is how recruiters already think
 * about a requirement.
 *
 * Hollow means "not listed", never "lacks". See lib/utils/fit.ts.
 */

/** One mark per required skill. Filled = listed, hollow = not listed. */
export function SkillTally({
  fit,
  className,
}: {
  fit: CandidateFit;
  className?: string;
}) {
  const { required, listed } = fit.skills;
  const listedSet = new Set(listed);
  // A requirement with dozens of skills would turn the tally into a barcode.
  // Past twelve the marks stop carrying meaning individually, so cap them and
  // let the count beside the tally carry the rest.
  const marks = required.slice(0, 12);

  return (
    <span
      className={cn("inline-flex items-center gap-[3px]", className)}
      role="img"
      aria-label={`${listed.length} of ${required.length} required skills listed`}
    >
      {marks.map((skill) => (
        <span
          key={skill}
          title={`${skill}: ${listedSet.has(skill) ? "listed" : "not listed"}`}
          className={cn(
            "h-3 w-[5px] rounded-[1.5px]",
            listedSet.has(skill)
              ? "bg-primary"
              : "shadow-[inset_0_0_0_1px_var(--tally-empty)]",
          )}
        />
      ))}
    </span>
  );
}

/** Shortlist cell: the tally, the count, and what is not listed. */
export function FitCell({ fit }: { fit: CandidateFit }) {
  const { required, listed, notListed } = fit.skills;

  if (required.length === 0) {
    return <span className="type-caption">No skills on requirement</span>;
  }

  return (
    <div className="min-w-0">
      <div className="flex items-center gap-2">
        <SkillTally fit={fit} />
        <span className="text-foreground text-xs font-medium tabular-nums">
          {listed.length} of {required.length}
        </span>
      </div>
      <p className="text-muted-foreground mt-1 max-w-[16rem] truncate text-xs">
        {notListed.length === 0 ? (
          "Every required skill listed"
        ) : (
          <>
            <span className="text-muted-foreground/80">Not listed: </span>
            {notListed.join(", ")}
          </>
        )}
      </p>
    </div>
  );
}

/** Shortlist cell for the candidate's location, with an exact-city note. */
export function LocationCell({ fit }: { fit: CandidateFit }) {
  const { candidate, sameCity, remote } = fit.location;
  if (!candidate) return <span className="type-caption">Not found</span>;

  return (
    <div className="min-w-0">
      <p className="text-foreground truncate text-sm">{candidate}</p>
      {sameCity && !remote ? (
        <p className="text-primary mt-0.5 inline-flex items-center gap-1 text-xs font-medium">
          <Check className="size-3" aria-hidden="true" />
          Same city
        </p>
      ) : null}
    </div>
  );
}

/** Experience against the requirement's minimum. */
export function ExperienceCell({ fit }: { fit: CandidateFit }) {
  const { state, years, required } = fit.experience;
  if (years === null) return <span className="type-caption">Not found</span>;

  return (
    <span
      className={cn(
        "text-sm tabular-nums",
        state === "below" ? "text-warning" : "text-foreground",
      )}
    >
      {years} yrs
      {state === "below" && required !== null ? (
        <span className="type-caption ml-1">needs {required}+</span>
      ) : null}
    </span>
  );
}

type Mark = "met" | "unknown" | "below" | "none";

function StateMark({ mark }: { mark: Mark }) {
  if (mark === "none") return <span className="size-3.5" aria-hidden="true" />;
  const Icon = mark === "met" ? Check : mark === "below" ? CircleAlert : CircleDashed;
  return (
    <Icon
      className={cn(
        "mt-0.5 size-3.5 shrink-0",
        mark === "met" && "text-primary",
        mark === "below" && "text-warning",
        mark === "unknown" && "text-muted-foreground/70",
      )}
      aria-hidden="true"
    />
  );
}

function LedgerRow({
  label,
  mark,
  children,
}: {
  label: string;
  mark: Mark;
  children: React.ReactNode;
}) {
  return (
    <div className="grid grid-cols-[7.5rem_1fr] gap-3 py-3 first:pt-0 last:pb-0">
      <dt className="type-label pt-px">{label}</dt>
      <dd className="flex min-w-0 items-start gap-2 text-sm">
        <StateMark mark={mark} />
        <div className="min-w-0 flex-1">{children}</div>
      </dd>
    </div>
  );
}

/**
 * The full set of checks, for the side panel and the candidate page.
 *
 * Read top to bottom it is the recruiter's own screening order: can they do
 * the work, have they done it long enough, are they where the work is, can
 * they legally take it.
 */
export function FitLedger({ fit, className }: { fit: CandidateFit; className?: string }) {
  const { required, listed, notListed } = fit.skills;
  const listedSet = new Set(listed);
  const exp = fit.experience;
  const loc = fit.location;

  return (
    <div className={className}>
      <dl className="divide-border divide-y">
        <LedgerRow
          label="Skills"
          mark={required.length === 0 ? "none" : notListed.length === 0 ? "met" : "unknown"}
        >
          {required.length === 0 ? (
            <span className="text-muted-foreground">The requirement lists no skills.</span>
          ) : (
            <>
              <div className="flex items-center gap-2">
                <SkillTally fit={fit} />
                <span className="text-foreground font-medium tabular-nums">
                  {listed.length} of {required.length} listed
                </span>
              </div>
              <ul className="mt-2 flex flex-wrap gap-1.5">
                {required.map((skill) => {
                  const has = listedSet.has(skill);
                  return (
                    <li
                      key={skill}
                      className={cn(
                        "inline-flex items-center gap-1 rounded-[var(--radius-sm)] px-1.5 py-0.5 text-xs",
                        has
                          ? "bg-primary/8 text-foreground shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--primary)_28%,transparent)]"
                          : "text-muted-foreground shadow-[inset_0_0_0_1px_var(--border)] [background:repeating-linear-gradient(135deg,transparent_0_4px,var(--muted)_4px_5px)]",
                      )}
                    >
                      {has ? <Check className="text-primary size-3" aria-hidden="true" /> : null}
                      {skill}
                      <span className="sr-only">{has ? " (listed)" : " (not listed)"}</span>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </LedgerRow>

        <LedgerRow
          label="Experience"
          mark={
            exp.state === "met"
              ? "met"
              : exp.state === "below"
                ? "below"
                : exp.state === "unknown"
                  ? "unknown"
                  : "none"
          }
        >
          {exp.years !== null ? (
            <span className={cn("tabular-nums", exp.state === "below" && "text-warning")}>
              {exp.years} years
            </span>
          ) : (
            <span className="text-muted-foreground">Not found</span>
          )}
          {exp.required !== null && exp.required > 0 ? (
            <span className="type-caption ml-1.5">role needs {exp.required}+</span>
          ) : null}
        </LedgerRow>

        <LedgerRow
          label="Location"
          mark={loc.candidate === null ? "unknown" : loc.sameCity || loc.remote ? "met" : "none"}
        >
          {loc.candidate !== null ? (
            <span className="inline-flex items-center gap-1">
              <MapPin className="text-muted-foreground size-3" aria-hidden="true" />
              {loc.candidate}
            </span>
          ) : (
            <span className="text-muted-foreground">Not found</span>
          )}
          <p className="type-caption mt-0.5">
            {loc.remote
              ? "Remote role"
              : loc.sameCity
                ? "Same city as the role"
                : `Role is in ${loc.required}`}
          </p>
        </LedgerRow>

        <LedgerRow label="Work authorization" mark={fit.workAuthorization ? "met" : "unknown"}>
          {fit.workAuthorization ? (
            WORK_AUTH_LABEL[fit.workAuthorization]
          ) : (
            <span className="text-muted-foreground">Not found</span>
          )}
        </LedgerRow>
      </dl>

      <p className="type-caption border-border mt-4 border-t pt-3">
        Recorded details compared with the requirement. &ldquo;Not listed&rdquo; and &ldquo;not
        found&rdquo; mean unknown, not lacking. These checks are separate from the AI match score.
      </p>
    </div>
  );
}
