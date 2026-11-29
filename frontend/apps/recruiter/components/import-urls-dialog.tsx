"use client";

import { useId, useMemo, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CircleAlert, Link2, TriangleAlert, Upload } from "lucide-react";
import { toast } from "sonner";

import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogForm,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { ErrorState } from "@/components/states";
import {
  MAX_IMPORT_URLS,
  isKnownUrlSkipCode,
  type ImportUrlsResult,
  type KnownUrlSkipCode,
  type SkippedUrl,
} from "@/lib/api/contracts/recruitment";
import { candidatesMutations, recruitmentKeys } from "@/lib/api/services/recruitment.services";
import { parseImportUrls } from "@/lib/utils/import-urls";
import { useReturnFocus } from "@/hooks/use-return-focus";

/**
 * Recruiter-facing wording for each skip code.
 *
 * The service's own `reason` is shown beneath for the codes where it carries a
 * detail worth having (an HTTP status, a content type); for the others it
 * would only repeat this sentence.
 */
const SKIP_COPY: Record<KnownUrlSkipCode, { label: string; explain: string; showReason: boolean }> =
  {
    BLOCKED_DOMAIN: {
      label: "Site not supported",
      explain:
        "RAP doesn't read this site. Open the page in your browser, download the résumé, then add it with Upload resumes.",
      showReason: false,
    },
    ROBOTS_DISALLOWED: {
      label: "Site asks bots not to read it",
      explain:
        "The site's robots.txt asks automated tools to stay out of this page, so RAP left it alone. Open it yourself and upload the résumé if the person shared one.",
      showReason: false,
    },
    FETCH_FAILED: {
      label: "Couldn't load",
      explain:
        "The page didn't load. It may be offline, private, or behind a sign-in. Check the link opens in a private window.",
      showReason: true,
    },
    UNSUPPORTED_TYPE: {
      label: "Unsupported content",
      explain: "This link isn't a web page or résumé file RAP can read.",
      showReason: true,
    },
    NOT_A_CANDIDATE: {
      label: "No candidate found",
      explain:
        "The page loaded, but there's no résumé or profile of a person on it. Link to the person's own page or résumé.",
      showReason: false,
    },
    PARSE_FAILED: {
      label: "Couldn't read",
      explain: "The page loaded but couldn't be read as a résumé or profile.",
      showReason: true,
    },
  };

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

export interface ImportUrlsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Route requirement id: public `RQ-…` reference or internal id. */
  reqId: string;
  /** Shown in the description, e.g. "RQ-26-0000012". */
  requirementLabel: string;
  /** Switches to "Upload resumes" for links RAP won't fetch. */
  onOpenUpload: () => void;
}

/**
 * "Add from URL": import candidates from public pages a recruiter found.
 *
 * Synchronous by design — five pages, read once each — so the result is shown
 * in the dialog rather than tracked as a job: what was added, and for every
 * link that was skipped, why and what to do instead.
 */
