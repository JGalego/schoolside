"""Exam results for each school, from DfE's school-level performance statistics.

Two of DfE's data sets, each a CSV with a row per school, year, subject and group of pupils:

* key stage 2, the tests at the end of primary school: the share of pupils meeting the expected
  standard in reading, writing and maths, and the average scaled scores;
* key stage 4, GCSEs: Attainment 8, and the share with grade 5 or above in English and maths.

They are large (hundreds of megabytes) and change once or twice a year, so only the figures for
London's schools are kept, and a file is not downloaded again while the release still lists the
same one. A release that has no school-level figures yet (they follow the national ones by a
few weeks) is skipped for the one before it.

Results say as much about a school's intake as about its teaching, so they are shown only for
mainstream state schools, where they can be read side by side. Independent schools are left
out because many enter pupils for exams these measures do not count.

It is extra information: if it cannot be had, the site is built without it and says so.
"""

from __future__ import annotations

import asyncio
import csv
import json
import logging
import re
import statistics
import time
from html import unescape
from pathlib import Path

import httpx

from .config import DATA_SET_CSV_URL, KS2_PAGE, KS4_PAGE, REFRESH_AFTER_DAYS

log = logging.getLogger(__name__)

RESULTS_FILE = "results_london.json"
HISTORY_YEARS = 2  # earlier years kept beside the latest
RELEASES_TRIED = 4  # how far back to look for a release that has school-level figures
MAINSTREAM = {"Primary", "Secondary", "All-through"}

_DATA_SET = re.compile(r'<a[^>]+href="[^"]*/data-catalogue/data-set/([0-9a-f-]{36})"[^>]*>(.*?)</a>', re.S | re.I)
_SUPPRESSED = {"", "z", "x", "c", "u", "low", "supp", "ne", "np", "na", "n/a"}


def find_school_data_set(html: str) -> tuple[str, str] | None:
    """The id and title of the school-level performance data set among a release's data sets."""
    for data_set, label in _DATA_SET.findall(html):
        title = " ".join(unescape(re.sub(r"<[^>]+>", " ", label)).split())
        title = re.sub(r"^Data set information page for\s+", "", title, flags=re.I)
        lowered = title.lower()
        if "institution" not in lowered or "performance" not in lowered:
            continue
        if any(word in lowered for word in ("local authority", "trust")):
            continue  # the same measures for councils and academy trusts
        return data_set, title
    return None


def release_slugs(html: str, page: str) -> list[str]:
    """The releases a publication's "releases" page lists, newest first."""
    path = page.split("//", 1)[-1].split("/", 1)[-1].rstrip("/")
    slugs = set(re.findall(rf"/{re.escape(path)}/(\d{{4}}-\d{{2}}[0-9a-z-]*)", html))
    return sorted(slugs, reverse=True)  # "2025-26-provisional" > "2024-25-revised" > "2024-25"


def _number(text: str | None) -> float | None:
    if text is None or text.strip().lower() in _SUPPRESSED:
        return None
    try:
        return float(text.strip().rstrip("%"))
    except ValueError:
        return None


def _tidy(value: float | None) -> float | int | None:
    """69.0 as 69, so the file stays small and the page does not show a pointless ".0"."""
    if value is None:
        return None
    return int(value) if value == int(value) else round(value, 2)


def _exam_year(time_period: str) -> int | None:
    """"202526" is the school year 2025/26, whose exams are sat in the summer of 2026."""
    return int(time_period[:4]) + 1 if re.fullmatch(r"\d{6}", time_period or "") else None


def _rows(path: Path, needed: set[str]):
    with open(path, encoding="utf-8-sig", errors="replace", newline="") as fh:
        reader = csv.DictReader(fh)
        if not needed <= set(reader.fieldnames or []):
            raise ValueError("DfE's results file is not in the expected format")
        yield from reader


