"""British National Grid to latitude/longitude, used when the school register is processed."""

from __future__ import annotations

from functools import lru_cache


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
