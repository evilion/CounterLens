// Counterlens debug probe (Phase 0.4 / 0.5 / 0.9). Read-only: logs the HUD structure to the console.
// Runs in both instances of citadel_hud_top_bar_team (TeamFriendly / TeamEnemy).
// Every line starts with "[CL]" so it is easy to grep in game/citadel/console.log.
"use strict";

var CL_PROBE = {
    version: "probe-2",
    markers: {},
    heroes: "hero_artist,hero_astro,hero_atlas,hero_baba,hero_bebop,hero_bookworm,hero_chessmaster,hero_chrono,hero_deadpack,hero_doorman,hero_drifter,hero_dynamo,hero_familiar,hero_fencer,hero_forge,hero_frank,hero_ghost,hero_gigawatt,hero_haze,hero_hornet,hero_inferno,hero_kelvin,hero_krill,hero_lash,hero_magician,hero_mirage,hero_nano,hero_necro,hero_nurse,hero_orion,hero_priest,hero_punkgoat,hero_ratking,hero_shiv,hero_synth,hero_tengu,hero_unicorn,hero_vampirebat,hero_viper,hero_viscous,hero_warden,hero_werewolf,hero_wraith,hero_yamato".split(","),
    // Other class names worth testing on the team / player panels.
    extraClasses: ["TeamFriendly", "TeamEnemy", "Friendly", "Enemy", "Ally", "LocalPlayer", "IsLocalPlayer", "Amber", "Sapphire",
        "team_amber", "team_sapphire", "Team1", "Team2", "Dead", "IsDead", "Disconnected", "Empty", "HasPlayer", "gShopOpen"],
    maxDepth: 9,
    dumps: 0,
    lastShopState: "",
    lastTeamSig: ""
};

function clLog(msg) {
    var id = "?";
    try { id = $.GetContextPanel().id; } catch (e) { }
    $.Msg("[CL][" + id + "] " + msg);
}

function clSafe(fn, fallback) {
    try { return fn(); } catch (e) { return fallback; }
}

function clClasses(p) {
    // Prefer a native class list if this Panorama build exposes one.
    var native = clSafe(function () {
        if (typeof p.GetClassList === "function") return p.GetClassList();
        if (p.classList) return p.classList;
        return null;
    }, null);
    if (native) return "classes=" + String(native);
    var hits = [];
    var all = CL_PROBE.heroes.concat(CL_PROBE.extraClasses);
    for (var i = 0; i < all.length; i++) {
        if (clSafe(function () { return p.BHasClass(all[i]); }, false)) hits.push(all[i]);
    }
    return hits.length ? "has=" + hits.join(",") : "";
}

function clDescribe(p) {
    var parts = [];
    parts.push(String(clSafe(function () { return p.paneltype; }, "?")));
    var id = clSafe(function () { return p.id; }, "");
    if (id) parts.push("#" + id);
    var cls = clClasses(p);
    if (cls) parts.push(cls);
    var text = clSafe(function () { return p.text; }, undefined);
    if (typeof text === "string" && text.length) parts.push('text="' + text.substring(0, 40) + '"');
    var attrs = ["team", "heroid", "hero_id", "hero", "heroname", "src", "image"];
    for (var i = 0; i < attrs.length; i++) {
        var v = clSafe(function () { return p.GetAttributeString(attrs[i], ""); }, "");
        if (v) parts.push("@" + attrs[i] + "=" + v);
    }
    var props = ["heroid", "heroname", "hero_id", "heroID", "m_nHeroID", "src", "team"];
    for (var j = 0; j < props.length; j++) {
        var pv = clSafe(function () { return p[props[j]]; }, undefined);
        if (pv !== undefined && pv !== null && pv !== "" && typeof pv !== "function") parts.push("." + props[j] + "=" + pv);
    }
    var vis = clSafe(function () { return p.visible; }, true);
    if (vis === false) parts.push("(hidden)");
    return parts.join(" ");
}

function clDump(p, depth, prefix) {
    if (!p || depth > CL_PROBE.maxDepth) return;
    clLog(prefix + clDescribe(p));
    var n = clSafe(function () { return p.GetChildCount(); }, 0);
    for (var i = 0; i < n; i++) {
        clDump(clSafe(function () { return p.GetChild(i); }, null), depth + 1, prefix + "  ");
    }
}

function clApi(label, p) {
    // List methods/properties of a native panel once, to learn the available API.
    var names = clSafe(function () {
        var seen = {}, out = [];
        var o = p;
        for (var k = 0; k < 4 && o; k++) {
            var own = Object.getOwnPropertyNames(o);
            for (var i = 0; i < own.length; i++) if (!seen[own[i]]) { seen[own[i]] = 1; out.push(own[i]); }
            o = Object.getPrototypeOf(o);
        }
        return out.sort().join(",");
    }, "(failed)");
    clLog("API " + label + ": " + names);
}

function clRoot() {
    var p = $.GetContextPanel();
    while (p && clSafe(function () { return p.GetParent(); }, null)) p = p.GetParent();
    return p;
}

function clSize(label, p) {
    if (!p) { clLog("SIZE " + label + ": not found"); return; }
    clLog("SIZE " + label + ": layout=" + clSafe(function () { return p.actuallayoutwidth + "x" + p.actuallayoutheight; }, "?") +
        " content=" + clSafe(function () { return p.contentwidth + "x" + p.contentheight; }, "?") +
        " pos=" + clSafe(function () { return p.actualxoffset + "," + p.actualyoffset; }, "?") +
        " uiscale=" + clSafe(function () { return p.actualuiscale_x + "/" + p.actualuiscale_y; }, "?"));
}

