"""
Scheduling agent tests — deterministic slot selection + invite drafting.

Times are pinned via ``earliest_start`` so every run is reproducible. Calendar:
2026-01-01 is a Thursday, 01-02 Fri, 01-03/04 weekend, 01-05 Mon, 01-06 Tue.
"""

from __future__ import annotations

from agents.scheduling_agent.agent import (
    ScheduleMeetingInput,
    SchedulingAgent,
    TimeWindow,
)


def agent() -> SchedulingAgent:
    return SchedulingAgent()


class TestFallbackBusinessSlot:
    def test_rolls_over_weekend_to_monday_morning(self):
        # Fri 16:45 + 30m can't fit before 17:00 → next business slot is Mon 09:00.
        result = agent().schedule(
            ScheduleMeetingInput(
                earliest_start="2026-01-02T16:45:00Z",
                duration_minutes=30,
                candidate_name="Jane Doe",
                candidate_email="jane@example.com",
                recruiter_name="Rick Ruiter",
                recruiter_email="rick@example.com",
                requirement_title="Senior Java Developer",
                mode="VIDEO",
            )
        )
        assert result.scheduled is True
        assert result.status == "PROPOSED"
        assert result.start_at == "2026-01-05T09:00:00.000Z"
        assert result.end_at == "2026-01-05T09:30:00.000Z"
        assert result.attendees == ["jane@example.com", "rick@example.com"]
        assert "Interview (Round 1): Jane Doe" in result.invite_subject
        assert "Senior Java Developer" in result.invite_body
        assert len(result.alternatives) == 2
        assert result.model == "deterministic"

    def test_snaps_within_business_hours(self):
        # Tue 10:10 → snaps to 10:30, fits before 17:00.
        result = agent().schedule(ScheduleMeetingInput(earliest_start="2026-01-06T10:10:00Z"))
        assert result.start_at == "2026-01-06T10:30:00.000Z"


class TestAvailabilityWindows:
    def test_earliest_overlap_is_chosen(self):
        result = agent().schedule(
            ScheduleMeetingInput(
                earliest_start="2026-01-06T09:00:00Z",
                duration_minutes=30,
                candidate_availability=[
                    TimeWindow(start="2026-01-06T14:00:00Z", end="2026-01-06T15:00:00Z")
                ],
                recruiter_availability=[
                    TimeWindow(start="2026-01-06T14:30:00Z", end="2026-01-06T16:00:00Z")
                ],
            )
        )
        # Overlap is 14:30–15:00; the 30-minute slot starts at 14:30.
        assert result.start_at == "2026-01-06T14:30:00.000Z"
        assert not any("business" in w for w in result.warnings)

    def test_non_overlapping_availability_warns_and_falls_back(self):
        result = agent().schedule(
            ScheduleMeetingInput(
                earliest_start="2026-01-06T09:00:00Z",
                duration_minutes=30,
                candidate_availability=[
                    TimeWindow(start="2026-01-06T14:00:00Z", end="2026-01-06T14:15:00Z")
                ],
                recruiter_availability=[
                    TimeWindow(start="2026-01-06T15:00:00Z", end="2026-01-06T15:30:00Z")
                ],
            )
        )
        assert any("business" in w or "overlap" in w for w in result.warnings)
        assert result.start_at is not None


class TestInviteAndModes:
    def test_unknown_mode_defaults_to_video_with_warning(self):
        result = agent().schedule(
            ScheduleMeetingInput(earliest_start="2026-01-06T10:00:00Z", mode="zoom")
        )
        assert result.mode == "VIDEO"
        assert any("mode" in w.lower() for w in result.warnings)

    def test_meeting_url_included_in_invite(self):
        result = agent().schedule(
            ScheduleMeetingInput(
                earliest_start="2026-01-06T10:00:00Z",
                meeting_url="https://meet.example.com/abc",
            )
        )
        assert result.meeting_url == "https://meet.example.com/abc"
        assert "https://meet.example.com/abc" in result.invite_body

    def test_onsite_mode_reflected_in_invite(self):
        result = agent().schedule(
            ScheduleMeetingInput(earliest_start="2026-01-06T10:00:00Z", mode="ONSITE")
        )
        assert result.mode == "ONSITE"
        assert "on-site" in result.invite_body
