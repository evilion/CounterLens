from counterlens import effects, rules, vdata_extract


def _ability(props, **kw):
    return {"m_mapAbilityProperties": {k: {"m_strValue": v} if not isinstance(v, dict) else v for k, v in props.items()}, **kw}


def _threats(ability, hero=None, **entry):
    return effects.hero_threats(hero or {}, {"a": ability}, [{"key": "a", **entry}])


def test_heal_counts_but_heal_reduction_does_not():
    assert _threats(_ability({"HealAmount": "40"}))["heal"].value == 0.5
    assert _threats(_ability({"HealAmpReceivePenaltyPercent": "-35", "StunDurationSelf": "2"}))["heal"].value == 0
    assert _threats(_ability({"StunDurationSelf": "2"}))["cc"].value == 0


def test_upgrade_only_effects_count_less_and_scaling_is_ignored():
    up = {"m_vecAbilityUpgrades": [{"m_vecPropertyUpgrades": [{"m_strPropertyName": "HealAmount", "m_strBonus": "40"}]}]}
    assert _threats(_ability({"HealAmount": "0"}, **up))["heal"].value == 0.3
    up["m_vecAbilityUpgrades"][0]["m_vecPropertyUpgrades"][0]["m_eUpgradeType"] = "EAddToScale"
    assert _threats(_ability({"HealAmount": "0"}, **up))["heal"].value == 0


def test_stun_from_text_keyword_names_the_ability():
    t = _threats(_ability({}), keywords=["Stun"])["cc"]
    assert t.value == 0.3 and t.abilities == ["a"]


def test_gun_damage_is_read_from_either_weapon_layout():
    info = {"m_flBulletDamage": 10, "m_iBullets": 1, "m_flCycleTime": 0.1}
    for w in ({"m_WeaponInfo": info}, {"m_mapWeaponInfos": {"primary": info}}):
        t = effects.hero_threats({"m_mapBoundAbilities": {"ESlot_Weapon_Primary": "w"}}, {"w": w}, [])
        assert t["gun"].value == 0.4


def test_keywords():
    tokens = {"a_desc": "{g:citadel_inline_attribute:'Stun'} x", "ab_desc": "{g:citadel_inline_attribute:'Slow'}"}
    assert vdata_extract._keywords(["a"], tokens) == {"a": ["Stun"]}


def test_second_item_of_a_kind_scores_less():
    g = {"heroes": {"h": {"threats": {"heal": [1.0, ["a"]]}}},
         "items": {k: {"name": {"en": k}, "cost": c} for k, c in (("X", 1600), ("Y", 3200))}}
    out = rules.pair(g, {"items": {"X": ["heal_cut"], "Y": ["heal_cut"], "Gone": ["heal_cut"]}})
    assert [(r.item, r.score, r.abilities) for r in out] == [("X", 1.0, ["a"]), ("Y", 0.8, ["a"])]


def test_every_role_has_an_answer():
    import json

    from counterlens import config
    cats = json.loads((config.DATA_DIR / "categories.json").read_text(encoding="utf-8"))
    assert {r for rs in cats["items"].values() for r in rs} <= set(rules.ROLE_ANSWERS) & set(cats["labels"])
    assert {t for w in rules.ROLE_ANSWERS.values() for t in w} <= set(effects.THREATS)


def test_a_threat_everyone_has_is_not_worth_countering():
    heroes = {f"h{n}": {"threats": {"heal": [1.0 if n == 0 else 0.3, []]}} for n in range(9)}
    g = {"heroes": heroes, "items": {"X": {"name": {"en": "X"}, "cost": 1600}}}
    out = {r.hero: r.score for r in rules.pair(g, {"items": {"X": ["heal_cut"]}})}
    assert out == {"h0": 1.0}


def test_an_item_counts_with_its_best_role_only():
    g = {"heroes": {"h": {"threats": {"gun": [1.0, []], "spirit": [1.0, []]}}}, "items": {"X": {"name": {"en": "X"}, "cost": 1}}}
    assert [(r.score, r.role) for r in rules.pair(g, {"items": {"X": ["silence", "disarm"]}})] == [(0.6, "disarm")]


def test_picks_file(tmp_path):
    import json

    import pytest

    from counterlens import editor
    p = tmp_path / "p.json"
    assert editor.load_picks(p) is None
    d = {"format": "counterlens-picks", "version": 1, "heroes": {"hero_x": {"upgrade_y": "off"}}}
    p.write_text(json.dumps(d))
    assert '"upgrade_y":"off"' in editor.render_picks(editor.load_picks(p))
    d["heroes"]["hero_x"]["upgrade_y"] = "huge"
    p.write_text(json.dumps(d))
    with pytest.raises(ValueError):
        editor.load_picks(p)


