"""Draw web/preview.png, the 1200 × 630 picture that link previews show.

It is made of the app's own mark and words over London's boroughs (web/boroughs.geojson,
ONS) in quiet colours, with a home pin and school pins and dots in the Ofsted colours.

Usage: just preview
"""

from __future__ import annotations

import json
import math
import random
from pathlib import Path

from playwright.sync_api import sync_playwright

WEB = Path(__file__).resolve().parent.parent / "web"
WIDTH, HEIGHT = 1200, 630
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
HOME = (51.452, -0.235)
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


def outlines() -> str:
    features = json.loads((WEB / "boroughs.geojson").read_text(encoding="utf-8"))["features"]
    east = math.cos(math.radians(51.5))
    scale = 1150  # SVG pixels per degree of latitude
    place = lambda lat, lng: (905 + (lng + 0.12) * east * scale, 315 - (lat - 51.49) * scale)
    shapes = [[[place(lat, lng) for lng, lat in ring] for ring in rings_of(f)] for f in features]
    paths = [
        f'<path fill="{colour}" d="{"".join("M" + "L".join(f"{x:.1f} {y:.1f}" for x, y in ring) + "Z" for ring in rings)}"/>'
        for rings, colour in zip(shapes, fills(features))
    ]

    chance = random.Random(SEED)
    taken = [place(lat, lng) for lat, lng, _, _ in NUMBERED] + [place(*HOME)]
    dots = []
    while len(dots) < DOTS:
        x, y = chance.uniform(640, WIDTH - 12), chance.uniform(70, HEIGHT - 60)
        if any(math.hypot(x - tx, y - ty) < (34 if k < len(NUMBERED) + 1 else 21) for k, (tx, ty) in enumerate(taken)):
            continue
        if not any(inside(x, y, ring) for rings in shapes for ring in rings):
            continue
        taken.append((x, y))
        dots.append(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="{chance.choice((6.5, 7.5, 8.5))}" fill="{chance.choice(MIX)}" stroke="#fff" stroke-width="2"/>')

    pins = "".join(
        f'<circle cx="{x:.1f}" cy="{y:.1f}" r="20" fill="{colour}" stroke="#fff" stroke-width="4"/>'
        f'<text x="{x:.1f}" y="{y + 7:.1f}" text-anchor="middle" font-size="20" font-weight="700" fill="#fff">{number}</text>'
        for (x, y), colour, number in ((place(lat, lng), colour, number) for lat, lng, colour, number in NUMBERED)
    )
    hx, hy = place(*HOME)
    home = (
        f'<rect x="{hx - 19:.1f}" y="{hy - 19:.1f}" width="38" height="38" rx="9" fill="#1c2430" stroke="#f2b84b" stroke-width="4"/>'
        f'<path d="M{hx - 10:.1f} {hy:.1f}L{hx:.1f} {hy - 10:.1f}L{hx + 10:.1f} {hy:.1f}h-3.5v9h-4.5v-6h-4v6h-4.5v-9z" fill="#fff"/>'
    )
    return f'<g stroke="#8fb4e4" stroke-width="1.4" stroke-linejoin="round">{"".join(paths)}</g>{"".join(dots)}{pins}{home}'


def page() -> str:
    mark = (WEB / "favicon.svg").read_text(encoding="utf-8")
    mark = mark[mark.index("<svg") :].replace("<svg", '<svg width="104" height="104"', 1)
    return f"""<!doctype html><meta charset="utf-8">
<style>
  body {{ margin: 0; width: {WIDTH}px; height: {HEIGHT}px; overflow: hidden; background: #1f3a5f; color: #fff; font-family: system-ui, "Segoe UI", Roboto, sans-serif; }}
  svg.map {{ position: absolute; inset: 0; }}
  .shade {{ position: absolute; inset: 0; background: linear-gradient(90deg, #1f3a5f 40%, rgba(31, 58, 95, .75) 50%, rgba(31, 58, 95, 0) 62%); }}
  .credit {{ position: absolute; right: 22px; bottom: 14px; font-size: 14px; color: #8fabd0; }}
  .words {{ position: absolute; left: 76px; top: 128px; width: 700px; }}
  .words svg {{ display: block; border-radius: 24px; box-shadow: 0 0 0 2px rgba(255, 255, 255, .18); }}
  h1 {{ margin: 30px 0 8px; font-size: 84px; line-height: 1; letter-spacing: -.02em; }}
  p {{ margin: 0; white-space: nowrap; font-size: 29px; line-height: 1.35; color: #cfdef2; }}
  p + p {{ margin-top: 26px; font-size: 22px; color: #9fc2ee; }}
</style>
<svg class="map" width="{WIDTH}" height="{HEIGHT}" viewBox="0 0 {WIDTH} {HEIGHT}">{outlines()}</svg>
<div class="shade"></div>
<div class="credit">Boundaries: ONS · Contains OS data © Crown copyright and database right</div>
<div class="words">{mark}<h1>Schoolside</h1><p>The right school, right up your street.</p><p>London schools · Ofsted · results · commute · homes</p></div>
"""


def main() -> None:
    with sync_playwright() as p:
        try:
            browser = p.chromium.launch()
        except Exception:  # no bundled Chromium: use an installed Chrome
            browser = p.chromium.launch(channel="chrome")
        tab = browser.new_page(viewport={"width": WIDTH, "height": HEIGHT})
        tab.set_content(page())
        tab.screenshot(path=str(WEB / "preview.png"))
        browser.close()
    print(f"Wrote {WEB / 'preview.png'}")


if __name__ == "__main__":
    main()
