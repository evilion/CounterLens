import json
from pathlib import Path

import pytest

from counterlens import config, generate, guides, mechanics, overrides, pipeline, rules, scoring, stats, vdata_extract
from counterlens.stats import ItemWR

FIX = Path(__file__).parent / "fixtures"
S = config.Scoring()


@pytest.fixture()
def gamedata():
    return json.loads((FIX / "gamedata.json").read_text())


# --- vdata helpers ------------------------------------------------------------------------------

def test_murmur2_matches_deadlock_api_item_id():
    assert vdata_extract.murmur2(b"upgrade_containment") == 1813726886


@pytest.mark.parametrize("v,exp", [(True, True), ("true", True), ("True", True), (1, True), ("1", True),
                                   (False, False), (0, False), ("false", False), (None, False)])
def test_truthy(v, exp):
    assert vdata_extract.truthy(v) is exp


def test_resolve_bases_child_wins():
    t = {"base": {"a": 1, "b": 1}, "child": {"_base": "base", "b": 2}, "x": "not a dict"}
    r = vdata_extract.resolve_bases(t)
    assert r["child"] == {"_base": "base", "a": 1, "b": 2}
    assert "x" not in r


def test_build_gamedata_filters():
    abilities = {
        "a_dash": {"m_AbilityBehaviorsBits": "CITADEL_ABILITY_BEHAVIOR_MOVEMENT | CITADEL_ABILITY_BEHAVIOR_FLYING"},
        "a_shot": {"m_AbilityBehaviorsBits": "CITADEL_ABILITY_BEHAVIOR_PROJECTILE", "m_bTooltipShowAsMovementAbility": "true"},
        "zip": {"m_AbilityBehaviorsBits": "CITADEL_ABILITY_BEHAVIOR_MOVEMENT"},
        "upgrade_ok": {"m_eAbilityType": "EAbilityType_Item", "m_iItemTier": "EModTier_2",
                       "m_eItemSlotType": "EItemSlotType_Tech", "m_bTooltipShowEnemyMovementAbilities": True},
        "upgrade_off": {"m_eAbilityType": "EAbilityType_Item", "m_iItemTier": "EModTier_1",
                        "m_eItemSlotType": "EItemSlotType_Tech", "m_bDisabled": 1},
        "upgrade_t5": {"m_eAbilityType": "EAbilityType_Item", "m_iItemTier": "EModTier_5", "m_eItemSlotType": "EItemSlotType_Armor"},
        "upgrade_brawl": {"m_eAbilityType": "EAbilityType_Item", "m_iItemTier": "EModTier_5", "m_eItemSlotType": "EItemSlotType_Tech",
                          "m_bDisabled": True, "m_eAbilityRequirements": "ERequirementStreetBrawl"},   # disabled, but drafted in Street Brawl
        "upgrade_snow": {"m_eAbilityType": "EAbilityType_Item", "m_iItemTier": "EModTier_2", "m_eItemSlotType": "EItemSlotType_Tech",
                         "m_eChristmasBrokerTier": "EModTier_2"},   # winter event item: tier 2, but never in the shop
        "upgrade_snow_gift": {"m_eAbilityType": "EAbilityType_Item", "m_iItemTier": "EModTier_1", "m_eItemSlotType": "EItemSlotType_Tech",
                              "m_strAbilityImage": "panorama:\"file://{images}/items/seasonal/christmas/snow.psd\""},   # what Snow hands out
    }
    heroes = {
        "hero_base": {"m_mapBoundAbilities": {"ESlot_Ability_ZipLineBoost": "zip"}},
        "hero_x": {"_base": "hero_base", "m_HeroID": 9, "m_eHeroDevelopmentState": "EHeroDevState_Release",
                   "m_mapBoundAbilities": {"ESlot_Signature_1": "a_dash", "ESlot_Signature_2": "a_shot", "ESlot_Ability_ZipLineBoost": "zip"}},
        "hero_dev": {"m_eHeroDevelopmentState": "EHeroDevState_DebugOnly"},
    }
    langs = {"english": {"hero_x": "X", "upgrade_ok": "Ok", "upgrade_off": "Off", "upgrade_t5": "Five", "upgrade_brawl": "Brawl", "upgrade_snow": "Snow", "upgrade_snow_gift": "Gift", "a_dash": "Dash"},
             "german": {"upgrade_ok": "Gut"}}
    g = vdata_extract.build_gamedata(abilities, heroes, {"m_nItemPricePerTier": [0, 800, 1600, 3200, 6400, 9999]}, langs, 7)
    assert list(g["heroes"]) == ["hero_x"]
    ab = g["heroes"]["hero_x"]["abilities"]
    assert [a["key"] for a in ab] == ["a_dash", "a_shot"]          # zipline slot excluded
    assert ab[0]["movement"] and ab[0]["flying"] and ab[1]["movement"] and not ab[1]["flying"]
    assert set(g["items"]) == {"upgrade_ok", "upgrade_t5", "upgrade_brawl", "upgrade_snow"}
    assert g["items"]["upgrade_snow"]["brawl"] and not g["items"]["upgrade_snow"]["shop"]
    assert g["items"]["upgrade_brawl"]["brawl"] and not g["items"]["upgrade_brawl"]["shop"] and not g["items"]["upgrade_ok"]["brawl"]
    assert g["items"]["upgrade_ok"]["name"] == {"en": "Ok", "de": "Gut"}
    assert g["items"]["upgrade_ok"]["cost"] == 1600 and g["items"]["upgrade_ok"]["counters_movement"]
    assert g["items"]["upgrade_t5"]["shop"] is False


