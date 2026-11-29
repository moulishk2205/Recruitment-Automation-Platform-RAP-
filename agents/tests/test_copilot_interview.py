"""
Recruiter Copilot and Interview intelligence.

The recurring theme: both agents must stay grounded. The Copilot may not
reference a candidate it was not given; the Interview agent may not decide, and
may not launder biased feedback into a summary.
"""

from __future__ import annotations

import pytest

from agents.copilot_agent.agent import (
    NO_DATA,
    CopilotAgent,
    CopilotCandidate,
    CopilotContext,
    classify_intent,
)
from agents.interview_agent.agent import (
    InterviewAgent,
    InterviewAnalysisInput,
    InterviewFeedback,
)
from tests.conftest import FailingLLM, FakeLLM


@pytest.fixture()
def context() -> CopilotContext:
    return CopilotContext(
        requirement_id="req-1",
        requirement_title="Java Developer",
        required_skills=["Java", "Spring Boot", "AWS"],
        openings=5,
        candidates=[
            CopilotCandidate(
                candidate_id="c1", full_name="Priya Senior", rank=1,
                match_score=92, compliance_score=95, compliance_passed=True,
                matched_skills=["Java", "Spring Boot", "AWS"],
                missing_skills=[], total_experience=6,
                current_company="TechCorp", pipeline_stage="SCREENING",
                last_contacted_at="2026-08-10", responded=True,
            ),
            CopilotCandidate(
                candidate_id="c2", full_name="Arun Middle", rank=2,
                match_score=74, compliance_score=80, compliance_passed=True,
                matched_skills=["Java", "Spring Boot"],
                missing_skills=["AWS"], total_experience=4,
                pipeline_stage="SCREENING", last_contacted_at="2026-08-11",
                responded=False,
            ),
            CopilotCandidate(
                candidate_id="c3", full_name="Meera Junior", rank=3,
                match_score=38, compliance_score=45, compliance_passed=False,
                matched_skills=["Java"], missing_skills=["Spring Boot", "AWS"],
                total_experience=1, pipeline_stage="NEW",
                rejection_reason="Insufficient experience",
            ),
        ],
    )


class TestIntentClassification:
    @pytest.mark.parametrize(
        "question,expected",
        [
            ("Why is Priya ranked #1?", "explain_rank"),
            ("Why was this candidate rejected?", "explain_rejection"),
            ("Compare candidate A and B", "compare"),
            ("Give me the top 5 candidates", "top_n"),
            ("Which candidates haven't responded?", "not_responded"),
            ("What is blocking this requirement?", "bottleneck"),
            ("What should I do next?", "next_action"),
        ],
    )
    def test_classifies_recruiter_questions(self, question, expected):
        assert classify_intent(question) == expected

    def test_empty_question(self):
        assert classify_intent("") == "unknown"


class TestGrounding:
    def test_no_candidates_says_so(self):
        answer = CopilotAgent().answer("Who is best?", CopilotContext())
        assert answer.answer == NO_DATA
        assert answer.referenced_candidate_ids == []

    def test_only_references_supplied_candidates(self, context):
        """The Copilot must never surface a candidate it was not given."""
        answer = CopilotAgent().answer("Give me the top 5", context)
        supplied = {c.candidate_id for c in context.candidates}
        assert set(answer.referenced_candidate_ids) <= supplied

    def test_answers_are_marked_grounded(self, context):
        assert CopilotAgent().answer("summary", context).grounded is True

    def test_llm_failure_falls_back_to_deterministic_answer(self, context):
        """Losing the LLM costs fluency, never correctness."""
        agent = CopilotAgent(llm=FailingLLM())
        answer = agent.answer("Why is Priya ranked #1?", context)

        assert "Priya Senior" in answer.answer
        assert answer.model == "deterministic"

    def test_llm_prompt_forbids_inventing_facts(self, context):
        fake = FakeLLM(["Priya leads on all fronts."])
        CopilotAgent(llm=fake).answer("Why is Priya ranked #1?", context)

        prompt = fake.prompts[0].lower()
        assert "only the facts" in prompt
        assert "introduce no new candidate" in prompt


