"""A plain page for every school, so that it can be found by name and its link previews well.

The app is one page that draws everything with JavaScript, which search engines and link
previews see little of. The build therefore also writes, from the same data:

    web/school/{urn}/index.html            one school
    web/school/borough/{slug}/index.html   a borough's schools
    web/school/index.html                  the boroughs
    web/sitemap.xml                        all of the above and the app
    web/school/content.json                a hash of them, for scripts/site_changed.py

Nothing in them depends on when they were built, so they change only when the data does.
Their style sheet, web/school.css, is committed.
"""

from __future__ import annotations

import hashlib
import heapq
import json
import math
import shutil
from datetime import date
from html import escape
from pathlib import Path

from .admissions import council_slug

PAGES_DIR = "school"
MANIFEST = "content.json"
SITEMAP = "sitemap.xml"
PREVIEW_IMAGE = "preview.png"
WELCOME_PAGE = "welcome.html"  # the front page for first-time visitors, written by hand
NEARBY = 5
# Shown only if web/counter.js has been given a counter's address, which it then reveals.
COUNTER_NOTE = 'Visits are counted with <a href="https://www.goatcounter.com">GoatCounter</a>, which sets no cookies.'
INTAKES = {"R": "Reception", "7": "Year 7"}
KM_PER_DEGREE = 111.32


def _text(value) -> str:
    return escape(str(value), quote=True)


def _day(iso: str | None) -> str:
    if not iso:
        return ""
    d = date.fromisoformat(iso[:10])
    return f"{d.day} {d:%B %Y}"


def _month(iso: str | None) -> str:
    return f"{date.fromisoformat(iso[:10]):%B %Y}" if iso else ""


def _number(value) -> str:
    return f"{value:,}"


def _figure(value) -> str:
    return f"{value:g}"


def _link(url: str | None, label: str) -> str:
    """A link, if the address is a web address; anything else from a data file is left out."""
    if not url or not url.lower().startswith(("http://", "https://")):
        return ""
    return f'<a href="{_text(url)}" rel="noopener nofollow">{_text(label)}</a>'


def _ages(s: dict) -> str:
    low, high = s.get("age_low"), s.get("age_high")
    return f"ages {low}–{high}" if low is not None and high is not None else ""


def _address(s: dict) -> str:
    return ", ".join(str(s[k]) for k in ("street", "locality", "address3", "town", "postcode") if s.get(k))


def _kind_of_school(s: dict) -> str:
    phase = s.get("phase_group")
    names = {
        "Primary": "Primary school", "Secondary": "Secondary school", "Nursery": "Nursery school",
        "All-through": "All-through school", "16 plus": "College or sixth form", "Special / AP": "Special or alternative school",
    }
    return names.get(phase, "School")


def _outcome(s: dict) -> str:
    o = s.get("ofsted") or {}
    if o.get("headline"):
        when = _month(o.get("headline_date"))
        return f"Ofsted: {o['headline']}{f' ({when})' if when else ''}"
    return "Inspected by ISI" if o.get("inspectorate") == "ISI" else ""


def description(s: dict) -> str:
    """The sentence or two that a search result or a link preview shows under the school's name."""
    first = ", ".join(p for p in (f"{_kind_of_school(s)} in {s['la']}" if s.get("la") else _kind_of_school(s), _ages(s)) if p)
    parts = [first, _outcome(s)]
    results = s.get("results") or {}
    if "ks2" in results:
        parts.append(f"{results['ks2']['expected']:g}% at the expected standard ({results['ks2']['year']})")
    if "ks4" in results:
        parts.append(f"Attainment 8 of {results['ks4']['attainment8']:g} ({results['ks4']['year']})")
    for d in s.get("demand") or []:
        if d.get("places_offered"):
            parts.append(f"{d['first_preferences'] / d['places_offered']:.1f} first choices per {INTAKES.get(d['entry'], 'Year ' + d['entry'])} place")
    return ". ".join(p for p in parts if p) + "."


