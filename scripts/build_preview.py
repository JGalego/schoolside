"""Draw web/preview.png, the 1200 × 630 picture that link previews show.

It is the name, with the app's mark standing in for its S, over London's boroughs
(web/boroughs.geojson, ONS) in quiet colours, with home and work pins and school pins and
dots in the Ofsted colours.

Usage: just preview
"""

from __future__ import annotations

import json
import math
import random
import re
from pathlib import Path

from playwright.sync_api import sync_playwright

WEB = Path(__file__).resolve().parent.parent / "web"
WIDTH, HEIGHT = 1200, 630
# The words have the left of the picture to themselves and London the right: nothing overlaps.
MAP_LEFT, MAP_RIGHT, MAP_MIDDLE = 660, 1176, 312
# Everything on the map but the outlines is illustrative: invented spots, not any school's.
# The pin colours are the app's for Ofsted outcomes.
OUTSTANDING, GOOD, EXPECTED, ATTENTION, UNGRADED = "#0d7a4e", "#3ba55c", "#4e79c4", "#e39b0b", "#98a1ab"
NUMBERED = [
    (51.425, -0.170, OUTSTANDING, 1), (51.548, -0.128, GOOD, 2), (51.468, 0.045, OUTSTANDING, 3),
    (51.590, -0.290, EXPECTED, 4), (51.385, -0.055, ATTENTION, 5), (51.560, 0.095, GOOD, 6),
]
DOTS = 96
MIX = [OUTSTANDING] * 5 + [GOOD] * 8 + [EXPECTED] * 4 + [ATTENTION] * 2 + [UNGRADED] * 2
# Quiet fills that stay apart from each other and from the pins.
FILLS = ["#2b5278", "#2d6470", "#4a4f80", "#5d4a72", "#35626b", "#3d5a8c"]
HOME, WORK = (51.452, -0.235), (51.512, -0.087)
SEED = 7  # the same picture every time


def rings_of(feature: dict) -> list:
    geometry = feature["geometry"]
    polygons = geometry["coordinates"] if geometry["type"] == "MultiPolygon" else [geometry["coordinates"]]
    return [ring for polygon in polygons for ring in polygon]


def inside(x: float, y: float, ring: list) -> bool:
    hit = False
    for (ax, ay), (bx, by) in zip(ring, ring[1:]):
        if (ay > y) != (by > y) and x < ax + (y - ay) * (bx - ax) / (by - ay):
            hit = not hit
    return hit


def fills(features: list) -> list[str]:
    """A colour for each borough that differs from its neighbours' (those it shares corners with)."""
    corners = [{(round(x, 3), round(y, 3)) for ring in rings_of(f) for x, y in ring} for f in features]
    chosen: list[str] = []
    for i, mine in enumerate(corners):
        near = [chosen[j] for j in range(i) if mine & corners[j]]
        free = [c for c in FILLS if c not in near] or FILLS
        chosen.append(min(free, key=lambda c: (chosen.count(c), FILLS.index(c))))
    return chosen


def place_pin(x: float, y: float, icon: str) -> str:
    """Home or work, as the app draws them: a dark square with an amber edge and the app's icon."""
    drawing = re.search(rf"^  {icon}: '<svg viewBox=\"0 0 20 20\"[^>]*>(.*?)</svg>',", (WEB / "icons.js").read_text(encoding="utf-8"), re.M).group(1)
    return (
        f'<rect x="{x - 19:.1f}" y="{y - 19:.1f}" width="38" height="38" rx="9" fill="#1c2430" stroke="#f2b84b" stroke-width="4"/>'
        f'<svg x="{x - 12:.1f}" y="{y - 12:.1f}" width="24" height="24" viewBox="0 0 20 20" fill="#fff">{drawing}</svg>'
    )