export function ImportUrlsDialog({
  open,
  onOpenChange,
  reqId,
  requirementLabel,
  onOpenUpload,
}: ImportUrlsDialogProps) {
  const queryClient = useQueryClient();
  const fieldId = useId();
  const textarea = useRef<HTMLTextAreaElement>(null);
  const returnFocus = useReturnFocus();

  const [text, setText] = useState("");
  /** Validation shows after the first submit attempt, then stays live. */
  const [showErrors, setShowErrors] = useState(false);
  const [result, setResult] = useState<ImportUrlsResult | null>(null);

  const parsed = useMemo(() => parseImportUrls(text), [text]);

  const errors: string[] = [
    ...parsed.invalid.map(
      (entry) =>
        `Line ${entry.line} (${entry.value.length > 48 ? `${entry.value.slice(0, 47)}…` : entry.value}) ${entry.message}.`,
    ),
    ...(parsed.tooMany
      ? [`Add up to ${MAX_IMPORT_URLS} links at a time. There are ${parsed.urls.length}.`]
      : []),
    ...(parsed.urls.length === 0 && parsed.invalid.length === 0
      ? ["Paste at least one link, one per line."]
      : []),
  ];

  const mutation = useMutation({
    mutationFn: (urls: string[]) => candidatesMutations.importFromUrls(reqId, urls),
    onSuccess: (data) => {
      setResult(data);
      if (data.imported > 0) {
        // One source of truth: refetch the requirement's candidates rather than
        // splicing the import into the cached table.
        void queryClient.invalidateQueries({
          queryKey: recruitmentKeys.requirementCandidates(reqId, {}),
          exact: false,
        });
        void queryClient.invalidateQueries({ queryKey: ["candidates"] });
        toast.success(
          `Imported ${data.imported} ${data.imported === 1 ? "candidate" : "candidates"}`,
          { description: `${data.created} new · ${data.updated} updated` },
        );
      }
    },
  });

  function reset() {
    setText("");
    setShowErrors(false);
    setResult(null);
    mutation.reset();
  }

  function handleOpenChange(next: boolean) {
    // Closing mid-import would throw away the per-link outcome.
    if (!next && mutation.isPending) return;
    onOpenChange(next);
    if (!next) reset();
  }

  function submit() {
    setShowErrors(true);
    if (errors.length > 0) {
      textarea.current?.focus();
      return;
    }
    mutation.mutate(parsed.urls);
  }

  const errorId = `${fieldId}-error`;
  const hintId = `${fieldId}-hint`;
  const invalid = showErrors && errors.length > 0;
  const blockedShown = parsed.blocked.length > 0 && !result;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent size="lg" {...returnFocus}>
        <DialogHeader>
          <DialogTitle>Add from URL</DialogTitle>
          <DialogDescription>
            Paste links to public pages — a personal site, a portfolio, a résumé PDF. RAP reads each
            page once and adds the people it finds to {requirementLabel}.
          </DialogDescription>
        </DialogHeader>

        {result ? (
          <>
            <DialogBody className="space-y-5">
              <ImportSummary result={result} />
              {result.skipped.length > 0 ? (
                <SkippedList
                  skipped={result.skipped}
                  onOpenUpload={() => {
                    handleOpenChange(false);
                    onOpenUpload();
                  }}
                />
              ) : null}
            </DialogBody>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={reset}>
                Import more links
              </Button>
              <Button type="button" onClick={() => handleOpenChange(false)}>
                Done
              </Button>
            </DialogFooter>
          </>
        ) : (
          <DialogForm
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              submit();
            }}
          >
            <DialogBody className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor={fieldId} required>
                  Links, one per line
                </Label>
                <Textarea
                  ref={textarea}
                  id={fieldId}
                  rows={6}
                  value={text}
                  onChange={(event) => setText(event.target.value)}
                  disabled={mutation.isPending}
                  invalid={invalid}
                  spellCheck={false}
                  autoCapitalize="off"
                  autoCorrect="off"
                  inputMode="url"
                  placeholder={"https://janedoe.dev\nhttps://example.com/files/jane-doe-resume.pdf"}
                  aria-describedby={invalid ? `${errorId} ${hintId}` : hintId}
                  className="font-mono text-sm"
                />
                <p id={hintId} className="text-muted-foreground text-xs">
                  Up to {MAX_IMPORT_URLS} links. Sites that ask bots to stay out (robots.txt) are
                  respected, and RAP never signs in anywhere.
                </p>
                {invalid ? (
                  <ul id={errorId} className="text-destructive space-y-0.5 text-xs" role="alert">
                    {errors.map((message) => (
                      <li key={message}>{message}</li>
                    ))}
                  </ul>
                ) : null}
              </div>

              {blockedShown ? (
                <div
                  role="note"
                  className="bg-warning/10 text-foreground flex items-start gap-2 rounded-lg p-3 text-sm"
                >
                  <TriangleAlert
                    className="text-brand-amber mt-0.5 size-4 shrink-0"
                    aria-hidden="true"
                  />
                  <div className="space-y-1">
                    <p>
                      RAP won&apos;t read{" "}
                      {[...new Set(parsed.blocked.map((entry) => entry.domain))].join(", ")}. Those
                      links will be skipped.
                    </p>
                    <p className="text-muted-foreground text-xs">
                      Open the profile in your browser, download the résumé, then use{" "}
                      <button
                        type="button"
                        className="text-primary focus-visible:outline-ring cursor-pointer rounded font-medium underline-offset-4 hover:underline focus-visible:outline-2"
                        onClick={() => {
                          handleOpenChange(false);
                          onOpenUpload();
                        }}
                      >
                        Upload resumes
                      </button>
                      .
                    </p>
                  </div>
                </div>
              ) : null}

              {mutation.isError ? (
                <ErrorState
                  dense
                  error={mutation.error}
                  title="The import didn't finish"
                  onRetry={() => submit()}
                  className="border-border rounded-lg border"
                />
              ) : null}

              {mutation.isPending ? (
                <p role="status" className="text-muted-foreground text-sm">
                  Reading {parsed.urls.length} {parsed.urls.length === 1 ? "page" : "pages"}. RAP
                  waits between requests, so this can take up to a minute.
                </p>
              ) : null}
            </DialogBody>

            <DialogFooter>
              <Button
                type="button"
                variant="ghost"
                onClick={() => handleOpenChange(false)}
                disabled={mutation.isPending}
              >
                Cancel
              </Button>
              <Button type="submit" loading={mutation.isPending} loadingText="Importing…">
                <Link2 aria-hidden="true" />
                Import
                {parsed.urls.length > 0 && !parsed.tooMany
                  ? ` ${parsed.urls.length} ${parsed.urls.length === 1 ? "link" : "links"}`
                  : ""}
              </Button>
            </DialogFooter>
          </DialogForm>
        )}
      </DialogContent>
    </Dialog>
  );
}

