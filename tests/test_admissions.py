import pytest

from home_school.admissions import admissions_info, council_slug

from conftest import make_school


@pytest.mark.parametrize("la, slug", [
    ("Camden", "camden"),
    ("Barking and Dagenham", "barking-and-dagenham"),
    ("Kensington and Chelsea", "kensington-and-chelsea"),
    ("Kingston upon Thames", "kingston-upon-thames"),
    ("City of London", "city-of-london"),
])
def test_council_slug_matches_govuk(la, slug):
    assert council_slug(la) == slug


def test_community_primary_is_run_by_the_council():
    info = admissions_info(make_school(1, "A", la="Hackney"))
    assert info["kind"] == "council" and info["council"] == "Hackney"
    assert [a["url"] for a in info["apply"]] == ["https://www.gov.uk/apply-for-primary-school-place/hackney"]


def test_academy_sets_its_own_criteria_but_still_applies_through_the_council():
    s = make_school(2, "B", la="Brent", type="Academy converter", type_group="Academies",
                    phase="Secondary", phase_group="Secondary")
    info = admissions_info(s)
    assert info["kind"] == "own" and "academy trust" in info["summary"]
    assert [a["stage"] for a in info["apply"]] == ["secondary"]


def test_all_through_gets_both_application_links():
    s = make_school(3, "C", phase="All-through", phase_group="All-through")
    assert [a["stage"] for a in admissions_info(s)["apply"]] == ["primary", "secondary"]


def test_flags_selective_faith_and_single_sex():
    s = make_school(4, "D", phase="Secondary", phase_group="Secondary", admissions="Selective",
                    religion="Roman Catholic", gender="Girls", type="Voluntary aided school")
    points = " ".join(admissions_info(s)["points"])
    assert "Selective" in points and "Roman Catholic" in points and "Girls-only" in points


@pytest.mark.parametrize("extra, kind", [
    ({"type": "Other independent school", "type_group": "Independent schools"}, "independent"),
    ({"type": "Community special school", "type_group": "Special schools", "phase_group": "Special / AP"}, "special"),
    ({"type": "Further education", "type_group": "Colleges", "phase_group": "16 plus"}, "post16"),
    ({"type": "City technology college", "type_group": "Independent schools"}, "own"),
])
def test_other_school_kinds_have_no_application_link(extra, kind):
    info = admissions_info(make_school(5, "E", **extra))
    assert info["kind"] == kind
    assert (info["apply"] == []) == (kind != "own")
