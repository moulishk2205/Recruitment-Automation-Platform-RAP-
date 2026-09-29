"""
Live check for the People Data Labs candidate source — hits the REAL PDL API.

    # from rap-ai-agents/, with your key set:
    #   PowerShell:  $env:PDL_API_KEY="..."; python scripts/check_pdl_live.py
    #   bash:        PDL_API_KEY=... python scripts/check_pdl_live.py
    # optional args:  python scripts/check_pdl_live.py "Senior Java Developer" "Dallas" 3

WARNING: makes a real, billable PDL call (per matched record). Defaults to max 3
results to keep spend tiny. US-only is enforced. Your API key is read from the
environment and never printed.
"""

from __future__ import annotations

import asyncio
import os
import sys

import httpx

from core.search_strategy import SearchStrategy
from providers.pdl_source import PdlCandidateSource


async def main() -> int:
    key = (os.getenv("PDL_API_KEY") or os.getenv("PEOPLE_DATA_LABS_API_KEY") or "").strip()
    if not key:
        print("PDL_API_KEY is not set. Set it and re-run (see this file's docstring).")
        return 2

    title = sys.argv[1] if len(sys.argv) > 1 else "Software Engineer"
    location = sys.argv[2] if len(sys.argv) > 2 else "San Francisco"
    max_results = int(sys.argv[3]) if len(sys.argv) > 3 else 3

    strategy = SearchStrategy(
        job_titles=[title],
        locations=[location],
        keywords=[title],
        max_results_per_provider=max_results,
    )

    source = PdlCandidateSource()  # reads PDL_API_KEY from env
    print(f"configured: {source.configured}")
    print(f"searching (US-only): title={title!r} location={location!r} max={max_results}\n")

    try:
        candidates = await source.search(strategy)
    except httpx.HTTPStatusError as exc:
        body = exc.response.text[:600] if exc.response is not None else ""
        code = exc.response.status_code if exc.response is not None else "??"
        print(f"HTTP {code} from PDL:\n{body}")
        print("\n-> 401=bad key, 402=out of credits, 400=malformed query. "
              "(404 is handled as 'no matches' and returns []).")
        return 1
    except Exception as exc:  # noqa: BLE001
        print(f"Request failed: {type(exc).__name__}: {exc}")
        return 1

    print(f"OK — {len(candidates)} US candidate(s) mapped.\n")
    for i, c in enumerate(candidates, 1):
        print(f"[{i}] {c.full_name or '(no name)'}  —  {c.headline or ''}")
        print(f"    source={c.source} via={c.source_metadata.get('via')}")
        print(f"    company={c.current_company!r} location={c.location!r} exp≈{c.total_experience}")
        print(f"    email={c.email!r} phone={c.phone!r}")
        print(f"    skills={c.skills[:8]}")
        print(f"    profile_url={c.profile_url}")
        print()

    if not candidates:
        print("Reached the API but got 0 US results — broaden the title/location, or check "
              "your plan/credits.")
    return 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
