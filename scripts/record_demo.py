"""Record a short walkthrough of the app: an animated docs/demo.gif (committed, shown in the README)
and a sharper docs/demo.mp4 (git-ignored, for your own use).

It serves web/ locally, drives it in a real browser with a visible cursor, records the
screen with Playwright, then converts with ffmpeg. Sold prices come from the live Land
Registry and postcodes.io services, so it needs the internet and `just build` to have run.

Usage: just demo     (or: uv run --with playwright python scripts/record_demo.py)
Needs: ffmpeg, and Google Chrome (or `playwright install chromium`).
"""

from __future__ import annotations

import functools
import http.server
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WEB = ROOT / "web"
OUT = ROOT / "docs"
SIZE = {"width": 1280, "height": 720}
GIF_WIDTH = 800  # the width README readers see; wider is crisper but heavier
GIF_FPS = 8
GIF_COLOURS = 96  # map tiles are busy, so the palette is what keeps the file small
GIF_HOLD = 180  # hundredths of a second on the last frame, before it starts again
# The Ofsted levels and the price shades (web/colours.js). Each is a few dots among a lot of map,
# too few to earn a place in a small palette: left to chance, red comes out olive.
KEY_COLOURS = "0d7a4e 3ba55c 4872bd e39b0b d1433a 98a1ab bf8fd3 a266bd 8445a2 652a83 43175c".split()

# A visible pointer and click ripple: Playwright's recordings do not show the mouse.
CURSOR_JS = """
(() => {
  const css = document.createElement('style');
  css.textContent = `
    #demo-cursor { position: fixed; z-index: 2147483647; left: -60px; top: -60px; width: 22px; height: 22px;
      pointer-events: none; transform: translate(-3px, -2px); filter: drop-shadow(0 1px 2px rgba(0,0,0,.45)); }
    .demo-ripple { position: fixed; z-index: 2147483646; width: 34px; height: 34px; margin: -17px 0 0 -17px;
      border-radius: 50%; border: 3px solid #f2b84b; pointer-events: none; animation: demo-ripple .55s ease-out forwards; }
    @keyframes demo-ripple { from { transform: scale(.35); opacity: 1 } to { transform: scale(1.5); opacity: 0 } }`;
  const add = () => {
    document.head.appendChild(css);
    const c = document.createElement('div');
    c.id = 'demo-cursor';
    c.innerHTML = '<svg viewBox="0 0 22 22"><path d="M3 2l15 8.2-6.4 1.9L9.1 19z" fill="#fff" stroke="#111" stroke-width="1.5" stroke-linejoin="round"/></svg>';
    document.body.appendChild(c);
    addEventListener('mousemove', (e) => { c.style.left = e.clientX + 'px'; c.style.top = e.clientY + 'px'; }, true);
    addEventListener('mousedown', (e) => {
      const r = document.createElement('div');
      r.className = 'demo-ripple'; r.style.left = e.clientX + 'px'; r.style.top = e.clientY + 'px';
      document.body.appendChild(r); setTimeout(() => r.remove(), 700);
    }, true);
  };
  document.readyState === 'loading' ? addEventListener('DOMContentLoaded', add) : add();
})();
"""

# The map cuts straight to a new zoom while recording. A browser with no graphics card takes
# seconds to draw Leaflet's animation of a big zoom, and the video would hold that blur.
STEADY_JS = """
Object.defineProperty(window, 'L', {
  configurable: true,
  get: () => undefined,
  set(leaflet) {
    Object.defineProperty(window, 'L', { configurable: true, writable: true, value: leaflet });
    leaflet.Map.mergeOptions({ zoomAnimation: false });
  },
});
"""


def serve(directory: Path) -> tuple[http.server.ThreadingHTTPServer, int]:
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *args):  # keep the terminal clean
            pass

    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(directory)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server, server.server_address[1]


