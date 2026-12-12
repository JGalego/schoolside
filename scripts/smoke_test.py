"""Open the built site in a real browser and walk through what a visitor does.

The unit tests cover the logic; this catches what they cannot: a page that no longer starts, a
button wired to nothing, a layout that overflows a phone. It serves `web/` itself and answers
every outside service (map tiles, TfL, postcodes.io, the Land Registry) with canned replies, so
it is quick and does not depend on anyone else being up. Only Leaflet is fetched for real.

Usage: uv run --with playwright python scripts/smoke_test.py [--headed]
Needs the data files (`just build`) and a Chromium (`playwright install chromium`, or Chrome).
"""

from __future__ import annotations

import base64
import functools
import json
import re
import sys
import threading
from datetime import date, datetime, timedelta
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import Page, Route, sync_playwright
from playwright.sync_api import TimeoutError as PlaywrightTimeout

WEB = Path(__file__).resolve().parent.parent / "web"
TFL_RELAY = re.search(r"TFL_RELAY = '([^']*)'", (WEB / "journey.js").read_text(encoding="utf-8"))[1]
# Public landmarks standing in for someone's home and workplace.
PLACES = {
    "home": {"name": "Tooting Bec Lido", "detail": "Tooting Bec Road, London", "lat": 51.4313, "lng": -0.1397},
    "work": {"name": "Guy's Hospital", "detail": "Great Maze Pond, London", "lat": 51.5033, "lng": -0.0871},
}
SCHOOLS = "URN 137005\nURN 100054\nBelleville Primary, Wandsworth"  # Graveney, Camden School for Girls
BLANK_PNG = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII="
)
POSTCODES = ["SW17 9BU", "SW17 8DN", "SW17 9PX"]


# Every run of text on show that is harder to read than WCAG AA asks (4.5:1, or 3:1 when large),
# judged against the colour behind it. Text over a picture or the map's tiles is not judged.
HARD_TO_READ = """() => {
  const rgba = (s) => { const [r, g, b, a = 1] = s.match(/[\\d.]+/g).map(Number); return [r, g, b, a]; };
  const over = (top, under) => [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3])).concat(1);
  const lum = (c) => c.slice(0, 3).map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
  const poor = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const el = node.parentElement;
    if (!node.textContent.trim() || el.closest('svg, [disabled], .sr-only') || !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
    const behind = [];
    let opacity = 1, picture = false;
    for (let e = el; e; e = e.parentElement) {
      const s = getComputedStyle(e);
      opacity *= Number(s.opacity);
      const fill = rgba(s.backgroundColor);
      if (behind.every((c) => c[3] < 1)) { picture ||= s.backgroundImage !== 'none'; if (fill[3] > 0) behind.push(fill); }
    }
    if (picture) continue;
    const back = behind.reverse().reduce((under, c) => over(c, under), [255, 255, 255, 1]);
    const style = getComputedStyle(el);
    const ink = rgba(style.color);
    const [a, b] = [lum(over([...ink.slice(0, 3), ink[3] * opacity], back)), lum(back)];
    const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    const size = parseFloat(style.fontSize);
    const least = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700) ? 3 : 4.5;
    if (ratio < least - 0.005 || size < 11.5) poor.push(`${node.textContent.trim().slice(0, 30)} (${ratio.toFixed(2)}:1, ${size}px)`);
  }
  return poor;
}"""


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args) -> None:  # the browser's requests are not worth a line each
        pass


def serve() -> tuple[ThreadingHTTPServer, str]:
    server = ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(WEB)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server, f"http://127.0.0.1:{server.server_address[1]}/"


# --- canned replies from the outside services ---------------------------------------------


def tfl_journeys(url: str) -> dict:
    """Two ways to make any journey TfL is asked for: a bus, and on foot."""
    query = parse_qs(urlsplit(url).query)
    when = datetime.strptime(query["date"][0] + query["time"][0], "%Y%m%d%H%M")

    def journey(minutes: int, legs: list[dict]) -> dict:
        start = when - timedelta(minutes=minutes + 2) if query["timeIs"][0] == "Arriving" else when + timedelta(minutes=1)
        return {
            "startDateTime": start.isoformat(),
            "arrivalDateTime": (start + timedelta(minutes=minutes)).isoformat(),
            "duration": minutes,
            "legs": legs,
        }

    def leg(mode: str, minutes: int, summary: str, line: str | None = None) -> dict:
        return {
            "mode": {"id": mode, "name": mode},
            "duration": minutes,
            "instruction": {"summary": summary},
            "routeOptions": [{"name": line, "lineIdentifier": {"id": line}}] if line else [],
            "path": {"lineString": "[[51.4313,-0.1397],[51.4500,-0.1200],[51.5033,-0.0871]]"},
        }

    return {
        "journeys": [
            journey(24, [leg("walking", 6, "Walk to the stop"), leg("bus", 14, "155 bus towards Elephant", "155"), leg("walking", 4, "Walk")]),
            journey(41, [leg("walking", 41, "Walk")]),
        ]
    }


def nearby_postcodes(body: str) -> dict:
    """postcodes.io, asked which postcodes lie around each of many points."""
    points = json.loads(body)["geolocations"]
    return {
        "status": 200,
        "result": [
            {"query": p, "result": [{"postcode": POSTCODES[i % 3], "latitude": p["latitude"], "longitude": p["longitude"]}]}
            for i, p in enumerate(points)
        ],
    }


def sold_prices() -> dict:
    """The Land Registry, asked what sold at those postcodes."""
    base = "http://landregistry.data.gov.uk"

    def sale(n: int, postcode: str, price: int, kind: str, days_ago: int) -> dict:
        row = {
            "item": f"{base}/data/ppi/transaction/SMOKE-{n}/current",
            "price": price,
            "date": (date.today() - timedelta(days=days_ago)).isoformat(),
            "pc": postcode,
            "type": f"{base}/def/common/{kind}",
            "new": "false",
            "estate": f"{base}/def/common/freehold",
            "cat": f"{base}/def/ppi/standardPricePaidTransaction",
            "paon": str(10 + n),
            "street": "EXAMPLE ROAD",
        }
        return {key: {"value": str(value)} for key, value in row.items()}

    return {
        "results": {
            "bindings": [
                sale(1, POSTCODES[0], 650_000, "terraced", 30),
                sale(2, POSTCODES[1], 410_000, "flat-maisonette", 60),
                sale(3, POSTCODES[2], 900_000, "semi-detached", 90),
                sale(4, POSTCODES[0], 520_000, "flat-maisonette", 200),
            ]
        }
    }


def street_search() -> dict:
    """Photon, asked for a street: one street, in the middle of London."""
    return {
        "features": [
            {
                "geometry": {"type": "Point", "coordinates": [-0.1276, 51.5072]},
                "properties": {"name": "Example Road", "district": "Westminster", "city": "London", "postcode": "SW1A 2AA"},
            }
        ]
    }


def outside_world(route: Route) -> None:
    request = route.request
    host = urlsplit(request.url).hostname or ""
    if host in ("127.0.0.1", "localhost", "unpkg.com"):
        route.continue_()
    elif host.endswith("tile.openstreetmap.org") or host == "server.arcgisonline.com":
        route.fulfill(status=200, content_type="image/png", body=BLANK_PNG)
    elif host == "api.tfl.gov.uk" or (TFL_RELAY and request.url.startswith(f"{TFL_RELAY}/tfl/")):
        route.fulfill(status=200, json=tfl_journeys(request.url), headers={"Access-Control-Allow-Origin": "*"})
    elif host == "api.postcodes.io" and request.method == "POST":
        route.fulfill(status=200, json=nearby_postcodes(request.post_data or "{}"), headers={"Access-Control-Allow-Origin": "*"})
    elif host == "api.postcodes.io" and request.method == "GET" and urlsplit(request.url).path == "/postcodes":
        route.fulfill(status=200, json={"result": [{"postcode": "SW17 9BU", "admin_district": "Wandsworth"}]}, headers={"Access-Control-Allow-Origin": "*"})
    elif host == "photon.komoot.io":
        route.fulfill(status=200, json=street_search(), headers={"Access-Control-Allow-Origin": "*"})
    elif host == "landregistry.data.gov.uk":
        route.fulfill(status=200, json=sold_prices(), headers={"Access-Control-Allow-Origin": "*"})
    else:
        route.abort()  # anything else (the anti-spam check, place search) is not part of this test


# --- the walk-through ----------------------------------------------------------------------


