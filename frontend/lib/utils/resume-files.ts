import { RESUME_INBOX_LIMITS } from "@/lib/api/contracts/ai";

/**
 * Client-side checks for "Upload resumes".
 *
 * They mirror the agents service's limits so a batch that would be refused is
 * caught before up to 200 MB is sent. The service still validates every file;
 * this only spares the recruiter the round trip.
 */

export interface RejectedFile {
  name: string;
  reason: string;
}

export interface FileSelection {
  /** The selection after adding `incoming`, capped at the file limit. */
  files: File[];
  /** Files from `incoming` that were not added, with the reason. */
  rejected: RejectedFile[];
}

const MB = 1024 * 1024;

export function formatFileSize(bytes: number): string {
  if (bytes >= MB) return `${(bytes / MB).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function extensionOf(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot).toLowerCase() : "";
}

function fileProblem(file: File): string | null {
  const extension = extensionOf(file.name);
  if (!(RESUME_INBOX_LIMITS.extensions as readonly string[]).includes(extension)) {
    if (extension === ".doc")
      return "Older Word (.doc) files aren't accepted. Save it as .docx or PDF.";
    return "Only PDF, Word (.docx), text, Markdown or HTML files are accepted.";
  }
  if (file.size === 0) return "The file is empty.";
  if (file.size > RESUME_INBOX_LIMITS.maxFileBytes) {
    return `Larger than ${RESUME_INBOX_LIMITS.maxFileBytes / MB} MB (${formatFileSize(file.size)}).`;
  }
  return null;
}

const identity = (file: File) => `${file.name}\u0000${file.size}\u0000${file.lastModified}`;

/** Add `incoming` to `current`, keeping only files the upload would accept. */
export function addResumeFiles(current: readonly File[], incoming: readonly File[]): FileSelection {
  const files = [...current];
  const rejected: RejectedFile[] = [];
  const seen = new Set(files.map(identity));

  for (const file of incoming) {
    const problem = fileProblem(file);
    if (problem) {
      rejected.push({ name: file.name, reason: problem });
      continue;
    }
    if (seen.has(identity(file))) {
      rejected.push({ name: file.name, reason: "Already selected." });
      continue;
    }
    if (files.length >= RESUME_INBOX_LIMITS.maxFiles) {
      rejected.push({
        name: file.name,
        reason: `Only ${RESUME_INBOX_LIMITS.maxFiles} files can be uploaded at once.`,
      });
      continue;
    }
    seen.add(identity(file));
    files.push(file);
  }

  return { files, rejected };
}
