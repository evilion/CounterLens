# Findings — Phase 0

Stand: 2026-12-10, Spiel-Build **6899** (`steam.inf`: ClientVersion=6899, SourceRevision 11312395, VersionDate Dec 06 2026).
Legende: ✅ am Datenbestand bestätigt · ⚠ offen, muss im Spiel geprüft werden.

## Umgebung (Abweichung vom ursprünglichen Plan)

- Deadlock läuft **unter Linux via Proton**: `~/.local/share/Steam/steamapps/common/Deadlock/`.
  → Tools werden als Python-Subcommands gebaut (`counterlens doctor|decompile|compile|pack|install|check`), nicht als PowerShell. *(Nutzerentscheidung 2026-12-10)*
- **Deadlock Mod Manager (Flatpak)** verwaltet `gameinfo.gi`; es steht bereits ein generischer Eintrag `Game citadel/addons` drin.
  Geladen werden nur Dateien `addons/pakNN_dir.vpk` (keine Unterordner). Niedrigere Nummer = höhere Priorität.
  → Install-Strategie: VPK über DMM „Add Local Mod" oder als freies `pakNN_dir.vpk` in `addons/`. `gameinfo.gi` nur anfassen, wenn der `citadel/addons`-Eintrag fehlt (Datei ist CRLF → binär patchen).
  ⚠ Ein Eintrag in `addons/`, den DMM nicht in `.dmm.json` trackt, gilt bei DMM als „orphan" – Zusammenspiel prüfen.
- Source2Viewer-CLI 21.2 (Linux x64) installiert unter `~/.local/opt/source2viewer/`. Dekompilieren und `--vpk_create` funktionieren ohne Valve-Tools.
- Installierte Mods: **QOL Lock** (GameBanana 650634, aktiv, `pak01_dir.vpk`), 690233 (deaktiviert, nur `popup_settings`).

## 0.3 / 0.5 Host-Layout ✅ (Probe-Lauf 2026-12-10)

QOL Lock überschreibt u. a. `citadel_hud_hero_shop`, `hud`, `citadel_hud_top_bar`, `citadel_hud_top_bar_player`, `hud_quickbuy`.
**Der ursprünglich geplante Favorit `citadel_hud_hero_shop.xml` würde also mit QOL Lock kollidieren** (nur eine Kopie pro Pfad lädt).

**Gewählt: `panorama/layout/citadel_hud_top_bar_team.xml`** — ✅ im Spiel bestätigt: unser `.vxml_c` lädt, das Script läuft in beiden Instanzen, keine Fehler, QOL Lock bootet normal daneben.
- Wird von QOL Lock **nicht** überschrieben; Datei ist winzig → einfacher Drift-Check.
- `citadel_hud_top_bar.xml` instanziiert sie zweimal: `#TeamFriendly` (`team="2"`) und `#TeamEnemy` (`team="3"`). Das Attribut `team` ist zur Laufzeit nicht lesbar (`GetAttributeString` → leer).
- ✅ **Die IDs sind irreführend: sie stehen für feste Teams, nicht für Freund/Feind.** Im Hideout lag die Karte mit `LocalPlayer` in `#TeamFriendly`, im Bot-Match (als Priest/Venator) in `#TeamEnemy`.
  → Regel: **Gegner = Karten im Team-Panel, das keine Karte mit Klasse `LocalPlayer` enthält.** Damit ist der zweite Test „anderes Team" unnötig.
  → Laufzeitlogik läuft nur in einer Instanz (`#TeamEnemy`) und holt beide Panels über den Parent (`#TeamsContainer`).
- HUD-Root: `#CitadelHudRoot`. Shop `#CitadelHudHeroShop` von dort per `FindChildTraverse` erreichbar ✅.
- Shop offen: `#CitadelHudHeroShop.visible === true` **und** Klasse `gShopOpen` am Shop-Panel (nicht am Root). Beim Laden kurz `gShopOpen` ohne `visible` → `visible` ist das verlässliche Signal.
- Die Panels haben direkt nach dem Laden noch Größe 0 und Position 3.4e38 (Layout noch nicht berechnet) → erst ab dem ersten Tick mit Größe > 0 messen.

## 0.4 Gegnererkennung ✅

- Spielerkarten: `#PlayersContainer > CitadelHudTopBarPlayer#TopBarPlayer<N>` (6 pro Team; `N` ist eine globale Slotnummer, nicht 0–5).
- **Held: `#HeroBadge` (`CitadelHeroBadge`) hat die Eigenschaft `.heroid` = numerische `m_HeroID` aus `heroes.vdata`** (= deadlock-api-ID). `0` = noch nicht gewählt/geladen. Sprachunabhängig.
  Beispiel: LocalPlayer `heroid 65` ↔ Shop-Klasse `hero_priest` ↔ `heroes.vdata hero_priest m_HeroID 65` ✅.
