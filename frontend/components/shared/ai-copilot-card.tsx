"use client";


import { cn } from "@/lib/utils/cn";
import { features } from "@/lib/config/features";

export interface AiActivityLine {
  label: string;
  value: number | string;
  done?: boolean;
}

export interface AiCopilotCardProps {
  /** Lines the agent reports. Empty while the AI service is not connected. */
  activity?: readonly AiActivityLine[];
  confidence?: number | null;
  className?: string;
}

/**
 * The platform's one piece of personality.
 *
 * RAP is an *automation* product, so the AI has to be visible — but it must not
 * lie. When the agent service is not connected this renders an honest idle
 * state rather than fabricated counts. The glow, gradient border and pulse are
 * the only "alive" motion in the product, which is what keeps them meaningful.
 */
export function AiCopilotCard({ activity, confidence, className }: AiCopilotCardProps) {
  const live = features.aiSourcing || features.aiResumeParsing || features.aiMatchExplainability;
  const lines = activity ?? [];

  return (
    <section
      aria-labelledby="ai-copilot-heading"
      className={cn(
        "glass-card relative rounded-lg p-5",
        className,
      )}
    >
      <div className="relative flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h2 id="ai-copilot-heading" className="font-heading text-base font-semibold">
            Recent activity
          </h2>
          <p className="text-muted-foreground text-xs">
            {live ? "What RAP's sourcing and matching did recently." : "The sourcing service is not connected yet."}
          </p>
        </div>

        {confidence !== null && confidence !== undefined ? (
          <div className="shrink-0 text-right">
            <p className="text-muted-foreground text-[0.625rem] font-semibold tracking-wider uppercase">
              Confidence
            </p>
            <p className="font-heading text-xl font-bold text-teal-600 tabular-nums dark:text-teal-400">
              {confidence}%
            </p>
          </div>
        ) : null}
      </div>

      {lines.length > 0 ? (
        <ul className="relative mt-4 space-y-1.5">
          {lines.map((line) => (
            <li key={line.label} className="flex items-center gap-2 text-sm">
              <span
                className={cn(
                  "size-1.5 shrink-0 rounded-full",
                  line.done ? "bg-teal-500" : "bg-muted-foreground/40",
                )}
                aria-hidden="true"
              />
              <span className="text-muted-foreground flex-1 truncate">{line.label}</span>
              <span className="font-semibold tabular-nums">{line.value}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-muted-foreground relative mt-4 text-sm">
          Résumé parsing, candidate matching and sourcing will report here once the agents service
          is connected. Every recommendation will show its confidence and reasoning.
        </p>
      )}
    </section>
  );
}
