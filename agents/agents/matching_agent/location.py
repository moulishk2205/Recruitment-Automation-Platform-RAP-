"""
Location Fit

Deterministic location scoring for candidate-job matching.
No LLM is involved.

Most US IT staffing roles are on-site or hybrid, so where a
candidate lives is part of how well they match the job. This
module reads the free-text locations on both sides ("Austin, TX",
"Austin, Texas", "Round Rock, TX (Austin area)", "Remote (US)")
into comparable places and grades the relationship using
``shared.matching_config.LOCATION_FIT``:

    remote role, or no job location stated        1.0
    same city                                     1.0
    job names only a state/country; candidate in  1.0
    same US state                                 0.7
    candidate stated they are willing to relocate 0.6
    candidate location unknown                    0.5
    elsewhere                                     0.2

Hybrid roles are location-bound and are graded like on-site ones.
An unknown candidate location is neutral: missing data is not
evidence that someone is far away.
"""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass
from typing import Dict, FrozenSet, List, Optional, Sequence, Tuple

from shared.matching_config import LOCATION_FIT
from shared.schemas import RequirementSchema, ResumeSchema


# =====================================================
# Fit Reasons
# =====================================================

REMOTE_ROLE = "remote_role"
NO_JOB_LOCATION = "no_job_location"
SAME_CITY = "same_city"
IN_JOB_AREA = "in_job_area"
SAME_STATE = "same_state"
WILLING_TO_RELOCATE = "willing_to_relocate"
CANDIDATE_LOCATION_UNKNOWN = "candidate_location_unknown"
ELSEWHERE = "elsewhere"


def _fit_score(reason: str) -> float:
    """The configured 0-1 fit for a reason."""
    return getattr(LOCATION_FIT, reason)


# =====================================================
# Reference Data
# =====================================================

US_STATES: Dict[str, str] = {
    "alabama": "AL", "alaska": "AK", "arizona": "AZ", "arkansas": "AR",
    "california": "CA", "colorado": "CO", "connecticut": "CT",
    "delaware": "DE", "district of columbia": "DC", "florida": "FL",
    "georgia": "GA", "hawaii": "HI", "idaho": "ID", "illinois": "IL",
    "indiana": "IN", "iowa": "IA", "kansas": "KS", "kentucky": "KY",
    "louisiana": "LA", "maine": "ME", "maryland": "MD",
    "massachusetts": "MA", "michigan": "MI", "minnesota": "MN",
    "mississippi": "MS", "missouri": "MO", "montana": "MT",
    "nebraska": "NE", "nevada": "NV", "new hampshire": "NH",
    "new jersey": "NJ", "new mexico": "NM", "new york": "NY",
    "north carolina": "NC", "north dakota": "ND", "ohio": "OH",
    "oklahoma": "OK", "oregon": "OR", "pennsylvania": "PA",
    "rhode island": "RI", "south carolina": "SC", "south dakota": "SD",
    "tennessee": "TN", "texas": "TX", "utah": "UT", "vermont": "VT",
    "virginia": "VA", "washington": "WA", "west virginia": "WV",
    "wisconsin": "WI", "wyoming": "WY",
}

_STATE_CODES = frozenset(US_STATES.values())

_US_NAMES = frozenset({"us", "usa", "united states", "united states of america"})

#: Other spellings of one city.
_CITY_ALIASES: Dict[str, str] = {
    "nyc": "new york",
    "new york city": "new york",
    "manhattan": "new york",
    "brooklyn": "new york",
    "sf": "san francisco",
    "san fran": "san francisco",
    "philly": "philadelphia",
    "saint louis": "st louis",
    "stl": "st louis",
}