class TestAnswers:
    def test_explain_rank_uses_real_scores(self, context):
        answer = CopilotAgent(llm=FailingLLM()).answer(
            "Why is Priya ranked #1?", context
        )
        assert "92" in answer.answer
        assert "c1" in answer.referenced_candidate_ids

    def test_explain_rejection_gives_the_recorded_reason(self, context):
        answer = CopilotAgent(llm=FailingLLM()).answer(
            "Why was Meera rejected?", context
        )
        assert "Insufficient experience" in answer.answer

    def test_top_n_respects_the_number_asked_for(self, context):
        answer = CopilotAgent(llm=FailingLLM()).answer(
            "Give me the top 2 candidates", context
        )
        assert len(answer.referenced_candidate_ids) == 2
        assert answer.referenced_candidate_ids[0] == "c1"

    def test_filter_strong_and_weak_skills(self, context):
        """The 'strong Java but weak AWS' query from the spec."""
        answer = CopilotAgent(llm=FailingLLM()).answer(
            "Show candidates with strong Java but weak AWS", context
        )
        # Arun has Java, lacks AWS. Priya has both, so must not match.
        assert "Arun Middle" in answer.answer
        assert "c2" in answer.referenced_candidate_ids

    def test_not_responded_identifies_the_right_person(self, context):
        answer = CopilotAgent(llm=FailingLLM()).answer(
            "Which candidates haven't responded?", context
        )
        assert "Arun Middle" in answer.answer
        assert "Priya" not in answer.answer.split("not been contacted")[0]

    def test_compare_two_candidates(self, context):
        answer = CopilotAgent(llm=FailingLLM()).answer(
            "Compare Priya and Arun", context
        )
        assert "Priya Senior" in answer.answer and "Arun Middle" in answer.answer
        assert set(answer.referenced_candidate_ids) == {"c1", "c2"}

    def test_bottleneck_reports_real_stage_counts(self, context):
        answer = CopilotAgent(llm=FailingLLM()).answer(
            "What is blocking this requirement?", context
        )
        assert "SCREENING" in answer.answer

    def test_next_action_is_actionable(self, context):
        answer = CopilotAgent(llm=FailingLLM()).answer(
            "What should I do next?", context
        )
        assert "opening" in answer.answer.lower() or "follow up" in answer.answer.lower()

    def test_no_match_says_so_rather_than_inventing(self, context):
        answer = CopilotAgent(llm=FailingLLM()).answer(
            "Show candidates with strong COBOL", context
        )
        assert "no candidate" in answer.answer.lower() or "0" in answer.answer


# =============================================================================
# Interview intelligence
# =============================================================================


