import asyncio
import json
import time

import httpx
import pytest

from home_school import build
from home_school.config import DEMAND_PAGE
from home_school.datasets import Datasets
from home_school.demand import DEMAND_FILE, Demand, find_school_level_file, process_demand

FILE_URL = "https://content.explore-education-statistics.service.gov.uk/api/releases/0bf4-aa/files/42d0-bb"
EXPLORE_HTML = f"""
<a href="https://content.explore-education-statistics.service.gov.uk/api/releases/0bf4-aa/files/11-22">Download
  <span class="govuk-visually-hidden">Local authority tables</span> (csv, 2 Mb)</a>
<a class="govuk-link" href="{FILE_URL}">Download <span class="govuk-visually-hidden">School level secondary
  and primary applications &amp; offers 2026</span> <!-- -->(csv, 67 Mb)</a>
"""

HEADER = (
    "time_period,school_name,total_number_places_offered,number_1st_preference_offers,"
    "times_put_as_any_preferred_school,times_put_as_1st_preference,school_urn,entry_year"
)


def csv_file(tmp_path, *rows):
    path = tmp_path / "apps.csv"
    path.write_text("﻿" + "\n".join([HEADER, *rows]) + "\n", encoding="utf-8")
    return path


def test_the_school_level_file_is_found_among_the_downloads():
    assert find_school_level_file(EXPLORE_HTML) == (FILE_URL, "School level secondary and primary applications & offers 2026")
    assert find_school_level_file("<a href='https://x.test/other.csv'>Something else</a>") is None


def test_the_latest_year_is_kept_with_a_short_history(tmp_path):
    path = csv_file(
        tmp_path,
        "202223,Graveney,250,240,1500,500,100007,7",  # too old for the history
        "202324,Graveney,260,250,1600,560,100007,7",
        "202425,Graveney,270,255,1650,580,100007,7",
        "202526,Graveney,280,260,1700,600,100007,7",
        "202627,Graveney,282,265,1790,619,100007,7",
        "202627,Elsewhere,30,20,60,25,999999,R",  # not one of ours
        "202627,A site,30,20,60,25,n/a,R",  # DfE's dummy rows have no URN
    )
    assert process_demand(path, {100007, 100006}) == {
        "year": 2026,
        "schools": {
            100007: [{
                "entry": "7", "year": 2026, "first_preferences": 619, "places_offered": 282,
                "all_preferences": 1790, "first_preference_offers": 265,
                "history": [[2023, 560, 260], [2024, 580, 270], [2025, 600, 280]],
            }],
        },
    }


def test_split_rows_are_added_up_and_each_intake_is_kept(tmp_path):
    path = csv_file(
        tmp_path,
        "202627,All-through,30,25,80,40,100001,R",
        "202627,All-through (second site),30,20,70,35,100001,R",
        "202627,All-through,120,100,600,200,100001,7",
        "202627,Suppressed,z,c,60,25,100002,R",  # no usable figures
        "202526,Closed its sixth form entry,90,80,300,100,100003,7",  # nothing in the latest year
    )
    schools = process_demand(path, {100001, 100002, 100003})["schools"]
    assert list(schools) == [100001]
    by_intake = {e["entry"]: e for e in schools[100001]}
    assert (by_intake["R"]["first_preferences"], by_intake["R"]["places_offered"], by_intake["R"]["all_preferences"]) == (75, 60, 150)
    assert by_intake["7"]["first_preference_offers"] == 100


def test_an_unexpected_file_is_refused(tmp_path):
    path = tmp_path / "apps.csv"
    path.write_text("urn,name\n1,x\n")
    with pytest.raises(ValueError):
        process_demand(path, {1})


def client_serving(tmp_path, body, calls):
    def handler(request):
        calls.append(str(request.url))
        if str(request.url) == DEMAND_PAGE:
            return httpx.Response(302, headers={"Location": f"{DEMAND_PAGE}/2026-27"})
        if str(request.url).endswith("/2026-27"):
            return httpx.Response(200, text="<html>the release</html>")
        if str(request.url).endswith("/2026-27/explore"):
            return httpx.Response(200, text=EXPLORE_HTML)
        if str(request.url) == FILE_URL:
            return httpx.Response(200, content=body)
        return httpx.Response(404)

    return httpx.AsyncClient(transport=httpx.MockTransport(handler), follow_redirects=True)


