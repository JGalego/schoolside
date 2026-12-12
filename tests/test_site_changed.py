import functools
import http.server
import importlib.util
import json
import shutil
import threading
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parent.parent / "scripts" / "site_changed.py"
spec = importlib.util.spec_from_file_location("site_changed", SCRIPT)
site_changed = importlib.util.module_from_spec(spec)
spec.loader.exec_module(site_changed)


def make_site(root: Path, built_at="2026-12-01T10:00:00+00:00", js="console.log(1)"):
    (root / "data").mkdir(parents=True, exist_ok=True)
    (root / "index.html").write_text("<html>hi</html>")
    (root / "app.js").write_text(js)
    (root / "data" / "schools.json").write_text(json.dumps({"meta": {"built_at": built_at, "schools": 2}, "schools": [1, 2]}))
    (root / "data" / "rents.json").write_text(json.dumps({"state": "ready"}))
    return root


@pytest.fixture
def live(tmp_path):
    """A stand-in for the published site, served over HTTP."""
    root = make_site(tmp_path / "live")

    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *args):
            pass

    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(root)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield root, f"http://127.0.0.1:{server.server_address[1]}"
    server.shutdown()


def test_an_identical_site_needs_no_deploy(tmp_path, live):
    _, url = live
    assert site_changed.differences(url, make_site(tmp_path / "built")) == []


def test_only_the_build_time_differing_is_not_a_change(tmp_path, live):
    _, url = live
    built = make_site(tmp_path / "built", built_at="2026-12-08T05:23:00+00:00")
    assert site_changed.differences(url, built) == []


def test_changed_data_or_code_is_a_change(tmp_path, live):
    _, url = live
    built = make_site(tmp_path / "built", js="console.log(2)")
    assert site_changed.differences(url, built) == ["changed: app.js"]

    built = make_site(tmp_path / "built2")
    doc = json.loads((built / "data" / "schools.json").read_text())
    doc["meta"]["schools"] = 3  # e.g. a school opened
    (built / "data" / "schools.json").write_text(json.dumps(doc))
    assert site_changed.differences(url, built) == ["changed: data/schools.json"]


def test_a_new_file_is_a_change(tmp_path, live):
    _, url = live
    built = make_site(tmp_path / "built")
    (built / "share.js").write_text("export {}")
    assert site_changed.differences(url, built) == ["not on the live site: share.js"]


def test_an_unreachable_site_means_deploy_and_is_not_asked_about_every_file(tmp_path):
    built = make_site(tmp_path / "built")
    asked = []

    def down(url):
        asked.append(url)
        return None

    assert site_changed.differences("https://example.test/app", built, get=down) == ["the live site could not be fetched"]
    assert len(asked) == 1


def test_main_prints_a_value_github_can_read(tmp_path, live, capsys):
    _, url = live
    assert site_changed.main(["site_changed.py", url, str(make_site(tmp_path / "same"))]) == 0
    assert capsys.readouterr().out == "deploy=false\n"
    assert site_changed.main(["site_changed.py", url, str(make_site(tmp_path / "diff", js="x"))]) == 0
    assert capsys.readouterr().out == "deploy=true\n"
    assert site_changed.main(["site_changed.py"]) == 2


def add_api(root: Path, built_at="2026-12-01T10:00:00+00:00", content_hash="sha256:a"):
    (root / "api" / "v1" / "schools").mkdir(parents=True)
    (root / "api" / "v1" / "index.json").write_text(json.dumps({"meta": {"built_at": built_at, "content_hash": content_hash}}))
    (root / "api" / "v1" / "schools" / "1.json").write_text("{}")
    return root


def test_the_api_is_compared_through_its_index_alone(tmp_path, live):
    root, url = live
    add_api(root)
    built = add_api(make_site(tmp_path / "built"), built_at="2026-12-08T05:23:00+00:00")
    asked = []

    def get(address):
        asked.append(address)
        return site_changed.fetch(address)

    assert site_changed.differences(url, built, get=get) == []
    assert not any("schools/1.json" in a for a in asked)

    built = add_api(make_site(tmp_path / "built2"), content_hash="sha256:b")
    assert site_changed.differences(url, built) == ["changed: api/v1/index.json"]


def test_the_school_pages_are_compared_by_their_hash(tmp_path, live):
    root, url = live

    def add_pages(site, digest, page):
        (site / "school" / "1").mkdir(parents=True, exist_ok=True)
        (site / "school" / "1" / "index.html").write_text(page)
        (site / "school" / "content.json").write_text(json.dumps({"content_hash": digest}))
        return site

    add_pages(root, "sha256:a", "<html>one</html>")
    # Only the manifest is fetched: a page that differs under the same hash is not even looked at.
    assert site_changed.differences(url, add_pages(make_site(tmp_path / "built"), "sha256:a", "<html>two</html>")) == []
    assert site_changed.differences(url, add_pages(make_site(tmp_path / "built2"), "sha256:b", "<html>two</html>")) == ["changed: school/content.json"]


def test_cloudflare_settings_files_are_not_compared(tmp_path, live):
    # Cloudflare reads web/_headers and never serves it, so it is always missing from the live site.
    _, url = live
    built = make_site(tmp_path / "built")
    (built / "_headers").write_text("/*\n  Access-Control-Allow-Origin: *\n")
    assert site_changed.differences(url, built) == []


def test_robots_rules_the_host_adds_to_are_not_a_change(tmp_path, live):
    root, url = live
    built = make_site(tmp_path / "built")
    (built / "robots.txt").write_text("Sitemap: https://example.test/sitemap.xml\n")
    (root / "robots.txt").write_text("# the host's own rules\n\nSitemap: https://example.test/sitemap.xml\n")
    assert site_changed.differences(url, built) == []
    (built / "robots.txt").write_text("Sitemap: https://example.test/other.xml\n")
    assert site_changed.differences(url, built) == ["changed: robots.txt"]
