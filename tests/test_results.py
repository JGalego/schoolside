import asyncio
import json
import time

import httpx
import pytest

from home_school import build
from home_school.config import DATA_SET_CSV_URL, KS2_PAGE, KS4_PAGE
from home_school.datasets import Datasets
from home_school.results import (
    RESULTS_FILE,
    Results,
    find_school_data_set,
    process_ks2,
    process_ks4,
    release_slugs,
)

KS2_ID = "f6cb50e9-0eca-4b1e-ac1a-6f6bb9d21a07"
KS4_ID = "bf138f04-daa2-4759-b950-937a17a4c675"
OTHER_ID = "6b64a185-a49d-443e-9338-8f8bf7b67c90"


def explore_html(*data_sets):
    links = "".join(
        f'<a class="govuk-link" href="/data-catalogue/data-set/{data_set}">Data set information page<span '
        f'class="govuk-visually-hidden"> for {title}</span></a>'
        for data_set, title in data_sets
    )
    return f"<html><main>{links}</main></html>"


KS2_HEADER = (
    "time_period,school_urn,school_name,breakdown_topic,breakdown,subject,"
    "expected_standard_pupil_percent,higher_standard_pupil_percent,average_scaled_score"
)
KS4_HEADER = (
    "time_period,school_urn,school_name,version,breakdown_topic,pupil_count,attainment8_average,"
    "engmath_95_percent,engmath_94_percent,progress8_average,progress8_lower_95_ci,progress8_upper_95_ci"
)


def csv_file(tmp_path, name, header, *rows):
    path = tmp_path / name
    path.write_text("﻿" + "\n".join([header, *rows]) + "\n", encoding="utf-8")
    return path


def ks2_rows(urn, year, expected, higher, reading="105", maths="106"):
    period = f"{year - 1}{str(year)[2:]}"
    return [
        f"{period},{urn},A school,All pupils,Total,\"Reading, writing and maths\",{expected},{higher},z",
        f"{period},{urn},A school,All pupils,Total,Reading,80,30,{reading}",
        f"{period},{urn},A school,All pupils,Total,Maths,81,31,{maths}",
        f"{period},{urn},A school,All pupils,Total,Writing,82,12,z",
        f"{period},{urn},A school,Sex,Girls,\"Reading, writing and maths\",99,99,z",  # a group of pupils, not the school
    ]


def test_the_school_level_data_set_is_found_among_the_others():
    html = explore_html(
        (OTHER_ID, "Key stage 2 institutional level - Local authority (performance)"),
        ("1b1a4175-a807-4d74-ba7e-057730854244", "Key stage 2 institution level - Multi-academy trusts (performance)"),
        ("3166c43a-c37e-4087-a0ec-4ed703f7a0b2", "Key stage 2 institution level - Schools (School information)"),
        (KS2_ID, "Key stage 2 institution level - Schools (performance)"),
    )
    assert find_school_data_set(html) == (KS2_ID, "Key stage 2 institution level - Schools (performance)")
    assert find_school_data_set(explore_html((KS4_ID, "Key stage 4 institution level - Performance")))[0] == KS4_ID
    # A release with national figures only, as the provisional ones are for a few weeks.
    assert find_school_data_set(explore_html((OTHER_ID, "Attainment by region and local authority"))) is None


def test_releases_are_listed_newest_first():
    html = "".join(
        f'<a href="/find-statistics/key-stage-2-attainment/{slug}">x</a>'
        for slug in ("2023-24", "2025-26-provisional", "2024-25", "2024-25-revised", "releases")
    )
    assert release_slugs(html, KS2_PAGE) == ["2025-26-provisional", "2024-25-revised", "2024-25", "2023-24"]


def test_primary_results_keep_the_latest_year_and_a_short_history(tmp_path):
    path = csv_file(
        tmp_path, "ks2.csv", KS2_HEADER,
        *ks2_rows(100006, 2022, "70", "9"),  # too old for the history
        *ks2_rows(100006, 2023, "76", "16"),
        *ks2_rows(100006, 2024, "79", "14"),
        *ks2_rows(100006, 2025, "77", "10.5", reading="108", maths="107"),
        *ks2_rows(100001, 2025, "x", "x"),  # too few pupils to publish
        *ks2_rows(100003, 2024, "60", "5"),  # nothing in the latest year
        *ks2_rows(999999, 2025, "50", "5"),  # not one of ours
    )
    assert process_ks2(path, {100006, 100001, 100003}) == {
        "year": 2025,
        "schools": {
            100006: {"year": 2025, "expected": 77, "higher": 10.5, "reading": 108, "maths": 107, "history": [[2023, 76], [2024, 79]]},
        },
    }


