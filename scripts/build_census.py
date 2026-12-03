"""Rebuild web/census.json from the ONS's Census 2021 bulk tables on Nomis.

Residents by age (TS007A), households with dependent children (TS003), tenure (TS054) and
accommodation type (TS044), for the 32 London boroughs, the City of London and London as a
whole. The census was taken on 21 March 2021 and these figures do not change, so the result
is committed and the site's build downloads nothing. Contains public sector information
licensed under the Open Government Licence v3.0.

Usage: uv run python scripts/build_census.py
"""

import csv
import io
import json
import urllib.request
import zipfile
from pathlib import Path

BULK_URL = "https://www.nomisweb.co.uk/output/census/2021/census2021-{table}.zip"
SOURCE_PAGE = "https://www.nomisweb.co.uk/sources/census_2021_bulk"
CENSUS_DAY = "2021-03-21"
LONDON_CODE = "E12000007"
BOROUGH_PREFIX = "E09"  # London boroughs, including the City of London
OUT = Path(__file__).resolve().parent.parent / "web" / "census.json"

# For each figure, the table's columns that add up to it (the names without "; measures: Value").
AGES = {
    "under5": ["Age: Aged 4 years and under"],
    "5to9": ["Age: Aged 5 to 9 years"],
    "10to14": ["Age: Aged 10 to 14 years"],
    "15to19": ["Age: Aged 15 to 19 years"],
    "20to39": [f"Age: Aged {a} to {a + 4} years" for a in (20, 25, 30, 35)],
    "40to64": [f"Age: Aged {a} to {a + 4} years" for a in (40, 45, 50, 55, 60)],
    "65plus": [f"Age: Aged {a} to {a + 4} years" for a in (65, 70, 75, 80)] + ["Age: Aged 85 years and over"],
}
_FAMILY = "Household composition: Single family household: "
WITH_CHILDREN = [
    _FAMILY + "Married or civil partnership couple: Dependent children",
    _FAMILY + "Cohabiting couple family: With dependent children",
    _FAMILY + "Lone parent family: With dependent children",
    "Household composition: Other household types: With dependent children",
]
TENURE = {
    key: [f"Tenure of household: {name}"]
    for key, name in (("owned", "Owned"), ("shared", "Shared ownership"), ("social", "Social rented"), ("private", "Private rented"), ("free", "Lives rent free"))
}
_HOME = "Accommodation type: "
HOMES = {
    "detached": [_HOME + "Detached"],
    "semi": [_HOME + "Semi-detached"],
    "terraced": [_HOME + "Terraced"],
    "flat": [
        _HOME + "In a purpose-built block of flats or tenement",
        _HOME + "Part of a converted or shared house, including bedsits",
        _HOME + "Part of another converted building, for example, former school, church or warehouse",
        _HOME + "In a commercial building, for example, in an office building, hotel or over a shop",
    ],
    "other": [_HOME + "A caravan or other mobile or temporary structure"],
}


def rows(archive: bytes, table: str, level: str, wanted) -> dict[str, dict[str, int]]:
    """The rows of one level of a table (`ltla` or `rgn`) whose area code `wanted` accepts, by area name."""
    with zipfile.ZipFile(io.BytesIO(archive)) as zf:
        text = zf.read(f"census2021-{table}-{level}.csv").decode("utf-8-sig")
    out = {}
    for row in csv.DictReader(io.StringIO(text)):
        if wanted(row["geography code"]):
            out[row["geography"]] = {k.removesuffix("; measures: Value"): int(v) for k, v in row.items() if k.startswith(("Age", "Household", "Tenure", "Accommodation"))}
    return out


def summed(row: dict[str, int], groups: dict[str, list[str]]) -> dict[str, int]:
    return {key: sum(row[column] for column in columns) for key, columns in groups.items()}


def area(ages: dict, households: dict, tenure: dict, homes: dict) -> dict:
    return {
        "residents": ages["Age: Total"],
        "ages": summed(ages, AGES),
        "households": households["Household composition: Total"],
        "with_children": sum(households[column] for column in WITH_CHILDREN),
        "tenure": summed(tenure, TENURE),
        "homes": summed(homes, HOMES),
    }


def census(archives: dict[str, bytes]) -> dict:
    """The whole file, from the four zips keyed by table name."""
    tables = ("ts007a", "ts003", "ts054", "ts044")
    boroughs = [rows(archives[t], t, "ltla", lambda code: code.startswith(BOROUGH_PREFIX)) for t in tables]
    london = [rows(archives[t], t, "rgn", lambda code: code == LONDON_CODE) for t in tables]
    return {
        "census_day": CENSUS_DAY,
        "source": SOURCE_PAGE,
        "london": area(*(found["London"] for found in london)),
        "boroughs": {name: area(*(found[name] for found in boroughs)) for name in sorted(boroughs[0])},
    }


def fetch(table: str) -> bytes:
    req = urllib.request.Request(BULK_URL.format(table=table), headers={"User-Agent": "home-school"})
    with urllib.request.urlopen(req, timeout=300) as resp:
        return resp.read()


def main() -> None:
    data = census({table: fetch(table) for table in ("ts007a", "ts003", "ts054", "ts044")})
    OUT.write_text(json.dumps(data, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"Wrote {len(data['boroughs'])} boroughs to {OUT} ({OUT.stat().st_size // 1024} KB)")


if __name__ == "__main__":
    main()
