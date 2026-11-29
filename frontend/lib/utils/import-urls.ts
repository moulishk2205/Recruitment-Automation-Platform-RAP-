import { blockedImportDomain, MAX_IMPORT_URLS } from "@/lib/api/contracts/recruitment";

/**
 * Parse the "Add from URL" textarea: one URL per line.
 *
 * Blank lines are ignored and repeats are sent once. A line is accepted only
 * as an absolute http(s) URL without sign-in details, because that is all the
 * import endpoint will fetch. URLs on blocked sites are still valid — the
 * service answers them with `BLOCKED_DOMAIN` — but they are listed so the
 * recruiter is told before submitting, not after.
 */

const MAX_URL_LENGTH = 2048;

export interface InvalidUrlLine {
  /** 1-based line number in the textarea. */
  line: number;
  value: string;
  message: string;
}

export interface BlockedUrl {
  url: string;
  domain: string;
}

export interface ParsedImportUrls {
  /** Valid, de-duplicated URLs in the order entered. */
  urls: string[];
  invalid: InvalidUrlLine[];
  blocked: BlockedUrl[];
  /** True when more than `MAX_IMPORT_URLS` valid URLs were entered. */
  tooMany: boolean;
}

function lineError(value: string): string | null {
  if (value.length > MAX_URL_LENGTH) return "is too long to be a page address";

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return /^[\w-]+(\.[\w-]+)+/.test(value)
      ? "needs to start with https:// or http://"
      : "isn't a web address";
  }

  if (url.protocol !== "https:" && url.protocol !== "http:") {
    return "must start with https:// or http://";
  }
  if (url.username || url.password) return "contains sign-in details, which RAP won't use";
  if (!url.hostname.includes(".")) return "isn't a public web address";
  return null;
}

export function parseImportUrls(text: string): ParsedImportUrls {
  const urls: string[] = [];
  const invalid: InvalidUrlLine[] = [];
  const blocked: BlockedUrl[] = [];
  const seen = new Set<string>();

  text.split(/\r?\n/).forEach((raw, index) => {
    const value = raw.trim();
    if (!value) return;

    const message = lineError(value);
    if (message) {
      invalid.push({ line: index + 1, value, message });
      return;
    }

    if (seen.has(value)) return;
    seen.add(value);
    urls.push(value);

    const domain = blockedImportDomain(new URL(value).hostname);
    if (domain) blocked.push({ url: value, domain });
  });

  return { urls, invalid, blocked, tooMany: urls.length > MAX_IMPORT_URLS };
}