function clOnce() {
    var ctx = $.GetContextPanel();
    clLog("loaded " + CL_PROBE.version + " paneltype=" + clSafe(function () { return ctx.paneltype; }, "?") +
        " team-attr=" + clSafe(function () { return ctx.GetAttributeString("team", "-"); }, "?"));
    clLog("typeof Game=" + typeof Game + " Players=" + typeof Players + " GameUI=" + typeof GameUI);
    clLog("Language=" + clSafe(function () { return $.Language(); }, "n/a"));
    clLog("Localize #upgrade_containment=" + clSafe(function () { return $.Localize("#upgrade_containment"); }, "n/a") +
        " | #hero_lash=" + clSafe(function () { return $.Localize("#hero_lash"); }, "n/a") +
        " | #citadel_ability_lash=" + clSafe(function () { return $.Localize("#citadel_ability_lash"); }, "n/a"));
    clApi("context", ctx);
    if (ctx.id === "TeamEnemy") {
        clApi("$", $);
        var root = clRoot();
        clLog("root=" + clDescribe(root));
        clSize("root", root);
        var shop = clSafe(function () { return root.FindChildTraverse("CitadelHudHeroShop"); }, null);
        clLog("shop=" + (shop ? clDescribe(shop) : "NOT FOUND"));
    }
}

// Visible marker so the probe can be confirmed without console.log (debug only, read-only).
function clMarker(key, parent, text) {
    if (!parent) return;
    var m = CL_PROBE.markers[key];
    if (!m || !clSafe(function () { return m.IsValid(); }, false)) {
        m = clSafe(function () { return $.CreatePanel("Label", parent, "CLProbeMarker_" + key); }, null);
        if (!m) return;
        clSafe(function () {
            m.hittest = false;
            m.style.color = "#ff66ff";
            m.style.fontSize = "16px";
            m.style.backgroundColor = "#000000cc";
            m.style.padding = "2px 6px";
            m.style.horizontalAlign = "left";
            m.style.verticalAlign = "top";
            m.style.zIndex = "1000";
        }, null);
        CL_PROBE.markers[key] = m;
    }
    clSafe(function () { m.text = text; }, null);
}

function clTick() {
    var ctx = $.GetContextPanel();
    // Re-dump the team tree whenever its shape/hero classes change (heroes load after the layout).
    var sig = clSafe(function () {
        var c = ctx.FindChildTraverse("PlayersContainer");
        var s = "n=" + c.GetChildCount();
        for (var i = 0; i < c.GetChildCount(); i++) s += "|" + clClasses(c.GetChild(i));
        return s;
    }, "none");
    if (sig !== CL_PROBE.lastTeamSig && CL_PROBE.dumps < 6) {
        CL_PROBE.lastTeamSig = sig;
        CL_PROBE.dumps++;
        clLog("TEAM-DUMP " + CL_PROBE.dumps + " sig=" + sig);
        clDump(ctx, 0, "");
        var player = clSafe(function () { return ctx.FindChildTraverse("PlayersContainer").GetChild(0); }, null);
        if (player && CL_PROBE.dumps === 1) clApi("player-card", player);
        var badge = clSafe(function () { return ctx.FindChildTraverse("HeroBadge"); }, null);
        if (badge && CL_PROBE.dumps === 1) clApi("hero-badge", badge);
    }
    var nCards = clSafe(function () { return ctx.FindChildTraverse("PlayersContainer").GetChildCount(); }, -1);
    clMarker("team", ctx, "CL " + CL_PROBE.version + " " + ctx.id + " cards=" + nCards);
    if (ctx.id === "TeamEnemy") {
        var root = clRoot();
        var shop = clSafe(function () { return root.FindChildTraverse("CitadelHudHeroShop"); }, null);
        var open = clSafe(function () { return shop.BHasClass("gShopOpen") + "/" + root.BHasClass("gShopOpen") + "/vis=" + shop.visible; }, "?");
        var w = clSafe(function () { return root.actuallayoutwidth + "x" + root.actuallayoutheight; }, "?");
        var state = open + " " + w;
        if (state !== CL_PROBE.lastShopState) {
            CL_PROBE.lastShopState = state;
            clLog("SHOP-STATE shop/root gShopOpen + visibility=" + open);
            clSize("root", root);
            clSize("shop", shop);
            clSize("shop#Shop", clSafe(function () { return shop.FindChildTraverse("Shop"); }, null));
            clSize("shop#MainPanel", clSafe(function () { return shop.FindChildTraverse("MainPanel"); }, null));
            clSize("shop#NavPanel", clSafe(function () { return shop.FindChildTraverse("NavPanel"); }, null));
            clSize("QuickBuy", clSafe(function () { return root.FindChildTraverse("CitadelHudQuickbuy"); }, null));
            clLog("shop own-hero " + clClasses(shop));
            clMarker("shop", shop, "Counterlens probe active (" + CL_PROBE.version + ") - enemy cards: " + nCards +
                " - root " + w);
        }
    }
    $.Schedule(2.0, clTick);
}

try {
    clOnce();
} catch (e) {
    clLog("clOnce error: " + e);
}
$.Schedule(1.0, clTick);
