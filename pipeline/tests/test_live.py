from counterlens import live


def _p(**kw):
    return {k: {"m_strValue": str(v)} for k, v in kw.items()}


def test_item_threats_come_from_property_names():
    t = live.item_threats(_p(BonusMeleeDamagePercent=22, BonusHeavyMeleeDamage="25", BulletResist="2"))
    assert t == {"melee": 1.0}                                        # 2 % bullet resist is a side stat
    assert live.item_threats(_p(NonPlayerBonusWeaponPower=90, NonHeroHealPct=40)) == {}
    assert live.item_threats(_p(AbilityLifestealPercentHero="15%")) == {"heal": 0.3}


def test_parts_include_the_parts_of_parts():
    items = {"a": {"parts": ["b"]}, "b": {"parts": ["c"]}, "c": {"parts": []}, "loop": {"parts": ["loop"]}}
    assert live.all_parts("a", items) == ["b", "c"] and live.all_parts("loop", items) == []


def test_lookalikes_share_only_common_effects():
    def item(name, css, **threats):
        return {"name": {"en": name}, "slot": "weapon", "tier": 4, "css": css, "threats": threats}
    game = {"items": {"a": item("A", "x", gun=1.0, heal=0.5), "b": item("B", "x", gun=0.4), "c": item("C", "", melee=0.5)},
            "heroes": {"h": {"threats": {"gun": [0.5, []]}}}}
    cats = {"labels": {"melee_answer": {"en": "Punishes melee"}}, "items": {"C": ["melee_answer"]}}
    for role in live.ROLE_ANSWERS:
        cats["labels"].setdefault(role, {"en": role})
    out = live.payload(game, cats)
    assert out["slots"]["weapon|4|x"] == {"items": ["a", "b"], "t": {"gun": 0.4}}
    assert out["slots"]["weapon|4|"] == {"items": ["c"], "t": {"melee": 0.5}}
    assert out["answers"] == {"c": "melee_answer"} and out["heroes"] == {"h": {"gun": 0.5}}
