"""Homes near a school: recent sale prices from HM Land Registry, located via postcodes.io."""

from __future__ import annotations

import asyncio
import csv
import io
import re
import statistics
from datetime import date

import httpx

from .config import POSTCODES_API, PRICE_PAID_CSV, SALES_CACHE_SECONDS
from .geo import haversine_m, sample_circle
from .store import Store

PROPERTY_TYPES = {
    "D": "Detached",
    "S": "Semi-detached",
    "T": "Terraced",
    "F": "Flat / maisonette",
    "O": "Other",
}
TENURES = {"F": "Freehold", "L": "Leasehold"}
HOUSE_TYPES = {"D", "S", "T"}

MAX_RADIUS_M = 1700  # a little over a mile


class UpstreamError(RuntimeError):
    """An open-data service did not answer as expected."""


def months_ago(today: date, months: int) -> date:
    """First day of the month `months` months before `today` (keeps cache keys stable)."""
    y, m = divmod(today.year * 12 + (today.month - 1) - months, 12)
    return date(y, m + 1, 1)


_WORD = re.compile(r"[A-Za-z]+(?:'[A-Za-z]+)?")


def tidy(text: str) -> str:
    """'FLAT 2, ST JAMES'S COURT' -> 'Flat 2, St James's Court'."""
    return _WORD.sub(lambda m: m.group(0).capitalize(), text.lower())


def format_address(row: dict) -> str:
    parts = [row.get("saon"), row.get("paon"), row.get("street"), row.get("locality")]
    text = ", ".join(tidy(p) for p in parts if p)
    # "12, High Street" reads better as "12 High Street".
    return re.sub(r"(^|, )(\d+[A-Za-z]?(?:-\d+[A-Za-z]?)?), ", r"\1\2 ", text)


def parse_price_paid(body: str, outcode: str) -> list[dict]:
    """Parse a Price Paid CSV, keeping rows whose postcode is in `outcode`."""
    sales = []
    for row in csv.DictReader(io.StringIO(body)):
        postcode = (row.get("postcode") or "").strip().upper()
        if not postcode or postcode.split(" ")[0] != outcode:
            continue
        try:
            price = int(row["price_paid"])
        except (KeyError, ValueError):
            continue
        ptype = row.get("property_type") or "O"
        sales.append({
            "id": row.get("unique_id"),
            "price": price,
            "date": row.get("deed_date"),
            "postcode": postcode,
            "address": format_address(row),
            "type": ptype,
            "type_label": PROPERTY_TYPES.get(ptype, "Other"),
            "tenure": TENURES.get(row.get("estate_type") or "", None),
            "new_build": row.get("new_build") == "Y",
            # Category B covers repossessions, buy-to-let and transfers to companies.
            "standard": (row.get("transaction_category") or "A") == "A",
            "url": row.get("linked_data_uri"),
        })
    return sales


def summarise_prices(sales: list[dict]) -> dict:
    def med(values: list[int]) -> int | None:
        return int(statistics.median(values)) if values else None

    standard = [s for s in sales if s["standard"]]
    by_type = {}
    for code, label in PROPERTY_TYPES.items():
        prices = [s["price"] for s in standard if s["type"] == code]
        if prices:
            by_type[code] = {"label": label, "count": len(prices), "median": med(prices)}
    return {
        "count": len(sales),
        "median": med([s["price"] for s in standard]),
        "median_house": med([s["price"] for s in standard if s["type"] in HOUSE_TYPES]),
        "median_flat": med([s["price"] for s in standard if s["type"] == "F"]),
        "by_type": by_type,
    }


class HomesService:
    def __init__(self, client: httpx.AsyncClient, store: Store):
        self.client = client
        self.store = store
        self._sem = asyncio.Semaphore(4)

    async def _outcodes_near(self, lat: float, lng: float, radius_m: float) -> list[str]:
        """Postcode districts that a circle around the school overlaps."""
        step = max(150.0, radius_m / 4)
        points = sample_circle(lat, lng, radius_m, step)[:100]
        body = {
            "geolocations": [
                {"latitude": p[0], "longitude": p[1], "radius": int(step), "limit": 1} for p in points
            ]
        }
        resp = await self.client.post(f"{POSTCODES_API}/postcodes", json=body, timeout=30)
        if resp.status_code != 200:
            raise UpstreamError(f"postcodes.io returned {resp.status_code}")
        found: dict[str, int] = {}
        for item in resp.json().get("result", []):
            for pc in item.get("result") or []:
                found[pc["outcode"]] = found.get(pc["outcode"], 0) + 1
        return sorted(found, key=lambda oc: -found[oc])[:6]

    async def _sales_for_outcode(self, outcode: str, since: date) -> list[dict]:
        key_date = since.isoformat()
        body = self.store.cached_sales(outcode, key_date, SALES_CACHE_SECONDS)
        if body is None:
            params = {"header": "true", "limit": "all", "min_date": key_date, "postcode": outcode}
            async with self._sem:
                resp = await self.client.get(PRICE_PAID_CSV, params=params, timeout=120)
            if resp.status_code != 200:
                raise UpstreamError(f"Land Registry returned {resp.status_code} for {outcode}")
            body = resp.text
            self.store.save_sales(outcode, key_date, body)
        return parse_price_paid(body, outcode)

    async def _geocode(self, postcodes: set[str]) -> dict[str, tuple[float, float] | None]:
        wanted = sorted(postcodes)
        coords = self.store.cached_postcodes(wanted)
        missing = [pc for pc in wanted if pc not in coords]

        async def lookup(chunk: list[str]) -> dict[str, tuple[float, float] | None]:
            async with self._sem:
                resp = await self.client.post(f"{POSTCODES_API}/postcodes", json={"postcodes": chunk}, timeout=30)
            if resp.status_code != 200:
                raise UpstreamError(f"postcodes.io returned {resp.status_code}")
            out: dict[str, tuple[float, float] | None] = {pc: None for pc in chunk}
            for item in resp.json().get("result", []):
                res = item.get("result")
                if res and res.get("latitude") is not None:
                    out[item["query"]] = (res["latitude"], res["longitude"])
            return out

        chunks = [missing[i : i + 100] for i in range(0, len(missing), 100)]
        for found in await asyncio.gather(*(lookup(c) for c in chunks)):
            self.store.save_postcodes(found)
            coords.update(found)
        return coords

    async def recent_sales(self, lat: float, lng: float, radius_m: float, months: int) -> dict:
        radius_m = min(radius_m, MAX_RADIUS_M)
        since = months_ago(date.today(), months)
        outcodes = await self._outcodes_near(lat, lng, radius_m)
        batches = await asyncio.gather(*(self._sales_for_outcode(oc, since) for oc in outcodes))
        candidates = [s for batch in batches for s in batch]
        coords = await self._geocode({s["postcode"] for s in candidates})

        sales = []
        for s in candidates:
            c = coords.get(s["postcode"])
            if not c:
                continue
            dist = haversine_m(lat, lng, c[0], c[1])
            if dist <= radius_m:
                sales.append({**s, "lat": c[0], "lng": c[1], "distance_m": round(dist)})
        sales.sort(key=lambda s: (s["date"] or "", s["price"]), reverse=True)
        latest = sales[0]["date"] if sales else None
        return {
            "since": since.isoformat(),
            "latest": latest,
            "radius_m": round(radius_m),
            "outcodes": outcodes,
            "stats": summarise_prices(sales),
            "sales": sales,
        }