def outlines() -> str:
    features = json.loads((WEB / "boroughs.geojson").read_text(encoding="utf-8"))["features"]
    east = math.cos(math.radians(51.5))
    corners = [corner for f in features for ring in rings_of(f) for corner in ring]
    west, far_east = min(x for x, _ in corners), max(x for x, _ in corners)
    south, north = min(y for _, y in corners), max(y for _, y in corners)
    scale = (MAP_RIGHT - MAP_LEFT) / ((far_east - west) * east)  # SVG pixels per degree of latitude
    place = lambda lat, lng: (MAP_LEFT + (lng - west) * east * scale, MAP_MIDDLE - (lat - (north + south) / 2) * scale)
    top, bottom = place(north, west)[1], place(south, west)[1]
    shapes = [[[place(lat, lng) for lng, lat in ring] for ring in rings_of(f)] for f in features]
    paths = [
        f'<path fill="{colour}" d="{"".join("M" + "L".join(f"{x:.1f} {y:.1f}" for x, y in ring) + "Z" for ring in rings)}"/>'
        for rings, colour in zip(shapes, fills(features))
    ]

    chance = random.Random(SEED)
    taken = [place(lat, lng) for lat, lng, _, _ in NUMBERED] + [place(*HOME), place(*WORK)]
    big = len(taken)  # the first of these need more room around them than a dot does
    dots = []
    while len(dots) < DOTS:
        x, y = chance.uniform(MAP_LEFT, MAP_RIGHT), chance.uniform(top, bottom)
        if any(math.hypot(x - tx, y - ty) < (30 if k < big else 18) for k, (tx, ty) in enumerate(taken)):
            continue
        if not any(inside(x, y, ring) for rings in shapes for ring in rings):
            continue
        taken.append((x, y))
        dots.append(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="{chance.choice((5.5, 6.5, 7.5))}" fill="{chance.choice(MIX)}" stroke="#fff" stroke-width="2"/>')

    pins = "".join(
        f'<circle cx="{x:.1f}" cy="{y:.1f}" r="18" fill="{colour}" stroke="#fff" stroke-width="3.5"/>'
        f'<text x="{x:.1f}" y="{y + 6.3:.1f}" text-anchor="middle" font-size="18" font-weight="700" fill="#fff">{number}</text>'
        for (x, y), colour, number in ((place(lat, lng), colour, number) for lat, lng, colour, number in NUMBERED)
    )
    places = place_pin(*place(*HOME), "home") + place_pin(*place(*WORK), "work")
    return f'<g stroke="#8fb4e4" stroke-width="1.4" stroke-linejoin="round">{"".join(paths)}</g>{"".join(dots)}{pins}{places}'


def letter_s() -> str:
    """The mark's route from home to school without its tile, cropped to its ink and drawn
    heavier, to stand in the name as the S."""
    route = re.search(r'<path d="([^"]+)"', (WEB / "favicon.svg").read_text(encoding="utf-8")).group(1)
    return (
        '<svg viewBox="5.4 4.4 21 22.6" aria-label="S">'
        f'<path d="{route}" fill="none" stroke="#9fc2ee" stroke-width="3.9" stroke-linecap="round"/>'
        '<circle cx="21.5" cy="9.2" r="3.5" fill="#1f3a5f" stroke="#fff" stroke-width="2.4"/>'
        '<circle cx="10.5" cy="22.8" r="4" fill="#f2b84b"/></svg>'
    )


def page() -> str:
    return f"""<!doctype html><meta charset="utf-8">
<style>
  body {{ margin: 0; width: {WIDTH}px; height: {HEIGHT}px; overflow: hidden; background: #1f3a5f; color: #fff; font-family: system-ui, "Segoe UI", Roboto, sans-serif; }}
  svg.map {{ position: absolute; inset: 0; }}
  .credit {{ position: absolute; right: 22px; bottom: 14px; font-size: 14px; color: #8fabd0; }}
  .words {{ position: absolute; left: 72px; top: 188px; }}
  h1 {{ display: flex; align-items: baseline; margin: 0 0 8px; font-size: 84px; line-height: 1; letter-spacing: -.02em; }}
  h1 svg {{ position: relative; top: .06em; height: .85em; margin-right: .035em; }}
  p {{ margin: 0; white-space: nowrap; font-size: 27px; line-height: 1.35; color: #cfdef2; }}
  p + p {{ margin-top: 26px; font-size: 20px; color: #9fc2ee; }}
</style>
<svg class="map" width="{WIDTH}" height="{HEIGHT}" viewBox="0 0 {WIDTH} {HEIGHT}">{outlines()}</svg>
<div class="credit">Boundaries: ONS · Contains OS data © Crown copyright and database right</div>
<div class="words"><h1>{letter_s()}<span>choolside</span></h1><p>The right school, right up your street.</p><p>London schools · Ofsted · results · commute · homes</p></div>
"""


def main() -> None:
    with sync_playwright() as p:
        try:
            browser = p.chromium.launch()
        except Exception:  # no bundled Chromium: use an installed Chrome
            browser = p.chromium.launch(channel="chrome")
        tab = browser.new_page(viewport={"width": WIDTH, "height": HEIGHT})
        tab.set_content(page())
        words = tab.evaluate("Math.max(...[...document.querySelectorAll('.words h1 > *, .words p')].map((e) => { const r = document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect().right; }))")
        if words > MAP_LEFT - 24:  # a different system font can set them wider
            raise SystemExit(f"The words reach {words:.0f}px, into the map at {MAP_LEFT}px: make them smaller.")
        tab.screenshot(path=str(WEB / "preview.png"))
        browser.close()
    print(f"Wrote {WEB / 'preview.png'}")


if __name__ == "__main__":
    main()