def map_idle(page: Page) -> None:
    """Wait for the map to stop gliding: Leaflet ignores a move asked for while it is still on its way to the last."""
    page.evaluate("() => { window.__mapCalm = false; }")
    page.wait_for_function(
        """() => {
            const pane = document.querySelector('#map .leaflet-map-pane');
            const gliding = pane.classList.contains('leaflet-zoom-anim') || pane.classList.contains('leaflet-pan-anim');
            const wasCalm = window.__mapCalm;
            window.__mapCalm = !gliding;
            return wasCalm && !gliding; // calm for two frames running
        }"""
    )


class Walk:
    def __init__(self, browser, base: str):
        self.browser = browser
        self.base = base
        self.errors: list[str] = []
        self.steps = 0

    def open(self, *, width: int = 1280, height: int = 800, places: bool = False, path: str = "", storage: dict | None = None, touch: bool = False) -> Page:
        context = self.browser.new_context(viewport={"width": width, "height": height}, has_touch=touch, is_mobile=touch)
        # What an earlier visit left in the browser; set only once, so that a reload keeps what the page wrote.
        for key, value in {**({"schoolside-places": PLACES} if places else {}), **(storage or {})}.items():
            context.add_init_script(f"localStorage.getItem({json.dumps(key)}) || localStorage.setItem({json.dumps(key)}, {json.dumps(json.dumps(value))});")
        context.route("**/*", outside_world)
        page = context.new_page()
        page.set_default_timeout(15_000)
        page.on("pageerror", lambda e: self.errors.append(f"page error: {e}"))
        page.on("console", lambda m: m.type == "error" and "Failed to load resource" not in m.text and self.errors.append(f"console: {m.text}"))
        page.goto(self.base + "map/" + path)
        page.wait_for_selector("#search:not([disabled])")
        return page

    def ok(self, what: str, passed: bool = True) -> None:
        self.steps += 1
        print(f"  {'ok  ' if passed else 'FAIL'} {what}")
        if not passed:
            self.errors.append(what)

    def readable(self, page: Page, where: str) -> None:
        poor = page.evaluate(HARD_TO_READ)
        self.ok(f"the text of {where} can be read" + (f": {'; '.join(poor[:5])}" if poor else ""), not poor)

    def add_list(self, page: Page, count: int) -> None:
        page.click("#import summary")
        page.fill("#import-text", SCHOOLS)
        page.click("#import-btn")
        page.wait_for_function(f"document.querySelectorAll('.card').length >= {count}")
        page.click("#import summary")


def front_page(walk: Walk) -> None:
    print("The front page")

    def visit(path: str = "", width: int = 1280) -> Page:
        context = walk.browser.new_context(viewport={"width": width, "height": 800})
        context.route("**/*", outside_world)
        page = context.new_page()
        page.set_default_timeout(15_000)
        page.on("pageerror", lambda e: walk.errors.append(f"page error: {e}"))
        page.goto(walk.base + path)
        return page

    page = visit()
    page.wait_for_load_state("networkidle")
    walk.ok("the main address is the front page", page.locator(".steps li").count() == 3)
    walk.ok("its picture loads", page.evaluate("document.querySelector('.shot img').naturalWidth > 0"))
    walk.readable(page, "the front page")
    page.click(".actions .go")
    page.wait_for_selector("#search:not([disabled])")
    walk.ok("and its button opens the map, at map/, on Explore", page.url == walk.base + "map/" and page.is_visible("#pane-find"))
    page.click("a.brand")
    page.wait_for_selector(".steps")
    walk.ok("the app's name leads back", page.url == walk.base)
    page.context.close()

    page = visit("#schools=137005")
    page.wait_for_selector("#share-banner:not([hidden])")
    walk.ok("a shared link from before the move still opens the map", page.url.startswith(walk.base + "map/"))
    page.context.close()

    page = visit("welcome.html")
    page.wait_for_url(walk.base)
    walk.ok("the old welcome page leads to the front page")
    page.context.close()

    page = visit(width=390)
    page.wait_for_load_state("networkidle")
    overflow = page.evaluate("document.documentElement.scrollWidth - window.innerWidth")
    walk.ok(f"the front page fits a phone (overflow {overflow}px)", overflow <= 0)
    page.click("a[title='Send feedback']")
    page.wait_for_selector("#search:not([disabled])")
    walk.ok("its feedback button opens the form", page.evaluate("document.querySelector('#feedback').open"))
    page.context.close()


def example(walk: Walk) -> None:
    print("The example list")
    context = walk.browser.new_context(viewport={"width": 1280, "height": 800})
    context.route("**/*", outside_world)
    page = context.new_page()
    page.set_default_timeout(15_000)
    page.on("pageerror", lambda e: walk.errors.append(f"page error: {e}"))
    page.goto(walk.base)
    page.click(".actions .try")
    page.wait_for_function("document.querySelectorAll('.card').length === 5")
    walk.ok("the front page's button opens the map with an example list", page.locator(".school-pin").count() == 5 and page.url == walk.base + "map/")
    walk.ok("which says that it is one", page.is_visible("#example-bar") and "example" in page.inner_text("#example-bar").lower())
    page.wait_for_timeout(600)
    hidden = page.evaluate("""[...document.querySelectorAll('.school-pin span')].filter((pin) => { const r = pin.getBoundingClientRect();
      return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest('.school-pin') == null; }).length""")
    walk.ok(f"with every pin in view, none under the key ({hidden} hidden)", hidden == 0)
    walk.readable(page, "the example list")
    page.click("[data-example='clear']")
    page.wait_for_selector("#empty:not([hidden])")
    walk.ok("one click clears it", page.locator(".card").count() == 0 and page.is_hidden("#example-bar"))
    page.click("#example-btn")
    page.wait_for_function("document.querySelectorAll('.card').length === 5")
    walk.ok("the empty list offers it too")
    page.fill("#search", "100054")
    page.click(".suggestion >> nth=0")
    page.wait_for_function("document.querySelectorAll('.card').length === 6")
    page.click("[data-example='clear']")
    page.wait_for_function("document.querySelectorAll('.card').length === 1")
    walk.ok("clearing the example leaves your own schools", "Camden" in page.inner_text(".card"))
    page.goto(walk.base + "map/#example")
    page.wait_for_selector(".card")
    page.wait_for_timeout(300)
    walk.ok("and the example never adds to a list of your own", page.locator(".card").count() == 1 and page.is_hidden("#example-bar"))
    context.close()

    page = walk.open(width=390, height=780)
    page.click("#tab-list")
    page.click("#example-btn")
    page.wait_for_function("document.querySelectorAll('.card').length === 5")
    page.click("[data-example='keep']")
    page.reload()
    page.wait_for_selector(".card")
    walk.ok("kept, it becomes an ordinary list", page.locator(".card").count() == 5 and page.is_hidden("#example-bar"))
    page.context.close()


def dark(walk: Walk) -> None:
    print("In the dark")
    context = walk.browser.new_context(viewport={"width": 1280, "height": 800}, color_scheme="dark")
    context.route("**/*", outside_world)
    page = context.new_page()
    page.set_default_timeout(15_000)
    page.on("pageerror", lambda e: walk.errors.append(f"page error: {e}"))
    ground = "getComputedStyle(document.body).backgroundColor"
    deep = "rgb(20, 24, 31)"
    page.goto(walk.base)
    walk.ok("the front page follows the system into the dark", page.evaluate(ground) == deep)
    walk.readable(page, "the front page in the dark")
    page.click(".actions .try")
    page.wait_for_function("document.querySelectorAll('.card').length === 5")
    tiles = "getComputedStyle(document.querySelector('#map .leaflet-tile-pane')).filter"
    walk.ok("so does the app, map and all", "invert(1)" in page.evaluate(tiles) and page.evaluate("getComputedStyle(document.documentElement).backgroundColor") == deep)
    walk.readable(page, "the list in the dark")
    page.click(".map-layers summary")
    page.check("#toggle-tube")
    page.wait_for_selector(".key-lines")
    page.keyboard.press("Escape")
    swatches = page.eval_on_selector_all(".key-lines .line-key", "els => els.map(e => e.style.backgroundColor || e.style.background)")
    walk.ok("the Tube lines keep TfL's colours in the dark", "rgb(0, 0, 0)" in swatches and "rgb(0, 54, 136)" in swatches)
    page.click(".card >> nth=0")
    for section in ("ofsted", "admissions", "results", "homes"):  # one section is open at a time; homes last, for the key's sold-price scale
        if section != "ofsted":
            page.click(f"[data-section='{section}'] > summary")
        if section == "homes":
            page.wait_for_selector(".sale")
        walk.readable(page, f"a school's {section} in the dark")
    page.emulate_media(color_scheme="light")
    page.wait_for_function(f"{tiles}.includes('sepia')")
    page.wait_for_function("document.querySelector('.ramp i')?.style.background.includes('191, 143, 211')")  # the script redraws a moment later
    walk.ok("and both come back if the system changes mid-visit", page.evaluate("getComputedStyle(document.documentElement).backgroundColor") == "rgb(244, 244, 241)")
    page.emulate_media(color_scheme="dark", media="print")
    walk.ok("paper stays white", page.evaluate("getComputedStyle(document.documentElement).backgroundColor") == "rgb(255, 255, 255)")
    page.emulate_media(color_scheme="dark", media="screen")
    for path, what in (("school/137005/", "a school's page"), ("school/borough/wandsworth/", "a borough's page"), ("school/", "the list of boroughs")):
        page.goto(walk.base + path)
        walk.ok(f"{what} is dark too", page.evaluate(ground) == deep)
        walk.readable(page, f"{what} in the dark")
    context.close()


