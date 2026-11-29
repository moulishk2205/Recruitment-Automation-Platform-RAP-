/**
 * X-ray search links for a requirement.
 *
 * An X-ray search asks a public search engine for pages of one kind (LinkedIn
 * profiles, résumé files, portfolios) that mention a requirement's terms. RAP
 * only builds the link. The recruiter's own browser runs the search and opens
 * the results; RAP never requests the search engine or any result page.
 *
 * Pure and dependency-free so the rules below can be read and tested in one
 * place:
 *
 * - **Role**: the title without parenthesised notes, anything after a spaced
 *   dash or pipe ("Java Developer - W2 only"), seniority words (Senior, Sr,
 *   Junior, Jr, Mid-level, Entry-level) and a trailing level (II, III, 2).
 *   Missing or empty, it is left out.
 * - **Skills**: trimmed, de-duplicated (case-insensitive), entries longer than
 *   40 characters dropped (a pasted sentence is not a search term), skills the
 *   role already names skipped ("Java" for "Java Developer"), then the first
 *   four in the requirement's order. The first two are required; the
 *   rest form one OR group, so a profile naming either still matches.
 * - **Location**: "City, ST" / "City, State" / "City ST". Parenthesised notes,
 *   work-mode words (Remote, Hybrid, Onsite) and a trailing country are
 *   ignored. A US state is searched as `("TX" OR "Texas")`; any other region
 *   is quoted as written. "Remote" alone, or nothing, means no location term.
 * - **GitHub**: offered only when a skill names a programming language; the
 *   first one in the requirement's order wins. The city is added when known.
 * - With neither a role nor a skill there is nothing to search for, so the
 *   web searches are reported as unavailable rather than built from operators
 *   alone.
 */

export type XraySearchId = "linkedin" | "resumes" | "github" | "portfolios";

export interface XraySearchInput {
  title?: string | null;
  skills?: readonly string[] | null;
  location?: string | null;
}

export interface XraySearch {
  id: XraySearchId;
  label: string;
  description: string;
  /** Exactly what the search box receives, for display and copying. */
  query: string;
  /** Opens the search in the recruiter's browser. */
  url: string;
}

export interface UnavailableXraySearch {
  id: XraySearchId;
  label: string;
  reason: string;
}

export interface XrayTerms {
  role: string | null;
  skills: string[];
  city: string | null;
  /** Region as it should read to the recruiter, e.g. "TX" or "Ontario". */
  region: string | null;
  language: string | null;
}

export interface XraySearchPlan {
  searches: XraySearch[];
  unavailable: UnavailableXraySearch[];
  /** What went into the queries, so the UI can say so. */
  terms: XrayTerms;
}

export const MAX_XRAY_SKILLS = 4;
const REQUIRED_SKILLS = 2;
const MAX_SKILL_LENGTH = 40;

const GOOGLE_SEARCH = "https://www.google.com/search";
const GITHUB_SEARCH = "https://github.com/search";

/* ------------------------------------------------------------------ terms -- */

const SENIORITY = /\b(?:senior|sr\.?|junior|jr\.?|mid[\s-]?level|entry[\s-]?level)(?=\s|$)/gi;
const TRAILING_LEVEL = /\s+(?:i{1,3}|iv|[1-4])$/i;

/** The searchable core of a job title, or null. */
export function roleFromTitle(title: string | null | undefined): string | null {
  if (!title) return null;
  const core = title
    .replace(/\([^)]*\)|\[[^\]]*\]/g, " ")
    .split(/\s+[-–—|]\s+|\s+@\s+/)[0]!
    .replace(SENIORITY, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(TRAILING_LEVEL, "")
    .replace(/^[\s,/-]+|[\s,/-]+$/g, "")
    .trim();
  return core || null;
}

/**
 * The skills used in web queries: cleaned, de-duplicated, first four. A skill
 * that appears as whole words in `role` is skipped — the role already asks.
 */
export function topSkills(
  skills: readonly string[] | null | undefined,
  role: string | null = null,
): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  const roleWords = role ? ` ${role.toLowerCase()} ` : "";
  for (const raw of skills ?? []) {
    const skill = raw.replace(/\s+/g, " ").trim();
    const key = skill.toLowerCase();
    if (!skill || skill.length > MAX_SKILL_LENGTH || seen.has(key)) continue;
    if (roleWords.includes(` ${key} `)) continue;
    seen.add(key);
    result.push(skill);
    if (result.length === MAX_XRAY_SKILLS) break;
  }
  return result;
}

