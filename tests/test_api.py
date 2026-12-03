import json

import pytest

from home_school import api, build
from home_school.datasets import Datasets

RENTS = {"state": "ready", "month": "2026-10", "boroughs": {}}


def payload_for(schools, built_at="2026-12-01T10:00:00+00:00"):
    data = Datasets(None, None)
    data.gias_date, data.ofsted_as_at = "2026-11-30", "31 October 2026"
    data.load_records(schools, {})
    payload = build.schools_payload(data)
    payload["meta"]["built_at"] = built_at
    return payload


def read(files, path):
    return json.loads(files[path])


def test_every_path_the_index_names_exists(schools):
    files = api.api_files(payload_for(schools), RENTS)
    index = read(files, "index.json")
    assert index["version"] == "v1" and index["meta"]["schools"] == 7 and index["meta"]["rents_month"] == "2026-10"
    assert index["attribution"] and index["licence"]["url"].startswith("https://")
    assert index["endpoints"]["schools"] in files and index["endpoints"]["rents"] in files
    assert all(b["path"] in files for b in index["boroughs"])
    listed = read(files, "schools.json")["schools"]
    assert [s["urn"] for s in listed] == [s["urn"] for s in schools]
    assert all(read(files, s["path"])["urn"] == s["urn"] for s in listed)
    assert read(files, "rents.json") == RENTS


def test_v1_fields_are_a_contract(schools):
    files = api.api_files(payload_for(schools), RENTS)
    # Removing or renaming any of these breaks other people's code: that needs a v2.
    assert set(read(files, "schools/100006.json")) == {
        "urn", "name", "borough", "type", "type_group", "phase", "phase_group", "age_low", "age_high",
        "gender", "religion", "admissions", "nursery", "sixth_form", "pupils", "capacity", "fsm_pct",
        "street", "locality", "address3", "town", "postcode", "ward", "lat", "lng",
        "website", "phone", "head", "trust", "inspectorate", "ofsted", "admission", "links", "demand", "results",
    }
    assert set(read(files, "schools.json")["schools"][0]) == {
        "urn", "name", "borough", "phase_group", "type", "postcode", "lat", "lng",
        "ofsted_headline", "ofsted_level", "path",
    }


def test_a_new_internal_field_is_not_published(schools):
    files = api.api_files(payload_for([{**schools[0], "scratch": 1}]), RENTS)
    assert "scratch" not in read(files, "schools/100001.json")


def test_boroughs_group_their_schools(schools):
    files = api.api_files(payload_for(schools), RENTS)
    wandsworth = read(files, "boroughs/wandsworth.json")
    assert wandsworth["name"] == "Wandsworth" and [s["urn"] for s in wandsworth["schools"]] == [100006, 100007]
    counts = {b["slug"]: b["schools"] for b in read(files, "index.json")["boroughs"]}
    assert sum(counts.values()) == 7 and counts["camden"] == 2


def test_the_hash_follows_the_content_and_not_the_build_time(schools):
    def content_hash(payload, rents=RENTS):
        return read(api.api_files(payload, rents), "index.json")["meta"]["content_hash"]

    first = content_hash(payload_for(schools))
    assert content_hash(payload_for(schools, built_at="2026-12-08T05:23:00+00:00")) == first
    assert content_hash(payload_for([{**schools[0], "pupils": 401}, *schools[1:]])) != first
    assert content_hash(payload_for(schools), {**RENTS, "month": "2026-11"}) != first


def test_writing_replaces_what_was_there(tmp_path, schools):
    assert api.write_api(tmp_path, payload_for(schools), RENTS) == len(list((tmp_path / "api" / "v1").rglob("*.json")))
    api.write_api(tmp_path, payload_for(schools[:-1]), RENTS)  # a school closed
    assert not (tmp_path / "api" / "v1" / "schools" / "100007.json").exists()
    assert (tmp_path / "api" / "v1" / "schools" / "100006.json").exists()
    assert not (tmp_path / "api" / "v1.tmp").exists()


def test_a_record_missing_a_published_field_fails_the_build(schools):
    broken = payload_for(schools)
    del broken["schools"][0]["postcode"]
    with pytest.raises(KeyError):
        api.api_files(broken, RENTS)