# --- mechanics ----------------------------------------------------------------------------------

def test_valve_counters(gamedata):
    v = mechanics.valve_counters(gamedata)
    got = {(e.hero, e.item, e.kind): e.abilities for e in v}
    assert got[("hero_lash", "upgrade_containment", "movement")] == ["a_grapple"]
    assert got[("hero_hornet", "upgrade_containment", "movement")] == ["a_flight", "a_leap"]
    assert got[("hero_hornet", "upgrade_phantom_strike", "flying")] == ["a_flight"]
    assert not any(e.item == "upgrade_legend" for e in v)        # not a shop item
    assert not any(e.hero == "hero_frank" for e in v)


# --- guides -------------------------------------------------------------------------------------

def test_guides_are_optional(gamedata, tmp_path):
    assert guides.load_guides(tmp_path / "guides", tmp_path / "aliases.json", gamedata).entries == []


def test_guides_resolve(gamedata):
    r = guides.load_guides(FIX / "data/guides", FIX / "data/aliases.json", gamedata)
    e = {(x.hero, x.item): x for x in r.entries}
    assert e[("hero_frank", "upgrade_healbane")].group and e[("hero_frank", "upgrade_healbane")].rank == 0
    assert e[("hero_frank", "upgrade_toxic")].group
    assert e[("hero_frank", "upgrade_metal")].rank == 1 and not e[("hero_frank", "upgrade_metal")].group
    assert e[("hero_lash", "upgrade_metal")].rank == 0              # via rename
    assert r.unknown_heroes == ["g_ordered: Nobody"]
    assert r.ignored == ["g_ordered: Victor / Silence Glyph"]


# --- scoring ------------------------------------------------------------------------------------

def test_shrink():
    assert scoring.shrink(0.1, 500, 500) == pytest.approx(0.05)
    assert scoring.shrink(0.1, 0, 500) == 0.0
    assert scoring.shrink(0.1, 10**9, 500) == pytest.approx(0.1, rel=1e-5)


def test_stats_lifts_remove_enemy_hero_effect():
    base = {1: ItemWR(500, 1000), 2: ItemWR(500, 1000)}
    # enemy hero 7 is strong: every item loses 10 points, item 1 loses less -> relative counter
    enemy = {(7, 1): ItemWR(450, 1000), (7, 2): ItemWR(350, 1000)}
    s = config.Scoring(shrink_k=0, min_matches=1)
    l = scoring.stats_lifts(base, enemy, 7, {1: "a", 2: "b"}, s)
    assert l["a"][0] == pytest.approx(0.05) and l["b"][0] == pytest.approx(-0.05)


def test_stats_lifts_min_matches():
    s = config.Scoring(min_matches=100)
    l = scoring.stats_lifts({1: ItemWR(5, 10)}, {(7, 1): ItemWR(9, 10)}, 7, {1: "a"}, s)
    assert l == {}


