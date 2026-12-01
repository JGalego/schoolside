import pytest
from fastapi.testclient import TestClient

from home_school.app import create_app
from home_school.datasets import Datasets
from home_school.rents import Rents
from home_school.store import Store


@pytest.fixture
def client(schools, tmp_path):
    data = Datasets(tmp_path, client=None)
    data.load_records(schools, {100006: {"Latest OEIF overall effectiveness": "1",
                                         "Inspection start date of latest OEIF graded inspection": "02/03/2022"}})
    rents = Rents(tmp_path, client=None)
    rents.install({"month": "2026-10", "released": "2026-11-18", "areas": {"London": {"all": 2350}, "Camden": {"all": 2844}}})
    app = create_app(tmp_path, datasets=data, rents=rents, store=Store(":memory:"), autoload=False)
    with TestClient(app) as c:
        yield c


def test_status_and_index(client):
    assert client.get("/api/status").json()["state"] == "ready"
    page = client.get("/")
    assert page.status_code == 200 and "Schoolside" in page.text
    assert client.get("/static/app.js").status_code == 200


def test_search(client):
    results = client.get("/api/search", params={"q": "belleville"}).json()
    assert results[0]["urn"] == 100006
    assert results[0]["ofsted_headline"] == "Outstanding"
    assert results[0]["added"] is False


def test_add_list_remove(client):
    assert client.post("/api/schools", json={"urn": 100006}).status_code == 201
    assert client.post("/api/schools", json={"urn": 100006}).json()["added"] is False
    assert client.post("/api/schools", json={"urn": 999999}).status_code == 404

    listed = client.get("/api/schools").json()["schools"]
    assert [s["urn"] for s in listed] == [100006]
    assert listed[0]["ofsted"]["level"] == 5
    assert listed[0]["links"]["gias"].endswith("/100006")

    assert client.delete("/api/schools/100006").status_code == 200
    assert client.delete("/api/schools/100006").status_code == 404
    assert client.get("/api/schools").json()["schools"] == []


def test_import(client):
    text = "Graveney\nSt Mary's CofE Primary\nGraveney\n\nQqqq Zzzz Xxxx"
    results = client.post("/api/schools/import", json={"text": text}).json()["results"]
    assert [r["status"] for r in results] == ["added", "ambiguous", "not_found"]  # duplicate line skipped
    assert results[0]["school"]["urn"] == 100007
    assert {c["urn"] for c in results[1]["candidates"][:2]} == {100003, 100004}
    assert all(c["score"] <= 100 for c in results[1]["candidates"])
    assert [s["urn"] for s in client.get("/api/schools").json()["schools"]] == [100007]


def test_map_schools(client):
    pts = client.get("/api/map/schools").json()
    assert len(pts) == 7 and {"urn", "lat", "lng", "phase_group", "ofsted_level"} <= set(pts[0])


def test_sales_validation(client):
    assert client.get("/api/schools/123/sales").status_code == 404
    assert client.get("/api/schools/100006/sales", params={"radius_miles": 5}).status_code == 422


def test_not_ready_returns_503(tmp_path):
    app = create_app(tmp_path, datasets=Datasets(tmp_path, client=None), store=Store(":memory:"), autoload=False)
    with TestClient(app) as c:
        assert c.get("/api/schools").status_code == 503
        assert c.get("/api/status").json()["state"] == "loading"


def test_school_carries_admissions_guidance(client):
    client.post("/api/schools", json={"urn": 100006})
    s = client.get("/api/schools").json()["schools"][0]
    assert s["admission"]["kind"] == "council"
    assert s["admission"]["apply"][0]["url"].startswith("https://www.gov.uk/apply-for-primary-school-place/")


def test_rents_endpoint(client, tmp_path):
    out = client.get("/api/rents").json()
    assert out["state"] == "ready" and out["month"] == "2026-10"
    assert out["boroughs"]["Camden"]["all"] == 2844 and out["london"]["all"] == 2350


def test_rents_not_loaded_is_not_an_error(tmp_path):
    app = create_app(tmp_path, datasets=Datasets(tmp_path, client=None), rents=Rents(tmp_path, None),
                     store=Store(":memory:"), autoload=False)
    with TestClient(app) as c:
        assert c.get("/api/rents").json()["state"] == "loading"


def test_map_points_include_borough(client):
    assert all("la" in p for p in client.get("/api/map/schools").json())
