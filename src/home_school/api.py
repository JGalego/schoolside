"""The public read-only API: static JSON files under `web/api/v1/`.

`web/data/` is the app's own format and may change with the app. These files are for other
people's code, so their fields are listed here and only ever gain new ones within a version.

Only `index.json` carries the build time. It also carries a hash of all the other files, so
that comparing it with the live copy tells whether any of them changed (see
`scripts/site_changed.py`, which would otherwise have to download thousands of them).
"""

from __future__ import annotations

import hashlib
import json
import shutil
from pathlib import Path

from .admissions import council_slug
from .config import DEMAND_PAGE, GIAS_PAGE, KS2_PAGE, KS4_PAGE, ONS_BASE, PIPR_LANDING

API_DIR = Path("api") / "v1"
INDEX_JSON = "index.json"

# The fields of one school in v1. `borough` is the app's `la`.
SCHOOL_FIELDS = (
    "urn", "name", "borough", "type", "type_group", "phase", "phase_group", "age_low", "age_high",
    "gender", "religion", "admissions", "nursery", "sixth_form", "pupils", "capacity", "fsm_pct",
    "street", "locality", "address3", "town", "postcode", "ward", "lat", "lng",
    "website", "phone", "head", "trust", "inspectorate", "ofsted", "admission", "links", "demand", "results",
)
# The fields of one school in the lists (all schools, and a borough's schools).
SUMMARY_FIELDS = ("urn", "name", "borough", "phase_group", "type", "postcode", "lat", "lng")

LICENCE = {
    "name": "Open Government Licence v3.0",
    "url": "https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/",
}
ATTRIBUTION = [
    "Contains public sector information licensed under the Open Government Licence v3.0.",
    "Contains OS data © Crown copyright and database right.",
]


def school_resource(record: dict) -> dict:
    """One school in full, from a record of the app's data file."""
    source = {**record, "borough": record.get("la")}
    return {field: source[field] for field in SCHOOL_FIELDS}


def school_summary(school: dict) -> dict:
    """One school as it appears in lists, with where to find the rest."""
    ofsted = school.get("ofsted") or {}
    return {
        **{field: school[field] for field in SUMMARY_FIELDS},
        "ofsted_headline": ofsted.get("headline"),
        "ofsted_level": ofsted.get("level"),
        "path": f"schools/{school['urn']}.json",
    }


def _encode(payload: dict) -> bytes:
    return json.dumps(payload, separators=(",", ":"), ensure_ascii=False).encode("utf-8")


def api_files(payload: dict, rents: dict) -> dict[str, bytes]:
    """Every file of the API, keyed by its path under `api/v1/`.

    `payload` is the contents of `data/schools.json` and `rents` that of `data/rents.json`.
    """
    schools = [school_resource(record) for record in payload["schools"]]
    summaries = [school_summary(s) for s in schools]

    files = {f"schools/{s['urn']}.json": _encode(s) for s in schools}
    files["schools.json"] = _encode({"schools": summaries})
    files["rents.json"] = _encode(rents)

    boroughs = []
    for name in sorted({s["borough"] for s in schools if s["borough"]}):
        slug = council_slug(name)
        members = [s for s in summaries if s["borough"] == name]
        path = f"boroughs/{slug}.json"
        files[path] = _encode({"name": name, "slug": slug, "schools": members})
        boroughs.append({"name": name, "slug": slug, "schools": len(members), "path": path})

    digest = hashlib.sha256()
    for path in sorted(files):
        digest.update(path.encode() + b"\0" + files[path] + b"\0")

    meta = payload["meta"]
    files[INDEX_JSON] = _encode({
        "version": "v1",
        "meta": {
            "built_at": meta["built_at"],
            "schools": len(schools),
            "gias_date": meta["gias_date"],
            "ofsted_as_at": meta["ofsted_as_at"],
            "rents_month": rents.get("month"),
            "demand_year": (meta.get("demand") or {}).get("year"),
            "results_years": {stage: found["year"] for stage, found in (meta.get("results") or {}).items()},
            "warnings": meta["warnings"],
            "content_hash": f"sha256:{digest.hexdigest()}",
        },
        # Paths are relative to this file; {urn} and {slug} stand for a school and a borough.
        "endpoints": {
            "schools": "schools.json",
            "school": "schools/{urn}.json",
            "borough": "boroughs/{slug}.json",
            "rents": "rents.json",
        },
        "boroughs": boroughs,
        "licence": LICENCE,
        "attribution": ATTRIBUTION,
        "sources": {
            "schools": GIAS_PAGE,
            "ofsted": meta["ofsted_source"],
            "applications": DEMAND_PAGE,
            "results_primary": KS2_PAGE,
            "results_gcse": KS4_PAGE,
            "rents": f"{ONS_BASE}{PIPR_LANDING}",
        },
    })
    return files


def write_api(web_dir: Path, payload: dict, rents: dict) -> int:
    """Replace `web_dir/api/v1/` with the files for this build; returns how many there are."""
    files = api_files(payload, rents)
    out = web_dir / API_DIR
    tmp = out.with_name(f"{out.name}.tmp")
    shutil.rmtree(tmp, ignore_errors=True)
    for path, body in files.items():
        dest = tmp / path
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(body)
    # Starting from empty means a school that has closed does not linger.
    shutil.rmtree(out, ignore_errors=True)
    tmp.replace(out)
    return len(files)
