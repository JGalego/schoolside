"""Would deploying the site we just built change what is live?

Prints `deploy=true` or `deploy=false` on stdout (ready to append to $GITHUB_OUTPUT) and the
reasons on stderr. The deploy workflow uses it so that a weekly run with no new data, or a push
that does not touch the site, does not redeploy an identical copy.

Every file in web/ is compared with the same file on the live site, except the thousands of
API files under web/api/v1/ and school pages under web/school/: api/v1/index.json and
school/content.json each hold a hash of all the others, so comparing those covers them. Only `built_at`, the time the data files were generated, is ignored, because it
differs on every build. Files the host reads as settings rather than serves (web/_headers, for
Cloudflare) are not compared either. If the live site
cannot be reached, or a file is missing there, the answer is true: deploying is the safe default.

Usage: python scripts/site_changed.py https://schoolside.co.uk [web]
"""

from __future__ import annotations

import json
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

API_PREFIX = "api/v1/"
API_INDEX = f"{API_PREFIX}index.json"
PAGES_PREFIX = "school/"
PAGES_MANIFEST = f"{PAGES_PREFIX}content.json"
# Folders of thousands of generated files, each with one file that holds a hash of the rest.
HASHED = {API_PREFIX: API_INDEX, PAGES_PREFIX: PAGES_MANIFEST}
STAMPED_FILES = {"data/schools.json", API_INDEX}  # the files that record when they were built
# Read by Cloudflare as settings and never served, so they can never match the live site.
NOT_SERVED = {"_headers"}
# Cloudflare serves these with text of its own added, so the live copy only has to contain ours.
ADDED_TO = {"robots.txt"}


def normalise(rel: str, body: bytes) -> bytes:
    """The bytes to compare: stamped files without their build timestamp, anything else as is."""
    if rel in STAMPED_FILES:
        try:
            doc = json.loads(body)
            doc.get("meta", {}).pop("built_at", None)
            return json.dumps(doc, sort_keys=True, separators=(",", ":")).encode()
        except (ValueError, AttributeError):
            pass
    return body


def fetch(url: str) -> bytes | None:
    """The live file, or None if it cannot be had."""
    request = urllib.request.Request(url, headers={"Cache-Control": "no-cache", "User-Agent": "schoolside-site-check"})
    try:
        with urllib.request.urlopen(request, timeout=20) as resp:
            return resp.read()
    except (urllib.error.URLError, OSError, ValueError):
        return None


def differences(base_url: str, web_dir: Path, get=fetch) -> list[str]:
    """Why the live site differs from `web_dir`; empty if deploying would change nothing."""
    base = base_url.rstrip("/")
    nonce = int(time.time())  # a changing query string keeps a CDN from answering with an old copy
    if get(f"{base}/index.html?nocache={nonce}") is None:
        return ["the live site could not be fetched"]  # no point asking for every file in turn
    reasons = []
    hashed = {prefix: index for prefix, index in HASHED.items() if (web_dir / index).is_file()}
    for path in sorted(p for p in web_dir.rglob("*") if p.is_file()):
        rel = path.relative_to(web_dir).as_posix()
        if rel in NOT_SERVED:
            continue
        if any(rel.startswith(prefix) and rel != index for prefix, index in hashed.items()):
            continue  # covered by the hash in that folder's index
        live = get(f"{base}/{rel}?nocache={nonce}")
        if live is None:
            reasons.append(f"not on the live site: {rel}")
        elif rel in ADDED_TO and path.read_bytes().strip() in live:
            continue
        elif normalise(rel, live) != normalise(rel, path.read_bytes()):
            reasons.append(f"changed: {rel}")
    return reasons


def main(argv: list[str]) -> int:
    if len(argv) < 2:
        print(__doc__, file=sys.stderr)
        return 2
    web_dir = Path(argv[2]) if len(argv) > 2 else Path("web")
    reasons = differences(argv[1], web_dir)
    if reasons:
        print(f"The built site differs from {argv[1]}:", file=sys.stderr)
        for r in reasons[:20]:
            print(f"  {r}", file=sys.stderr)
    else:
        print(f"The built site is identical to {argv[1]}: nothing to deploy.", file=sys.stderr)
    print(f"deploy={'true' if reasons else 'false'}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