def _head(*, title: str, summary: str, url: str, site: str, root: str) -> str:
    """The top of a page. `root` is the way from the page back to the site's own folder."""
    return f"""<!doctype html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{_text(title)}</title>
<meta name="description" content="{_text(summary)}">
<link rel="canonical" href="{_text(url)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Schoolside">
<meta property="og:title" content="{_text(title)}">
<meta property="og:description" content="{_text(summary)}">
<meta property="og:url" content="{_text(url)}">
<meta property="og:image" content="{_text(site + PREVIEW_IMAGE)}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#1f3a5f">
<link rel="icon" href="{root}favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="{root}school.css">
</head>
<body>
<header><a class="brand" href="{root}"><img src="{root}favicon.svg" alt="" width="28" height="28">Schoolside</a><a href="{root}{PAGES_DIR}/">All schools by borough</a></header>
<main>
"""


def _foot(meta: dict, root: str) -> str:
    return f"""</main>
<footer>
<p>School details: DfE Get Information about Schools (register of {_text(_day(meta.get('gias_date')) or meta.get('gias_date'))}). Inspections: Ofsted, as at {_text(meta.get('ofsted_as_at'))}. Exam results and applications: DfE. Rents: ONS Price Index of Private Rents.</p>
<p>Contains public sector information licensed under the <a href="https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/">Open Government Licence v3.0</a>. Schoolside is not run by or for any school, council or government body: check anything that matters with the school or the council.</p>
<p data-counter-note hidden>{COUNTER_NOTE}</p>
</footer>
<script type="module" src="{root}counter.js"></script>
</body>
</html>
"""


def _section(title: str, body: str) -> str:
    return f"<section>\n<h2>{_text(title)}</h2>\n{body}\n</section>\n" if body else ""


def _rows(pairs) -> str:
    cells = "".join(f"<tr><th>{_text(label)}</th><td>{_text(value)}</td></tr>" for label, value in pairs if value not in (None, ""))
    return f"<table>{cells}</table>" if cells else ""


def _inspection(s: dict) -> str:
    o = s.get("ofsted") or {}
    report = _link(o.get("report_url"), "Independent Schools Inspectorate" if o.get("inspectorate") == "ISI" else "Reports on Ofsted's website")
    if not o.get("available"):
        note = f"<p>{_text(o['note'])}</p>" if o.get("note") else ""
        return note + (f"<p>{report}</p>" if report else "")
    out = []
    if o.get("headline"):
        when = _day(o.get("headline_date"))
        out.append(f'<p class="headline"><strong>{_text(o["headline"])}</strong>{f" · inspected {_text(when)}" if when else ""}</p>')
    if o.get("since"):
        out.append(f"<p>Ungraded inspection, {_text(_month(o['since']['date']))}: {_text(o['since']['outcome'])}</p>")
    if o.get("concern"):
        out.append(f"<p><strong>Category of concern: {_text(o['concern'])}</strong></p>")
    for inspection in o.get("inspections") or []:
        pairs = []
        if inspection.get("kind") == "graded":
            pairs.append(("Overall effectiveness", inspection.get("overall")))
        pairs += [(a["name"], a["grade"]) for a in inspection.get("areas") or []]
        pairs.append(("Safeguarding", inspection.get("safeguarding")))
        if inspection.get("kind") == "ungraded":
            pairs.append(("Outcome", inspection.get("outcome")))
        out.append(f"<h3>{_text(inspection['title'])}, {_text(_day(inspection.get('date')))}</h3>{_rows(pairs)}")
    if report:
        out.append(f"<p>{report}</p>")
    return "".join(out)


