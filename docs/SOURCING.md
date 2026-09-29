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
      +---> MockCandidateSource       (synthetic, clearly labelled)
      +---> LinkedIn / Dice / Monster / Indeed / Naukri
      |         (authorised APIs; unconfigured => honestly not queried)
      v
ingest()                          validate -> normalise -> deduplicate
      |  canonical candidates + provenance
      v
Compliance (advisory) -> Matching -> Ranking
```

## Provider states

Every provider reports one of these, visible via `/health`:

| State | Meaning |
| --- | --- |
| `IMPLEMENTED` | Working and configured |
| `MOCK` | Synthetic data — never real candidates |
| `REQUIRES_CREDENTIALS` | Adapter complete; commercial access missing |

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

## Licensed data APIs (US coverage)

Two adapters reach candidates through licensed people-data APIs rather than a
job board's own search, which is what makes broad US coverage possible without
scraping:

| Provider | Module | Reaches | Credential |
| --- | --- | --- | --- |
| `PROXYCURL` | `providers/proxycurl_source.py` | LinkedIn profiles (Person Search + enrich) | `PROXYCURL_API_KEY` |
| `PDL` | `providers/pdl_source.py` | US candidates aggregated across many sources | `PDL_API_KEY` |

Enable them per environment, e.g.
`SOURCING_ENABLED_PROVIDERS=internal,proxycurl,pdl`.

Two things worth knowing before relying on them:

- **PDL is pinned to the US.** Every query carries
  `location_country = "united states"` and the mapper drops any record that
  comes back otherwise, so a non-US profile cannot slip into a US requirement.
- **Proxycurl returns no contact details.** Email and phone sit behind a
  separate, separately-priced reveal endpoint, so those fields stay `None` here
  rather than being guessed. The profile stays reachable via its LinkedIn URL —
  which is why the write-back can dedup on `linkedin` alone.

`scripts/check_proxycurl_live.py` and `scripts/check_pdl_live.py` make one real
call each against your key (**billable**, 3 results by default) to confirm a
plan tier works. They read the key from the environment and never print it.

Dice, Monster and Indeed remain unverified stubs: they need your company's own
employer/partner API accounts, and direct scraping is out of scope by charter.

## Adding a provider

1. Subclass `HttpJobBoardSource` in `providers/job_boards.py`.
2. Set `NAME`, `BASE_URL`, `SEARCH_PATH`, `CREDENTIAL_ENV`, `RESULTS_KEY`.
3. Implement `build_params()` and `map_row()`.
4. Register in `EXTERNAL_PROVIDERS`.
5. Test against `httpx.MockTransport` — see `tests/test_provider_adapters.py`.

A provider that is not a job-board search (Proxycurl and PDL are the examples)
subclasses `CandidateSource` directly instead of steps 1–3, and still registers
at step 4.

Nothing else changes: the router, ingestion, dedup and orchestrator all work
through the `CandidateSource` interface.

## Authorisation boundary

**Authorised access only.** No scraping, no browser automation, no CAPTCHA
solving, no rate-limit evasion. Those breach the platforms' terms of service,
and the RAP backend holds itself to the same rule.

Where live access is unavailable, the adapter is complete and tested and the
provider reports `REQUIRES_CREDENTIALS`. That is an honest state — not a claim
of integration.