function ImportSummary({ result }: { result: ImportUrlsResult }) {
  const figures = [
    { label: "Imported", value: result.imported },
    { label: "New candidates", value: result.created },
    { label: "Updated", value: result.updated },
    { label: "Skipped", value: result.skipped.length },
  ];

  return (
    <div className="space-y-3" role="status">
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {figures.map((figure) => (
          <div key={figure.label} className="border-border rounded-lg border p-3">
            <dt className="type-label">{figure.label}</dt>
            <dd className="font-heading text-2xl font-bold tabular-nums">{figure.value}</dd>
          </div>
        ))}
      </dl>
      <p className="text-muted-foreground text-sm">
        {result.imported > 0
          ? "The candidate list has been refreshed. Each imported candidate links back to the page it came from."
          : "Nothing was imported. The reasons for each link are below."}
      </p>
    </div>
  );
}

function SkippedList({
  skipped,
  onOpenUpload,
}: {
  skipped: readonly SkippedUrl[];
  onOpenUpload: () => void;
}) {
  return (
    <section aria-labelledby="skipped-links-heading" className="space-y-2">
      <h3 id="skipped-links-heading" className="font-heading text-sm font-semibold">
        Skipped links
      </h3>
      <ul className="divide-border border-border divide-y rounded-lg border">
        {skipped.map((entry, index) => {
          const copy = isKnownUrlSkipCode(entry.code) ? SKIP_COPY[entry.code] : null;
          const reason = entry.reason.trim();
          return (
            <li key={`${entry.url}-${index}`} className="space-y-1.5 p-3">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant={entry.code === "BLOCKED_DOMAIN" ? "warning" : "neutral"}>
                  {copy?.label ?? entry.code}
                </Badge>
                <span className="text-foreground text-sm font-medium">{hostOf(entry.url)}</span>
              </div>
              <p className="text-muted-foreground font-mono text-xs break-all">{entry.url}</p>
              <p className="text-foreground flex items-start gap-1.5 text-sm">
                <CircleAlert
                  className="text-muted-foreground mt-0.5 size-3.5 shrink-0"
                  aria-hidden="true"
                />
                <span>{copy?.explain ?? (reason || "The service skipped this link.")}</span>
              </p>
              {copy?.showReason && reason ? (
                <p className="type-caption pl-5">Details: {reason}</p>
              ) : null}
              {entry.code === "BLOCKED_DOMAIN" ? (
                <div className="pl-5">
                  <Button type="button" variant="outline" size="sm" onClick={onOpenUpload}>
                    <Upload aria-hidden="true" />
                    Upload resumes
                  </Button>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
