"""Reader for Valve KeyValues1 localization files (resource/localization/<set>/<set>_<lang>.txt)."""

from __future__ import annotations

import re
from pathlib import Path

_TOKEN = re.compile(r'^\s*"((?:[^"\\]|\\.)*)"\s+"((?:[^"\\]|\\.)*)"', re.M)
_GENDER = re.compile(r"^#\|[a-z]+\|#")  # grammatical gender marker, e.g. "#|f|#Violet"


def parse(text: str) -> dict[str, str]:
    """Return token -> string. Grammar suffixes like ':n' are stripped from the key.

    Only key/value pairs on one line are read, which is how all Deadlock localization files are written.
    """
    out: dict[str, str] = {}
    for m in _TOKEN.finditer(text.lstrip("﻿")):
        key, val = m.group(1), m.group(2)
        if key in ("Language",):
            continue
        key = key.split(":", 1)[0]
        val = _GENDER.sub("", val)
        out.setdefault(key, val.replace('\\"', '"').replace("\\n", "\n"))
    return out


def load_language(loc_dir: Path, language: str, sets: tuple[str, ...]) -> dict[str, str]:
    tokens: dict[str, str] = {}
    for name in sets:
        f = loc_dir / name / f"{name}_{language}.txt"
        if f.is_file():
            for k, v in parse(f.read_text(encoding="utf-8", errors="replace")).items():
                tokens.setdefault(k, v)
    return tokens


SETS = ("citadel_gc_hero_names", "citadel_gc_mod_names", "citadel_heroes", "citadel_mods", "citadel_main", "citadel_gc",
        "citadel_christmas_items")   # winter event items (Broker / Street Brawl draft); gone when the event ends