#: Metro areas, read as the cities they cover.
_BAY_AREA = (("san francisco", "oakland", "san jose"), "CA")
_DFW = (("dallas", "fort worth"), "TX")
_METROS: Dict[str, Tuple[Tuple[str, ...], str]] = {
    "bay area": _BAY_AREA,
    "sf bay area": _BAY_AREA,
    "san francisco bay area": _BAY_AREA,
    "silicon valley": (("san jose", "palo alto", "mountain view", "sunnyvale"), "CA"),
    "dfw": _DFW,
    "dallas fort worth": _DFW,
}

#: The state of major US tech-hub cities whose names are unambiguous, used
#: only when a location names the city alone ("Austin"). A stated state
#: always wins ("Austin, MN" stays in Minnesota).
_CITY_STATES: Dict[str, str] = {
    "new york": "NY", "jersey city": "NJ", "hoboken": "NJ",
    "boston": "MA", "philadelphia": "PA", "pittsburgh": "PA",
    "baltimore": "MD", "reston": "VA", "herndon": "VA", "mclean": "VA",
    "raleigh": "NC", "charlotte": "NC", "atlanta": "GA", "miami": "FL",
    "orlando": "FL", "tampa": "FL", "jacksonville": "FL",
    "nashville": "TN", "memphis": "TN", "chicago": "IL", "detroit": "MI",
    "ann arbor": "MI", "cleveland": "OH", "cincinnati": "OH",
    "indianapolis": "IN", "minneapolis": "MN", "milwaukee": "WI",
    "st louis": "MO", "omaha": "NE", "austin": "TX", "dallas": "TX",
    "houston": "TX", "san antonio": "TX", "fort worth": "TX",
    "plano": "TX", "irving": "TX", "round rock": "TX", "denver": "CO",
    "boulder": "CO", "phoenix": "AZ", "scottsdale": "AZ", "tucson": "AZ",
    "salt lake city": "UT", "las vegas": "NV", "albuquerque": "NM",
    "boise": "ID", "seattle": "WA", "bellevue": "WA", "redmond": "WA",
    "san francisco": "CA", "oakland": "CA", "san jose": "CA",
    "palo alto": "CA", "mountain view": "CA", "sunnyvale": "CA",
    "los angeles": "CA", "san diego": "CA", "irvine": "CA",
    "sacramento": "CA", "honolulu": "HI", "new orleans": "LA",
}

#: Words around a place that are not part of it ("Greater Austin Area",
#: "based in Denver", "Remote (US only)", "Austin, TX (CST)").
_TIME_ZONES = frozenset({
    "utc", "gmt", "est", "edt", "cst", "cdt", "mst", "mdt", "pst", "pdt",
    "et", "pt", "ist", "cet",
})
_LEADING_QUALIFIERS = frozenset({
    "greater", "metro", "based", "in", "near", "around", "currently",
    "located", "living", "remote", "remotely", "hybrid", "onsite", "on",
    "site", "office", "anywhere", "within", "the", "from", "to", "open",
    "relocation", "northern", "southern", "eastern", "western", "central",
    "upstate", "downtown",
})
_TRAILING_QUALIFIERS = _TIME_ZONES | frozenset({
    "area", "metro", "metropolitan", "region", "only", "preferred",
    "based", "remote", "remotely", "hybrid", "onsite", "on", "site",
    "office", "open", "to", "relocation", "relocating", "willing",
})
#: A fragment made only of these names no place ("Remote", "Anywhere",
#: "Flexible", "N/A", "EST").
_NON_PLACE_WORDS = _LEADING_QUALIFIERS | _TRAILING_QUALIFIERS | frozenset({
    "worldwide", "global", "globally", "flexible", "wfh", "work", "home",
    "any", "n", "a", "na", "tbd", "tba", "multiple", "various",
    "locations", "location", "relocate", "fully", "full", "first",
    "friendly", "async", "distributed", "telecommute", "nomad", "digital",
    "person", "time", "zone", "zones", "timezone", "and", "or",
})
#: Place names are short; a longer fragment is prose ("no sponsorship
#: needed, willing to obtain ...") and names nothing beyond a leading state.
_MAX_PLACE_WORDS = 4

