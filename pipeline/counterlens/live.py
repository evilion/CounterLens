"""Data for reacting to the items enemies own in the running match.

The top bar's item icons carry style classes (category, tier, picture). `signatures` maps such a combination to the
shop items it can be, `item_threats` says what owning an item makes a hero better at, and the mod multiplies that
with the hero's own abilities (effects.py). Like rules.py: judgement about mechanics, not fitted to any guide.
"""

from __future__ import annotations

import re
from typing import Any

from .effects import number
from .rules import DEFENCE, ROLE_ANSWERS

# threat -> [(property names, value that counts as 1.0)]. Properties are Valve's own, so patches are picked up.
_ITEM_EFFECTS: dict[str, list[tuple[str, float]]] = {
    "melee": [(r"BonusMeleeDamagePercent", 25), (r"BonusHeavyMeleeDamage", 50), (r"MeleeDistanceScale", 120),
              (r"LifestrikeHeal|LifestealHeal", 200)],
    "gun": [(r"BaseAttackDamagePercent(?:AtMaxDuration|Bonus)?", 50),
            (r"BonusFireRate|ActiveBonusFireRate|ActivatedFireRate|FireRateBonus|FervorFireRate", 50),
            (r"BonusClipSizePercent", 200), (r"(?:Close|Long)RangeBonusWeaponPower", 60), (r"HeadShotBonusDamage", 80),
            (r"CritDamagePercent", 100), (r"RicochetDamagePercent", 65), (r"ProcBaseAttackDamagePercent", 125),
            (r"DamagePerChain", 40), (r"WeaponPowerPerStack", 14), (r"WeaponDamagePerStack", 20), (r"BulletSplitShot", 8)],
    "spirit": [(r"TechPower|SpiritPower|SpiritPowerInnate|BonusSpirit|ImbuedTechPower|AmbushBonusTechPower", 45),
               (r"TechPowerPercent", 30), (r"TechDamagePercent", 50), (r"CooldownReduction", 50),
               (r"MagicIncreasePerStack", 5), (r"ImbuedCooldownMultiplier", 150), (r"BonusAbilityCharges", 4),
               (r"ProcBonusMagicDamage|BulletsBonusMagicDamage", 60)],
    "burst": [(r"Damage|MinimumDamage|ImpactDamage|SpiritDamage", 250)],
    "heal": [(r"TotalHealthRegen", 600), (r"BulletLifestealPercent|AbilityLifestealPercentHero|ImbueAbilityLifesteal", 50),
             (r"ActiveBonusLifesteal", 100), (r"LifestrikeHeal|LifestealHeal", 200), (r"HealAmp(?:Cast|Regen)Percent", 60),
             (r"HealingPerCast", 80), (r"BonusHealthRegen", 15), (r"HealPercentAmount", 40), (r"HealFromHero", 100),
             (r"HealPerStack", 30), (r"HealLifePercentOutOfCombat", 5)],
    "slow": [(r"SlowPercent|MovementSpeedSlow|MaxSlowPercent", 60)],
    "dot": [(r"DotHealthPercent|MaxHealthPercentAsDPS", 3), (r"DPS", 60)],
    "debuff": [(r"FireRateSlow", 60), (r"MagicResistReduction|BulletResistReduction", 25), (r"TechPowerReduction", 45)],
    "duration": [(r"BonusAbilityDurationPercent", 40)],
    "bullet_armor": [(r"BulletResist|BuffBulletResist|BulletResistBelowThreshold", 45), (r"BulletResistPerStack", 3)],
    "spirit_armor": [(r"TechResist|BuffTechResist|TechResistBelowThreshold", 45)],
    "tank": [(r"BonusHealth", 400), (r"BonusBaseHealth", 40)],
}
_COMPILED = {t: [(re.compile(rf"^(?:{rx})$"), ref) for rx, ref in rows] for t, rows in _ITEM_EFFECTS.items()}
# Crowd control is often only in the item's text; our own item roles know it.
_ROLE_EFFECTS = {"stun": {"cc": 0.7}, "silence": {"cc": 0.7}, "move_lock": {"cc": 0.3}}

