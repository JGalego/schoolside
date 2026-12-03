"""Are the data on the live site still current?

Reads the live `api/v1/index.json` and fails if a source's date is older than that source's
publishing calendar allows, if a figure is missing, or if the build recorded a warning. The
deploy workflow runs it after every build, so that a publisher that stops publishing, or a
build that keeps picking up an old file, does not go unnoticed.

Prints what is wrong and exits 1; exits 0 when everything is current.

Usage: python scripts/check_freshness.py https://schoolside.co.uk
"""

from __future__ import annotations

import json
import sys
import time
import urllib.request
from datetime import date, datetime

INDEX = "api/v1/index.json"

REGISTER_DAYS = 14  # DfE's extract is daily and the site is rebuilt weekly: two missed builds
OFSTED_DAYS = 75  # monthly, published some weeks after the date it runs to
RENTS_MONTHS = 3  # monthly, published the month after the one it covers

# Yearly figures: (month, day, years later) by which those of a year should be on the site.
# Each leaves some weeks after DfE's usual release of the school-level file.
APPLICATIONS_DUE = (8, 1, 0)  # for entry that September: published in June
GCSE_DUE = (12, 1, 0)  # for that summer's exams: published in October
PRIMARY_DUE = (2, 1, 1)  # for that summer's tests: school figures are published in December


def expected_year(today: date, due: tuple[int, int, int]) -> int:
    """The latest year whose figures should be on the site by `today`."""
    month, day, years_later = due
    year = today.year - years_later
    return year if (today.month, today.day) >= (month, day) else year - 1


def _too_old(label: str, text, fmt: str, limit: int, today: date) -> str | None:
    try:
        when = datetime.strptime(text, fmt).date()
    except (TypeError, ValueError):
        return f"{label}: no readable date ({text!r})"
    age = (today - when).days
    return f"{label}: {text} is {age} days old (limit {limit})" if age > limit else None


def _rents_too_old(text, today: date) -> str | None:
    try:
        month = datetime.strptime(text, "%Y-%m")
    except (TypeError, ValueError):
        return f"Borough rents: no readable month ({text!r})"
    age = (today.year - month.year) * 12 + today.month - month.month
    return f"Borough rents: {text} is {age} months old (limit {RENTS_MONTHS})" if age > RENTS_MONTHS else None


def _year_behind(label: str, year, due: tuple[int, int, int], today: date) -> str | None:
    expected = expected_year(today, due)
    if not isinstance(year, int):
        return f"{label}: missing (expected {expected})"
    return f"{label}: {year} is the latest (expected {expected})" if year < expected else None


def problems(meta: dict, today: date) -> list[str]:
    """Everything out of date, missing or warned about in the `meta` of the API's index."""
    results = meta.get("results_years") or {}
    found = [
        _too_old("School register", meta.get("gias_date"), "%Y-%m-%d", REGISTER_DAYS, today),
        _too_old("Ofsted outcomes", meta.get("ofsted_as_at"), "%d %B %Y", OFSTED_DAYS, today),
        _rents_too_old(meta.get("rents_month"), today),
        _year_behind("Applications and offers", meta.get("demand_year"), APPLICATIONS_DUE, today),
        _year_behind("GCSE results", results.get("ks4"), GCSE_DUE, today),
        _year_behind("Primary school results", results.get("ks2"), PRIMARY_DUE, today),
    ]
    warnings = [f"Build warning: {w}" for w in meta.get("warnings") or []]
    return [p for p in found if p] + warnings


def fetch_meta(base_url: str) -> dict:
    # A changing query string keeps a CDN from answering with an old copy.
    url = f"{base_url.rstrip('/')}/{INDEX}?nocache={int(time.time())}"
    request = urllib.request.Request(url, headers={"Cache-Control": "no-cache", "User-Agent": "schoolside-site-check"})
    with urllib.request.urlopen(request, timeout=30) as resp:
        meta = json.load(resp)["meta"]
    if not isinstance(meta, dict):
        raise ValueError("`meta` is not an object")
    return meta


def main(argv: list[str]) -> int:
    if len(argv) != 2:
        print(__doc__, file=sys.stderr)
        return 2
    try:
        meta = fetch_meta(argv[1])
    except (OSError, ValueError, KeyError, TypeError) as exc:
        print(f"Could not read {INDEX} from {argv[1]}: {exc}")
        return 1
    found = problems(meta, date.today())
    if not found:
        print(f"The data on {argv[1]} are current.")
        return 0
    print(f"The data on {argv[1]} need a look:")
    for p in found:
        print(f"  {p}")
    return 1


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
