"""Measure the rules against the local guides and the win-rate statistics. Report only; nothing is fitted."""

from __future__ import annotations

from collections import Counter as Count
from statistics import mean
from typing import Any

from . import rules, scoring, stats
from .config import Scoring
from .guides import GuideEntry

Lists = dict[str, list[str]]   # hero -> items, best first


def rule_lists(gamedata: dict[str, Any], categories: dict[str, Any], valve: list[Any], s: Scoring) -> Lists:
    c = scoring.combine(gamedata, valve, [], {}, categories, s, rules.pair(gamedata, categories))
    return {h: [x.item for x in sorted(v.values(), key=lambda x: (-x.w, gamedata["items"][x.item]["cost"], x.item))]
            for h, v in c.items()}


def same_for_all(lists: Lists, n: int) -> Lists:
    """The n most frequent items, given to every hero: what a list that ignores the enemy would reach."""
    top = [i for i, _ in Count(i for items in lists.values() for i in items[:n]).most_common(n)]
    return dict.fromkeys(lists, top)


def found(lists: Lists, wanted: dict[str, set[str]], n: int) -> float:
    """Share of the wanted items that are in the first n of each list."""
    total = sum(len(w) for w in wanted.values())
    return sum(len(w & set(lists.get(h, [])[:n])) for h, w in wanted.items()) / total if total else 0.0


def mean_lift(lists: Lists, lifts: dict[str, dict[str, tuple[float, int]]], n: int) -> float:
    """Average win-rate change in percentage points of the first n items against that hero."""
    vals = [lifts[h][i][0] for h, items in lists.items() for i in items[:n] if i in lifts.get(h, {})]
    return 100 * mean(vals) if vals else 0.0


def all_lifts(gamedata: dict[str, Any], stats_data: dict[str, Any], s: Scoring) -> dict[str, dict[str, tuple[float, int]]]:
    base, enemy = stats.index(stats_data)
    ids = {it["id"]: k for k, it in gamedata["items"].items() if it.get("shop", True)}
    return {h: scoring.stats_lifts(base, enemy, d["id"], ids, s) for h, d in gamedata["heroes"].items()}


def by_guide(entries: list[GuideEntry]) -> dict[str, dict[str, set[str]]]:
    out: dict[str, dict[str, set[str]]] = {}
    for e in entries:
        out.setdefault(e.source, {}).setdefault(e.hero, set()).add(e.item)
    return out