def first_visit(walk: Walk) -> None:
    print("A first visit")
    page = walk.open()
    page.wait_for_function("document.querySelector('#layers-count').textContent === '1'")
    walk.ok("a first visit starts at Explore, with the schools on the map", page.get_attribute("#tab-find", "aria-selected") == "true" and page.is_visible("#pane-find"))
    page.fill("#search", "graveney")
    page.click(".suggestion >> nth=0")
    page.wait_for_selector(".card")
    walk.ok("searching adds a school with a pin", page.locator(".school-pin").count() == 1)
    walk.ok("and shows the shortlist it went to", page.get_attribute("#tab-list", "aria-selected") == "true")
    walk.add_list(page, 3)
    walk.ok("pasting a list adds the rest", page.locator(".card").count() == 3 and page.locator(".school-pin").count() == 3)
    walk.ok("cards say how sought-after each school is", page.locator(".card .chip.outline").count() == 3)
    page.fill("#search", "100530")  # an independent school, which Ofsted does not grade
    page.click(".suggestion >> nth=0")
    page.wait_for_function("document.querySelectorAll('.card').length === 4")
    rings = page.locator(".school-pin span.hollow").count()
    if page.get_attribute(".key-head", "aria-expanded") != "true":
        page.click(".key-head")
    walk.ok("an independent school's pin is a ring, and the key says so", rings == 1 and page.locator("#map .swatch.hollow").count() == 1)
    page.click(".card >> nth=3 >> button[data-action='remove']")
    page.wait_for_function("document.querySelectorAll('.card').length === 3")
    walk.readable(page, "the list, the pins and the key")

    page.click(".map-layers summary")
    page.check("#toggle-boroughs")
    page.check("#toggle-tube")
    page.wait_for_selector(".key-lines")
    walk.ok("layers switch on and the key lists them", page.inner_text("#layers-count") == "3")  # the schools were on already
    page.uncheck("#toggle-boroughs")
    page.uncheck("#toggle-tube")
    page.keyboard.press("Escape")

    page.click(".card >> nth=0")
    page.wait_for_selector("#detail-view:not([hidden]) [data-section='ofsted']")
    sections = page.eval_on_selector_all("#detail-view [data-section]", "els => els.map(e => e.dataset.section)")
    walk.ok("a school opens with its sections", sections == ["ofsted", "results", "commute", "admissions", "homes", "notes"])
    walk.ok("Ofsted is the section that is open", page.locator("#detail-view details.section[open]").evaluate_all("els => els.map(e => e.dataset.section)") == ["ofsted"])
    page.click("[data-section='admissions'] > summary")
    walk.ok("admissions shows the application figures", page.locator("#admissions .demand .stat").count() == 3)
    walk.ok("and opening it shuts the one before", page.locator("#detail-view details.section[open]").count() == 1 and not page.evaluate("document.querySelector('[data-section=ofsted]').open"))
    page.click("[data-section='results'] > summary")
    walk.ok("results shows the exam figures", page.locator("#results .stat").count() == 3 and "London's middle" in page.inner_text("#results"))
    walk.ok("sold prices are not fetched until the homes section is opened", page.locator(".sale").count() == 0)
    page.click("[data-section='homes'] > summary")
    page.wait_for_selector(".sale")
    walk.ok("sold prices are listed and mapped", page.locator(".sale").count() == 4)
    walk.ok("the filters for homes carry icons too", page.locator("#homes label.control > .ctl-name > svg.icon").count() == 4)
    walk.ok("sales at one postcode share a dot", "4 sales at 3 postcodes" in page.inner_text(".sales-bar"))
    page.hover(".sale >> nth=0")
    page.wait_for_selector(".leaflet-tooltip:has-text('EXAMPLE'), .leaflet-tooltip:has-text('Example Road')")
    walk.ok("pointing at a sale picks out its dot")
    walk.ok("a chart gives the median price of each type", page.locator(".tc-row").count() == 3 and "£650k" in page.inner_text(".tc-row[data-type='T']"))
    page.click(".tc-row[data-type='F']")
    walk.ok("a row of the chart hides that type", page.locator(".sale").count() == 2 and page.get_attribute(".tc-row[data-type='F']", "aria-pressed") == "false")
    page.click(".tc-row[data-type='F']")
    walk.readable(page, "a school's panel")
    page.click("#homes [data-mode='rent']")
    page.wait_for_selector("#rent-map")
    walk.ok("rent mode shows the borough's rents")
    page.click("#detail-view .back")
    walk.ok("back returns to the list", page.is_visible("#list-view") and page.is_hidden("#detail-view"))

    page.click("#feedback-btn")
    for kind in ("data", "idea", "question", "love", "bug"):
        page.click(f".fb-kind[data-kind='{kind}']")
        shown = page.eval_on_selector_all(".fb-set:not([hidden])", "els => els.map(e => e.dataset.kind)")
        if shown != [kind]:
            walk.ok(f"the feedback form shows the questions for '{kind}'", False)
    page.keyboard.press("Escape")
    walk.ok("the feedback form opens, changes with the kind and closes", not page.evaluate("document.querySelector('#feedback').open"))
    page.context.close()


def discover(walk: Walk) -> None:
    print("Finding schools")
    counts = "(document.querySelector('#find-count').textContent.match(/([\\d,]+) of ([\\d,]+) schools/) || []).slice(1).map(n => Number(n.replace(/,/g, '')))"
    page = walk.open()
    page.wait_for_function(f"{counts}.length === 2")
    shown, total = page.evaluate(counts)
    walk.ok(f"browsing puts every London school on the map ({total})", shown == total > 2500 and page.inner_text("#layers-count") == "1")
    pills, drop_downs = page.locator("#find-form .toggle"), page.locator("#find-form label.control")  # (the folded-away ones count too)
    bare = page.locator("#find-form .toggle:not(:has(svg.icon)), #find-form label.control:not(:has(svg.icon))")
    walk.ok(f"every filter carries an icon ({pills.count()} kinds of school, {drop_downs.count()} drop-downs)", pills.count() == 6 and drop_downs.count() == 5 and bare.count() == 0)
    walk.ok("the distance filter waits for a home pin", page.is_disabled("[data-find='within']"))
    page.click("[data-phase='Secondary']")
    painted = "getComputedStyle(document.querySelector(\"[data-phase='%s']\")).backgroundColor"
    walk.ok("a chosen kind of school looks chosen", page.evaluate(painted % "Secondary") != page.evaluate(painted % "Primary"))
    page.click(".more-filters summary")
    page.select_option("[data-find='gender']", "Girls")
    page.wait_for_selector("[data-find-act='clear']")
    walk.ok("filters that are folded away still say how many are on", page.inner_text("#more-count") == "1")
    shown, total = page.evaluate(counts)
    walk.ok(f"filters narrow them down ({shown} secondary schools for girls)", 0 < shown < 200)
    walk.ok("the key says the map is filtered", page.locator(".key-note").count() == 1)
    page.click("[data-find-act='clear']")
    page.wait_for_selector("[data-find-act='clear']", state="detached")
    shown, total = page.evaluate(counts)
    walk.ok("clearing the filters brings them all back", shown == total and page.locator(".key-note").count() == 0)
    page.context.close()

    page = walk.open(places=True)
    page.click("#tab-find")
    page.select_option("[data-find='within']", "2")
    page.wait_for_selector("[data-near='home'] li")
    rows = page.locator("[data-near='home'] li").count()
    walk.ok(f"with a home pin the nearest schools are listed ({rows})", 1 <= rows <= 5)
    page.click("[data-near='home'] [data-add] >> nth=0")
    page.wait_for_selector("#tab-count:not([hidden])")
    walk.ok("one click adds a school from that list, and the shortlist tab counts it", page.locator("#find-results li .chip").count() == 1 and page.inner_text("#tab-count") == "1")
    walk.ok("without leaving Explore", page.get_attribute("#tab-find", "aria-selected") == "true")
    page.click("[data-near='home'] .find-name >> nth=1")
    page.wait_for_selector(".leaflet-popup .popup-name")
    walk.ok("a name in the list opens that school on the map", page.locator(".leaflet-popup .btn").count() == 1)
    page.context.close()


