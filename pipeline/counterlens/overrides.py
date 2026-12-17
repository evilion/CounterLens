"""Manual corrections (data/overrides.json), applied last.

Format: {"overrides": [{"op": "add|remove|reweight|relabel", "hero": "hero_lash", "item": "upgrade_x",
          "w": 0.5, "why": {"en": "…", "de": "…"}, "comment": "why this override exists"}]}
"hero": "*" applies to every hero.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from .scoring import Counter

OPS = ("add", "remove", "reweight", "relabel")


class OverrideError(ValueError):
    pass


def load(path: Path) -> list[dict[str, Any]]:
    if not path.is_file():
        return []
    data = json.loads(path.read_text(encoding="utf-8"))
    ops = data.get("overrides", [])
    for i, o in enumerate(ops):
        if o.get("op") not in OPS or "hero" not in o or "item" not in o:
            raise OverrideError(f"override #{i}: needs op in {OPS}, hero, item")
        if not o.get("comment"):
            raise OverrideError(f"override #{i}: add a 'comment' explaining why")
    return ops


def apply(counters: dict[str, dict[str, Counter]], ops: list[dict[str, Any]], gamedata: dict[str, Any]) -> list[str]:
    """Mutates counters; returns warnings for overrides that matched nothing."""
    warnings: list[str] = []
    for o in ops:
        if o["item"] not in gamedata["items"]:
            warnings.append(f"unknown item {o['item']}")
            continue
        heroes = list(counters) if o["hero"] == "*" else [o["hero"]]
        for hero in heroes:
            if hero not in counters:
                warnings.append(f"unknown hero {hero}")
                continue
            items = counters[hero]
            op = o["op"]
            if op == "add":
                c = items.setdefault(o["item"], Counter(hero, o["item"]))
                c.add("manual", float(o.get("w", 1.0)))
                if o.get("why"):
                    c.why = dict(o["why"])
            elif o["item"] not in items:
                if o["hero"] != "*":
                    warnings.append(f"{op}: {hero}/{o['item']} not present")
            elif op == "remove":
                del items[o["item"]]
            elif op == "reweight":
                items[o["item"]].w = float(o["w"])
            elif op == "relabel":
                items[o["item"]].why = dict(o["why"])
    return warnings
