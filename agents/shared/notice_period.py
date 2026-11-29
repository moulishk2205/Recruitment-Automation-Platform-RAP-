"""
Notice-period parsing.

Notice period arrives as free text ("30 Days", "2 months", "Immediate joiner",
"serving notice - 45 days"). Comparing those strings directly is wrong in a way
that silently passes unsuitable candidates:

    "180 Days" <= "30 Days"   ->  True

because ``"1" < "3"`` lexicographically. That bug scored a six-month notice
period as a perfect match. This module converts free text to an integer number
of days so comparisons are numeric and correct.

Returns ``None`` when the text cannot be understood. Callers must treat that as
"unknown" and surface it, never as zero — an unparsed notice period silently
treated as "immediate" is exactly the kind of fabrication the charter forbids.
"""

from __future__ import annotations

import re
from typing import Optional

# Phrases meaning the candidate can start right away.
_IMMEDIATE = {
    "immediate",
    "immediately",
    "immediate joiner",
    "immediate joining",
    "asap",
    "available now",
    "ready to join",
    "none",
    "nil",
    "0",
}

_UNIT_DAYS = {
    "day": 1,
    "days": 1,
    "d": 1,
    "week": 7,
    "weeks": 7,
    "w": 7,
    "month": 30,
    "months": 30,
    "mon": 30,
    "mos": 30,
    "m": 30,
    "year": 365,
    "years": 365,
    "y": 365,
}

# "30 days", "2 months", "45-60 days" (upper bound taken), "3 week"
_QUANTITY = re.compile(
    r"(\d+)\s*(?:-\s*(\d+)\s*)?"
    r"(days?|d|weeks?|w|months?|mon|mos|m|years?|y)\b",
    re.IGNORECASE,
)

# A bare number with no unit, e.g. "30". Interpreted as days.
_BARE_NUMBER = re.compile(r"^\s*(\d+)\s*$")


def parse_notice_period_days(value: Optional[str]) -> Optional[int]:
    """
    Convert a free-text notice period into days.

    Returns
    -------
    Optional[int]
        Days, or ``None`` when the text cannot be confidently interpreted.

    Examples
    --------
    >>> parse_notice_period_days("30 Days")
    30
    >>> parse_notice_period_days("2 months")
    60
    >>> parse_notice_period_days("Immediate")
    0
    >>> parse_notice_period_days("45-60 days")   # conservative: upper bound
    60
    >>> parse_notice_period_days("whenever") is None
    True
    """
    if value is None:
        return None

    text = str(value).strip().lower()
    if not text:
        return None

    if text in _IMMEDIATE:
        return 0

    bare = _BARE_NUMBER.match(text)
    if bare:
        return int(bare.group(1))

    match = _QUANTITY.search(text)
    if match:
        low, high, unit = match.group(1), match.group(2), match.group(3).lower()
        multiplier = _UNIT_DAYS.get(unit)
        if multiplier is None:
            return None
        # For a range, take the upper bound — the later date is the one that
        # actually constrains a start date.
        quantity = int(high) if high else int(low)
        return quantity * multiplier

    # Check the immediate phrases as substrings only after numeric parsing, so
    # "immediate after 30 days" is not misread as 0.
    for phrase in _IMMEDIATE:
        if phrase in text:
            return 0

    return None
