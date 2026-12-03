import re

from home_school import build, llms
from home_school.datasets import Datasets

SITE = "https://example.test/"
RENTS = {"state": "ready", "month": "2026-10", "boroughs": {}}


def payload_for(schools, built_at="2026-12-01T10:00:00+00:00"):
    data = Datasets(None, None)
    data.gias_date, data.ofsted_as_at = "2026-11-30", "31 October 2026"
    data.load_records(schools, {})
    payload = build.schools_payload(data)
    payload["meta"]["built_at"] = built_at
    payload["meta"]["demand"] = {"year": 2026}
    payload["meta"]["results"] = {"ks2": {"year": 2025, "provisional": False}, "ks4": {"year": 2026, "provisional": True}}
    return payload


def links(text):
    return re.findall(r"\[([^\]]+)\]\(([^)\s]+)\)", text)


def test_llms_txt_follows_the_format_and_points_at_the_pages_and_api(schools):
    text = llms.llms_text(payload_for(schools), RENTS, SITE)
    lines = text.splitlines()
    assert lines[0] == "# Schoolside"
    assert lines[2].startswith(f"> Schoolside is for house-hunting around London's schools. For each of the {len(schools)} schools")
    assert [line for line in lines if line.startswith("## ")] == ["## Pages", "## API", "## Boroughs", "## Optional"]
    assert (
        "Data: school register of 30 November 2026; Ofsted outcomes as at 31 October 2026; applications and offers "
        "for September 2026 entry; end-of-primary results of 2025; GCSE results of 2026 (provisional); "
        "borough rents for October 2026."
    ) in text
    found = dict((url, label) for label, url in links(text))
    assert found[f"{SITE}school/"] == "Schools by borough" and found[f"{SITE}map/"] == "The map"
    assert f"{SITE}api/v1/index.json" in found and f"{SITE}api/v1/schools.json" in found
    assert found[f"{SITE}school/borough/wandsworth/"] == "Wandsworth" and f"{SITE}api/v1/boroughs/wandsworth.json" in found
    assert found[f"{SITE}llms-full.txt"] == "Every school"
    assert "## Schools in" not in text and "\n\n\n" not in text and text.endswith("\n")


def test_llms_full_txt_adds_a_line_for_every_school_under_its_borough(schools):
    payload = payload_for(schools)
    text = llms.llms_text(payload, RENTS, SITE, full=True)
    assert text.startswith(llms.llms_text(payload, RENTS, SITE).split("## Optional")[0])  # the short file comes first
    for s in payload["schools"]:
        assert f"- [{s['name']}]({SITE}school/{s['urn']}/): {llms.description(s)} Postcode {s['postcode']}." in text
    camden = text.split("## Schools in Camden\n")[1].split("\n## ")[0]
    assert all(s["name"] in camden for s in payload["schools"] if s["la"] == "Camden")
    assert f"{SITE}llms-full.txt" not in text  # it does not point at itself


def test_the_files_do_not_change_with_the_build_time_alone(schools, tmp_path):
    first, second = tmp_path / "a", tmp_path / "b"
    first.mkdir(), second.mkdir()
    llms.write_llms(first, payload_for(schools), RENTS, SITE)
    llms.write_llms(second, payload_for(schools, built_at="2026-12-08T05:23:00+00:00"), RENTS, SITE)
    for name in (llms.LLMS, llms.LLMS_FULL):
        assert (first / name).read_bytes() == (second / name).read_bytes()
    assert sorted(p.name for p in first.iterdir()) == [llms.LLMS_FULL, llms.LLMS]


def test_brackets_in_a_name_do_not_break_the_link(schools):
    payload = payload_for(schools)
    payload["schools"][0]["name"] = "St Mary's [Junior] School"
    line = llms.school_line(payload["schools"][0], SITE)
    assert line.startswith("- [St Mary's (Junior) School](")
