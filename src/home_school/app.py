"""FastAPI application: JSON API plus the single-page front end."""

from __future__ import annotations

import asyncio
import logging
from contextlib import asynccontextmanager
from pathlib import Path

import httpx
from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from .config import (
    DATA_DIR,
    GIAS_SCHOOL_URL,
    OFSTED_DATASET_PAGE,
    PERFORMANCE_URL,
    STATIC_DIR,
    USER_AGENT,
)
from .admissions import admissions_info
from .datasets import Datasets
from .geo import METRES_PER_MILE
from .homes import HomesService, UpstreamError
from .rents import Rents
from .store import Store

log = logging.getLogger("home_school")


class AddSchool(BaseModel):
    urn: int


class ImportText(BaseModel):
    text: str = Field(max_length=50_000)


def create_app(
    data_dir: Path = DATA_DIR,
    *,
    datasets: Datasets | None = None,
    rents: Rents | None = None,
    store: Store | None = None,
    client: httpx.AsyncClient | None = None,
    autoload: bool = True,
) -> FastAPI:
    """Build the app. Tests pass in pre-loaded datasets and an in-memory store."""

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        logging.basicConfig(level=logging.INFO, format="%(levelname)s:     %(message)s")
        logging.getLogger("httpx").setLevel(logging.WARNING)
        own_client = client is None
        http = client or httpx.AsyncClient(
            headers={"User-Agent": USER_AGENT},
            timeout=httpx.Timeout(60, connect=20),
            follow_redirects=True,
        )
        app.state.store = store or Store(data_dir / "app.db")
        app.state.data = datasets or Datasets(data_dir, http)
        app.state.homes = HomesService(http, app.state.store)
        app.state.rents = rents or Rents(data_dir, http)
        task = asyncio.create_task(app.state.data.load()) if autoload else None
        rent_task = asyncio.create_task(app.state.rents.load()) if autoload else None
        app.state.load_task = task
        try:
            yield
        finally:
            for t in (task, rent_task):
                if t and not t.done():
                    t.cancel()
            if own_client:
                await http.aclose()

    app = FastAPI(title="Schoolside", lifespan=lifespan)

    def data(request: Request) -> Datasets:
        d: Datasets = request.app.state.data
        if not d.ready:
            raise HTTPException(503, d.status.message or "School data is still loading")
        return d

    def lite(d: Datasets, urn: int) -> dict:
        s = d.schools[urn]
        o = d.summaries.get(urn) or {}
        return {
            "urn": urn,
            "name": s["name"],
            "phase_group": s["phase_group"],
            "type": s["type"],
            "la": s["la"],
            "postcode": s["postcode"],
            "ofsted_headline": o.get("headline"),
            "ofsted_level": o.get("level"),
        }

    def full(d: Datasets, urn: int) -> dict:
        s = d.schools[urn]
        return {
            **s,
            "ofsted": d.summaries.get(urn),
            "admission": admissions_info(s),
            "links": {
                "gias": GIAS_SCHOOL_URL.format(urn=urn),
                "performance": PERFORMANCE_URL.format(urn=urn),
            },
        }

    # --- status ----------------------------------------------------------------

    @app.get("/api/status")
    def status(request: Request) -> dict:
        d: Datasets = request.app.state.data
        return {**d.status_dict(), "ofsted_source": OFSTED_DATASET_PAGE}

    @app.post("/api/refresh", status_code=202)
    def refresh(request: Request) -> dict:
        d: Datasets = request.app.state.data
        task = request.app.state.load_task
        if task is None or task.done():
            request.app.state.load_task = asyncio.get_running_loop().create_task(d.load(force=d.ready))
        return {"started": True}

    # --- school search ------------------------------------------------------------

    @app.get("/api/search")
    def search(request: Request, q: str = Query(min_length=1, max_length=200), limit: int = Query(8, le=25)):
        d = data(request)
        assert d.matcher is not None
        shortlist = set(request.app.state.store.shortlist())
        return [
            {**lite(d, m.urn), "score": min(100.0, m.score), "added": m.urn in shortlist}
            for m in d.matcher.search(q, limit=limit)
        ]

    @app.get("/api/map/schools")
    def all_schools(request: Request) -> list[dict]:
        d = data(request)
        return [
            {"urn": urn, "name": s["name"], "la": s["la"], "lat": s["lat"], "lng": s["lng"], "phase_group": s["phase_group"],
             "ofsted_level": (d.summaries.get(urn) or {}).get("level")}
            for urn, s in d.schools.items()
            if s["lat"] is not None
        ]

    @app.get("/api/rents")
    def borough_rents(request: Request) -> dict:
        """Average monthly rent by borough (ONS). Reports `loading`/`error` instead of failing."""
        return request.app.state.rents.payload()

    # --- the user's list ------------------------------------------------------------

    @app.get("/api/schools")
    def list_schools(request: Request) -> dict:
        d = data(request)
        urns = request.app.state.store.shortlist()
        return {
            "schools": [full(d, u) for u in urns if u in d.schools],
            # Schools that have closed (or left London) since they were added.
            "missing": [u for u in urns if u not in d.schools],
        }

    @app.post("/api/schools", status_code=201)
    def add_school(request: Request, body: AddSchool) -> dict:
        d = data(request)
        if body.urn not in d.schools:
            raise HTTPException(404, f"No open London school with URN {body.urn}")
        added = request.app.state.store.add(body.urn)
        return {"added": added, "school": full(d, body.urn)}

    @app.delete("/api/schools/{urn}")
    def remove_school(request: Request, urn: int) -> dict:
        if not request.app.state.store.remove(urn):
            raise HTTPException(404, "That school is not on your list")
        return {"removed": urn}

    @app.post("/api/schools/import")
    def import_schools(request: Request, body: ImportText) -> dict:
        """Add every recognisable school in a pasted list; report the rest with suggestions."""
        d = data(request)
        assert d.matcher is not None
        store: Store = request.app.state.store
        results = []
        seen: set[str] = set()
        for line in body.text.splitlines():
            line = line.strip()
            if not line or line.lower() in seen:
                continue
            seen.add(line.lower())
            outcome, matches = d.matcher.resolve(line)
            entry: dict = {"line": line, "status": outcome}
            if outcome == "matched":
                urn = matches[0].urn
                entry["status"] = "added" if store.add(urn) else "already"
                entry["school"] = lite(d, urn)
            else:
                entry["candidates"] = [{**lite(d, m.urn), "score": min(100.0, m.score)} for m in matches]
            results.append(entry)
        return {"results": results}

    # --- homes ---------------------------------------------------------------------------

    @app.get("/api/schools/{urn}/sales")
    async def school_sales(
        request: Request,
        urn: int,
        radius_miles: float = Query(0.5, gt=0, le=1.0),
        months: int = Query(24, ge=1, le=60),
    ) -> dict:
        d = data(request)
        school = d.schools.get(urn)
        if not school:
            raise HTTPException(404, "Unknown school")
        if school["lat"] is None:
            raise HTTPException(422, "This school has no recorded location")
        try:
            return await request.app.state.homes.recent_sales(
                school["lat"], school["lng"], radius_miles * METRES_PER_MILE, months
            )
        except (UpstreamError, httpx.HTTPError) as exc:
            log.warning("Sales lookup failed for %s: %s", urn, exc)
            raise HTTPException(502, f"Could not reach the open data services: {exc}") from exc

    # --- front end -------------------------------------------------------------------------

    @app.get("/", include_in_schema=False)
    def index() -> FileResponse:
        return FileResponse(STATIC_DIR / "index.html")

    app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")
    return app


app = create_app()
