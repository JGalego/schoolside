"""Rebuild web/tube.json from Transport for London's open data.

The Underground, DLR, Elizabeth line and London Overground: which stations each line calls at,
in order, from the TfL Unified API (no key needed). Lines are drawn straight from station to
station, so this is a map of connections, not of the track. Powered by TfL Open Data; contains
OS data (c) Crown copyright and database rights 2016 and Geomni UK Map data (c) and database
rights 2019.

Usage: uv run python scripts/build_tube.py
"""

import json
import math
import re
import time
import urllib.request
from pathlib import Path

API = "https://api.tfl.gov.uk"
MODES = "tube,dlr,elizabeth-line,overground"
OUT = Path(__file__).resolve().parent.parent / "web" / "tube.json"
DECIMALS = 5  # about a metre
SAME_STATION_METRES = 400  # stops with one name this close together are one station

# Goes with the file, which passes TfL's data on: the statements its licence asks for.
ATTRIBUTION = "Powered by TfL Open Data. Contains OS data © Crown copyright and database rights 2016 and Geomni UK Map data © and database rights 2019."

# TfL's line colours.
COLOURS = {
    "bakerloo": "#b36305",
    "central": "#e32017",
    "circle": "#ffd300",
    "district": "#00782a",
    "hammersmith-city": "#f3a9bb",
    "jubilee": "#a0a5a9",
    "metropolitan": "#9b0056",
    "northern": "#000000",
    "piccadilly": "#003688",
    "victoria": "#0098d4",
    "waterloo-city": "#95cdba",
    "dlr": "#00a4a7",
    "elizabeth": "#6950a1",
    "liberty": "#5d6061",
    "lioness": "#faa61a",
    "mildmay": "#0077ad",
    "suffragette": "#5bb972",
    "weaver": "#823a62",
    "windrush": "#ed1b00",
}


def get_json(path: str):
    req = urllib.request.Request(f"{API}{path}", headers={"User-Agent": "home-school"})
    with urllib.request.urlopen(req, timeout=60) as resp:
        return json.load(resp)


def station_name(stop_name: str) -> str:
    """"Paddington (H&C Line)-Underground" and "London Paddington Rail Station" -> "Paddington"."""
    name = re.sub(r"[\s-]*\b(Underground|Rail|DLR|Elizabeth line)\b(\s+Station)?\s*$", "", stop_name.strip())
    name = re.sub(r"\s*\((?:[^)]*Line|Bakerloo|Central|London|Berks|for [^)]*)\)", "", name)
    name = re.sub(r"^London (?=Euston|Liverpool Street|Paddington)", "", name)
    return name.strip(" -")


def same_name(a: str, b: str) -> bool:
    """TfL writes both "Queen's Park" and "Queens Park"."""
    return a.replace("'", "") == b.replace("'", "")


def metres(a: tuple[float, float], b: tuple[float, float]) -> float:
    k = math.cos(math.radians(a[0]))
    return math.hypot(a[0] - b[0], (a[1] - b[1]) * k) * 111_320


def network(lines: list[dict], routes: dict[str, dict]) -> dict:
    """Lines, stations and the station-to-station links, each link listing the lines that use it.

    `lines` is TfL's line list; `routes` maps a line id to its Route/Sequence/all response.
    """
    stations: list[dict] = []
    by_stop: dict[str, int] = {}
    links: dict[tuple[int, int], set[str]] = {}

    def station(stop: dict) -> int:
        if stop["id"] not in by_stop:
            name, here = station_name(stop["name"]), (stop["lat"], stop["lon"])
            for i, s in enumerate(stations):
                if same_name(s["name"], name) and metres(here, s["points"][0]) <= SAME_STATION_METRES:
                    break
            else:
                i = len(stations)
                stations.append({"name": name, "points": [], "lines": set()})
            stations[i]["points"].append(here)
            by_stop[stop["id"]] = i
        return by_stop[stop["id"]]

    for line in sorted(lines, key=lambda line: line["id"]):
        for sequence in routes[line["id"]]["stopPointSequences"]:
            calls = [station(stop) for stop in sequence["stopPoint"]]
            for i in calls:
                stations[i]["lines"].add(line["id"])
            for a, b in zip(calls, calls[1:]):
                if a != b:
                    links.setdefault((min(a, b), max(a, b)), set()).add(line["id"])

    def centre(points: list[tuple[float, float]]) -> list[float]:
        return [round(sum(p[i] for p in points) / len(points), DECIMALS) for i in (0, 1)]

    out = []
    for s in stations:
        lat, lng = centre(s["points"])
        out.append({"name": s["name"], "lat": lat, "lng": lng, "lines": sorted(s["lines"])})
    return {
        "attribution": ATTRIBUTION,
        "lines": {
            line["id"]: {"name": line["name"], "mode": line["modeName"], "colour": COLOURS[line["id"]]}
            for line in sorted(lines, key=lambda line: line["id"])
        },
        "stations": out,
        "links": [[a, b, sorted(ids)] for (a, b), ids in sorted(links.items())],
    }


def main() -> None:
    lines = get_json(f"/Line/Mode/{MODES}")
    unknown = sorted(line["id"] for line in lines if line["id"] not in COLOURS)
    if unknown:
        raise SystemExit(f"No colour for new line(s): {', '.join(unknown)}")
    routes = {}
    for line in lines:
        routes[line["id"]] = get_json(f"/Line/{line['id']}/Route/Sequence/all")
        time.sleep(1.5)  # stay well within the limit for requests without a key
    data = network(lines, routes)
    if len(data["lines"]) < len(COLOURS) or len(data["stations"]) < 400:
        raise SystemExit(f"Only {len(data['lines'])} lines and {len(data['stations'])} stations: not writing")
    OUT.write_text(json.dumps(data, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
    print(f"Wrote {len(data['lines'])} lines and {len(data['stations'])} stations to {OUT} ({OUT.stat().st_size / 1024:.0f} KB)")


if __name__ == "__main__":
    main()
