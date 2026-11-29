"""
GitHub candidate source — public developer profiles via the official REST API.

A GitHub profile is something a developer publishes about themselves: name (if
they set one), location, company, bio, website, and an email only if they chose
to make it public. This adapter reads those through GitHub's documented REST
API — user search, then one profile request per hit — and nothing else: no
page scraping, no commit-email mining, no private data.

How it maps
-----------
``SearchStrategy`` -> ``GET /search/users?q=location:"<city>" language:<lang> type:user``
where ``<lang>`` is the first strategy skill that maps to a GitHub language
(FastAPI -> Python, Spring Boot -> Java, ...). Then ``GET /users/<login>`` for
up to ``GITHUB_MAX_PROFILES`` hits (default 15 without a token, 50 with one).

Rate limits are respected, never worked around
----------------------------------------------
Unauthenticated callers get a small budget (10 searches a minute, 60 requests
an hour); ``GITHUB_TOKEN`` raises it. When ``X-RateLimit-Remaining`` reaches 0
or GitHub answers 403/429 with a rate-limit signal, the adapter stops at once
and returns the profiles it already has, with a logged note. It never retries
and never waits out ``Retry-After`` inside a sourcing run. A search that is
rate-limited before returning anything raises, so the run reports GitHub as
unavailable rather than as "found nobody".

Contact
-------
GitHub's Acceptable Use Policies forbid using GitHub data for bulk unsolicited
email. Every record carries that as ``source_metadata.contact_policy``, so the
recruiter contacts people individually.
"""

from __future__ import annotations

import asyncio
import os
import re
from typing import Any, Dict, List, Optional, Sequence, Tuple

import httpx

from core.search_strategy import SearchStrategy
from providers.base import CandidateSource, SourcedCandidate
from shared.config import Settings
from shared.logger import get_logger

logger = get_logger(__name__)

DEFAULT_TIMEOUT_SECONDS = 15.0
DEFAULT_REQUEST_DELAY_SECONDS = 0.25

CONTACT_POLICY = (
    "GitHub's Acceptable Use Policies forbid bulk unsolicited email using GitHub "
    "data; contact individually."
)

#: GitHub languages this adapter searches by, as GitHub spells them.
GITHUB_LANGUAGES = (
    "Python", "Java", "JavaScript", "TypeScript", "Go", "Ruby", "C#", "C++",
    "PHP", "Kotlin", "Swift", "Rust", "Scala",
)

#: Strategy skill (lowercase) -> GitHub language. Frameworks map to their language.
_SKILL_TO_LANGUAGE: Dict[str, str] = {
    **{lang.lower(): lang for lang in GITHUB_LANGUAGES},
    "golang": "Go",
    "csharp": "C#",
    ".net": "C#",
    "asp.net": "C#",
    "cpp": "C++",
    "js": "JavaScript",
    "node": "JavaScript",
    "node.js": "JavaScript",
    "nodejs": "JavaScript",
    "react": "JavaScript",
    "vue": "JavaScript",
    "ts": "TypeScript",
    "angular": "TypeScript",
    "django": "Python",
    "flask": "Python",
    "fastapi": "Python",
    "pandas": "Python",
    "spring": "Java",
    "spring boot": "Java",
    "rails": "Ruby",
    "ruby on rails": "Ruby",
    "laravel": "PHP",
    "android": "Kotlin",
    "ios": "Swift",
    "spark": "Scala",
}


class GitHubRateLimitError(RuntimeError):
    """GitHub refused the search on rate limit before anything was found."""


