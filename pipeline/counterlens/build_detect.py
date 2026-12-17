"""Build detection from the local steam.inf (number + date). Remote release check: not needed so far."""

from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path


def read_steam_inf(path: Path) -> dict[str, str]:
    out: dict[str, str] = {}
    for line in path.read_text(errors="replace").splitlines():
        if "=" in line:
            k, v = line.split("=", 1)
            out[k.strip()] = v.strip()
    return out


def local_build(steam_inf: Path) -> int:
    info = read_steam_inf(steam_inf)
    try:
        return int(info["ClientVersion"])
    except (KeyError, ValueError) as exc:
        raise ValueError(f"no ClientVersion in {steam_inf}") from exc


def build_date(steam_inf: Path) -> datetime | None:
    """VersionDate/VersionTime from steam.inf (e.g. 'Dec 06 2026' '16:11:27'), as UTC."""
    info = read_steam_inf(steam_inf)
    try:
        dt = datetime.strptime(f"{info['VersionDate']} {info.get('VersionTime', '00:00:00')}", "%b %d %Y %H:%M:%S")
    except (KeyError, ValueError):
        return None
    return dt.replace(tzinfo=timezone.utc)
