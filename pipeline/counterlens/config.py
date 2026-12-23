"""Paths, thresholds and weights. Paths are discovered at runtime; override via environment variables."""

from __future__ import annotations

import os
import re
import shutil
from dataclasses import dataclass, field
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
PIPELINE_DIR = REPO_ROOT / "pipeline"
DATA_DIR = PIPELINE_DIR / "data"
CACHE_DIR = PIPELINE_DIR / "cache"
MOD_DIR = REPO_ROOT / "mod"
REFERENCE_DIR = REPO_ROOT / "reference"
DIST_DIR = REPO_ROOT / "dist"

DEADLOCK_APP_DIR = "Deadlock"

# Host layout (see docs/findings.md, 0.5): not overridden by QOL Lock, lives the whole match.
HOST_LAYOUT = "panorama/layout/citadel_hud_top_bar_team.xml"

# Valve files we decompile for reference / drift checks / data extraction.
REFERENCE_FILES = [
    "panorama/layout/citadel_hud_top_bar_team.vxml_c",
    "panorama/layout/citadel_hud_top_bar.vxml_c",
    "panorama/layout/citadel_hud_top_bar_player.vxml_c",
    "panorama/layout/citadel_hud_hero_shop.vxml_c",
    "panorama/layout/hud.vxml_c",
    "scripts/abilities.vdata_c",
    "scripts/heroes.vdata_c",
    "scripts/generic_data.vdata_c",
]

API_BASE = "https://api.deadlock-api.com"
USER_AGENT = "counterlens/0.1 (+local build tool)"


@dataclass(frozen=True)
class Scoring:
    shrink_k: float = 500.0          # lift_adj = lift * n / (n + k)
    min_matches: int = 200
    lift_threshold: float = 0.01     # 1 percentage point
    lift_ref: float = 0.03           # lift_adj at which w_stats saturates (observed max ~0.032, build 6899)
    max_stats_items_per_hero: int = 6
    w_valve: float = 1.0
    w_valve_per_extra_ability: float = 0.25
    w_stats_max: float = 0.5
    w_rules: float = 1.0             # effects.py/rules.py, score 0..1
    min_days: int = 7                # stats window: from build date, but at least this many days
    max_days: int = 30
    min_average_badge: int | None = None
    # counter guides in data/guides/<name>.json (private repository only); unknown guides get 0.3
    w_guide: dict[str, float] = field(default_factory=lambda: {"dib_cheatsheet_2026-11": 0.6, "puce_2026-02-25": 0.35})
    guide_rank_decay: float = 0.1    # ordered guides: weight * (1 - decay * rank)
    guide_group_factor: float = 0.6  # entry came from a group like "Anti-Heal Items"
    w_guide_cap: float = 0.8
    w_rules_unguided: float = 0.5    # heroes the guides cover: rules-only items count this much (keeps lists short)
    min_unguided: float = 0.35       # ... and items only rules or stats suggest need at least this weight
    shop_only: bool = True
    stats_counter_items_only: bool = True  # stats only for items with a role in categories.json (generic power items are noise)


SCORING = Scoring()


def _steam_roots() -> list[Path]:
    home = Path.home()
    cands = [
        home / ".local/share/Steam",
        home / ".steam/steam",
        home / ".var/app/com.valvesoftware.Steam/.local/share/Steam",
    ]
    return [p for p in cands if (p / "steamapps").is_dir()]


def _library_folders(steam_root: Path) -> list[Path]:
    libs = [steam_root]
    vdf = steam_root / "steamapps/libraryfolders.vdf"
    if vdf.is_file():
        for m in re.finditer(r'"path"\s+"([^"]+)"', vdf.read_text(errors="replace")):
            libs.append(Path(m.group(1).replace("\\\\", "\\")))
    return libs


def find_deadlock_root() -> Path | None:
    """Return the Deadlock install folder (the one containing game/citadel), or None."""
    env = os.environ.get("COUNTERLENS_DEADLOCK_ROOT")
    if env:
        p = Path(env).expanduser()
        return p if (p / "game/citadel").is_dir() else None
    seen: set[Path] = set()
    for root in _steam_roots():
        for lib in _library_folders(root):
            cand = (lib / "steamapps/common" / DEADLOCK_APP_DIR).resolve()
            if cand in seen:
                continue
            seen.add(cand)
            if (cand / "game/citadel/gameinfo.gi").is_file():
                return cand
    return None


def find_source2viewer() -> Path | None:
    env = os.environ.get("COUNTERLENS_S2V")
    cands = [Path(env).expanduser()] if env else []
    which = shutil.which("Source2Viewer-CLI")
    if which:
        cands.append(Path(which))
    cands.append(Path.home() / ".local/opt/source2viewer/Source2Viewer-CLI")
    for c in cands:
        if c.is_file() and os.access(c, os.X_OK):
            return c
    return None


@dataclass
class GamePaths:
    root: Path
    citadel: Path = field(init=False)
    pak01: Path = field(init=False)
    gameinfo: Path = field(init=False)
    steam_inf: Path = field(init=False)
    addons: Path = field(init=False)
    localization: Path = field(init=False)

    def __post_init__(self) -> None:
        self.citadel = self.root / "game/citadel"
        self.pak01 = self.citadel / "pak01_dir.vpk"
        self.gameinfo = self.citadel / "gameinfo.gi"
        self.steam_inf = self.citadel / "steam.inf"
        self.addons = self.citadel / "addons"
        self.localization = self.citadel / "resource/localization"
