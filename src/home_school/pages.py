"""A plain page for every school, so that it can be found by name and its link previews well.

The app is one page that draws everything with JavaScript, which search engines and link
previews see little of. The build therefore also writes, from the same data:

    web/school/{urn}/index.html            one school
    web/school/borough/{slug}/index.html   a borough's schools
    web/school/index.html                  the boroughs
    web/school/most-sought-after/          the primary schools most often put first, across London
    web/school/borough/{slug}/most-sought-after/   the same for one borough
    web/school/maps/{slug}.svg             London with one borough picked out
    web/reception/index.html               how and when to apply for a Reception place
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
from .config import GOVUK_APPLY_URL

PAGES_DIR = "school"
MANIFEST = "content.json"
SITEMAP = "sitemap.xml"
PREVIEW_IMAGE = "preview.png"
BOROUGHS = "boroughs.geojson"  # committed, beside the app
CENSUS = "census.json"  # the same: rebuilt by scripts/build_census.py
MAP_PAGE = "map/"  # the app itself; the site's front page is written by hand
NEARBY = 5
# Shown only if web/counter.js has been given a counter's address, which it then reveals.
COUNTER_NOTE = 'Visits are counted with <a href="https://www.goatcounter.com">GoatCounter</a>, which sets no cookies.'
# Where the footer's donation link goes, as in web/app.js. Emptied, the link is left out.
DONATE_URL = "https://ko-fi.com/jgalego"
INTAKES = {"R": "Reception", "7": "Year 7"}
# The Reception page's year. Every council in London keeps the same dates; change them all each
# summer, from any council's primary admissions guide. The page reads right after the closing date too.
RECEPTION = {
    "year": 2027,
    "born_from": date(2022, 9, 1),
    "born_to": date(2023, 8, 31),
    "closes": date(2027, 1, 15),
    "offers": date(2027, 4, 16),
    "preferences": 6,
}
RECEPTION_PAGE = "reception/"
SOUGHT_DIR = "most-sought-after"
SOUGHT_SHOWN = 10  # schools listed for a borough
SOUGHT_SHOWN_LONDON = 20
KM_PER_DEGREE = 111.32
# The app's icons these pages use, copied from web/icons.js: each is drawn on a 20 by 20 grid.
ICONS = {
    'list': '<path d="M3.5 5.5h13M3.5 10h13M3.5 14.5h13"/>',
    'marker': '<path d="M10 17.5s5.5-5 5.5-9.3a5.5 5.5 0 0 0-11 0c0 4.3 5.5 9.3 5.5 9.3Z"/><circle cx="10" cy="8.2" r="2"/>',
    'map': '<path d="M3 5.6 7.5 4l5 1.8L17 4.2v10.4l-4.5 1.6-5-1.8L3 16Z"/><path d="M7.5 4v10.4M12.5 5.8v10.4"/>',
    'check': '<path d="m4.5 10.5 3.5 3.5 7.5-8"/>',
    'rank': '<path d="M3.5 5.5h9M3.5 10h6.5M3.5 14.5h4"/><path d="M15 5v10.5M12.3 12.8l2.7 2.7 2.7-2.7"/>',
    'heart': '<path d="M10 16.5S3 12.4 3 7.7A3.7 3.7 0 0 1 10 6a3.7 3.7 0 0 1 7 1.7c0 4.7-7 8.8-7 8.8Z"/>',
    'table': '<rect x="3" y="4" width="14" height="12" rx="1.5"/><path d="M3 8.2h14M3 12.1h14M8.3 4v12"/>',
    'report': '<path d="M5.5 2.8h6l3.5 3.5v10.9H5.5z"/><path d="M11.5 2.8v3.5H15M8 10h4.5M8 13h4.5"/>',
    'rent': '<circle cx="6.8" cy="13.2" r="3.3"/><path d="m9.2 10.8 7.3-7.3M15 5l2 2M12.6 7.4l1.9 1.9"/>',
    'route': '<circle cx="5" cy="15" r="2"/><circle cx="15" cy="5" r="2"/><path d="M7 15h4.5a2.5 2.5 0 0 0 0-5h-3a2.5 2.5 0 0 1 0-5H13"/>',
    'globe': '<circle cx="10" cy="10" r="7.2"/><path d="M2.8 10h14.4M10 2.8c2.2 2 3.3 4.4 3.3 7.2s-1.1 5.2-3.3 7.2c-2.2-2-3.3-4.4-3.3-7.2S7.8 4.8 10 2.8Z"/>',
    'ext': '<path d="M11 3h6v6h-1.5V5.56l-6.47 6.47-1.06-1.06 6.47-6.47H11V3ZM4 5.5C4 4.67 4.67 4 5.5 4H9v1.5H5.5v9h9V11H16v3.5c0 .83-.67 1.5-1.5 1.5h-9A1.5 1.5 0 0 1 4 14.5v-9Z"/>',
    # for the census figures and a school's tags: only these pages have them
    'school': '<path d="M2 7.6 10 4l8 3.6-8 3.6Z"/><path d="M5.4 9.3v4.2c1.2 1.3 2.8 2 4.6 2s3.4-.7 4.6-2V9.3M18 7.6v4.9"/>',
    'person': '<circle cx="10" cy="6.4" r="3"/><path d="M4.5 17c0-3.4 2.4-5.6 5.5-5.6s5.5 2.2 5.5 5.6"/>',
    'book': '<path d="M10 5.6C8.4 4.4 6.2 4 3 4v11.2c3.2 0 5.4.4 7 1.6 1.6-1.2 3.8-1.6 7-1.6V4c-3.2 0-5.4.4-7 1.6ZM10 5.6v11.2"/>',
    'people': '<circle cx="7.5" cy="6.5" r="2.8"/><path d="M2.5 16.5c0-3 2.2-5 5-5s5 2 5 5M13 4a2.7 2.7 0 0 1 0 5.2M14.8 11.8c1.7.7 2.7 2.4 2.7 4.7"/>',
    'child': '<circle cx="10" cy="5" r="2.6"/><path d="M5 10.2 10 9.4l5 .8M10 9.4v4.4M10 13.8l-2.8 3.7M10 13.8l2.8 3.7"/>',
    'family': '<circle cx="6.5" cy="5" r="2.4"/><path d="M2.8 17v-4.3a3.7 3.7 0 0 1 7.4 0V17"/><circle cx="14.5" cy="9.6" r="1.9"/><path d="M12 17v-1.3a2.5 2.5 0 0 1 5 0V17"/>',
    'house': '<path d="m2.8 9.4 7.2-6 7.2 6M4.8 8v8.8h10.4V8M8.3 16.8v-4.6h3.4v4.6"/>',
    'homes': '<path d="M3.5 16.8V3.5H11v13.3M11 8.5h5.5v8.3M2 16.8h16M6 6.8h2.5M6 10h2.5M6 13.2h2.5M13.2 11.5h1.2M13.2 14h1.2"/>',
}
FILLED_ICONS = {"ext"}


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


def _button(url: str | None, label: str, kind: str = "button", icon: str = "ext") -> str:
    """A link drawn as a button, with an icon; nothing for an address that is not a web address."""
    if not url or not url.lower().startswith(("http://", "https://")):
        return ""
    return f'<a class="{kind}" href="{_text(url)}" rel="noopener nofollow">{_icon(icon)}{_text(label)}</a>'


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


def page_title(s: dict) -> str:
    """What a search result calls a school's page: its name, borough and what the page holds."""
    isi = (s.get("ofsted") or {}).get("inspectorate") == "ISI"
    holds = ["inspection" if isi else "Ofsted"]
    if s.get("results"):
        holds.append("results")
    if (s.get("admission") or {}).get("summary"):
        holds.append("admissions")
    what = f"{', '.join(holds[:-1])} and {holds[-1]}" if len(holds) > 1 else holds[0]
    where = f", {s['la']}" if s.get("la") else ""
    return f"{s['name']}{where}: {what} · Schoolside"