def test_combine(gamedata):
    cats = json.loads((FIX / "data/categories.json").read_text())
    v = mechanics.valve_counters(gamedata)
    lifts = {"hero_frank": {"upgrade_healbane": (0.06, 1000), "upgrade_metal": (0.005, 1000)}}
    rule = [rules.RuleEntry("hero_frank", "upgrade_healbane", 0.7, "anti_heal", ["a_heal"])]
    c = scoring.combine(gamedata, v, lifts, cats, config.Scoring(), rule)
    hornet_hex = c["hero_hornet"]["upgrade_containment"]
    assert hornet_hex.w == pytest.approx(1.25)                   # 2 movement abilities
    assert hornet_hex.why["en"] == "Stops movement abilities"
    hb = c["hero_frank"]["upgrade_healbane"]
    assert hb.src == {"rules", "stats"} and hb.detail["rules"] == pytest.approx(0.7)
    assert hb.detail["stats"] == pytest.approx(0.5)              # 0.06 >= lift_ref -> saturated
    assert hb.why == {"en": "Anti-heal", "de": "Anti-Heilung"}
    assert "upgrade_metal" not in c["hero_frank"]                # below threshold


# --- overrides ----------------------------------------------------------------------------------

def test_overrides(gamedata, tmp_path):
    counters = {"hero_lash": {"upgrade_containment": scoring.Counter("hero_lash", "upgrade_containment", 1.0, {"valve"})},
                "hero_frank": {}}
    p = tmp_path / "o.json"
    p.write_text(json.dumps({"overrides": [
        {"op": "remove", "hero": "hero_lash", "item": "upgrade_containment", "comment": "t"},
        {"op": "add", "hero": "hero_frank", "item": "upgrade_healbane", "w": 0.7, "why": {"en": "x"}, "comment": "t"},
        {"op": "reweight", "hero": "hero_frank", "item": "upgrade_healbane", "w": 0.9, "comment": "t"},
        {"op": "relabel", "hero": "hero_frank", "item": "upgrade_metal", "why": {"en": "y"}, "comment": "t"},
    ]}))
    warn = overrides.apply(counters, overrides.load(p), gamedata)
    assert counters["hero_lash"] == {}
    assert counters["hero_frank"]["upgrade_healbane"].w == 0.9
    assert counters["hero_frank"]["upgrade_healbane"].src == {"manual"}
    assert warn == ["relabel: hero_frank/upgrade_metal not present"]


def test_overrides_need_comment(tmp_path):
    p = tmp_path / "o.json"
    p.write_text(json.dumps({"overrides": [{"op": "add", "hero": "hero_lash", "item": "x"}]}))
    with pytest.raises(overrides.OverrideError):
        overrides.load(p)


# --- stats window -------------------------------------------------------------------------------

def test_window_start():
    from datetime import datetime, timedelta, timezone
    now = datetime(2026, 12, 10, tzinfo=timezone.utc)
    s = config.Scoring(min_days=7, max_days=30)
    assert stats.window_start(now - timedelta(days=2), now, s) == int((now - timedelta(days=7)).timestamp())
    assert stats.window_start(now - timedelta(days=12), now, s) == int((now - timedelta(days=12)).timestamp())
    assert stats.window_start(now - timedelta(days=90), now, s) == int((now - timedelta(days=30)).timestamp())
    assert stats.window_start(None, now, s) == int((now - timedelta(days=7)).timestamp())


# --- end to end + snapshot ----------------------------------------------------------------------

def test_update_offline_snapshot(gamedata, tmp_path):
    out = tmp_path / "counterlens_data.js"
    stats_data = json.loads((FIX / "stats.json").read_text())
    res = pipeline.run(gamedata, FIX / "data", out, stats_data, generated="2026-01-01T00:00:00+00:00")
    text = out.read_text()
    golden = FIX / "counterlens_data.golden.js"
    if not golden.exists():  # first run writes the golden file; review it, then commit
        golden.write_text(text)
    assert text == golden.read_text()
    assert res.stats_used
    payload = json.loads(text[text.index("{"): text.rstrip().rindex(";")])
    assert payload["heroIds"]["31"] == "hero_lash"
    frank = [e["item"] for e in payload["counters"]["hero_frank"]]
    assert frank[0] == "upgrade_healbane"                        # from the statistics
    assert "upgrade_refresher" not in frank                      # generic item ignored by stats
    assert payload["abilities"]["a_grapple"] == {"en": "Grapple"}


def test_localization_strips_gender_marker():
    from counterlens.localization import parse

    assert parse('"hero_artist:n" "#|f|#Violet"\n"x" "#1 Fan"') == {"hero_artist": "Violet", "x": "#1 Fan"}


def test_every_entry_gets_a_reason(gamedata, tmp_path):
    c = scoring.Counter("hero_lash", "upgrade_metal", w=0.6, src={"stats"})
    out = tmp_path / "o.js"
    generate.write(out, gamedata, {"hero_lash": {"upgrade_metal": c}}, {}, None)
    assert "Counter item" in out.read_text(encoding="utf-8")
