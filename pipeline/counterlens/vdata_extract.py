"""Build gamedata.json (heroes, abilities, items) from the game's vdata files and localization.

Inputs are the decompiled KV3 texts (Source2Viewer) of scripts/abilities.vdata, scripts/heroes.vdata and
scripts/generic_data.vdata, plus the loose localization files. See docs/findings.md 0.6/0.7.
"""

from __future__ import annotations

import json
import re
import subprocess
from pathlib import Path
from typing import Any

from . import kv3
from .localization import SETS, load_language

ITEM_ID_SEED = 0x31415926
SLOTS = {"EItemSlotType_WeaponMod": "weapon", "EItemSlotType_Tech": "spirit", "EItemSlotType_Armor": "vitality"}
LANGS = ("english", "german")
LANG_CODES = {"english": "en", "german": "de"}
MAX_SHOP_TIER = 4  # tier 5 = price 9999 placeholder, not in the regular shop
SCHEMA = 10  # raise when gamedata.json gets new fields, so cached files are rebuilt
VDATA_FILES = ("scripts/abilities.vdata", "scripts/heroes.vdata", "scripts/generic_data.vdata")


def murmur2(data: bytes, seed: int = ITEM_ID_SEED) -> int:
    """MurmurHash2 (32 bit). Item/ability ids = murmur2(class_name, 0x31415926) (verified vs deadlock-api)."""
    m, r = 0x5BD1E995, 24
    h = (seed ^ len(data)) & 0xFFFFFFFF
    n = len(data) // 4
    for i in range(n):
        k = int.from_bytes(data[4 * i : 4 * i + 4], "little")
        k = (k * m) & 0xFFFFFFFF
        k ^= k >> r
        k = (k * m) & 0xFFFFFFFF
        h = (h * m) & 0xFFFFFFFF
        h ^= k
    tail = data[4 * n :]
    if len(tail) >= 3:
        h ^= tail[2] << 16
    if len(tail) >= 2:
        h ^= tail[1] << 8
    if len(tail) >= 1:
        h ^= tail[0]
        h = (h * m) & 0xFFFFFFFF
    h ^= h >> 13
    h = (h * m) & 0xFFFFFFFF
    h ^= h >> 15
    return h


def truthy(v: Any) -> bool:
    if isinstance(v, bool):
        return v
    if isinstance(v, (int, float)):
        return v != 0
    if isinstance(v, str):
        return v.strip().lower() in ("true", "1", "yes")
    return False


def resolve_bases(table: dict[str, Any]) -> dict[str, dict[str, Any]]:
    """Apply `_base` inheritance (shallow merge, child wins). Non-dict entries are dropped."""
    out: dict[str, dict[str, Any]] = {}

    def get(key: str, depth: int = 0) -> dict[str, Any]:
        if key in out:
            return out[key]
        node = table.get(key)
        if not isinstance(node, dict):
            return {}
        merged: dict[str, Any] = {}
        base = node.get("_base")
        if isinstance(base, str) and base != key and depth < 16:
            merged.update(get(base, depth + 1))
        merged.update(node)
        out[key] = merged
        return merged

    for k, v in table.items():
        if isinstance(v, dict):
            get(k)
    return out


def _bits(v: Any) -> set[str]:
    if not isinstance(v, str):
        return set()
    return {p.strip() for p in v.split("|") if p.strip()}


def _names(key: str, langs: dict[str, dict[str, str]]) -> dict[str, str]:
    return {LANG_CODES.get(lang, lang): tok[key] for lang, tok in langs.items() if key in tok}


_KEYWORD = re.compile(r"citadel_inline_attribute:'(\w+)'")


def _keywords(keys: list[str], tokens: dict[str, str]) -> dict[str, list[str]]:
    """Ability key -> effect keywords Valve marks in its texts, e.g. Stun or SpiritDamage."""
    out: dict[str, set[str]] = {k: set() for k in keys}
    for token, text in tokens.items():
        if "citadel_inline_attribute" not in text:
            continue
        for k in keys:
            if token.startswith(k + "_"):
                out[k].update(_KEYWORD.findall(text))
    return {k: sorted(v) for k, v in out.items()}


def _tier(v: Any) -> int | None:
    if isinstance(v, str) and v.startswith("EModTier_"):
        try:
            return int(v.rsplit("_", 1)[1])
        except ValueError:
            return None
    return None


