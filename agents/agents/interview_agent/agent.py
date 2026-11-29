"""
Interview intelligence.

Summarises and structures interview feedback so a hiring manager can read a
panel's verdict quickly.

Boundaries
----------
* **No autonomous hiring decisions.** The output is a structured summary and a
  *suggested* direction. The recommendation is derived from the panel's own
  numeric ratings, not from the model's opinion of the candidate.
* **No protected attributes.** Feedback text is screened for demographic
  commentary; anything matching is excluded from the summary and flagged, so a
  biased remark is neither propagated nor silently deleted from the record.
* **No invention.** Absent feedback is reported as absent.
"""

from __future__ import annotations

import re
import statistics
from typing import Any, List, Optional

from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel

from shared.logger import get_logger

logger = get_logger(__name__)


class WireModel(BaseModel):
    model_config = ConfigDict(
        alias_generator=to_camel, populate_by_name=True, extra="forbid"
    )


class InterviewFeedback(WireModel):
    """One interviewer's feedback."""

    interviewer: Optional[str] = None
    round_name: Optional[str] = None
    #: Overall rating on a 1-5 scale.
    rating: Optional[float] = None
    technical_rating: Optional[float] = None
    communication_rating: Optional[float] = None
    comments: Optional[str] = None
    recommendation: Optional[str] = None


class InterviewAnalysisInput(WireModel):
    candidate_id: Optional[str] = None
    requirement_id: Optional[str] = None
    feedback: List[InterviewFeedback] = Field(default_factory=list)


class InterviewAnalysis(WireModel):
    """Structured panel summary. Advisory only."""

    summary: str
    strengths: List[str] = Field(default_factory=list)
    concerns: List[str] = Field(default_factory=list)
    technical_summary: Optional[str] = None
    behavioural_summary: Optional[str] = None
    follow_up_questions: List[str] = Field(default_factory=list)
    #: PROCEED | PROCEED_WITH_RESERVATIONS | DO_NOT_PROCEED | INSUFFICIENT_DATA
    recommendation: str = "INSUFFICIENT_DATA"
    confidence: float = Field(default=0.0, ge=0.0, le=1.0)
    average_rating: Optional[float] = None
    panel_size: int = 0
    #: Feedback excluded for referencing protected characteristics.
    flagged_for_review: List[str] = Field(default_factory=list)
    model: str = "deterministic"


# Terms indicating commentary on a protected characteristic. Feedback matching
# any of these is excluded from the summary and flagged for human review — such
# remarks are unlawful grounds for a hiring decision, and silently summarising
# them would launder them into the record.
_PROTECTED_PATTERNS = [
    r"\b(too\s+)?(old|young|aged|elderly)\b",
    r"\b(male|female|man|woman|he|she)\s+(candidate|applicant)\b",
    r"\b(pregnan|maternity|paternity)\w*\b",
    r"\b(married|single|divorced|marital)\b",
    r"\b(religio|muslim|christian|hindu|jewish|sikh)\w*\b",
    r"\b(race|racial|ethnic|caste|nationality|foreign)\w*\b",
    r"\b(disab|handicap|wheelchair)\w*\b",
    r"\b(accent|native\s+speaker)\b",
    r"\b(gay|lesbian|orientation)\b",
]

_PROTECTED_RE = re.compile("|".join(_PROTECTED_PATTERNS), re.IGNORECASE)

# Thresholds on the 1-5 panel scale.
_PROCEED_THRESHOLD = 3.5
_RESERVATION_THRESHOLD = 2.5


