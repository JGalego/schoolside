"""Small geographic helpers: distances, British National Grid conversion, area sampling."""

from __future__ import annotations

import math
from functools import lru_cache

EARTH_RADIUS_M = 6_371_008.8
METRES_PER_MILE = 1609.344


def haversine_m(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    """Great-circle distance in metres between two WGS84 points."""
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = p2 - p1
    dl = math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * EARTH_RADIUS_M * math.asin(math.sqrt(a))


@lru_cache(maxsize=1)
def _bng_transformer():
    from pyproj import Transformer

    return Transformer.from_crs("EPSG:27700", "EPSG:4326", always_xy=True)


def bng_to_latlng(eastings: list[float], northings: list[float]) -> list[tuple[float, float]]:
    """Convert British National Grid eastings/northings to (lat, lng) pairs."""
    if not eastings:
        return []
    lngs, lats = _bng_transformer().transform(eastings, northings)
    return [(round(lat, 6), round(lng, 6)) for lat, lng in zip(lats, lngs)]


def offset(lat: float, lng: float, north_m: float, east_m: float) -> tuple[float, float]:
    """Move a point by a number of metres north and east (fine at neighbourhood scale)."""
    dlat = north_m / 111_320.0
    dlng = east_m / (111_320.0 * math.cos(math.radians(lat)))
    return lat + dlat, lng + dlng


def sample_circle(lat: float, lng: float, radius_m: float, step_m: float) -> list[tuple[float, float]]:
    """Points on a square grid (plus the centre) that cover a circle.

    Used to find which postcode districts a search radius touches.
    """
    points = [(lat, lng)]
    steps = max(1, math.ceil(radius_m / step_m))
    for i in range(-steps, steps + 1):
        for j in range(-steps, steps + 1):
            if i == 0 and j == 0:
                continue
            north, east = i * step_m, j * step_m
            if math.hypot(north, east) <= radius_m + step_m / 2:
                points.append(offset(lat, lng, north, east))
    return points
