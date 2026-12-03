"""Draw web/preview.png, the 1200 × 630 picture that link previews show.

It is made of the app's own mark and words over London's borough outlines
(web/boroughs.geojson, ONS), with a few pins in the Ofsted colours.

Usage: just preview
"""

from __future__ import annotations

import json
import math
from pathlib import Path

from playwright.sync_api import sync_playwright

WEB = Path(__file__).resolve().parent.parent / "web"
WIDTH, HEIGHT = 1200, 630
# Illustrative: spread across London, not any particular schools.
PINS = [(51.425, -0.170, "#0f7b52", 1), (51.545, -0.120, "#3aa35b", 2), (51.470, 0.040, "#0f7b52", 3)]


def outlines() -> str:
    features = json.loads((WEB / "boroughs.geojson").read_text(encoding="utf-8"))["features"]
    east = math.cos(math.radians(51.5))
    scale = 1150  # SVG pixels per degree of latitude
    place = lambda lat, lng: (905 + (lng + 0.12) * east * scale, 315 - (lat - 51.49) * scale)
    paths = []
    for feature in features:
        geometry = feature["geometry"]
        polygons = geometry["coordinates"] if geometry["type"] == "MultiPolygon" else [geometry["coordinates"]]
        d = "".join(
            "M" + "L".join(f"{x:.1f} {y:.1f}" for x, y in (place(lat, lng) for lng, lat in ring)) + "Z"
            for polygon in polygons
            for ring in polygon
        )
        paths.append(f'<path d="{d}"/>')
    pins = "".join(
        f'<circle cx="{x:.1f}" cy="{y:.1f}" r="21" fill="{colour}" stroke="#fff" stroke-width="4"/>'
        f'<text x="{x:.1f}" y="{y + 7:.1f}" text-anchor="middle" font-size="21" font-weight="700" fill="#fff">{number}</text>'
        for (x, y), colour, number in ((place(lat, lng), colour, number) for lat, lng, colour, number in PINS)
    )
    return f'<g fill="#27486f" stroke="#6d93c4" stroke-width="1.4" stroke-linejoin="round">{"".join(paths)}</g>{pins}'


def page() -> str:
    mark = (WEB / "favicon.svg").read_text(encoding="utf-8")
    mark = mark[mark.index("<svg") :].replace("<svg", '<svg width="104" height="104"', 1)
    return f"""<!doctype html><meta charset="utf-8">
<style>
  body {{ margin: 0; width: {WIDTH}px; height: {HEIGHT}px; overflow: hidden; background: #1f3a5f; color: #fff; font-family: system-ui, "Segoe UI", Roboto, sans-serif; }}
  svg.map {{ position: absolute; inset: 0; }}
  .shade {{ position: absolute; inset: 0; background: linear-gradient(90deg, #1f3a5f 40%, rgba(31, 58, 95, .82) 52%, rgba(31, 58, 95, 0) 70%); }}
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
