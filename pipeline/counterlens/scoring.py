"""Combine Valve mechanics, our rules, counter guides and win-rate statistics into per-hero counter lists."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass, field
from typing import Any

from .config import Scoring
from .guides import GuideEntry
from .mechanics import REASONS, ValveEntry
from .rules import RuleEntry
from .stats import ItemWR

SOURCES = ("valve", "rules", "guide", "stats")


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
    guide_entries: Sequence[GuideEntry] = (),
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

    guide_w: dict[tuple[str, str], float] = {}
    for g in guide_entries:
        if g.hero not in out:
            continue
        w = s.w_guide.get(g.source, 0.3) * max(0.0, 1 - s.guide_rank_decay * g.rank)
        if g.group:
            w *= s.guide_group_factor
        guide_w[(g.hero, g.item)] = guide_w.get((g.hero, g.item), 0.0) + w
    for (hero, item), w in guide_w.items():
        get(hero, item).add("guide", round(min(w, s.w_guide_cap), 4))

    for hero, per_item in lifts.items():
        best = sorted(
            ((k, l) for k, (l, n) in per_item.items() if l >= s.lift_threshold),
            key=lambda kv: (-kv[1], kv[0]),
        )[: s.max_stats_items_per_hero]
        for item, lift in best:
            get(hero, item).add("stats", round(min(max(lift / s.lift_ref, 0.0), 1.0) * s.w_stats_max, 4))

    guided = {h for h, _ in guide_w}
    for hero in guided:   # the guides know these heroes: what only our rules add is a weaker hint
        for c in out[hero].values():
            if c.src == {"rules"}:
                cut = c.detail["rules"] * (1 - s.w_rules_unguided)
                c.w -= cut
                c.detail["rules"] = round(c.detail["rules"] - cut, 4)
        weak = [k for k, c in out[hero].items() if c.src <= {"rules", "stats"} and c.w < s.min_unguided]
        for k in weak:
            del out[hero][k]

    for hero, items in out.items():
        for item, c in items.items():
            if not c.why:
                c.why = _label(item, gamedata, categories)
    return out