def _icon(name: str) -> str:
    """One of the app's icons, as inline SVG."""
    kind = "icon solid" if name in FILLED_ICONS else "icon"
    return f'<svg class="{kind}" viewBox="0 0 20 20" aria-hidden="true">{ICONS[name]}</svg>'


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
<meta name="theme-color" content="#f4f4f1" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#14181f" media="(prefers-color-scheme: dark)">
<link rel="icon" href="{root}favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="{root}school.css">
</head>
<body>
"""


def _top(root: str, hero: str, kind: str = "") -> str:
    """The top of a page: the way home, then `hero`. `kind` is a class for the whole of its content."""
    return f"""<div class="band">
<header class="wrap"><a class="brand" href="{root}"><img src="{root}favicon.svg" alt="" width="30" height="30">Schoolside</a><a class="all" href="{root}{PAGES_DIR}/">{_icon("list")}All schools by borough</a></header>
</div>
<main{f' class="{kind}"' if kind else ""}>
<div class="band under">
<div class="wrap hero">
{hero}
</div>
</div>
<div class="wrap content">
"""


def _support() -> str:
    """The way to give something towards the site."""
    if not DONATE_URL:
        return ""
    return f'<p class="support"><a href="{_text(DONATE_URL)}" target="_blank" rel="noopener">{_icon("heart")}Support Schoolside with a donation</a></p>\n'


def _foot(meta: dict, root: str) -> str:
    apply = f'<p><a href="{root}{RECEPTION_PAGE}">Applying for Reception in September {RECEPTION["year"]}: dates and how to apply</a></p>\n'
    return f"""</div>
</main>
<footer class="wrap">
{apply}{_support()}<p>School details: DfE Get Information about Schools (register of {_text(_day(meta.get('gias_date')) or meta.get('gias_date'))}). Inspections: Ofsted, as at {_text(meta.get('ofsted_as_at'))}. Exam results and applications: DfE. Rents: ONS Price Index of Private Rents. Borough boundaries: ONS; contains OS data © Crown copyright and database right.</p>
<p>Contains public sector information licensed under the <a href="https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/">Open Government Licence v3.0</a>. Schoolside is not run by or for any school, council or government body: check anything that matters with the school or the council.</p>
<p data-counter-note hidden>{COUNTER_NOTE}</p>
</footer>
<script type="module" src="{root}counter.js"></script>
</body>
</html>
"""


def _card(title: str, icon: str, body: str, extra: str = "") -> str:
    if not body:
        return ""
    return f'<section class="card{extra}">\n<h2><span class="badge">{_icon(icon)}</span>{_text(title)}</h2>\n{body}\n</section>\n'


# --- the maps -------------------------------------------------------------------------


class LondonMap:
    """London's boroughs drawn as SVG, 1000 units across, from web/boroughs.geojson."""

    def __init__(self, boroughs: dict):
        self.features = boroughs["features"]
        corners = [c for f in self.features for ring in self._rings(f) for c in ring]
        self.west, self.north = min(x for x, _ in corners), max(y for _, y in corners)
        self.east = math.cos(math.radians(51.5))
        self.scale = 1000 / ((max(x for x, _ in corners) - self.west) * self.east)
        self.height = round((self.north - min(y for _, y in corners)) * self.scale)
        self.paths = {f["properties"]["name"]: "".join(self._path(r) for r in self._rings(f)) for f in self.features}

    @staticmethod
    def _rings(feature: dict) -> list:
        g = feature["geometry"]
        return [ring for polygon in (g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]]) for ring in polygon]

    def place(self, lat: float, lng: float) -> tuple[float, float]:
        return (lng - self.west) * self.east * self.scale, (self.north - lat) * self.scale

    def _path(self, ring: list) -> str:
        points = []
        for lng, lat in ring:
            x, y = self.place(lat, lng)
            point = f"{x:.0f} {y:.0f}"
            if not points or points[-1] != point:  # whole units are fine at this size, and keep the files small
                points.append(point)
        return "M" + "L".join(points) + "Z"

    def locator(self, name: str) -> str:
        """The whole of London with one borough picked out, as a file of its own.

        A picture cannot see the page's stylesheet, so it carries its own colours, light and dark."""
        dark = "@media screen and (prefers-color-scheme:dark){g{fill:#2d4d78;stroke:#14181f}g+path{fill:#9fc2ee;stroke:#14181f}}"
        others = "".join(f'<path d="{d}"/>' for borough, d in self.paths.items() if borough != name)
        return (
            f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="-6 -6 1012 {self.height + 12}" width="1012" height="{self.height + 12}">'
            f'<style>{dark}</style>'
            f'<g fill="#d5e0ef" stroke="#f4f4f1" stroke-width="2.5" stroke-linejoin="round">{others}</g>'
            f'<path d="{self.paths.get(name, "")}" fill="#1f3a5f" stroke="#f4f4f1" stroke-width="4" stroke-linejoin="round"/></svg>\n'
        )

    def clickable(self, slugs: dict[str, str]) -> str:
        """The whole of London, each borough a link to its list of schools."""
        parts = []
        for name, d in self.paths.items():
            if name in slugs:
                parts.append(f'<a href="borough/{slugs[name]}/"><title>{_text(name)}</title><path d="{d}"/></a>')
            else:
                parts.append(f'<path d="{d}"/>')
        return f'<svg class="london" viewBox="-6 -6 1012 {self.height + 12}" role="group" aria-label="Map of London\'s boroughs: choose one">{"".join(parts)}</svg>'

    def figure(self, borough: str, src: str, caption: str, spot: tuple[float, float] | None = None) -> str:
        """The locator file on the page, with a pin where `spot` (latitude, longitude) is."""
        pin = ""
        if spot:
            x, y = self.place(*spot)
            pin = f'<i style="left:{(x + 6) / 1012 * 100:.2f}%;top:{(y + 6) / (self.height + 12) * 100:.2f}%"></i>'
        return f'<figure class="locator"><div><img src="{src}" alt="{_text(caption)}" width="1012" height="{self.height + 12}">{pin}</div></figure>'


