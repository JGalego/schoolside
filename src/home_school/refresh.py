"""`just refresh`: re-download the school register and Ofsted outcomes."""

from __future__ import annotations

import asyncio
import logging

import httpx

from .config import DATA_DIR, USER_AGENT
from .datasets import Datasets
from .rents import Rents


async def main() -> int:
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    logging.getLogger("httpx").setLevel(logging.WARNING)
    async with httpx.AsyncClient(headers={"User-Agent": USER_AGENT}, follow_redirects=True) as client:
        data = Datasets(DATA_DIR, client)
        await data.load(force=True)
        rents = Rents(DATA_DIR, client)
        await rents.load(force=True)
    s = data.status
    if s.state != "ready":
        print(f"Failed: {s.message}")
        return 1
    print(f"{s.schools} London schools (register of {s.gias_date}); Ofsted outcomes as at {s.ofsted_as_at}.")
    for w in s.warnings:
        print(f"Warning: {w}")
    if rents.state == "ready":
        print(f"Borough rents for {rents.data['month']} (ONS Price Index of Private Rents).")
    else:
        print(f"Warning: {rents.message}")
    return 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
