"""Combine Valve mechanics, our rules and win-rate statistics into per-hero counter lists."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass, field
from typing import Any

from .config import Scoring
from .mechanics import REASONS, ValveEntry
from .rules import RuleEntry
from .stats import ItemWR

SOURCES = ("valve", "rules", "stats")


@dataclass
class Counter:
    hero: str
    item: str
    w: float = 0.0
    src: set[str] = field(default_factory=set)
    why: dict[str, str] = field(default_factory=dict)       # {"en": …, "de": …}
    abilities: list[str] = field(default_factory=list)
    detail: dict[str, float] = field(default_factory=dict)  # per-source weights, for debugging/README

    def add(self, source: str, w: float) -> None:
        self.src.add(source)
        self.detail[source] = round(self.detail.get(source, 0.0) + w, 4)
        self.w += w


def shrink(lift: float, n: int, k: float) -> float:
    """Pull small-sample lifts towards 0: lift * n / (n + k)."""
    return lift * n / (n + k) if n > 0 else 0.0


def stats_lifts(
    base: dict[int, ItemWR],
    enemy: dict[tuple[int, int], ItemWR],
    hero_id: int,
    item_ids: dict[int, str],
    s: Scoring,
) -> dict[str, tuple[float, int]]:
    """item_key -> (adjusted lift, matches) for one enemy hero.

    delta = WR(item | enemy hero) - WR(item overall). The enemy hero's general strength shifts every item's
    delta the same way, so the matches-weighted mean delta over all items is subtracted first.
    """
    deltas: list[tuple[str, float, int]] = []
    for item_id, key in item_ids.items():
        e, b = enemy.get((hero_id, item_id)), base.get(item_id)
        if not e or not b or e.matches < s.min_matches or b.matches < s.min_matches:
            continue
        deltas.append((key, e.wr - b.wr, e.matches))
    if not deltas:
        return {}
    total = sum(n for _, _, n in deltas)
    hero_effect = sum(d * n for _, d, n in deltas) / total
    return {key: (shrink(d - hero_effect, n, s.shrink_k), n) for key, d, n in deltas}


def _label(item_key: str, gamedata: dict[str, Any], categories: dict[str, Any]) -> dict[str, str]:
    name = gamedata["items"][item_key]["name"]["en"]
    roles = categories["items"].get(name, [])
    return dict(categories["labels"][roles[0]]) if roles else {}


def combine(
    gamedata: dict[str, Any],
    valve: list[ValveEntry],
    lifts: dict[str, dict[str, tuple[float, int]]],
    categories: dict[str, Any],
    s: Scoring,
    rule_entries: Sequence[RuleEntry] = (),
) -> dict[str, dict[str, Counter]]:
    """hero -> item -> Counter."""
    out: dict[str, dict[str, Counter]] = {h: {} for h in gamedata["heroes"]}

    def get(hero: str, item: str) -> Counter:
        return out[hero].setdefault(item, Counter(hero, item))

    for v in valve:
        c = get(v.hero, v.item)
        n = len(v.abilities)
        c.add("valve", s.w_valve * (1 + s.w_valve_per_extra_ability * (n - 1)))
        c.why = dict(REASONS[v.kind])
        c.abilities = sorted(set(c.abilities) | set(v.abilities))

    for r in rule_entries:
        c = get(r.hero, r.item)
        c.add("rules", s.w_rules * r.score)
        if not c.why:
            c.why = dict(categories["labels"][r.role])
            c.abilities = list(r.abilities)

    for hero, per_item in lifts.items():
        best = sorted(
            ((k, l) for k, (l, n) in per_item.items() if l >= s.lift_threshold),
            key=lambda kv: (-kv[1], kv[0]),
        )[: s.max_stats_items_per_hero]
        for item, lift in best:
            get(hero, item).add("stats", round(min(max(lift / s.lift_ref, 0.0), 1.0) * s.w_stats_max, 4))

    for hero, items in out.items():
        for item, c in items.items():
            if not c.why:
                c.why = _label(item, gamedata, categories)
    return out
