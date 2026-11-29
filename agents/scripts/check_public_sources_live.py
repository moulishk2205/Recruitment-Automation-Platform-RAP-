"""
Live check for the public sources — Hacker News and GitHub, for real.

    # from rap-ai-agents/:
    #   .venv/bin/python scripts/check_public_sources_live.py
    # optional: GITHUB_TOKEN=... raises GitHub's rate limit (never printed)

Searches both for one fixed JD — "Senior Python Developer, Austin TX, 5+ years,
FastAPI, PostgreSQL, AWS, Docker" — and prints per-source counts, three sample
rows (emails masked) and their provenance.

Requests are kept minimal and polite:
- Hacker News: one Algolia API call, then the thread pages at HN's robots.txt
  crawl delay (30s apart), so a cold run takes about three minutes for the
  default six threads (HN_THREADS). Pages are cached
  in data/cache/hn/ for HN_CACHE_TTL_HOURS; a second run makes no requests.
- GitHub: one user search plus up to GITHUB_MAX_PROFILES profile requests
  (15 without a token). Stops early, without retrying, on a rate limit.
"""

from __future__ import annotations

import asyncio
import sys
import time
from pathlib import Path
from typing import Optional

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from core.search_strategy import SearchStrategy  # noqa: E402
from providers.base import SourcedCandidate  # noqa: E402
from providers.github_source import GitHubSource  # noqa: E402
from providers.hacker_news_source import HackerNewsSource  # noqa: E402
from providers.router import ProviderRouter  # noqa: E402

JD = "Senior Python Developer, Austin TX, 5+ years, FastAPI, PostgreSQL, AWS, Docker"
SKILLS = ["Python", "FastAPI", "PostgreSQL", "AWS", "Docker"]


def mask_email(email: Optional[str]) -> str:
    if not email or "@" not in email:
        return "-"
    local, domain = email.split("@", 1)
    return f"{local[:2]}***@{domain}"


def show(candidate: SourcedCandidate) -> None:
    meta = candidate.source_metadata or {}
    print(f"  - {candidate.full_name or '(no name stated)'}  handle={meta.get('handle')}")
    print(f"    location={candidate.location!r}  email={mask_email(candidate.email)}")
    print(f"    skills={candidate.skills[:8]}  experience={candidate.total_experience}")
    print("    provenance:")
    print(f"      source    = {candidate.source}")
    print(f"      sourceUrl = {candidate.profile_url}")
    print(f"      method    = {meta.get('method')}")
    print(f"      evidence  = {meta.get('evidence')}")
    print(f"      retrieved = {candidate.retrieved_at}")


async def main() -> int:
    strategy = SearchStrategy(
        requirement_id="live-check",
        job_titles=["Senior Python Developer"],
        mandatory_skills=SKILLS,
        keywords=SKILLS,
        locations=["Austin, TX"],
        min_experience_years=5,
        max_results_per_provider=50,
    )
    hn = HackerNewsSource()
    gh = GitHubSource()

    print(f"JD: {JD}")
    print("Hacker News: cold runs wait out the 30s robots.txt crawl delay per page...\n")

    started = time.perf_counter()
    results = await ProviderRouter([hn, gh]).search_all(strategy)
    print(f"done in {time.perf_counter() - started:.1f}s\n")

    for result in results:
        status = "ok" if result.succeeded else f"FAILED ({result.error_code}: {result.error})"
        print(f"{result.provider}: {result.count} candidate(s), {status}, {result.duration_ms} ms")
        if result.provider == "GITHUB" and gh.notes:
            for note in gh.notes:
                print(f"  note: {note}")
        for candidate in result.candidates[:3]:
            show(candidate)
        print()

    return 0 if all(r.succeeded for r in results) else 1


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