def test_every_role_is_offence_or_defence():
    assert rules.DEFENCE <= set(rules.ROLE_ANSWERS)
    assert not rules.DEFENCE & {"move_lock", "heal_cut", "stun", "silence", "disarm", "bullet_shred", "spirit_shred"}


def test_guided_heroes_keep_only_strong_rules_only_items():
    from counterlens.config import Scoring
    from counterlens.guides import GuideEntry
    from counterlens.rules import RuleEntry
    from counterlens.scoring import combine

    g = {"heroes": {"hero_a": {}, "hero_b": {}}, "items": {k: {"name": {"en": k}} for k in ("picked", "strong", "weak")}}
    cats = {"items": {}, "labels": {"heal_cut": {"en": "Cuts healing", "de": "Senkt Heilung"}}}
    rules_ = [RuleEntry(h, i, sc, "heal_cut", []) for h in ("hero_a", "hero_b") for i, sc in (("strong", 0.9), ("weak", 0.5))]
    out = combine(g, [], {}, cats, Scoring(), rules_, [GuideEntry("hero_a", "picked", "g", 0)])
    assert set(out["hero_a"]) == {"picked", "strong"}          # weak rules-only item dropped where a guide exists
    assert out["hero_a"]["strong"].w == 0.45                   # and the strong one counts half
    assert set(out["hero_b"]) == {"strong", "weak"}            # no guide for hero_b: rules unchanged
    assert out["hero_b"]["strong"].w == 0.9


def test_hero_description_names_what_stands_out():
    from counterlens.generate import build_payload

    def hero(heal, gun):
        return {"name": {"en": "x"}, "icon": "i", "id": 1, "abilities": [{"key": "a_heal", "name": {"en": "Heal"}}],
                "threats": {"heal": [heal, ["a_heal"]], "gun": [gun, []]}}
    g = {"build": 1, "items": {}, "heroes": {"hero_a": hero(1.0, 0.5), "hero_b": hero(0.0, 0.5), "hero_c": hero(0.0, 0.5)}}
    p = build_payload(g, {h: {} for h in g["heroes"]}, {})
    assert p["heroes"]["hero_a"]["about"] == [["heal", ["a_heal"]]]   # gun is the same for all: not distinctive
    assert p["heroes"]["hero_b"]["about"] == []
    assert p["abilities"]["a_heal"] == {"en": "Heal"}


def test_an_effect_an_upgrade_adds_records_which_upgrade():
    # Lady Geist's Soul Exchange, build 6950: no silence at first, the second upgrade adds it
    ult = _ability({"SilenceDuration": "0", "HealAmount": "40"}, m_vecAbilityUpgrades=[
        {"m_vecPropertyUpgrades": [{"m_strPropertyName": "AbilityCooldown", "m_strBonus": "-50"}]},
        {"m_vecPropertyUpgrades": [{"m_strPropertyName": "SilenceDuration", "m_strBonus": "3"}]}])
    t = _threats(ult, slot="ESlot_Signature_4")
    assert t["cc"].value > 0 and t["cc"].gates == [[4, 2, t["cc"].value]]
    assert t["heal"].value == 0.5 and t["heal"].gates == []   # there from the start
    assert _threats(ult)["cc"].gates == []                    # no slot known: nothing to wait for


def test_need_is_the_share_of_the_answer_that_waits_for_an_upgrade():
    h = {"threats": {"cc": [0.4, ["a"]], "heal": [0.5, ["b"]]}, "gates": {"cc": [[4, 2, 0.4]]}}
    assert rules._need(h, [(0.3, "cc_safety", "cc")]) == {(4, 2): 1.0}
    assert rules._need(h, [(0.3, "x", "cc"), (0.3, "y", "heal")]) == {(4, 2): 0.5}
    assert rules._need(h, [(0.3, "y", "heal")]) == {}


def test_brawl_items_are_paired_by_the_same_rules_but_never_listed_in_the_shop():
    g = {"heroes": {"hero_a": {"threats": {"heal": [1.0, ["a"]]}}, "hero_b": {"threats": {}}},
         "items": {"upgrade_cut": {"name": {"en": "Cut"}, "cost": 9999, "shop": False, "brawl": True},
                   "upgrade_shop": {"name": {"en": "Shop Cut"}, "cost": 1600, "shop": True}}}
    cats = {"items": {"Cut": ["heal_cut"], "Shop Cut": ["heal_cut"]}, "labels": {}}
    assert [(e.hero, e.item) for e in rules.pair_brawl(g, cats)] == [("hero_a", "upgrade_cut")]
    assert [e.item for e in rules.pair(g, cats)] == ["upgrade_shop"]
