"use client";

import { useId, useRef, useState, type DragEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import { FileText, Upload, X } from "lucide-react";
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
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { FormField } from "@/components/shared/form-field";
import { ErrorState } from "@/components/states";
import {
  RESUME_INBOX_LIMITS,
  RESUME_INBOX_SOURCES,
  type ResumeInboxSource,
  type ResumeInboxUploadResult,
} from "@/lib/api/contracts/ai";
import { resumeInboxService } from "@/lib/api/services/ai.service";
import { RESUME_INBOX_SOURCE_LABEL } from "@/lib/config/brand";
import { addResumeFiles, formatFileSize, type RejectedFile } from "@/lib/utils/resume-files";
import { cn } from "@/lib/utils/cn";
import { useReturnFocus } from "@/hooks/use-return-focus";

const SOURCE_OPTIONS = RESUME_INBOX_SOURCES.map((value) => ({
  value,
  label: RESUME_INBOX_SOURCE_LABEL[value],
}));

const ACCEPT = RESUME_INBOX_LIMITS.extensions.join(",");
const MAX_MB = RESUME_INBOX_LIMITS.maxFileBytes / (1024 * 1024);

function isInboxSource(value: string): value is ResumeInboxSource {
  return (RESUME_INBOX_SOURCES as readonly string[]).includes(value);
}

export interface UploadResumesDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Starts the requirement's AI sourcing run (the workspace's own mutation). */
  onRunSourcing: () => void;
  /** The start request is in flight. */
  sourcingStarting: boolean;
  /** A run is already going; it may have read the inbox before these landed. */
  sourcingRunning: boolean;
}

/**
 * "Upload resumes": put résumé files into RAP's résumé inbox.
 *
 * For the places RAP will not visit itself — Monster, Dice, LinkedIn, a mail
 * attachment. The recruiter downloads the résumé there, by hand, and drops it
 * here. Uploading only stores the files; the next AI sourcing run parses them
 * and ranks them against the requirement, which is why the result offers to
 * start one.
 */