# --- pieces of a page -----------------------------------------------------------------


def _level(s: dict) -> str:
    """The class that colours a school's marker as the app colours its pin."""
    level = (s.get("ofsted") or {}).get("level") or 0
    if not level and s.get("type_group") == "Independent schools":
        return "ring"
    return f"l{level}"


def _chip(grade, level) -> str:
    return f'<span class="grade l{level or 0}">{_text(grade)}</span>'


def _bars(rows: list[tuple[str, float, str, str]], top: float) -> str:
    """Horizontal bars: `(label, value, value as text, kind)`, drawn against `top`."""
    out = "".join(
        f'<li class="{kind}"><span class="what">{_text(label)}</span><span class="track"><i style="width:{max(0.0, min(1.0, value / top)) * 100:.1f}%"></i></span><b>{_text(text)}</b></li>'
        for label, value, text, kind in rows
    )
    return f'<ul class="bars">{out}</ul>' if out else ""


def _columns(title: str, points: list[tuple[int, float, str]], top: float | None = None) -> str:
    """A small column for each year: `(year, value, value as text)`. Nothing for a single year."""
    if len(points) < 2:
        return ""
    top = top or max(v for _, v, _ in points) or 1
    out = "".join(
        f'<li{" class=\"now\"" if i == len(points) - 1 else ""}><b>{_text(text)}</b><span><i style="height:{max(0.03, min(1.0, value / top)) * 100:.1f}%"></i></span><em>{year}</em></li>'
        for i, (year, value, text) in enumerate(points)
    )
    return f'<h4>{_text(title)}</h4><ol class="columns">{out}</ol>'


def _rows(pairs) -> str:
    cells = "".join(f"<tr><th>{_text(label)}</th><td>{_text(value)}</td></tr>" for label, value in pairs if value not in (None, ""))
    return f"<table>{cells}</table>" if cells else ""


def _inspection(s: dict) -> str:
    o = s.get("ofsted") or {}
    report = _button(o.get("report_url"), "Independent Schools Inspectorate" if o.get("inspectorate") == "ISI" else "Reports on Ofsted's website")
    if not o.get("available"):
        note = f"<p>{_text(o['note'])}</p>" if o.get("note") else ""
        return note + (f'<p class="actions">{report}</p>' if report else "")
    out = []
    if o.get("headline"):
        when = _day(o.get("headline_date"))
        out.append(f'<div class="verdict {_level(s)}"><strong>{_text(o["headline"])}</strong>{f"<span>Inspected {_text(when)}</span>" if when else ""}</div>')
    if o.get("since"):
        out.append(f"<p>Ungraded inspection, {_text(_month(o['since']['date']))}: {_text(o['since']['outcome'])}</p>")
    if o.get("concern"):
        out.append(f'<p class="concern">Category of concern: {_text(o["concern"])}</p>')
    for inspection in o.get("inspections") or []:
        rows = []
        if inspection.get("kind") == "graded" and inspection.get("overall"):
            rows.append(("Overall effectiveness", _chip(inspection["overall"], inspection.get("level"))))
        rows += [(a["name"], _chip(a["grade"], a.get("level"))) for a in inspection.get("areas") or [] if a.get("grade")]
        if inspection.get("safeguarding"):
            good = inspection.get("safeguarding_ok")
            rows.append(("Safeguarding", _chip(inspection["safeguarding"], 4 if good else 1)))
        if inspection.get("kind") == "ungraded" and inspection.get("outcome"):
            rows.append(("Outcome", _chip(inspection["outcome"], 0)))
        cells = "".join(f"<tr><th>{_text(label)}</th><td>{value}</td></tr>" for label, value in rows)
        out.append(f"<h3>{_text(inspection['title'])}, {_text(_day(inspection.get('date')))}</h3>{f'<table>{cells}</table>' if cells else ''}")
    if report:
        out.append(f'<p class="actions">{report}</p>')
    return "".join(out)