def test_a_fresh_download_is_cached_and_the_same_file_is_not_fetched_twice(tmp_path):
    body = ("﻿" + HEADER + "\n202627,Graveney,282,265,1790,619,100007,7\n").encode()
    calls = []

    async def run(demand_dir):
        async with client_serving(tmp_path, body, calls) as client:
            demand = Demand(demand_dir, client)
            await demand.load({100007})
            return demand

    demand = asyncio.run(run(tmp_path))
    assert demand.for_school(100007)[0]["first_preferences"] == 619 and demand.for_school(1) is None
    assert demand.meta() == {"year": 2026, "title": "School level secondary and primary applications & offers 2026", "source": DEMAND_PAGE}
    assert calls.count(FILE_URL) == 1 and not (tmp_path / "raw" / "demand.csv").exists()

    # A week on, the release page still lists the same file: check, but do not download it again.
    cached = json.loads((tmp_path / DEMAND_FILE).read_text())
    (tmp_path / DEMAND_FILE).write_text(json.dumps({**cached, "fetched_at": time.time() - 30 * 86400}))
    again = asyncio.run(run(tmp_path))
    assert calls.count(FILE_URL) == 1 and again.for_school(100007)
    assert time.time() - json.loads((tmp_path / DEMAND_FILE).read_text())["fetched_at"] < 60


def test_the_site_is_built_without_figures_when_dfe_cannot_be_reached(tmp_path, schools):
    async def run():
        async with httpx.AsyncClient(transport=httpx.MockTransport(lambda request: httpx.Response(503))) as client:
            demand = Demand(tmp_path, client)
            await demand.load({100007})
            return demand

    demand = asyncio.run(run())
    assert demand.meta() is None and "could not be downloaded" in demand.message
    data = Datasets(None, None)
    data.load_records(schools, {})
    payload = build.schools_payload(data, demand=demand)
    assert payload["meta"]["demand"] is None and payload["meta"]["warnings"] == [demand.message]
    assert all(s["demand"] is None for s in payload["schools"])


def test_cached_figures_are_kept_with_a_warning_when_they_cannot_be_refreshed(tmp_path, schools):
    (tmp_path / DEMAND_FILE).write_text(json.dumps({
        "year": 2026, "title": "School level", "source_url": FILE_URL, "fetched_at": time.time() - 30 * 86400,
        "schools": {"100007": [{"entry": "7", "year": 2026, "first_preferences": 619, "places_offered": 282}]},
    }))

    async def run():
        async with httpx.AsyncClient(transport=httpx.MockTransport(lambda request: httpx.Response(503))) as client:
            demand = Demand(tmp_path, client)
            await demand.load({100007})
            return demand

    demand = asyncio.run(run())
    assert demand.for_school(100007) and "could not be refreshed" in demand.message and "September 2026" in demand.message
    data = Datasets(None, None)
    data.load_records(schools, {})
    assert build.schools_payload(data, demand=demand)["meta"]["warnings"] == [demand.message]


def test_figures_reach_the_school_record(tmp_path, schools):
    (tmp_path / DEMAND_FILE).write_text(json.dumps({
        "year": 2026, "title": "School level", "source_url": FILE_URL, "fetched_at": time.time(),
        "schools": {"100007": [{"entry": "7", "year": 2026, "first_preferences": 619, "places_offered": 282}]},
    }))
    demand = Demand(tmp_path, client=None)  # a fresh cache needs no network
    asyncio.run(demand.load({100007}))
    data = Datasets(None, None)
    data.load_records(schools, {})
    payload = build.schools_payload(data, demand=demand)
    by_urn = {s["urn"]: s for s in payload["schools"]}
    assert by_urn[100007]["demand"][0]["first_preferences"] == 619 and by_urn[100006]["demand"] is None
    assert payload["meta"]["demand"]["year"] == 2026