class TestInterviewAnalysis:
    def test_no_feedback_reports_insufficient_data(self):
        result = InterviewAgent().analyse(InterviewAnalysisInput(feedback=[]))
        assert result.recommendation == "INSUFFICIENT_DATA"
        assert result.confidence == 0.0

    def test_strong_panel_recommends_proceed(self):
        result = InterviewAgent().analyse(
            InterviewAnalysisInput(
                feedback=[
                    InterviewFeedback(
                        interviewer="Alice", rating=4.5, technical_rating=5,
                        comments="Strong system design. Clear communication.",
                    ),
                    InterviewFeedback(
                        interviewer="Bob", rating=4.0, technical_rating=4,
                        comments="Good depth on concurrency.",
                    ),
                ]
            )
        )
        assert result.recommendation == "PROCEED"
        assert result.average_rating == 4.25
        assert result.panel_size == 2
        assert result.strengths

    def test_weak_panel_recommends_against(self):
        result = InterviewAgent().analyse(
            InterviewAnalysisInput(
                feedback=[
                    InterviewFeedback(
                        interviewer="Alice", rating=1.5,
                        comments="Struggled with basics. Limited depth.",
                    ),
                    InterviewFeedback(interviewer="Bob", rating=2.0),
                ]
            )
        )
        assert result.recommendation == "DO_NOT_PROCEED"
        assert result.concerns

    def test_middling_panel_recommends_reservations(self):
        result = InterviewAgent().analyse(
            InterviewAnalysisInput(
                feedback=[InterviewFeedback(interviewer="A", rating=3.0)]
            )
        )
        assert result.recommendation == "PROCEED_WITH_RESERVATIONS"

    def test_explicit_negative_recommendations_override_ratings(self):
        result = InterviewAgent().analyse(
            InterviewAnalysisInput(
                feedback=[
                    InterviewFeedback(interviewer="A", rating=4.0, recommendation="NO"),
                    InterviewFeedback(interviewer="B", rating=4.0, recommendation="REJECT"),
                ]
            )
        )
        assert result.recommendation == "DO_NOT_PROCEED"

    def test_split_panel_lowers_confidence(self):
        """Disagreement is exactly when a human should look closely."""
        agreed = InterviewAgent().analyse(
            InterviewAnalysisInput(
                feedback=[
                    InterviewFeedback(interviewer="A", rating=4.0),
                    InterviewFeedback(interviewer="B", rating=4.0),
                ]
            )
        )
        split = InterviewAgent().analyse(
            InterviewAnalysisInput(
                feedback=[
                    InterviewFeedback(interviewer="A", rating=1.0),
                    InterviewFeedback(interviewer="B", rating=5.0),
                ]
            )
        )
        assert split.confidence < agreed.confidence

    def test_is_deterministic(self):
        payload = InterviewAnalysisInput(
            feedback=[InterviewFeedback(interviewer="A", rating=4.0, comments="Strong.")]
        )
        first = InterviewAgent().analyse(payload)
        second = InterviewAgent().analyse(payload)
        assert first.recommendation == second.recommendation
        assert first.confidence == second.confidence

    def test_summary_states_it_is_advisory(self):
        result = InterviewAgent().analyse(
            InterviewAnalysisInput(
                feedback=[InterviewFeedback(interviewer="A", rating=4.0)]
            )
        )
        assert "advisory" in result.summary.lower()
        assert "hiring manager" in result.summary.lower()


class TestProtectedAttributeScreening:
    @pytest.mark.parametrize(
        "comment",
        [
            "Great candidate but probably too old for the team.",
            "She seemed nervous; female candidate.",
            "Strong, though his accent was hard to follow.",
            "Concerned about maternity leave plans.",
            "Good fit but wrong cultural/ethnic background.",
        ],
    )
    def test_protected_commentary_is_excluded_and_flagged(self, comment):
        """
        Biased feedback must be neither summarised nor silently deleted.

        Summarising it launders an unlawful basis for a decision into the
        record; deleting it destroys evidence. It is withheld and flagged.
        """
        result = InterviewAgent().analyse(
            InterviewAnalysisInput(
                feedback=[
                    InterviewFeedback(interviewer="Biased", rating=2.0, comments=comment),
                    InterviewFeedback(
                        interviewer="Fair", rating=4.0,
                        comments="Strong technical depth.",
                    ),
                ]
            )
        )

        assert result.flagged_for_review
        joined = " ".join(result.strengths + result.concerns).lower()
        assert "too old" not in joined
        assert "accent" not in joined
        assert "maternity" not in joined

    def test_all_feedback_flagged_yields_insufficient_data(self):
        result = InterviewAgent().analyse(
            InterviewAnalysisInput(
                feedback=[
                    InterviewFeedback(
                        interviewer="A", rating=1.0,
                        comments="Too old for this role.",
                    )
                ]
            )
        )
        assert result.recommendation == "INSUFFICIENT_DATA"
        assert result.flagged_for_review

    def test_clean_feedback_is_not_flagged(self):
        result = InterviewAgent().analyse(
            InterviewAnalysisInput(
                feedback=[
                    InterviewFeedback(
                        interviewer="A", rating=4.0,
                        comments="Strong Java knowledge and clear explanations.",
                    )
                ]
            )
        )
        assert result.flagged_for_review == []