_PAREN_RE = re.compile(r"[(\[]([^()\[\]]*)[)\]]")
_HINT_MARKER_RE = re.compile(r"\x00(\d+)\x00")
# Between alternative places: "Austin, TX / Remote", "NYC or SF",
# "Dallas & Austin", "Onsite - Austin, TX", or a new sentence
# ("Alpharetta, GA (Atlanta). US citizen"; "St. Louis" is not one).
# Only lowercase "or"/"and": "OR" is Oregon.
_ALTERNATIVE_RE = re.compile(
    r"\s*(?:[/|;&+]|\s-\s|[–—]|\sor\s|\sand\s"
    r"|(?:(?<=[a-z]{3})|(?<=[)\x00]))\.\s+(?=[A-Z]))\s*"
)
_PIECE_RE = re.compile(r"[,/;|]|\sor\s|\sand\s")
# A place inside parentheses counts when it is marked as nearby
# ("(Austin area)", "(near Austin)") or is a city we know.
_AREA_MARKER_RE = re.compile(r"\b(?:area|metro|greater|near|around)\b", re.I)
_REMOTE_OK_RE = re.compile(r"\b(remote)\s+(?:ok|okay)\b", re.I)
_REMOTE_RE = re.compile(
    r"\b(?:remote(?:ly)?|wfh|work\s+from\s+home|telecommut\w*)\b", re.I
)
_NOT_REMOTE_RE = re.compile(r"\b(?:no|not|non)[\s-]+remote", re.I)
_HYBRID_RE = re.compile(r"\bhybrid\b", re.I)
_ONSITE_RE = re.compile(r"\b(?:on[\s-]?site|in[\s-]office|in[\s-]person)\b", re.I)


# =====================================================
# Models
# =====================================================

@dataclass(frozen=True)
class Place:
    """One place a location string names, normalised for comparison."""

    cities: FrozenSet[str] = frozenset()
    #: Two-letter US state code.
    state: Optional[str] = None
    #: "us", or a non-US country/region as written ("germany", "uk").
    country: Optional[str] = None

    @property
    def named(self) -> bool:
        return bool(self.cities or self.state or self.country)

    @property
    def in_us(self) -> Optional[bool]:
        """True or False when the country is known, None when it is not."""
        if self.state or self.country == "us":
            return True
        return False if self.country else None


@dataclass(frozen=True)
class ParsedLocation:
    """Every place a location string names, plus whether it offers remote."""

    places: Tuple[Place, ...] = ()
    remote: bool = False


@dataclass(frozen=True)
class LocationFit:
    """How well a candidate's location suits the job, and why."""

    score: float
    reason: str
    note: Optional[str] = None


@dataclass(frozen=True)
class _Part:
    """What one comma-separated fragment names."""

    text: str = ""
    cities: FrozenSet[str] = frozenset()
    state: Optional[str] = None
    us: bool = False
    #: A state opening a longer fragment ("TX. Open to relocation").
    lead_state: Optional[str] = None

    @property
    def named(self) -> bool:
        return bool(self.cities or self.state or self.us or self.lead_state)


# =====================================================
# Public API
# =====================================================

def calculate_location_fit(
    requirement: RequirementSchema,
    resume: ResumeSchema,
) -> LocationFit:
    """
    Grade the candidate's location against the job's.

    Returns
    -------
    LocationFit
        Fit between 0.0 and 1.0, the reason, and a one-line
        note built from the two location strings.
    """

    job_text = _display(requirement.location)
    job = parse_location(job_text)

    if _is_remote_role(requirement.work_mode, job):
        return _fit(
            REMOTE_ROLE,
            "Remote role; candidate location does not affect the match.",
        )

    if not job.places:
        return _fit(NO_JOB_LOCATION, "No job location stated.")

    candidate_text = _display(resume.location)
    candidate = parse_location(candidate_text)

    reason = CANDIDATE_LOCATION_UNKNOWN
    if candidate.places:
        reason = max(
            (
                _grade(job_place, candidate_place)
                for job_place in job.places
                for candidate_place in candidate.places
            ),
            key=_fit_score,
        )

    if (
        resume.willing_to_relocate is True
        and _fit_score(WILLING_TO_RELOCATE) > _fit_score(reason)
    ):
        reason = WILLING_TO_RELOCATE

    return _fit(
        reason,
        _note(
            reason,
            job_text,
            candidate_text,
            _setting(requirement.work_mode),
        ),
    )


