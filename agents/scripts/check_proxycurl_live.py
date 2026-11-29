"""
Live check for the Proxycurl candidate source — hits the REAL Proxycurl API.

Run this to confirm the adapter works end-to-end against your account:

    # from the rap-ai-agents/ directory, with your key set:
    #   PowerShell:  $env:PROXYCURL_API_KEY="..."; python scripts/check_proxycurl_live.py
    #   bash:        PROXYCURL_API_KEY=... python scripts/check_proxycurl_live.py
    # optional args:  python scripts/check_proxycurl_live.py "Senior Java Developer" "Dallas" 3

WARNING: this makes a real, billable Proxycurl call (~3 credits per result
returned). It defaults to max 3 results to keep the spend tiny. Your API key is
read from the environment and never printed.
"""

from __future__ import annotations

import asyncio
import os
import sys

import httpx

from core.search_strategy import SearchStrategy
from providers.proxycurl_source import ProxycurlCandidateSource


async def main() -> int:
    key = os.getenv("PROXYCURL_API_KEY", "").strip()
    if not key:
        print("PROXYCURL_API_KEY is not set. Set it and re-run (see this file's docstring).")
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

    source = ProxycurlCandidateSource()  # reads PROXYCURL_API_KEY from env
    print(f"configured: {source.configured}")
    print(f"searching: title={title!r} location={location!r} max={max_results}\n")

    try:
        candidates = await source.search(strategy)
    except httpx.HTTPStatusError as exc:
        body = exc.response.text[:600] if exc.response is not None else ""
        print(f"HTTP {exc.response.status_code if exc.response else '??'} from Proxycurl:")
        print(body)
        print("\n-> The request reached Proxycurl but was rejected. If it's a 400, a "
              "query param name is off; if 401/403, the key/plan; if 402, out of credits.")
        return 1
    except Exception as exc:  # noqa: BLE001
        print(f"Request failed: {type(exc).__name__}: {exc}")
        return 1

    print(f"OK — {len(candidates)} candidate(s) mapped.\n")
    for i, c in enumerate(candidates, 1):
        print(f"[{i}] {c.full_name or '(no name)'}  —  {c.headline or ''}")
        print(f"    source={c.source} via={c.source_metadata.get('via')} "
              f"enriched={c.source_metadata.get('enriched')}")
        print(f"    company={c.current_company!r} title={c.current_designation!r} "
              f"location={c.location!r} exp≈{c.total_experience}")
        print(f"    skills={c.skills[:8]}")
        print(f"    profile_url={c.profile_url}")
        print()

    if not candidates:
        print("Reached the API but got 0 results — try a broader title/location, or check "
              "that your plan includes Search + enrichment.")
    return 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