def _results(s: dict, about: dict) -> str:
    results = s.get("results") or {}
    out = []
    if "ks2" in results:
        r, median = results["ks2"], (about.get("ks2") or {}).get("median") or {}
        out.append(f"<h3>End of primary (key stage 2), {r['year']}</h3>")
        bars = [("This school", r["expected"], f"{r['expected']:g}%", "this")]
        if median.get("expected") is not None:
            bars.append(("London's middle state primary", median["expected"], f"{median['expected']:g}%", "middle"))
        out.append(f"<h4>Expected standard in reading, writing and maths</h4>{_bars(bars, 100)}")
        out.append(_rows([
            ("Higher standard", f"{r['higher']:g}%" if r.get("higher") is not None else None),
            ("Average reading score", r.get("reading")),
            ("Average maths score", r.get("maths")),
        ]))
        years = [(h[0], h[1], f"{h[1]:g}%") for h in r.get("history") or [] if h[1] is not None]
        out.append(_columns("Expected standard, year by year", years + [(r["year"], r["expected"], f"{r['expected']:g}%")], 100))
    if "ks4" in results:
        found = about.get("ks4") or {}
        r, median = results["ks4"], found.get("median") or {}
        progress = r.get("progress8")
        out.append(f"<h3>GCSEs (key stage 4), {r['year']}{', provisional' if found.get('provisional') else ''}</h3>")
        bars = [("This school", r["attainment8"], _figure(r["attainment8"]), "this")]
        if median.get("attainment8") is not None:
            bars.append(("London's middle state secondary", median["attainment8"], _figure(median["attainment8"]), "middle"))
        out.append(f"<h4>Attainment 8</h4>{_bars(bars, max(90, *(b[1] for b in bars)))}")
        bars = [("This school", r["grade5"], f"{r['grade5']:g}%", "this")]
        if median.get("grade5") is not None:
            bars.append(("London's middle state secondary", median["grade5"], f"{median['grade5']:g}%", "middle"))
        out.append(f"<h4>Grade 5 or above in English and maths</h4>{_bars(bars, 100)}")
        out.append(_rows([(f"Progress 8 ({progress['year']})" if progress else "Progress 8", f"{progress['score']:+.2f}" if progress else None)]))
        years = [(h[0], h[1], _figure(h[1])) for h in r.get("history") or [] if h[1] is not None]
        out.append(_columns("Attainment 8, year by year", years + [(r["year"], r["attainment8"], _figure(r["attainment8"]))]))
    if out:
        out.append('<p class="note">Results say as much about who goes to a school as about how it teaches, and in a small year group a few pupils move the figures a lot.</p>')
    return "".join(out)


def _demand(s: dict) -> str:
    out = []
    for d in s.get("demand") or []:
        places = d.get("places_offered")
        out.append(f"<h3>{_text(INTAKES.get(d['entry'], 'Year ' + d['entry']))}, September {d['year']}</h3>")
        if places:
            out.append(f'<p class="big"><b>{d["first_preferences"] / places:.1f}</b> first choices per place</p>')
        counts = [(_number(d["first_preferences"]), "put it first"), (_number(d["all_preferences"]), "applications naming it")]
        if places is not None:
            counts.append((_number(places), "places offered"))
        out.append('<ul class="counts">' + "".join(f"<li><b>{n}</b><span>{label}</span></li>" for n, label in counts) + "</ul>")
        years = [(h[0], h[1] / h[2], f"{h[1] / h[2]:.1f}") for h in d.get("history") or [] if len(h) > 2 and h[1] is not None and h[2]]
        if places:
            years.append((d["year"], d["first_preferences"] / places, f"{d['first_preferences'] / places:.1f}"))
        out.append(_columns("First choices per place, year by year", years))
    if out:
        out.append('<p class="note">These show how sought-after a school was on national offer day, not your own chances: those depend on its admission rules.</p>')
    return "".join(out)


def _admissions(s: dict) -> str:
    a = s.get("admission") or {}
    if not a.get("summary"):
        return ""
    points = "".join(f"<li>{_text(p)}</li>" for p in a.get("points") or [])
    apply = "".join(filter(None, (_button(x.get("url"), x.get("label", "Apply")) for x in a.get("apply") or [])))
    return f"<p>{_text(a['summary'])}</p>{f'<ul class=\"points\">{points}</ul>' if points else ''}{f'<p class=\"actions\">{apply}</p>' if apply else ''}"


def _borough_rents(la: str | None, rents: dict) -> dict | None:
    area = (rents.get("boroughs") or {}).get(la) if rents.get("state") == "ready" else None
    return area if area and area.get("all") is not None else None


def _rents(la: str | None, rents: dict, where: str) -> str:
    area = _borough_rents(la, rents)
    if not area:
        return ""
    beds = area.get("beds") or {}
    pairs = [("All homes", area["all"])]
    pairs += [(label, beds[key]) for key, label in (("1", "One bedroom"), ("2", "Two bedrooms"), ("3", "Three bedrooms"), ("4", "Four or more")) if beds.get(key)]
    month = _month(f"{rents['month']}-01") if rents.get("month") else ""
    bars = _bars([(label, value, f"£{value:,} a month", "rent") for label, value in pairs], max(v for _, v in pairs))
    return f"<p>Average private rents across {_text(la)}{f', {_text(month)}' if month else ''}{where}:</p>{bars}"


def _glance(s: dict, about: dict, rents: dict) -> str:
    """The few figures most people look for, before the detail."""
    tiles = []
    o = s.get("ofsted") or {}
    isi = o.get("inspectorate") == "ISI"
    headline = o.get("headline") or ("Inspected by ISI" if isi else "No grade on file")
    when = _month(o.get("headline_date"))
    tiles.append((f"verdict-tile {_level(s)}", "Inspection" if isi else "Ofsted", headline, f"Inspected {when}" if when else ""))
    results = s.get("results") or {}
    for stage, key, label, unit in (("ks4", "attainment8", "Attainment 8", ""), ("ks2", "expected", "At the expected standard", "%")):
        if stage in results:
            r, median = results[stage], ((about.get(stage) or {}).get("median") or {}).get(key)
            tiles.append(("", f"{label}, {r['year']}", f"{r[key]:g}{unit}", f"London's middle school: {median:g}{unit}" if median is not None else ""))
            break
    for d in s.get("demand") or []:
        if d.get("places_offered"):
            entry = INTAKES.get(d["entry"], "Year " + d["entry"])
            tiles.append(("", "First choices per place", f"{d['first_preferences'] / d['places_offered']:.1f}", f"{entry}, September {d['year']}"))
            break
    area = _borough_rents(s.get("la"), rents)
    if area:
        two = (area.get("beds") or {}).get("2")
        tiles.append(("", "Two-bedroom rent" if two else "Average rent", f"£{two or area['all']:,}", "a month, across the borough"))
    return '<ul class="glance">' + "".join(
        f'<li class="{kind}"><span>{_text(label)}</span><b{" class=\"long\"" if len(value) > 12 else ""}>{_text(value)}</b><small>{_text(sub)}</small></li>'
        for kind, label, value, sub in tiles
    ) + "</ul>"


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


