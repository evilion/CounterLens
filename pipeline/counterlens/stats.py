"""deadlock-api item statistics: one baseline call + one call bucketed by enemy hero (docs/findings.md 0.8).

Responses are cached per build in cache/<build>/stats/. Build time only - the mod never goes online.
"""

from __future__ import annotations

import json
import time
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from . import config

ENDPOINT = "/v1/analytics/item-stats"


@dataclass
class ItemWR:
    wins: int
    matches: int

    @property
    def wr(self) -> float:
        return self.wins / self.matches if self.matches else 0.0


def window_start(build_date: datetime | None, now: datetime, s: config.Scoring) -> int:
    """From the build date, but covering at least min_days and at most max_days."""
    latest = now.timestamp() - s.min_days * 86400
    earliest = now.timestamp() - s.max_days * 86400
    start = build_date.timestamp() if build_date else latest
    return int(max(earliest, min(start, latest)))


def _get(params: dict[str, Any], retries: int = 4) -> list[dict[str, Any]]:
    import requests  # imported lazily so offline commands/tests don't need it

    url = config.API_BASE + ENDPOINT
    for attempt in range(retries):
        r = requests.get(url, params=params, headers={"User-Agent": config.USER_AGENT}, timeout=120)
        if r.status_code in (429, 503):
            wait = float(r.headers.get("Retry-After", 5 * (attempt + 1)))
            time.sleep(min(wait, 60))
            continue
        r.raise_for_status()
        return r.json()
    raise RuntimeError(f"deadlock-api still busy after {retries} tries: {url}")


def fetch(cache_dir: Path, min_unix: int, s: config.Scoring, refresh: bool = False) -> dict[str, Any]:
    """Return {"params":…, "baseline":[…], "enemy":[…]}, from cache when possible."""
    path = cache_dir / "stats.json"
    params: dict[str, Any] = {"game_mode": "normal", "min_unix_timestamp": min_unix, "min_matches": 20}
    if s.min_average_badge is not None:
        params["min_average_badge"] = s.min_average_badge
    if path.is_file() and not refresh:
        cached = json.loads(path.read_text(encoding="utf-8"))
        if cached.get("params") == params:
            return cached
    data = {
        "params": params,
        "fetched": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "baseline": _get(params),
        "enemy": _get({**params, "bucket": "enemy_hero"}),
    }
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data), encoding="utf-8")
    return data


def index(data: dict[str, Any]) -> tuple[dict[int, ItemWR], dict[tuple[int, int], ItemWR]]:
    """baseline[item_id], enemy[(hero_id, item_id)]."""
    base = {int(r["item_id"]): ItemWR(int(r["wins"]), int(r["matches"])) for r in data["baseline"]}
    enemy = {
        (int(r["bucket"]), int(r["item_id"])): ItemWR(int(r["wins"]), int(r["matches"]))
        for r in data["enemy"]
    }
    return base, enemy