def street(walk: Walk) -> None:
    print("Schools near a street")
    page = walk.open()
    page.click("#tab-find")
    page.fill("#find-street", "Example Road")
    page.wait_for_selector("#find-street-list .suggestion")
    walk.ok("typing a street suggests it", "Example Road" in page.inner_text("#find-street-list"))
    page.keyboard.press("Enter")
    page.wait_for_selector("#find-results li")
    rows = page.locator("#find-results li").count()
    walk.ok(f"choosing it lists the nearest schools ({rows})", 1 <= rows <= 8 and "nearest to example road" in page.locator("#find-results h4").first.inner_text().lower())
    walk.ok("the street is shown, and is not made home", "Example Road" in page.inner_text("#find-spot") and page.locator(".place-pin:not(.spot-pin)").count() == 0)
    walk.ok("it is pinned on the map", page.locator(".spot-pin").count() == 1)
    walk.ok("the distance filter now works", page.is_enabled("[data-find='within']"))
    page.select_option("[data-find='within']", "1")
    page.wait_for_function("document.querySelector('#find-count').textContent.includes(' match')")
    walk.ok("a distance narrows the schools to those near the street", 0 < page.evaluate("Number(document.querySelector('#find-count strong').textContent.replace(/,/g, ''))") < 500)
    page.click("[data-find-act='forget']")
    page.wait_for_selector("#find-spot:empty", state="attached")
    walk.ok("clearing it takes the pin and the list away", page.locator(".spot-pin").count() == 0 and page.locator("#find-results li").count() == 0)
    page.context.close()

    page = walk.open(places=True)
    page.click("#tab-find")
    page.wait_for_selector("#find-results li")
    page.fill("#find-street", "Example Road")
    page.wait_for_selector("#find-street-list .suggestion")
    page.keyboard.press("Enter")
    page.wait_for_selector("#find-results h4:has-text('Example Road')")
    walk.ok("a street takes the place of home and work while it is set", page.locator("#find-results h4").count() == 1)
    page.click("[data-find-act='forget']")
    page.wait_for_selector("#find-results h4:has-text('home')")
    heads = [h.lower() for h in page.locator("#find-results h4").all_inner_texts()]
    walk.ok("with home and work pinned, clearing the street goes back to measuring from them", heads == ["nearest to home", "nearest to work", "nearest to both"])
    page.context.close()


def nearby(walk: Walk) -> None:
    print("Nearest to home, work and both")
    in_reach = "Number(document.querySelector('#find-count strong').textContent.replace(/,/g, ''))"
    page = walk.open(places=True)
    page.click("#tab-find")
    page.wait_for_selector("#find-results li")
    heads = lambda: [h.lower() for h in page.locator("#find-results h4").all_inner_texts()]
    is_open = lambda key: page.evaluate(f"document.querySelector(\"[data-near='{key}']\").open")
    first = lambda key: page.locator(f"[data-near='{key}'] .find-name").first.text_content()
    walk.ok("with home and work pinned there are three lists: home, work and both", heads() == ["nearest to home", "nearest to work", "nearest to both"])
    counts = [page.locator(f"[data-near='{key}'] li").count() for key in ("home", "work", "both")]
    walk.ok(f"each shows a handful of schools {counts}", all(1 <= n <= 5 for n in counts))
    walk.ok("the schools nearest work are not those nearest home", first("work") != first("home"))
    walk.ok("a school near both says how far it is from each", all(w in page.inner_text("[data-near='both'] li >> nth=0") for w in ("from home", "from work")))
    walk.ok("and that list says how it is ranked", "farther" in page.inner_text("[data-near='both']"))
    page.click("[data-near='work'] .find-name >> nth=0")
    page.wait_for_selector(".leaflet-popup .popup-name")
    popup = page.inner_text(".leaflet-popup")
    walk.ok("a school's popup says how far it is from each place", "from home" in popup and "from work" in popup)

    name = first("home")
    page.click("[data-near='home'] > summary")
    page.wait_for_function("!document.querySelector(\"[data-near='home']\").open")
    walk.ok("a list folds away to its heading, with its first school beside it", page.is_hidden("[data-near='home'] ol") and page.inner_text("[data-near='home'] .gist") == name)
    walk.ok("the other lists stay open", is_open("work") and is_open("both"))
    page.click("[data-near='work'] [data-add] >> nth=0")
    page.wait_for_selector("#tab-count:not([hidden])")
    walk.ok("a folded list stays folded when the lists are redrawn", not is_open("home") and is_open("work"))
    page.reload()
    page.wait_for_selector("#status.ready")
    page.click("#tab-find")
    page.wait_for_selector("[data-near='work'] li")
    walk.ok("and on the next visit", not is_open("home") and is_open("work") and is_open("both"))
    page.click("[data-near='home'] > summary")
    page.wait_for_function("document.querySelector(\"[data-near='home']\").open")
    page.reload()
    page.wait_for_selector("#status.ready")
    page.click("#tab-find")
    page.wait_for_selector("[data-near='home'] li")
    walk.ok("unfolding it is remembered too", is_open("home"))
    shut = lambda: page.evaluate("JSON.parse(localStorage['home-school-prefs']).nearShut")
    page.focus("[data-near='work'] > summary")
    page.keyboard.press("Enter")
    page.wait_for_function("!document.querySelector(\"[data-near='work']\").open")
    folded = shut()
    page.keyboard.press("Space")
    page.wait_for_function("document.querySelector(\"[data-near='work']\").open")
    walk.ok("the keyboard folds a list (Enter) and unfolds it (Space), and both are remembered", folded == ["work"] and shut() == [])

    map_idle(page)
    page.select_option("[data-find='within']", "2")
    page.wait_for_function("document.querySelector('#find-count').textContent.includes(' match')")
    both = page.evaluate(in_reach)
    walk.ok("nothing is within 2 miles of both places, and the list says so", page.locator("[data-near='both'] li").count() == 0 and "close to both" in page.inner_text("[data-near='both']"))
    away = page.eval_on_selector_all("[data-near='home'] li .small, [data-near='work'] li .small", "els => els.map(e => parseFloat(e.textContent.split('·')[1]))")
    walk.ok(f"home's and work's lists keep to the distance ({len(away)} schools)", len(away) >= 2 and all(miles <= 2 for miles in away))
    both_pins_in_view = """() => {
      const map = document.querySelector('#map').getBoundingClientRect();
      const pins = [...document.querySelectorAll('.place-pin:not(.spot-pin)')].map((pin) => pin.getBoundingClientRect());
      return pins.length === 2 && pins.every((b) => b.left >= map.left && b.right <= map.right && b.top >= map.top && b.bottom <= map.bottom);
    }"""
    try:
        page.wait_for_function(both_pins_in_view, timeout=5_000)  # the map glides over to take in both rings
        framed = True
    except PlaywrightTimeout:
        framed = False
    walk.ok("the map shows both places", framed)
    page.context.close()

    page = walk.open(storage={"schoolside-places": {"home": PLACES["home"]}})
    page.click("#tab-find")
    page.wait_for_selector("#find-results li")
    heads = [h.lower() for h in page.locator("#find-results h4").all_inner_texts()]
    rows = page.locator("[data-near='home'] li").count()
    walk.ok(f"with only home pinned there is one list, and it is longer ({rows})", heads == ["nearest to home"] and rows == 8)
    walk.ok("and a nudge to pin work", "pin your work" in page.inner_text("#find-results").lower())
    page.select_option("[data-find='within']", "2")
    page.wait_for_function("document.querySelector('#find-count').textContent.includes(' match')")
    home_only = page.evaluate(in_reach)
    walk.ok(f"pinning work as well puts more schools in reach ({both} against {home_only})", both > home_only)
    page.click("[data-find-act='places']")
    page.wait_for_selector("#pane-commute:not([hidden])")
    walk.ok("the nudge goes to the box for work", page.evaluate("document.activeElement.id") == "place-work")
    page.context.close()

    page = walk.open(storage={"schoolside-places": {"work": PLACES["work"]}})
    page.click("#tab-find")
    page.wait_for_selector("#find-results li")
    heads = [h.lower() for h in page.locator("#find-results h4").all_inner_texts()]
    walk.ok("with only work pinned the list is of schools near it, with a nudge to pin home", heads == ["nearest to work"] and "pin your home" in page.inner_text("#find-results").lower())
    page.context.close()