def _results(s: dict, about: dict) -> str:
    results = s.get("results") or {}
    out = []
    if "ks2" in results:
        r, median = results["ks2"], (about.get("ks2") or {}).get("median") or {}
        out.append(f"<h3>End of primary (key stage 2), {r['year']}</h3>")
        out.append(_rows([
            ("Expected standard in reading, writing and maths", f"{r['expected']:g}%"),
            ("Higher standard", f"{r['higher']:g}%" if r.get("higher") is not None else None),
            ("Average reading score", r.get("reading")),
            ("Average maths score", r.get("maths")),
            ("London's middle state primary, expected standard", f"{median['expected']:g}%" if median.get("expected") is not None else None),
        ]))
    if "ks4" in results:
        found = about.get("ks4") or {}
        r, median = results["ks4"], found.get("median") or {}
        progress = r.get("progress8")
        out.append(f"<h3>GCSEs (key stage 4), {r['year']}{', provisional' if found.get('provisional') else ''}</h3>")
        out.append(_rows([
            ("Attainment 8", _figure(r["attainment8"])),
            ("Grade 5 or above in English and maths", f"{r['grade5']:g}%"),
            (f"Progress 8 ({progress['year']})" if progress else "Progress 8", f"{progress['score']:+.2f}" if progress else None),
            ("London's middle state secondary, Attainment 8", _figure(median["attainment8"]) if median.get("attainment8") is not None else None),
        ]))
    if out:
        out.append('<p class="note">Results say as much about who goes to a school as about how it teaches, and in a small year group a few pupils move the figures a lot.</p>')
    return "".join(out)


def _demand(s: dict) -> str:
    out = []
    for d in s.get("demand") or []:
        places = d.get("places_offered")
        out.append(f"<h3>{_text(INTAKES.get(d['entry'], 'Year ' + d['entry']))}, September {d['year']}</h3>")
        out.append(_rows([
            ("Families who put it first", _number(d["first_preferences"])),
            ("Applications naming it", _number(d["all_preferences"])),
            ("Places offered", _number(places) if places is not None else None),
            ("First choices per place", f"{d['first_preferences'] / places:.1f}" if places else None),
        ]))
    if out:
        out.append('<p class="note">These show how sought-after a school was on national offer day, not your own chances: those depend on its admission rules.</p>')
    return "".join(out)


def _admissions(s: dict) -> str:
    a = s.get("admission") or {}
    if not a.get("summary"):
        return ""
    points = "".join(f"<li>{_text(p)}</li>" for p in a.get("points") or [])
    apply = " · ".join(filter(None, (_link(x.get("url"), x.get("label", "Apply")) for x in a.get("apply") or [])))
    return f"<p>{_text(a['summary'])}</p>{f'<ul>{points}</ul>' if points else ''}{f'<p>{apply}</p>' if apply else ''}"


def _rents(s: dict, rents: dict) -> str:
    area = (rents.get("boroughs") or {}).get(s.get("la")) if rents.get("state") == "ready" else None
    if not area or area.get("all") is None:
        return ""
    beds = area.get("beds") or {}
    pairs = [("All homes", f"£{area['all']:,} a month")]
    pairs += [(label, f"£{beds[key]:,} a month") for key, label in (("1", "One bedroom"), ("2", "Two bedrooms"), ("3", "Three bedrooms"), ("4", "Four or more")) if beds.get(key)]
    month = _month(f"{rents['month']}-01") if rents.get("month") else ""
    return f'<p>Average private rents across {_text(s["la"])}{f", {_text(month)}" if month else ""} (the whole borough, not just near the school):</p>{_rows(pairs)}'


def nearest_neighbours(schools: list[dict], count: int = NEARBY) -> dict[int, list[tuple[float, dict]]]:
    """For each school with a location, the nearest others of the same phase: `[(miles, school)]`."""
    found: dict[int, list[tuple[float, dict]]] = {}
    for phase in {s.get("phase_group") for s in schools}:
        group = [s for s in schools if s.get("phase_group") == phase and s.get("lat") is not None]
        if not group:
            continue
        # Flat-earth distances in kilometres: across London the error is far below what is shown.
        east = KM_PER_DEGREE * math.cos(math.radians(sum(s["lat"] for s in group) / len(group)))
        spots = [(s["lng"] * east, s["lat"] * KM_PER_DEGREE, s) for s in group]
        for x, y, school in spots:
            near = heapq.nsmallest(
                count, (((x - ox) ** 2 + (y - oy) ** 2, other["urn"], other) for ox, oy, other in spots if other is not school)
            )
            found[school["urn"]] = [(math.sqrt(d) / 1.609344, other) for d, _, other in near]
    return found


