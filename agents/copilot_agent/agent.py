"""
Recruiter Copilot.

Answers a recruiter's questions about a requirement and its candidates.

Grounding is the whole design
-----------------------------
The Copilot answers **only** from the RAP data it is handed. It has no database
and no memory between calls, so it cannot know about a candidate the caller did
not supply. That is a feature: an assistant that invents a plausible candidate
name, score or pipeline status is worse than no assistant, because a recruiter
cannot tell the difference and will act on it.

Two mechanisms enforce that:

1. **Deterministic retrieval first.** Intent classification, filtering, sorting
   and comparison are plain code over the supplied candidates. The numbers in an
   answer are read from the data, never generated.
2. **Constrained generation second.** The LLM only ever phrases facts already
   selected by step 1, under a prompt that forbids introducing anything new. If
   the LLM is unavailable, the deterministic answer is returned as-is — degraded
   in fluency, identical in content.

When the data cannot answer the question, the Copilot says so.
"""

from __future__ import annotations

import re
from typing import Any, Dict, List, Optional, Sequence

from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel

from shared.logger import get_logger

logger = get_logger(__name__)

NO_DATA = (
    "I don't have the data to answer that. No candidates were supplied for this "
    "requirement."
)


class WireModel(BaseModel):
    model_config = ConfigDict(
        alias_generator=to_camel, populate_by_name=True, extra="forbid"
    )


class CopilotCandidate(WireModel):
    """A candidate as the Copilot sees it — supplied by the backend."""

    candidate_id: str
    full_name: Optional[str] = None
    rank: Optional[int] = None
    match_score: Optional[float] = None
    compliance_score: Optional[float] = None
    compliance_passed: Optional[bool] = None
    matched_skills: List[str] = Field(default_factory=list)
    missing_skills: List[str] = Field(default_factory=list)
    total_experience: Optional[float] = None
    current_company: Optional[str] = None
    location: Optional[str] = None
    pipeline_stage: Optional[str] = None
    last_contacted_at: Optional[str] = None
    responded: Optional[bool] = None
    rejection_reason: Optional[str] = None


class CopilotContext(WireModel):
    """Everything the Copilot is allowed to reason over."""

    requirement_id: Optional[str] = None
    requirement_title: Optional[str] = None
    required_skills: List[str] = Field(default_factory=list)
    openings: Optional[int] = None
    candidates: List[CopilotCandidate] = Field(default_factory=list)


class CopilotAnswer(WireModel):
    """A grounded answer, with the evidence it was built from."""

    answer: str
    intent: str
    #: Candidate ids the answer refers to — lets the UI link to real records.
    referenced_candidate_ids: List[str] = Field(default_factory=list)
    grounded: bool = True
    model: str = "deterministic"


# -----------------------------------------------------------------------------
# Intent classification
# -----------------------------------------------------------------------------

INTENT_PATTERNS = [
    # Rejection is checked BEFORE rank: "why did X fail" is about the failure,
    # not the ordering. Suffixes are matched with \w* so "rejected"/"failed"
    # match as readily as "reject"/"fail".
    (
        "explain_rejection",
        r"\bwhy\b.*\b(reject\w*|fail\w*|not\s+shortlist\w*|exclud\w*|"
        r"screen\w*\s+out)\b",
    ),
    ("explain_rank", r"\bwhy\b.*\b(rank\w*|#\s*\d|top|first|best)\b"),
    ("compare", r"\bcompare\b|\b(a|candidate)\s+(vs|versus)\s+"),
    (
        "filter_skills",
        r"\b(strong|weak|with|without|lacks?|has|have|know)\b.*\bskill|"
        r"\bstrong\b.*\bweak\b|\bwith\b.*\bbut\b|"
        # "show/list/find candidates with X", "who has X"
        r"\b(show|list|find|which|who)\b.*\b(with|without|has|have|know|"
        r"strong|weak|lacks?)\b",
    ),
    ("top_n", r"\b(top|best|first)\s+\d+|\btop\b\s+candidates?"),
    ("not_responded", r"\b(not|haven'?t|hasn'?t|no)\b.*\b(respond|reply|answer|contact)"),
    ("who_to_contact", r"\b(who|which).*(contact|reach\s+out|call|email)\b|"
                       r"\bcontact\s+first\b"),
    ("bottleneck", r"\b(bottleneck|blocking|stuck|holding|slow)\b"),
    ("next_action", r"\bwhat\s+(should|do)\s+i\s+do\b|\bnext\s+(step|action)\b"),
]


