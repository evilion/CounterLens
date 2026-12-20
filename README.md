# CounterLens

Deadlock HUD mod: shows which shop items counter the current enemy team, why, and how many enemies each item counters. Display only — it never buys or clicks anything and never goes online in game.

It adds a counter list under the shop's Quick Buy button, a Counters button next to it, and coloured frames with the enemy count on the shop's own item cards. The list also reacts to the items the enemies have bought, as far as the top bar shows them: items that fit a hero's abilities count more. Technical notes (in German): `docs/findings.md`.

## Setup (Linux)

Needs Python 3.12+, Node (tests), Go 1.27+ (compiles the Panorama files via [modlock](https://github.com/cravvnn/modlock)) and [Source2Viewer-CLI](https://github.com/ValveResourceFormat/ValveResourceFormat) in `PATH`, in `~/.local/opt/source2viewer/`, or set as `COUNTERLENS_S2V`.

```bash
python3 -m venv pipeline/.venv
pipeline/.venv/bin/pip install -e pipeline
pipeline/.venv/bin/counterlens doctor
pipeline/.venv/bin/counterlens update --no-install
```

The first time, add `dist/mod/counterlens.zip` as a local mod in Deadlock Mod Manager. After that, `counterlens update` replaces it in place.

## After a Deadlock patch

```bash
counterlens update          # check the patch, refresh the data, build, test, install
counterlens update --check  # only check, change nothing
counterlens update --wait   # Deadlock still running: install as soon as it is closed
```

(`counterlens` is `pipeline/.venv/bin/counterlens`; link it into your `PATH`.) It stops without touching the installed mod if the patch removed something Counterlens needs. It also warns when another active mod replaces a layout that Valve changed, and calls it a crash risk if that copy lacks new panels. It never edits `gameinfo.gi`: if the patch switched mods off, start the game once from Deadlock Mod Manager.

Other commands: `doctor` (paths and tools), `data` (only regenerate `counterlens_data.js`), `decompile`.

## Where the counters come from

| Source | What | Weight |
|---|---|---|
| valve | Items whose tooltip lists the enemy's movement/flying abilities (Slowing Hex, Capacitor, Vortex Web, Phantom Strike), read from the game files | 1.0 (+0.25 per extra affected ability) |
| guide (optional) | Your own lists in `pipeline/data/guides/*.json`, not included here. Format: `{"ordered": false, "heroes": {"Abrams": ["Healbane"]}}` | up to 0.8 |
| stats | Win-rate lift of an item when the hero is on the enemy team ([deadlock-api](https://deadlock-api.com)), shrunk for small samples | up to 0.5 |

Without a guide list, some heroes have few or no counters; `counterlens update` names those without any.

Corrections go in `pipeline/data/overrides.json`, never in the generated `counterlens_data.js`.

**Known weakness:** win-rate differences are confounded (who buys the item, when, and whether they're already winning). That's why statistics only adjust items that already have a counter role, and get the lowest weight.

## Licence

The code, tests, tools, docs and item roles in this repository are under the [MIT licence](LICENSE). It doesn't cover third-party content:

- **Valve:** Deadlock, its hero, item and ability names, its artwork, and the layout file `citadel_hud_top_bar_team.xml`, which this mod extends. Not affiliated with or endorsed by Valve.
- **[deadlock-api.com](https://deadlock-api.com):** the win-rate statistics `counterlens update` downloads. They aren't stored here, and the service states no separate licence for its data.

## Use at your own risk

Valve has no official statement on HUD mods. This mod only reads what the HUD already shows.
