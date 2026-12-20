"""What each hero threatens, read from ability values in the game files (abilities.vdata, heroes.vdata).

Every threat is 0..1 and remembers which abilities cause it. Property names are Valve's own
(StunDuration, HealAmount, ...), so changed or new abilities are picked up without a list to maintain.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Any


def truthy(v: Any) -> bool:
    return v is True or str(v).lower() in ("true", "1")

UPGRADE_ONLY = 0.6      # effect exists only after an ability upgrade
ULTIMATE = 0.6          # long cooldown: seldom available
ULTIMATE_COOLDOWN = 90

_SELF = re.compile(r"Self|NonHero|NonPlayer|VsNon|Boss")
_CC = re.compile(r"^(?:\w*Stun|Sleep|Immobilize|Silence|Hex|\w*Petrify)Duration$|Stun$")
# Keywords Valve puts into the ability texts. Only used when no duration is listed.
_CC_WORDS = {"Stun", "Immobilize", "Silence", "KnockUp", "Pulls", "Pulling"}
_CC_WORD_SECONDS = 0.75
_SPIRIT_WORDS = {"SpiritDamage", "SpiritDPS", "BonusSpiritDamage"}
_SLOW = re.compile(r"Slow(?:Pct|Percent|MaxPct|MinPct)?$|^MoveSpeedReduction$|^MovementSpeedSlow$|SlowPct$|SlowPercent$")
_HEAL = re.compile(r"Heal|Regen|Life[Ss]teal|HealthSteal")
_NOT_HEAL = re.compile(
    r"Penalty|Duration|Interval|Stamina|Disable|OnKill|PerKill|Required|Threshold|HealthTo|BonusHealth$|MaxHealthDamage"
    r"|DamagePer|HealthDamage|HealthPercentDamage|MultNon|Enemy|MinHealth|SummonHealth|TurretBase|Gravestone"
)
_GUN = re.compile(
    r"BonusFireRate|WeaponDamageBonus|WeaponDmg|BulletDamageMultiplier|DamagePerBullet|BulletLifesteal"
    r"|BonusBulletDamage|StolenAttackDamage|BulletDamageAmp$|BulletAmp$|BaseWeaponPct|BulletSplit|UnlimitedAmmo|DamageBonusFixedPerStack"
)
_MELEE = re.compile(r"Melee\w*Damage|DamageHeavyMelee|UppercutDamage|MeleeLifesteal|MeleeScale|MaxHealthMelee|CountsAs\w*Melee")
_BARRIER = re.compile(r"^CombatBarrier$|^Barrier\w*Health$")
_DOT = re.compile(r"DPS|DamagePerSecond|DotHealth|PerSecond$|Bleed")
_DEBUFF = re.compile(r"Resist\w*Reduction|ArmorReduction|ArmorDamageReduction|ReceivePenalty|FireRateSlow|TechResistDebuff|WeaponPowerDebuff")
_SUMMON = re.compile(r"SummonHealth|TurretBaseHealth|SummonCount")
_RESIST = re.compile(r"^(?:Bullet|Tech|Spirit)Resist\w*$")

THREATS = ("heal", "cc", "slow", "spirit", "burst", "dot", "debuff", "gun", "melee", "channel", "barrier", "tank", "summons",
           "movement", "flying")


@dataclass
class Threat:
    value: float = 0.0
    abilities: list[str] = field(default_factory=list)

    def add(self, amount: float, ability: str | None) -> None:
        if amount <= 0:
            return
        self.value += amount
        if ability and ability not in self.abilities:
            self.abilities.append(ability)


def number(v: Any) -> float:
    m = re.match(r"\s*(-?\d*\.?\d+)", str(v))
    return float(m[1]) if m else 0.0


def _values(ability: dict[str, Any]) -> dict[str, tuple[float, float]]:
    """Property -> (base value, additive upgrade bonus). Multipliers and scaling upgrades are left out."""
    bonus: dict[str, float] = {}
    for tier in ability.get("m_vecAbilityUpgrades") or []:
        for p in tier.get("m_vecPropertyUpgrades") or []:
            if p.get("m_eUpgradeType") in (None, "", "EAddToBase"):
                name = p.get("m_strPropertyName", "")
                bonus[name] = bonus.get(name, 0.0) + number(p.get("m_strBonus"))
    props = ability.get("m_mapAbilityProperties") or {}
    return {k: (number(p.get("m_strValue", 0)), bonus.get(k, 0.0)) for k, p in props.items() if isinstance(p, dict)}


def _gun_dps(weapon: dict[str, Any], per_level: float, levels: int = 20) -> float:
    info = weapon.get("m_WeaponInfo") or (weapon.get("m_mapWeaponInfos") or {}).get("primary") or {}
    shots = number(info.get("m_iBullets", 1)) * max(number(info.get("m_iBurstShotCount", 1)), 1)
    cycle = number(info.get("m_flCycleTime", 0)) + (
        max(number(info.get("m_iBurstShotCount", 1)), 1) * number(info.get("m_flIntraBurstCycleTime", 0)))
    return (number(info.get("m_flBulletDamage", 0)) + levels * per_level) * shots / cycle if cycle > 0 else 0.0


def hero_threats(hero: dict[str, Any], abilities: dict[str, dict[str, Any]], bound: list[dict[str, Any]]) -> dict[str, Threat]:
    """hero: resolved heroes.vdata entry. bound: the hero's ability entries from gamedata."""
    raw = {t: Threat() for t in THREATS}
    level = hero.get("m_mapStandardLevelUpUpgrades") or {}
    start = hero.get("m_mapStartingStats") or {}
    spirit_growth = number(level.get("MODIFIER_VALUE_TECH_POWER", 1.1)) / 1.1
    bursts: list[tuple[float, str]] = []

    for entry in bound:
        key = entry["key"]
        ability = abilities.get(key) or {}
        props = ability.get("m_mapAbilityProperties") or {}
        vals = _values(ability)
        words = set(entry.get("keywords", ()))
        rate = ULTIMATE if vals.get("AbilityCooldown", (0, 0))[0] >= ULTIMATE_COOLDOWN else 1.0

        def best(rx: re.Pattern[str], exclude: re.Pattern[str] | None = None, minimum: float = 0.0, *, vals=vals) -> float:
            """1 if the ability has the effect from the start, UPGRADE_ONLY if an upgrade adds it."""
            found = 0.0
            for name, (base, up) in vals.items():
                if not rx.search(name) or _SELF.search(name) or (exclude and exclude.search(name)):
                    continue
                if abs(base) > minimum:
                    return 1.0
                if abs(base + up) > minimum:
                    found = UPGRADE_ONLY
            return found

        cc = max((b + UPGRADE_ONLY * up for n, (b, up) in vals.items() if _CC.search(n) and not _SELF.search(n)), default=0.0)
        if not cc and words & _CC_WORDS:
            cc = _CC_WORD_SECONDS
        raw["cc"].add(min(cc, 3.0) * rate / 2.5, key)
        raw["slow"].add(best(_SLOW, minimum=12) * rate / 2.5, key)
        raw["heal"].add(best(_HEAL, _NOT_HEAL) * rate / 2.0, key)
        raw["barrier"].add(best(_BARRIER) * rate / 1.5, key)
        raw["melee"].add(best(_MELEE) / 2.0, key)
        raw["summons"].add(best(_SUMMON) / 1.5, key)
        raw["debuff"].add(best(_DEBUFF) * rate / 2.0, key)

        gun = 0.0
        for name, (base, up) in vals.items():
            if _GUN.search(name) and not _SELF.search(name):
                gun = max(gun, 1.0 if base > 0 else UPGRADE_ONLY if base + up > 0 else 0.0)
        raw["gun"].add(gun * 0.3, key)

        dmg = {n: v for n, v in vals.items()
               if truthy(props[n].get("m_bIsAbilityDamageProperty")) or props[n].get("m_strCSSClass") == "tech_damage"
               or (words & _SPIRIT_WORDS and re.search(r"(?:Damage|DPS)$", n) and not _SELF.search(n))}
        dmg = {n: v for n, v in dmg.items() if n not in ("TechPower", "WeaponPower") and sum(v) > 0}
        if dmg:
            raw["spirit"].add(rate * spirit_growth / 4.0, key)   # full = all four abilities deal spirit damage
        flat = max((b + UPGRADE_ONLY * max(up, 0) for n, (b, up) in dmg.items() if not _DOT.search(n)), default=0.0)
        if flat:
            bursts.append((flat, key))
        if any(_DOT.search(n) for n in dmg) or best(re.compile(r"DotHealth")):
            raw["dot"].add(rate / 1.5, key)

        channel = vals.get("AbilityChannelTime", (0, 0))[0]
        if 1.0 <= channel < 100 and "CHANNEL" in str(ability.get("m_AbilityBehaviorsBits")):
            raw["channel"].add(min(channel, 4.0) / 4.0, key)
        if entry.get("movement"):
            raw["movement"].add(0.5, key)
        if entry.get("flying"):
            raw["flying"].add(1.0, key)
        raw["tank"].add(best(_RESIST, re.compile("Reduction|Debuff")) * rate * 0.2, key)

    for amount, key in sorted(bursts, reverse=True)[:2]:
        raw["burst"].add(amount / 350.0, key)

    weapon = abilities.get((hero.get("m_mapBoundAbilities") or {}).get("ESlot_Weapon_Primary", ""), {})
    dps = _gun_dps(weapon, number(level.get("MODIFIER_VALUE_BASE_BULLET_DAMAGE_FROM_LEVEL", 0)))
    raw["gun"].add(0.4 * min(dps / 100.0, 1.0) + 0.5 * max(0.0, 1.0 - spirit_growth), None)
    health = number(start.get("EMaxHealth", 0)) + 20 * number(level.get("MODIFIER_VALUE_BASE_HEALTH_FROM_LEVEL", 0))
    raw["tank"].add(min(max((health - 1300.0) / 900.0, 0.0), 1.0) * 0.8, None)

    for t in raw.values():
        t.value = round(min(t.value, 1.0), 3)
    return raw