- Klassen auf der Karte: `LocalPlayer` (eigene Karte), `Dead` (tot), `Empty` (auf **allen** Karten gesetzt, Bedeutung unklar → ignorieren). Keine `hero_*`-Klassen auf den Karten.
- Eigener Held zusätzlich: Klasse `hero_<name>` am `#CitadelHudHeroShop` ✅ (aktualisiert sich beim Heldenwechsel).
- Kein `Game`/`Players`/`GameUI` im Kontext (`typeof` → `undefined`) ✅ wie erwartet.
- Panel-API vorhanden u. a.: `BHasClass`, `SetHasClass`, `FindChildrenWithClassTraverse`, `FindChildTraverse`, `BLoadLayoutSnippet`, `SetDialogVariable*`, `SetPanelEvent`; `$`: `CreatePanel`, `CreatePanelWithProperties`, `Schedule`, `CancelScheduled`, `Localize`, `CanLocalize`, `Language`, `BImageFileExists`, `RegisterForUnhandledEvent`, `Msg`. (`$.AsyncWebRequest` existiert – wird laut Regeln **nicht** benutzt.)
- Dynamisch erzeugte Labels mit Inline-Styles werden angezeigt (pinke Marker sichtbar) ✅.

## 0.6 Valve-Counter-Flags ✅ (Daten) / ⚠ (Tooltip-Abgleich)

Nicht `BehaviourBits` allein – Valve markiert die Items explizit:

| Item-Feld | Items (Build 6899) | Gekonterte Fähigkeiten |
|---|---|---|
| `m_bTooltipShowEnemyMovementAbilities = true` | `upgrade_containment` (Slowing Hex), `upgrade_capacitor`, `upgrade_aoe_root` (Vortex Web); außerdem Heldenfähigkeiten `citadel_ability_psychic_lift`, `ability_werewolf_netshot` | `m_AbilityBehaviorsBits` enthält `CITADEL_ABILITY_BEHAVIOR_MOVEMENT` **oder** `m_bTooltipShowAsMovementAbility = true` |
| `m_bTooltipShowEnemyFlyingAbilities = true` | `upgrade_phantom_strike`; `ability_werewolf_netshot` | `CITADEL_ABILITY_BEHAVIOR_FLYING` |

Mechanik dahinter: diese Items setzen `MODIFIER_STATE_SILENCE_MOVEMENT_ABILITES` (Tippfehler Valves), Fähigkeiten listen ihn in `m_bitsInterruptingStates`.
→ `rules.json` kann **aus den Daten abgeleitet** werden (neue Valve-Items werden automatisch erkannt); Hand-Regeln nur noch als Ergänzung.

Filter:
- Helden: `m_eHeroDevelopmentState == "EHeroDevState_Release"` und nicht `m_bDisabled` (44 spielbare Helden in Build 6899, `hero_targetdummy` = DebugOnly).
- Fähigkeiten: nur Slots `ESlot_Signature_1..4` aus `m_mapBoundAbilities` (sonst zählt `citadel_ability_zipline_boost` bei allen Helden).

Bewegungsfähigkeiten (Build 6899): Astro Bounce Pad, Atlas Charge + Leap, Dynamo Void Sphere, Hornet Leap (+Flying), Inferno Flame Dash, Kelvin Ice Path, Lash Grapple, Mirage Tornado, Nano Dash/Catform/Shadow Pulse, Orion Power Jump (+Flying), Shiv Dash + Killing Blow, Tengu Airlift (+Flying), Wraith Project Mind, Yamato Flying Strike, Viper Snake Dash, Vampirebat Blink, Punkgoat Flip, Familiar Attach, Fencer Throwblade/Lunge/Ult, Werewolf Kickflip, Deadpack Rocketeer (+Flying), plus `TooltipShowAsMovement`: Synth Plasma Flux, Magician Clone Turret, Drifter Shadow Mark, Baba Bench Run, Chessmaster Knight Buff.
✅ **Capacitor-Tooltip (Screenshot 2026-12-10, eigener Held Shiv)**: „Movement abilities disabled" zeigt Vyper, Kelvin, Yamato, Werewolf mit je einem Fähigkeits-Icon. Daten erwarten genau diese Fähigkeiten: `ability_viper_snakedash`, `ability_icepath`, `citadel_ability_flying_strike`, `ability_werewolf_kickflip` → 4/4 Treffer. Infernus (Flame Dash) war im Match, steht aber nicht im Tooltip → er war Teamkamerad, passt.
Valve zeigt dort **nur Gegner** und pro Held jede betroffene Fähigkeit als eigenes Icon.
⚠ Noch offen: Phantom Strike (Flying) gegen Orion/Tengu/Hornet/Deadpack – nur wenn einer davon mal Gegner ist.

## 0.7 Item-Interna ✅

