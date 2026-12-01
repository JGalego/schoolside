"""Average private rents for London boroughs, from the ONS Price Index of Private Rents.

This is area-level open data (monthly average rent by number of bedrooms and by
property type), not individual lettings: no open dataset of those exists.
"""

from __future__ import annotations

import asyncio
import json
import logging
import re
import time
from datetime import datetime
from pathlib import Path

import httpx

from .config import ONS_BASE, PIPR_LANDING, REFRESH_AFTER_DAYS

log = logging.getLogger(__name__)

RENTS_FILE = "rents_london.json"
LONDON = "London"

# Rent columns in the workbook's "Table 1", by the key the app uses.
BEDROOMS = {"1": "one bed", "2": "two bed", "3": "three bed", "4": "four or more bed"}
TYPES = {"detached": "detached", "semi": "semidetached", "terraced": "terraced", "flat": "flat maisonette"}


def _price(value) -> int | None:
    return round(value) if isinstance(value, (int, float)) and value > 0 else None


def _pct(value) -> float | None:
    return round(value, 1) if isinstance(value, (int, float)) else None


def parse_workbook(path: Path) -> dict:
    """Latest-month rents for each London borough (and London overall) from the ONS workbook."""
    import openpyxl  # imported here: it is only needed when the data is refreshed

    wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    try:
        rows = wb["Table 1"].iter_rows(values_only=True)
        header: list[str] | None = None
        for row in rows:
            if row and row[0] == "Time period":
                header = [str(h).strip() if h is not None else "" for h in row]
                break
        if header is None:
            raise ValueError("The ONS rents workbook is not in the expected format")
        col = {name: i for i, name in enumerate(header)}
        needed = ["Area code", "Area name", "Rental price", "Annual change"]
        if any(n not in col for n in needed):
            raise ValueError("The ONS rents workbook is missing expected columns")

        latest: dict[str, tuple] = {}
        month: datetime | None = None
        for row in rows:
            name, code = row[col["Area name"]], row[col["Area code"]] or ""
            if not (str(code).startswith("E09") or name == LONDON):
                continue
            when = row[0]
            if not isinstance(when, datetime):
                continue
            if month is None or when > month:
                month, latest = when, {}
            if when == month:
                latest[name] = row
    finally:
        wb.close()

    def get(row: tuple, column: str):
        i = col.get(column)
        return row[i] if i is not None else None

    areas: dict[str, dict] = {}
    for name, row in latest.items():
        areas[name] = {
            "code": row[col["Area code"]],
            "all": _price(get(row, "Rental price")),
            "annual": {"all": _pct(get(row, "Annual change"))}
            | {k: _pct(get(row, f"Annual change {v}")) for k, v in BEDROOMS.items()},
            "beds": {k: _price(get(row, f"Rental price {v}")) for k, v in BEDROOMS.items()},
            "types": {k: _price(get(row, f"Rental price {v}")) for k, v in TYPES.items()},
        }
    if not any(n != LONDON for n in areas) or month is None:
        raise ValueError("No London boroughs found in the ONS rents workbook")
    return {"month": f"{month:%Y-%m}", "areas": areas}


_EDITION_DATE = re.compile(r"/(\d{1,2})([a-z]+)(\d{4})$")


def _edition_key(uri: str) -> datetime:
    """ONS edition URIs end in a date such as `18november2026`; unparseable ones sort first."""
    m = _EDITION_DATE.search(uri)
    if m:
        try:
            return datetime.strptime(f"{m.group(1)} {m.group(2).title()} {m.group(3)}", "%d %B %Y")
        except ValueError:
            pass
    return datetime.min


async def latest_workbook(client: httpx.AsyncClient) -> tuple[str, str | None]:
    """URL of the newest workbook, and its release date, via ONS's JSON view of the dataset page."""
    landing = await client.get(f"{ONS_BASE}{PIPR_LANDING}/data")
    landing.raise_for_status()
    editions = [d["uri"] for d in landing.json().get("datasets", []) if d.get("uri")]
    if not editions:
        raise RuntimeError("no editions listed for the ONS Price Index of Private Rents")
    uri = max(editions, key=_edition_key)
    edition = await client.get(f"{ONS_BASE}{uri}/data")
    edition.raise_for_status()
    meta = edition.json()
    files = [d["file"] for d in meta.get("downloads", []) if str(d.get("file", "")).endswith((".xlsx", ".xls"))]
    if not files:
        raise RuntimeError("the latest ONS rents edition has no spreadsheet")
    released = (meta.get("description", {}).get("releaseDate") or "")[:10] or None
    return f"{ONS_BASE}/file?uri={uri}/{files[0]}", released


class Rents:
    """Borough rent figures, cached on disk and refreshed in the background."""

    def __init__(self, data_dir: Path, client: httpx.AsyncClient | None):
        self.data_dir = data_dir
        self.client = client
        self.state = "loading"  # loading | ready | error
        self.message: str | None = None
        self.data: dict | None = None
        self._lock = asyncio.Lock()

    def install(self, data: dict) -> None:
        self.data = data
        self.state, self.message = "ready", None

    async def load(self, force: bool = False) -> None:
        async with self._lock:
            path = self.data_dir / RENTS_FILE
            cached = None
            if not force:
                try:
                    cached = json.loads(path.read_text())
                except (OSError, ValueError):
                    cached = None
            if cached:
                self.install(cached)
                if time.time() - cached.get("fetched_at", 0) <= REFRESH_AFTER_DAYS * 86400:
                    return
            try:
                await self._refresh(path)
            except Exception as exc:  # the app works without rents; keep any cached figures
                log.warning("Borough rents could not be downloaded: %s", exc)
                if not self.data:
                    self.state, self.message = "error", f"Could not download the ONS rent figures: {exc}"

    async def _refresh(self, path: Path) -> None:
        assert self.client is not None
        url, released = await latest_workbook(self.client)
        raw = self.data_dir / "raw" / "pipr.xlsx"
        raw.parent.mkdir(parents=True, exist_ok=True)
        log.info("Downloading ONS private rents from %s", url)
        async with self.client.stream("GET", url, timeout=httpx.Timeout(600, connect=30)) as resp:
            resp.raise_for_status()
            with open(raw, "wb") as fh:
                async for chunk in resp.aiter_bytes(1 << 16):
                    fh.write(chunk)
        try:
            parsed = await asyncio.to_thread(parse_workbook, raw)
        finally:
            raw.unlink(missing_ok=True)
        payload = {**parsed, "released": released, "source_url": url, "fetched_at": time.time()}
        tmp = path.with_suffix(".tmp")
        tmp.write_text(json.dumps(payload, separators=(",", ":")))
        tmp.replace(path)
        self.install(payload)
        log.info("Borough rents loaded for %s (%d areas)", parsed["month"], len(parsed["areas"]))

    def payload(self) -> dict:
        if not self.data:
            return {"state": self.state, "message": self.message}
        london = self.data["areas"].get(LONDON)
        return {
            "state": "ready",
            "month": self.data["month"],
            "released": self.data.get("released"),
            "source_page": f"{ONS_BASE}{PIPR_LANDING}",
            "london": london,
            "boroughs": {n: a for n, a in self.data["areas"].items() if n != LONDON},
        }