def process_ks2(path: Path, urns: set[int]) -> dict:
    """End-of-primary results for the schools in `urns`: `{"year": 2025, "schools": {urn: {...}}}`."""
    needed = {
        "time_period", "school_urn", "breakdown_topic", "breakdown", "subject",
        "expected_standard_pupil_percent", "higher_standard_pupil_percent", "average_scaled_score",
    }
    years: dict[int, dict[int, dict]] = {}  # urn -> exam year -> figures
    for row in _rows(path, needed):
        if row["breakdown_topic"] != "All pupils" or row["breakdown"] != "Total":
            continue
        urn, year = _number(row["school_urn"]), _exam_year(row["time_period"])
        if urn not in urns or year is None:
            continue
        kept = years.setdefault(int(urn), {}).setdefault(year, {})
        subject = row["subject"]
        if subject == "Reading, writing and maths":
            kept["expected"] = _number(row["expected_standard_pupil_percent"])
            kept["higher"] = _number(row["higher_standard_pupil_percent"])
        elif subject in ("Reading", "Maths"):
            kept[subject.lower()] = _number(row["average_scaled_score"])

    def has_figures(figures: dict) -> bool:
        return figures.get("expected") is not None

    latest = max((y for by_year in years.values() for y, f in by_year.items() if has_figures(f)), default=None)
    schools = {}
    for urn, by_year in sorted(years.items()):
        now = by_year.get(latest)
        if not now or not has_figures(now):
            continue
        schools[urn] = {
            "year": latest,
            **{key: _tidy(now.get(key)) for key in ("expected", "higher", "reading", "maths")},
            # [exam year, % meeting the expected standard] for the years before
            "history": [
                [y, _tidy(by_year[y]["expected"])]
                for y in sorted(by_year)
                if latest - HISTORY_YEARS <= y < latest and has_figures(by_year[y])
            ],
        }
    return {"year": latest, "schools": schools}


def process_ks4(path: Path, urns: set[int]) -> dict:
    """GCSE results for the schools in `urns`: `{"year": 2026, "provisional": True, "schools": {...}}`."""
    needed = {
        "time_period", "school_urn", "version", "breakdown_topic", "pupil_count", "attainment8_average",
        "engmath_95_percent", "engmath_94_percent", "progress8_average", "progress8_lower_95_ci", "progress8_upper_95_ci",
    }
    years: dict[int, dict[int, dict]] = {}
    versions: dict[int, str] = {}
    for row in _rows(path, needed):
        if row["breakdown_topic"] != "Total":
            continue
        urn, year = _number(row["school_urn"]), _exam_year(row["time_period"])
        if urn not in urns or year is None:
            continue
        versions[year] = row["version"]
        years.setdefault(int(urn), {})[year] = {
            "pupils": _number(row["pupil_count"]),
            "attainment8": _number(row["attainment8_average"]),
            "grade5": _number(row["engmath_95_percent"]),
            "grade4": _number(row["engmath_94_percent"]),
            "progress8": [_number(row[c]) for c in ("progress8_average", "progress8_lower_95_ci", "progress8_upper_95_ci")],
        }

    def has_figures(figures: dict) -> bool:
        return figures["attainment8"] is not None and figures["grade5"] is not None

    latest = max((y for by_year in years.values() for y, f in by_year.items() if has_figures(f)), default=None)
    schools = {}
    for urn, by_year in sorted(years.items()):
        now = by_year.get(latest)
        if not now or not has_figures(now):
            continue
        entry = {
            "year": latest,
            "pupils": _tidy(now["pupils"]),
            **{key: _tidy(now[key]) for key in ("attainment8", "grade5", "grade4")},
            # [exam year, Attainment 8, % with grade 5 or above in English and maths] for the years before
            "history": [
                [y, _tidy(by_year[y]["attainment8"]), _tidy(by_year[y]["grade5"])]
                for y in sorted(by_year)
                if latest - HISTORY_YEARS <= y < latest and has_figures(by_year[y])
            ],
        }
        # Progress 8 is not worked out every year (there was no baseline for the pupils who
        # missed their primary tests in 2020 and 2021), so the newest one may be older.
        scored = [y for y in sorted(by_year, reverse=True) if by_year[y]["progress8"][0] is not None]
        if scored:
            score, low, high = by_year[scored[0]]["progress8"]
            entry["progress8"] = {"year": scored[0], "score": _tidy(score), "low": _tidy(low), "high": _tidy(high)}
        schools[urn] = entry
    return {"year": latest, "provisional": versions.get(latest, "").lower() == "provisional", "schools": schools}


# What is fetched for each stage: the publication's page, how to read its file, and the figures
# whose middle value across London goes beside a school's own.
STAGES = {
    "ks2": {"page": KS2_PAGE, "process": process_ks2, "medians": ("expected", "higher"), "phases": {"Primary", "All-through"}},
    "ks4": {"page": KS4_PAGE, "process": process_ks4, "medians": ("attainment8", "grade5"), "phases": {"Secondary", "All-through"}},
}


async def latest_data_set(client: httpx.AsyncClient, page: str) -> tuple[str, str]:
    """The id and title of the newest school-level data set of a publication."""

    async def in_release(release: str) -> tuple[str, str] | None:
        explore = await client.get(f"{release}/explore")
        return find_school_data_set(explore.text) if explore.status_code == 200 else None

    front = await client.get(page)  # redirects to the latest release
    front.raise_for_status()
    newest = str(front.url).rstrip("/")
    found = await in_release(newest)
    if found:
        return found
    # The newest release has national figures only, so far: look in the ones before it.
    listing = await client.get(f"{page}/releases")
    listing.raise_for_status()
    older = [f"{page}/{slug}" for slug in release_slugs(listing.text, page) if f"{page}/{slug}" != newest]
    for release in older[: RELEASES_TRIED - 1]:
        found = await in_release(release)
        if found:
            return found
    raise RuntimeError("no school-level data set is listed in DfE's recent releases")


