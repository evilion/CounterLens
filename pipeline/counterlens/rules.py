"""Pair items with hero threats: role of the item (categories.json) x threat of the hero (effects.py).

A threat counts by how much the hero stands out with it: nearly everyone deals spirit damage, so spirit protection is
only an answer to the heroes who deal more of it than most.
The weights are judgement about the mechanics ("cutting healing answers healing"), not fitted to any guide.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from .effects import THREATS

# role -> {threat: weight}. A role's score is the sum, capped at 1; an item counts with its best role.
ROLE_ANSWERS: dict[str, dict[str, float]] = {
    "heal_cut":       {"heal": 1.0},
    "move_lock":      {"movement": 0.7},
    "grounding":      {"flying": 0.9, "movement": 0.2},
    "stun":           {"channel": 0.7, "flying": 0.5, "movement": 0.2},
    "silence":        {"spirit": 0.35, "channel": 0.3, "movement": 0.25},
    "disarm":         {"gun": 0.6},
    "slow":           {"movement": 0.25, "melee": 0.2},
    "debuff_removal": {"debuff": 0.35, "slow": 0.35, "dot": 0.3},
    "cc_safety":      {"cc": 1.0},
    "slow_safety":    {"slow": 0.5},
    "ability_block":  {"burst": 0.4, "cc": 0.5},
    "spirit_safety":  {"spirit": 0.75},
    "burst_safety":   {"burst": 0.85},
    "bullet_safety":  {"gun": 0.9},
    "melee_answer":   {"melee": 1.0},
    "fire_rate_cut":  {"gun": 0.65},
    "bullet_shred":   {"tank": 0.5},
    "spirit_shred":   {"tank": 0.4},
    "health_scaling": {"tank": 0.75},
    "rescue":         {"cc": 0.25},
    "escape":         {"cc": 0.1, "melee": 0.2},
}
# Roles that protect you or your team. Everything else is used against the enemy.
DEFENCE = {"debuff_removal", "cc_safety", "slow_safety", "ability_block", "spirit_safety", "burst_safety", "bullet_safety",
           "melee_answer", "rescue", "escape"}
MIN_SCORE = 0.3
MIN_PER_HERO = 6         # heroes who stand out with nothing: the best few items anyway, if they score at all
WEAK_SCORE = 0.15
MAX_PER_HERO = 12
SAME_ROLE = 0.8


@dataclass
class RuleEntry:
    hero: str
    item: str
    score: float           # 0..1
    role: str              # the role that contributed most
    abilities: list[str]   # enemy abilities this answers


def standing_out(gamedata: dict[str, Any]) -> dict[str, dict[str, float]]:
    """hero -> threat -> value x share of the other heroes who have less of it (equal ones count half)."""
    heroes = gamedata["heroes"]
    out: dict[str, dict[str, float]] = {h: {} for h in heroes}
    for t in THREATS:
        values = {h: d.get("threats", {}).get(t, [0.0])[0] for h, d in heroes.items()}
        for h, v in values.items():
            others = [o for k, o in values.items() if k != h]
            share = sum(1.0 if o < v else 0.5 if o == v else 0.0 for o in others) / len(others) if others else 1.0
            out[h][t] = v * share
    return out


def pair(gamedata: dict[str, Any], categories: dict[str, Any]) -> list[RuleEntry]:
    items = {it["name"]["en"]: k for k, it in gamedata["items"].items() if it.get("shop", True)}
    out: list[RuleEntry] = []
    level = standing_out(gamedata)
    for hero, h in sorted(gamedata["heroes"].items()):
        threats = h.get("threats", {})
        rows: list[RuleEntry] = []
        for name, roles in categories["items"].items():
            if name not in items:
                continue
            by_role = [[(w * level[hero][t], role, t) for t, w in ROLE_ANSWERS.get(role, {}).items()] for role in roles]
            parts = [p for p in max(by_role, key=lambda r: sum(p[0] for p in r), default=[]) if p[0] > 0]
            score = min(sum(p[0] for p in parts), 1.0)
            if score < WEAK_SCORE:
                continue
            parts.sort(key=lambda p: -p[0])
            abil: list[str] = []
            for _, _, t in parts[:2]:
                abil += [a for a in threats[t][1] if a not in abil]
            rows.append(RuleEntry(hero, items[name], round(score, 3), parts[0][1], abil))
        rows.sort(key=lambda r: (-r.score, gamedata["items"][r.item]["cost"], r.item))
        same: dict[str, int] = {}
        for r in rows:   # a second item of the same kind adds little
            r.score = round(r.score * SAME_ROLE ** same.get(r.role, 0), 3)
            same[r.role] = same.get(r.role, 0) + 1
        rows.sort(key=lambda r: (-r.score, gamedata["items"][r.item]["cost"], r.item))
        out += [r for n, r in enumerate(rows[:MAX_PER_HERO]) if r.score >= (WEAK_SCORE if n < MIN_PER_HERO else MIN_SCORE)]
    return out
