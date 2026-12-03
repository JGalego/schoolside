import importlib.util
import json
from pathlib import Path

import pytest

from home_school.config import WEB_DIR

SCRIPT = Path(__file__).resolve().parent.parent / "scripts" / "build_tube.py"
spec = importlib.util.spec_from_file_location("build_tube", SCRIPT)
build_tube = importlib.util.module_from_spec(spec)
spec.loader.exec_module(build_tube)


@pytest.mark.parametrize(
    ("stop", "station"),
    [
        ("Epping Underground Station", "Epping"),
        ("Paddington (H&C Line)-Underground", "Paddington"),
        ("London Paddington Rail Station", "Paddington"),
        ("London Fields Rail Station", "London Fields"),
        ("London Bridge Underground Station", "London Bridge"),
        ("Edgware Road (Bakerloo) Underground Station", "Edgware Road"),
        ("Kensington (Olympia) Rail Station", "Kensington (Olympia)"),
        ("Canary Wharf DLR Station", "Canary Wharf"),
    ],
)
def test_station_names_lose_tfls_suffixes(stop, station):
    assert build_tube.station_name(stop) == station


def test_network_joins_interchanges_and_shared_stretches():
    def stop(stop_id, name, lat, lng):
        return {"id": stop_id, "name": name, "lat": lat, "lon": lng}

    a = stop("1", "Queen's Park Underground Station", 51.5341, -0.2047)
    b = stop("2", "Kilburn Park Underground Station", 51.5350, -0.1939)
    a_rail = stop("3", "Queens Park Rail Station", 51.5342, -0.2050)
    far = stop("4", "Kilburn Park Rail Station", 51.60, -0.19)  # same name, another place
    lines = [{"id": i, "name": i.title(), "modeName": "tube"} for i in ("lioness", "bakerloo")]
    routes = {
        "bakerloo": {"stopPointSequences": [{"stopPoint": [a, b]}, {"stopPoint": [b, a]}]},
        "lioness": {"stopPointSequences": [{"stopPoint": [a_rail, b]}, {"stopPoint": [b, far]}]},
    }
    data = build_tube.network(lines, routes)
    assert [s["name"] for s in data["stations"]] == ["Queen's Park", "Kilburn Park", "Kilburn Park"]
    assert data["stations"][0]["lines"] == ["bakerloo", "lioness"]
    assert data["links"] == [[0, 1, ["bakerloo", "lioness"]], [1, 2, ["lioness"]]]


def test_committed_tube_map_is_complete_and_consistent():
    data = json.loads((WEB_DIR / "tube.json").read_text(encoding="utf-8"))
    assert data["attribution"] == build_tube.ATTRIBUTION
    assert "Powered by TfL Open Data" in data["attribution"] and "Geomni" in data["attribution"]
    assert {i: line["colour"] for i, line in data["lines"].items()} == build_tube.COLOURS
    assert set(data["lines"]) == set(build_tube.COLOURS)
    assert len(data["stations"]) > 400
    for s in data["stations"]:
        assert 51.3 < s["lat"] < 51.8 and -1.1 < s["lng"] < 0.4, s["name"]  # Reading to Shenfield
        assert s["lines"] and set(s["lines"]) <= set(data["lines"]), s["name"]
    for a, b, ids in data["links"]:
        assert a != b and all(i in data["stations"][a]["lines"] and i in data["stations"][b]["lines"] for i in ids)
    assert {"central", "elizabeth"} <= set(next(s for s in data["stations"] if s["name"] == "Stratford")["lines"])
