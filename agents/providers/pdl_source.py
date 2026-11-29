"""
People Data Labs (PDL) candidate source — US candidate data across many sources.

Where Proxycurl covers LinkedIn specifically, PDL is an **aggregator**: one
Person Search returns candidates compiled from many public sources (job boards +
professional profiles). It's the practical way to reach "all US candidate info
wherever possible" without wiring a dozen fragile per-portal scrapers.

Authorised access only (the service charter): PDL is a licensed data API — this
adapter calls it over REST with your API key. No scraping, browser automation,
CAPTCHA solving or rate-limit evasion by this service.

US only
-------
Every query pins ``location_country = "united states"``, and mapping double-checks
it — non-US records are dropped. (Naukri and other non-US native portals stay
disabled.)

Contract (verified against docs.peopledatalabs.com):
  POST https://api.peopledatalabs.com/v5/person/search
  header  X-Api-Key: <key>
  body    {"query": <Elasticsearch 7.7 query>, "size": 1..100}
  resp    {"status": 200, "data": [<person>...], "total": N, "scroll_token": "..."}

Honest limits: contact fields (``work_email``/``phone_numbers``) are only present
for records where PDL has them and your plan returns them; ``skills`` /
``experience`` likewise vary by record — all are mapped defensively (default
empty/None), never fabricated.
"""

from __future__ import annotations

import os
from typing import Any, Dict, List, Optional

import httpx

from core.errors import ProviderNotConfiguredError
from core.search_strategy import SearchStrategy
from providers.base import CandidateSource, SourcedCandidate
from shared.logger import get_logger

logger = get_logger(__name__)

DEFAULT_TIMEOUT_SECONDS = 25.0
MAX_SIZE = 100
US_COUNTRY = "united states"