def parse_location(text: Optional[str]) -> ParsedLocation:
    """
    Read a free-text location into the places it names.

    "Austin, TX / Remote" names Austin and offers remote work;
    "Round Rock, TX (Austin area)" names Round Rock and Austin;
    "Remote" names no place.
    """

    if not text or not text.strip():
        return ParsedLocation()

    # Parenthesised notes belong to the place they follow, so they are
    # held aside while the text is split into alternatives.
    hints: List[str] = []

    def hold(match: "re.Match[str]") -> str:
        hints.append(match.group(1))
        return f" \x00{len(hints) - 1}\x00"

    masked = _PAREN_RE.sub(hold, text)

    places: List[Place] = []
    for alternative in _ALTERNATIVE_RE.split(masked):
        own_hints = [
            hints[int(index)]
            for index in _HINT_MARKER_RE.findall(alternative)
        ]
        main = _HINT_MARKER_RE.sub(" ", alternative)
        places.extend(_read_places(main, own_hints))

    return ParsedLocation(places=tuple(places), remote=_offers_remote(text))


# =====================================================
# Grading
# =====================================================

def _grade(job: Place, candidate: Place) -> str:
    """The fit reason for one job place and one candidate place."""

    if not _consistent(job, candidate):
        return ELSEWHERE

    if _covers(job, candidate):
        if job.cities & candidate.cities:
            return SAME_CITY
        return IN_JOB_AREA

    if job.state and candidate.state == job.state:
        return SAME_STATE

    # Only a country was given, and it does not conflict with the job's.
    if not candidate.cities and not candidate.state:
        return CANDIDATE_LOCATION_UNKNOWN

    return ELSEWHERE


def _covers(area: Place, place: Place) -> bool:
    """True when ``place`` lies inside ``area`` as far as the text shows."""

    if not _consistent(area, place):
        return False

    if area.cities:
        if area.cities & place.cities:
            return True
        # A bare name may be a country: "Toronto, Canada" is in "Canada".
        return (
            not area.state
            and not area.country
            and place.country in area.cities
        )

    if area.state:
        return place.state == area.state

    if area.country:
        return place.country == area.country

    return False


def _consistent(a: Place, b: Place) -> bool:
    """False when the two places are in different states or countries."""

    if a.state and b.state and a.state != b.state:
        return False

    if a.in_us is not None and b.in_us is not None and a.in_us != b.in_us:
        return False

    return True


def _is_remote_role(work_mode: Optional[str], job: ParsedLocation) -> bool:
    """
    Whether the job is remote.

    An explicit work mode decides; hybrid is location-bound even
    when it mentions remote days. Without one, the location text
    may say it ("Remote", "Remote (US)", "Austin, TX or Remote").
    """

    if work_mode and work_mode.strip():
        return _offers_remote(work_mode)

    return job.remote


def _offers_remote(text: str) -> bool:
    return (
        bool(_REMOTE_RE.search(text))
        and not _NOT_REMOTE_RE.search(text)
        and not _HYBRID_RE.search(text)
    )


# =====================================================
# Parsing Helpers
# =====================================================

