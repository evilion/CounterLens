import pytest

from counterlens import kv3

SAMPLE = '''<!-- kv3 encoding:text:version{e21c7f3c-8a33-41c5-9977-a76d3a32aa0d} format:generic:version{7412167c-06e9-4698-aff2-e63eb59037e7} -->
{
	generic_data_type = "CitadelAbilityVData"
	_include =
	[
		resource_name:"scripts/abilities/astro.vdata_inc",
	]
	// a comment
	upgrade_containment =
	{
		m_eAbilityType = "EAbilityType_Item"
		m_bTooltipShowEnemyMovementAbilities = true
		m_iCost = 1600
		m_flRange = -12.5
		m_strAbilityImage = "file://{images}/upgrades/mods_tech/immobilize.psd"
		m_Missing = null
		/* block
		   comment */
		m_TargetModifier =
		{
			m_nEnabledStateMask = "MODIFIER_STATE_SILENCE_MOVEMENT_ABILITES"
			_class = subclass:{ _class = "modifier_x" }
		}
		m_Desc = """
line one
line "two"
"""
		m_Blob = #[ 00 01 ff ]
		"quoted key" = [ 1, 2, 3 ]
	}
}
'''


def test_parse_sample() -> None:
    d = kv3.loads(SAMPLE)
    assert d["generic_data_type"] == "CitadelAbilityVData"
    assert d["_include"] == ["scripts/abilities/astro.vdata_inc"]
    item = d["upgrade_containment"]
    assert item["m_bTooltipShowEnemyMovementAbilities"] is True
    assert item["m_iCost"] == 1600
    assert item["m_flRange"] == -12.5
    assert item["m_Missing"] is None
    assert item["m_strAbilityImage"].startswith("file://{images}/")
    assert item["m_TargetModifier"]["m_nEnabledStateMask"].endswith("ABILITES")
    assert item["m_TargetModifier"]["_class"] == {"_class": "modifier_x"}
    assert item["m_Desc"] == 'line one\nline "two"'
    assert item["m_Blob"] == "0001ff"
    assert item["quoted key"] == [1, 2, 3]


def test_escapes() -> None:
    assert kv3.loads('{ a = "x\\"y\\\\z" }') == {"a": 'x"y\\z'}


@pytest.mark.parametrize("bad", ["{ a = ", "{ a = [1, 2 }", '{ a = "x }', "{ a = 1 } junk", "{ = 1 }"])
def test_errors(bad: str) -> None:
    with pytest.raises(kv3.KV3Error):
        kv3.loads(bad)
