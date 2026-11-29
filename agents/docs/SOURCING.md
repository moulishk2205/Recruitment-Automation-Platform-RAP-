# Sourcing Architecture

How a requirement becomes a ranked candidate pool.

```
RequirementSchema
      |
      v
build_search_strategy()          deterministic — no LLM
      |  SearchStrategy (provider-agnostic)
      v
ProviderRouter                   concurrent fan-out, per-provider timeout
      |
      +---> InternalCandidateSource   (DB team's plug-in point)
      +---> HackerNewsSource          ("Who wants to be hired?" posts; public pages)
      +---> GitHubSource              (public profiles; official REST API)
      +---> ResumeInboxSource         (resume files the team already holds)
      +---> LinkedIn / Dice / Monster / Indeed / Naukri / PDL
      |         (authorised APIs; unconfigured => honestly not queried)
      v
ingest()                          validate -> normalise -> deduplicate
      |  canonical candidates + provenance
      v
Compliance (advisory) -> Matching -> Ranking
```

Two recruiter-driven paths feed the same pipeline without a provider search:
**"Add from URL"** (`POST /v1/import-urls`, source `WEB`, below) scores pages a
recruiter chose through `RecruitmentOrchestrator.evaluate_candidates` — the
same ingestion, compliance, matching and ranking — and **"Upload resumes"**
(`POST /v1/resume-inbox`) drops files into the resume inbox for the next run.

## Provider states

Every provider reports one of these, visible via `/health`:

| State | Meaning |
| --- | --- |
| `IMPLEMENTED` | Working and configured |
| `REQUIRES_CREDENTIALS` | Adapter complete; commercial access missing |

There is no mock or synthetic provider. Every source returns real people only;
tests use a fake defined in `tests/fakes.py`, which no service code imports and
the provider router cannot build.

An unconfigured provider **raises** rather than returning `[]`. "Searched and
found nobody" and "never searched" must stay distinguishable, or the recruiter
is misled about coverage.

## Partial failure

Job boards rate-limit, time out and 500 routinely. One failing provider must not
lose the run:

```
LinkedIn  timeout   ->  recorded, run continues
Dice      ok        ->  8 candidates
Monster   ok        ->  4 candidates
                        => 12 candidates, coverage says LinkedIn was unavailable
```

The failure is recorded per provider and surfaced as
`coverage.isPartial` / `coverage.note`, never hidden.

## Deduplication

Merges on **strong identifiers only**: email, phone (last 10 digits), normalised
profile URL, `source:id`. Transitive — A~B and B~C merges all three.

Name + company + location is **not** a merge signal. It only flags a pair for
human review.

The two failure modes are not symmetric:

- Duplicate kept separate → recruiter sees a duplicate. Harmless.
- Two people merged → one person's contact details attached to another's
  history. Silent, and a real harm.

So the merge rule is conservative by design.

## Default providers

`SOURCING_ENABLED_PROVIDERS` defaults to `internal,hacker_news,github,resume_inbox`:
sources that need no commercial agreement. PDL (billable) is opt-in; Proxycurl
has shut down and stays off. Names are case-insensitive.

## Access rules

Every source is reached in one of these ways, and only these:

| Method (`provenance[].method`) | Meaning | Sources |
| --- | --- | --- |
| `OFFICIAL_API` | The platform's documented API, within its limits | GitHub, PDL, imported GitHub profiles |
| `PUBLIC_PAGE` | A public page — one the candidate published, or one a recruiter chose to import | Hacker News, imported pages (`WEB`) |
| `EMAIL_ATTACHMENT` | A resume emailed to the team | Resume inbox (`email/`) |
| `MANUAL_UPLOAD` | A file a recruiter saved, e.g. from a paid Monster/Dice seat | Resume inbox |
| `INTERNAL_DB` | The organisation's own candidate pool | Internal |

Public pages are fetched politely, always through one code path
(`providers/polite_crawler.py`): robots.txt honoured (including Crawl-delay),
an honest User-Agent (`SOURCING_USER_AGENT`), small concurrency at a low rate,
in-memory crawl storage, and caching so repeat runs do not refetch. Never login
automation, CAPTCHA solving, proxy rotation, browser-fingerprint spoofing or any
other anti-bot evasion. **LinkedIn, Monster, Dice, Indeed, Glassdoor,
ZipRecruiter and CareerBuilder are never fetched**, nor any subdomain, country
domain (`indeed.co.uk`, `monster.ca`) or LinkedIn's `lnkd.in` shortener
(`providers/web_page_source.py: BLOCKED_DOMAINS`). Monster and Dice resumes
reach RAP only as files a recruiter downloaded from the team's own seat
(`MONSTER` / `DICE`, `MANUAL_UPLOAD`), via "Upload resumes".