def record(url: str, raw_dir: Path) -> tuple[Path, float]:
    """Drive the app; returns the raw video and how many seconds in the page is ready."""
    from playwright.sync_api import sync_playwright

    with sync_playwright() as p:
        try:
            browser = p.chromium.launch(channel="chrome", headless=True, args=["--no-sandbox"])
        except Exception:  # no Google Chrome installed: use Playwright's own Chromium
            browser = p.chromium.launch(headless=True, args=["--no-sandbox"])
        ctx = browser.new_context(
            viewport=SIZE, record_video_dir=str(raw_dir), record_video_size=SIZE, permissions=["clipboard-read", "clipboard-write"]
        )
        ctx.add_init_script(CURSOR_JS)
        ctx.add_init_script(STEADY_JS)
        page = ctx.new_page()
        started = time.time()
        page.goto(url.split("#")[0].rstrip("/").removesuffix("/map") + "/map/")  # the map, past the front page
        page.wait_for_selector("#status.ready", timeout=30000)
        ready_at = time.time() - started
        pause = page.wait_for_timeout

        def glide(locator, *, hold=110):
            """Move the pointer to the middle of an element, then click it."""
            locator.scroll_into_view_if_needed()
            box = locator.bounding_box()
            page.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2, steps=14)
            pause(hold)
            page.mouse.down()
            page.mouse.up()

        def scroll_sidebar(total, step=80):
            page.mouse.move(220, 420, steps=10)
            for _ in range(total // step):
                page.mouse.wheel(0, step)
                pause(28)

        pause(600)

        # 1. Search for a school by name and add it.
        glide(page.locator("#search"))
        page.keyboard.type("belleville", delay=55)
        page.wait_for_selector("#suggestions li.suggestion")
        pause(450)
        glide(page.locator("#suggestions li.suggestion").first)
        page.wait_for_selector(".card")
        pause(500)

        # 2. Add schools in bulk: names as people really write them, nicknames included.
        glide(page.locator("#import summary"))
        glide(page.locator("#import-text"))
        page.keyboard.type("Graveney\nHampstead Parochial\nJAGS\nGrey Coat Hospital", delay=14)
        glide(page.locator("#import-btn"))
        page.wait_for_function("document.querySelectorAll('.card').length >= 5")
        pause(1100)
        glide(page.locator("#import summary"))  # tuck the import box away
        pause(300)

        # 3. The levels: every school in London on demand (Layers menu), and the key's switch
        #    between colouring pins by Ofsted outcome and by phase.
        glide(page.locator(".map-layers summary"))
        glide(page.locator("#toggle-all"))
        pause(1300)
        glide(page.locator("#toggle-all"))
        glide(page.locator(".map-layers summary"))
        glide(page.locator('[data-colour="phase"]'))
        pause(650)
        glide(page.locator('[data-colour="ofsted"]'))
        pause(250)

        # 4. Drill down into a school: Ofsted grades, then admissions (one section is open at a time).
        glide(page.locator(".card", has_text="Belleville"))
        page.wait_for_selector("#ofsted")
        pause(800)
        glide(page.locator('[data-section="admissions"] > summary'))
        page.wait_for_selector("#admissions")
        scroll_sidebar(300, step=100)
        pause(600)

        # 5. Property search: sold prices around the school, filters, then renting.
        glide(page.locator('[data-section="homes"] > summary'))
        scroll_sidebar(400, step=100)
        page.wait_for_selector("#sales .type-chart", timeout=60000)
        pause(700)
        page.select_option("#h-beds", "3")
        pause(450)
        page.select_option("#h-price", "1500000")
        pause(800)
        glide(page.locator('[data-mode="rent"]'))
        page.wait_for_selector("#rent-panel .rent-table")
        pause(900)
        glide(page.locator("#rent-map"))  # shade the boroughs by average rent
        pause(1700)

        # 6. Share the list.
        glide(page.locator('[data-action="back"]'))
        glide(page.locator("#share-btn"))
        page.wait_for_selector("#toast:not([hidden])")
        pause(1300)

        video = Path(page.video.path())
        ctx.close()  # finishes the video file
        browser.close()
    return video, ready_at


def convert(raw: Path, trim: float) -> None:
    OUT.mkdir(exist_ok=True)
    mp4, gif = OUT / "demo.mp4", OUT / "demo.gif"
    common = ["ffmpeg", "-y", "-loglevel", "error", "-ss", f"{trim:.2f}", "-i", str(raw)]
    subprocess.run(
        [*common, "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "24", "-preset", "slow", "-movflags", "+faststart", "-an", str(mp4)],
        check=True,
    )
    # The GIF is made from the MP4, not the raw recording: the recorder's own compression makes
    # still frames shimmer, and a GIF pays for that in every frame. x264 smooths most of it away
    # and mpdecimate drops the frames in which nothing moved (their time goes to the frame before).
    # Blocks of the key's colours, painted only on the copy the palette is chosen from.
    blocks = ",".join(f"drawbox=x={i * 72}:y=0:w=72:h=72:color=0x{c}:t=fill" for i, c in enumerate(KEY_COLOURS))
    palette = (
        f"fps={GIF_FPS},mpdecimate,scale={GIF_WIDTH}:-1:flags=lanczos,split[a][b];"
        f"[a]{blocks},palettegen=max_colors={GIF_COLOURS}:stats_mode=full[p];"
        "[b][p]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle"
    )
    subprocess.run(
        ["ffmpeg", "-y", "-loglevel", "error", "-i", str(mp4), "-vf", palette, "-fps_mode", "vfr", "-final_delay", str(GIF_HOLD), "-loop", "0", str(gif)],
        check=True,
    )
    for f in (mp4, gif):
        print(f"{f.relative_to(ROOT)}: {f.stat().st_size / 1e6:.1f} MB")


def main() -> int:
    if not (WEB / "data" / "schools.json").exists():
        sys.exit("web/data/ is missing: run `just build` first.")
    if not shutil.which("ffmpeg"):
        sys.exit("ffmpeg is needed to make the mp4 and gif.")
    server, port = serve(WEB)
    try:
        with tempfile.TemporaryDirectory() as tmp:
            raw, ready_at = record(f"http://127.0.0.1:{port}/", Path(tmp))
            convert(raw, max(0.0, ready_at - 0.4))  # skip the blank start-up frames
    finally:
        server.shutdown()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
