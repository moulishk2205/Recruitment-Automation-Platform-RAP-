"use client";

import { useMemo } from "react";
import {
  ChevronDown,
  Code,
  ExternalLink,
  FileText,
  Globe,
  ScanSearch,
  UserRound,
  type LucideIcon,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { Requirement } from "@/lib/api/contracts/recruitment";
import { buildXraySearches, type XraySearchId } from "@/lib/utils/xray-search";

const ICONS: Record<XraySearchId, LucideIcon> = {
  linkedin: UserRound,
  resumes: FileText,
  github: Code,
  portfolios: Globe,
};

export interface XraySearchMenuProps {
  requirement: Pick<Requirement, "title" | "skills" | "location">;
}

/**
 * "X-ray search": ready-made web searches for this requirement.
 *
 * Entirely client-side. Each item is an ordinary link that opens Google (or
 * GitHub's user search) in a new tab, in the recruiter's own browser. RAP
 * requests nothing — the recruiter reads the results, and brings people back
 * through "Add from URL" or "Upload resumes".
 */
export function XraySearchMenu({ requirement }: XraySearchMenuProps) {
  const plan = useMemo(
    () =>
      buildXraySearches({
        title: requirement.title,
        skills: requirement.skills,
        location: requirement.location,
      }),
    [requirement.title, requirement.skills, requirement.location],
  );

  const { terms } = plan;
  const place = [terms.city, terms.region].filter(Boolean).join(", ");
  const summary = [terms.role, terms.skills.join(", "), place].filter(Boolean).join(" · ");

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="md" aria-label="X-ray search">
          <ScanSearch aria-hidden="true" />
          <span className="hidden sm:inline">X-ray search</span>
          <ChevronDown className="text-muted-foreground" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>

      <DropdownMenuContent className="w-80 max-w-[calc(100vw-2rem)]">
        <DropdownMenuLabel className="space-y-0.5">
          <span className="text-foreground block">Search the web for this requirement</span>
          {summary ? <span className="block font-normal break-words">Using {summary}</span> : null}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />

        {plan.searches.map((search) => {
          const Icon = ICONS[search.id];
          return (
            <DropdownMenuItem key={search.id} asChild className="items-start">
              <a href={search.url} target="_blank" rel="noopener noreferrer" title={search.query}>
                <Icon className="text-muted-foreground mt-0.5" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{search.label}</span>
                  <span className="text-muted-foreground block text-xs">{search.description}</span>
                </span>
                <ExternalLink className="text-muted-foreground mt-0.5" aria-hidden="true" />
                <span className="sr-only"> (opens in a new tab)</span>
              </a>
            </DropdownMenuItem>
          );
        })}

        {plan.unavailable.map((entry) => {
          const Icon = ICONS[entry.id];
          return (
            <DropdownMenuItem key={entry.id} disabled className="items-start">
              <Icon className="text-muted-foreground mt-0.5" aria-hidden="true" />
              <span className="min-w-0 flex-1">
                <span className="block font-medium">{entry.label}</span>
                <span className="text-muted-foreground block text-xs">{entry.reason}</span>
              </span>
            </DropdownMenuItem>
          );
        })}

        <DropdownMenuSeparator />
        <p className="type-caption px-2.5 py-1.5">
          Results open in your browser. Paste public résumé or portfolio links back with Add from
          URL; for LinkedIn profiles, download the résumé and use Upload resumes.
        </p>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
