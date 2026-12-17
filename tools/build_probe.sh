#!/usr/bin/env bash
# Build the Phase-0 debug probe VPK (temporary; becomes `counterlens build --probe` in Phase 3).
set -euo pipefail
cd "$(dirname "$0")/.."
S2V="${COUNTERLENS_S2V:-$HOME/.local/opt/source2viewer/Source2Viewer-CLI}"
if [ ! -x bin/plc ]; then
  (cd tools/plc && PATH=/home/linuxbrew/.linuxbrew/bin:$PATH go build -o ../../bin/plc .)
fi
B=dist/probe
rm -rf "$B" && mkdir -p "$B"
node --check mod/panorama/scripts/counterlens_probe.js
# The probe needs its own copy of the host layout that loads the probe script instead of the mod.
mkdir -p "$B/src/panorama/layout" "$B/src/panorama/scripts"
cp mod/panorama/scripts/counterlens_probe.js "$B/src/panorama/scripts/"
sed -e '/counterlens_data\.vjs_c/d' -e 's/counterlens\.vjs_c/counterlens_probe.vjs_c/' \
  mod/panorama/layout/citadel_hud_top_bar_team.xml > "$B/src/panorama/layout/citadel_hud_top_bar_team.xml"
bin/plc -src "$B/src" -out "$B/root" panorama/layout/citadel_hud_top_bar_team.xml panorama/scripts/counterlens_probe.js
"$S2V" -i "$B/root" --vpk_create "$B/pak01_dir.vpk" -q
"$S2V" -i "$B/pak01_dir.vpk" --vpk_verify >/dev/null
(cd "$B" && python3 -I -m zipfile -c counterlens_debug.zip pak01_dir.vpk)
echo "built $B/pak01_dir.vpk and $B/counterlens_debug.zip"