class PdlCandidateSource(CandidateSource):
    """US candidate profiles via the People Data Labs Person Search API."""

    NAME = "PDL"
    REQUIRES_CREDENTIALS = True

    BASE_URL = os.getenv("PDL_BASE_URL", "https://api.peopledatalabs.com")
    SEARCH_PATH = "/v5/person/search"
    CREDENTIAL_ENV = ("PDL_API_KEY", "PEOPLE_DATA_LABS_API_KEY")

    def __init__(
        self,
        credential: Optional[str] = None,
        client: Optional[httpx.AsyncClient] = None,
        timeout: float = DEFAULT_TIMEOUT_SECONDS,
    ) -> None:
        self._credential = credential or self._credential_from_env()
        self._client = client  # injected in tests; no network
        self._timeout = timeout

    @classmethod
    def _credential_from_env(cls) -> Optional[str]:
        for name in cls.CREDENTIAL_ENV:
            value = os.getenv(name)
            if value and value.strip():
                return value.strip()
        return None

    @property
    def configured(self) -> bool:
        return bool(self._credential)

    # ------------------------------------------------------------------

    def build_query(self, strategy: SearchStrategy) -> Dict[str, Any]:
        """Build the Elasticsearch query — US-pinned, title/skill targeted."""
        must: List[Dict[str, Any]] = [{"term": {"location_country": US_COUNTRY}}]
        should: List[Dict[str, Any]] = []

        titles = [t for t in (strategy.job_titles or []) if t]
        skills = [s.lower() for s in (strategy.mandatory_skills or []) if s]
        keywords = [k.lower() for k in (strategy.keywords or []) if k]

        if titles:
            must.append(
                {
                    "bool": {
                        "should": [{"match": {"job_title": t}} for t in titles],
                        "minimum_should_match": 1,
                    }
                }
            )
            if skills:
                should.append({"terms": {"skills": skills}})
        elif skills or keywords:
            # No title to anchor on — require the skills/keywords instead.
            must.append({"terms": {"skills": skills or keywords}})

        if strategy.locations:
            should.append({"match": {"location_name": strategy.locations[0]}})

        query: Dict[str, Any] = {"bool": {"must": must}}
        if should:
            query["bool"]["should"] = should
        return query

    async def search(self, strategy: SearchStrategy) -> List[SourcedCandidate]:
        if not self.configured:
            raise ProviderNotConfiguredError(self.NAME)
        if not strategy.is_searchable():
            return []

        url = f"{self.BASE_URL.rstrip('/')}{self.SEARCH_PATH}"
        body = {
            "query": self.build_query(strategy),
            "size": min(strategy.max_results_per_provider, MAX_SIZE),
        }

        owns_client = self._client is None
        client = self._client or httpx.AsyncClient(timeout=self._timeout)
        try:
            response = await client.post(
                url,
                json=body,
                headers={
                    "Accept": "application/json",
                    "Content-Type": "application/json",
                    "X-Api-Key": self._credential or "",
                },
            )
            # PDL returns 404 when a valid query simply matched nobody.
            if response.status_code == 404:
                logger.info("PDL search matched no records", extra={"provider": self.NAME})
                return []
            response.raise_for_status()
            payload = response.json()
        finally:
            if owns_client:
                await client.aclose()

        rows = (payload or {}).get("data") or []
        candidates: List[SourcedCandidate] = []
        for row in rows:
            if not isinstance(row, dict):
                continue
            try:
                mapped = self._map(row)
            except Exception as exc:  # noqa: BLE001 — one bad row must not lose the page
                logger.warning(
                    "Skipping unmappable PDL record",
                    extra={"provider": self.NAME, "error_type": type(exc).__name__},
                )
                continue
            if mapped is not None:
                candidates.append(mapped)

        logger.info(
            "provider search completed",
            extra={"provider": self.NAME, "returned": len(candidates)},
        )
        return candidates[: strategy.max_results_per_provider]

    # ------------------------------------------------------------------

    def _map(self, person: Dict[str, Any]) -> Optional[SourcedCandidate]:
        # US-only guard (belt-and-braces; the query already pins the country).
        country = (person.get("location_country") or "").strip().lower()
        if country and country not in {US_COUNTRY, "us", "usa"}:
            return None

        identifier = (
            person.get("id")
            or person.get("linkedin_url")
            or person.get("work_email")
        )
        name = person.get("full_name") or " ".join(
            p for p in (person.get("first_name"), person.get("last_name")) if p
        )
        if not identifier or not name:
            return None

        return SourcedCandidate(
            source=self.NAME,
            source_candidate_id=str(identifier),
            profile_url=self._linkedin_url(person.get("linkedin_url")),
            source_metadata={
                "via": "PEOPLE_DATA_LABS",
                "pdl_id": person.get("id"),
                "linkedin_url": person.get("linkedin_url"),
            },
            full_name=name,
            email=self._email(person),
            phone=self._phone(person),
            location=person.get("location_name"),
            headline=person.get("job_title"),
            current_company=person.get("job_company_name"),
            current_designation=person.get("job_title"),
            total_experience=self._as_float(person.get("inferred_years_experience")),
            skills=self._as_list(person.get("skills")),
            education=self._education(person),
            certifications=self._certifications(person),
            resume_text=person.get("job_summary"),
        )

    # ---- field helpers ------------------------------------------------

    @staticmethod
    def _linkedin_url(value: Any) -> Optional[str]:
        if not value or not isinstance(value, str):
            return None
        return value if value.startswith("http") else f"https://{value}"

    @staticmethod
    def _email(person: Dict[str, Any]) -> Optional[str]:
        if person.get("work_email"):
            return person["work_email"]
        emails = person.get("emails") or []
        for e in emails:
            if isinstance(e, dict) and e.get("address"):
                return e["address"]
            if isinstance(e, str) and e:
                return e
        personal = person.get("personal_emails") or []
        return personal[0] if personal and isinstance(personal[0], str) else None

    @staticmethod
    def _phone(person: Dict[str, Any]) -> Optional[str]:
        phones = person.get("phone_numbers") or []
        if phones and isinstance(phones[0], str):
            return phones[0]
        return person.get("mobile_phone")

    @staticmethod
    def _education(person: Dict[str, Any]) -> List[str]:
        out: List[str] = []
        for e in person.get("education") or []:
            if not isinstance(e, dict):
                continue
            school = e.get("school")
            name = school.get("name") if isinstance(school, dict) else None
            if name:
                out.append(str(name))
        return out

    @staticmethod
    def _certifications(person: Dict[str, Any]) -> List[str]:
        out: List[str] = []
        for c in person.get("certifications") or []:
            if isinstance(c, dict) and c.get("name"):
                out.append(str(c["name"]))
            elif isinstance(c, str) and c:
                out.append(c)
        return out

    @staticmethod
    def _as_list(value: Any) -> List[str]:
        if isinstance(value, list):
            return [str(v).strip() for v in value if str(v).strip()]
        if isinstance(value, str) and value.strip():
            return [part.strip() for part in value.split(",") if part.strip()]
        return []

    @staticmethod
    def _as_float(value: Any) -> Optional[float]:
        try:
            return float(value) if value is not None else None
        except (TypeError, ValueError):
            return None