COST_WEIGHT = {1: 0.4, 2: 0.55, 3: 0.75, 4: 1.0}   # expensive items say more about a build
MIN_EFFECT = 0.15                                   # below: a side stat, not what the item is bought for
LIVE_ANSWERS = {"bullet_shred": {"bullet_armor": 0.8}, "spirit_shred": {"spirit_armor": 0.8}}
SKILL_OF = {"bullet_armor": "tank", "spirit_armor": "tank"}             # threat -> hero ability threat it builds on
SPREAD = {"duration": {"cc": 0.7, "slow": 0.5, "dot": 0.5}}             # longer effects only matter if the hero has them


def item_threats(props: dict[str, Any]) -> dict[str, float]:
    """What an item adds to its owner, 0..1 per threat, from its property values."""
    values = {k: abs(number(p.get("m_strValue", 0))) for k, p in props.items() if isinstance(p, dict)}
    out: dict[str, float] = {}
    for threat, rows in _COMPILED.items():
        total = sum(v / ref for rx, ref in rows for k, v in values.items() if rx.match(k))
        if total >= MIN_EFFECT:
            out[threat] = round(min(total, 1.0), 3)
    return out


def signature(item: dict[str, Any]) -> str:
    return f"{item['slot']}|{item['tier']}|{item.get('css', '')}"


def all_parts(key: str, items: dict[str, Any]) -> list[str]:
    """Items an item is built from, including the parts of its parts."""
    seen: set[str] = set()
    todo = [key]
    while todo:
        for part in items.get(todo.pop(), {}).get("parts", []):
            if part not in seen and part != key:
                seen.add(part)
                todo.append(part)
    return sorted(seen)


def payload(gamedata: dict[str, Any], categories: dict[str, Any]) -> dict[str, Any]:
    shop = {k: it for k, it in gamedata["items"].items() if it.get("shop", True)}
    by_name = {it["name"]["en"]: k for k, it in shop.items()}
    roles = {by_name[n]: r[0] for n, r in categories["items"].items() if n in by_name and r}

    def effects(key: str) -> dict[str, float]:
        out = dict(shop[key].get("threats", {}))
        for t, v in _ROLE_EFFECTS.get(roles.get(key, ""), {}).items():
            out[t] = max(out.get(t, 0.0), v)
        return {t: v * COST_WEIGHT[shop[key]["tier"]] for t, v in out.items()}

    sigs: dict[str, list[str]] = {}
    for key, it in sorted(shop.items()):
        sigs.setdefault(signature(it), []).append(key)
    slots = {}
    for sig, keys in sorted(sigs.items()):
        each = [effects(k) for k in keys]
        # Several items share this look: use only what all of them do, at the weakest value.
        common = {t: round(min(e[t] for e in each), 3) for t in sorted(each[0]) if all(t in e for e in each)}
        slots[sig] = {"items": keys, "t": common}

    answers = {r: {**{t: w for t, w in a.items()}, **LIVE_ANSWERS.get(r, {})} for r, a in ROLE_ANSWERS.items()}
    known = {t for s in slots.values() for t in s["t"]} | {t for m in SPREAD.values() for t in m}
    answers = {r: {t: w for t, w in a.items() if t in known} for r, a in answers.items() if r in roles.values()}
    return {
        "slots": slots,
        "heroes": {h: {t: v[0] for t, v in e.get("threats", {}).items() if t in known}
                   for h, e in sorted(gamedata["heroes"].items())},
        "answers": {k: r for k, r in sorted(roles.items()) if answers.get(r)},
        "roles": {r: {"label": categories["labels"][r], "t": a} for r, a in sorted(answers.items()) if a},
        # Items without a role (own picks): vitality items protect, the others attack.
        "defence": [k for k, it in sorted(shop.items()) if (roles[k] in DEFENCE if k in roles else it["slot"] == "vitality")],
        "parts": {k: p for k in sorted(shop) if (p := [x for x in all_parts(k, gamedata["items"]) if x in shop])},
        "skillOf": SKILL_OF,
        "spread": SPREAD,
    }
