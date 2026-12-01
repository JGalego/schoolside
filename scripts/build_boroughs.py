"""Rebuild src/home_school/static/boroughs.geojson from the ONS Open Geography Portal.

Boundaries: Local Authority Districts (May 2025), generalised to 20 m (BGC), England and Wales,
filtered to the 32 London boroughs and the City of London. Contains public sector information
licensed under the Open Government Licence v3.0; contains OS data (c) Crown copyright and
database right 2025.

Usage: uv run python scripts/build_boroughs.py
"""

import json
import math
import urllib.parse
import urllib.request
from pathlib import Path

SERVICE = "https://services1.arcgis.com/ESMARspQHYMw9BZ9/arcgis/rest/services/LAD_MAY_2025_UK_BGC_V2/FeatureServer/0/query"
OUT = Path(__file__).resolve().parent.parent / "src" / "home_school" / "static" / "boroughs.geojson"
DECIMALS = 5  # about a metre


def fetch() -> dict:
    params = {
        "where": "LAD25CD LIKE 'E09%'",  # London boroughs, including the City of London
        "outFields": "LAD25CD,LAD25NM",
        "outSR": "4326",
        "f": "geojson",
    }
    req = urllib.request.Request(f"{SERVICE}?{urllib.parse.urlencode(params)}", headers={"User-Agent": "home-school"})
    with urllib.request.urlopen(req, timeout=60) as resp:
        return json.load(resp)


def polygons(geometry: dict) -> list[list[list[list[float]]]]:
    return geometry["coordinates"] if geometry["type"] == "MultiPolygon" else [geometry["coordinates"]]


def ring_area(ring) -> float:
    return abs(sum(x1 * y2 - x2 * y1 for (x1, y1), (x2, y2) in zip(ring, ring[1:] + ring[:1]))) / 2


def inside(x: float, y: float, ring) -> bool:
    hit = False
    for (x1, y1), (x2, y2) in zip(ring, ring[1:] + ring[:1]):
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
            hit = not hit
    return hit


def edge_distance(x: float, y: float, ring) -> float:
    best = math.inf
    for (x1, y1), (x2, y2) in zip(ring, ring[1:] + ring[:1]):
        dx, dy = x2 - x1, y2 - y1
        t = 0 if dx == dy == 0 else max(0, min(1, ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy)))
        best = min(best, math.hypot(x - (x1 + t * dx), y - (y1 + t * dy)))
    return best


def label_point(geometry: dict) -> list[float]:
    """A point well inside the borough's largest piece, as [lat, lng] (coarse pole of inaccessibility)."""
    ring = max((poly[0] for poly in polygons(geometry)), key=ring_area)
    k = math.cos(math.radians(sum(p[1] for p in ring) / len(ring)))  # squash longitude to equal-ish units
    pts = [[x * k, y] for x, y in ring]
    xs, ys = [p[0] for p in pts], [p[1] for p in pts]
    best, best_d = (xs[0], ys[0]), -1.0
    lo_x, hi_x, lo_y, hi_y = min(xs), max(xs), min(ys), max(ys)
    for _ in range(3):  # coarse grid, then zoom in on the best cell
        steps = 24
        for i in range(steps + 1):
            for j in range(steps + 1):
                x, y = lo_x + (hi_x - lo_x) * i / steps, lo_y + (hi_y - lo_y) * j / steps
                if inside(x, y, pts):
                    d = edge_distance(x, y, pts)
                    if d > best_d:
                        best, best_d = (x, y), d
        w, h = (hi_x - lo_x) / 6, (hi_y - lo_y) / 6
        lo_x, hi_x, lo_y, hi_y = best[0] - w, best[0] + w, best[1] - h, best[1] + h
    return [round(best[1], DECIMALS), round(best[0] / k, DECIMALS)]


def trim(coords):
    if isinstance(coords[0], (int, float)):
        return [round(c, DECIMALS) for c in coords[:2]]
    return [trim(c) for c in coords]


def main() -> None:
    data = fetch()
    features = []
    for f in sorted(data["features"], key=lambda f: f["properties"]["LAD25NM"]):
        props = f["properties"]
        features.append({
            "type": "Feature",
            "properties": {"code": props["LAD25CD"], "name": props["LAD25NM"], "label": label_point(f["geometry"])},
            "geometry": {"type": f["geometry"]["type"], "coordinates": trim(f["geometry"]["coordinates"])},
        })
    if len(features) != 33:
        raise SystemExit(f"Expected 33 London boroughs, got {len(features)}")
    OUT.write_text(json.dumps({"type": "FeatureCollection", "features": features}, separators=(",", ":")))
    print(f"Wrote {len(features)} boroughs to {OUT} ({OUT.stat().st_size / 1024:.0f} KB)")


if __name__ == "__main__":
    main()