def school_page(s: dict, *, meta: dict, rents: dict, nearby: list, site: str) -> str:
    root = "../../"
    where = f" · {s['la']}" if s.get("la") else ""
    facts = [_kind_of_school(s), _ages(s), s.get("gender") if s.get("gender") != "Mixed" else "Mixed", s.get("religion") if s.get("religion") not in (None, "None", "Does not apply") else None]
    size = [
        s.get("type"),
        f"{s['pupils']:,} pupils" if s.get("pupils") else None,
        f"{s['capacity']:,} places" if s.get("capacity") else None,
        f"{s['fsm_pct']:g}% free school meals" if s.get("fsm_pct") is not None else None,
    ]
    links = s.get("links") or {}
    elsewhere = " · ".join(filter(None, (
        _link(s.get("website"), "School website"),
        _link(links.get("profile"), "DfE school profile"),
        _link(links.get("performance"), "DfE performance tables"),
        _link(links.get("gias"), "DfE record"),
    )))
    isi = (s.get("ofsted") or {}).get("inspectorate") == "ISI"
    neighbours = "".join(
        f'<li><a href="../{other["urn"]}/">{_text(other["name"])}</a> <span>{miles:.1f} miles{f" · {_text(_outcome(other))}" if _outcome(other) else ""}</span></li>'
        for miles, other in nearby
    )
    borough = f'<p><a href="../borough/{council_slug(s["la"])}/">Every school in {_text(s["la"])}</a></p>' if s.get("la") else ""
    body = [
        f"<h1>{_text(s['name'])}</h1>",
        f"<p>{_text(_address(s))}</p>",
        f"<p>{_text(' · '.join(p for p in facts if p))}{_text(where)}</p>",
        f'<p class="note">{_text(" · ".join(p for p in size if p))}</p>',
        f'<p><a class="cta" href="{root}#school-{s["urn"]}">See it on the map, with your commute and the homes nearby</a></p>',
        _section("Inspection" if isi else "Ofsted", _inspection(s)),
        _section("Exam results", _results(s, meta.get("results") or {})),
        _section("How sought-after", _demand(s)),
        _section("Admissions", _admissions(s)),
        _section("Renting in the borough", _rents(s, rents)),
        _section("Elsewhere", f"<p>{elsewhere}</p>" if elsewhere else ""),
        _section("Nearby schools of the same phase", (f'<ul class="schools">{neighbours}</ul>' if neighbours else "") + borough),
    ]
    title = f"{s['name']}{f', {s['la']}' if s.get('la') else ''} · Schoolside"
    return _head(title=title, summary=description(s), url=f"{site}{PAGES_DIR}/{s['urn']}/", site=site, root=root) + "\n".join(b for b in body if b) + "\n" + _foot(meta, root)


def borough_page(name: str, schools: list[dict], *, meta: dict, site: str) -> str:
    slug = council_slug(name)
    groups = []
    for phase in ("Primary", "Secondary", "All-through", "Nursery", "16 plus", "Special / AP", None):
        members = sorted((s for s in schools if (s.get("phase_group") == phase if phase else s.get("phase_group") not in ("Primary", "Secondary", "All-through", "Nursery", "16 plus", "Special / AP"))), key=lambda s: s["name"])
        if members:
            items = "".join(f'<li><a href="../../{s["urn"]}/">{_text(s["name"])}</a> <span>{_text(" · ".join(p for p in (_ages(s), _outcome(s)) if p))}</span></li>' for s in members)
            groups.append(_section(phase or "Other", f'<ul class="schools">{items}</ul>'))
    summary = f"All {len(schools)} schools in {name}, with their Ofsted outcomes, exam results, how sought-after they are and the rents around them."
    head = _head(title=f"Schools in {name} · Schoolside", summary=summary, url=f"{site}{PAGES_DIR}/borough/{slug}/", site=site, root="../../../")
    return f"{head}<h1>Schools in {_text(name)}</h1>\n<p>{_text(summary)}</p>\n{''.join(groups)}{_foot(meta, '../../../')}"


