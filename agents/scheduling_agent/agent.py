"""
Interview scheduling agent.

The last hop of the sourcing flow: once a candidate has been sourced, matched and
ranked, this agent proposes a concrete interview slot with the recruiter and
drafts the invite.

Boundaries (same charter as the rest of the service)
----------------------------------------------------
* **Proposes, does not book.** Like ``communication_agent`` drafts but never
  sends, this agent returns a *proposed* meeting (status ``PROPOSED``) plus a
  ready-to-send invite. The RAP backend owns the action: it creates the calendar
  event via its ``CALENDAR_PROVIDER`` and records the ``Interview`` row. The AI
  service holds no calendar credentials and no database (§4).
* **Deterministic.** Slot selection is rule-based and reproducible — the same
  input always yields the same slot — so a recruiter can see exactly why a time
  was chosen. No LLM is involved.
* **Honest.** If supplied availability cannot be satisfied it says so in
  ``warnings`` and falls back to the next business slot rather than silently
  inventing a time.

Time zones
----------
All computation is in **UTC**; ``business_start_hour``/``business_end_hour`` are
UTC hours. For precise local-hours scheduling, pass explicit
``candidate_availability`` / ``recruiter_availability`` windows (ISO-8601 with
offset) — the agent finds the earliest overlapping window that fits.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import List, Optional, Tuple

from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel

from shared.logger import get_logger

logger = get_logger(__name__)


class WireModel(BaseModel):
    model_config = ConfigDict(
        alias_generator=to_camel, populate_by_name=True, extra="forbid"
    )


class TimeWindow(WireModel):
    """An availability window, ISO-8601 (offset honoured; naive treated as UTC)."""

    start: str
    end: str


class ProposedSlot(WireModel):
    start_at: str
    end_at: str


class ScheduleMeetingInput(WireModel):
    """Everything needed to propose an interview slot and draft the invite."""

    candidate_id: Optional[str] = None
    candidate_name: Optional[str] = None
    candidate_email: Optional[str] = None

    requirement_id: Optional[str] = None
    requirement_title: Optional[str] = None

    recruiter_id: Optional[str] = None
    recruiter_name: Optional[str] = None
    recruiter_email: Optional[str] = None
    recruiter_time_zone: Optional[str] = None

    mode: str = "VIDEO"  # PHONE | VIDEO | ONSITE (backend Interview.mode vocab)
    round: int = Field(default=1, ge=1)
    duration_minutes: int = Field(default=30, ge=15, le=240)

    #: Do not propose anything before this (ISO-8601). Defaults to "now".
    earliest_start: Optional[str] = None
    business_start_hour: int = Field(default=9, ge=0, le=23)
    business_end_hour: int = Field(default=17, ge=1, le=24)

    candidate_availability: List[TimeWindow] = Field(default_factory=list)
    recruiter_availability: List[TimeWindow] = Field(default_factory=list)

    #: A join link if one already exists; otherwise the backend generates it.
    meeting_url: Optional[str] = None


class ScheduledMeeting(WireModel):
    """A proposed interview slot + drafted invite. Advisory; backend books it."""

    scheduled: bool
    status: str = "PROPOSED"
    start_at: Optional[str] = None
    end_at: Optional[str] = None
    time_zone: str = "UTC"
    mode: str = "VIDEO"
    duration_minutes: int = 30
    round: int = 1

    candidate_id: Optional[str] = None
    requirement_id: Optional[str] = None
    recruiter_id: Optional[str] = None

    attendees: List[str] = Field(default_factory=list)
    invite_subject: str = ""
    invite_body: str = ""
    meeting_url: Optional[str] = None

    rationale: str = ""
    alternatives: List[ProposedSlot] = Field(default_factory=list)
    warnings: List[str] = Field(default_factory=list)
    model: str = "deterministic"


_MODES = {"PHONE", "VIDEO", "ONSITE"}


class SchedulingAgent:
    """Proposes an interview slot and drafts the invite. Deterministic, advisory."""

    def __init__(self, now: Optional[datetime] = None) -> None:
        # Injectable clock keeps the fallback path reproducible in tests.
        self._now = now

    def schedule(self, payload: ScheduleMeetingInput) -> ScheduledMeeting:
        mode = payload.mode.upper() if payload.mode else "VIDEO"
        warnings: List[str] = []
        if mode not in _MODES:
            warnings.append(f"Unknown mode '{payload.mode}'; defaulted to VIDEO.")
            mode = "VIDEO"
        if payload.business_end_hour <= payload.business_start_hour:
            warnings.append("business_end_hour <= business_start_hour; used 9–17 UTC.")
            start_hour, end_hour = 9, 17
        else:
            start_hour, end_hour = payload.business_start_hour, payload.business_end_hour

        duration = timedelta(minutes=payload.duration_minutes)
        earliest = self._parse_iso(payload.earliest_start) or self._clock()

        start, extra_warnings = self._propose(
            payload, duration, earliest, start_hour, end_hour
        )
        warnings.extend(extra_warnings)
        end = start + duration

        alternatives = self._alternatives(start, duration, start_hour, end_hour)

        if payload.recruiter_time_zone and payload.recruiter_time_zone.upper() != "UTC":
            warnings.append(
                f"Times are UTC; convert to {payload.recruiter_time_zone} for display."
            )

        attendees = [
            e for e in (payload.candidate_email, payload.recruiter_email) if e
        ]
        subject, body = self._draft_invite(payload, start, end, mode)

        result = ScheduledMeeting(
            scheduled=True,
            status="PROPOSED",
            start_at=self._iso(start),
            end_at=self._iso(end),
            time_zone="UTC",
            mode=mode,
            duration_minutes=payload.duration_minutes,
            round=payload.round,
            candidate_id=payload.candidate_id,
            requirement_id=payload.requirement_id,
            recruiter_id=payload.recruiter_id,
            attendees=attendees,
            invite_subject=subject,
            invite_body=body,
            meeting_url=payload.meeting_url,
            rationale=self._rationale(payload, start, warnings),
            alternatives=[
                ProposedSlot(start_at=self._iso(s), end_at=self._iso(s + duration))
                for s in alternatives
            ],
            warnings=warnings,
        )
        logger.info(
            "interview slot proposed",
            extra={
                "candidate_id": payload.candidate_id,
                "requirement_id": payload.requirement_id,
                "start_at": result.start_at,
                "mode": mode,
                "warnings": len(warnings),
            },
        )
        return result

    # ------------------------------------------------------------------
    # Slot selection
    # ------------------------------------------------------------------

    def _propose(
        self,
        payload: ScheduleMeetingInput,
        duration: timedelta,
        earliest: datetime,
        start_hour: int,
        end_hour: int,
    ) -> Tuple[datetime, List[str]]:
        warnings: List[str] = []
        cand = self._windows(payload.candidate_availability)
        rec = self._windows(payload.recruiter_availability)

        if cand and rec:
            slot = self._earliest_overlap(cand, rec, duration, earliest)
            if slot is not None:
                return slot, warnings
            warnings.append(
                "No overlapping candidate/recruiter availability; used the next "
                "business-hours slot instead."
            )
        elif rec:
            slot = self._earliest_in_windows(rec, duration, earliest)
            if slot is not None:
                return slot, warnings
            warnings.append("Recruiter availability did not fit; used the next business slot.")
        elif cand:
            slot = self._earliest_in_windows(cand, duration, earliest)
            if slot is not None:
                return slot, warnings
            warnings.append("Candidate availability did not fit; used the next business slot.")

        return self._next_business_slot(earliest, duration, start_hour, end_hour), warnings

    def _earliest_overlap(self, cand, rec, duration, earliest) -> Optional[datetime]:
        best: Optional[datetime] = None
        for cs, ce in cand:
            for rs, re_ in rec:
                start = max(cs, rs, earliest)
                end = min(ce, re_)
                if end - start >= duration:
                    snapped = self._snap_up(start)
                    if snapped + duration <= end and (best is None or snapped < best):
                        best = snapped
        return best

    def _earliest_in_windows(self, windows, duration, earliest) -> Optional[datetime]:
        best: Optional[datetime] = None
        for ws, we in windows:
            start = max(ws, earliest)
            if we - start >= duration:
                snapped = self._snap_up(start)
                if snapped + duration <= we and (best is None or snapped < best):
                    best = snapped
        return best

    def _next_business_slot(self, base, duration, start_hour, end_hour) -> datetime:
        t = self._snap_up(base)
        duration_min = duration.total_seconds() / 60
        for _ in range(4000):  # generous cap; ~months of 30-min steps
            if t.weekday() >= 5:  # Sat/Sun
                t = self._next_day_start(t, start_hour)
                continue
            minute_of_day = t.hour * 60 + t.minute
            if minute_of_day < start_hour * 60:
                t = t.replace(hour=start_hour, minute=0, second=0, microsecond=0)
                continue
            if minute_of_day + duration_min > end_hour * 60:
                t = self._next_day_start(t, start_hour)
                continue
            return t
        return t  # pragma: no cover — cap reached

    def _alternatives(self, start, duration, start_hour, end_hour) -> List[datetime]:
        alts: List[datetime] = []
        cursor = start
        for _ in range(2):
            nxt = self._next_business_slot(
                cursor + timedelta(days=1), duration, start_hour, end_hour
            )
            alts.append(nxt)
            cursor = nxt
        return alts

    @staticmethod
    def _next_day_start(t: datetime, start_hour: int) -> datetime:
        return (t + timedelta(days=1)).replace(
            hour=start_hour, minute=0, second=0, microsecond=0
        )

    @staticmethod
    def _snap_up(dt: datetime) -> datetime:
        dt = dt.replace(second=0, microsecond=0)
        rem = dt.minute % 30
        if rem:
            dt = dt + timedelta(minutes=30 - rem)
        return dt

    def _windows(self, windows: List[TimeWindow]) -> List[Tuple[datetime, datetime]]:
        out: List[Tuple[datetime, datetime]] = []
        for w in windows:
            start = self._parse_iso(w.start)
            end = self._parse_iso(w.end)
            if start and end and end > start:
                out.append((start, end))
        return out

    # ------------------------------------------------------------------
    # Invite draft
    # ------------------------------------------------------------------

    @staticmethod
    def _draft_invite(payload, start, end, mode) -> Tuple[str, str]:
        candidate = payload.candidate_name or "the candidate"
        role = payload.requirement_title or "the role"
        recruiter = payload.recruiter_name or "the recruiter"
        when = start.strftime("%A, %d %b %Y at %H:%M UTC")
        mode_label = {"PHONE": "phone call", "VIDEO": "video call", "ONSITE": "on-site"}.get(
            mode, "video call"
        )
        subject = f"Interview (Round {payload.round}): {candidate} — {role}"
        lines = [
            f"Hi {candidate},",
            "",
            f"We'd like to schedule a Round {payload.round} interview for {role} "
            f"with {recruiter}.",
            "",
            f"When:     {when}",
            f"Duration: {payload.duration_minutes} minutes",
            f"Format:   {mode_label}",
        ]
        if payload.meeting_url:
            lines.append(f"Join:     {payload.meeting_url}")
        lines += [
            "",
            "If this time doesn't work, reply with a couple of windows that do and "
            "we'll adjust.",
            "",
            f"Best regards,\n{recruiter}",
        ]
        return subject, "\n".join(lines)

    @staticmethod
    def _rationale(payload, start, warnings) -> str:
        if payload.candidate_availability or payload.recruiter_availability:
            if any("business" in w for w in warnings):
                return (
                    "Supplied availability could not be satisfied; proposed the next "
                    f"business-hours slot ({start.strftime('%a %d %b %H:%M UTC')})."
                )
            return (
                "Earliest slot fitting both parties' supplied availability "
                f"({start.strftime('%a %d %b %H:%M UTC')})."
            )
        return (
            "No availability supplied; proposed the next open business-hours slot "
            f"({start.strftime('%a %d %b %H:%M UTC')})."
        )

    # ------------------------------------------------------------------
    # Time helpers
    # ------------------------------------------------------------------

    def _clock(self) -> datetime:
        return self._now or datetime.now(timezone.utc)

    @staticmethod
    def _parse_iso(value: Optional[str]) -> Optional[datetime]:
        if not value or not value.strip():
            return None
        raw = value.strip()
        if raw.endswith("Z"):
            raw = raw[:-1] + "+00:00"
        try:
            dt = datetime.fromisoformat(raw)
        except ValueError:
            return None
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc)

    @staticmethod
    def _iso(dt: datetime) -> str:
        return dt.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"