class GitHubSource(CandidateSource):
    """Developer profiles from GitHub's REST user search."""

    NAME = "GITHUB"
    REQUIRES_CREDENTIALS = False  # a token only raises the rate limit

    BASE_URL = os.getenv("GITHUB_API_BASE_URL", "https://api.github.com")
    CREDENTIAL_ENV = ("GITHUB_TOKEN",)

    def __init__(
        self,
        token: Optional[str] = None,
        client: Optional[httpx.AsyncClient] = None,
        max_profiles: Optional[int] = None,
        user_agent: Optional[str] = None,
        timeout: float = DEFAULT_TIMEOUT_SECONDS,
        request_delay: float = DEFAULT_REQUEST_DELAY_SECONDS,
    ) -> None:
        self._token = token if token is not None else self._token_from_env()
        self._client = client  # injected in tests; no network
        self._timeout = timeout
        self._delay = max(0.0, request_delay)
        self._user_agent = user_agent or Settings.SOURCING_USER_AGENT
        configured_cap = max_profiles if max_profiles is not None else Settings.GITHUB_MAX_PROFILES
        self._max_profiles = configured_cap if configured_cap and configured_cap > 0 else (
            50 if self._token else 15
        )
        #: Human-readable notes from the last search (rate-limit stops etc.).
        self.notes: List[str] = []

    @classmethod
    def _token_from_env(cls) -> Optional[str]:
        for name in cls.CREDENTIAL_ENV:
            value = os.getenv(name)
            if value and value.strip():
                return value.strip()
        return None

    @property
    def configured(self) -> bool:
        # Works unauthenticated, within GitHub's small anonymous limits.
        return True

    # ------------------------------------------------------------------

    def build_query(self, strategy: SearchStrategy) -> Tuple[Optional[str], List[str]]:
        """The user-search query, and the GitHub language(s) it targets."""
        languages = self._languages(strategy)
        if not languages:
            return None, []

        parts: List[str] = []
        city = _city(strategy.locations[0]) if strategy.locations else ""
        if city and not re.match(r"remote\b", city, re.IGNORECASE):
            parts.append(f'location:"{city}"' if " " in city else f"location:{city}")
        parts.append(f"language:{_language_qualifier(languages[0])}")
        parts.append("type:user")
        return " ".join(parts), languages[:1]

    async def search(self, strategy: SearchStrategy) -> List[SourcedCandidate]:
        self.notes = []
        if not strategy.is_searchable():
            return []

        query, languages = self.build_query(strategy)
        if query is None:
            note = "No strategy skill maps to a GitHub language; GitHub not searched."
            self.notes.append(note)
            logger.info(note, extra={"provider": self.NAME})
            return []

        cap = min(self._max_profiles, strategy.max_results_per_provider)
        base = self.BASE_URL.rstrip("/")

        owns_client = self._client is None
        client = self._client or httpx.AsyncClient(timeout=self._timeout)
        candidates: List[SourcedCandidate] = []
        try:
            response = await client.get(
                f"{base}/search/users",
                params={"q": query, "per_page": min(cap, 100)},
                headers=self._headers(),
            )
            limited = self._rate_limit_note(response)
            if response.status_code in (403, 429) and limited:
                raise GitHubRateLimitError(limited)
            response.raise_for_status()
            # Search has its own budget; an exhausted search window does not
            # stop the profile requests, which draw on the core budget.
            items = [i for i in (response.json() or {}).get("items") or [] if isinstance(i, dict)]

            for item in items[:cap]:
                login = item.get("login")
                if not login or item.get("type", "User") != "User":
                    continue
                if self._delay:
                    await asyncio.sleep(self._delay)

                profile_response = await client.get(
                    f"{base}/users/{login}", headers=self._headers()
                )
                limited = self._rate_limit_note(profile_response)
                if profile_response.status_code in (403, 429) and limited:
                    self._stop(limited, fetched=len(candidates), wanted=min(cap, len(items)))
                    break
                if profile_response.status_code == 404:
                    continue  # account deleted between search and fetch
                profile_response.raise_for_status()

                mapped = self._map(profile_response.json() or {}, query, languages, strategy)
                if mapped is not None:
                    candidates.append(mapped)

                if limited:
                    self._stop(limited, fetched=len(candidates), wanted=min(cap, len(items)))
                    break
        finally:
            if owns_client:
                await client.aclose()

        logger.info(
            "provider search completed",
            extra={"provider": self.NAME, "returned": len(candidates)},
        )
        return candidates

    # ------------------------------------------------------------------

    def _headers(self) -> Dict[str, str]:
        headers = {
            "Accept": "application/vnd.github+json",
            "X-GitHub-Api-Version": "2022-11-28",
            "User-Agent": self._user_agent,
        }
        if self._token:
            headers["Authorization"] = f"Bearer {self._token}"
        return headers

    @staticmethod
    def _rate_limit_note(response: httpx.Response) -> Optional[str]:
        """A note when this response says the rate-limit window is exhausted."""
        remaining = response.headers.get("X-RateLimit-Remaining")
        retry_after = response.headers.get("Retry-After")
        if remaining is not None and remaining.strip() == "0":
            reset = response.headers.get("X-RateLimit-Reset")
            return f"GitHub rate limit reached (X-RateLimit-Remaining: 0, resets at epoch {reset or '?'})."
        if response.status_code in (403, 429) and retry_after:
            return f"GitHub asked to back off (Retry-After: {retry_after}s)."
        if response.status_code in (403, 429) and "rate limit" in response.text.lower():
            return "GitHub secondary rate limit hit."
        return None

    def _stop(self, note: str, *, fetched: int, wanted: int) -> None:
        message = f"{note} Stopped after {fetched} of {wanted} profiles; not retried."
        self.notes.append(message)
        logger.warning(
            "GitHub search stopped on rate limit",
            extra={"provider": self.NAME, "fetched": fetched, "wanted": wanted},
        )

    @staticmethod
    def _languages(strategy: SearchStrategy) -> List[str]:
        out: List[str] = []
        for skill in (
            list(strategy.mandatory_skills)
            + list(strategy.keywords)
            + list(strategy.preferred_skills)
        ):
            language = _SKILL_TO_LANGUAGE.get((skill or "").strip().lower())
            if language and language not in out:
                out.append(language)
        return out

    # ------------------------------------------------------------------
    # One profile, by login (a recruiter imported its URL)
    # ------------------------------------------------------------------

    async def fetch_profile(
        self, login: str, strategy: SearchStrategy
    ) -> Optional[SourcedCandidate]:
        """
        One public profile through the official API, mapped like a search hit.

        ``GET /users/<login>``, then ``GET /users/<login>/repos`` for the
        languages of the person's own (non-fork) public repositories, which
        stand in for the language a user search would have matched on. Returns
        None when the account does not exist. Raises ``GitHubRateLimitError``
        when GitHub refuses on rate limit (never retried), and ``httpx`` errors
        for anything else.
        """
        if not _LOGIN_RE.fullmatch(login or ""):
            return None
        base = self.BASE_URL.rstrip("/")
        owns_client = self._client is None
        client = self._client or httpx.AsyncClient(timeout=self._timeout)
        try:
            response = await client.get(f"{base}/users/{login}", headers=self._headers())
            limited = self._rate_limit_note(response)
            if response.status_code in (403, 429) and limited:
                raise GitHubRateLimitError(limited)
            if response.status_code == 404:
                return None
            response.raise_for_status()
            user = response.json() or {}
            if user.get("type", "User") != "User":
                return None  # an organisation is not a candidate

            languages: List[str] = []
            if not limited:
                if self._delay:
                    await asyncio.sleep(self._delay)
                repos = await client.get(
                    f"{base}/users/{login}/repos",
                    params={"type": "owner", "sort": "pushed", "per_page": 30},
                    headers=self._headers(),
                )
                # Languages are a bonus: a refused or failed repo list leaves
                # them out rather than losing the profile.
                if repos.status_code == 200:
                    languages = _repo_languages(repos.json())
        finally:
            if owns_client:
                await client.aclose()

        return self.map_profile(
            user,
            strategy,
            languages=languages,
            evidence=f"GitHub profile @{user.get('login') or login} via the REST API",
        )

    def _map(
        self,
        user: Dict[str, Any],
        query: str,
        languages: Sequence[str],
        strategy: SearchStrategy,
    ) -> Optional[SourcedCandidate]:
        login = user.get("login")
        return self.map_profile(
            user,
            strategy,
            languages=languages,
            evidence=f"GitHub profile @{login} via REST user search ({query.replace(' type:user', '')})",
        )

    def map_profile(
        self,
        user: Dict[str, Any],
        strategy: SearchStrategy,
        *,
        languages: Sequence[str],
        evidence: str,
    ) -> Optional[SourcedCandidate]:
        """A ``GET /users/<login>`` payload as a candidate. Only what the person set."""
        login = user.get("login")
        html_url = user.get("html_url")
        if not login or not html_url:
            return None

        bio = _text(user.get("bio"))
        blog = _website(user.get("blog"))
        linkedin = blog if blog and _is_linkedin(blog) else None
        portfolio = None if linkedin else blog

        skills: List[str] = list(languages)
        for skill in list(strategy.mandatory_skills) + list(strategy.preferred_skills) + list(strategy.keywords):
            if bio and skill and _mentions(bio, skill) and skill.lower() not in {s.lower() for s in skills}:
                skills.append(skill)

        company = _text(user.get("company"))
        return SourcedCandidate(
            source=self.NAME,
            source_candidate_id=str(login),
            profile_url=html_url,
            source_metadata={
                "method": "OFFICIAL_API",
                "evidence": evidence,
                "handle": login,
                "github": html_url,
                "linkedin": linkedin,
                "portfolio": portfolio,
                "hireable": user.get("hireable"),
                "updated_at": user.get("updated_at"),
                "public_repos": user.get("public_repos"),
                "contact_policy": CONTACT_POLICY,
            },
            # Only what the person set on their profile; never inferred from the login.
            full_name=_text(user.get("name")),
            email=_text(user.get("email")),
            location=_text(user.get("location")),
            headline=bio,
            current_company=company.lstrip("@").strip() if company else None,
            skills=skills,
        )


