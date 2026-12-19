"""`counterlens update`: gamedata -> guides + Valve rules + stats -> scoring -> overrides -> counterlens_data.js."""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from . import config, generate, guides, mechanics, overrides, rules, scoring, stats, vdata_extract


@dataclass
class UpdateResult:
    build: int
    out: Path
    size: int
    n_counters: int
    warnings: list[str] = field(default_factory=list)
    stats_used: bool = False
    without_counters: list[str] = field(default_factory=list)


def load_gamedata(build: int, gp: config.GamePaths | None, cache: Path, s2v: Path | None) -> dict[str, Any]:
    path = cache / "gamedata.json"
    if path.is_file():
        data = json.loads(path.read_text(encoding="utf-8"))
        if data.get("build") == build and data.get("schema") == vdata_extract.SCHEMA:
            return data
    if gp is None or s2v is None:
        raise FileNotFoundError(f"{path} missing and no game install/Source2Viewer to extract it")
    vdir = cache / "vdata"
    if not all((vdir / f).is_file() for f in vdata_extract.VDATA_FILES):
        vdata_extract.decompile_vdata(s2v, gp.pak01, vdir)
    data = vdata_extract.extract(build, vdir, gp.localization)
    vdata_extract.write_json(data, path)
    return data


def run(
    gamedata: dict[str, Any],
    data_dir: Path,
    out: Path,
    stats_data: dict[str, Any] | None,
    s: config.Scoring = config.SCORING,
    generated: str | None = None,
    debug_items: bool = False,
) -> UpdateResult:
    warnings: list[str] = []
    g = guides.load_guides(data_dir / "guides", data_dir / "aliases.json", gamedata)
    warnings += [f"guide: unknown hero {x}" for x in g.unknown_heroes]
    warnings += [f"guide: unknown item {x}" for x in g.unknown_items]

    valve = mechanics.valve_counters(gamedata, mechanics.load_rules(data_dir / "rules.json"))

    categories = json.loads((data_dir / "categories.json").read_text(encoding="utf-8"))
    lifts: dict[str, dict[str, tuple[float, int]]] = {}
    if stats_data:
        base, enemy = stats.index(stats_data)
        item_ids = {
            it["id"]: k for k, it in gamedata["items"].items()
            if (it.get("shop", True) or not s.shop_only)
            and (not s.stats_counter_items_only or it["name"]["en"] in categories["items"])
        }
        for hero, h in gamedata["heroes"].items():
            lifts[hero] = scoring.stats_lifts(base, enemy, h["id"], item_ids, s)
        if not any(lifts.values()):
            warnings.append("stats: no usable rows (ids or thresholds?)")

    counters = scoring.combine(gamedata, valve, g.entries, lifts, categories, s,
                               rules.pair(gamedata, categories) if s.w_rules else [])
    warnings += overrides.apply(counters, overrides.load(data_dir / "overrides.json"), gamedata)

    meta = {
        "sources": {
            "valve": "item tooltip flags in abilities.vdata",
            "guide": sorted({e.source for e in g.entries}),
            "stats": (stats_data or {}).get("params"),
        }
    }
    if debug_items:
        meta["debugItems"] = True   # the mod logs the enemies' item slots
    size = generate.write(out, gamedata, counters, meta, generated)
    n = sum(1 for items in counters.values() for c in items.values() if c.w >= generate.MIN_W)
    bare = sorted(h["name"]["en"] for k, h in gamedata["heroes"].items()
                  if not any(c.w >= generate.MIN_W for c in counters.get(k, {}).values()))
    return UpdateResult(gamedata["build"], out, size, n, warnings, bool(stats_data), bare)


def default_out() -> Path:
    return config.MOD_DIR / "panorama/scripts/counterlens_data.js"


def now_utc() -> datetime:
    return datetime.now(timezone.utc)
