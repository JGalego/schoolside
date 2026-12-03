"""The site described for language models, following https://llmstxt.org:

    web/llms.txt        what Schoolside is and where its pages and data are, as links
    web/llms-full.txt   the same, then a line for every school, borough by borough, so that a
                        model that reads one file can answer questions about London's schools

A school's line is the summary its page gives search engines and link previews
(`pages.description`). Nothing here depends on when the files were built, so they change only
when the data does, and scripts/site_changed.py compares them with the live copies.
"""

from __future__ import annotations

import json
from datetime import date
from pathlib import Path

from .admissions import council_slug
from .api import API_DIR, LICENCE
from .pages import PAGES_DIR, description

LLMS = "llms.txt"
LLMS_FULL = "llms-full.txt"
SOURCE_CODE = "https://github.com/JGalego/schoolside"


def _day(iso: str | None) -> str:
    if not iso:
        return ""
    day = date.fromisoformat(iso)
    return f"{day.day} {day:%B %Y}"


def _month(year_month: str | None) -> str:
    return f"{date.fromisoformat(year_month + '-01'):%B %Y}" if year_month else ""


def _link_text(text: str) -> str:
    return text.replace("[", "(").replace("]", ")")


def data_dates(meta: dict, rents: dict) -> str:
    """How recent each source is, in one sentence."""
    parts = []
    if meta.get("gias_date"):
        parts.append(f"school register of {_day(meta['gias_date'])}")
    if meta.get("ofsted_as_at"):
        parts.append(f"Ofsted outcomes as at {meta['ofsted_as_at']}")
    if (meta.get("demand") or {}).get("year"):
        parts.append(f"applications and offers for September {meta['demand']['year']} entry")
    results = meta.get("results") or {}
    for stage, what in (("ks2", "end-of-primary results"), ("ks4", "GCSE results")):
        if stage in results:
            parts.append(f"{what} of {results[stage]['year']}{' (provisional)' if results[stage].get('provisional') else ''}")
    if rents.get("state") == "ready" and rents.get("month"):
        parts.append(f"borough rents for {_month(rents['month'])}")
    return "; ".join(parts)


def boroughs_of(schools: list[dict]) -> list[tuple[str, str, list[dict]]]:
    """(name, slug, schools in name order) for each borough, in name order."""
    by_borough: dict[str, list[dict]] = {}
    for s in schools:
        if s.get("la"):
            by_borough.setdefault(s["la"], []).append(s)
    return [
        (name, council_slug(name), sorted(by_borough[name], key=lambda s: (s["name"], s["urn"])))
        for name in sorted(by_borough)
    ]


def school_line(s: dict, site: str) -> str:
    postcode = f" Postcode {s['postcode']}." if s.get("postcode") else ""
    return f"- [{_link_text(s['name'])}]({site}{PAGES_DIR}/{s['urn']}/): {description(s)}{postcode}"


def llms_text(payload: dict, rents: dict, site: str, *, full: bool = False) -> str:
    """llms.txt, or with `full` llms-full.txt. `site` is the site's address, ending in a slash."""
    meta, schools = payload["meta"], payload["schools"]
    boroughs = boroughs_of(schools)
    api = f"{site}{API_DIR.as_posix()}/"
    lines = [
        "# Schoolside",
        "",
        f"> Schoolside is for house-hunting around London's schools. For each of the {len(schools):,} schools in "
        f"London's {len(boroughs)} boroughs it gives the Ofsted outcomes, exam results, how sought-after the school is, "
        "who sets its admissions, and the rents and sold prices nearby. All of it comes from open government data.",
        "",
        f"Data: {data_dates(meta, rents)}." if data_dates(meta, rents) else "",
        "",
        "Schoolside is not run by or for any school, council or government body: anything that matters should be "
        "checked with the school or the council. It has no catchment maps, on purpose. England has no national "
        "catchment data, and many London schools admit by distance, with a cut-off that changes every year, so each "
        "school's page says who sets its admissions and links to its council's application page instead.",
        "",
        f"Each school has a page at {site}{PAGES_DIR}/{{urn}}/ and a JSON record at {api}schools/{{urn}}.json, where "
        "{urn} is its unique reference number from the Department for Education. The data may be reused under the "
        f"{LICENCE['name']} ({LICENCE['url']}), with the attribution given in the API's index.",
        "",
        "## Pages",
        "",
        f"- [Schools by borough]({site}{PAGES_DIR}/): every London borough, and a page for each of its schools",
        f"- [The map]({site}map/): the app, which needs JavaScript: a shortlist of schools on a map, compared side "
        "by side, with the commute from home to school to work and homes for sale or to rent nearby",
        "",
        "## API",
        "",
        "Read-only JSON files: no key is needed and any website may fetch them from the browser. Query strings are "
        "ignored, so filter after fetching.",
        "",
        f"- [Index]({api}index.json): how recent each source is, every borough with its slug, the licence and attribution",
        f"- [All schools]({api}schools.json): every school in brief, with its Ofsted headline and the path of its full record",
        f"- [Rents]({api}rents.json): ONS average monthly rents for London and each borough, by number of bedrooms",
        "",
        "## Boroughs",
        "",
        *(
            f"- [{name}]({site}{PAGES_DIR}/borough/{slug}/): {len(members):,} schools ([JSON]({api}boroughs/{slug}.json))"
            for name, slug, members in boroughs
        ),
    ]
    if full:
        for name, _slug, members in boroughs:
            lines += ["", f"## Schools in {name}", "", *(school_line(s, site) for s in members)]
    lines += ["", "## Optional", ""]
    if not full:
        lines.append(f"- [Every school]({site}{LLMS_FULL}): this file followed by a line for every school, borough by borough")
    lines += [
        f"- [Sitemap]({site}sitemap.xml): every page on the site",
        f"- [Source code]({SOURCE_CODE}): how the data is downloaded and joined",
    ]
    text = "\n".join(lines)
    while "\n\n\n" in text:  # where a line was left out
        text = text.replace("\n\n\n", "\n\n")
    return text + "\n"


def write_llms(web_dir: Path, payload: dict, rents: dict, site: str) -> None:
    for name, full in ((LLMS, False), (LLMS_FULL, True)):
        path = web_dir / name
        tmp = path.with_suffix(".tmp")
        tmp.write_text(llms_text(payload, rents, site, full=full), encoding="utf-8")
        tmp.replace(path)


def main() -> int:
    """Rewrite both files from the data already built, without downloading anything."""
    from .config import SITE_URL, WEB_DIR

    payload = json.loads((WEB_DIR / "data" / "schools.json").read_text(encoding="utf-8"))
    rents = json.loads((WEB_DIR / "data" / "rents.json").read_text(encoding="utf-8"))
    write_llms(WEB_DIR, payload, rents, SITE_URL)
    print(f"Wrote {WEB_DIR / LLMS} and {WEB_DIR / LLMS_FULL}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