def school_page(s: dict, *, meta: dict, rents: dict, nearby: list, site: str, london: LondonMap | None = None) -> str:
    root = "../../"
    slug = council_slug(s["la"]) if s.get("la") else None
    gender = s.get("gender") if s.get("gender") != "Not applicable" else None
    facts = [
        ("school", _kind_of_school(s)),
        ("child", _ages(s).capitalize()),
        ("people" if gender == "Mixed" else "person", gender),
        ("book", s.get("religion") if s.get("religion") not in (None, "None", "Does not apply") else None),
    ]
    size = [
        ("Type", s.get("type")),
        ("Pupils", f"{s['pupils']:,}" if s.get("pupils") else None),
        ("Places", f"{s['capacity']:,}" if s.get("capacity") else None),
        ("Free school meals", f"{s['fsm_pct']:g}%" if s.get("fsm_pct") is not None else None),
    ]
    links = s.get("links") or {}
    elsewhere = "".join(filter(None, (
        _button(links.get("profile"), "DfE school profile"),
        _button(links.get("performance"), "DfE performance tables"),
        _button(links.get("gias"), "DfE record"),
    )))
    website = _button(s.get("website"), "School website", "ghost", "globe")
    chips = "".join(f"<li>{_icon(icon)}{_text(fact)}</li>" for icon, fact in facts if fact)
    crumbs = f'<p class="crumbs"><a href="../">London</a> <span>›</span> <a href="../borough/{slug}/">{_text(s["la"])}</a></p>' if slug else ""
    figure = ""
    if london and s.get("la") in london.paths and s.get("lat") is not None:
        figure = london.figure(s["la"], f"../maps/{slug}.svg", f"Where the school is: a map of London with {s['la']} picked out", (s["lat"], s["lng"]))
    hero = f"""<div class="intro">
{crumbs}
<h1>{_text(s['name'])}</h1>
<p class="address">{_icon("marker")}{_text(_address(s))}</p>
<ul class="chips">{chips}</ul>
<p class="actions"><a class="cta" href="{root}{MAP_PAGE}#school-{s["urn"]}">{_icon("map")}See it on the map</a>{website}</p>
</div>
{figure}"""
    isi = (s.get("ofsted") or {}).get("inspectorate") == "ISI"
    main_column = [
        _card("Inspection" if isi else "Ofsted", "check", _inspection(s)),
        _card("Exam results", "rank", _results(s, meta.get("results") or {})),
        _card("How sought-after", "heart", _demand(s)),
    ]
    side_column = [
        _card("The school", "table", _rows(size)),
        _card("Admissions", "report", _admissions(s)),
        _card("Renting in the borough", "rent", _rents(s.get("la"), rents, " (the whole borough, not just near the school)")),
        _card("Elsewhere", "route", f'<p class="actions stack">{elsewhere}</p>' if elsewhere else ""),
    ]
    neighbours = "".join(
        f'<li><a href="../{other["urn"]}/"><i class="dot {_level(other)}"></i><b>{_text(other["name"])}</b><span>{miles:.1f} miles{f" · {_text(_outcome(other))}" if _outcome(other) else ""}</span></a></li>'
        for miles, other in nearby
    )
    borough = f'<p class="actions"><a class="button" href="../borough/{slug}/">{_icon("list")}Every school in {_text(s["la"])}</a></p>' if slug else ""
    around = _card("Nearby schools of the same phase", "marker", (f'<ul class="near">{neighbours}</ul>' if neighbours else "") + borough, " wide")
    body = (
        _glance(s, meta.get("results") or {}, rents)
        + f'\n<div class="two">\n<div>\n{"".join(main_column)}</div>\n<div>\n{"".join(side_column)}</div>\n</div>\n'
        + around
    )
    head = _head(title=page_title(s), summary=description(s), url=f"{site}{PAGES_DIR}/{s['urn']}/", site=site, root=root)
    return head + _top(root, hero) + body + _foot(meta, root)


# --- the census, on borough pages ------------------------------------------------------

AGE_BANDS = (("under5", "Under 5"), ("5to9", "5 to 9"), ("10to14", "10 to 14"), ("15to19", "15 to 19"), ("20to39", "20 to 39"), ("40to64", "40 to 64"), ("65plus", "65 and over"))
TENURES = (("owned", "Owned, outright or with a mortgage"), ("private", "Rented privately"), ("social", "Rented from the council or a housing association"), ("shared", "Shared ownership"), ("free", "Lived in rent free"))
HOME_TYPES = (("flat", "Flat or maisonette"), ("terraced", "Terraced house"), ("semi", "Semi-detached house"), ("detached", "Detached house"), ("other", "Caravan or other temporary home"))


def _share(counts: dict, *keys: str) -> float:
    """What percentage of all of `counts` falls under `keys`."""
    total = sum(counts.values())
    return 100 * sum(counts[k] for k in keys) / total if total else 0.0


def _percent(value: float) -> str:
    return f"{value:.0f}%"


def _children(area: dict) -> tuple[float, float]:
    """The share of residents under 15, and of households with dependent children."""
    return _share(area["ages"], "under5", "5to9", "10to14"), 100 * area["with_children"] / area["households"]


def _compared(name: str, labels, here: dict, london: dict) -> str:
    """A bar for each share in the borough, with a mark where London as a whole stands. Shares
    that round to nothing in both are left out."""
    rows = [(label, _share(here, key), _share(london, key)) for key, label in labels]
    rows = [row for row in rows if max(row[1], row[2]) >= 0.5]
    top = max(max(a, b) for _, a, b in rows) or 1
    out = "".join(
        f'<li><span class="what">{_text(label)}</span><span class="track"><i style="width:{a / top * 100:.1f}%"></i><u style="left:{b / top * 100:.1f}%"></u></span>'
        f"<b>{_percent(a)} <small>London {_percent(b)}</small></b></li>"
        for label, a, b in rows
    )
    return f'<ul class="bars compared" aria-label="{_text(name)}, against London">{out}</ul>'