Nothing is invented: a name is recorded only where the source states one;
otherwise `fullName` stays null and the platform username is carried as
`handle`.

## Hacker News — "Ask HN: Who wants to be hired?"

`providers/hacker_news_source.py`, source `HACKER_NEWS`, method `PUBLIC_PAGE`.

Each month HN's `whoishiring` account opens a thread where people looking for
work post a profile they wrote themselves. Posting there is an invitation to be
contacted about work.

1. **Threads**: one call to the official Algolia HN API
   (`search_by_date?tags=story,author_whoishiring`), keeping titles that start
   "Ask HN: Who wants to be hired?" (the loose query also returns the "Who is
   hiring?" job-ad threads). The latest `HN_THREADS` (default 6 — six months
   of posts).
2. **Pages**: Crawlee `HttpCrawler` via `polite_crawl`, `respect_robots_txt_file=True`, concurrency
   1, at most `HN_MAX_REQUESTS_PER_MINUTE` (default 2), Crawl-delay enforced per
   domain, retry-on-block and session rotation off, no proxy, and Crawlee's
   default Firefox impersonation switched off (`browser=None`). Crawlee's queue
   lives in memory and is dropped after each run.
3. **Parsing**: Scrapling. Top-level comments only (`td.ind[indent="0"]`);
   replies are recruiters or conversation. The thread's "More" link is followed.
4. **Cache**: `data/cache/hn/<thread_id>.json` (git-ignored), for
   `HN_CACHE_TTL_HOURS` (default 6). `retrieved_at` is when the page was
   actually fetched, not when the cache was read.

HN's robots.txt asks for 30 seconds between requests, so a **cold run takes
about 30s per page**: roughly three minutes for the default six threads (each
month's 550–700 posts fit on one page in October 2026; the "More" link is
followed when they do not). The provider declares its own router budget
(`HN_TIMEOUT_SECONDS`, default 600) instead of the 25s default. Runs inside the
cache TTL make no requests at all.

Extracted per post, only when stated: Location, Remote, Willing to relocate,
Technologies, Résumé/CV URL, Email (de-obfuscated from `[at]`, `(at)`, ` at `,
`[dot]`), GitHub / LinkedIn (linkedin.com only) / personal-site links, years of
experience, and a name from an explicit "Name:" line.

Filtering follows the `SearchStrategy`:

- **Location**: for a US or empty location, the post must be US-located
  (USA / United States / US, a state name, a state code, or a major US city;
  a state code next to a non-US place such as "Bangalore, IN" does not count),
  or remote with an explicit US mention. For a non-US location, the requested
  city, or remote when the role allows it.