def test_gcse_results_keep_the_newest_progress_8_even_when_it_is_older(tmp_path):
    path = csv_file(
        tmp_path, "ks4.csv", KS4_HEADER,
        "202324,100007,Graveney,Final,Total,280,61.9,76.4,89.6,0.74,0.57,0.91",
        "202425,100007,Graveney,Final,Total,286,63.9,78.7,88.8,z,z,z",
        "202526,100007,Graveney,Provisional,Total,279,61.6,77.1,88.9,z,z,z",
        "202526,100007,Graveney,Provisional,Sex,150,60.7,76,88.7,z,z,z",  # boys only
        "202526,100002,Hampstead School,Provisional,Total,200,45.0,48.5,70,z,z,z",
        "202526,100005,Somewhere small,Provisional,Total,4,c,c,c,z,z,z",  # suppressed
    )
    found = process_ks4(path, {100007, 100002, 100005})
    assert (found["year"], found["provisional"], list(found["schools"])) == (2026, True, [100002, 100007])
    assert found["schools"][100007] == {
        "year": 2026, "pupils": 279, "attainment8": 61.6, "grade5": 77.1, "grade4": 88.9,
        "history": [[2024, 61.9, 76.4], [2025, 63.9, 78.7]],
        "progress8": {"year": 2024, "score": 0.74, "low": 0.57, "high": 0.91},
    }
    assert found["schools"][100002] == {"year": 2026, "pupils": 200, "attainment8": 45, "grade5": 48.5, "grade4": 70, "history": []}


def test_an_unexpected_file_is_refused(tmp_path):
    path = tmp_path / "odd.csv"
    path.write_text("urn,name\n1,x\n")
    for process in (process_ks2, process_ks4):
        with pytest.raises(ValueError):
            process(path, {1})


def dfe(calls, *, ks2_latest_has_schools=False):
    """A stand-in for DfE's site: two publications, the primary one with a release that has no school figures yet."""
    ks2_body = ("﻿" + "\n".join([KS2_HEADER, *ks2_rows(100006, 2025, "77", "10")]) + "\n").encode()
    ks4_body = ("﻿" + KS4_HEADER + "\n202526,100007,Graveney,Provisional,Total,279,61.6,77.1,88.9,z,z,z\n").encode()
    schools_set = (KS2_ID, "Key stage 2 institution level - Schools (performance)")
    pages = {
        KS2_PAGE: httpx.Response(302, headers={"Location": f"{KS2_PAGE}/2025-26-provisional"}),
        f"{KS2_PAGE}/2025-26-provisional": httpx.Response(200, text="the release"),
        f"{KS2_PAGE}/2025-26-provisional/explore": httpx.Response(
            200, text=explore_html(schools_set if ks2_latest_has_schools else (OTHER_ID, "Attainment by region"))
        ),
        f"{KS2_PAGE}/releases": httpx.Response(
            200, text='<a href="/find-statistics/key-stage-2-attainment/2025-26-provisional">a</a>'
            '<a href="/find-statistics/key-stage-2-attainment/2024-25-revised">b</a>'
        ),
        f"{KS2_PAGE}/2024-25-revised/explore": httpx.Response(200, text=explore_html(schools_set)),
        DATA_SET_CSV_URL.format(id=KS2_ID): httpx.Response(200, content=ks2_body),
        KS4_PAGE: httpx.Response(302, headers={"Location": f"{KS4_PAGE}/2025-26"}),
        f"{KS4_PAGE}/2025-26": httpx.Response(200, text="the release"),
        f"{KS4_PAGE}/2025-26/explore": httpx.Response(200, text=explore_html((KS4_ID, "Key stage 4 institution level - Performance"))),
        DATA_SET_CSV_URL.format(id=KS4_ID): httpx.Response(200, content=ks4_body),
    }

    def handler(request):
        calls.append(str(request.url))
        return pages.get(str(request.url), httpx.Response(404))

    return httpx.AsyncClient(transport=httpx.MockTransport(handler), follow_redirects=True)


def load(tmp_path, calls, urns=frozenset({100006, 100007}), **kwargs):
    async def run():
        async with dfe(calls, **kwargs) as client:
            results = Results(tmp_path, client)
            await results.load(set(urns))
            return results

    return asyncio.run(run())


def test_an_older_release_is_used_until_the_newest_has_school_figures(tmp_path):
    calls = []
    results = load(tmp_path, calls)
    assert results.messages == []
    assert results.data["ks2"]["year"] == 2025 and results.data["ks2"]["schools"]["100006"]["expected"] == 77
    assert results.data["ks4"]["provisional"] is True and results.data["ks4"]["schools"]["100007"]["attainment8"] == 61.6
    assert f"{KS2_PAGE}/releases" in calls and f"{KS4_PAGE}/releases" not in calls
    assert not list((tmp_path / "raw").iterdir()), "the big files are deleted once read"