- Quelle: `scripts/abilities.vdata_c` (276 Items, `m_eAbilityType = EAbilityType_Item`), `scripts/heroes.vdata_c`, `scripts/generic_data.vdata_c`.
- Items: `m_iItemTier` (`EModTier_1..5`), `m_eItemSlotType` (`EItemSlotType_WeaponMod|Tech|Armor`), Icon `m_strAbilityImage` / `m_strShopIconLarge` als `file://{images}/….psd` (direkt in Panorama nutzbar).
- Preis pro Tier: `generic_data.m_nItemPricePerTier = [0, 800, 1600, 3200, 6400, 9999]`.
- Helden-Icons: `m_strIconImageSmall` = `file://{images}/heroes/<name>_sm.psd`.
- Namen: lose Dateien `game/citadel/resource/localization/citadel_gc_mod_names/*_{english,german}.txt` (Schlüssel = interner Name, z. B. `upgrade_containment` → „Fluch der Langsamkeit"), Helden in `citadel_gc_hero_names`.
  → Zur Laufzeit idealerweise `$.Localize("#upgrade_containment")` = Spielsprache automatisch; gebackene Namen nur als Fallback. ⚠ Token-Format prüfen.
- API-IDs: deadlock-api `item_id` (z. B. Slowing Hex = 1813726886) ↔ `class_name` über `/v1/assets/items`.
- Bekannte Codenamen: Slowing Hex = `upgrade_containment`, Vortex Web = `upgrade_aoe_root`, Capacitor = `upgrade_capacitor`, Phantom Strike = `upgrade_phantom_strike`.

## 0.8 deadlock-api ✅

- `GET /v1/analytics/item-stats` hat `bucket=enemy_hero` → **ein einziger Call** liefert Winrates pro (Item, Gegnerheld) (Test: 7 Tage, `min_matches=200` → 6864 Zeilen, 1.8 MB, 7 s). Plus 1 Baseline-Call ohne Bucket. Statt ~45 Requests/Build nur 2.
- Felder: `item_id, bucket, wins, losses, matches, players, avg_buy_time_s, avg_buy_time_relative, sold, …`.
- Nützliche Filter: `min_unix_timestamp` (Default 30 Tage), `min_average_badge` (0–116), `game_mode=normal`, `min_matches` (Default 20), `min_bought_at_s`/`max_bought_at_s` (hilft gegen Kaufzeitpunkt-Konfundierung), `hero_ids`.
- `BehaviourBits` liefert die API nicht nötig – lokale vdata-Extraktion ist schnell (Parse beider Dateien < 1 s).

## 0.9 Skalierung ✅ (3440×1440)

- `actualuiscale` = **1.333** (= 1440/1080): Panorama skaliert über die Höhe, Referenz 1080 ✅. Logische Fläche 2580×1080.
- Alle Werte unten in **Bildschirmpixeln** (`actuallayout*`, `actual*offset` relativ zum Parent):
  - `#CitadelHudHeroShop`: 3440×1440 bei 0,0 (Vollbild-Overlay).
  - `#Shop`: x = 586, Breite 2267 → rechte Kante bei 2853.
  - `#MainPanel` (Item-Liste): 1600×1280, x = 667 in `#Shop` → absolut 1253–2853, y = 27.
  - `#NavPanel` (Held, Seelen, letzte Käufe): x = 0 in `#Shop`, 1000 breit (überlappt den Bereich links von MainPanel).
  - `#CitadelHudQuickbuy`: x = 0, y = 27; bei offenem Shop 1067×1360 Layout, Inhalt **633×1080**; geschlossen 640 breit, Inhalt 640×187.
- **Freie Flächen bei offenem Shop:** links 0–586 px, aber Quick Buy belegt dort 633 px Breite × 1080 px Höhe → links bleiben unten nur ~330 px Höhe.
  **Rechts 2853–3440 = 587 px (≈ 440 CSS-px) × volle Höhe frei.** ✅ Screenshot bestätigt: rechts vom Shop nur dunkler Hintergrund (oben rechts FPS-Zähler, unten rechts Match-ID/Server-CPU – Leiste dort ~40 px Abstand halten).
  → ~~Leiste auf Ultrawide rechts~~ überholt seit 2026-12-17: unter Quick Buy.

## Sprache ✅

`$.Language()` → `english` (Spielsprache). `$.Localize("#upgrade_containment")` → „Slowing Hex", `#hero_lash` → „Lash", `#citadel_ability_lash` → „Grapple".
→ Item-, Helden- und Fähigkeitsnamen **nicht** backen, sondern zur Laufzeit lokalisieren (Schlüssel = interner Name mit `#`). Eigene Texte DE/EN nach `$.Language()`.

## Phase 3 Vorab: Kompilieren ✅ (Recherche) / ⚠ (Ingame)

- Valve liefert **keine** `.vjs_c` mit (UI-Logik ist C++). Ein eigenes Script braucht also zwingend ein überschriebenes Layout (`.vxml_c`).
- `.vjs_c`: Vorlage-Resource kopieren, DATA-Block = Quelltext, `SrMa` entfernen (Ansatz `samelliottdlt/deadlock-mods`) → leicht in Python.
- `.vcss_c`: DATA = `u32 crc32(src) | u16 0 | src`.
- `.vxml_c`: DATA ist binäres KV3 → `cravvnn/modlock` (Go, MIT) kompiliert XML **und** JS ohne Valve-Tools.
  ✅ Umgesetzt (2026-12-10): `tools/plc` (Go-Wrapper um die modlock-Bibliothek, Klon in `~/.local/src/modlock` @ 9ab96b1, Go 1.27.5 via brew) → `bin/plc`.
  ✅ Round-Trip: Valves `citadel_hud_top_bar_team.xml` kompiliert → mit Source2Viewer dekompiliert → identisch zur Valve-Datei.
  ✅ Unser `.vjs_c` hat dasselbe Format wie die funktionierenden QOL-Lock-Scripts (PanoramaScript v4, Header 12, Blöcke RED2+DATA).
  ✅ Script-Include-Form wie bei QOL Lock: `<scripts><include src="s2r://panorama/scripts/<name>.vjs_c" /></scripts>`.
  ⚠ Dass das Spiel unser `.vxml_c` lädt, ist erst mit dem Probe-Test bestätigt.
- VPK packen: `Source2Viewer-CLI -i <root> --vpk_create <x>_dir.vpk` + `--vpk_verify` ✅.
- Deadlock selbst enthält `game/bin/win64/resourcecompiler.dll` (kein Exe) – nicht weiterverfolgt.

## Phase 1 — Pipeline-Befunde (2026-12-10)

- ✅ **Item-ID = MurmurHash2(class_name, Seed 0x31415926)** – identisch mit deadlock-api `item_id`. Kein Assets-API-Call nötig.
- ✅ Helden-ID = `m_HeroID` = `CitadelHeroBadge.heroid` = deadlock-api `bucket` bei `bucket=enemy_hero`.
- Lokalisierung: Heldennamen haben Suffix `:n` (`"hero_priest:n" "Venator"`), Fähigkeitsnamen in `citadel_heroes`, Itemnamen in `citadel_gc_mod_names`.
- Booleans in vdata kommen als `true`, `True`, `1` oder `"true"` → `truthy()`.
- Tier 5 = Preis 9999 (Platzhalter), nicht im normalen Shop → `shop: false`, nicht in Konterlisten. 156 Shop-Items, 44 Helden.
- Statistik (Fenster 03.–10.12.2026, `game_mode=normal`): Lifts sind klein (σ ≈ 0.56 Pp., Max ≈ 3.2 Pp.). Echte Signale stimmen mit den Guides überein (Metal Skin vs Haze +3.2 Pp., Inhibitor/Spellbreaker/Cursed Relic vs Lady Geist, Decay vs Mo & Krill). Generische Spätspiel-Items (Refresher, Diviner's Kevlar, Colossus) liegen ebenfalls oben → Konfundierung durch Spielstärke/Spielverlauf. Deshalb Statistik nur für Items mit Konter-Rolle.
- Guides sind lokal und optional, nicht im Repository. `counterlens_data.js` enthält sie in verarbeiteter Form und wird deshalb auch nicht eingecheckt. Nutzungsbedingungen von deadlockitembuilder.com (Stand 23.11.2026): Inhalte „may not be copied or reused without permission“.

## Spiel-Update 6899 → 6905 (2026-12-10, Weihnachts-Event)

- ✅ **Warum `gameinfo.gi` bei jedem Update „kaputt" ist:** Steam patcht per Delta und erwartet Valves Original. Die von DMM geänderte Datei → `update canceled : … (Read Failed) (Corrupt game files) …gameinfo.gi` → „Files Corrupt" → Prüfung → Stock-`gameinfo.gi` neu geladen (ohne `citadel/addons`, alle Mods aus). Kein Plattenfehler (Kernel-Log sauber). Gleiches Muster am 2026-11-18.
  → Phase 4: nach jedem Update den `addons`-Eintrag neu setzen (DMM: einen Mod aus-/einschalten) – erst **nach** dem Layout-Drift-Check.
- ✅ Unser Host-Layout `citadel_hud_top_bar_team` unverändert. Pipeline lief ohne Anpassung (gleiche Helden/Items/Fähigkeiten).
- Valve änderte u. a. `hud`, `citadel_hud_top_bar_player` (neues Panel `mod_christmas_broker` / `ModPurchasedPanelChristmasBroker`), `hud_escape_menu`, `hud_hero_testing`, `citadel_db_page_profile` und 8 Stylesheets – alle von QOL Lock überschrieben → QOL-Lock-Version vom Stand vor dem Patch fehlt das neue Panel (Absturzrisiko wie 2026-11-26).

## Phase 2 — Laufzeit (2026-12-17, Build 6913)

- ✅ 1920×1080: uiscale 1, `#MainPanel` 1200×960 bei x≈709; rechts vom Shop nur ~100 px frei. Frei unter Quick Buy: x 93–630, y 120–590 (darunter Heldenwerte).
- ✅ `#CitadelHudQuickbuy` trägt `gQuickbuyShopShowQueue`, wenn die Quick-Buy-Liste offen ist (Valve-CSS `hud_quickbuy`).
- ✅ Shop offen = `#CitadelHudHeroShop` sichtbar **und** Klasse `gShopOpen`.
- ✅ Bildpfade: `s2r://panorama/images/<pfad>_psd.vtex`; alle Helden-/Item-Icons existieren im VPK.
- ✅ Deutsche Namen enthalten `#|f|#`/`#|m|#` (Genus-Marker) → Pipeline entfernt sie.
- ✅ Host-Layout in 6913 unverändert.
- ⚠ Ingame ungetestet: Panel in fremdem Layout (`#CitadelHudQuickbuy`) sichtbar/hoverbar, `CL_DATA` zwischen zwei Script-Includes geteilt, Inline-Styles `boxShadow`/`textOverflow`, Position bei 3440×1440.
- ✅ Panel in `#CitadelHudQuickbuy` wird angezeigt, Position bei 1920×1080 stimmt, `CL_DATA` ist zwischen den Includes geteilt (Screenshot 2026-12-17, Match).
- ✅ **IDs sind im HUD nicht eindeutig:** `hud_playerintents` hat ebenfalls `TeamFriendly`/`TeamEnemy`/`PlayersContainer`. Erste Version fand dadurch keine Gegner. Teams immer über `GetContextPanel().GetParent()` (= `#TeamsContainer`) holen.
- ✅ Gegnererkennung, Reihenfolge, Porträts und Tooltip im echten Match bestätigt (Screenshots 2026-12-17, 1920×1080, 6/6 Gegner).
- ⚠ Liste scrollt jetzt (`overflow: squish scroll`, 9 Zeilen sichtbar, typisch ~30 Items bei 6 Gegnern) – Mausrad/Scrollbalken ingame noch zu prüfen.
- ⚠ Knopf „Counters“ neben Quick Buy (Kind des Containers von `#QuickbuyShopSummary`) blendet die Liste ein/aus. Ist die Quick-Buy-Liste offen, schließt er sie über Valves eigenes Event `CitadelQuickbuyToggleShopQueue` (reine Anzeige, kein Kauf). Ob das Event aus JS ohne Quell-Panel geht, ist ungeprüft; zweiter Versuch mit Panel nach 0,2 s.
- ✅ Knopf, Umschalten und Scrollen laufen im Spiel (Nutzer, 2026-12-17). Umschalten war träge (Abfrage alle 0,5 s) → jetzt 0,05 s bei offenem Shop mit gemerkten Panels, Gegner weiter alle ~0,5 s.
- ✅ Sortier-Umschalter und Kopfzeile passen bei 1920×1080 (Screenshots 2026-12-17).

## Shop-Karten hervorheben (2026-12-17)

- ✅ Karten sind `CitadelShopMod.mod_view` (`citadel_shop_mod_view.xml`), ohne Item-ID. `Label.text` liefert bei `{s:…}` den aufgelösten Text (Probe-Log: `{s:gold}` → „894“), also Zuordnung über den lokalisierten Namen in `.modName`. Alle Shop-Namen sind eindeutig.
- Nicht leistbare Karten: Valve färbt die ganze Karte (`wash-color #e70023ba`, `opacity 0.5`). Damit der Rahmen seine Farbe behält, verschieben wir das bei Konter-Karten auf `#background`.
- ×2 ist pink (`#ff5fc4`, Nutzerentscheidung 2026-12-17): Blau war von Valves hellblauem Quick-Buy-Rahmen kaum zu unterscheiden. Zusätzlich ×N oben auf der Karte.
- ✅ Im Spiel bestätigt (Screenshots 2026-12-17, 3440×1440, Tab „Alle Items“): Farben und ×N stimmen mit der Liste überein; Counters aus → Karten wieder original. Liste, Knopf und Position passen auch bei 3440×1440.
- Karten-Markierung nach Tester-Feedback (2026-12-20): Rahmen und Glow erst ab ×4, darunter nur die Zahl. Ausgegraute Karten (zu teuer, deaktiviert, eingeschränkt) behalten das Aussehen des Spiels; der Rahmen liegt in der Karte und verblasst mit ihr, wie Valves Quick-Buy-Rahmen (`#Outline`). Kein Glow dort: `box-shadow` füllt auch das Innere und scheint durch den halbtransparenten Inhalt. ⚠ Ingame noch zu prüfen.

## Heldensymbole auf den Karten, Klick in der Liste (2026-12-23)

- ✅ Karte 76×114 px. Belegt: Warenkorb oben links (20 px), Stufen-Ecke oben rechts (nur Build-Seite), Name ab etwa y = 81. Das Spiel schneidet alles ab, was über den Kartenrand ragt; deshalb liegen die Symbole zwischen Bild und Name.
- ✅ Beim Hovern legt das Spiel eine Kopie der Karte darüber (`#CitadelModHoverTooltip` → `#ModView`, `ui-scale: 125%`, ohne Maus). Die Kopie bekommt dieselben Marken; die Symbole der echten Karte wachsen verdeckt mit, damit die Maus das sichtbare Symbol trifft.
- ✅ Symbole mit `hittest` und nur `onmouseover`/`onmouseout`: Links- und Rechtsklick (Kaufen, Quick Buy) erreichen die Karte.
- ✅ `box-shadow` füllt standardmäßig das Innere; `hollow` zeichnet nur außen.
- ✅ Seite wechseln: `$.DispatchEvent("CitadelSelectShopTab", "EShopTab_…")`, sonst `Activated` auf dem Reiter; Kontrolle über die Klasse am Shop (`showingFavorites`, `showingWeapon`, `showingTech`, `showingArmor`). Welcher der beiden Wege im Spiel greift, ist nicht protokolliert.
- ✅ Die Build-Seite hat erst Karten, wenn sie einmal offen war.

## Regeln aus den Spieldateien (2026-12-17)

- ✅ `abilities.vdata` reicht für Wirkungsprofile: Eigenschaften wie `StunDuration`, `HealAmount`, `SlowPercent`, `CombatBarrier`, Schaden über `m_bIsAbilityDamageProperty`/CSS `tech_damage`, Upgrades in `m_vecAbilityUpgrades`. Nicht nach „STUN“ im ganzen Eintrag suchen: 173 von 176 Fähigkeiten erwähnen es nur als eigene Unterbrechung.
- ✅ Fähigkeitstexte enthalten Schlüsselwörter (`{g:citadel_inline_attribute:'Stun'}`), nützlich, wenn keine Dauer angegeben ist (z. B. Singularity).
- `effects.py` (Bedrohungen je Held) + `rules.py` (Item-Rolle × Bedrohung). Seit 2026-12-20 Standard (`w_rules = 1`), Guides sind nicht mehr Teil der Mod. Gewichte **nicht** an die Guides anpassen, das wäre indirektes Kopieren. Messung: `counterlens compare`.
- ⚠ Ergebnis noch nicht klar besser als dieselben 10 Items für jeden Helden. Die Winrate-Statistik bestätigt weder Regeln noch Guides.
- ✅ Gegner-Items sind lesbar, siehe unten.

## Tastaturfokus im Shop (2026-12-17)

- ✅ Der Shop schließt über `oncancel="CitadelExitUpgradeShop();"` auf `CitadelHudHeroShop`, also nur, solange er den Tastaturfokus hat. Unsere Panels hängen unter `#CitadelHudQuickbuy` (neben dem Shop); ein Klick darauf nahm ihm den Fokus → Shop ließ sich nicht mehr schließen.
- Korrektur: `SetDisableFocusOnMouseDown(true)` auf allen eigenen Panels, dazu `clKeepShopFocus()` als Absicherung. ✅ Ingame bestätigt (2026-12-19).

## Gegner-Items aus der Top-Bar (2026-12-19)

- ✅ Karte → `#PlayerModsContainer` → `CitadelModsPurchasedPanel` → `#ModIconsContainer` → Spalten → `CitadelModIcon`. Kein Item-Name als Eigenschaft, aber Stil-Klassen auf `#modIconContainer`: `isWeapon`/`isArmor`/`isTech`, `isTier1`–`4` und `m_strCSSClass` aus `abilities.vdata`.
- ✅ Ingame geprüft: eigene Items (3 von 3) und 12 Items einer gegnerischen Vindicta, vom Nutzer bestätigt.
- 137 von 156 Shop-Items sind so eindeutig, 3 weitere über „kein Bild-Label in Kategorie und Stufe“. 16 nur als Gruppe (z. B. Split Shot/Titanic Magazine): dann zählt nur, was alle in der Gruppe gemeinsam haben.
- Als „?“ gezeigte Items (`#ItemHidden`, Klasse `isHidden`) werden nie ausgewertet. Mehrdeutige Klassen → Item wird ignoriert.
- `live.py`: Wirkung je Item aus Valves Eigenschaftsnamen (z. B. `BonusMeleeDamagePercent`), gewichtet nach Stufe. `counterlens.js` multipliziert sie mit den Fähigkeiten des Helden (`effects.py`). Gewichte nach Mechanik gesetzt, nicht an Guides angepasst.
- ✅ Im Match mit sechs Gegnern gelaufen (2026-12-20), ohne Fehler im Log.
- Gekaufte eigene Items (und darin verbaute) verschwinden aus der Liste: eigene Top-Bar-Karte, bei gleich aussehenden Items die Klassen `owned`/`usedAsComponent` der Shop-Karte. ⚠ Ingame noch zu prüfen, ebenso die kürzeren Begründungen.

## Nur generierte Daten, eigene Auswahl (2026-12-20)

- Breite statt Guide-Nähe als Maßstab: eine Bedrohung zählt mal dem Anteil der Helden, die weniger davon haben (`rules.standing_out`). Vorher hatten 21 von 44 Helden vollen Spirit-Wert, Spirit Resilience stand in jeder Top 8. Simulation mit 500 Teams: 3,8 Items ab ×4 (mit Guides vorher 4,5).
- Panorama hat offline keinen dauerhaften Speicher gefunden. QOL Lock speichert über eine Webseite (CitadelHTMLPanel → GitHub Pages), das schließt unsere Regel „keine Netzwerkzugriffe“ aus. Deadlock Mod Manager hat externe Plugins, laut RFC 003 noch Entwurf. → Editor als HTML-Datei, die das VPK selbst schreibt (`editor/pack.js`).
- `.vjs_c` = Kopf + RED2 (enthält CRC32 der Quelle) + DATA (Quelltext unverändert, letzter Block). VPK v2 mit MD5 von Verzeichnis, leerer Archiv-Tabelle und Gesamtdatei. ✅ Source2Viewer `--vpk_verify` ok. ⚠ Im Spiel geladen: noch zu prüfen.

## Werte der Gegner (2026-12-20)

- Top-Bar-Karte → `#PlayerStatDetails` (`citadel_hud_top_bar_player_details.xml`): `#Stat_Health .statNumberLg`, `#Stat_BulletResist` / `#Stat_SpiritResist .statNumberSm`. Sichtbar im Scoreboard. Waffen- und Spirit-Stärke stehen dort nicht als Zahl → aus den gekauften Items (≥ 70 % der Seelen für Waffe + Spirit, ab 4.800).
- ⚠ Ob die Werte für Gegner gefüllt sind und sich auch bei geschlossenem Scoreboard aktualisieren: Log-Zeilen `[CL] stats hero_x: …` prüfen. Ohne Werte zählt wie bisher nur, was die Items verraten.
- Schwellen (10–40 % Resistenz, 30 % mehr Leben als der Teamschnitt) sind gesetzt, nicht gemessen.
- ⚠ Zweiter Knopf (Alle/Offensiv/Defensiv): passt der Text neben sechs Helden-Symbole?

## Fähigkeitsstufen und Street-Brawl-Draft (2026-12-23, Build 6950)

Aus dem Test-Log (Street Brawl, `[CL] PROBE`):

- Top-Bar-Karte → `#AbilityButton1`–`4` → `#Pip1`–`3`. Ein gekauftes Upgrade hat die Klasse `upgraded`, **auch bei Gegnern**. Zahl der `upgraded`-Pips = Upgrade-Stufe 0–3. Das Freischalten einer Fähigkeit ist kein Pip. `.abilityLevelCounter` ("+") bleibt versteckt und wird nicht gebraucht.
- Nach dem Match springen alle Pips auf leer, die Heldenstufe bleibt stehen.
- `abilities.vdata` → `m_vecAbilityUpgrades[n].m_vecPropertyUpgrades`: welches Upgrade eine Eigenschaft hinzufügt. Beispiel Lady Geist, Seelentausch: Upgrade 2 = `SilenceDuration +3`. Pip 2 = „Stufe 3“, wenn man das Freischalten mitzählt.
- Pipeline: `gates` je Held und Bedrohung `[Fähigkeit, Upgrade, Anteil]`; `need` je Konter-Eintrag = Anteil, der auf ein Upgrade wartet. Gilt für jeden Eintrag, dessen Item eine Rolle hat, auch für Einträge nur aus den Guides (z. B. Reaktive Barriere gegen Lady Geist).
- Mod: Fehlt ein Upgrade, zählt dieser Anteil zu 25 %. Bleibt weniger als die Hälfte, zählt der Gegner für das Item noch gar nicht. Ohne lesbare Pips wird nichts zurückgehalten.
- ⚠ Im normalen Match noch nicht gesehen. Log-Zeilen `[CL] upgrades hero_x: 1,0,2,0` prüfen.
- Draft (`citadel_item_draft_panel.xml`): `#DraftTitle` sichtbar = Draft offen. Die Optionen sind `CitadelItemDraftOption` mit `#ItemName` (Name in der Spielsprache), `#RareIndicator`, `#EnhancedIndicator`. `#CountLabel` „CHOICE 1 OF 4“, `#ReRollCount`. Beim Neu-Würfeln nutzt das Spiel dieselben Panels mit neuen Namen.
- Die Klasse `gStreetBrawl` war am HUD-Root nie gesetzt. Erkennung daher am sichtbaren Draft. In Street Brawl gibt es keinen Shop: die Draft-Marken laufen unabhängig vom Shop-Teil.
- Die 23 Brawl-Items: `m_eAbilityRequirements = ERequirementStreetBrawl`, `m_bDisabled = true`, Stufe 5. 13 davon haben eine Rolle in `categories.json`, aus der Beschreibung. Ancient Shield, Aerial Supremacy und Timeless Emblem haben noch keinen Beschreibungstext → keine Rolle.
- ⚠ Brawl-Items erscheinen erst in Runde 4–5 und waren im ersten Test-Log nicht dabei. Unbekannte Namen loggt der Mod als `unknown '…'`.
- ⚠ Selten/Verstärkt fließt nicht in die Bewertung ein: was es genau verändert, ist nicht bekannt.
- ⚠ Eigene Ausrichtung (Waffe/Spirit) ohne genug Items: aus den Grundwerten des Helden plus 0,1 je Upgrade auf passenden Fähigkeiten. Geschätzt, nicht gemessen.

## Wer weit vorne liegt (2026-12-23)

- Top-Bar-Karte (`citadel_hud_top_bar_player.xml`): `Label.PlayerStat.kills` / `.deaths` / `.assists` (`{i:kills}`), `#SoulsValue` (`{s:gold}`, html).
- „Größte Gefahr“: Jeder Gegner bekommt 0–1, je nachdem, wie weit er vor dem Rest seines Teams liegt: Kills minus Tode (+8 = voll) und Seelen (+60 % = voll). Ohne Seelenzahl zählen die Seelen seiner Items. Ein voll gefährlicher Gegner zählt bei starken Kontern wie 5 Gegner.
- ⚠ Noch nicht im Spiel gesehen: ob die Labels auch bei geschlossenem Scoreboard gefüllt sind, und wie `SoulsValue` formatiert ist („24.1k“ oder „24,100“?). Log-Zeilen `[CL] ahead hero_x: …` prüfen.

## Winter-Event-Items und Draft-Anzeige (2026-12-24, Build 6950)

- Die 67 Winter-Items (Broker, Street-Brawl-Draft) tragen `m_eChristmasBrokerTier`; ihre Namen stehen nur in `resource/localization/citadel_christmas_items/`. Sie haben normale Stufen 1–4, sind aber nie im Shop → `brawl: true`, `shop: false`.
- Was Winter-Items ausgeben (`upgrade_white_elephant_gift`, `upgrade_six_geese_a_laying_hatched`) hat ein `seasonal/`-Bild, aber kein `m_eChristmasBrokerTier` → wird übersprungen.
- ⚠ Rollen für 32 Winter-Items aus den englischen Beschreibungen (`_comment_winter` in categories.json), ingame nicht geprüft. Furcht (Krampusnacht) zählt nicht als Betäubung.
- ⚠ Endet das Event, fehlen Datei und Items vermutlich; die Rollen laufen dann ins Leere (kein Fehler).
- Der Broker-Bildschirm nutzt dieselben Option-Panels wie der Draft, ohne sichtbaren `#DraftTitle` → Marken werden beim Schließen des Drafts versteckt (ingame gesehen: alte Marken blieben stehen).
- Die Option hat `overflow: noclip`: die Marke steht jetzt über dem Kreis (−84 px). ⚠ Beim mittleren, oberen Item noch nicht gesehen, ob sie dort mit dem Titel kollidiert.
- Der Ring des Besten war bei ×1 grau (#8d867c, 3 px) und neben Valves grauem Ring unsichtbar → eigener Goldring, 5 px mit Schein.
- „Passt zu deinem Build“ nur noch, wenn nicht alle angebotenen Items passen.

## Gründe in Valves Item-Beschreibung (2026-12-24, Build 6953)

- Auf 2560×1440 lag Valves Item-Beschreibung (`citadel_tooltip_mod_details`) über dem Text-Tooltip unserer Karten-Symbole. Die Gründe stehen jetzt als `#CounterlensReasons` in `#ModTooltipContainer`, direkt nach `#PopularityContainer`; das Item kommt aus `#ModName`.
- ⚠ Ingame nicht gesehen: ob das Panel vom HUD-Wurzelpanel aus zu finden ist (die Hover-Kopie war es), ob es pro Hover neu gebaut wird und ob `#ModTooltipContainer` nach unten mitwächst. Log: `item description found`.
- Der blaue Balken „Default against …“ unten ist Valves eigener: Autor-Zeile des Hero-Builds.
