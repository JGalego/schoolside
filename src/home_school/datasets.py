"""Download and cache the London subset of the DfE school register and Ofsted outcomes."""

from __future__ import annotations

import asyncio
import csv
import json
import logging
import time
from datetime import date, timedelta
from pathlib import Path

import httpx

from . import ofsted
from .config import GIAS_URL, OFSTED_DATASET_API, REFRESH_AFTER_DAYS
from .geo import bng_to_latlng

log = logging.getLogger(__name__)

SCHOOLS_FILE = "london_schools.json"
OFSTED_FILE = "ofsted_london.json"

# Establishment groups that are not schools a family would apply to.
EXCLUDED_GROUPS = {"Universities", "Other types"}


def _int(text: str | None) -> int | None:
    try:
        return int(float(text)) if text not in (None, "") else None
    except ValueError:
        return None


def _float(text: str | None) -> float | None:
    try:
        return float(text) if text not in (None, "") else None
    except ValueError:
        return None


def phase_group(phase: str, type_name: str, low: int | None, high: int | None) -> str:
    """A small set of phases for colouring and filtering."""
    t = type_name.lower()
    if "special" in t or "pupil referral" in t or "alternative provision" in t:
        return "Special / AP"
    if phase in ("Primary", "Middle deemed primary"):
        return "Primary"
    if phase in ("Secondary", "Middle deemed secondary"):
        return "Secondary"
    if phase in ("All-through", "Nursery", "16 plus"):
        return phase
    if low is not None and high is not None:  # e.g. independent schools have no phase
        if high <= 5:
            return "Nursery"
        if high <= 13 and low < 11:
            return "Primary"
        if low >= 16:
            return "16 plus"
        if low >= 10:
            return "Secondary"
        return "All-through"
    return "Other"


def _website(url: str) -> str | None:
    url = url.strip()
    if not url:
        return None
    return url if url.lower().startswith(("http://", "https://")) else f"https://{url}"


def process_gias(path: Path) -> list[dict]:
    """Read the national GIAS extract and keep open London schools."""
    schools: list[dict] = []
    grid: list[tuple[int, float, float]] = []
    with open(path, encoding="cp1252", errors="replace", newline="") as fh:
        reader = csv.DictReader(fh)
        if not reader.fieldnames or "URN" not in reader.fieldnames:
            raise ValueError("The school register download is not in the expected format")
        for row in reader:
            if row.get("GOR (name)") != "London":
                continue
            if not (row.get("EstablishmentStatus (name)") or "").startswith("Open"):
                continue
            if row.get("EstablishmentTypeGroup (name)") in EXCLUDED_GROUPS:
                continue
            low, high = _int(row.get("StatutoryLowAge")), _int(row.get("StatutoryHighAge"))
            head = " ".join(
                p for p in (row.get("HeadTitle (name)"), row.get("HeadFirstName"), row.get("HeadLastName"))
                if p and p != "Not applicable"
            )
            school = {
                "urn": int(row["URN"]),
                "name": row["EstablishmentName"].strip(),
                "la": row.get("LA (name)") or None,
                "type": row.get("TypeOfEstablishment (name)") or None,
                "type_group": row.get("EstablishmentTypeGroup (name)") or None,
                "phase": row.get("PhaseOfEducation (name)") or None,
                "phase_group": phase_group(
                    row.get("PhaseOfEducation (name)") or "", row.get("TypeOfEstablishment (name)") or "", low, high
                ),
                "age_low": low,
                "age_high": high,
                "gender": row.get("Gender (name)") or None,
                "religion": row.get("ReligiousCharacter (name)") or None,
                "admissions": row.get("AdmissionsPolicy (name)") or None,
                "nursery": row.get("NurseryProvision (name)") or None,
                "sixth_form": row.get("OfficialSixthForm (name)") or None,
                "pupils": _int(row.get("NumberOfPupils")),
                "capacity": _int(row.get("SchoolCapacity")),
                "fsm_pct": _float(row.get("PercentageFSM")),
                "street": row.get("Street") or None,
                "locality": row.get("Locality") or None,
                "address3": row.get("Address3") or None,
                "town": row.get("Town") or None,
                "postcode": (row.get("Postcode") or "").strip().upper() or None,
                "website": _website(row.get("SchoolWebsite") or ""),
                "phone": row.get("TelephoneNum") or None,
                "head": head or None,
                "trust": row.get("Trusts (name)") or None,
                "ward": row.get("AdministrativeWard (name)") or None,
                "inspectorate": row.get("InspectorateName (name)") or None,
                "lat": None,
                "lng": None,
            }
            # Tidy "Not applicable"/"Does not apply" values for display.
            for key in ("religion", "admissions", "nursery", "sixth_form", "trust"):
                if school[key] in ("Not applicable", "Does not apply", "None"):
                    school[key] = None
            e, n = _float(row.get("Easting")), _float(row.get("Northing"))
            if e and n:
                grid.append((len(schools), e, n))
            schools.append(school)

    coords = bng_to_latlng([g[1] for g in grid], [g[2] for g in grid])
    for (idx, _, _), (lat, lng) in zip(grid, coords):
        schools[idx]["lat"], schools[idx]["lng"] = lat, lng
    return schools


