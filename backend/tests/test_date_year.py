"""
Dates written without a year ("Jan 12", "4/24") get the year closest to today.

Bug found Jan 1, 2027: the year was fixed at 2026, so importing a Winter 2027
course page saved "Jan 12" as Jan 12, 2026, a year in the past, and the events
never showed up with the current quarter.
"""
import pytest

from services.llm_service import _normalise_date


@pytest.fixture
def today(monkeypatch):
    def set_today(iso):
        monkeypatch.setenv("TRITON_PREVIEW_TODAY", iso)
    return set_today


@pytest.mark.parametrize("raw, expected", [
    ("Jan 12", "2027-01-12"),       # this quarter
    ("1/12", "2027-01-12"),
    ("12 January", "2027-01-12"),
    ("Friday 3/19", "2027-03-19"),  # finals week
    ("Nov 3", "2026-11-03"),        # last quarter stays last quarter
    ("Jan 12, 2026", "2026-01-12"), # a written year always wins
    ("1/12/26", "2026-01-12"),
])
def test_winter_2027(today, raw, expected):
    today("2027-01-01")
    assert _normalise_date(raw) == expected


def test_a_winter_syllabus_read_in_december(today):
    today("2026-12-15")
    assert _normalise_date("Jan 8") == "2027-01-08"
    assert _normalise_date("Dec 18") == "2026-12-18"


def test_feb_29_without_a_year_does_not_crash(today):
    today("2027-01-01")
    assert _normalise_date("2/29") == "2028-02-29"