# Leaflet keeps the map to itself; this catches it as it is made, so that the dots can be asked how they are drawn.
CATCH_MAP = """
(() => { let leaflet; Object.defineProperty(window, 'L', { configurable: true, get: () => leaflet,
  set: (v) => { leaflet = v; v.Map.addInitHook(function () { window.__map = this; }); } }); })();
"""
# One graded school's dot: how wide, how solid, and what it is edged in.
A_DOT = """() => { const dot = Object.values(window.__map?._layers || {}).find((l) => l.hollow === false);
  return dot && { radius: dot.options.radius, solid: dot.options.fillOpacity === 1, white: dot.options.color === '#ffffff' }; }"""


def dots(walk: Walk) -> None:
    print("The dots")
    page = walk.open()
    page.add_init_script(CATCH_MAP)
    page.reload()
    page.wait_for_function(A_DOT)
    overview = page.evaluate(A_DOT)
    walk.ok("over the whole of London the dots are small, soft and edged in white", overview["white"] and not overview["solid"])
    page.evaluate("() => { window.__map.setZoom(15, { animate: false }); }")
    close = page.evaluate(A_DOT)
    walk.ok(f"zoomed in they are solid, dark-rimmed and larger ({overview['radius']} to {close['radius']}px)", close["solid"] and not close["white"] and close["radius"] > overview["radius"])
    page.click(".map-basemap [data-base='satellite']")
    walk.ok("and on the photographs their rim is white", page.evaluate(A_DOT)["white"] and page.evaluate(A_DOT)["solid"])
    page.context.close()


def tabs(walk: Walk) -> None:
    print("The tabs")
    page = walk.open()
    walk.ok("the tabs run from finding to keeping: Explore, Commute, Shortlist", [t.strip() for t in page.locator(".tabs [role='tab']").all_inner_texts()] == ["Explore", "Commute", "Shortlist"])
    walk.ok("and each has an icon", page.locator(".tabs [role='tab'] > svg.icon").count() == 3)
    walk.ok("with nothing on the shortlist, a visit starts at Explore", page.get_attribute("#tab-find", "aria-selected") == "true" and page.is_visible("#pane-find") and page.is_hidden("#pane-list"))
    page.click("#tab-list")
    walk.ok("and the empty shortlist says how to fill it", page.is_visible("#empty"))
    page.keyboard.press("ArrowLeft")
    walk.ok("the arrow keys move between tabs", page.get_attribute("#tab-commute", "aria-selected") == "true" and page.is_visible("#commute-panel") and page.is_hidden("#pane-list"))
    page.keyboard.press("Home")
    walk.ok("Home goes to the first", page.get_attribute("#tab-find", "aria-selected") == "true" and page.is_visible("#pane-find"))
    page.keyboard.press("End")
    walk.ok("End goes to the last", page.get_attribute("#tab-list", "aria-selected") == "true" and page.is_visible("#pane-list"))
    page.keyboard.press("ArrowRight")
    round_right = page.get_attribute("#tab-find", "aria-selected") == "true"
    page.keyboard.press("ArrowLeft")
    walk.ok("and the tabs go round, both ways", round_right and page.get_attribute("#tab-list", "aria-selected") == "true")
    walk.ok("home and work can be set before there is a school", page.locator("#commute-panel .place").count() == 2 and not page.evaluate("document.querySelector('#commute-panel').hidden"))
    page.click("#browse-btn")
    walk.ok("Browse the map goes to Explore, with the schools on the map", page.get_attribute("#tab-find", "aria-selected") == "true" and page.inner_text("#layers-count") == "1")
    page.click("#tab-list")
    page.click("#example-btn")
    page.wait_for_function("document.querySelectorAll('.card').length === 5")
    walk.ok("the shortlist tab counts the schools", page.inner_text("#tab-count") == "5")
    page.click(".card >> nth=0")
    page.click("[data-section='commute'] > summary")
    page.click("[data-act='places']")
    page.wait_for_selector("#pane-commute:not([hidden])")
    walk.ok("'Set home and work' on a school's page opens the commute tab at the first box", page.evaluate("document.activeElement.id") == "place-home")
    page.goto(walk.base + "map/")  # back another day, with a list by now
    page.wait_for_selector(".card")
    walk.ok("with schools on it, a visit starts at the shortlist", page.get_attribute("#tab-list", "aria-selected") == "true" and page.is_visible("#pane-list"))
    page.context.close()

    page = walk.open(path="#schools=137005")
    page.wait_for_selector("#share-banner:not([hidden])")
    walk.ok("a shared link opens at the shortlist too, where its schools will go", page.get_attribute("#tab-list", "aria-selected") == "true")
    page.context.close()