def _read_places(main: str, hints: Sequence[str]) -> List[Place]:
    """
    The places one alternative names: its comma parts, plus
    nearby places in parentheses ("Round Rock, TX (Austin area)").
    """

    parts = [part for part in map(_read_part, main.split(",")) if part.named]

    if len(parts) > 1 and any(_is_known_city(part) for part in parts[1:]):
        # "Miami, NYC, LA": a list of places, not "city, state".
        places = [_combine([part]) for part in parts]
    else:
        places = [_combine(parts)]

    nearby: List[Place] = []
    for hint in hints:
        for piece in _PIECE_RE.split(hint):
            part = _read_part(piece)
            if part.cities:
                # Only a marked or well-known place: "(overlap US hours)"
                # or "(open to relocating)" name nothing.
                if _AREA_MARKER_RE.search(piece) or _is_known_city(part):
                    nearby.append(_combine([part]))
            elif part.state or part.us:
                # "Remote (US only)", "Remote (TX)".
                places[0] = _fill(places[0], part)

    main_place = places[0]
    for place in nearby:
        if not place.state and not place.country:
            # "Lehi, UT (Provo area)": Provo is in Utah too.
            place = Place(place.cities, main_place.state, main_place.country)
        places.append(place)

    return [place for place in places if place.named]


def _combine(parts: Sequence[_Part]) -> Place:
    """One place from "city, state, country" parts."""

    cities: List[str] = []
    state: Optional[str] = None
    us = False
    other: Optional[str] = None

    for index, part in enumerate(parts):
        us = us or part.us

        if (
            index == 0
            and part.state
            and not part.cities
            and (
                part.text in _CITY_STATES
                or any(later.state for later in parts[1:])
            )
        ):
            # "New York, NY", "Washington, DC" or a bare "New York":
            # a city that shares a state's name.
            cities.append(part.text)
            continue

        state = state or part.state or (part.lead_state if index else None)

        if index == 0 or part.text in _METROS:
            cities.extend(part.cities)
        elif part.cities and not part.lead_state:
            # A later plain name is a country or region ("Germany").
            other = part.text

    if not state and (us or not other):
        state = next(
            (_CITY_STATES[city] for city in cities if city in _CITY_STATES),
            None,
        )

    return Place(
        cities=frozenset(cities),
        state=state,
        country="us" if (state or us) else other,
    )


def _fill(place: Place, part: _Part) -> Place:
    """Add a parenthesised US state or country to a place lacking one."""

    if place.country and place.country != "us":
        # A stated non-US country wins over a note.
        return place

    state = place.state or part.state
    return Place(
        cities=place.cities,
        state=state,
        country="us" if (state or part.us or place.country) else None,
    )


def _is_known_city(part: _Part) -> bool:
    return bool(part.cities) and (
        part.text in _METROS
        or all(city in _CITY_STATES for city in part.cities)
    )


def _read_part(fragment: str) -> _Part:
    """Read one comma-separated fragment ("Austin", "TX 78701", "USA")."""

    raw = _clean(_REMOTE_OK_RE.sub(r"\1", fragment)).split()

    if not raw:
        return _Part()

    # A whole fragment that is a state code: "Austin, TX". Checked before
    # qualifier trimming, which would otherwise read "IN" or "ON" as words.
    if len(raw) == 1 and raw[0].upper() in _STATE_CODES:
        return _Part(text=raw[0].lower(), state=raw[0].upper())

    words = _trim(raw)

    if not words or all(word.lower() in _NON_PLACE_WORDS for word in words):
        return _Part()

    # A trailing country: "Austin TX USA", "Denver, United States".
    us = False
    for size in (4, 2, 1):
        if len(words) >= size and " ".join(words[-size:]).lower() in _US_NAMES:
            words = words[:-size]
            us = True
            break

    if not words:
        return _Part(us=True)

    text = " ".join(words).lower()
    lead_state = _leading_state(words)

    if len(words) > _MAX_PLACE_WORDS:
        return _Part(lead_state=lead_state)

    if text in _METROS:
        metro_cities, metro_state = _METROS[text]
        return _Part(
            text=text,
            cities=frozenset(metro_cities),
            state=metro_state,
            us=us,
        )

    if text in US_STATES:
        return _Part(text=text, state=US_STATES[text], us=us)

    if len(words) == 1 and words[0].isupper() and words[0] in _STATE_CODES:
        return _Part(text=text, state=words[0], us=us)

    # "Austin TX", "Austin Texas": a state closing a single fragment.
    # Codes only in capitals, so "Portland or ..." is not Oregon.
    if len(words) > 1 and words[-1].isupper() and words[-1] in _STATE_CODES:
        return _Part(
            text=text,
            cities=frozenset({_canonical_city(words[:-1])}),
            state=words[-1],
            us=us,
        )

    for size in (3, 2, 1):
        if len(words) > size:
            tail = " ".join(words[-size:]).lower()
            if tail in US_STATES:
                return _Part(
                    text=text,
                    cities=frozenset({_canonical_city(words[:-size])}),
                    state=US_STATES[tail],
                    us=us,
                )

    return _Part(
        text=text,
        cities=frozenset({_canonical_city(words)}),
        us=us,
        lead_state=lead_state,
    )