class InterviewAgent:
    """Summarises interview feedback into a structured, advisory analysis."""

    def __init__(self, llm: Optional[Any] = None) -> None:
        self._llm = llm

    def analyse(self, payload: InterviewAnalysisInput) -> InterviewAnalysis:
        """Analyse a panel's feedback."""
        if not payload.feedback:
            return InterviewAnalysis(
                summary="No interview feedback has been recorded for this candidate.",
                recommendation="INSUFFICIENT_DATA",
                confidence=0.0,
                panel_size=0,
            )

        usable, flagged = self._screen(payload.feedback)

        if not usable:
            return InterviewAnalysis(
                summary=(
                    "All recorded feedback referenced protected characteristics "
                    "and has been withheld pending human review."
                ),
                recommendation="INSUFFICIENT_DATA",
                confidence=0.0,
                panel_size=len(payload.feedback),
                flagged_for_review=flagged,
            )

        ratings = [f.rating for f in usable if f.rating is not None]
        average = round(statistics.mean(ratings), 2) if ratings else None

        recommendation, confidence = self._recommend(usable, ratings)

        strengths = self._collect(usable, positive=True)
        concerns = self._collect(usable, positive=False)

        analysis = InterviewAnalysis(
            summary=self._summarise(usable, average, recommendation),
            strengths=strengths,
            concerns=concerns,
            technical_summary=self._dimension(usable, "technical_rating", "Technical"),
            behavioural_summary=self._dimension(
                usable, "communication_rating", "Communication"
            ),
            follow_up_questions=self._follow_ups(concerns),
            recommendation=recommendation,
            confidence=confidence,
            average_rating=average,
            panel_size=len(payload.feedback),
            flagged_for_review=flagged,
        )

        logger.info(
            "interview analysed",
            extra={
                "panel_size": analysis.panel_size,
                "usable": len(usable),
                "flagged": len(flagged),
                "recommendation": recommendation,
            },
        )
        return analysis

    # ------------------------------------------------------------------

    @staticmethod
    def _screen(feedback: List[InterviewFeedback]):
        """Split feedback into usable and flagged-for-review."""
        usable, flagged = [], []
        for entry in feedback:
            if entry.comments and _PROTECTED_RE.search(entry.comments):
                flagged.append(
                    f"Feedback from {entry.interviewer or 'an interviewer'} "
                    f"references a protected characteristic and was excluded."
                )
            else:
                usable.append(entry)
        return usable, flagged

    @staticmethod
    def _recommend(usable: List[InterviewFeedback], ratings: List[float]):
        """
        Derive a recommendation from the panel's ratings.

        Numeric and reproducible: the same feedback always yields the same
        recommendation. An LLM's impression of the free text never overrides the
        panel's own scores.
        """
        explicit = [
            (f.recommendation or "").strip().upper()
            for f in usable
            if f.recommendation
        ]
        negatives = sum(
            1 for r in explicit if r in {"NO", "REJECT", "DO_NOT_PROCEED", "NO_HIRE"}
        )

        if not ratings:
            if explicit:
                if negatives > len(explicit) / 2:
                    return "DO_NOT_PROCEED", 0.5
                return "PROCEED_WITH_RESERVATIONS", 0.4
            return "INSUFFICIENT_DATA", 0.0

        average = statistics.mean(ratings)

        # Confidence rises with panel size and falls when the panel disagrees —
        # a split panel is exactly when a human should look closely.
        spread = statistics.pstdev(ratings) if len(ratings) > 1 else 0.0
        confidence = min(1.0, 0.4 + 0.15 * len(ratings)) * max(0.4, 1.0 - spread / 2)
        confidence = round(min(1.0, confidence), 2)

        if negatives and negatives >= len(usable) / 2:
            return "DO_NOT_PROCEED", confidence
        if average >= _PROCEED_THRESHOLD:
            return "PROCEED", confidence
        if average >= _RESERVATION_THRESHOLD:
            return "PROCEED_WITH_RESERVATIONS", confidence
        return "DO_NOT_PROCEED", confidence

    @staticmethod
    def _collect(usable: List[InterviewFeedback], positive: bool) -> List[str]:
        """Pull strengths or concerns out of the panel's comments."""
        markers = (
            ["strong", "excellent", "good", "solid", "impressive", "clear"]
            if positive
            else ["weak", "lacks", "concern", "struggled", "limited", "unclear", "gap"]
        )

        found: List[str] = []
        for entry in usable:
            if not entry.comments:
                continue
            for sentence in re.split(r"[.;\n]", entry.comments):
                cleaned = sentence.strip()
                if not cleaned:
                    continue
                if any(m in cleaned.lower() for m in markers):
                    attribution = (
                        f"{entry.interviewer}: {cleaned}"
                        if entry.interviewer
                        else cleaned
                    )
                    if attribution not in found:
                        found.append(attribution)
        return found[:8]

    @staticmethod
    def _dimension(
        usable: List[InterviewFeedback], field: str, label: str
    ) -> Optional[str]:
        values = [
            getattr(f, field) for f in usable if getattr(f, field, None) is not None
        ]
        if not values:
            return None
        return (
            f"{label}: average {statistics.mean(values):.1f}/5 "
            f"across {len(values)} interviewer(s)."
        )

    @staticmethod
    def _follow_ups(concerns: List[str]) -> List[str]:
        """
        Suggest follow-up questions targeting the panel's stated concerns.

        Derived from concerns actually raised — not generic interview questions,
        which would add nothing a hiring manager could not write themselves.
        """
        questions: List[str] = []
        for concern in concerns[:3]:
            topic = concern.split(":", 1)[-1].strip()
            if topic:
                questions.append(
                    f"Probe further on: {topic[:120]}"
                )
        return questions

    @staticmethod
    def _summarise(
        usable: List[InterviewFeedback],
        average: Optional[float],
        recommendation: str,
    ) -> str:
        parts = [f"{len(usable)} interviewer(s) provided usable feedback."]
        if average is not None:
            parts.append(f"Average rating {average}/5.")
        rounds = [f.round_name for f in usable if f.round_name]
        if rounds:
            parts.append(f"Rounds: {', '.join(dict.fromkeys(rounds))}.")
        parts.append(f"Panel-derived recommendation: {recommendation.replace('_', ' ').title()}.")
        parts.append("Advisory only — the hiring decision remains with the hiring manager.")
        return " ".join(parts)