def map_tools(walk: Walk) -> None:
    print("Moving around the map")
    page = walk.open(places=True)
    walk.add_list(page, 3)
    tiles = "[...document.querySelectorAll('#map .leaflet-tile-pane img')].map((img) => img.src)"
    walk.ok("the map starts as a street map", page.get_attribute(".map-basemap [data-base='map']", "aria-pressed") == "true" and page.locator("#map.satellite").count() == 0)
    page.click(".card >> nth=0")
    page.wait_for_selector("path[stroke-dasharray]")
    street_ink = page.get_attribute("path[stroke-dasharray]", "stroke")
    page.click(".map-basemap [data-base='satellite']")
    page.wait_for_function(f"{tiles}.some((src) => src.includes('World_Imagery'))")
    walk.ok("Satellite swaps in the aerial photographs, with Esri credited", page.locator("#map.satellite").count() == 1 and "Esri" in page.inner_text(".leaflet-control-attribution"))
    walk.ok("and lets the street tiles go", not any("openstreetmap" in src for src in page.evaluate(tiles)))
    walk.ok("photographs keep their colours, unlike the washed-out map", page.evaluate("getComputedStyle(document.querySelector('#map .leaflet-tile-pane')).filter") == "none")
    walk.ok("what is drawn on them changes to light ink", page.get_attribute("path[stroke-dasharray]", "stroke") != street_ink)
    page.reload()
    page.wait_for_selector("#status.ready")  # (the school is still open, so the search box is not on show)
    walk.ok("the choice is remembered", page.locator("#map.satellite").count() == 1 and page.get_attribute(".map-basemap [data-base='satellite']", "aria-pressed") == "true")
    page.click(".map-basemap [data-base='map']")
    page.wait_for_function(f"{tiles}.some((src) => src.includes('openstreetmap'))")
    walk.ok("and the street map comes back", page.locator("#map.satellite").count() == 0 and page.evaluate("getComputedStyle(document.querySelector('#map .leaflet-tile-pane')).filter") != "none")

    page.wait_for_selector(".map-links")  # (the school is still open after the reload)
    links = page.eval_on_selector_all(".map-links a", "els => els.map((a) => [a.href, a.target, a.rel])")
    walk.ok("a school's page links to it in Google Maps, Street View and Directions", len(links) == 3 and all(h.startswith("https://www.google.com/maps/") and t == "_blank" and "noopener" in r for h, t, r in links))
    walk.ok("the school is found by name, not just by a pin", "Graveney" in links[0][0] and "query=" in links[0][0])
    walk.ok("directions start from home when one is set", "origin=51.431300" in links[2][0] and "travelmode=transit" in links[2][0])

    page.click("[data-nav='reset']")  # to have the view settled on the school before it is moved
    page.wait_for_timeout(700)
    here = page.get_attribute("[data-nav='google']", "href")
    walk.ok("the map has a button for this view in Google Maps", here.startswith("https://www.google.com/maps/@?api=1&map_action=map&center=") and "zoom=" in here)
    box = page.eval_on_selector("#map", "e => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; }")
    cx, cy = box[0] + box[2] / 2, box[1] + box[3] / 2
    page.mouse.move(cx, cy)
    page.mouse.down()
    page.mouse.move(cx + 160, cy + 90, steps=8)
    page.mouse.up()
    page.wait_for_function("(old) => document.querySelector('[data-nav=google]').href !== old", arg=here)
    walk.ok("dragging the map moves it, and the Google Maps button follows", page.get_attribute("[data-nav='google']", "href") != here)
    page.click("[data-nav='reset']")
    page.wait_for_timeout(900)  # the map glides back
    view = lambda url: [float(n) for n in re.search(r"center=([-\d.]+)%2C([-\d.]+)&zoom=(\d+)", url).groups()]
    walk.ok("the recentre button brings the school back", all(abs(a - b) < 1e-4 for a, b in zip(view(page.get_attribute("[data-nav='google']", "href")), view(here))))
    page.click(".map-basemap [data-base='satellite']")
    walk.ok("and Google Maps is opened on satellite when the map is", "basemap=satellite" in page.get_attribute("[data-nav='google']", "href"))
    page.click(".map-basemap [data-base='map']")

    page.click(".map-layers summary")
    page.check("#toggle-boroughs")
    page.keyboard.press("Escape")
    page.wait_for_function("document.querySelector('.leaflet-control-attribution').textContent.includes('Boroughs')")  # the outlines have loaded
    page.mouse.move(cx + 100, cy + 20)  # away from the school's pin, which is at the middle
    page.mouse.move(cx + 140, cy + 60, steps=6)
    page.wait_for_selector("#map.over-area")
    walk.ok("over a borough the cursor is still the hand that grabs the map", page.evaluate("getComputedStyle(document.querySelector('#map canvas.leaflet-interactive')).cursor") == "grab")
    page.click(".map-layers summary")
    page.uncheck("#toggle-boroughs")
    page.keyboard.press("Escape")

    before = page.get_attribute("[data-directions]", "href")
    page.mouse.click(cx - 200, cy + 150, button="right")  # (the key covers the bottom right)
    page.wait_for_selector(".here")
    page.click("[data-here='home']")
    page.wait_for_function("(old) => document.querySelector('[data-directions]').href !== old", arg=before)
    walk.ok("moving home moves where Directions start from", "origin=51.431300" not in page.get_attribute("[data-directions]", "href"))

    page.click("[data-action='back']")
    page.mouse.click(cx + 120, cy - 100, button="right")
    page.wait_for_selector(".here")
    page.wait_for_function("document.querySelector('.here-where').textContent.includes('SW17 9BU')")
    walk.ok("a right-click says what is there, and offers Google Maps and Street View", all(w in page.inner_text(".here") for w in ("Wandsworth", "Schools near here", "Google Maps", "Street View")))
    walk.ok("Street View opens at that very spot", "map_action=pano" in page.get_attribute(".here-links a >> nth=1", "href"))
    page.click("[data-here='schools']")
    page.wait_for_selector("#pane-find:not([hidden]) .spot-name")
    walk.ok("'Schools near here' lists them, named by postcode", "SW17 9BU" in page.inner_text("#find-spot") and page.locator("#find-results li").count() >= 1 and page.locator(".spot-pin").count() == 1)
    page.mouse.click(cx - 150, cy + 80, button="right")
    page.wait_for_selector(".here")
    page.click("[data-here='work']")
    page.click("#tab-commute")
    walk.ok("'Set as work' puts the work pin there", "Pin near SW17 9BU" in page.inner_text(".place[data-kind='work']"))
    page.context.close()


def commute(walk: Walk) -> None:
    print("The commute")
    page = walk.open(places=True)
    asked: list[str] = []
    page.on("request", lambda r: "/Journey/JourneyResults/" in r.url and asked.append(r.url))
    walk.add_list(page, 3)
    page.click("#tab-commute")
    page.click("[data-rank]")
    page.wait_for_function("document.querySelectorAll('.card-commute').length >= 3")
    page.click("[data-show-list]")  # offered once every school has a time
    walk.ok("ranking writes a time on every card and sorts the list", page.is_visible("#sort-bar") and page.locator(".card-commute:visible").count() == 3)
    page.click(".card >> nth=0")
    page.click("[data-section='commute'] > summary")
    page.click("#commute [data-act='plan']")
    page.wait_for_selector("#commute .option")
    walk.ok("a school's page offers route options", page.locator("#commute .option").count() >= 2)
    if TFL_RELAY:
        walk.ok("journeys are asked through the relay", bool(asked) and all(url.startswith(f"{TFL_RELAY}/tfl/") for url in asked))
        walk.ok("and the About text says so", page.eval_on_selector("[data-tfl-relay-note]", "el => !el.hidden"))
    page.context.close()


def side_by_side(walk: Walk) -> None:
    print("Side by side")
    page = walk.open(places=True)
    walk.add_list(page, 3)
    page.evaluate("window.print = () => { window.printed = document.querySelector('#print-root').textContent; }")
    page.click("#table-btn")
    page.wait_for_selector("#table .side tr[data-urn]")
    rows = "Array.from(document.querySelectorAll('#table tr[data-urn]'), r => r.dataset.urn)"
    before = page.evaluate(rows)
    walk.ok("the table has a row for every school", len(before) == 3)
    walk.ok("each has its exam results", page.locator("#table td[data-label='Results'] strong").count() == 3)
    page.click("[data-tool='sold']")
    page.click("[data-tool='commute']")
    page.wait_for_function("!document.querySelector('#table [data-tool]')")
    filled = page.locator("#table td[data-label='Commute'] strong").count(), page.locator("#table td[data-label='Homes sold nearby'] strong").count()
    walk.ok("commutes and sold prices fill in for every school", filled == (3, 3))
    with page.expect_download() as saved:
        page.click("#table-csv")
    sheet = Path(saved.value.path()).read_bytes().decode("utf-8-sig").split("\r\n")  # bytes: reading as text would hide the line ends
    named = saved.value.suggested_filename.endswith(".csv")
    walk.ok("the spreadsheet has a row for every school, with its commute", named and len(sheet) == 5 and "Commute (minutes)" in sheet[0] and ",56," in sheet[1])
    page.click("#table tr[data-urn] >> nth=0 >> [data-move='1']")
    page.wait_for_function(f"{rows}[1] === '{before[0]}'")
    cards = page.eval_on_selector_all(".card", "els => els.map(e => e.dataset.urn)")
    walk.ok("moving a row down reorders the list and its pins", cards == [before[1], before[0], before[2]])
    grip = page.locator("#table tr[data-urn] >> nth=2 >> .grip").bounding_box()
    top = page.locator("#table tr[data-urn] >> nth=0 >> .c-name").bounding_box()
    page.mouse.move(grip["x"] + grip["width"] / 2, grip["y"] + grip["height"] / 2)
    page.mouse.down()
    page.mouse.move(top["x"] + 40, top["y"] + 30, steps=6)
    page.mouse.move(top["x"] + 40, top["y"] + 5, steps=4)
    page.mouse.up()
    page.wait_for_function(f"{rows}[0] === '{before[2]}'")
    walk.ok("dragging a row by its handle moves it")
    page.fill("#table tr[data-urn] >> nth=0 >> textarea", "Ask about the waiting list")
    page.evaluate("document.querySelector('#table-print').click()")
    walk.ok("printing takes the table and the note", "Ask about the waiting list" in page.evaluate("window.printed || ''"))
    page.evaluate("window.dispatchEvent(new Event('afterprint'))")
    page.click("#table tr[data-urn] >> nth=0 >> [data-open]")
    page.wait_for_selector("#detail-view:not([hidden]) [data-section='notes']")
    walk.ok("the note is on the school's own page too", "Ask about the waiting list" in page.inner_text("#gist-notes"))
    page.context.close()