def classify_intent(question: str) -> str:
    """Classify the recruiter's question. Plain regex — fast and predictable."""
    lowered = (question or "").strip().lower()
    if not lowered:
        return "unknown"

    for intent, pattern in INTENT_PATTERNS:
        if re.search(pattern, lowered):
            return intent
    return "summary"


class CopilotAgent:
    """Grounded question answering over supplied RAP data."""

    def __init__(self, llm: Optional[Any] = None) -> None:
        self._llm = llm

    # ------------------------------------------------------------------

    def answer(self, question: str, context: CopilotContext) -> CopilotAnswer:
        """Answer a recruiter question from the supplied context only."""
        intent = classify_intent(question)

        if not context.candidates:
            return CopilotAnswer(
                answer=NO_DATA, intent=intent, grounded=True, referenced_candidate_ids=[]
            )

        handler = {
            "explain_rank": self._explain_rank,
            "explain_rejection": self._explain_rejection,
            "compare": self._compare,
            "filter_skills": self._filter_skills,
            "top_n": self._top_n,
            "not_responded": self._not_responded,
            "who_to_contact": self._who_to_contact,
            "bottleneck": self._bottleneck,
            "next_action": self._next_action,
        }.get(intent, self._summary)

        facts, referenced = handler(question, context)

        answer_text = self._phrase(question, facts, intent)

        logger.info(
            "copilot answered",
            extra={
                "intent": intent,
                "candidates_in_context": len(context.candidates),
                "referenced": len(referenced),
            },
        )

        return CopilotAnswer(
            answer=answer_text,
            intent=intent,
            referenced_candidate_ids=referenced,
            grounded=True,
            model=self._model_used,
        )

    # ------------------------------------------------------------------
    # Handlers — each returns (fact lines, referenced candidate ids)
    # ------------------------------------------------------------------

    @staticmethod
    def _ranked(context: CopilotContext) -> List[CopilotCandidate]:
        """Candidates ordered by rank, falling back to match score."""
        return sorted(
            context.candidates,
            key=lambda c: (
                c.rank if c.rank is not None else 9999,
                -(c.match_score or 0),
            ),
        )

    def _explain_rank(self, question, context):
        ranked = self._ranked(context)
        target = self._named_candidate(question, context) or ranked[0]

        facts = [f"{self._name(target)} is ranked #{target.rank or 1}."]
        if target.match_score is not None:
            facts.append(f"Match score: {target.match_score:.0f}/100.")
        if target.compliance_score is not None:
            facts.append(f"Compliance score: {target.compliance_score:.0f}/100.")
        if target.matched_skills:
            facts.append(f"Matched skills: {', '.join(target.matched_skills)}.")
        if target.missing_skills:
            facts.append(f"Missing skills: {', '.join(target.missing_skills)}.")
        if target.total_experience is not None:
            facts.append(f"Experience: {target.total_experience} years.")

        runner_up = next((c for c in ranked if c.candidate_id != target.candidate_id), None)
        if runner_up and runner_up.match_score is not None and target.match_score is not None:
            delta = target.match_score - runner_up.match_score
            facts.append(
                f"Scores {delta:+.0f} points versus {self._name(runner_up)} "
                f"({runner_up.match_score:.0f}/100)."
            )

        return facts, [target.candidate_id]

    def _explain_rejection(self, question, context):
        target = self._named_candidate(question, context)
        pool = [target] if target else [
            c for c in context.candidates if c.compliance_passed is False
        ]

        if not pool:
            return (
                ["No candidate in this requirement has failed compliance."],
                [],
            )

        facts, referenced = [], []
        for candidate in pool[:5]:
            reasons = []
            if candidate.rejection_reason:
                reasons.append(candidate.rejection_reason)
            if candidate.missing_skills:
                reasons.append(f"missing {', '.join(candidate.missing_skills)}")
            if candidate.compliance_passed is False:
                reasons.append("did not pass compliance")

            facts.append(
                f"{self._name(candidate)}: "
                + ("; ".join(reasons) if reasons else "no recorded reason.")
            )
            referenced.append(candidate.candidate_id)

        return facts, referenced

    def _compare(self, question, context):
        ranked = self._ranked(context)
        named = self._named_candidates(question, context)
        pair = named[:2] if len(named) >= 2 else ranked[:2]

        if len(pair) < 2:
            return (["At least two candidates are needed to compare."], [])

        a, b = pair
        facts = [f"Comparing {self._name(a)} and {self._name(b)}:"]

        for label, x, y in [
            ("Match score", a.match_score, b.match_score),
            ("Compliance score", a.compliance_score, b.compliance_score),
            ("Experience (years)", a.total_experience, b.total_experience),
        ]:
            if x is not None or y is not None:
                facts.append(
                    f"{label}: {self._name(a)} {self._fmt(x)}, "
                    f"{self._name(b)} {self._fmt(y)}."
                )

        only_a = sorted(set(a.matched_skills) - set(b.matched_skills))
        only_b = sorted(set(b.matched_skills) - set(a.matched_skills))
        if only_a:
            facts.append(f"Only {self._name(a)} has: {', '.join(only_a)}.")
        if only_b:
            facts.append(f"Only {self._name(b)} has: {', '.join(only_b)}.")

        return facts, [a.candidate_id, b.candidate_id]

    def _filter_skills(self, question, context):
        """
        Handle "strong X but weak Y" style questions.

        Skills are read out of the question and checked against each candidate's
        matched/missing lists — the same lists the deterministic matcher
        produced, so the answer cannot disagree with the score.
        """
        lowered = question.lower()
        known = {s.lower() for c in context.candidates for s in c.matched_skills}
        known |= {s.lower() for c in context.candidates for s in c.missing_skills}
        known |= {s.lower() for s in context.required_skills}

        mentioned = [s for s in known if s and s in lowered]

        strong_terms, weak_terms = [], []
        for skill in mentioned:
            position = lowered.find(skill)
            preceding = lowered[max(0, position - 40) : position]
            if re.search(r"\b(weak|without|lacks?|missing|no)\b", preceding):
                weak_terms.append(skill)
            else:
                strong_terms.append(skill)

        if not strong_terms and not weak_terms:
            # The recruiter asked about a skill nobody in this pool has on
            # record. Saying so is the honest answer; falling back to a generic
            # summary would imply the question had been addressed.
            return (
                [
                    "No candidate in this requirement has a recorded skill "
                    "matching that query.",
                    f"Skills on record: "
                    f"{', '.join(sorted(known)) if known else 'none'}.",
                ],
                [],
            )

        matches = []
        for candidate in context.candidates:
            has = {s.lower() for s in candidate.matched_skills}
            lacks = {s.lower() for s in candidate.missing_skills}

            if all(s in has for s in strong_terms) and all(
                s in lacks or s not in has for s in weak_terms
            ):
                matches.append(candidate)

        if not matches:
            criteria = []
            if strong_terms:
                criteria.append(f"strong in {', '.join(strong_terms)}")
            if weak_terms:
                criteria.append(f"weak in {', '.join(weak_terms)}")
            return ([f"No candidate matches: {' and '.join(criteria)}."], [])

        facts = [f"{len(matches)} candidate(s) match:"]
        for candidate in matches[:10]:
            facts.append(
                f"{self._name(candidate)} — match "
                f"{self._fmt(candidate.match_score)}, "
                f"has {', '.join(candidate.matched_skills) or 'none recorded'}."
            )

        return facts, [c.candidate_id for c in matches[:10]]

    def _top_n(self, question, context):
        match = re.search(r"\b(?:top|best|first)\s+(\d+)", question.lower())
        count = int(match.group(1)) if match else 5
        top = self._ranked(context)[:count]

        facts = [f"Top {len(top)} candidate(s):"]
        for candidate in top:
            facts.append(
                f"#{candidate.rank or '?'} {self._name(candidate)} — match "
                f"{self._fmt(candidate.match_score)}, compliance "
                f"{self._fmt(candidate.compliance_score)}."
            )
        return facts, [c.candidate_id for c in top]

    def _not_responded(self, question, context):
        pending = [
            c
            for c in context.candidates
            if c.last_contacted_at and c.responded is not True
        ]
        never = [c for c in context.candidates if not c.last_contacted_at]

        facts = []
        if pending:
            facts.append(f"{len(pending)} contacted candidate(s) have not responded:")
            facts.extend(
                f"{self._name(c)} (contacted {c.last_contacted_at})"
                for c in pending[:10]
            )
        if never:
            facts.append(f"{len(never)} candidate(s) have not been contacted yet.")
        if not facts:
            facts.append("Every contacted candidate has responded.")

        return facts, [c.candidate_id for c in pending[:10]]

    def _who_to_contact(self, question, context):
        uncontacted = [
            c
            for c in context.candidates
            if not c.last_contacted_at and c.compliance_passed is not False
        ]
        uncontacted.sort(key=lambda c: -(c.match_score or 0))

        if not uncontacted:
            return (["Every eligible candidate has already been contacted."], [])

        facts = ["Highest-scoring candidates not yet contacted:"]
        for candidate in uncontacted[:5]:
            facts.append(
                f"{self._name(candidate)} — match {self._fmt(candidate.match_score)}."
            )
        return facts, [c.candidate_id for c in uncontacted[:5]]

    def _bottleneck(self, question, context):
        stages: Dict[str, int] = {}
        for candidate in context.candidates:
            stage = candidate.pipeline_stage or "UNKNOWN"
            stages[stage] = stages.get(stage, 0) + 1

        total = len(context.candidates)
        facts = [f"{total} candidate(s) across {len(stages)} stage(s):"]
        for stage, count in sorted(stages.items(), key=lambda kv: -kv[1]):
            facts.append(f"{stage}: {count} ({count / total * 100:.0f}%).")

        biggest = max(stages.items(), key=lambda kv: kv[1])
        if biggest[1] > total / 2:
            facts.append(
                f"Most candidates are held at {biggest[0]} — the likely bottleneck."
            )

        uncontacted = sum(1 for c in context.candidates if not c.last_contacted_at)
        if uncontacted > total / 2:
            facts.append(
                f"{uncontacted} of {total} have never been contacted; outreach is "
                f"the limiting step."
            )
        return facts, []

    def _next_action(self, question, context):
        facts, referenced = [], []

        uncontacted = [
            c for c in context.candidates
            if not c.last_contacted_at and c.compliance_passed is not False
        ]
        uncontacted.sort(key=lambda c: -(c.match_score or 0))

        awaiting = [
            c for c in context.candidates
            if c.last_contacted_at and c.responded is not True
        ]

        if uncontacted:
            top = uncontacted[:3]
            facts.append(
                f"Contact the {len(top)} highest-scoring candidate(s) not yet "
                f"approached: " + ", ".join(self._name(c) for c in top) + "."
            )
            referenced.extend(c.candidate_id for c in top)

        if awaiting:
            facts.append(f"Follow up with {len(awaiting)} candidate(s) who have not replied.")

        failed = [c for c in context.candidates if c.compliance_passed is False]
        if failed:
            facts.append(
                f"{len(failed)} candidate(s) failed compliance and need review "
                f"before submission."
            )

        if context.openings:
            shortlisted = sum(
                1 for c in context.candidates if c.compliance_passed is not False
            )
            facts.append(
                f"{shortlisted} eligible candidate(s) against {context.openings} "
                f"opening(s)."
            )

        if not facts:
            facts.append("No outstanding actions from the supplied data.")

        return facts, referenced

    def _summary(self, question, context):
        ranked = self._ranked(context)
        total = len(ranked)
        passed = sum(1 for c in ranked if c.compliance_passed is True)

        facts = [
            f"{total} candidate(s) for "
            f"{context.requirement_title or 'this requirement'}."
        ]
        if passed:
            facts.append(f"{passed} passed compliance.")

        scored = [c.match_score for c in ranked if c.match_score is not None]
        if scored:
            facts.append(
                f"Match scores range {min(scored):.0f}-{max(scored):.0f}, "
                f"average {sum(scored) / len(scored):.0f}."
            )

        if ranked:
            best = ranked[0]
            facts.append(
                f"Highest ranked: {self._name(best)} "
                f"({self._fmt(best.match_score)})."
            )

        return facts, [c.candidate_id for c in ranked[:3]]

    # ------------------------------------------------------------------
    # Helpers
    # ------------------------------------------------------------------

    @staticmethod
    def _name(candidate: CopilotCandidate) -> str:
        return candidate.full_name or candidate.candidate_id

    @staticmethod
    def _fmt(value: Optional[float]) -> str:
        return "not recorded" if value is None else f"{value:.0f}"

    def _named_candidate(
        self, question: str, context: CopilotContext
    ) -> Optional[CopilotCandidate]:
        found = self._named_candidates(question, context)
        return found[0] if found else None

    @staticmethod
    def _named_candidates(
        question: str, context: CopilotContext
    ) -> List[CopilotCandidate]:
        """Find candidates the question names, by full or first name."""
        lowered = (question or "").lower()
        found = []
        for candidate in context.candidates:
            if not candidate.full_name:
                continue
            full = candidate.full_name.lower()
            first = full.split()[0] if full.split() else ""
            if full in lowered or (len(first) > 2 and re.search(rf"\b{re.escape(first)}\b", lowered)):
                found.append(candidate)
        return found

    # ------------------------------------------------------------------
    # Phrasing
    # ------------------------------------------------------------------

    _model_used = "deterministic"

    def _phrase(self, question: str, facts: Sequence[str], intent: str) -> str:
        """
        Turn the selected facts into prose.

        The LLM may only rephrase; the prompt forbids adding anything. On any
        failure the deterministic bullet list is returned, which is less fluent
        but exactly as correct.
        """
        deterministic = "\n".join(f"- {f}" if i else f for i, f in enumerate(facts))

        if self._llm is None:
            from shared.config import Settings

            if not Settings.llm_configured():
                self._model_used = "deterministic"
                return deterministic

        try:
            from shared.config import Settings
            from shared.llm_service import LLMService

            llm = self._llm or LLMService()

            prompt = (
                "You are a recruitment assistant. Rewrite the FACTS below as a "
                "concise, natural answer to the recruiter's QUESTION.\n\n"
                "ABSOLUTE RULES:\n"
                "1. Use ONLY the facts given. Introduce NO new candidate, "
                "number, skill, company or status.\n"
                "2. Do NOT estimate, extrapolate or infer beyond the facts.\n"
                "3. Keep every name and number exactly as written.\n"
                "4. If the facts do not answer the question, say so plainly.\n"
                "5. Under 120 words. Return only the answer.\n\n"
                f"QUESTION: {question}\n\n"
                f"FACTS:\n{deterministic}\n"
            )

            # Bounded hard: the backend abandons the request after
            # AI_SERVICE_TIMEOUT_MS (15s by default), so a slower call can only
            # produce a timeout the recruiter sees instead of the deterministic
            # answer we already have. One attempt, short budget, then fall back.
            phrased = llm.generate(
                prompt,
                operation=f"copilot_{intent}",
                timeout_seconds=8,
                max_retries=1,
            )
            cleaned = (phrased or "").strip()

            if not cleaned:
                self._model_used = "deterministic"
                return deterministic

            self._model_used = Settings.MODEL_NAME
            return cleaned

        except Exception as exc:  # noqa: BLE001
            logger.warning(
                "copilot phrasing unavailable; returning deterministic answer",
                extra={"error_type": type(exc).__name__},
            )
            self._model_used = "deterministic"
            return deterministic
