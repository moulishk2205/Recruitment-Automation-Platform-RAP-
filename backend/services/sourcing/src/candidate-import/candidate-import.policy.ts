import { isIP } from 'node:net';

/**
 * What a recruiter may hand RAP to import, and what RAP refuses to fetch.
 *
 * The agents service enforces the same rules before it fetches anything; they
 * are repeated here so a blocked or internal address never even leaves the
 * backend. Fetching is the agents service's job — this file only decides what
 * is allowed to be sent there.
 */

/** Most URLs one import may carry (shared contract: 1..5). */
export const MAX_IMPORT_URLS = 5;
/** Longest URL accepted; anything longer is not a page a recruiter pasted. */
export const MAX_IMPORT_URL_LENGTH = 2048;

/** Most resumes one upload may carry (shared contract: 1..20). */
export const MAX_RESUME_FILES = 20;
/** Largest single resume accepted (shared contract: 10 MB). */
export const MAX_RESUME_BYTES = 10 * 1024 * 1024;

/** Resume-inbox subfolders the agents service files uploads under. */
export const RESUME_INBOX_SOURCES = ['email', 'monster', 'dice', 'other'] as const;
export type ResumeInboxSourceValue = (typeof RESUME_INBOX_SOURCES)[number];

/**
 * Resume formats the inbox can parse, with the content type each is forwarded
 * as. The type is derived from the extension rather than taken from the
 * browser, which reports whatever the client claims.
 */
export const RESUME_CONTENT_TYPES: Readonly<Record<string, string>> = {
  '.pdf': 'application/pdf',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.txt': 'text/plain',
  '.md': 'text/markdown',
  '.html': 'text/html',
};

/**
 * Sites RAP never fetches (shared contract). Their terms forbid automated
 * access, so the recruiter opens the page themselves and uploads the resume.
 * A subdomain (`www.`, `in.`, `ca.`) is the same site.
 */
export const BLOCKED_IMPORT_DOMAINS = [
  'linkedin.com',
  'monster.com',
  'dice.com',
  'indeed.com',
  'glassdoor.com',
  'ziprecruiter.com',
  'careerbuilder.com',
] as const;

export const BLOCKED_DOMAIN = 'BLOCKED_DOMAIN';

/** The blocked domain `hostname` belongs to, or null. */
export function blockedDomainOf(hostname: string): string | null {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  return BLOCKED_IMPORT_DOMAINS.find((d) => host === d || host.endsWith(`.${d}`)) ?? null;
}

/** The skip reason shown to the recruiter for a blocked page. */
export function blockedDomainReason(domain: string): string {
  return (
    `RAP does not fetch pages from ${domain}: the site does not permit automated access. ` +
    `Open the page in your own browser, download the candidate's resume and add it with "Upload resumes".`
  );
}

/**
 * Why `raw` cannot be imported, or null when it can.
 *
 * Only a public http(s) page qualifies. Embedded credentials, local names and
 * private-network addresses are refused: the agents service would otherwise be
 * the one making a request into RAP's own network on a recruiter's behalf.
 * Blocked job boards are NOT refused here — they are reported per URL as
 * skipped, so one LinkedIn link does not fail the other pages in the batch.
 */
export function importUrlProblem(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return 'must be a non-empty URL';
  const value = raw.trim();
  if (value.length > MAX_IMPORT_URL_LENGTH) {
    return `must be at most ${MAX_IMPORT_URL_LENGTH} characters`;
  }

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return 'must be a full web address such as https://example.org/resume';
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return 'must use http or https';
  if (url.username || url.password) return 'must not contain a username or password';

  const host = url.hostname
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .replace(/\.$/, '');
  if (!host) return 'must name a host';
  if (isLocalName(host) || isPrivateAddress(host)) {
    return 'must be a public web page, not a local or private-network address';
  }
  if (isIP(host) === 0 && !host.includes('.')) return 'must use a fully qualified host name';
  return null;
}

function isLocalName(host: string): boolean {
  return (
    host === 'localhost' ||
    ['.localhost', '.local', '.internal', '.lan', '.home.arpa'].some((suffix) =>
      host.endsWith(suffix),
    )
  );
}

/** Loopback, private, link-local, CGNAT and unspecified addresses (v4 and v6). */
function isPrivateAddress(host: string): boolean {
  const version = isIP(host);
  if (version === 4) return isPrivateV4(host);
  if (version === 6) {
    const v6 = host.toLowerCase();
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(v6);
    if (mapped) return isPrivateV4(mapped[1]);
    return (
      v6 === '::' ||
      v6 === '::1' ||
      /^f[cd][0-9a-f]{2}:/.test(v6) || // fc00::/7 unique local
      /^fe[89ab][0-9a-f]:/.test(v6) || // fe80::/10 link local
      v6.startsWith('::ffff:') // other IPv4-mapped forms
    );
  }
  return false;
}

function isPrivateV4(host: string): boolean {
  const [a, b] = host.split('.').map(Number);
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    a >= 224
  );
}

/** A file's lower-cased extension including the dot, or '' when it has none. */
export function fileExtension(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  return dot > 0 ? fileName.slice(dot).toLowerCase() : '';
}

/**
 * The bare file name a browser sent, with any directory part removed.
 *
 * Browsers send only the name, but a hand-built request can send
 * `../../etc/passwd`; the agents service writes uploads to disk, so a path
 * never travels further than here.
 */
export function safeFileName(original: string | undefined | null): string {
  const base = (original ?? '').split(/[\\/]/).pop() ?? '';
  // Control characters have no place in a file name and break log lines.
  return base.replace(/[\u0000-\u001f\u007f]/g, '').trim();
}
