import asyncio
import json
import time
from datetime import datetime

import httpx
import openpyxl
import pytest

from home_school import rents
from home_school.rents import Rents, latest_workbook, parse_workbook

HEADER = [
    "Time period", "Area code", "Area name", "Region or country name",
    "Index", "Monthly change", "Annual change", "Rental price",
    "Index one bed", "Monthly change one bed", "Annual change one bed", "Rental price one bed",
    "Index two bed", "Monthly change two bed", "Annual change two bed", "Rental price two bed",
    "Index three bed", "Monthly change three bed", "Annual change three bed", "Rental price three bed",
    "Index four or more bed", "Monthly change four or more bed", "Annual change four or more bed", "Rental price four or more bed",
    "Index detached", "Monthly change detached", "Annual change detached", "Rental price detached",
    "Index semidetached", "Monthly change semidetached", "Annual change semidetached", "Rental price semidetached",
    "Index terraced", "Monthly change terraced", "Annual change terraced", "Rental price terraced",
    "Index flat maisonette", "Monthly change flat maisonette", "Annual change flat maisonette", "Rental price flat maisonette",
]


def row(when, code, name, region, price, annual, beds=(2069, 2644, 3083, 4003), types=(2943, 3783, 3464, 2425)):
    r = dict.fromkeys(HEADER)
    r.update({"Time period": when, "Area code": code, "Area name": name, "Region or country name": region,
              "Rental price": price, "Annual change": annual})
    for key, price_ in zip(("one bed", "two bed", "three bed", "four or more bed"), beds):
        r[f"Rental price {key}"] = price_
        r[f"Annual change {key}"] = 1.234
    for key, price_ in zip(("detached", "semidetached", "terraced", "flat maisonette"), types):
        r[f"Rental price {key}"] = price_
    return [r[h] for h in HEADER]


@pytest.fixture
def workbook(tmp_path):
    wb = openpyxl.Workbook()
    wb.active.title = "Cover sheet"
    ws = wb.create_sheet("Table 1")
    ws.append(["Price Index of Private Rents, UK: monthly price statistics"])
    ws.append(["This worksheet contains one table."])
    ws.append(HEADER)
    sep, oct_ = datetime(2026, 9, 1), datetime(2026, 10, 1)
    for when, price in ((sep, 2800), (oct_, 2844.4)):
        ws.append(row(when, "E09000007", "Camden", "London", price, 1.7454))
    ws.append(row(oct_, "E12000007", "London", "London", 2350, 3.77))
    ws.append(row(oct_, "E12000001", "North East", "North East", 700, 5.0))      # another region
    ws.append(row(oct_, "E08000001", "Bolton", "North West", 800, 4.0))          # not London
    ws.append(row(oct_, "E09000012", "Hackney", "London", 2680, None, beds=(2015, None, 2872, 3706)))
    path = tmp_path / "pipr.xlsx"
    wb.save(path)
    return path


def test_parse_workbook_takes_latest_month_for_london_only(workbook):
    data = parse_workbook(workbook)
    assert data["month"] == "2026-10"
    assert set(data["areas"]) == {"Camden", "London", "Hackney"}
    camden = data["areas"]["Camden"]
    assert camden["all"] == 2844 and camden["code"] == "E09000007"
    assert camden["beds"] == {"1": 2069, "2": 2644, "3": 3083, "4": 4003}
    assert camden["types"] == {"detached": 2943, "semi": 3783, "terraced": 3464, "flat": 2425}
    assert camden["annual"]["all"] == 1.7 and camden["annual"]["2"] == 1.2


def test_parse_workbook_keeps_gaps_as_none(workbook):
    hackney = parse_workbook(workbook)["areas"]["Hackney"]
    assert hackney["beds"]["2"] is None and hackney["annual"]["all"] is None


def test_parse_workbook_rejects_other_files(tmp_path):
    wb = openpyxl.Workbook()
    wb.active.title = "Table 1"
    wb.active.append(["Not", "the", "right", "file"])
    path = tmp_path / "x.xlsx"
    wb.save(path)
    with pytest.raises(ValueError):
        parse_workbook(path)


def test_latest_workbook_picks_newest_edition_by_date():
    base = rents.PIPR_LANDING

    def handler(request: httpx.Request) -> httpx.Response:
        path = request.url.path
        if path == f"{base}/data":
            return httpx.Response(200, json={"datasets": [
                {"uri": f"{base}/21october2026"}, {"uri": f"{base}/18november2026"}, {"uri": f"{base}/16september2026"}]})
        if path == f"{base}/18november2026/data":
            return httpx.Response(200, json={"downloads": [{"file": "pipr10.xlsx"}], "description": {"releaseDate": "2026-11-18T00:00:00.000Z"}})
        return httpx.Response(404)

    async def go():
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
            return await latest_workbook(client)

    url, released = asyncio.run(go())
    assert url.endswith(f"{base}/18november2026/pipr10.xlsx") and "uri=" in url
    assert released == "2026-11-18"


def _payload(fetched_at):
    return {"month": "2026-10", "released": "2026-11-18", "fetched_at": fetched_at,
            "areas": {"London": {"all": 2350}, "Camden": {"all": 2844}}}


def test_fresh_cache_is_used_without_downloading(tmp_path):
    (tmp_path / rents.RENTS_FILE).write_text(json.dumps(_payload(time.time())))
    r = Rents(tmp_path, client=None)  # a download attempt would fail loudly
    asyncio.run(r.load())
    out = r.payload()
    assert out["state"] == "ready" and out["month"] == "2026-10"
    assert out["boroughs"] == {"Camden": {"all": 2844}} and out["london"] == {"all": 2350}


def test_stale_cache_survives_a_failed_refresh(tmp_path):
    (tmp_path / rents.RENTS_FILE).write_text(json.dumps(_payload(time.time() - 30 * 86400)))
    client = httpx.AsyncClient(transport=httpx.MockTransport(lambda req: httpx.Response(503)))
    r = Rents(tmp_path, client)
    asyncio.run(r.load())
    assert r.payload()["state"] == "ready"


def test_no_cache_and_no_network_reports_an_error(tmp_path):
    client = httpx.AsyncClient(transport=httpx.MockTransport(lambda req: httpx.Response(503)))
    r = Rents(tmp_path, client)
    asyncio.run(r.load())
    out = r.payload()
    assert out["state"] == "error" and "ONS" in out["message"]