const US_STATES: Record<string, string> = {
  AL: "Alabama",
  AK: "Alaska",
  AZ: "Arizona",
  AR: "Arkansas",
  CA: "California",
  CO: "Colorado",
  CT: "Connecticut",
  DE: "Delaware",
  DC: "District of Columbia",
  FL: "Florida",
  GA: "Georgia",
  HI: "Hawaii",
  ID: "Idaho",
  IL: "Illinois",
  IN: "Indiana",
  IA: "Iowa",
  KS: "Kansas",
  KY: "Kentucky",
  LA: "Louisiana",
  ME: "Maine",
  MD: "Maryland",
  MA: "Massachusetts",
  MI: "Michigan",
  MN: "Minnesota",
  MS: "Mississippi",
  MO: "Missouri",
  MT: "Montana",
  NE: "Nebraska",
  NV: "Nevada",
  NH: "New Hampshire",
  NJ: "New Jersey",
  NM: "New Mexico",
  NY: "New York",
  NC: "North Carolina",
  ND: "North Dakota",
  OH: "Ohio",
  OK: "Oklahoma",
  OR: "Oregon",
  PA: "Pennsylvania",
  RI: "Rhode Island",
  SC: "South Carolina",
  SD: "South Dakota",
  TN: "Tennessee",
  TX: "Texas",
  UT: "Utah",
  VT: "Vermont",
  VA: "Virginia",
  WA: "Washington",
  WV: "West Virginia",
  WI: "Wisconsin",
  WY: "Wyoming",
};

const STATE_BY_NAME: Record<string, string> = Object.fromEntries(
  Object.entries(US_STATES).map(([code, name]) => [name.toLowerCase(), code]),
);

/** A US state as code + name, from either form, or null. */
function usState(value: string): { code: string; name: string } | null {
  const trimmed = value.trim();
  const byCode = US_STATES[trimmed.toUpperCase()];
  if (trimmed.length === 2 && byCode) return { code: trimmed.toUpperCase(), name: byCode };
  const code = STATE_BY_NAME[trimmed.toLowerCase()];
  return code ? { code, name: US_STATES[code]! } : null;
}

const WORK_MODE = /^(?:remote|hybrid|on[\s-]?site|in[\s-]?office|anywhere|wfh|work from home)$/i;
const COUNTRY = /^(?:usa?|u\.s\.a?\.?|united states(?: of america)?)$/i;

export interface ParsedLocation {
  city: string | null;
  /** US state with both spellings, or a region kept as written. */
  state: { code: string; name: string } | { code: null; name: string } | null;
}

/** "Austin, TX (Hybrid)" -> { city: "Austin", state: TX/Texas }. */
export function parseLocation(location: string | null | undefined): ParsedLocation {
  const none: ParsedLocation = { city: null, state: null };
  if (!location) return none;

  // Keep the first segment that is a place, not a work mode:
  // "Remote - Austin, TX" and "Austin, TX - Hybrid" both give "Austin, TX".
  const segment = location
    .replace(/\([^)]*\)|\[[^\]]*\]/g, " ")
    .split(/\s+[-–—|/]\s+|\s*;\s*/)
    .map((part) => part.trim())
    .find((part) => part && !WORK_MODE.test(part));
  if (!segment) return none;

  const parts = segment
    .split(",")
    .map((part) => part.replace(/\s+/g, " ").trim())
    .filter((part) => part && !WORK_MODE.test(part) && !COUNTRY.test(part));

  // "Austin TX" — a trailing two-letter state code without the comma.
  if (parts.length === 1) {
    const match = /^(.+?)\s+([A-Za-z]{2})$/.exec(parts[0]!);
    const state = match ? usState(match[2]!) : null;
    if (match && state) return { city: match[1]!.trim(), state };
    // A lone state ("Texas") is a region, not a city.
    const alone = usState(parts[0]!);
    if (alone) return { city: null, state: alone };
    return { city: parts[0]!, state: null };
  }

  const [city, region] = parts;
  if (!city) return none;
  if (!region) return { city, state: null };
  return { city, state: usState(region) ?? { code: null, name: region } };
}

const GITHUB_LANGUAGES: Record<string, string> = {
  java: "Java",
  python: "Python",
  javascript: "JavaScript",
  js: "JavaScript",
  typescript: "TypeScript",
  ts: "TypeScript",
  go: "Go",
  golang: "Go",
  "c#": "C#",
  csharp: "C#",
  "c sharp": "C#",
  "c++": "C++",
  cpp: "C++",
  c: "C",
  ruby: "Ruby",
  php: "PHP",
  kotlin: "Kotlin",
  swift: "Swift",
  rust: "Rust",
  scala: "Scala",
  r: "R",
  dart: "Dart",
  elixir: "Elixir",
  erlang: "Erlang",
  haskell: "Haskell",
  perl: "Perl",
  shell: "Shell",
  bash: "Shell",
  "objective-c": "Objective-C",
  clojure: "Clojure",
  lua: "Lua",
  julia: "Julia",
  matlab: "MATLAB",
  groovy: "Groovy",
  powershell: "PowerShell",
  "f#": "F#",
  ocaml: "OCaml",
  solidity: "Solidity",
};