def index_page(boroughs: dict[str, list[dict]], *, meta: dict, site: str) -> str:
    items = "".join(f'<li><a href="borough/{council_slug(name)}/">{_text(name)}</a> <span>{len(members)} schools</span></li>' for name, members in sorted(boroughs.items()))
    summary = "Every school in London, borough by borough: Ofsted outcomes, exam results, how sought-after each is and the rents around it."
    head = _head(title="London schools by borough · Schoolside", summary=summary, url=f"{site}{PAGES_DIR}/", site=site, root="../")
    return f'{head}<h1>London schools by borough</h1>\n<p>{_text(summary)}</p>\n<ul class="schools">{items}</ul>\n{_foot(meta, '../')}'


def sitemap(urls: list[str]) -> str:
    entries = "".join(f"<url><loc>{_text(url)}</loc></url>\n" for url in urls)
    return f'<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n{entries}</urlset>\n'


def page_files(payload: dict, rents: dict, site: str) -> dict[str, str]:
    """Every generated page, keyed by its path under `web/`. `site` is the site's own address."""
    site = site.rstrip("/") + "/"
    meta, schools = payload["meta"], payload["schools"]
    boroughs: dict[str, list[dict]] = {}
    for s in schools:
        if s.get("la"):
            boroughs.setdefault(s["la"], []).append(s)
    nearby = nearest_neighbours(schools)

    files = {f"{PAGES_DIR}/index.html": index_page(boroughs, meta=meta, site=site)}
    for name, members in boroughs.items():
        files[f"{PAGES_DIR}/borough/{council_slug(name)}/index.html"] = borough_page(name, members, meta=meta, site=site)
    for s in schools:
        files[f"{PAGES_DIR}/{s['urn']}/index.html"] = school_page(s, meta=meta, rents=rents, nearby=nearby.get(s["urn"], []), site=site)
    urls = [site, site + WELCOME_PAGE] + [site + path.removesuffix("index.html") for path in sorted(files)]
    files[SITEMAP] = sitemap(urls)

    digest = hashlib.sha256()
    for path in sorted(files):
        digest.update(path.encode() + b"\0" + files[path].encode() + b"\0")
    files[f"{PAGES_DIR}/{MANIFEST}"] = json.dumps({"pages": len(schools), "content_hash": f"sha256:{digest.hexdigest()}"}) + "\n"
    return files


def write_pages(web_dir: Path, payload: dict, rents: dict, site: str) -> int:
    """Replace `web_dir/school/` and the sitemap with this build's; returns how many school pages."""
    files = page_files(payload, rents, site)
    out = web_dir / PAGES_DIR
    tmp = web_dir / f"{PAGES_DIR}.tmp"
    shutil.rmtree(tmp, ignore_errors=True)
    for path, body in files.items():
        dest = tmp / path.removeprefix(f"{PAGES_DIR}/") if path.startswith(f"{PAGES_DIR}/") else web_dir / path
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_text(body, encoding="utf-8")
    # Starting from empty means a school that has closed does not linger.
    shutil.rmtree(out, ignore_errors=True)
    tmp.replace(out)
    return len(payload["schools"])


def main() -> int:
    """Rewrite the pages from the data already built, without downloading anything."""
    from .config import SITE_URL, WEB_DIR

    payload = json.loads((WEB_DIR / "data" / "schools.json").read_text(encoding="utf-8"))
    rents = json.loads((WEB_DIR / "data" / "rents.json").read_text(encoding="utf-8"))
    print(f"Wrote {write_pages(WEB_DIR, payload, rents, SITE_URL)} school pages to {WEB_DIR / PAGES_DIR}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