class Results:
    """Exam results for London's schools, from a cached file or a fresh download."""

    def __init__(self, data_dir: Path, client: httpx.AsyncClient | None):
        self.data_dir = data_dir
        self.client = client
        self.data: dict = {}  # stage -> {"year", "title", "data_set", "schools": {urn: {...}}}
        self.messages: list[str] = []  # why a stage's figures are missing or may be out of date

    @staticmethod
    def shown_for(school: dict, stage: str) -> bool:
        """Results are shown for mainstream state schools that teach that stage."""
        return (
            school.get("type_group") != "Independent schools"
            and school.get("phase_group") in MAINSTREAM
            and school.get("phase_group") in STAGES[stage]["phases"]
        )

    def for_school(self, school: dict) -> dict | None:
        found = {}
        for stage in STAGES:
            figures = self.data.get(stage, {}).get("schools", {}).get(str(school["urn"]))
            if figures and self.shown_for(school, stage):
                found[stage] = figures
        return found or None

    def meta(self, records: list[dict]) -> dict | None:
        """The year and source of each stage, and London's middle school for each headline figure."""
        out = {}
        for stage, spec in STAGES.items():
            stored = self.data.get(stage)
            if not stored:
                continue
            shown = [r["results"][stage] for r in records if (r.get("results") or {}).get(stage)]
            medians = {}
            for key in spec["medians"]:
                values = [s[key] for s in shown if s.get(key) is not None]
                if values:
                    medians[key] = _tidy(round(statistics.median(values), 1))
            out[stage] = {
                "year": stored["year"],
                "provisional": bool(stored.get("provisional")),
                "title": stored.get("title"),
                "source": spec["page"],
                "schools": len(shown),
                "median": medians,
            }
        return out or None

    async def load(self, urns: set[int], force: bool = False) -> None:
        path = self.data_dir / RESULTS_FILE
        cached: dict = {}
        if not force:
            try:
                cached = json.loads(path.read_text())
            except (OSError, ValueError):
                cached = {}
        self.data = {stage: cached[stage] for stage in STAGES if isinstance(cached.get(stage), dict)}
        changed = False
        for stage, spec in STAGES.items():
            had = self.data.get(stage)
            if had and time.time() - had.get("fetched_at", 0) <= REFRESH_AFTER_DAYS * 86400:
                continue
            try:
                self.data[stage] = await self._refresh(stage, spec, urns, had)
                changed = True
            except Exception as exc:  # the site works without these figures; keep any cached ones
                log.warning("DfE's %s results could not be downloaded: %s", stage.upper(), exc)
                what = "primary school" if stage == "ks2" else "GCSE"
                if had:
                    self.messages.append(f"The {what} results could not be refreshed ({exc}); using those for summer {had['year']}.")
                else:
                    self.messages.append(f"The {what} results are missing: DfE's file could not be downloaded ({exc}).")
        if changed:
            tmp = path.with_suffix(".tmp")
            tmp.write_text(json.dumps(self.data, separators=(",", ":")))
            tmp.replace(path)

    async def _refresh(self, stage: str, spec: dict, urns: set[int], had: dict | None) -> dict:
        assert self.client is not None
        data_set, title = await latest_data_set(self.client, spec["page"])
        if had and had.get("data_set") == data_set:
            return {**had, "fetched_at": time.time()}  # the same file as last time: nothing new to read
        raw = self.data_dir / "raw" / f"{stage}.csv"
        raw.parent.mkdir(parents=True, exist_ok=True)
        url = DATA_SET_CSV_URL.format(id=data_set)
        log.info("Downloading DfE's %s (%s)", title, url)
        try:
            async with self.client.stream("GET", url, timeout=httpx.Timeout(1800, connect=30)) as resp:
                resp.raise_for_status()
                with open(raw, "wb") as fh:
                    async for chunk in resp.aiter_bytes(1 << 16):
                        fh.write(chunk)
            parsed = await asyncio.to_thread(spec["process"], raw, urns)
        finally:
            raw.unlink(missing_ok=True)
        if not parsed["schools"]:
            raise ValueError(f"no London schools found in DfE's {stage.upper()} results")
        log.info("%s results for %d London schools, summer %s", stage.upper(), len(parsed["schools"]), parsed["year"])
        return {
            "year": parsed["year"],
            "provisional": bool(parsed.get("provisional")),
            "title": title,
            "data_set": data_set,
            "fetched_at": time.time(),
            "schools": {str(urn): figures for urn, figures in parsed["schools"].items()},
        }