def _leading_state(words: Sequence[str]) -> Optional[str]:
    """A US state opening a multi-word fragment ("TX Open to relocation")."""

    if len(words) < 2:
        return None

    if words[0].isupper() and words[0] in _STATE_CODES:
        return words[0]

    for size in (3, 2, 1):
        head = " ".join(words[:size]).lower()
        if len(words) > size and head in US_STATES:
            return US_STATES[head]

    return None


def _trim(words: List[str]) -> List[str]:
    """Drop qualifier words around a place, keeping metro names whole."""

    start = 0
    while start < len(words) and words[start].lower() in _LEADING_QUALIFIERS:
        start += 1

    end = len(words)
    while end > start:
        if " ".join(words[start:end]).lower() in _METROS:
            break
        if words[end - 1].lower() not in _TRAILING_QUALIFIERS:
            break
        end -= 1

    return words[start:end]


def _canonical_city(words: Sequence[str]) -> str:
    text = " ".join(words).lower()
    return _CITY_ALIASES.get(text, text)


def _clean(text: str) -> str:
    """ASCII letters and spaces only, case kept ("St. Louis" -> "St Louis")."""

    ascii_text = (
        unicodedata.normalize("NFKD", text)
        .encode("ascii", "ignore")
        .decode("ascii")
    )
    ascii_text = ascii_text.replace(".", "").replace("'", "")
    return " ".join(re.sub(r"[^A-Za-z]+", " ", ascii_text).split())


# =====================================================
# Explanation
# =====================================================

def _fit(reason: str, note: Optional[str]) -> LocationFit:
    return LocationFit(score=_fit_score(reason), reason=reason, note=note)


def _display(value: Optional[str]) -> str:
    return " ".join((value or "").split())


def _setting(work_mode: Optional[str]) -> str:
    """How the role is described in notes: on-site, hybrid, or based."""

    mode = work_mode or ""
    if _HYBRID_RE.search(mode):
        return "hybrid"
    if _ONSITE_RE.search(mode):
        return "on-site"
    return "based"


def _note(
    reason: str,
    job_text: str,
    candidate_text: str,
    setting: str,
) -> str:
    """A one-line reason built only from the two location strings."""

    role = f"role is {setting} in {job_text}"

    if reason == WILLING_TO_RELOCATE:
        located = (
            f"Located in {candidate_text}"
            if candidate_text
            else "Location not stated"
        )
        return f"{located}; willing to relocate; {role}."

    if reason == CANDIDATE_LOCATION_UNKNOWN:
        if candidate_text:
            return (
                f'Location given as "{candidate_text}", which names no '
                f"city or state; {role}."
            )
        return f"Location not stated; {role}."

    if reason == SAME_STATE:
        return f"Located in {candidate_text}, same state; {role}."

    return f"Located in {candidate_text}; {role}."
