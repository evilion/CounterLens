from pathlib import Path

import pytest

from counterlens import patch, vpk

HOST = """<!-- xml reconstructed by Source 2 Viewer -->
<root>
\t<styles>
\t\t<include src="s2r://panorama/styles/a.vcss" />
\t</styles>
\t<CitadelHudTopBarTeam hittest="false">
\t\t<Panel id="PlayersContainer" hittest="false" />
\t</CitadelHudTopBarTeam>
</root>
"""


def test_parse_list():
    out = vpk.parse_list("panorama/a b.vxml_c CRC:00AB size:12\nnoise\n")
    assert out == {"panorama/a b.vxml_c": "00ab"}


def test_host_layout_adds_scripts_in_order_and_keeps_valves_content():
    xml = patch.host_layout(HOST, 7000)
    assert xml.startswith("<!-- GENERATED") and "build 7000" in xml and "reconstructed" not in xml
    assert xml.index("counterlens_data.vjs_c") < xml.index("counterlens.vjs_c")
    rest = [line for line in xml.splitlines()[1:] if "scripts" not in line]
    assert rest == HOST.splitlines()[1:]


def test_host_layout_uses_existing_scripts_block():
    xml = patch.host_layout(HOST.replace("\t</styles>\n", "\t</styles>\n\t<scripts>\n\t\t<include src=\"v.vjs_c\" />\n\t</scripts>\n"), 1)
    assert xml.count("<scripts>") == 1 and "v.vjs_c" in xml


def test_host_layout_refuses_unknown_format():
    with pytest.raises(ValueError, match="could not add"):
        patch.host_layout("<other/>", 1)


def test_stale_mod_lacking_a_new_panel_is_the_december_crash():
    p, css = "panorama/layout/citadel_hud_top_bar_player.vxml_c", "panorama/styles/hud.vcss_c"
    base = {p: {"crc": "1", "ids": ["HeroBadge"]}, css: {"crc": "1"}}
    ids = {p: {"HeroBadge", "mod_christmas_broker"}}
    changed, lacking = patch.stale_files(base, {p: "2", css: "2"}, ids, {p: {"HeroBadge", "own"}})
    assert changed == [p, css] and lacking == {p: ["mod_christmas_broker"]}
    # panels the mod left out on purpose before the patch are not reported, nor is a mod that has the panel
    assert patch.stale_files(base, {p: "2", css: "1"}, {p: {"HeroBadge"}}, {p: set()}) == ([p], {})
    assert patch.stale_files(base, {p: "2", css: "1"}, ids, ids) == ([p], {})
    assert patch.stale_files(base, {p: "1", css: "1"}, ids, {}) == ([], {})


def test_gamedata_guards():
    rep = patch.Report()
    patch.check_gamedata({"heroes": {}, "items": {}}, rep)
    assert len(rep.blockers) == 3


def test_gamedata_changes():
    def g(h):
        return {"heroes": {k: {"name": {"en": k.upper()}} for k in h}, "items": {}}
    assert patch.gamedata_changes(g("ab"), g("bc")) == ["new heroes: C", "removed heroes: A"]


def _addon(d: Path, name: str, *files: str) -> patch.Addon:
    (d / name).write_bytes(b"old")
    return patch.Addon(d / name, dict.fromkeys(files, "0"))


def test_install_only_replaces_our_own_file(tmp_path, monkeypatch):
    built = tmp_path / "built.vpk"
    built.write_bytes(b"new")
    d = tmp_path / "addons"
    d.mkdir()
    other = _addon(d, "pak01_dir.vpk", "panorama/layout/hud.vxml_c")
    ours = _addon(d, "pak02_dir.vpk", patch.OWN_MARKERS[0])
    monkeypatch.setattr(patch, "game_running", lambda: True)
    assert patch.install(built, [other, ours])[0] is False and ours.path.read_bytes() == b"old"
    monkeypatch.setattr(patch, "game_running", lambda: False)
    assert patch.install(built, [other, ours]) == (True, "installed as addons/pak02_dir.vpk")
    assert ours.path.read_bytes() == b"new" and other.path.read_bytes() == b"old"
    assert sorted(p.name for p in d.iterdir()) == ["pak01_dir.vpk", "pak02_dir.vpk"]
    assert "up to date" in patch.install(built, [other, ours])[1]
    assert patch.install(built, [other])[0] is False


def test_steam_busy(tmp_path):
    root = tmp_path / "steamapps/common/Deadlock"
    root.mkdir(parents=True)
    f = tmp_path / "steamapps/appmanifest_1422450.acf"
    f.write_text('"AppState"\n{\n\t"StateFlags"\t\t"4"\n}')
    assert not patch.steam_busy(root)
    f.write_text('"StateFlags"\t\t"1026"')
    assert patch.steam_busy(root)