def report(walk: Walk) -> None:
    print("The report")
    page = walk.open(places=True)
    walk.add_list(page, 3)
    # "void": Playwright calls a function that an expression evaluates to, and this one is for later.
    page.evaluate(
        """void (window.print = () => {
            const root = document.querySelector('#print-root');
            window.printed = {
                text: root.textContent,
                schools: root.querySelectorAll('.rp-school').length,
                dots: root.querySelectorAll('.overview .ov-dot').length,
                places: root.querySelectorAll('.overview .ov-place').length,
            };
        })"""
    )
    page.click("#report-btn")
    page.wait_for_selector("#report[open]")
    walk.ok("home and work are left out unless asked for", not page.is_checked("#rp-places"))
    page.click("#rp-go")
    page.wait_for_function("window.printed")
    made = page.evaluate("window.printed")
    walk.ok("the report has a map, the table and a page for each school", (made["dots"], made["schools"]) == (3, 3) and "side by side" in made["text"])
    walk.ok("it looked up the homes sold near each school", made["text"].count("median across") == 3)
    walk.ok("it keeps home, work and the commutes out", made["places"] == 0 and "by way of the school" not in made["text"])
    page.evaluate("window.dispatchEvent(new Event('afterprint')); window.printed = null")
    page.click("#report-btn")
    page.check("#rp-places")
    page.click("#rp-go")
    page.wait_for_function("window.printed")
    made = page.evaluate("window.printed")
    walk.ok("ticked, it shows both pins and every commute", made["places"] == 2 and made["text"].count("by way of the school") == 3)
    page.evaluate("window.dispatchEvent(new Event('afterprint'))")
    # One school on a sheet of its own; the choice about home and work carries over.
    page.evaluate("window.printed = null")
    page.click(".card >> nth=0")
    page.click("#detail-view [data-action='print']")
    page.wait_for_selector("#report[open]")
    walk.ok("a school's page offers a printout of its own", "one sheet" in page.inner_text("#rp-intro"))
    page.click("#rp-go")
    page.wait_for_function("window.printed")
    made = page.evaluate("window.printed")
    sheet = (made["schools"], made["dots"], made["places"], made["text"].count("by way of the school"))
    walk.ok("the sheet has that school alone, its map and its commute", sheet == (1, 1, 2, 1) and "side by side" not in made["text"])
    page.evaluate("window.dispatchEvent(new Event('afterprint'))")
    page.context.close()


def news(walk: Walk) -> None:
    print("New since the last visit")
    # Graveney as it might have looked a month ago: an older inspection and last year's results.
    before = {"name": "Graveney School", "ofsted": ["Good", "2019-01-15"], "ks4": [2025, 63.9], "demand": {"7": [2026, 619, 282]}}
    page = walk.open(
        storage={
            "schoolside-shortlist": [{"urn": 137005}, {"urn": 100054}],
            "schoolside-seen": {"137005": {"at": "2026-11-01", "snap": before}},
        }
    )
    page.wait_for_selector("#news:not([hidden])")
    text = page.inner_text("#news")
    walk.ok("a school that changed is listed with what is new", all(part in text for part in ("1 November", "Graveney School", "Outstanding (it was Good)", "GCSE results are out")))
    walk.ok("a school seen for the first time is not", "Camden" not in text and "Applications" not in text)
    page.click("#news [data-dismiss]")
    walk.ok('"Got it" puts the note away', page.is_hidden("#news"))
    page.reload()
    page.wait_for_selector(".card")
    walk.ok("and it stays away on the next visit", page.is_hidden("#news"))
    page.context.close()


def school_pages(walk: Walk) -> None:
    print("A school's own page")
    context = walk.browser.new_context(viewport={"width": 390, "height": 780})
    context.route("**/*", outside_world)
    page = context.new_page()
    page.set_default_timeout(15_000)
    page.on("pageerror", lambda e: walk.errors.append(f"page error: {e}"))
    page.goto(walk.base + "school/137005/")
    text = page.inner_text("main")
    walk.ok("it reads without the app", all(part in text for part in ("Graveney School", "Ofsted", "Attainment 8", "How sought-after")))
    styled = page.evaluate("getComputedStyle(document.querySelector('.cta')).backgroundColor") == "rgb(31, 58, 95)"
    walk.ok("its tags have icons", page.locator(".chips li .icon").count() == page.locator(".chips li").count() >= 2)
    walk.ok("it leads with the main figures and shows where the school is", page.locator(".glance li").count() >= 3 and page.evaluate("document.querySelector('.locator img').naturalWidth > 0"))
    overflow = page.evaluate("document.documentElement.scrollWidth - window.innerWidth")
    walk.ok(f"it is styled and fits a phone (overflow {overflow}px)", styled and overflow <= 0)
    walk.readable(page, "a school's page")
    page.click(".cta")
    page.wait_for_selector("#share-banner:not([hidden])")
    walk.ok("its button leads into the app, which offers to add the school", "Graveney School" in page.inner_text("#share-banner"))
    page.click("#share-banner [data-act='add']")
    page.wait_for_selector("#detail-view:not([hidden])")
    walk.ok("and then opens it", "Graveney School" in page.inner_text("#detail-view h2"))
    page.goto(walk.base + "school/")
    page.click("a[href='borough/wandsworth/']")
    people = page.inner_text("main")
    walk.ok(
        "a borough's page says who lives there, beside London",
        page.locator(".glance.people li .badge svg").count() == 4 and page.locator("#census .card").count() == 2 and "London as a whole" in people,
    )
    overflow = page.evaluate("document.documentElement.scrollWidth - window.innerWidth")
    walk.ok(f"and fits a phone (overflow {overflow}px)", overflow <= 0)
    walk.readable(page, "a borough's page")
    page.click("a[href='../../137005/']")
    walk.ok("the borough lists lead to it too", page.url.endswith("/school/137005/"))
    context.close()


def shared_link(walk: Walk) -> None:
    print("A shared link")
    page = walk.open(path="#schools=137005,100054")
    page.wait_for_selector("#share-banner:not([hidden])")
    walk.ok("the banner names the schools", page.locator("#share-banner li").count() == 2)
    page.click("#share-banner button >> nth=0")
    page.wait_for_function("document.querySelectorAll('.card').length === 2")
    walk.ok("accepting adds them to the list")
    page.context.close()


def at_rest(page: Page) -> None:
    """Wait for the sheet to land: it glides to its new height, and is measured only once it is there."""
    page.wait_for_function("!document.querySelector('.layout').matches('.dragging, .settling')")


def phone(walk: Walk) -> None:
    print("A phone")
    page = walk.open(width=390, height=800, places=True)
    walk.add_list(page, 3)
    page.click("#tab-find")
    page.wait_for_selector("#find-results li")
    overflow = page.evaluate("document.documentElement.scrollWidth - window.innerWidth")
    walk.ok(f"the school finder fits the screen (overflow {overflow}px)", overflow <= 0)
    page.click("#tab-list")
    page.click(".card >> nth=0")
    page.wait_for_selector("#detail-view:not([hidden]) [data-section='homes']")
    overflow = page.evaluate("document.documentElement.scrollWidth - window.innerWidth")
    walk.ok(f"nothing is wider than the screen (overflow {overflow}px)", overflow <= 0)
    walk.ok("the feedback button is reachable", page.is_visible("#feedback-btn"))
    page.click("[data-action='back']")
    page.wait_for_selector("#list-view:not([hidden])")
    sheet = lambda: page.evaluate("({ map: Math.round(document.querySelector('#map').getBoundingClientRect().height), sheet: document.querySelector('.layout').dataset.sheet, scrolls: document.documentElement.scrollHeight - window.innerHeight })")
    half = sheet()
    walk.ok(f"the map and the list share one screen (map {half['map']}px)", half["sheet"] == "half" and 200 < half["map"] < 450 and half["scrolls"] <= 0)
    page.click("#sheet-handle")
    at_rest(page)
    full = sheet()
    walk.ok("a tap on the handle gives the list the screen", full["sheet"] == "full" and full["map"] < 110)
    walk.ok("with no key or zoom buttons crammed into the strip of map left", not page.is_visible(".key") and not page.is_visible(".leaflet-control-zoom"))
    box = page.locator("#sheet-handle").bounding_box()
    page.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
    page.mouse.down()
    page.mouse.move(box["x"] + box["width"] / 2, 780, steps=8)
    page.wait_for_timeout(150)
    page.mouse.up()
    at_rest(page)
    low = sheet()
    walk.ok("and dragging it down gives the map the screen", low["sheet"] == "peek" and low["map"] > 550)
    closest = """() => { const at = [...document.querySelectorAll('.school-pin > span, .place-pin > span')].map((e) => { const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; });
      return Math.round(Math.min(...at.flatMap((a, i) => at.slice(i + 1).map((b) => Math.hypot(a[0] - b[0], a[1] - b[1]))))); }"""
    for _ in range(3):  # zoom well out, where the pins would pile up
        page.click(".leaflet-control-zoom-out")
        page.wait_for_timeout(350)
    gap = page.evaluate(closest)
    walk.ok(f"pins that would cover one another are nudged apart (closest {gap}px)", gap >= 22 and page.locator(".leaflet-marker-icon .stem").count() >= 1)
    page.context.close()


