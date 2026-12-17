"""Thin wrapper around Source2Viewer-CLI for listing, decompiling and packing VPKs."""

from __future__ import annotations

import re
import subprocess
from collections.abc import Iterable
from pathlib import Path

_LINE = re.compile(r"^(?P<path>\S.*?) CRC:(?P<crc>[0-9a-fA-F]+) size:(?P<size>\d+)\s*$")
_ID = re.compile(r'\sid="([^"]+)"')


def _run(s2v: Path, *args: str) -> str:
    res = subprocess.run([str(s2v), *args], capture_output=True, text=True, check=False)
    if res.returncode != 0:
        raise RuntimeError(f"Source2Viewer failed ({' '.join(args[:3])}): {(res.stderr or res.stdout).strip()[-400:]}")
    return res.stdout


def parse_list(text: str) -> dict[str, str]:
    """`--vpk_list` output -> {path: crc}."""
    return {m["path"]: m["crc"].lower() for line in text.splitlines() if (m := _LINE.match(line))}


def listing(s2v: Path, vpk: Path) -> dict[str, str]:
    files = parse_list(_run(s2v, "-i", str(vpk), "--vpk_list"))
    if not files:
        raise RuntimeError(f"{vpk}: no files listed (corrupt VPK, or the Source2Viewer output format changed)")
    return files


def decompile(s2v: Path, vpk: Path, paths: Iterable[str], out: Path) -> None:
    """Paths are compiled names (.vxml_c); results land in out/ as .xml."""
    paths = list(paths)
    if paths:
        _run(s2v, "-i", str(vpk), "-f", ",".join(paths), "-d", "-o", f"{out}/", "-q")


def layout_ids(xml: str) -> set[str]:
    return set(_ID.findall(xml))


def pack(s2v: Path, root: Path, vpk: Path) -> None:
    _run(s2v, "-i", str(root), "--vpk_create", str(vpk), "-q")
    _run(s2v, "-i", str(vpk), "--vpk_verify")