/** The first skill that names a programming language, as GitHub spells it. */
export function languageFromSkills(skills: readonly string[] | null | undefined): string | null {
  for (const raw of skills ?? []) {
    // "Java 17", "Python3", "C++17" -> the language without its version.
    const key = raw
      .trim()
      .toLowerCase()
      .replace(/\s*v?\d+(?:\.[\dx]+)*\+?$/, "")
      .trim();
    const language = GITHUB_LANGUAGES[key];
    if (language) return language;
  }
  return null;
}

/* ---------------------------------------------------------------- queries -- */

/** A phrase term. Embedded quotes would end the phrase early, so they go. */
function phrase(value: string): string {
  return `"${value.replace(/"/g, "").replace(/\s+/g, " ").trim()}"`;
}

function anyOf(terms: readonly string[]): string {
  return terms.length === 1 ? terms[0]! : `(${terms.join(" OR ")})`;
}

function skillClause(skills: readonly string[]): string[] {
  const required = skills.slice(0, REQUIRED_SKILLS).map(phrase);
  const optional = skills.slice(REQUIRED_SKILLS).map(phrase);
  return optional.length > 0 ? [...required, anyOf(optional)] : required;
}

function locationClause({ city, state }: ParsedLocation): string[] {
  const clause: string[] = [];
  if (city) clause.push(phrase(city));
  if (state) {
    clause.push(state.code ? anyOf([phrase(state.code), phrase(state.name)]) : phrase(state.name));
  }
  return clause;
}

function googleUrl(query: string): string {
  return `${GOOGLE_SEARCH}?${new URLSearchParams({ q: query }).toString()}`;
}

/** Qualifier value for GitHub search; multi-word values need quotes. */
function qualifier(value: string): string {
  const clean = value.replace(/"/g, "").trim();
  return /\s/.test(clean) ? `"${clean}"` : clean;
}

export function buildXraySearches(input: XraySearchInput): XraySearchPlan {
  const role = roleFromTitle(input.title);
  const skills = topSkills(input.skills, role);
  const location = parseLocation(input.location);
  const language = languageFromSkills(input.skills);

  const terms: XrayTerms = {
    role,
    skills,
    city: location.city,
    region: location.state ? (location.state.code ?? location.state.name) : null,
    language,
  };

  const searches: XraySearch[] = [];
  const unavailable: UnavailableXraySearch[] = [];

  const keywords = [...(role ? [phrase(role)] : []), ...skillClause(skills)];
  const place = locationClause(location);

  const web: Array<Omit<XraySearch, "url" | "query"> & { build: (core: string) => string }> = [
    {
      id: "linkedin",
      label: "LinkedIn profiles",
      description: "Public profiles indexed by Google",
      build: (core) => `site:linkedin.com/in ${core}`,
    },
    {
      id: "resumes",
      label: "Public resumes",
      description: "PDF and Word résumés people have posted",
      build: (core) =>
        `(intitle:resume OR inurl:resume OR intitle:cv) ${core} (filetype:pdf OR filetype:docx) -job -jobs -template -sample`,
    },
    {
      id: "portfolios",
      label: "Portfolios",
      description: "Personal sites and portfolio pages",
      build: (core) =>
        `(intitle:portfolio OR inurl:portfolio OR intitle:"about me") ${core} -job -jobs -template -theme`,
    },
  ];

  for (const { build, ...meta } of web) {
    if (keywords.length === 0) {
      unavailable.push({
        id: meta.id,
        label: meta.label,
        reason: "Add a title or skills to the requirement to search for.",
      });
      continue;
    }
    const query = build([...keywords, ...place].join(" "));
    searches.push({ ...meta, query, url: googleUrl(query) });
  }

  if (language) {
    const query = [
      ...(location.city ? [`location:${qualifier(location.city)}`] : []),
      `language:${qualifier(language)}`,
    ].join(" ");
    searches.push({
      id: "github",
      label: "GitHub",
      description: location.city
        ? `${language} developers in ${location.city}`
        : `${language} developers (no city on the requirement)`,
      query,
      url: `${GITHUB_SEARCH}?${new URLSearchParams({ q: query, type: "users" }).toString()}`,
    });
  } else {
    unavailable.push({
      id: "github",
      label: "GitHub",
      reason: "None of the requirement's skills is a programming language.",
    });
  }

  // Menu order: LinkedIn, résumés, GitHub, portfolios.
  const order: XraySearchId[] = ["linkedin", "resumes", "github", "portfolios"];
  searches.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  unavailable.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));

  return { searches, unavailable, terms };
}
