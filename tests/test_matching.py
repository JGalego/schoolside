import pytest

from home_school.matching import SchoolMatcher, initials, normalise, parse_query


@pytest.mark.parametrize(
    "raw, expected",
    [
        ("St Mary's Church of England Primary School", "st marys ce primary"),
        ("St. Mary’s C of E Primary", "st marys ce primary"),
        ("Saint Mary's CofE Primary", "st marys ce primary"),
        ("Our Lady R.C. School", "our lady rc"),
        ("Harris Academy & Sixth Form", "harris academy sixth form"),
    ],
)
def test_normalise(raw, expected):
    assert normalise(raw) == expected


def test_parse_query_extracts_hints_postcode_and_urn():
    q = parse_query("3. St Mary's CofE Primary, Barnet (N3 1BT)")
    assert q.name == "St Mary's CofE Primary"
    assert q.hints == ["Barnet"]
    assert q.postcode == "N3 1BT"
    assert q.outcode == "N3"

    assert parse_query("URN 100001").urn == 100001
    q = parse_query("Ark Globe Academy SE1")
    assert q.name == "Ark Globe Academy" and q.outcode == "SE1"


def test_initials():
    assert "jags" in initials("James Allen's Girls' School")


def test_resolve_unique_partial_name(schools):
    m = SchoolMatcher(schools)
    status, matches = m.resolve("Hampstead Parochial")
    assert status == "matched"
    assert matches[0].urn == 100001


def test_resolve_typo(schools):
    status, matches = SchoolMatcher(schools).resolve("Hampsted Parochial")
    assert status == "matched" and matches[0].urn == 100001


def test_same_name_is_ambiguous_until_a_hint_is_given(schools):
    m = SchoolMatcher(schools)
    status, matches = m.resolve("St Mary's CofE Primary")
    assert status == "ambiguous"
    assert {c.urn for c in matches[:2]} == {100003, 100004}

    status, matches = m.resolve("St Mary's CofE Primary, Islington")
    assert status == "matched" and matches[0].urn == 100004

    status, matches = m.resolve("St Mary's CofE Primary N3 1BT")
    assert status == "matched" and matches[0].urn == 100003


def test_acronym_and_urn(schools):
    m = SchoolMatcher(schools)
    assert m.resolve("JAGS")[1][0].urn == 100005
    assert m.resolve("100007") == ("matched", m.search("100007"))


def test_nonsense_is_not_found(schools):
    status, _ = SchoolMatcher(schools).resolve("Zzyzx Qwerty Institute")
    assert status == "not_found"


def test_search_prefix(schools):
    results = SchoolMatcher(schools).search("bellev")
    assert results[0].urn == 100006