def _census_tiles(area: dict, london: dict) -> str:
    young, families = _children(area)
    london_young, london_families = _children(london)
    tiles = (
        ("people", "Residents", f"{area['residents']:,}", "at the 2021 Census"),
        ("child", "Aged under 15", _percent(young), f"London: {_percent(london_young)}"),
        ("family", "Households with children", _percent(families), f"London: {_percent(london_families)}"),
        ("house", "Homes owned", _percent(_share(area["tenure"], "owned")), f"London: {_percent(_share(london['tenure'], 'owned'))}"),
    )
    out = "".join(f'<li><i class="badge">{_icon(icon)}</i><span>{label}</span><b>{value}</b><small>{sub}</small></li>' for icon, label, value, sub in tiles)
    return f'<ul class="glance people">{out}</ul>\n'


def _census_cards(name: str, area: dict, census: dict) -> str:
    london = census["london"]
    key = f'<p class="key"><span><i></i>{_text(name)}</span><span><u></u>London as a whole</span></p>'
    people = f"{key}<h3>Residents by age</h3>{_compared('Residents by age', AGE_BANDS, area['ages'], london['ages'])}"
    homes = (
        f"{key}<h3>Who owns or rents them</h3>{_compared('Who owns or rents homes', TENURES, area['tenure'], london['tenure'])}"
        f"<h3>What kind they are</h3>{_compared('Kinds of home', HOME_TYPES, area['homes'], london['homes'])}"
    )
    note = (
        f'<p class="note source">ONS <a href="{_text(census["source"])}">Census 2021</a>, taken on {_text(_day(census["census_day"]))} during a COVID-19 lockdown, '
        "when some people were living away from their usual home. Places, central London most of all, may have changed since.</p>"
    )
    return f'<div class="two even" id="census">\n{_card("Who lives here", "people", people)}{_card("Their homes", "homes", homes)}</div>\n{note}\n'


PHASE_ORDER = ("Primary", "Secondary", "All-through", "Nursery", "16 plus")
LEVEL_NAMES = (("l5", "Outstanding / Exceptional"), ("l4", "Good / Strong"), ("l3", "Expected"), ("l2", "Requires improvement"), ("l1", "Inadequate / Urgent"), ("l0", "No grade"), ("ring", "Independent"))


def borough_page(
    name: str, schools: list[dict], *, meta: dict, site: str, rents: dict | None = None, london: LondonMap | None = None, census: dict | None = None
) -> str:
    slug = council_slug(name)
    root = "../../../"
    groups, jumps = [], []
    for phase in (*PHASE_ORDER, None):
        members = sorted((s for s in schools if (s.get("phase_group") == phase if phase else s.get("phase_group") not in PHASE_ORDER)), key=lambda s: s["name"])
        if members:
            title = phase or "Special and other"
            anchor = council_slug(title)
            jumps.append(f'<li><a href="#{anchor}">{_text(title)} <b>{len(members)}</b></a></li>')
            items = "".join(
                f'<li><a href="../../{s["urn"]}/"><i class="dot {_level(s)}"></i><b>{_text(s["name"])}</b><span>{_text(" · ".join(p for p in (_ages(s), _outcome(s)) if p))}</span></a></li>'
                for s in members
            )
            groups.append(f'<section class="card wide" id="{anchor}">\n<h2><span class="badge">{_icon("table")}</span>{_text(title)}</h2>\n<ul class="near">{items}</ul>\n</section>\n')
    summary = f"All {len(schools)} schools in {name}, with their Ofsted outcomes, exam results, how sought-after they are and the rents around them."
    area = ((census or {}).get("boroughs") or {}).get(name)
    tiles, people = "", ""
    if area:
        tiles, people = _census_tiles(area, census["london"]), _census_cards(name, area, census)
        jumps.append('<li><a href="#census">Who lives here</a></li>')
    figure = london.figure(name, f"../../maps/{slug}.svg", f"A map of London with {name} picked out") if london and name in london.paths else ""
    sought = f'<p class="actions"><a class="cta" href="{SOUGHT_DIR}/">{_icon("heart")}Most sought-after primary schools</a></p>' if sought_after(schools) else ""
    hero = f"""<div class="intro">
<p class="crumbs"><a href="../../">London</a></p>
<h1>Schools in {_text(name)}</h1>
<p class="lead">{_text(summary)}</p>
<ul class="chips jumps">{"".join(jumps)}</ul>
{sought}
</div>
{figure}"""
    key = "".join(f'<li><i class="dot {level}"></i>{label}</li>' for level, label in LEVEL_NAMES if any(_level(s) == level for s in schools))
    renting = _card("Renting in the borough", "rent", _rents(name, rents or {}, ""), " wide")
    head = _head(title=f"Schools in {name}: Ofsted, results and admissions · Schoolside", summary=summary, url=f"{site}{PAGES_DIR}/borough/{slug}/", site=site, root=root)
    return head + _top(root, hero) + tiles + f'<ul class="legend" aria-label="What the dots mean">{key}</ul>\n' + "".join(groups) + people + renting + _foot(meta, root)


def index_page(boroughs: dict[str, list[dict]], *, meta: dict, site: str, london: LondonMap | None = None) -> str:
    items = "".join(
        f'<li><a href="borough/{council_slug(name)}/"><b>{_text(name)}</b><span>{len(members)} schools</span></a></li>'
        for name, members in sorted(boroughs.items())
    )
    summary = "Every school in London, borough by borough: Ofsted outcomes, exam results, how sought-after each is and the rents around it."
    total = sum(len(m) for m in boroughs.values())
    anywhere = any(sought_after(m) for m in boroughs.values())
    sought = f'<a class="ghost" href="{SOUGHT_DIR}/">{_icon("heart")}Most sought-after primary schools</a>' if anywhere else ""
    drawing = f'<div class="atlas">{london.clickable({n: council_slug(n) for n in boroughs})}</div>' if london else ""
    hero = f"""<div class="intro">
<h1>London schools by borough</h1>
<p class="lead">{_text(summary)}</p>
<ul class="chips"><li>{total:,} schools</li><li>{len(boroughs)} boroughs</li></ul>
<p class="actions"><a class="cta" href="../{MAP_PAGE}">{_icon("map")}Open the map</a>{sought}</p>
</div>
{drawing}"""
    head = _head(title="London schools by borough · Schoolside", summary=summary, url=f"{site}{PAGES_DIR}/", site=site, root="../")
    return head + _top("../", hero) + f'<section class="card wide">\n<h2><span class="badge">{_icon("list")}</span>Choose a borough</h2>\n<ul class="near boroughs">{items}</ul>\n</section>\n' + _foot(meta, "../")


