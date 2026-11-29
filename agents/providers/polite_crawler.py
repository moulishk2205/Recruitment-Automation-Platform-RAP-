"""
Polite Crawlee crawling — the one fetch path for public web pages.

Every source that reads a public page goes through ``polite_crawl``: the Hacker
News "Who wants to be hired?" threads, and a page a recruiter imports by URL.
The rules are written down once, here, so they hold everywhere:

* **robots.txt is honoured**, including its Crawl-delay (enforced per domain by
  Crawlee's ``ThrottlingRequestManager``). A disallowed URL is reported through
  ``on_skipped`` and never fetched.
* **An honest User-Agent** (``SOURCING_USER_AGENT``) on every request, robots.txt
  included. Crawlee's default Firefox impersonation is switched off
  (``browser=None``): plain TLS and our own headers.
* **A low rate** (``max_requests_per_minute``) and small concurrency.
* **No proxies, no session rotation, no retry-on-block.** A block is an answer,
  not an obstacle.
* **In-memory storage.** Every run gets a fresh in-memory queue that is dropped
  afterwards, so nothing is written into the repo and a second run in the same
  process refetches instead of being deduplicated against the first.

Crawlee is imported inside the function: it is only needed when a page is
actually fetched.
"""

from __future__ import annotations

import asyncio
import uuid
from datetime import timedelta
from typing import TYPE_CHECKING, Awaitable, Callable, Dict, Optional, Sequence

if TYPE_CHECKING:  # pragma: no cover - typing only
    from crawlee import Request
    from crawlee.crawlers import BasicCrawlingContext, HttpCrawlingContext
    from crawlee.http_clients import HttpClient

#: What an HTML page fetch asks for.
HTML_ACCEPT = "text/html,application/xhtml+xml"

RequestHandler = Callable[["HttpCrawlingContext"], Awaitable[None]]
#: (url, reason) — the reason is Crawlee's, e.g. "robots_txt".
SkippedHandler = Callable[[str, str], Awaitable[None]]
#: Called once a request has failed for good (after any retries).
FailedHandler = Callable[["BasicCrawlingContext", Exception], Awaitable[None]]


def honest_headers(user_agent: str, accept: str = HTML_ACCEPT) -> Dict[str, str]:
    """The only headers a polite crawl sends: who we are and what we accept."""
    return {"User-Agent": user_agent, "Accept": accept, "Accept-Language": "en"}


def honest_http_client(user_agent: str, accept: str = HTML_ACCEPT) -> "HttpClient":
    """Crawlee's Impit client with impersonation off and honest headers."""
    from crawlee.http_clients import ImpitHttpClient

    # browser=None turns off Crawlee's default Firefox impersonation: plain
    # TLS, our own honest headers, no proxy.
    return ImpitHttpClient(browser=None, headers=honest_headers(user_agent, accept))


async def polite_crawl(
    requests: Sequence["Request"],
    handler: RequestHandler,
    *,
    user_agent: str,
    domains: Sequence[str],
    max_requests_per_minute: float,
    max_requests: int,
    max_concurrency: int = 1,
    request_timeout_seconds: float = 30.0,
    navigation_timeout_seconds: Optional[float] = None,
    max_request_retries: int = 1,
    accept: str = HTML_ACCEPT,
    http_client: Optional["HttpClient"] = None,
    on_skipped: Optional[SkippedHandler] = None,
    on_failed: Optional[FailedHandler] = None,
    queue_alias: str = "crawl",
    stop_after_seconds: Optional[float] = None,
) -> None:
    """
    Run one polite crawl over ``requests``, calling ``handler`` for every page.

    Parameters
    ----------
    domains:
        Hostnames whose robots.txt Crawl-delay is enforced between requests.
    max_requests:
        Hard cap on pages fetched in this run (follow-up requests included).
    navigation_timeout_seconds:
        Budget for fetching one page, redirects included. Crawlee's default
        (one minute) when None.
    http_client:
        Defaults to :func:`honest_http_client`. A caller supplying its own must
        keep impersonation off and send the honest headers.
    stop_after_seconds:
        A time budget. When it runs out Crawlee's ``stop()`` is called: no new
        request starts, requests already in flight finish (bound them with the
        HTTP client's timeouts), and the run returns. Cancelling ``run()``
        instead would leave Crawlee's worker tasks running.
    """
    from crawlee import ConcurrencySettings
    from crawlee import service_locator as global_locator
    from crawlee._service_locator import ServiceLocator
    from crawlee.crawlers import HttpCrawler
    from crawlee.request_loaders import ThrottlingRequestManager
    from crawlee.storage_clients import MemoryStorageClient
    from crawlee.storages import RequestQueue

    run_id = uuid.uuid4().hex[:12]
    # Crawlee's process-wide configuration and event manager are shared;
    # storage is not: every run gets its own in-memory store.
    configuration = global_locator.get_configuration()
    storage_client = MemoryStorageClient()
    locator = ServiceLocator(
        configuration=configuration,
        event_manager=global_locator.get_event_manager(),
        storage_client=storage_client,
    )

    async def open_queue(*, alias: str, storage_client=storage_client, configuration=configuration):
        # Run-scoped alias: a queue left behind by an earlier run is never reused.
        return await RequestQueue.open(
            alias=f"{alias}-{run_id}",
            storage_client=storage_client,
            configuration=configuration,
        )

    inner = await open_queue(alias=queue_alias)
    # Enforces robots.txt Crawl-delay per domain on top of the per-minute cap.
    request_manager = ThrottlingRequestManager(
        inner,
        domains=[d for d in dict.fromkeys(domains) if d],
        request_manager_opener=open_queue,
        service_locator=locator,
    )

    concurrency = max(1, int(max_concurrency))
    options = {}
    if navigation_timeout_seconds is not None:
        options["navigation_timeout"] = timedelta(seconds=navigation_timeout_seconds)

    crawler = HttpCrawler(
        storage_client=storage_client,
        request_manager=request_manager,
        http_client=http_client or honest_http_client(user_agent, accept),
        respect_robots_txt_file=True,
        concurrency_settings=ConcurrencySettings(
            min_concurrency=1,
            desired_concurrency=concurrency,
            max_concurrency=concurrency,
            max_tasks_per_minute=max(0.1, float(max_requests_per_minute)),
        ),
        max_request_retries=max_request_retries,
        max_requests_per_crawl=max(1, int(max_requests)),
        # No anti-blocking behaviour: a block is an answer, not an obstacle.
        retry_on_blocked=False,
        use_session_pool=False,
        request_handler_timeout=timedelta(seconds=request_timeout_seconds),
        configure_logging=False,
        **options,
    )

    crawler.router.default_handler(handler)
    if on_skipped is not None:
        crawler.on_skipped_request(on_skipped)
    if on_failed is not None:
        crawler.failed_request_handler(on_failed)

    stop_timer = None
    if stop_after_seconds is not None:
        stop_timer = asyncio.get_running_loop().call_later(
            max(0.0, stop_after_seconds), crawler.stop, "time budget reached"
        )
    try:
        await crawler.run(list(requests))
    finally:
        if stop_timer is not None:
            stop_timer.cancel()
        try:
            await request_manager.drop()
        except Exception:  # noqa: BLE001 — cleanup must not mask the crawl's outcome
            pass