def test_the_same_file_is_not_downloaded_twice(tmp_path):
    calls = []
    load(tmp_path, calls)
    files = [DATA_SET_CSV_URL.format(id=KS2_ID), DATA_SET_CSV_URL.format(id=KS4_ID)]
    assert [calls.count(url) for url in files] == [1, 1]

    # Within the week nothing is asked of DfE at all.
    before = len(calls)
    assert load(tmp_path, calls).data["ks2"]["schools"]
    assert len(calls) == before

    # After it, the releases are checked; they still list the same files, so those are not fetched.
    cached = json.loads((tmp_path / RESULTS_FILE).read_text())
    for stage in cached.values():
        stage["fetched_at"] = time.time() - 30 * 86400
    (tmp_path / RESULTS_FILE).write_text(json.dumps(cached))
    again = load(tmp_path, calls)
    assert len(calls) > before and [calls.count(url) for url in files] == [1, 1]
    assert time.time() - again.data["ks4"]["fetched_at"] < 60
    assert time.time() - json.loads((tmp_path / RESULTS_FILE).read_text())["ks2"]["fetched_at"] < 60


def test_the_site_is_built_without_results_when_dfe_cannot_be_reached(tmp_path, schools):
    async def run():
        async with httpx.AsyncClient(transport=httpx.MockTransport(lambda request: httpx.Response(503))) as client:
            results = Results(tmp_path, client)
            await results.load({100007})
            return results

    results = asyncio.run(run())
    assert len(results.messages) == 2 and "primary school results are missing" in results.messages[0]
    data = Datasets(None, None)
    data.load_records(schools, {})
    payload = build.schools_payload(data, results=results)
    assert payload["meta"]["results"] is None and payload["meta"]["warnings"] == results.messages
    assert all(s["results"] is None for s in payload["schools"])


def test_cached_results_are_kept_with_a_warning_when_they_cannot_be_refreshed(tmp_path):
    load(tmp_path, [])
    cached = json.loads((tmp_path / RESULTS_FILE).read_text())
    for stage in cached.values():
        stage["fetched_at"] = time.time() - 30 * 86400
    (tmp_path / RESULTS_FILE).write_text(json.dumps(cached))

    async def run():
        async with httpx.AsyncClient(transport=httpx.MockTransport(lambda request: httpx.Response(503))) as client:
            results = Results(tmp_path, client)
            await results.load({100006, 100007})
            return results

    results = asyncio.run(run())
    assert results.data["ks2"]["schools"] and results.data["ks4"]["schools"]
    assert len(results.messages) == 2 and all("could not be refreshed" in m for m in results.messages)
    assert "summer 2025" in results.messages[0]


def test_results_reach_mainstream_state_schools_only(tmp_path, schools):
    ks2 = {"year": 2025, "expected": 77, "higher": 10, "reading": 108, "maths": 107, "history": []}
    ks4 = {"year": 2026, "pupils": 279, "attainment8": 61.6, "grade5": 77.1, "grade4": 88.9, "history": []}
    (tmp_path / RESULTS_FILE).write_text(json.dumps({
        "ks2": {"year": 2025, "title": "KS2", "data_set": KS2_ID, "fetched_at": time.time(), "schools": {
            "100006": ks2, "100001": {**ks2, "expected": 61}, "100003": {**ks2, "expected": 90},
            "100007": ks2,  # a secondary school does not sit primary tests
        }},
        "ks4": {"year": 2026, "provisional": True, "title": "KS4", "data_set": KS4_ID, "fetched_at": time.time(), "schools": {
            "100007": ks4, "100002": {**ks4, "attainment8": 45, "grade5": 50},
            "100005": {**ks4, "attainment8": 12},  # independent: most of its exams are not counted
        }},
    }))
    results = Results(tmp_path, client=None)  # a fresh cache needs no network
    asyncio.run(results.load({100006}))
    data = Datasets(None, None)
    data.load_records(schools, {})
    payload = build.schools_payload(data, results=results)
    by_urn = {s["urn"]: s["results"] for s in payload["schools"]}
    assert by_urn[100006] == {"ks2": ks2}
    assert by_urn[100007] == {"ks4": ks4}
    assert by_urn[100005] is None and by_urn[100004] is None
    assert payload["meta"]["results"] == {
        "ks2": {"year": 2025, "provisional": False, "title": "KS2", "source": KS2_PAGE, "schools": 3, "median": {"expected": 77, "higher": 10}},
        "ks4": {"year": 2026, "provisional": True, "title": "KS4", "source": KS4_PAGE, "schools": 2, "median": {"attainment8": 53.3, "grade5": 63.5}},
    }
