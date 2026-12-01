"""Print the school list saved by the old server version (data/app.db).

Paste the output into "Paste a list of schools" in the app to bring the list across: the URN
on each line pins down the exact school. Uses only the standard library.

Usage: uv run python scripts/export_shortlist.py [path/to/app.db]
"""

import json
import sqlite3
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
db_path = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "data" / "app.db"
if not db_path.exists():
    sys.exit(f"No saved list found at {db_path}")

with sqlite3.connect(db_path) as db:
    urns = [row[0] for row in db.execute("SELECT urn FROM shortlist ORDER BY added_at, urn")]

names = {}
try:
    schools = json.loads((ROOT / "data" / "london_schools.json").read_text())["schools"]
    names = {s["urn"]: f"{s['name']}, {s['la']}" for s in schools}
except (OSError, ValueError, KeyError):
    pass  # no cached register: URNs alone are enough

if not urns:
    sys.exit("The saved list is empty.")
for urn in urns:
    print(f"{names[urn]} (URN {urn})" if urn in names else f"URN {urn}")
