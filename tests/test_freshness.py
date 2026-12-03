import functools
import http.server
import importlib.util
import json
import threading
from datetime import date
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parent.parent / "scripts" / "check_freshness.py"
spec = importlib.util.spec_from_file_location("check_freshness", SCRIPT)
check_freshness = importlib.util.module_from_spec(spec)
spec.loader.exec_module(check_freshness)

TODAY = date(2026, 12, 3)


def meta(**changes):
    return {
        "gias_date": "2026-12-03",
        "ofsted_as_at": "31 October 2026",
        "rents_month": "2026-10",
        "demand_year": 2026,
        "results_years": {"ks2": 2025, "ks4": 2026},
        "warnings": [],
    } | changes


def test_current_data_pass():
    assert check_freshness.problems(meta(), TODAY) == []


@pytest.mark.parametrize(
    "changes, label",
    [
        ({"gias_date": "2026-11-18"}, "School register"),
        ({"ofsted_as_at": "31 August 2026"}, "Ofsted outcomes"),
        ({"rents_month": "2026-08"}, "Borough rents"),
        ({"demand_year": 2025}, "Applications and offers"),
        ({"results_years": {"ks2": 2025, "ks4": 2025}}, "GCSE results"),
        ({"results_years": {"ks2": 2024, "ks4": 2026}}, "Primary school results"),
    ],
)
def test_an_old_source_is_named(changes, label):
    found = check_freshness.problems(meta(**changes), TODAY)
    assert len(found) == 1 and found[0].startswith(label)


def test_the_limits_themselves_still_pass():
    at_limit = meta(gias_date="2026-11-19", ofsted_as_at="19 September 2026", rents_month="2026-09")
    assert check_freshness.problems(at_limit, TODAY) == []


def test_missing_figures_are_problems():
    empty = meta(gias_date=None, ofsted_as_at=None, rents_month=None, demand_year=None, results_years={})
    assert len(check_freshness.problems(empty, TODAY)) == 6


def test_build_warnings_are_problems():
    assert check_freshness.problems(meta(warnings=["Something failed."]), TODAY) == ["Build warning: Something failed."]


@pytest.mark.parametrize(
    "due, before, on",
    [
        (check_freshness.APPLICATIONS_DUE, (date(2027, 7, 31), 2026), (date(2027, 8, 1), 2027)),
        (check_freshness.GCSE_DUE, (date(2027, 11, 30), 2026), (date(2027, 12, 1), 2027)),
        (check_freshness.PRIMARY_DUE, (date(2027, 1, 31), 2025), (date(2027, 2, 1), 2026)),
    ],
)
def test_a_new_year_of_figures_falls_due(due, before, on):
    for day, year in (before, on):
        assert check_freshness.expected_year(day, due) == year


@pytest.fixture
def live(tmp_path):
    """A stand-in for the published site, served over HTTP."""

    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *args):
            pass

    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(tmp_path)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield tmp_path, f"http://127.0.0.1:{server.server_address[1]}"
    server.shutdown()


def test_the_live_index_is_read_and_judged(live, capsys):
    root, url = live
    index = root / "api" / "v1" / "index.json"
    index.parent.mkdir(parents=True)
    index.write_text(json.dumps({"meta": meta(warnings=["Something failed."])}))
    assert check_freshness.main(["check_freshness.py", url]) == 1
    assert "Build warning: Something failed." in capsys.readouterr().out


def test_an_index_that_cannot_be_read_fails(live, capsys):
    _, url = live
    assert check_freshness.main(["check_freshness.py", url]) == 1
    assert "Could not read" in capsys.readouterr().out
