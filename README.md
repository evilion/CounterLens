# CounterLens

Deadlock HUD mod: shows which shop items counter the current enemy team, why, and how many enemies each item counters. It never buys anything and never goes online in game; clicking an item in the list only shows it in the shop.

It adds a counter list under the shop's Quick Buy button, a Counters button next to it, and marks on the shop's own item cards: the enemy count, the icons of the heroes the item counters and a coloured frame from four enemies on. The reasons appear in the game's own item description when you hover a card. Click an item in the list to see it in the shop, in your build if it's there, else on its category page. The list also reacts to what the enemies have bought and to the health and resists on the game's own scoreboard, as far as the HUD shows them: a gun build brings bullet defence, high bullet resist brings the items that lower it. Two buttons switch the order and between all, offensive and defensive items. Counters to an effect that an ability upgrade adds (Lady Geist's silence comes with her ult's second upgrade) wait until the enemy has bought that upgrade, read from the pips on the top bar. "Biggest threat" puts counters to an enemy who is far ahead of their team (kills, souls) first, and frames that enemy red. In Street Brawl, where there is no shop, the three items of the draft get marks instead: how many enemies each answers and why, or that it fits your build, and a ring on the best one. The winter event items are included. Technical notes (in German): `docs/findings.md`.

## Install

1. Download `counterlens-v….zip` from the [latest release](https://github.com/evilion/CounterLens/releases/latest).
2. Close Deadlock and add the zip as a local mod in [Deadlock Mod Manager](https://github.com/deadlock-mod-manager/deadlock-mod-manager). Keep only one CounterLens version active.
3. Start the game and open the shop during a match. The list is under Quick Buy.

Open the scoreboard now and then: the mod takes the enemies' health and resists from there.

**Your own lists (optional):** download `CounterLens-editor.html` from the same release and open it in a browser. It works offline. Change the lists, click "Save mod" and install the saved zip instead of the original.

After a Deadlock patch the mod may need a new version. If the game has problems, switch CounterLens off first.

## Build it yourself (Linux)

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

## Your own picks

`counterlens update` also builds `dist/mod/counterlens-editor.html`: one offline page with the suggested list for every hero. Change how strongly an item counts, hide it or add others, then save the finished mod as a zip for your mod manager. Players need nothing else, no Python and no Go.

Picks can be saved as JSON and only hold what differs from the suggestions, so everything else still gets new data after a patch:

```json
{"format": "counterlens-picks", "version": 1, "heroes": {"hero_atlas": {"upgrade_healbane": "strong"}, "*": {"upgrade_toxic_bullets": "off"}}}
```

Levels are `strong`, `normal`, `weak` and `off`; `*` means every hero. If `pipeline/data/my-picks.json` exists, `counterlens update` builds it into the copy it installs (`dist/own/`), never into the files to share (`dist/mod/`).

## Where the counters come from

| Source | What | Weight |
|---|---|---|
| valve | Items whose tooltip lists the enemy's movement/flying abilities (Slowing Hex, Capacitor, Vortex Web, Phantom Strike), read from the game files | 1.0 (+0.25 per extra affected ability) |
| rules | What an item does (`pipeline/data/categories.json`) against what a hero threatens, read from the ability values in the game files. Counts by how much the hero stands out from the others | up to 1.0 |
| guide | Optional, local only: items your counter guides list for the hero (less further down an ordered list) | up to 0.8 |
| stats | Win-rate lift of an item when the hero is on the enemy team ([deadlock-api](https://deadlock-api.com)), shrunk for small samples | up to 0.5 |

Optional: counter guides you keep locally in `pipeline/data/guides/*.json` (`{"ordered": false, "heroes": {"Abrams": ["Healbane"]}}`) become a fourth source. For heroes a guide covers, items that only the rules or the statistics suggest then count half and need a clear score. No guides are included here, because they belong to their authors. `counterlens compare` measures the rules against them.

Corrections for everyone go in `pipeline/data/overrides.json`, never in the generated `counterlens_data.js`.

**Known weakness:** win-rate differences are confounded (who buys the item, when, and whether they're already winning). That's why statistics only adjust items that already have a counter role, and get the lowest weight.

## Credits

Win-rate statistics come from the [Deadlock API](https://deadlock-api.com), an open and free community resource for Deadlock data. CounterLens contains only results calculated from them, and only downloads them when a new version is built, never during a game. If you find the data useful, you can [support the project on Patreon](https://www.patreon.com/c/manuelhexe). CounterLens is not affiliated with the Deadlock API.

## Licence

The code, tests, tools, docs and item roles in this repository are under the [MIT licence](LICENSE). It doesn't cover third-party content:

- **Valve:** Deadlock, its hero, item and ability names, its artwork (the built editor contains item and hero icons), and the layout file `citadel_hud_top_bar_team.xml`, which this mod extends. All of it belongs to Valve; see the disclaimer below.
- **[deadlock-api.com](https://deadlock-api.com):** the win-rate statistics `counterlens update` downloads. They aren't stored here, and the service states no separate licence for its data.

## Disclaimer

CounterLens is an unofficial, free fan project. It is not affiliated with, endorsed, sponsored or approved by Valve Corporation. Valve, Deadlock, Steam and all related names, logos and artwork are trademarks or registered trademarks and property of Valve Corporation.

Valve has no official statement on HUD mods. This mod only shows information based on what the HUD already displays and never plays for you, but you use it at your own risk. A Deadlock update can break it at any time.
