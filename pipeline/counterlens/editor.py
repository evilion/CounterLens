"""Build the offline picks editor: one HTML file with the counter data, the icons and the compiled mod inside.

The editor changes only counterlens_picks.js and writes the finished mod itself (editor/pack.js).
"""

from __future__ import annotations

import base64
import json
import re
import shutil
import subprocess
import tempfile
from pathlib import Path
from typing import Any

from . import config, pipeline, vpk

SRC = config.REPO_ROOT / "editor"
LEVELS = ("strong", "normal", "weak", "off")
FORMAT = "counterlens-picks"
ICON_SIZE = 88


def load_picks(path: Path) -> dict[str, Any] | None:
    """Own picks, or None if there are none. Same format as the editor's 'Save picks'."""
    if not path.is_file():
        return None
    p = json.loads(path.read_text(encoding="utf-8"))
    if p.get("format") != FORMAT or p.get("version") != 1 or not isinstance(p.get("heroes"), dict):
        raise ValueError(f"{path}: not a CounterLens picks file")
    for hero, items in p["heroes"].items():
        for item, level in items.items():
            if level not in LEVELS:
                raise ValueError(f"{path}: {hero}/{item}: {level!r} is not one of {', '.join(LEVELS)}")
    return p if any(p["heroes"].values()) else None


def render_picks(picks: dict[str, Any]) -> str:
    body = json.dumps({k: picks[k] for k in ("format", "version", "heroes")}, sort_keys=True, separators=(",", ":"))
    return f"// Own picks. Change them in the CounterLens editor.\nvar CL_PICKS = {body};\n"


def load_data() -> dict[str, Any]:
    text = pipeline.default_out().read_text(encoding="utf-8")
    return json.loads(text[text.index("{"):text.rindex("}") + 1])


def icon_file(path: str) -> str:
    """file://{images}/heroes/x_sm.psd -> panorama/images/heroes/x_sm_psd.vtex_c"""
    return re.sub(r"\.([a-z]+)$", r"_\1.vtex_c", path.replace("file://{images}/", "panorama/images/"))


def icons(s2v: Path, pak01: Path) -> dict[str, str]:
    """hero/item key -> data URL. Converted once, then kept in the cache by content (CRC)."""
    data = load_data()
    wanted = {k: icon_file(v["icon"]) for kind in ("heroes", "items") for k, v in data[kind].items()}
    crc = vpk.listing(s2v, pak01)
    cache = config.CACHE_DIR / "icons"
    cache.mkdir(parents=True, exist_ok=True)
    target = {k: cache / f"{crc[p]}-{ICON_SIZE}.webp" for k, p in wanted.items() if p in crc}
    todo = {wanted[k]: t for k, t in target.items() if not t.is_file()}
    magick = shutil.which("magick")
    if todo and magick:
        with tempfile.TemporaryDirectory(prefix="counterlens-") as tmp:
            vpk.decompile(s2v, pak01, sorted(todo), Path(tmp))
            for p, t in todo.items():
                png = Path(tmp) / p.replace(".vtex_c", ".png")
                if png.is_file():
                    subprocess.run([magick, str(png), "-resize", f"{ICON_SIZE}x{ICON_SIZE}", "-quality", "80", str(t)], check=True)
    return {k: "data:image/webp;base64," + base64.b64encode(t.read_bytes()).decode() for k, t in target.items() if t.is_file()}


def build(root: Path, out: Path, icon_urls: dict[str, str]) -> None:
    """root: compiled mod (panorama/...), without own picks."""
    d = load_data()
    payload = {
        "build": d["build"],
        "heroes": {k: h["name"] for k, h in d["heroes"].items()},
        "items": {k: {f: i[f] for f in ("name", "cost", "tier", "slot")} for k, i in d["items"].items()},
        "counters": {h: [{"item": c["item"], "w": c["w"], "why": c["why"]} for c in lst] for h, lst in d["counters"].items()},
        "roles": {item: d["live"]["roles"][r]["label"] for item, r in d["live"]["answers"].items()},
        "icons": icon_urls,
        "files": {p.relative_to(root).as_posix(): base64.b64encode(p.read_bytes()).decode()
                  for p in sorted(root.rglob("*")) if p.is_file()},
    }
    body = json.dumps(payload, ensure_ascii=False, sort_keys=True, separators=(",", ":")).replace("</", "<\\/")
    html = (SRC / "editor.html").read_text(encoding="utf-8")
    for mark, text in (("/*PACK*/", (SRC / "pack.js").read_text(encoding="utf-8")), ("/*DATA*/", f"var ED = {body};")):
        if html.count(mark) != 1:
            raise RuntimeError(f"editor.html: {mark} must appear exactly once")
        html = html.replace(mark, text)
    out.write_text(html, encoding="utf-8")
