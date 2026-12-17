"""Valve's own counter rules, derived from item flags (see docs/findings.md 0.6).

Items with m_bTooltipShowEnemyMovementAbilities counter abilities with BEHAVIOR_MOVEMENT (or
m_bTooltipShowAsMovementAbility); items with m_bTooltipShowEnemyFlyingAbilities counter BEHAVIOR_FLYING.
data/rules.json can add extra flag->item rules on top.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path
from typing import Any

REASONS = {
    "movement": {"en": "Stops movement abilities", "de": "Stoppt Bewegungsfähigkeiten"},
    "flying": {"en": "Grounds flying", "de": "Holt Flieger runter"},
}


@dataclass
class ValveEntry:
    hero: str
    item: str
    kind: str              # "movement" | "flying"
    abilities: list[str]   # ability keys of this hero affected by the item


def load_rules(path: Path | None) -> list[dict[str, Any]]:
    if path and path.is_file():
        return json.loads(path.read_text(encoding="utf-8")).get("extra", [])
    return []


def valve_counters(gamedata: dict[str, Any], extra_rules: list[dict[str, Any]] | None = None) -> list[ValveEntry]:
    items_by_kind: dict[str, list[str]] = {"movement": [], "flying": []}
    for key, it in sorted(gamedata["items"].items()):
        if not it.get("shop", True):
            continue
        if it.get("counters_movement"):
            items_by_kind["movement"].append(key)
        if it.get("counters_flying"):
            items_by_kind["flying"].append(key)
    for rule in extra_rules or []:
        for item in rule.get("items", []):
            if item in gamedata["items"] and item not in items_by_kind.setdefault(rule["kind"], []):
                items_by_kind[rule["kind"]].append(item)

    out: list[ValveEntry] = []
    for hero, h in sorted(gamedata["heroes"].items()):
        for kind, items in items_by_kind.items():
            abil = [a["key"] for a in h["abilities"] if a.get(kind)]
            if not abil:
                continue
            for item in items:
                out.append(ValveEntry(hero, item, kind, abil))
    return out
