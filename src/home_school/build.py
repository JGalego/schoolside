"""`just build`: download the open data and write the static site's data files.

The site is plain files, so everything that needs the big downloads is done here, once:
the London school register joined to Ofsted outcomes and DfE's application figures (with
admissions guidance for each school) becomes `web/data/schools.json`, and the ONS borough rents become `web/data/rents.json`.
The same data is also written as the public API in `web/api/v1/` (see `api.py`) and as a plain page
per school in `web/school/`, with a sitemap (see `pages.py`), and described for language models
in `web/llms.txt` and `web/llms-full.txt` (see `llms.py`).
"""

from __future__ import annotations

import argparse
import asyncio
import json
import logging
from datetime import datetime, timezone
from pathlib import Path

import httpx

from .admissions import admissions_info
from .api import API_DIR, write_api
from .config import (
    DATA_DIR,
    GIAS_SCHOOL_URL,
    NO_PROFILE_TYPES,
    OFSTED_DATASET_PAGE,
    PERFORMANCE_URL,
    PROFILE_URL,
    SITE_URL,
    USER_AGENT,
    WEB_DIR,
)
from .datasets import Datasets
from .demand import Demand
from .llms import write_llms
from .pages import PAGES_DIR, write_pages
from .rents import Rents
from .results import Results

SCHOOLS_JSON = "schools.json"
RENTS_JSON = "rents.json"


def school_record(
    school: dict, ofsted_summary: dict | None, demand: list[dict] | None = None, results: dict | None = None
) -> dict:
    """Everything the page shows about one school."""
    urn = school["urn"]
    has_profile = school.get("type") not in NO_PROFILE_TYPES
    return {
        **school,
        "ofsted": ofsted_summary,
        "admission": admissions_info(school),
        "demand": demand,  # applications and offers for each intake, where DfE publishes them
        "results": results,  # exam results by key stage, for mainstream state schools
        "links": {
            "gias": GIAS_SCHOOL_URL.format(urn=urn),
            "performance": PERFORMANCE_URL.format(urn=urn),
            "profile": PROFILE_URL.format(urn=urn) if has_profile else None,
        },
    }


def schools_payload(
    data: Datasets, built_at: datetime | None = None, demand: Demand | None = None, results: Results | None = None
) -> dict:
    built_at = built_at or datetime.now(timezone.utc)
    demand = demand or Demand(DATA_DIR, None)
    results = results or Results(DATA_DIR, None)
    records = [
        school_record(s, data.summaries.get(urn), demand.for_school(urn), results.for_school(s))
        for urn, s in sorted(data.schools.items())
    ]
    return {
        "meta": {
            "built_at": built_at.isoformat(timespec="seconds"),
            "schools": len(records),
            "gias_date": data.gias_date,
            "ofsted_as_at": data.ofsted_as_at,
            "ofsted_source": OFSTED_DATASET_PAGE,
            "demand": demand.meta(),
            "results": results.meta(records),
            "warnings": [*data.warnings, *([demand.message] if demand.message else []), *results.messages],
        },
        "schools": records,
    }


def write_json(path: Path, payload: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(payload, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
    tmp.replace(path)


async def build(data_dir: Path = DATA_DIR, web_dir: Path = WEB_DIR, *, force: bool = False) -> dict:
    async with httpx.AsyncClient(
        headers={"User-Agent": USER_AGENT}, timeout=httpx.Timeout(60, connect=20), follow_redirects=True
    ) as client:
        data = Datasets(data_dir, client)
        await data.load(force=force)
        rents = Rents(data_dir, client)
        await rents.load(force=force)
        demand = Demand(data_dir, client)
        await demand.load(set(data.schools), force=force)
        results = Results(data_dir, client)
        await results.load(set(data.schools), force=force)

    payload = schools_payload(data, demand=demand, results=results)
    write_json(web_dir / "data" / SCHOOLS_JSON, payload)
    # Rent figures are a nice-to-have: if ONS could not be reached the page says so.
    write_json(web_dir / "data" / RENTS_JSON, rents.payload())
    api_count = write_api(web_dir, payload, rents.payload())
    page_count = write_pages(web_dir, payload, rents.payload(), SITE_URL)
    write_llms(web_dir, payload, rents.payload(), SITE_URL)  # llms.txt and llms-full.txt
    return {"meta": payload["meta"], "rents": rents.payload(), "api_files": api_count, "pages": page_count}


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--force", action="store_true", help="download everything again, ignoring cached files")
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    logging.getLogger("httpx").setLevel(logging.WARNING)

    result = asyncio.run(build(force=args.force))
    meta, rents = result["meta"], result["rents"]
    print(f"{meta['schools']} London schools (register of {meta['gias_date']}); Ofsted outcomes as at {meta['ofsted_as_at']}.")
    for w in meta["warnings"]:
        print(f"Warning: {w}")
    if meta["demand"]:
        print(f"Applications and offers for September {meta['demand']['year']} entry (DfE).")
    for stage, what in (("ks2", "End-of-primary"), ("ks4", "GCSE")):
        found = (meta["results"] or {}).get(stage)
        if found:
            print(f"{what} results of {found['year']} for {found['schools']} schools (DfE{', provisional' if found['provisional'] else ''}).")
    if rents.get("state") == "ready":
        print(f"Borough rents for {rents['month']} (ONS Price Index of Private Rents).")
    else:
        print(f"Warning: {rents.get('message')}")
    print(f"Wrote {WEB_DIR / 'data'}")
    print(f"Wrote {result['api_files']} API files to {WEB_DIR / API_DIR}")
    print(f"Wrote {result['pages']} school pages to {WEB_DIR / PAGES_DIR}, with a sitemap")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
