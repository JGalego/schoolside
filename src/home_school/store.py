"""SQLite storage for the user's school list and for lookup caches."""

from __future__ import annotations

import sqlite3
import threading
import time
from pathlib import Path

SCHEMA = """
CREATE TABLE IF NOT EXISTS shortlist (
    urn INTEGER PRIMARY KEY,
    added_at REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS postcode_cache (
    postcode TEXT PRIMARY KEY,
    lat REAL,
    lng REAL
);
CREATE TABLE IF NOT EXISTS sales_cache (
    outcode TEXT NOT NULL,
    min_date TEXT NOT NULL,
    fetched_at REAL NOT NULL,
    body TEXT NOT NULL,
    PRIMARY KEY (outcode, min_date)
);
"""


class Store:
    def __init__(self, path: Path | str):
        if str(path) != ":memory:":
            Path(path).parent.mkdir(parents=True, exist_ok=True)
        self._db = sqlite3.connect(str(path), check_same_thread=False)
        self._lock = threading.Lock()
        with self._lock:
            self._db.executescript(SCHEMA)
            self._db.commit()

    def close(self) -> None:
        with self._lock:
            self._db.close()

    # --- school list -------------------------------------------------------

    def shortlist(self) -> list[int]:
        with self._lock:
            rows = self._db.execute("SELECT urn FROM shortlist ORDER BY added_at, urn").fetchall()
        return [r[0] for r in rows]

    def add(self, urn: int) -> bool:
        """Add a school; returns False if it was already on the list."""
        with self._lock:
            cur = self._db.execute(
                "INSERT OR IGNORE INTO shortlist (urn, added_at) VALUES (?, ?)", (urn, time.time())
            )
            self._db.commit()
            return cur.rowcount == 1

    def remove(self, urn: int) -> bool:
        with self._lock:
            cur = self._db.execute("DELETE FROM shortlist WHERE urn = ?", (urn,))
            self._db.commit()
            return cur.rowcount == 1

    # --- postcode coordinates ------------------------------------------------

    def cached_postcodes(self, postcodes: list[str]) -> dict[str, tuple[float, float] | None]:
        """Coordinates for postcodes seen before; None marks a postcode that could not be found."""
        found: dict[str, tuple[float, float] | None] = {}
        with self._lock:
            for start in range(0, len(postcodes), 500):
                chunk = postcodes[start : start + 500]
                marks = ",".join("?" * len(chunk))
                for pc, lat, lng in self._db.execute(
                    f"SELECT postcode, lat, lng FROM postcode_cache WHERE postcode IN ({marks})", chunk
                ):
                    found[pc] = (lat, lng) if lat is not None else None
        return found

    def save_postcodes(self, coords: dict[str, tuple[float, float] | None]) -> None:
        rows = [(pc, *(c if c else (None, None))) for pc, c in coords.items()]
        with self._lock:
            self._db.executemany("INSERT OR REPLACE INTO postcode_cache VALUES (?, ?, ?)", rows)
            self._db.commit()

    # --- Land Registry responses --------------------------------------------

    def cached_sales(self, outcode: str, min_date: str, max_age_s: float) -> str | None:
        with self._lock:
            row = self._db.execute(
                "SELECT fetched_at, body FROM sales_cache WHERE outcode = ? AND min_date = ?",
                (outcode, min_date),
            ).fetchone()
        if row and time.time() - row[0] < max_age_s:
            return row[1]
        return None

    def save_sales(self, outcode: str, min_date: str, body: str) -> None:
        with self._lock:
            self._db.execute(
                "INSERT OR REPLACE INTO sales_cache VALUES (?, ?, ?, ?)",
                (outcode, min_date, time.time(), body),
            )
            self._db.commit()
