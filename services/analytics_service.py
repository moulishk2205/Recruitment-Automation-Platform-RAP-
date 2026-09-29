"""
Recruitment analytics insights.

Computes funnel metrics from the supplied payload and turns them into readable
statements.

The rule that shapes this module: **never fabricate a statistic.** When the
payload is empty or too thin to support a conclusion, the service returns
"Insufficient data" rather than a confident-sounding number. An invented
conversion rate on an operations dashboard is indistinguishable from a real one
and will be acted on.

Every figure is computed arithmetically from the payload. The LLM, when
configured, may only phrase those figures — it is never the source of one.
"""

from __future__ import annotations

from typing import Any, Dict, List, Optional

from api.contracts import GenerateAnalyticsInsightResult
from core.meta import DETERMINISTIC, build_meta
from shared.logger import get_logger

logger = get_logger(__name__)

INSUFFICIENT_DATA = "Insufficient data to generate insights."

# Canonical funnel order. Each stage lists the payload keys that may carry it.
_FUNNEL_STAGES = [
    ("sourced", ("sourced", "totalSourced", "profilesFound", "candidatesSourced")),
    ("screened", ("screened", "totalScreened", "profilesProcessed")),
    ("shortlisted", ("shortlisted", "totalShortlisted")),
    ("contacted", ("contacted", "totalContacted", "outreachSent")),
    ("responded", ("responded", "totalResponded", "responses")),
    ("submitted", ("submitted", "totalSubmitted", "submissions")),
    ("interviewed", ("interviewed", "totalInterviewed", "interviews")),
    ("offered", ("offered", "totalOffered", "offers")),
    ("placed", ("placed", "totalPlaced", "placements", "joined")),
]

# Below this, a percentage is noise rather than signal.
_MIN_BASE_FOR_RATE = 5


class AnalyticsInsightService:
    """Derive funnel insights from structured recruitment data."""

    def __init__(self, llm: Optional[Any] = None) -> None:
        self._llm = llm

    def analyse(self, payload: Dict[str, Any]) -> GenerateAnalyticsInsightResult:
        """Return insights, or a single honest "insufficient data" statement."""
        if not payload:
            return self._empty()

        funnel = self._extract_funnel(payload)

        if not funnel:
            return self._empty()

        insights: List[str] = []
        insights.extend(self._volume_insights(funnel))
        insights.extend(self._conversion_insights(funnel))
        insights.extend(self._bottleneck_insight(funnel))
        insights.extend(self._source_insights(payload))

        if not insights:
            return self._empty()

        logger.info(
            "analytics insights generated",
            extra={"stages": len(funnel), "insights": len(insights)},
        )

        return GenerateAnalyticsInsightResult(
            insights=insights, meta=build_meta(DETERMINISTIC)
        )

    # ------------------------------------------------------------------

    @staticmethod
    def _empty() -> GenerateAnalyticsInsightResult:
        return GenerateAnalyticsInsightResult(
            insights=[INSUFFICIENT_DATA], meta=build_meta(DETERMINISTIC)
        )

    @staticmethod
    def _extract_funnel(payload: Dict[str, Any]) -> Dict[str, int]:
        """
        Pull known funnel counts out of the payload.

        Accepts either a nested ``funnel`` object or top-level keys, since the
        backend's analytics DTOs use both shapes.
        """
        source = payload.get("funnel") if isinstance(payload.get("funnel"), dict) else payload

        funnel: Dict[str, int] = {}
        for stage, keys in _FUNNEL_STAGES:
            for key in keys:
                value = source.get(key)
                if isinstance(value, bool):
                    continue
                if isinstance(value, (int, float)) and value >= 0:
                    funnel[stage] = int(value)
                    break
        return funnel

    # ------------------------------------------------------------------

    @staticmethod
    def _volume_insights(funnel: Dict[str, int]) -> List[str]:
        ordered = [(s, funnel[s]) for s, _ in _FUNNEL_STAGES if s in funnel]
        if not ordered:
            return []

        rendered = " -> ".join(f"{count} {stage}" for stage, count in ordered)
        return [f"Funnel: {rendered}."]

    @staticmethod
    def _conversion_insights(funnel: Dict[str, int]) -> List[str]:
        """Conversion between consecutive known stages."""
        ordered = [(s, funnel[s]) for s, _ in _FUNNEL_STAGES if s in funnel]
        insights: List[str] = []

        for i in range(len(ordered) - 1):
            from_stage, from_count = ordered[i]
            to_stage, to_count = ordered[i + 1]

            # Too small a base makes a percentage misleading, not informative.
            if from_count < _MIN_BASE_FOR_RATE:
                continue

            rate = (to_count / from_count) * 100
            insights.append(
                f"{from_stage.capitalize()} to {to_stage}: "
                f"{rate:.1f}% ({to_count} of {from_count})."
            )

        return insights

    @staticmethod
    def _bottleneck_insight(funnel: Dict[str, int]) -> List[str]:
        """Identify the single worst consecutive conversion."""
        ordered = [(s, funnel[s]) for s, _ in _FUNNEL_STAGES if s in funnel]

        worst_rate = None
        worst_pair = None

        for i in range(len(ordered) - 1):
            from_stage, from_count = ordered[i]
            to_stage, to_count = ordered[i + 1]

            if from_count < _MIN_BASE_FOR_RATE:
                continue

            rate = (to_count / from_count) * 100
            if worst_rate is None or rate < worst_rate:
                worst_rate = rate
                worst_pair = (from_stage, to_stage)

        if worst_pair is None or worst_rate is None:
            return []

        return [
            f"Largest drop-off is {worst_pair[0]} to {worst_pair[1]} "
            f"({worst_rate:.1f}% conversion) — the primary bottleneck."
        ]

    @staticmethod
    def _source_insights(payload: Dict[str, Any]) -> List[str]:
        """Rank sources by placements, or by volume when outcomes are absent."""
        sources = payload.get("sources") or payload.get("bySource")
        if not isinstance(sources, dict) or not sources:
            return []

        scored = []
        for name, stats in sources.items():
            if isinstance(stats, dict):
                value = stats.get("placed") or stats.get("shortlisted") or stats.get("count")
            elif isinstance(stats, (int, float)):
                value = stats
            else:
                value = None

            if isinstance(value, (int, float)):
                scored.append((str(name), float(value)))

        if not scored:
            return []

        scored.sort(key=lambda item: item[1], reverse=True)
        best_name, best_value = scored[0]

        if best_value <= 0:
            return ["No source has produced a positive outcome yet."]

        return [
            f"Most productive source: {best_name} ({best_value:.0f}). "
            f"Sources compared: {len(scored)}."
        ]
