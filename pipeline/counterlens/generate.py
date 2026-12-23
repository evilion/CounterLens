"""Write mod/panorama/scripts/counterlens_data.js (plain ES5 global, no modules)."""

from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from .rules import need_for, pair_brawl, standing_out
from .scoring import SOURCES, Counter

NO_REASON = {"en": "Counter item", "de": "Konter-Item"}
MIN_W = 0.15
MAX_PER_HERO = 14
ABOUT_MAX = 4        # hero description: its most distinctive threats
ABOUT_MIN = 0.2
SIZE_LIMIT = 200 * 1024


def build_payload(
    gamedata: dict[str, Any], counters: dict[str, dict[str, Counter]], meta: dict[str, Any],
    live: dict[str, Any] | None = None, categories: dict[str, Any] | None = None,
) -> dict[str, Any]:
    used_abilities: set[str] = set()
    level = standing_out(gamedata)
    names = {it["name"]["en"]: k for k, it in gamedata["items"].items()}
    roles_of = {names[n]: r for n, r in (categories or {}).get("items", {}).items() if n in names}
    out_counters: dict[str, list[dict[str, Any]]] = {}
    for hero in sorted(counters):
        rows = [c for c in counters[hero].values() if c.w >= MIN_W]
        rows.sort(key=lambda c: (-round(c.w, 3), gamedata["items"][c.item]["cost"], c.item))
        lst = []
        for c in rows[:MAX_PER_HERO]:
            entry: dict[str, Any] = {
                "item": c.item,
                "w": round(c.w, 3),
                "src": [s for s in (*SOURCES, "manual") if s in c.src],
            }
            entry["why"] = c.why or NO_REASON   # the mod always shows a reason
            if c.abilities:
                entry["abilities"] = c.abilities
                used_abilities.update(c.abilities)
            need = need_list(need_for(gamedata["heroes"][hero], roles_of.get(c.item, []), level[hero]))
            if need:   # until the enemy has the upgrade, the mod counts less of this entry
                entry["need"] = need
            lst.append(entry)
        out_counters[hero] = lst

    about: dict[str, list[list[Any]]] = {}
    level = standing_out(gamedata)
    for hero, h in gamedata["heroes"].items():
        raw = {t: v[0] for t, v in h.get("threats", {}).items()}
        # distinctive: strong enough, and more than half of the heroes have less of it
        top = sorted(((v, t) for t, v in level[hero].items() if v >= ABOUT_MIN and v > 0.5 * raw.get(t, 0)),
                     key=lambda x: (-x[0], x[1]))[:ABOUT_MAX]
        about[hero] = [[t, h.get("threats", {}).get(t, [0, []])[1][:3]] for _, t in top]
        for _, abil in about[hero]:
            used_abilities.update(abil)

    ability_names: dict[str, Any] = {}
    for h in gamedata["heroes"].values():
        for a in h["abilities"]:
            if a["key"] in used_abilities:
                ability_names[a["key"]] = a["name"]

    return {
        "build": gamedata["build"],
        "meta": meta,
        "heroIds": {str(h["id"]): k for k, h in sorted(gamedata["heroes"].items())},
        "heroes": {k: {"name": h["name"], "icon": h["icon"], "about": about[k], "gates": h.get("gates", {}),
                       "slots": slots_of(h)} for k, h in sorted(gamedata["heroes"].items())},
        # Street Brawl draft only: never in the shop or the counter list
        "brawl": {k: {"name": it["name"], "icon": it["icon"], "slot": it["slot"],
                      "roles": (categories or {}).get("items", {}).get(it["name"]["en"], [])}
                  for k, it in sorted(gamedata["items"].items()) if it.get("brawl")},
        "brawlCounters": brawl_counters(gamedata, categories),
        "items": {
            k: {f: gamedata["items"][k][f] for f in ("name", "cost", "tier", "slot", "icon")}
            for k, it in sorted(gamedata["items"].items()) if it.get("shop", True)   # all: picks may add any item
        },
        "abilities": dict(sorted(ability_names.items())),
        "counters": out_counters,
        "live": live or {},
    }


def need_list(need: dict[tuple[int, int], float]) -> list[list[float]]:
    return [[slot, tier, round(v, 2)] for (slot, tier), v in sorted(need.items()) if v >= 0.1]


def brawl_counters(gamedata: dict[str, Any], categories: dict[str, Any] | None) -> dict[str, Any]:
    """Street Brawl draft items by the rules: {"items": item -> [[hero, w, role, need?]], "why": role -> label}.
    Grouped by item and with each reason once, as it is a fifth of the data otherwise."""
    items: dict[str, list[list[Any]]] = {}
    roles: set[str] = set()
    for r in pair_brawl(gamedata, categories) if categories else []:
        e: list[Any] = [r.hero, r.score, r.role]
        if need_list(r.need):
            e.append(need_list(r.need))
        items.setdefault(r.item, []).append(e)
        roles.add(r.role)
    return {"items": dict(sorted(items.items())), "why": {k: categories["labels"][k] for k in sorted(roles)} if categories else {}}


def slots_of(hero: dict[str, Any]) -> dict[str, list[int]]:
    """threat -> ability slots (1-4) behind it, for gun and spirit: which way the hero's upgrades lean."""
    slot = {a["key"]: int(a["slot"][-1]) for a in hero.get("abilities", []) if a.get("slot", "")[-1:].isdigit()}
    return {t: sorted({slot[k] for k in hero.get("threats", {}).get(t, [0, []])[1] if k in slot}) for t in ("gun", "spirit")}


def render(payload: dict[str, Any], generated: str) -> str:
    body = json.dumps(payload, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    return (
        f"// GENERATED by counterlens - build {payload['build']} - {generated} - do not edit\n"
        "// Change pipeline/ or pipeline/data/overrides.json and run `counterlens update` instead.\n"
        f"var CL_DATA = {body};\n"
    )


def write(path: Path, gamedata: dict[str, Any], counters: dict[str, dict[str, Counter]], meta: dict[str, Any],
          generated: str | None = None, live: dict[str, Any] | None = None, categories: dict[str, Any] | None = None) -> int:
    generated = generated or datetime.now(timezone.utc).isoformat(timespec="seconds")
    text = render(build_payload(gamedata, counters, meta, live, categories), generated)
    size = len(text.encode("utf-8"))
    if size > SIZE_LIMIT:
        raise ValueError(f"counterlens_data.js would be {size} bytes (> {SIZE_LIMIT})")
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")
    return size
