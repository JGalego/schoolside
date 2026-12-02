import asyncio
import json
import time

import httpx
import pytest

from home_school import build
from home_school.datasets import OFSTED_FILE, SCHOOLS_FILE, Datasets


def write_cache(tmp_path, schools, *, age_days=0):
    fetched = time.time() - age_days * 86400
    (tmp_path / SCHOOLS_FILE).write_text(json.dumps({"source_date": "2026-11-30", "fetched_at": fetched, "schools": schools}))
    (tmp_path / OFSTED_FILE).write_text(json.dumps({"as_at": "31 October 2026", "fetched_at": fetched, "rows": {}}))


def failing_client():
    return httpx.AsyncClient(transport=httpx.MockTransport(lambda request: httpx.Response(503)))


def test_school_record_has_everything_the_page_shows(schools):
    data = Datasets(None, None)
    data.load_records(schools, {})
    rec = build.school_record(data.schools[100006], data.summaries[100006])
    assert rec["name"] == "Belleville Primary School"
    assert rec["admission"]["kind"] == "council"
    assert rec["admission"]["apply"][0]["url"].startswith("https://www.gov.uk/apply-for-primary-school-place/wandsworth")
    assert rec["links"]["gias"].endswith("/100006") and rec["links"]["performance"].endswith("/100006")
    assert rec["ofsted"] is not None


@pytest.mark.parametrize(
    ("school_type", "has_profile"),
    [("Community school", True), ("Further education", True), ("Other independent school", False), ("Pupil referral unit", False)],
)
def test_profile_link_only_where_the_service_has_a_page(schools, school_type, has_profile):
    rec = build.school_record({**schools[0], "type": school_type}, None)
    expected = f"https://find-compare-schools-colleges.service.gov.uk/school/{rec['urn']}" if has_profile else None
    assert rec["links"]["profile"] == expected


def test_payload_is_json_with_meta(schools):
    data = Datasets(None, None)
    data.gias_date, data.ofsted_as_at = "2026-11-30", "31 October 2026"
    data.load_records(schools, {})
    payload = json.loads(json.dumps(build.schools_payload(data)))
    assert payload["meta"]["schools"] == 7
    assert payload["meta"]["gias_date"] == "2026-11-30" and payload["meta"]["ofsted_as_at"] == "31 October 2026"
    assert [s["urn"] for s in payload["schools"]] == sorted(s["urn"] for s in schools)


def test_fresh_cache_needs_no_network(tmp_path, schools):
    write_cache(tmp_path, schools)
    data = Datasets(tmp_path, client=None)  # a download attempt would fail on the missing client
    asyncio.run(data.load())
    assert len(data.schools) == 7 and data.gias_date == "2026-11-30" and data.ofsted_as_at == "31 October 2026"
    assert data.warnings == []


def test_stale_cache_is_used_with_a_warning_when_the_download_fails(tmp_path, schools):
    write_cache(tmp_path, schools, age_days=30)

    async def run():
        async with failing_client() as client:
            data = Datasets(tmp_path, client)
            await data.load()
            return data

    data = asyncio.run(run())
    assert len(data.schools) == 7
    assert any("School register refresh failed" in w for w in data.warnings)


def test_a_build_never_publishes_missing_data(tmp_path, schools):
    async def run(force):
        async with failing_client() as client:
            await Datasets(tmp_path, client).load(force=force)

    with pytest.raises(Exception):  # no cache at all
        asyncio.run(run(False))
    write_cache(tmp_path, schools)
    with pytest.raises(Exception):  # --force means "download again", so a failure is a failure
        asyncio.run(run(True))


def test_write_json_is_atomic_and_compact(tmp_path):
    out = tmp_path / "nested" / "x.json"
    build.write_json(out, {"a": [1, 2], "b": "é"})
    assert out.read_text(encoding="utf-8") == '{"a":[1,2],"b":"é"}'
    assert not out.with_suffix(".tmp").exists()