- **Skills**: at least one mandatory skill or keyword, matched on word
  boundaries (C++, C#, Node.js, .NET handled; "Go" only as "Go"/"Golang").
- **Order**: skill overlap, then requested-city match, then recency; capped at
  `max_results_per_provider`.

Provenance: `sourceCandidateId` = comment id, `sourceUrl` =
`https://news.ycombinator.com/item?id=<commentId>`, `evidence` =
`Ask HN: Who wants to be hired? (October 2026), comment by <user>`.

## GitHub — public developer profiles

`providers/github_source.py`, source `GITHUB`, method `OFFICIAL_API`.

`GET /search/users?q=location:<city> language:<lang> type:user`, then
`GET /users/<login>` for up to `GITHUB_MAX_PROFILES` hits (default 15 without a
token, 50 with `GITHUB_TOKEN`). The language is the first strategy skill that
maps to one of Python, Java, JavaScript, TypeScript, Go, Ruby, C#, C++, PHP,
Kotlin, Swift, Rust, Scala (frameworks map to their language: FastAPI → Python,
Spring Boot → Java). With no mappable skill GitHub is not queried.

- **Fields**: `name` only if the person set one; login → `handle`; company;
  location; `blog` → portfolio (or LinkedIn when it is a linkedin.com URL);
  `bio` → headline; email only if public on the profile; `hireable`;
  `html_url` → `sourceUrl`. Skills are the matched language plus strategy
  skills named in the bio.
- **Rate limits**: unauthenticated, GitHub allows 10 searches a minute and 60
  requests an hour. On `X-RateLimit-Remaining: 0`, or a 403/429 with a
  rate-limit signal or `Retry-After`, the adapter stops at once and returns
  what it has, with a logged note. It never retries. A search refused before
  anything was found raises, so coverage shows GitHub as unavailable rather
  than "found nobody".
- **Contact**: every record carries `contact_policy` — GitHub's Acceptable Use
  Policies forbid bulk unsolicited email using GitHub data; contact people
  individually.

## Checking the public sources live

```bash
.venv/bin/python scripts/check_public_sources_live.py
```

Runs both sources once for "Senior Python Developer, Austin TX, 5+ years,
FastAPI, PostgreSQL, AWS, Docker" and prints per-source counts, three sample
rows (emails masked) and their provenance. A cold run takes about three
minutes (HN's crawl delay, six threads) and also warms the HN cache.

## Recruiter URL import — "Add from URL" (`WEB`)

`providers/web_page_source.py` (`WebPageSource`), `services/url_import_service.py`,
route `POST /v1/import-urls`. Source `WEB` ("Public web page").

A recruiter pastes up to five links to pages they found — a personal site, an
online résumé, a PDF or DOCX CV, a GitHub profile. Nothing is searched or
crawled beyond those URLs (and their redirects).

```
POST /v1/import-urls
{ "requirementId": "RQ-12", "requirement": { ...RequirementContext... },
  "urls": ["https://jane.example.com/resume", "https://github.com/jane"] }

200 { "requirementId": "RQ-12",
      "rankedCandidates": [ ...same entry shape as a sourcing job's... ],
      "skipped": [ { "url": "...", "code": "BLOCKED_DOMAIN", "reason": "..." } ],
      "meta": { ... } }
```

Per URL, in order:

1. **Blocked domains** are refused before any request: `BLOCKED_DOMAIN`, with a
   reason telling the recruiter to open the page in their own browser, download
   the resume and use "Upload resumes".
2. **GitHub profiles** (`github.com/<login>`) use the official REST API
   (`GitHubSource.fetch_profile`: `/users/<login>` plus the languages of the
   person's own non-fork repositories). Method `OFFICIAL_API`.
3. **Other pages**: one polite Crawlee run (`CrawleePageFetcher`), concurrency 2,
   `WEB_IMPORT_MAX_REQUESTS_PER_MINUTE` (default 30), robots.txt and Crawl-delay
   honoured, honest User-Agent, impersonation off, no proxy, no retries, no
   cookies kept. The client (`_guarded_http_client`) also:
   - follows redirects one hop at a time (at most 3) so each hop is checked —
     a redirect into a blocked domain is `BLOCKED_DOMAIN`, and the new host's
     robots.txt applies;
   - refuses hosts that resolve to private, loopback or link-local addresses
     (no internal services, no cloud metadata endpoint);
   - stops reading a body past 10 MB.
4. **Convert**: HTML, PDF, DOCX, text and Markdown through MarkItDown, from the
   downloaded bytes (MarkItDown fetches nothing). A generic
   `application/octet-stream` is identified by the URL's extension or the bytes.
   Text is capped at 50,000 characters.
5. **Parse**: the resume inbox's `ResumeTextParser` — the Gemini resume path
   (10s, one attempt per model), cached by sha256 of the text at
   `data/cache/web_import/`, with the deterministic fallback (email, phone,
   LinkedIn/GitHub URLs; never a name) when Gemini is unavailable or too slow.
6. **Is it a person?** An LLM parse needs a name, email or phone plus something
   to evaluate (skills, title, employer, experience, education); a fallback
   parse needs a contact detail plus at least two résumé sections in the text.
   Otherwise `NOT_A_CANDIDATE`.
7. **Score**: all candidates go through `RecruitmentOrchestrator.evaluate_candidates`
   — ingestion (normalise, dedupe: two pages of one person merge with both
   provenance entries), compliance, matching, ranking — and are serialised by
   the same `_serialise_orchestration` as a sourcing job.

| `code` | When |
| --- | --- |
| `BLOCKED_DOMAIN` | The URL, or a redirect it leads to, is a blocked domain |
| `ROBOTS_DISALLOWED` | The site's robots.txt disallows the page (never requested) |
| `FETCH_FAILED` | HTTP error, timeout, too large, private address, redirect loop, GitHub 404 / rate limit |
| `UNSUPPORTED_TYPE` | Not HTML, PDF, DOCX, text or Markdown (e.g. an image, a `.doc`) |
| `NOT_A_CANDIDATE` | No identifiable person or résumé content |
| `PARSE_FAILED` | No text could be extracted (scanned PDF), conversion failed, or it could not be scored |

Every submitted URL ends up either in a ranked candidate's provenance or in
`skipped`. URLs naming the same page (`normalize_url`: scheme, `www.`, default
port, fragment, trailing slash and tracking parameters ignored) are read once.

**Budget.** The backend waits 60s. The fetch phase gets
`WEB_IMPORT_BUDGET_SECONDS` (default 50) minus a 15s parse reserve, each page
`WEB_IMPORT_URL_TIMEOUT_SECONDS` (default 15). Every request's timeout is
clamped to that deadline and Crawlee's `stop()` is called when it passes, so
the run ends on time with no stray tasks; pages still pending are
`FETCH_FAILED` ("did not load within the import's time limit"). A page whose
LLM parse is still running at the deadline uses the fallback parse instead.

## Licensed data APIs (US coverage)

| Provider | Module | Reaches | Credential |
| --- | --- | --- | --- |
| `PDL` | `providers/pdl_source.py` | US candidates aggregated across many sources | `PDL_API_KEY` |
| `PROXYCURL` | `providers/proxycurl_source.py` | **Shut down on 2025-07-04** after LinkedIn's lawsuit | — |

PDL is billable and opt-in: `SOURCING_ENABLED_PROVIDERS=internal,hacker_news,github,resume_inbox,pdl`.
It is **pinned to the US**: every query carries
`location_country = "united states"` and the mapper drops any record that comes
back otherwise. `scripts/check_pdl_live.py` makes one real, billable call
against your key (3 results by default); it reads the key from the environment
and never prints it.

Proxycurl's adapter and tests are kept as a reference for mapping LinkedIn-shaped
profiles; its `status()` note says the service is gone, and it is never enabled
by default.

Dice, Monster and Indeed API adapters remain unverified stubs: they need your
company's own employer/partner API accounts. Their websites are never fetched.

## Adding a provider

1. Subclass `HttpJobBoardSource` in `providers/job_boards.py`.
2. Set `NAME`, `BASE_URL`, `SEARCH_PATH`, `CREDENTIAL_ENV`, `RESULTS_KEY`.
3. Implement `build_params()` and `map_row()`.
4. Register in `EXTERNAL_PROVIDERS`.
5. Test against `httpx.MockTransport` — see `tests/test_provider_adapters.py`.

A provider that is not a job-board search (PDL is the example) subclasses
`CandidateSource` directly instead of steps 1–3, and still registers at step 4.
A credential-free public source (Hacker News, GitHub, the resume inbox) is
registered in `PUBLIC_SOURCES` in `providers/router.py` instead, and must put
`method` and `evidence` in `source_metadata` for provenance. A provider that
needs more than the router's 25s (a polite crawl) sets `timeout_seconds`.

Nothing else changes: the router, ingestion, dedup and orchestrator all work
through the `CandidateSource` interface. A source that reads public HTML uses
`polite_crawl` (`providers/polite_crawler.py`) rather than its own HTTP code.

## Authorisation boundary

**Authorised, polite access only** — see [Access rules](#access-rules). Official
APIs, permitted exports, and public pages candidates published for recruiters,
fetched with robots.txt honoured, an honest User-Agent, a low rate and caching.
No login automation, CAPTCHA solving, proxy rotation, fingerprint spoofing or
other anti-bot evasion; no LinkedIn, Monster, Dice, Indeed, Glassdoor,
ZipRecruiter or CareerBuilder pages, even when a recruiter pastes one. Those
breach the platforms' terms, and the RAP backend holds itself to the same rule.

Where live access is unavailable, the adapter is complete and tested and the
provider reports `REQUIRES_CREDENTIALS`. That is an honest state — not a claim
of integration.