# --- the most sought-after primary schools ---------------------------------------------

SOUGHT_NOTE = "This shows demand, not quality, and not your child's chances: those depend on each school's admission rules. Source: DfE."
# A word or two for a school's Ofsted grade, by level, where a row has no room for the headline.
SHORT_GRADES = {5: "Outstanding", 4: "Good", 2: "Requires improvement", 1: "Inadequate"}


def sought_after(schools: list[dict]) -> list[tuple[float, dict, dict]]:
    """The schools with Reception figures, most first choices per place first: `[(ratio, school, figures)]`."""
    found = [
        (d["first_preferences"] / d["places_offered"], s, d)
        for s in schools
        for d in s.get("demand") or []
        if d["entry"] == "R" and d.get("places_offered")
    ]
    return sorted(found, key=lambda row: (-row[0], row[1]["name"]))


def _oversubscribed(rows: list) -> int:
    """How many had more families putting them first than places."""
    return sum(1 for _, _, d in rows if d["first_preferences"] > d["places_offered"])


def _short_grade(s: dict) -> str:
    o = s.get("ofsted") or {}
    headline = o.get("headline") or ""
    if headline.startswith("Report card"):
        return _chip("Report card", o.get("level"))
    if "no overall grade" in headline:
        return _chip("No overall grade", o.get("level"))
    grade = SHORT_GRADES.get(o.get("level"))
    return _chip(grade, o["level"]) if grade else ""


def _ranking(rows: list, root: str, *, borough: bool) -> str:
    """The ranked schools, each with a bar; `borough` says to name each one's borough."""
    top = rows[0][0] if rows else 1
    items = []
    for rank, (ratio, s, d) in enumerate(rows, 1):
        faith = s.get("religion") if s.get("religion") not in (None, "None", "Does not apply", "Not applicable") else None
        tags = "".join(f"<span>{_text(t)}</span>" for t in (s.get("la") if borough else None, faith) if t)
        items.append(
            f'<li><a href="{root}{PAGES_DIR}/{s["urn"]}/"><i class="no">{rank}</i>'
            f'<span class="who"><b>{_text(s["name"])}</b><span class="tags">{tags}{_short_grade(s)}</span></span>'
            f'<span class="much"><b>{ratio:.1f}×</b><small>{_number(d["first_preferences"])} for {_number(d["places_offered"])} places</small></span>'
            f'<span class="track"><i style="width:{ratio / top * 100:.1f}%"></i></span></a></li>'
        )
    return f'<ol class="rank">{"".join(items)}</ol>'


def _headline_figure(over: int, total: int, year: int) -> str:
    return (
        f'<p class="stat"><b>{over:,}</b><span>of {total:,} primary schools had more first choices than places'
        f"<small>Reception, September {year}</small></span></p>"
    )


def _ranked_card(rows: list, root: str, *, borough: bool) -> str:
    return _card("First choices per place", "heart", _ranking(rows, root, borough=borough), " wide") + f'<p class="note">{_text(SOUGHT_NOTE)}</p>\n'


def sought_page(name: str, schools: list[dict], *, meta: dict, site: str) -> str:
    """A borough's most sought-after primary schools."""
    slug = council_slug(name)
    root = "../../../../"
    rows = sought_after(schools)
    year, over = rows[0][2]["year"], _oversubscribed(rows)
    summary = (
        f"The primary schools in {name} that most families put first for Reception in September {year}. "
        f"{over} of {len(rows)} had more first choices than places."
    )
    hero = f"""<div class="intro">
<p class="crumbs"><a href="{root}">London</a> <span>›</span> <a href="../">{_text(name)}</a></p>
<h1>Most sought-after primary schools in {_text(name)}</h1>
{_headline_figure(over, len(rows), year)}
<p class="actions"><a class="cta" href="{root}{MAP_PAGE}">{_icon("map")}Schools near you</a><a class="ghost" href="{root}{PAGES_DIR}/{SOUGHT_DIR}/">{_icon("list")}All of London</a></p>
</div>"""
    body = _ranked_card(rows[:SOUGHT_SHOWN], root, borough=False)
    head = _head(
        title=f"Most sought-after primary schools in {name} · Schoolside",
        summary=summary,
        url=f"{site}{PAGES_DIR}/borough/{slug}/{SOUGHT_DIR}/",
        site=site,
        root=root,
    )
    return head + _top(root, hero, "fresh") + body + _foot(meta, root)


def london_sought_page(boroughs: dict[str, list[dict]], *, meta: dict, site: str) -> str:
    """London's most sought-after primary schools, and how each borough compares."""
    root = "../../"
    by_borough = {name: rows for name, members in sorted(boroughs.items()) if (rows := sought_after(members))}
    rows = sought_after([s for members in boroughs.values() for s in members])
    year, over = rows[0][2]["year"], _oversubscribed(rows)
    summary = f"{over:,} of {len(rows):,} London primary schools had more families putting them first than places for September {year}."
    hero = f"""<div class="intro">
<p class="crumbs"><a href="{root}">London</a></p>
<h1>London's most sought-after primary schools</h1>
{_headline_figure(over, len(rows), year)}
<p class="actions"><a class="cta" href="{root}{MAP_PAGE}">{_icon("map")}Schools near you</a></p>
</div>"""
    shares = sorted(by_borough.items(), key=lambda item: (-_oversubscribed(item[1]) / len(item[1]), item[0]))
    top = max(_oversubscribed(found) / len(found) for _, found in shares) or 1
    table = "".join(
        f'<li><a href="../borough/{council_slug(name)}/{SOUGHT_DIR}/"><b>{_text(name)}</b><em>{_oversubscribed(found)} of {len(found)}</em>'
        f'<span class="track"><i style="width:{_oversubscribed(found) / len(found) / top * 100:.1f}%"></i></span></a></li>'
        for name, found in shares
    )
    body = _ranked_card(rows[:SOUGHT_SHOWN_LONDON], root, borough=True)
    body += _card("Where it is hardest", "list", f'<p class="note">Schools with more first choices than places, by borough.</p><ul class="shares">{table}</ul>', " wide")
    head = _head(title="London's most sought-after primary schools · Schoolside", summary=summary, url=f"{site}{PAGES_DIR}/{SOUGHT_DIR}/", site=site, root=root)
    return head + _top(root, hero, "fresh") + body + _foot(meta, root)


