"""
Normalisation tests: notice periods and US IT staffing enums.

Both underpin compliance decisions about real people, so the failure modes that
matter are the *silent* ones — a value that parses to something plausible but
wrong is far more dangerous than one that fails outright.
"""

from __future__ import annotations

import pytest

from core.enums import (
    TaxTerm,
    WorkAuthorization,
    normalize_tax_term,
    normalize_tax_terms,
    normalize_work_authorization,
    normalize_work_authorizations,
)
from shared.notice_period import parse_notice_period_days


class TestNoticePeriodParsing:
    @pytest.mark.parametrize(
        "text,expected",
        [
            ("30 Days", 30),
            ("30 days", 30),
            ("15 d", 15),
            ("2 weeks", 14),
            ("2 months", 60),
            ("1 month", 30),
            ("1 year", 365),
            ("Immediate", 0),
            ("immediate joiner", 0),
            ("ASAP", 0),
            ("30", 30),
            ("serving notice - 45 days", 45),
        ],
    )
    def test_parses_common_formats(self, text, expected):
        assert parse_notice_period_days(text) == expected

    def test_range_takes_upper_bound(self):
        """The later date is the one that actually constrains a start date."""
        assert parse_notice_period_days("45-60 days") == 60

    @pytest.mark.parametrize("text", ["whenever", "", None, "negotiable", "TBD"])
    def test_unparseable_returns_none(self, text):
        """
        Unknown must be None, never 0.

        Defaulting to 0 would read as "available immediately" and silently pass
        a candidate who is not.
        """
        assert parse_notice_period_days(text) is None

    def test_ordering_is_numeric_not_lexicographic(self):
        """
        The original defect: "180 Days" <= "30 Days" was True as strings.
        """
        assert parse_notice_period_days("180 Days") > parse_notice_period_days("30 Days")
        assert parse_notice_period_days("2 months") > parse_notice_period_days("30 days")

    def test_immediate_after_number_is_not_zero(self):
        """'immediate after 30 days' must not be misread as immediately."""
        assert parse_notice_period_days("immediate after 30 days") == 30


class TestWorkAuthorization:
    @pytest.mark.parametrize(
        "raw,expected",
        [
            ("USC", WorkAuthorization.US_CITIZEN),
            ("US Citizen", WorkAuthorization.US_CITIZEN),
            ("us citizen", WorkAuthorization.US_CITIZEN),
            ("GC", WorkAuthorization.GREEN_CARD),
            ("Green Card", WorkAuthorization.GREEN_CARD),
            ("permanent resident", WorkAuthorization.GREEN_CARD),
            ("H1B", WorkAuthorization.H1B),
            ("H-1B", WorkAuthorization.H1B),
            ("h1b", WorkAuthorization.H1B),
            ("OPT", WorkAuthorization.F1_OPT),
            ("F1 OPT", WorkAuthorization.F1_OPT),
            ("CPT", WorkAuthorization.F1_CPT),
            ("TN", WorkAuthorization.TN),
            ("GC EAD", WorkAuthorization.GC_EAD),
            ("US_CITIZEN", WorkAuthorization.US_CITIZEN),
        ],
    )
    def test_maps_real_world_phrasing(self, raw, expected):
        assert normalize_work_authorization(raw) == expected

    @pytest.mark.parametrize("raw", ["", None, "Martian Visa", "unknown", "xyz"])
    def test_unrecognised_returns_none(self, raw):
        """A wrong visa category is far worse than an absent one."""
        assert normalize_work_authorization(raw) is None

    def test_list_normalisation_dedupes_and_preserves_order(self):
        result = normalize_work_authorizations(["USC", "US Citizen", "GC", "H-1B"])
        assert result == ["US_CITIZEN", "GREEN_CARD", "H1B"]

    def test_list_drops_unrecognised_entries(self):
        assert normalize_work_authorizations(["USC", "NONSENSE"]) == ["US_CITIZEN"]

    def test_empty_list_stays_empty(self):
        assert normalize_work_authorizations([]) == []
        assert normalize_work_authorizations(None) == []


class TestTaxTerm:
    @pytest.mark.parametrize(
        "raw,expected",
        [
            ("W2", TaxTerm.W2),
            ("W-2", TaxTerm.W2),
            ("w2", TaxTerm.W2),
            ("C2C", TaxTerm.C2C),
            ("Corp to Corp", TaxTerm.C2C),
            ("corp-to-corp", TaxTerm.C2C),
            ("1099", TaxTerm.TEMP_1099),
            ("TEMP_1099", TaxTerm.TEMP_1099),
        ],
    )
    def test_maps_real_world_phrasing(self, raw, expected):
        assert normalize_tax_term(raw) == expected

    @pytest.mark.parametrize("raw", ["", None, "W3", "barter"])
    def test_unrecognised_returns_none(self, raw):
        assert normalize_tax_term(raw) is None

    def test_list_normalisation(self):
        assert normalize_tax_terms(["W-2", "Corp to Corp"]) == ["W2", "C2C"]

    def test_values_match_backend_enum_exactly(self):
        """
        These strings cross the wire into the backend's TaxTerm enum. Any drift
        is rejected by its validation pipe.
        """
        assert set(TaxTerm.values()) == {"W2", "C2C", "TEMP_1099"}

    def test_work_authorization_values_match_backend_enum_exactly(self):
        assert set(WorkAuthorization.values()) == {
            "US_CITIZEN",
            "GREEN_CARD",
            "GC_EAD",
            "H1B",
            "H4_EAD",
            "L1",
            "F1_OPT",
            "F1_CPT",
            "TN",
            "OTHER",
        }