export function UploadResumesDialog({
  open,
  onOpenChange,
  onRunSourcing,
  sourcingStarting,
  sourcingRunning,
}: UploadResumesDialogProps) {
  const ids = { files: useId(), source: useId() };
  const fileInput = useRef<HTMLInputElement>(null);
  const returnFocus = useReturnFocus();

  const [files, setFiles] = useState<File[]>([]);
  const [notAdded, setNotAdded] = useState<RejectedFile[]>([]);
  const [source, setSource] = useState("");
  const [showErrors, setShowErrors] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [result, setResult] = useState<ResumeInboxUploadResult | null>(null);

  const mutation = useMutation({
    mutationFn: (input: { source: ResumeInboxSource; files: File[] }) =>
      resumeInboxService.upload(input.source, input.files),
    onSuccess: (data) => {
      setResult(data);
      if (data.saved.length > 0) {
        toast.success(
          `${data.saved.length} ${data.saved.length === 1 ? "résumé" : "résumés"} added to the inbox`,
        );
      }
    },
  });

  function reset() {
    setFiles([]);
    setNotAdded([]);
    setSource("");
    setShowErrors(false);
    setDragging(false);
    setResult(null);
    mutation.reset();
    if (fileInput.current) fileInput.current.value = "";
  }

  function handleOpenChange(next: boolean) {
    // Closing mid-upload would hide whether the files arrived.
    if (!next && mutation.isPending) return;
    onOpenChange(next);
    if (!next) reset();
  }

  function addFiles(incoming: readonly File[]) {
    if (incoming.length === 0) return;
    const selection = addResumeFiles(files, incoming);
    setFiles(selection.files);
    setNotAdded(selection.rejected);
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    if (mutation.isPending) return;
    addFiles(Array.from(event.dataTransfer.files));
  }

  const fileError = files.length === 0 ? "Choose at least one résumé file." : undefined;
  const sourceError = isInboxSource(source) ? undefined : "Choose where these résumés came from.";

  function submit() {
    setShowErrors(true);
    if (fileError || !isInboxSource(source)) return;
    mutation.mutate({ source, files });
  }

  const totalBytes = files.reduce((sum, file) => sum + file.size, 0);

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent size="lg" {...returnFocus}>
        <DialogHeader>
          <DialogTitle>Upload resumes</DialogTitle>
          <DialogDescription>
            Add résumés you downloaded from Monster, Dice or LinkedIn, or received by email. They go
            into RAP&apos;s résumé inbox, and the next search parses and ranks them.
          </DialogDescription>
        </DialogHeader>

        {result ? (
          <>
            <DialogBody className="space-y-5">
              <UploadSummary result={result} />

              {result.saved.length + result.duplicates.length > 0 ? (
                <div className="bg-primary/5 border-primary/20 space-y-3 rounded-lg border p-4">
                  <p className="text-foreground text-sm font-medium">
                    Find candidates now to parse and rank these against this requirement.
                  </p>
                  {sourcingRunning ? (
                    <p className="text-muted-foreground text-sm">
                      A sourcing run is already in progress and may have read the inbox before these
                      arrived. Run sourcing again once it finishes.
                    </p>
                  ) : null}
                  <Button
                    type="button"
                    onClick={() => {
                      // The workspace switches to the run's progress view; this
                      // dialog has done its job.
                      handleOpenChange(false);
                      onRunSourcing();
                    }}
                    loading={sourcingStarting}
                    loadingText="Starting…"
                    disabled={sourcingRunning || sourcingStarting}
                  >
                    Find candidates now
                  </Button>
                </div>
              ) : null}
            </DialogBody>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={reset}>
                Upload more
              </Button>
              <Button type="button" variant="outline" onClick={() => handleOpenChange(false)}>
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
            <DialogBody className="space-y-5">
              <div className="space-y-2">
                <p id={ids.files} className="text-sm leading-none font-medium">
                  Résumé files
                  <span className="text-destructive ml-0.5" aria-hidden="true">
                    *
                  </span>
                </p>
                <div
                  onDragOver={(event) => {
                    event.preventDefault();
                    if (!mutation.isPending) setDragging(true);
                  }}
                  onDragLeave={(event) => {
                    // Leaving for a child element is not leaving the zone.
                    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                      setDragging(false);
                    }
                  }}
                  onDrop={onDrop}
                  className={cn(
                    "flex flex-col items-center gap-2 rounded-lg border border-dashed p-5 text-center",
                    "transition-colors duration-[var(--duration-fast)] ease-[var(--ease-out)]",
                    dragging ? "border-primary bg-primary/5" : "border-border",
                    showErrors && fileError ? "border-destructive" : null,
                  )}
                >
                  <Upload className="text-muted-foreground size-5" aria-hidden="true" />
                  <p className="text-muted-foreground text-sm">
                    Drop files here, or{" "}
                    <Button
                      type="button"
                      variant="text"
                      size="sm"
                      className="h-auto px-0 align-baseline text-sm"
                      disabled={mutation.isPending}
                      onClick={() => fileInput.current?.click()}
                      aria-describedby={`${ids.files}-hint`}
                    >
                      choose files
                    </Button>
                  </p>
                  <p id={`${ids.files}-hint`} className="type-caption">
                    PDF, Word (.docx), text, Markdown or HTML · up to {RESUME_INBOX_LIMITS.maxFiles}{" "}
                    files · {MAX_MB} MB each
                  </p>
                </div>
                <input
                  ref={fileInput}
                  type="file"
                  multiple
                  accept={ACCEPT}
                  className="hidden"
                  aria-labelledby={ids.files}
                  onChange={(event) => {
                    addFiles(Array.from(event.target.files ?? []));
                    // Clear so choosing the same file again still fires onChange.
                    event.target.value = "";
                  }}
                />

                {showErrors && fileError ? (
                  <p role="alert" className="text-destructive text-xs">
                    {fileError}
                  </p>
                ) : null}

                {notAdded.length > 0 ? (
                  <div role="alert" className="bg-warning/10 rounded-lg p-3 text-sm">
                    <p className="text-foreground font-medium">
                      {notAdded.length} {notAdded.length === 1 ? "file wasn't" : "files weren't"}{" "}
                      added
                    </p>
                    <ul className="mt-1 space-y-0.5">
                      {notAdded.map((entry, index) => (
                        <li
                          key={`${entry.name}-${index}`}
                          className="text-muted-foreground text-xs"
                        >
                          <span className="text-foreground font-medium break-all">
                            {entry.name}
                          </span>{" "}
                          — {entry.reason}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                {files.length > 0 ? (
                  <div className="space-y-1.5">
                    <p className="type-caption">
                      {files.length} of {RESUME_INBOX_LIMITS.maxFiles} files ·{" "}
                      {formatFileSize(totalBytes)}
                    </p>
                    <ul className="divide-border border-border divide-y rounded-lg border">
                      {files.map((file, index) => (
                        <li
                          key={`${file.name}-${file.size}-${file.lastModified}`}
                          className="flex items-center gap-3 px-3 py-2"
                        >
                          <FileText
                            className="text-muted-foreground size-4 shrink-0"
                            aria-hidden="true"
                          />
                          <span className="min-w-0 flex-1 truncate text-sm" title={file.name}>
                            {file.name}
                          </span>
                          <span className="text-muted-foreground shrink-0 text-xs tabular-nums">
                            {formatFileSize(file.size)}
                          </span>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="size-8"
                            disabled={mutation.isPending}
                            aria-label={`Remove ${file.name}`}
                            onClick={() =>
                              setFiles((current) => current.filter((_, i) => i !== index))
                            }
                          >
                            <X aria-hidden="true" />
                          </Button>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>

              <FormField
                id={ids.source}
                label="Where did these come from?"
                required
                error={showErrors ? sourceError : undefined}
                hint="Recorded as each candidate's source. RAP never visits Monster or Dice itself."
              >
                <Select
                  id={ids.source}
                  placeholder="Choose a source"
                  options={SOURCE_OPTIONS}
                  value={source}
                  disabled={mutation.isPending}
                  onChange={(event) => setSource(event.target.value)}
                  aria-invalid={showErrors && sourceError ? true : undefined}
                  aria-describedby={
                    showErrors && sourceError ? `${ids.source}-error` : `${ids.source}-hint`
                  }
                  className={showErrors && sourceError ? "border-destructive" : undefined}
                />
              </FormField>

              {mutation.isError ? (
                <ErrorState
                  dense
                  error={mutation.error}
                  title="The upload didn't finish"
                  onRetry={() => submit()}
                  className="border-border rounded-lg border"
                />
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
              <Button type="submit" loading={mutation.isPending} loadingText="Uploading…">
                <Upload aria-hidden="true" />
                Upload
                {files.length > 0
                  ? ` ${files.length} ${files.length === 1 ? "file" : "files"}`
                  : ""}
              </Button>
            </DialogFooter>
          </DialogForm>
        )}
      </DialogContent>
    </Dialog>
  );
}

function UploadSummary({ result }: { result: ResumeInboxUploadResult }) {
  const groups = [
    {
      key: "saved",
      title: "Added to the inbox",
      entries: result.saved.map((file) => ({ name: file.fileName, note: null })),
    },
    {
      key: "duplicates",
      title: "Already in the inbox",
      entries: result.duplicates.map((file) => ({ name: file.fileName, note: null })),
    },
    {
      key: "rejected",
      title: "Not accepted",
      entries: result.rejected.map((file) => ({ name: file.fileName, note: file.reason })),
    },
  ] as const;

  const figures = [
    { label: "Added", value: result.saved.length },
    { label: "Already there", value: result.duplicates.length },
    { label: "Not accepted", value: result.rejected.length },
  ];

  return (
    <div className="space-y-4" role="status">
      <dl className="grid grid-cols-3 gap-3">
        {figures.map((figure) => (
          <div key={figure.label} className="border-border rounded-lg border p-3">
            <dt className="type-label">{figure.label}</dt>
            <dd className="font-heading text-2xl font-bold tabular-nums">{figure.value}</dd>
          </div>
        ))}
      </dl>

      {groups.map((group) =>
        group.entries.length > 0 ? (
          <section key={group.key} className="space-y-1.5">
            <h3 className="font-heading text-sm font-semibold">{group.title}</h3>
            <ul className="divide-border border-border divide-y rounded-lg border">
              {group.entries.map((entry, index) => (
                <li key={`${entry.name}-${index}`} className="px-3 py-2">
                  <p className="text-sm break-all">{entry.name}</p>
                  {entry.note ? (
                    <p className="text-muted-foreground text-xs">{entry.note}</p>
                  ) : null}
                </li>
              ))}
            </ul>
          </section>
        ) : null,
      )}
    </div>
  );
}