def process_ofsted(path: Path, urns: set[int]) -> dict[int, dict]:
    rows: dict[int, dict] = {}
    with open(path, encoding="utf-8-sig", errors="replace", newline="") as fh:
        reader = csv.DictReader(fh)
        if not reader.fieldnames or "URN" not in reader.fieldnames:
            raise ValueError("The Ofsted download is not in the expected format")
        for row in reader:
            urn = _int(row.get("URN"))
            if urn in urns:
                rows[urn] = ofsted.compact_row(row)
    return rows


def _write_json(path: Path, payload: dict) -> None:
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(payload, separators=(",", ":")))
    tmp.replace(path)


def _read_json(path: Path) -> dict | None:
    try:
        return json.loads(path.read_text())
    except (OSError, ValueError):
        return None


def _stale(cached: dict) -> bool:
    return time.time() - cached.get("fetched_at", 0) > REFRESH_AFTER_DAYS * 86400


class Datasets:
    """London schools with their Ofsted outcomes, from cached files or fresh downloads."""

    def __init__(self, data_dir: Path, client: httpx.AsyncClient | None):
        self.data_dir = data_dir
        self.client = client
        self.schools: dict[int, dict] = {}
        self.ofsted_rows: dict[int, dict] = {}
        self.summaries: dict[int, dict] = {}
        self.gias_date: str | None = None
        self.ofsted_as_at: str | None = None
        self.warnings: list[str] = []

    # --- loading -------------------------------------------------------------

    def load_records(self, schools: list[dict], ofsted_rows: dict[int, dict] | None = None) -> None:
        """Install school records (and optionally Ofsted rows) and work out each school's summary."""
        self.schools = {s["urn"]: s for s in schools}
        if ofsted_rows is not None:
            self.ofsted_rows = ofsted_rows
        self.summaries = {
            urn: ofsted.summarise(urn, self.ofsted_rows.get(urn), s.get("inspectorate"))
            for urn, s in self.schools.items()
        }

    async def load(self, force: bool = False) -> None:
        """Use cached files that are recent enough, download the rest.

        A download that fails falls back to the older cache with a warning. With no cache
        (or `force`) it raises, so a build never publishes a site with missing data.
        """
        self.data_dir.mkdir(parents=True, exist_ok=True)
        cached_schools = _read_json(self.data_dir / SCHOOLS_FILE)
        cached_ofsted = _read_json(self.data_dir / OFSTED_FILE)

        schools_payload = cached_schools
        refreshed = False
        if force or not cached_schools or _stale(cached_schools):
            try:
                schools_payload = await self._refresh_schools()
                refreshed = True
            except Exception as exc:
                if force or not cached_schools:
                    raise
                log.warning("School register download failed: %s", exc)
                self._warn(f"School register refresh failed ({exc}); using data from {cached_schools.get('source_date')}.")
        assert schools_payload is not None
        self.gias_date = schools_payload.get("source_date")
        schools = schools_payload["schools"]
        urns = {s["urn"] for s in schools}

        ofsted_payload = cached_ofsted
        if force or refreshed or not cached_ofsted or _stale(cached_ofsted):
            try:
                ofsted_payload = await self._refresh_ofsted(urns)
            except Exception as exc:
                if force or not cached_ofsted:
                    raise
                log.warning("Ofsted download failed: %s", exc)
                self._warn(f"Ofsted data could not be refreshed ({exc}); using data as at {cached_ofsted.get('as_at')}.")
        assert ofsted_payload is not None
        self.ofsted_as_at = ofsted_payload.get("as_at")
        rows = {int(k): v for k, v in ofsted_payload.get("rows", {}).items()}
        self.load_records(schools, rows)
        log.info("%d London schools; Ofsted outcomes as at %s", len(self.schools), self.ofsted_as_at)

    def _warn(self, message: str) -> None:
        if message not in self.warnings:
            self.warnings.append(message)

    async def _download(self, url: str, dest: Path, label: str) -> None:
        assert self.client is not None
        dest.parent.mkdir(parents=True, exist_ok=True)
        tmp = dest.with_suffix(".part")
        timeout = httpx.Timeout(900, connect=30)
        async with self.client.stream("GET", url, timeout=timeout) as resp:
            resp.raise_for_status()
            log.info("%s from %s", label, url)
            done = 0
            with open(tmp, "wb") as fh:
                async for chunk in resp.aiter_bytes(1 << 16):
                    fh.write(chunk)
                    done += len(chunk)
        tmp.replace(dest)
        log.info("%s: done, %.0f MB", label, done / 1e6)

    async def _refresh_schools(self) -> dict:
        raw = self.data_dir / "raw" / "gias.csv"
        today = date.today()
        last_error: Exception | None = None
        for back in range(8):  # the extract is dated; today's may not be published yet
            day = today - timedelta(days=back)
            url = GIAS_URL.format(date=day.strftime("%Y%m%d"))
            try:
                await self._download(url, raw, "Downloading the DfE school register")
            except httpx.HTTPStatusError as exc:
                last_error = exc
                continue
            log.info("Processing the school register")
            schools = await asyncio.to_thread(process_gias, raw)
            raw.unlink(missing_ok=True)
            if not schools:
                raise ValueError("No London schools found in the school register")
            payload = {"source_date": day.isoformat(), "fetched_at": time.time(), "schools": schools}
            _write_json(self.data_dir / SCHOOLS_FILE, payload)
            return payload
        raise RuntimeError(f"no recent extract available ({last_error})")

    async def _refresh_ofsted(self, urns: set[int]) -> dict:
        assert self.client is not None
        log.info("Finding the latest Ofsted inspection outcomes")
        resp = await self.client.get(OFSTED_DATASET_API)
        resp.raise_for_status()
        attachments = resp.json().get("details", {}).get("attachments", [])
        latest = ofsted.pick_latest_attachment(attachments)
        if not latest:
            raise RuntimeError("no 'latest inspections' file listed on GOV.UK")
        attachment, as_at = latest
        raw = self.data_dir / "raw" / "ofsted.csv"
        await self._download(attachment["url"], raw, "Downloading Ofsted inspection outcomes")
        rows = await asyncio.to_thread(process_ofsted, raw, urns)
        raw.unlink(missing_ok=True)
        payload = {
            "as_at": f"{as_at.day} {as_at:%B %Y}",
            "source_url": attachment["url"],
            "fetched_at": time.time(),
            "rows": {str(k): v for k, v in rows.items()},
        }
        _write_json(self.data_dir / OFSTED_FILE, payload)
        return payload