# --- applying for Reception ------------------------------------------------------------


def reception_page(boroughs: dict[str, list[dict]], *, meta: dict, site: str) -> str:
    """Who applies, by when and how, with each borough's application and schools."""
    root = "../"
    year, closes, offers = RECEPTION["year"], _day(RECEPTION["closes"].isoformat()), _day(RECEPTION["offers"].isoformat())
    born = f"{_day(RECEPTION['born_from'].isoformat())} and {_day(RECEPTION['born_to'].isoformat())}"
    summary = f"London primary school applications for September {year} close on {closes}. Who needs to apply, how it works and the schools near you."
    ranking = ""
    if any(sought_after(members) for members in boroughs.values()):
        ranking = f'<a class="ghost" href="{root}{PAGES_DIR}/{SOUGHT_DIR}/">{_icon("heart")}Most sought-after</a>'
    hero = f"""<div class="intro">
<p class="crumbs"><a href="{root}">Schoolside</a></p>
<h1>Apply for a London primary school</h1>
<p class="lead">Reception, September {year}, for children born between {born}.</p>
<p class="deadline"><span>Apply by</span><b>{closes}</b></p>
<p class="actions"><a class="cta" href="{root}{MAP_PAGE}">{_icon("map")}Schools near you</a>{ranking}</p>
</div>"""
    when = "".join(
        f"<li><b>{_text(day)}</b><span>{_text(what)}</span></li>"
        for day, what in (("Now", "Look and visit"), (closes, "Applications close"), (offers, "Offers arrive"))
    )
    steps = "".join(
        f'<li><i class="badge">{_icon(icon)}</i><b>{_text(title)}</b><span>{_text(line)}</span></li>'
        for icon, title, line in (
            ("marker", "Look", "Check each school's rules: distance, siblings, faith. Faith schools may need an extra form."),
            ("school", "Visit", "A place in a school's nursery rarely counts for Reception."),
            ("report", "Apply", f"Through your own council, even for other boroughs. Name up to {RECEPTION['preferences']} schools."),
            ("rank", "Rank", "Use your true order: schools don't see it. Include one you are very likely to get."),
        )
    )
    areas = []
    for name in sorted(boroughs):
        slug = council_slug(name)
        areas.append(
            f'<li><b>{_text(name)}</b><a href="{_text(GOVUK_APPLY_URL.format(stage="primary", slug=slug))}" rel="noopener">Apply</a>'
            f'<a href="{root}{PAGES_DIR}/borough/{slug}/">Schools</a></li>'
        )
    body = (
        f'<ol class="timeline">{when}</ol>\n<ol class="steps">{steps}</ol>\n'
        + f'<p class="late"><strong>Missed it?</strong> Applications after {closes} are considered after the on-time ones. Apply as soon as you can.</p>\n'
        + _card("Your borough", "list", f'<ul class="areas">{"".join(areas)}</ul>', " wide")
        + '<p class="note">Your council\'s admissions guide is the one that counts: check it before relying on these dates.</p>\n'
    )
    head = _head(title=f"London primary school applications, September {year} · Schoolside", summary=summary, url=f"{site}{RECEPTION_PAGE}", site=site, root=root)
    return head + _top(root, hero, "fresh") + body + _foot(meta, root)


def sitemap(urls: list[str]) -> str:
    entries = "".join(f"<url><loc>{_text(url)}</loc></url>\n" for url in urls)
    return f'<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n{entries}</urlset>\n'


def page_files(payload: dict, rents: dict, site: str, boroughs_map: dict | None = None, census: dict | None = None) -> dict[str, str]:
    """Every generated page, keyed by its path under `web/`. `site` is the site's own address."""
    site = site.rstrip("/") + "/"
    meta, schools = payload["meta"], payload["schools"]
    boroughs: dict[str, list[dict]] = {}
    for s in schools:
        if s.get("la"):
            boroughs.setdefault(s["la"], []).append(s)
    nearby = nearest_neighbours(schools)
    london = LondonMap(boroughs_map) if boroughs_map else None

    files = {
        f"{PAGES_DIR}/index.html": index_page(boroughs, meta=meta, site=site, london=london),
        f"{RECEPTION_PAGE}index.html": reception_page(boroughs, meta=meta, site=site),
    }
    if any(sought_after(members) for members in boroughs.values()):
        files[f"{PAGES_DIR}/{SOUGHT_DIR}/index.html"] = london_sought_page(boroughs, meta=meta, site=site)
    for name, members in boroughs.items():
        files[f"{PAGES_DIR}/borough/{council_slug(name)}/index.html"] = borough_page(name, members, meta=meta, site=site, rents=rents, london=london, census=census)
        if sought_after(members):
            files[f"{PAGES_DIR}/borough/{council_slug(name)}/{SOUGHT_DIR}/index.html"] = sought_page(name, members, meta=meta, site=site)
        if london and name in london.paths:
            files[f"{PAGES_DIR}/maps/{council_slug(name)}.svg"] = london.locator(name)  # one drawing, shared by the borough's pages
    for s in schools:
        files[f"{PAGES_DIR}/{s['urn']}/index.html"] = school_page(s, meta=meta, rents=rents, nearby=nearby.get(s["urn"], []), site=site, london=london)
    urls = [site, site + MAP_PAGE] + [site + path.removesuffix("index.html") for path in sorted(files) if path.endswith(".html")]
    files[SITEMAP] = sitemap(urls)

    digest = hashlib.sha256()
    for path in sorted(files):
        digest.update(path.encode() + b"\0" + files[path].encode() + b"\0")
    files[f"{PAGES_DIR}/{MANIFEST}"] = json.dumps({"pages": len(schools), "content_hash": f"sha256:{digest.hexdigest()}"}) + "\n"
    return files


def write_pages(web_dir: Path, payload: dict, rents: dict, site: str) -> int:
    """Replace `web_dir/school/` and the sitemap with this build's; returns how many school pages."""
    outlines, census = (json.loads(p.read_text(encoding="utf-8")) if p.is_file() else None for p in (web_dir / BOROUGHS, web_dir / CENSUS))
    files = page_files(payload, rents, site, outlines, census)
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