def build_gamedata(
    abilities_raw: dict[str, Any],
    heroes_raw: dict[str, Any],
    generic_raw: dict[str, Any],
    langs: dict[str, dict[str, str]],
    build: int,
) -> dict[str, Any]:
    abilities = resolve_bases(abilities_raw)
    heroes_all = resolve_bases(heroes_raw)
    prices = generic_raw.get("m_nItemPricePerTier") or [0, 800, 1600, 3200, 6400, 9999]

    def ability_entry(key: str, slot: str) -> dict[str, Any]:
        a = abilities.get(key, {})
        bits = _bits(a.get("m_AbilityBehaviorsBits"))
        return {
            "key": key,
            "slot": slot,
            "name": _names(key, langs),
            "movement": "CITADEL_ABILITY_BEHAVIOR_MOVEMENT" in bits or truthy(a.get("m_bTooltipShowAsMovementAbility")),
            "flying": "CITADEL_ABILITY_BEHAVIOR_FLYING" in bits,
        }

    from .effects import hero_threats
    from .live import item_threats

    heroes: dict[str, Any] = {}
    for key, h in sorted(heroes_all.items()):
        if not key.startswith("hero_") or truthy(h.get("m_bDisabled")):
            continue
        if h.get("m_eHeroDevelopmentState") != "EHeroDevState_Release":
            continue
        bound = h.get("m_mapBoundAbilities") or {}
        abil = [
            ability_entry(ab, slot)
            for slot, ab in sorted(bound.items())
            if isinstance(ab, str) and slot.startswith("ESlot_Signature_")
        ]
        words = _keywords([a["key"] for a in abil], langs.get("english", {}))
        for a in abil:
            a["keywords"] = words[a["key"]]
        th = hero_threats(h, abilities, abil)
        heroes[key] = {
            "id": int(h.get("m_HeroID", 0)),
            "name": _names(key, langs),
            "icon": h.get("m_strIconImageSmall", ""),
            "abilities": abil,
            "threats": {t: [x.value, x.abilities] for t, x in th.items() if x.value},
            "gates": {t: x.gates for t, x in th.items() if x.value and x.gates},   # effects that need an ability upgrade
        }

    items: dict[str, Any] = {}
    for key, it in sorted(abilities.items()):
        if it.get("m_eAbilityType") != "EAbilityType_Item":
            continue
        winter = "m_eChristmasBrokerTier" in it   # winter event: from the Broker and the Street Brawl draft, never the shop
        brawl = it.get("m_eAbilityRequirements") == "ERequirementStreetBrawl" or winter   # drafted, not bought
        if not winter and "/seasonal/" in (it.get("m_strAbilityImage") or ""):
            continue   # what a winter item hands out (White Elephant's gift, hatched geese): never picked, never bought
        if (truthy(it.get("m_bDisabled")) and not brawl) or truthy(it.get("m_bInDevelopment")):
            continue
        tier = _tier(it.get("m_iItemTier"))
        slot = SLOTS.get(it.get("m_eItemSlotType", ""))
        names = _names(key, langs)
        if tier is None or slot is None or "en" not in names:
            continue
        items[key] = {
            "id": murmur2(key.encode()),
            "name": names,
            "tier": tier,
            "cost": int(prices[tier]) if tier < len(prices) else 0,
            "slot": slot,
            "parts": [c for c in it.get("m_vecComponentItems") or [] if isinstance(c, str)],   # items it is built from
            "threats": item_threats(it.get("m_mapAbilityProperties") or {}),
            "css": it.get("m_strCSSClass") or "",   # style class that selects the HUD icon; not always unique
            "icon": it.get("m_strShopIconLarge") or it.get("m_strAbilityImage", ""),
            "counters_movement": truthy(it.get("m_bTooltipShowEnemyMovementAbilities")),
            "counters_flying": truthy(it.get("m_bTooltipShowEnemyFlyingAbilities")),
            "shop": tier <= MAX_SHOP_TIER and not brawl,
            "brawl": brawl,
        }

    return {"build": build, "schema": SCHEMA, "heroes": heroes, "items": items}


def decompile_vdata(s2v: Path, pak01: Path, out_dir: Path) -> None:
    files = ",".join(f + "_c" for f in VDATA_FILES)
    res = subprocess.run(
        [str(s2v), "-i", str(pak01), "-f", files, "-d", "-o", str(out_dir) + "/", "-q"],
        capture_output=True, text=True,
    )
    if res.returncode != 0:
        raise RuntimeError(f"Source2Viewer failed: {res.stderr or res.stdout}")


def extract(build: int, vdata_dir: Path, loc_dir: Path) -> dict[str, Any]:
    """vdata_dir contains scripts/*.vdata (decompiled)."""
    raw = [kv3.load(str(vdata_dir / f)) for f in VDATA_FILES]
    langs = {lang: load_language(loc_dir, lang, SETS) for lang in LANGS}
    return build_gamedata(raw[0], raw[1], raw[2], langs, build)


def write_json(data: Any, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, indent=1, sort_keys=True) + "\n", encoding="utf-8")