# =============================================================================
# Helpers
# =============================================================================


#: A GitHub login: alphanumerics and single hyphens, at most 39 characters.
_LOGIN_RE = re.compile(r"[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})")

#: github.com paths that are site pages, not people.
RESERVED_PATHS = frozenset(
    {
        "about", "apps", "blog", "collections", "contact", "customer-stories",
        "enterprise", "events", "explore", "features", "issues", "join",
        "login", "marketplace", "new", "notifications", "orgs", "organizations",
        "pricing", "pulls", "readme", "search", "security", "settings",
        "signup", "site", "sponsors", "team", "topics", "trending",
    }
)


def profile_login(url: str) -> Optional[str]:
    """
    The login when ``url`` is a GitHub *profile* (``github.com/<login>``).

    A repository, gist or site page is not a profile and returns None.
    """
    match = re.match(r"^https?://(?:www\.)?github\.com(/[^?#]*)?(?:[?#].*)?$", (url or "").strip(), re.I)
    if not match:
        return None
    parts = [p for p in (match.group(1) or "").split("/") if p]
    if len(parts) != 1 or parts[0].lower() in RESERVED_PATHS:
        return None
    return parts[0] if _LOGIN_RE.fullmatch(parts[0]) else None


def _repo_languages(repos: Any) -> List[str]:
    """Languages of a person's own repositories, most used first. Forks are someone else's code."""
    counts: Dict[str, int] = {}
    for repo in repos if isinstance(repos, list) else []:
        if not isinstance(repo, dict) or repo.get("fork"):
            continue
        language = _text(repo.get("language"))
        if language:
            counts[language] = counts.get(language, 0) + 1
    return [lang for lang, _ in sorted(counts.items(), key=lambda kv: (-kv[1], kv[0]))][:5]


def _city(location: str) -> str:
    return (location or "").split(",")[0].strip().replace('"', "")


def _language_qualifier(language: str) -> str:
    # GitHub's search grammar spells these languages by their linguist alias.
    return {"C#": "csharp", "C++": "cpp"}.get(language, language)


def _text(value: Any) -> Optional[str]:
    if isinstance(value, str) and value.strip():
        return value.strip()
    return None


def _website(value: Any) -> Optional[str]:
    text = _text(value)
    if not text:
        return None
    return text if re.match(r"https?://", text, re.IGNORECASE) else f"https://{text}"


def _is_linkedin(url: str) -> bool:
    host = re.sub(r"^https?://", "", url, flags=re.IGNORECASE).split("/")[0].lower()
    return host == "linkedin.com" or host.endswith(".linkedin.com")


def _mentions(text: str, term: str) -> bool:
    body = re.escape(term.strip())
    if len(term.strip()) <= 2 and any(ch.isupper() for ch in term):
        body = f"(?-i:{body})"
    return bool(re.search(rf"(?<![\w+#.]){body}(?![\w+#])", text, re.IGNORECASE))
