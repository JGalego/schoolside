"""How sought-after each school is, from DfE's applications and offers statistics.

Every June DfE publishes, for each state school's main intake (Reception or Year 7), how many
families named it as a preference and how many places it offered on national offer day. The
school-level file covers every year since 2014 in one CSV of about 70 MB; this keeps the latest
year for London's schools, and the first-preference figures of a few years before it.

It is extra information: if it cannot be had, the site is built without it, or with the cached
copy, and says so.
"""

from __future__ import annotations

import asyncio
import csv
import json
import logging
import re
import time
from html import unescape
from pathlib import Path

import httpx

from .config import DEMAND_PAGE, REFRESH_AFTER_DAYS

log = logging.getLogger(__name__)

DEMAND_FILE = "demand_london.json"
HISTORY_YEARS = 3  # earlier years kept beside the latest, to show which way a school is going

# The figures kept for a school, by the name of their column in DfE's file.
FIGURES = {
    "first_preferences": "times_put_as_1st_preference",
    "places_offered": "total_number_places_offered",
    "all_preferences": "times_put_as_any_preferred_school",
    "first_preference_offers": "number_1st_preference_offers",
}
NEEDED = {"time_period", "school_urn", "entry_year", *FIGURES.values()}

_LINK = re.compile(r'<a[^>]+href="(https://[^"]+/api/releases/[0-9a-f-]+/files/[0-9a-f-]+)"[^>]*>(.*?)</a>', re.S | re.I)


def find_school_level_file(html: str) -> tuple[str, str] | None:
    """The address and title of the school-level file among a release page's downloads."""
    for url, label in _LINK.findall(html):
        title = " ".join(unescape(re.sub(r"<[^>]+>", " ", label)).split())
        if "school level" in title.lower():
            return url, re.sub(r"^Download\s+|\s*\((?:csv|zip)[^)]*\)$", "", title, flags=re.I)
    return None


def _count(text: str | None) -> int | None:
    try:
        return int(float(text)) if text not in (None, "") else None
    except ValueError:  # "z", "c", "n/a": not applicable or suppressed
        return None


def process_demand(path: Path, urns: set[int]) -> dict:
    """The latest year's figures for the schools in `urns`: `{"year": 2026, "schools": {urn: [...]}}`.

    A school has one entry per intake (an all-through school has Reception and Year 7). Where
    DfE splits an intake over two rows, they are added together.
    """
    totals: dict[tuple[int, str], dict[int, list[int]]] = {}  # (urn, intake) -> entry year -> figures
    with open(path, encoding="utf-8-sig", errors="replace", newline="") as fh:
        reader = csv.DictReader(fh)
        if not NEEDED <= set(reader.fieldnames or []):
            raise ValueError("DfE's applications and offers file is not in the expected format")
        for row in reader:
            urn = _count(row["school_urn"])
            if urn not in urns:
                continue
            year = _count(row["time_period"][:4])  # "202627" is entry in September 2026
            figures = [_count(row[column]) for column in FIGURES.values()]
            if year is None or None in figures:
                continue
            kept = totals.setdefault((urn, row["entry_year"]), {}).setdefault(year, [0] * len(FIGURES))
            for i, n in enumerate(figures):
                kept[i] += n

    latest = max((year for years in totals.values() for year in years), default=None)
    schools: dict[int, list[dict]] = {}
    for (urn, intake), years in sorted(totals.items()):
        if latest not in years:
            continue  # no longer takes children at that age, or no figures this year
        schools.setdefault(urn, []).append({
            "entry": intake,
            "year": latest,
            **dict(zip(FIGURES, years[latest])),
            # [entry year, first preferences, places offered] for the years before
            "history": [[y, *years[y][:2]] for y in sorted(years) if latest - HISTORY_YEARS <= y < latest],
        })
    return {"year": latest, "schools": schools}


async def latest_file(client: httpx.AsyncClient) -> tuple[str, str]:
    """Where DfE's newest school-level file is, and what it is called."""
    page = await client.get(DEMAND_PAGE)  # redirects to the latest release
    page.raise_for_status()
    downloads = await client.get(f"{str(page.url).rstrip('/')}/explore")
    downloads.raise_for_status()
    found = find_school_level_file(downloads.text)
    if not found:
        raise RuntimeError("no school-level file is listed on DfE's release page")
    return found


class Demand:
    """Application figures for London's schools, from a cached file or a fresh download."""

    def __init__(self, data_dir: Path, client: httpx.AsyncClient | None):
        self.data_dir = data_dir
        self.client = client
        self.data: dict | None = None
        self.message: str | None = None  # why the figures are missing or may be out of date

    def for_school(self, urn: int) -> list[dict] | None:
        return (self.data or {}).get("schools", {}).get(str(urn))

    def meta(self) -> dict | None:
        if not self.data:
            return None
        return {"year": self.data["year"], "title": self.data.get("title"), "source": DEMAND_PAGE}

    async def load(self, urns: set[int], force: bool = False) -> None:
        path = self.data_dir / DEMAND_FILE
        cached = None
        if not force:
            try:
                cached = json.loads(path.read_text())
            except (OSError, ValueError):
                cached = None
        if cached:
            self.data = cached
            if time.time() - cached.get("fetched_at", 0) <= REFRESH_AFTER_DAYS * 86400:
                return
        try:
            await self._refresh(path, urns, cached)
        except Exception as exc:  # the site works without these figures; keep any cached ones
            log.warning("DfE's application figures could not be downloaded: %s", exc)
            if self.data:
                self.message = f"School application figures could not be refreshed ({exc}); using those for September {self.data['year']} entry."
            else:
                self.message = f"School application figures are missing: DfE's file could not be downloaded ({exc})."

    async def _refresh(self, path: Path, urns: set[int], cached: dict | None) -> None:
        assert self.client is not None
        url, title = await latest_file(self.client)
        if cached and cached.get("source_url") == url:
            payload = {**cached, "fetched_at": time.time()}  # the same file as last time: nothing new to read
        else:
            raw = self.data_dir / "raw" / "demand.csv"
            raw.parent.mkdir(parents=True, exist_ok=True)
            log.info("Downloading DfE's school applications and offers from %s", url)
            async with self.client.stream("GET", url, timeout=httpx.Timeout(900, connect=30)) as resp:
                resp.raise_for_status()
                with open(raw, "wb") as fh:
                    async for chunk in resp.aiter_bytes(1 << 16):
                        fh.write(chunk)
            try:
                parsed = await asyncio.to_thread(process_demand, raw, urns)
            finally:
                raw.unlink(missing_ok=True)
            if not parsed["schools"]:
                raise ValueError("no London schools found in DfE's applications and offers file")
            payload = {
                "year": parsed["year"],
                "title": title,
                "source_url": url,
                "fetched_at": time.time(),
                "schools": {str(urn): entries for urn, entries in parsed["schools"].items()},
            }
            log.info("Application figures for %d London schools, September %s entry", len(payload["schools"]), payload["year"])
        tmp = path.with_suffix(".tmp")
        tmp.write_text(json.dumps(payload, separators=(",", ":")))
        tmp.replace(path)
        self.data = payload
