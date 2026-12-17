"""Optional local counter guides (data/guides/*.json, not in the repository) resolved to internal hero/item keys."""

from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any


def norm(name: str) -> str:
    return re.sub(r"[^a-z0-9]", "", name.lower())


@dataclass
class GuideEntry:
    hero: str            # internal hero key, e.g. hero_lash
    item: str            # internal item key, e.g. upgrade_containment
    source: str          # guide id (file stem)
    rank: int            # 0-based position in the guide row (for ordered guides)
    group: bool = False  # came from a group like "Anti-Heal Items"


@dataclass
class GuideResult:
    entries: list[GuideEntry] = field(default_factory=list)
    unknown_heroes: list[str] = field(default_factory=list)
    unknown_items: list[str] = field(default_factory=list)
    ignored: list[str] = field(default_factory=list)


class NameIndex:
    def __init__(self, gamedata: dict[str, Any]) -> None:
        self.heroes = {norm(h["name"].get("en", k)): k for k, h in gamedata["heroes"].items()}
        self.items = {norm(i["name"]["en"]): k for k, i in gamedata["items"].items() if i.get("shop", True)}

    def hero(self, name: str) -> str | None:
        return self.heroes.get(norm(name))

    def item(self, name: str) -> str | None:
        return self.items.get(norm(name))


def resolve_item_names(raw: str, aliases: dict[str, Any]) -> tuple[list[str], bool, bool]:
    """Return (english item names, is_group, ignored) for one guide cell."""
    if raw in aliases.get("ignore", {}):
        return [], False, True
    groups = aliases.get("groups", {})
    if raw in groups:
        return list(groups[raw]), True, False
    return [aliases.get("renames", {}).get(raw, raw)], False, False


def load_guides(guide_dir: Path, aliases_path: Path, gamedata: dict[str, Any]) -> GuideResult:
    aliases = json.loads(aliases_path.read_text(encoding="utf-8")) if aliases_path.is_file() else {}
    idx = NameIndex(gamedata)
    res = GuideResult()
    for path in sorted(guide_dir.glob("*.json")):
        guide = json.loads(path.read_text(encoding="utf-8"))
        src = path.stem
        for hero_name, cells in guide["heroes"].items():
            hero = idx.hero(hero_name)
            if not hero:
                res.unknown_heroes.append(f"{src}: {hero_name}")
                continue
            seen: set[str] = set()
            for rank, cell in enumerate(c for c in cells if c.strip()):
                names, is_group, ignored = resolve_item_names(cell.strip(), aliases)
                if ignored:
                    res.ignored.append(f"{src}: {hero_name} / {cell}")
                    continue
                for n in names:
                    item = idx.item(n)
                    if not item:
                        res.unknown_items.append(f"{src}: {hero_name} / {cell} -> {n}")
                        continue
                    if item in seen:
                        continue
                    seen.add(item)
                    res.entries.append(GuideEntry(hero, item, src, rank, is_group))
    return res