# The dot with the most room around it, clear of the buttons at the map's edges: where it is on the page.
A_DOT_APART = """() => { const map = window.__map, size = map.getSize(), box = map.getContainer().getBoundingClientRect();
  const dots = Object.values(map._layers).filter((l) => l.hollow !== undefined).map((l) => ({ at: map.latLngToContainerPoint(l.getLatLng()), r: l.getRadius() }));
  const free = dots.filter((d) => d.at.x > 70 && d.at.x < size.x - 90 && d.at.y > 80 && d.at.y < size.y - 80)
    .map((d) => ({ x: box.x + d.at.x, y: box.y + d.at.y, r: d.r, gap: Math.min(...dots.filter((o) => o !== d).map((o) => d.at.distanceTo(o.at))) }));
  return free.sort((a, b) => b.gap - a.gap)[0]; }"""


def fingers(walk: Walk) -> None:
    print("A phone, by touch")
    page = walk.open(width=390, height=800, places=True, touch=True)
    page.add_init_script(CATCH_MAP)
    page.reload()
    page.wait_for_function(A_DOT)
    cdp = page.context.new_cdp_session(page)

    def swipe(x: float, y0: float, y1: float, hold: int = 120) -> None:  # a finger put down, moved and lifted
        cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": x, "y": y0}]})
        for i in range(1, 9):
            page.wait_for_timeout(16)
            cdp.send("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": [{"x": x, "y": y0 + (y1 - y0) * i / 8}]})
        page.wait_for_timeout(hold)
        cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
        at_rest(page)

    page.evaluate("() => { window.__map.setView([51.45, -0.2], 15, { animate: false }); }")
    page.wait_for_function(f"({A_DOT_APART})()?.gap > 60")
    dot = page.evaluate(A_DOT_APART)
    page.touchscreen.tap(dot["x"] + dot["r"] + 9, dot["y"])
    page.wait_for_timeout(300)
    walk.ok(f"a finger that lands beside a dot still gets its school ({dot['r'] + 9:.0f}px from the middle)", page.locator(".leaflet-popup").count() == 1)
    page.touchscreen.tap(dot["x"] + dot["r"] + 9, dot["y"] + 40)
    page.wait_for_timeout(300)
    walk.ok("and a press on the bare map puts the school away again", page.locator(".leaflet-popup").count() == 0)

    walk.add_list(page, 3)
    small = page.evaluate("[...document.querySelectorAll('input, select, textarea')].filter((e) => e.offsetParent && parseFloat(getComputedStyle(e).fontSize) < 16).map((e) => e.id || e.name || e.type)")
    walk.ok("every field is set large enough that the phone does not zoom in on it" + (f": {', '.join(small)}" if small else ""), not small)
    short = page.evaluate("[...document.querySelectorAll('.tab, .card .icon-btn, #share-btn, .map-btn, .leaflet-control-zoom a')].filter((e) => e.offsetParent && Math.min(e.getBoundingClientRect().width, e.getBoundingClientRect().height) < 36).map((e) => e.id || e.className)")
    walk.ok("and the buttons are big enough for a fingertip" + (f": {', '.join(short[:5])}" if short else ""), not short)

    scrolled = page.evaluate("""() => { const list = document.querySelector('#sidebar'); list.scrollTop = 300;
      const tab = document.querySelector('#tab-commute').getBoundingClientRect();
      return { by: list.scrollTop, hit: document.elementFromPoint(tab.x + tab.width / 2, tab.y + tab.height / 2)?.closest('.tab')?.id }; }""")
    walk.ok("with the list scrolled, the tabs stay in reach under the handle", scrolled["by"] > 0 and scrolled["hit"] == "tab-commute")
    page.evaluate("document.querySelector('#sidebar').scrollTop = 0")

    snap = lambda: page.evaluate("document.querySelector('.layout').dataset.sheet")
    was = snap()  # the whole screen: filling in the box of schools to add took it
    for _ in range(2):
        top = page.locator("#sidebar").bounding_box()["y"]
        swipe(200, top + 80, min(top + 380, 790))
    walk.ok(f"pulling the list down by its contents gives the map the screen (from {was})", was == "full" and snap() == "peek")
    top = page.locator("#sidebar").bounding_box()["y"]
    swipe(200, top + 60, top - 120)
    walk.ok("and pulling it up brings the list back", snap() == "half")
    top = page.locator("#sidebar").bounding_box()["y"]
    swipe(200, top + 250, top + 130)
    moved = page.evaluate("document.querySelector('#sidebar').scrollTop")
    walk.ok("where the same pull, once the list is up, scrolls it", snap() == "half" and moved > 0)
    page.context.close()

    page = walk.open(width=750, height=340, places=True, touch=True)
    walk.add_list(page, 3)
    side = page.evaluate("""() => { const list = document.querySelector('#sidebar').getBoundingClientRect(), map = document.querySelector('#map').getBoundingClientRect();
      return { beside: list.right <= map.left + 1, map: [Math.round(map.width), Math.round(map.height)], handle: Boolean(document.querySelector('#sheet-handle').offsetParent),
        overflow: document.documentElement.scrollWidth - window.innerWidth, over: (() => { const k = document.querySelector('.key').getBoundingClientRect(), z = document.querySelector('.leaflet-control-zoom').getBoundingClientRect(); return k.right > z.left && k.top < z.bottom; })() }; }""")
    walk.ok(f"held sideways, the list sits beside the map (map {side['map'][0]} by {side['map'][1]}px)", side["beside"] and not side["handle"] and side["map"][1] > 250 and side["overflow"] <= 0)
    walk.ok("with the key clear of the zoom buttons", not side["over"])
    page.context.close()

    # The smallest phone that is still sold, sideways, with Safari's bar taking some of its height.
    page = walk.open(width=667, height=331, places=True, touch=True, path="#example")
    page.wait_for_function("document.querySelectorAll('.card').length === 5")
    lie = """() => { const list = document.querySelector('#sidebar'), box = list.getBoundingClientRect(), map = document.querySelector('#map').getBoundingClientRect();
      const out = [...list.querySelectorAll('.card, .card *, .tab, .list-actions .btn')].filter((e) => e.getBoundingClientRect().right > box.right + 1).map((e) => e.className || e.tagName);
      return { away: document.querySelector('.layout').dataset.list === 'away', spill: list.scrollWidth - list.clientWidth, out, list: Math.round(box.width), map: Math.round(map.width), seen: getComputedStyle(list).visibility === 'visible' }; }"""
    there = page.evaluate(lie)
    walk.ok(f"on a small phone held sideways nothing spills out of the list ({there['list']}px of it, {there['map']}px of map)" + (f": {', '.join(there['out'][:4])}" if there["out"] else ""), there["spill"] <= 0 and not there["out"] and there["map"] >= 320)
    page.locator("#side-tab").tap()
    gone = page.evaluate(lie)
    walk.ok(f"and a tab on its edge puts the list away, for a map across the screen ({gone['map']}px)", gone["away"] and not gone["seen"] and gone["map"] == 667 and page.get_attribute("#side-tab", "aria-expanded") == "false")
    page.locator(".school-pin >> nth=0").tap()
    page.wait_for_selector("#detail-view:not([hidden])")
    back = page.evaluate(lie)
    walk.ok("until a school chosen on the map brings it back, with the school's page", not back["away"] and back["seen"] and back["spill"] <= 0)
    page.context.close()


def main() -> int:
    if not (WEB / "data" / "schools.json").is_file():
        print("web/data/schools.json is missing: run `just build` first.", file=sys.stderr)
        return 2
    server, base = serve()
    with sync_playwright() as p:
        launch = {"headless": "--headed" not in sys.argv}
        try:
            browser = p.chromium.launch(**launch)
        except Exception:  # no bundled Chromium: use an installed Chrome
            browser = p.chromium.launch(channel="chrome", **launch)
        walk = Walk(browser, base)
        for part in (front_page, example, dark, first_visit, discover, street, nearby, dots, tabs, map_tools, commute, side_by_side, report, news, school_pages, shared_link, phone, fingers):
            try:
                part(walk)
            except Exception as exc:  # a step that never happened: say which, then go on to the others
                walk.errors.append(f"{part.__name__}: {str(exc).splitlines()[0]}")
                print(f"  FAIL {part.__name__} stopped: {str(exc).splitlines()[0]}")
        browser.close()
    server.shutdown()
    if walk.errors:
        print(f"\n{len(walk.errors)} problem(s):", file=sys.stderr)
        for error in walk.errors:
            print(f"  - {error}", file=sys.stderr)
        return 1
    print(f"\nAll {walk.steps} checks passed.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
