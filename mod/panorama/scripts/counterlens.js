// Counterlens runtime: lists counter items for the current enemy team below the Quick Buy button.
// Read-only: no buying, no clicks on game panels, no network. Data comes from counterlens_data.js (CL_DATA).
// Styles are set inline because the panel lives inside another layout (CitadelHudQuickbuy).
"use strict";

var CL_CONFIG = {
    visibleRows: 9,      // 9 rows end above the hero stats (logical y ~ 590); the rest scrolls
    rowHeight: 42, rowGap: 5,
    left: 90, top: 100,  // same origin as Valve's .QuickbuyQueueOuter (the opened Quick Buy list)
    width: 520,          // ends before the shop's tab icons at 16:9
    pollOpen: 0.05,      // shop open: only checks a few classes on remembered panels
    pollClosed: 0.25,
    enemyEvery: 10,      // re-read the enemy heroes every 10th check (~0.5 s)
    highlight: true,     // mark counter items on the shop's own cards
    highlightEvery: 4    // re-check the cards every 4th check (~0.2 s)
};

// Index = number of countered enemies (4 = 4 or more).
var CL_TIERS = [
    null,
    { color: "#8d867c", glow: null },
    { color: "#ff5fc4", glow: "#ff5fc466 0px 0px 4px 0px" },   // not blue: that is Valve's Quick Buy frame
    { color: "#e0a93c", glow: "#e0a93c88 0px 0px 7px 0px" },
    { color: "#ff6a3d", glow: "#ff6a3daa 0px 0px 10px 1px" }
];

var CL_TEXT = {
    en: { title: "Counter items", button: "Counters", items: "items", sort: { reason: "Sort: A–Z, price", strongest: "Sort: Strongest" }, none: "Waiting for enemy heroes" },
    de: { title: "Konter-Items", button: "Konter", items: "Items", sort: { reason: "Sortiert: A–Z, Preis", strongest: "Sortiert: Stärkste" }, none: "Warte auf gegnerische Helden" }
};

var CL_STATE = { root: null, button: null, sig: null, open: true, sort: "strongest", errors: 0,
    shop: null, quickbuy: null, shopOpen: false, shopFocus: false, switching: false, ticks: 0,
    counts: {}, highlightFailed: false };

function clMsg(msg) { $.Msg("[CL] " + msg); }
function clAlive(p) { return !!p && p.IsValid(); }

function clLang() {
    return $.Language() === "german" ? "de" : "en";
}

// Names: baked en/de; any other game language asks the game itself and falls back to English.
function clName(token, names) {
    var lang = $.Language();
    if (lang === "german" && names.de) return names.de;
    if (lang !== "english" && lang !== "german") {
        var t = $.Localize("#" + token);
        if (t && t.charAt(0) !== "#" && t !== token) return t;
    }
    return names.en || token;
}

// "file://{images}/heroes/x_sm.psd" -> "s2r://panorama/images/heroes/x_sm_psd.vtex"
function clImage(path) {
    return path.replace("file://{images}/", "s2r://panorama/images/").replace(/\.([a-z]+)$/, "_$1.vtex");
}

function clPrice(n) {
    return String(n).replace(/\B(?=(\d{3})+$)/g, ",");
}

// Teams are fixed (not friend/foe): the enemy team is the one without the local player's card.
function clReadTeam(team) {
    var out = { local: false, heroes: [] };
    var cards = team && team.FindChildTraverse("PlayersContainer");
    if (!cards) return out;
    for (var i = 0; i < cards.GetChildCount(); i++) {
        var card = cards.GetChild(i);
        if (card.BHasClass("LocalPlayer")) out.local = true;
        var badge = card.FindChildTraverse("HeroBadge");
        var key = badge && CL_DATA.heroIds[String(badge.heroid)];   // heroid 0 = not loaded yet
        if (key && out.heroes.indexOf(key) < 0) out.heroes.push(key);
    }
    return out;
}

function clReadEnemies() {
    // Never search the whole HUD for these ids: hud_playerintents has panels with the same names.
    var bar = $.GetContextPanel().GetParent();
    var a = clReadTeam(bar.FindChild("TeamFriendly")), b = clReadTeam(bar.FindChild("TeamEnemy"));
    if (a.local === b.local) return [];   // spectating, or cards not ready
    return a.local ? b.heroes : a.heroes;
}

// sort "reason": what the item prevents (A-Z), then price. "strongest": most enemies countered, then score.
function clRank(enemies, sort) {
    var byItem = {};
    enemies.forEach(function (hero) {
        (CL_DATA.counters[hero] || []).forEach(function (c) {
            if (!CL_DATA.items[c.item]) return;
            var r = byItem[c.item] || (byItem[c.item] = { item: c.item, score: 0, hits: [], why: c.why, best: 0 });
            r.score += c.w;
            r.hits.push({ hero: hero, why: c.why, abilities: c.abilities || [] });
            if (c.w > r.best) { r.best = c.w; r.why = c.why; }
        });
    });
    var rows = Object.keys(byItem).map(function (k) { return byItem[k]; });

    var lang = clLang();
    function cost(r) { return CL_DATA.items[r.item].cost; }
    function strongest(x, y) {
        return y.hits.length - x.hits.length || y.score - x.score || cost(x) - cost(y) || (x.item < y.item ? -1 : 1);
    }
    if (sort === "strongest") return rows.sort(strongest);
    return rows.sort(function (x, y) {
        var a = x.why[lang], b = y.why[lang];
        if (a !== b) return a < b ? -1 : 1;
        return cost(x) - cost(y) || strongest(x, y);
    });
}

function clHasFocus(p) { return p.BHasKeyFocus() || p.BHasDescendantKeyFocus(); }

// Safeguard after a click on our panels: give the focus back if the shop had it and lost it.
function clKeepShopFocus() {
    var shop = CL_STATE.shop;
    if (clAlive(shop) && CL_STATE.shopOpen && CL_STATE.shopFocus && !clHasFocus(shop)) shop.SetFocus();
}

function clMake(type, parent, style, id) {
    var p = $.CreatePanel(type, parent, id || "");
    p.hittest = false;
    p.SetDisableFocusOnMouseDown(true);   // the shop only closes (Esc, shop key) while it keeps the key focus
    for (var k in style) p.style[k] = style[k];
    return p;
}

function clLabel(parent, text, style) {
    var l = clMake("Label", parent, style);
    l.text = text;
    return l;
}

function clIcon(parent, path, size, style) {
    var img = clMake("Image", parent, style);
    img.style.width = size + "px";
    img.style.height = size + "px";
    img.SetImage(clImage(path));
    return img;
}

function clTooltip(row) {
    var lang = clLang();
    return row.hits.map(function (h) {
        var line = clName(h.hero, CL_DATA.heroes[h.hero].name) + ": " + h.why[lang];
        var abilities = h.abilities.map(function (a) { return clName(a, CL_DATA.abilities[a] || {}); });
        return abilities.length ? line + " (" + abilities.join(", ") + ")" : line;
    }).join("<br>");
}

function clRenderRow(parent, row) {
    var item = CL_DATA.items[row.item];
    var tier = CL_TIERS[Math.min(row.hits.length, CL_TIERS.length - 1)];
    var p = clMake("Panel", parent, {
        width: "100%", height: CL_CONFIG.rowHeight + "px", marginBottom: CL_CONFIG.rowGap + "px", flowChildren: "right",
        backgroundColor: "#2b2724e6", borderRadius: "4px", border: "1px solid " + tier.color
    });
    if (tier.glow) p.style.boxShadow = tier.glow;
    clIcon(p, item.icon, 36, { verticalAlign: "center", marginLeft: "3px", marginRight: "8px" });
    var text = clMake("Panel", p, { width: "fill-parent-flow(1.0)", verticalAlign: "center", flowChildren: "down" });
    clLabel(text, clName(row.item, item.name), {
        color: "#ffefd7", fontSize: "16px", fontWeight: "bold", width: "100%", height: "20px", textOverflow: "shrink"
    });
    clLabel(text, clPrice(item.cost) + " · " + row.why[clLang()], {
        color: "#b8ad9d", fontSize: "13px", width: "100%", height: "17px", textOverflow: "ellipsis"
    });
    row.hits.forEach(function (h) {
        clIcon(p, CL_DATA.heroes[h.hero].icon, 28, { verticalAlign: "center", marginLeft: "2px" });
    });
    clLabel(p, "×" + row.hits.length, {
        color: tier.color, fontSize: "18px", fontWeight: "bold", width: "34px", textAlign: "center", verticalAlign: "center"
    });
    p.hittest = true;
    p.hittestchildren = false;
    p.SetPanelEvent("onmouseover", function () { $.DispatchEvent("UIShowTextTooltip", p, clTooltip(row)); });
    p.SetPanelEvent("onmouseout", function () { $.DispatchEvent("UIHideTextTooltip"); });
    p.SetPanelEvent("onactivate", clKeepShopFocus);
}

function clQueueOpen(quickbuy) {
    return quickbuy.BHasClass("gQuickbuyShopShowQueue");
}

// Same event as a click on Valve's Quick Buy box: only shows/hides that list, never buys or changes the queue.
function clCloseQueue(quickbuy, box) {
    $.DispatchEvent("CitadelQuickbuyToggleShopQueue");
    $.Schedule(0.2, function () {
        if (!clAlive(quickbuy) || !clAlive(box) || !clQueueOpen(quickbuy)) return;
        $.DispatchEvent("CitadelQuickbuyToggleShopQueue", box);   // in case the event needs a source panel
    });
}

function clEnsureButton(quickbuy) {
    if (clAlive(CL_STATE.button)) return;
    var box = quickbuy.FindChildTraverse("QuickbuyShopSummary");
    if (!box) return;   // layout changed: the list still works without the button
    var old = quickbuy.FindChildTraverse("CounterlensButton");
    if (old) old.DeleteAsync(0);
    CL_STATE.sig = null;
    // Looks like Valve's .QuickbuyShopSummary; ends flush with the opened Quick Buy list.
    var b = clMake("Button", box.GetParent(), {
        width: "188px", height: "65px", marginLeft: "4px", padding: "6px 10px", flowChildren: "right",
        borderRadius: "3px", backgroundColor: "#cdcdcd10"
    }, "CounterlensButton");
    b.hittest = true;
    b.hittestchildren = false;
    b.SetPanelEvent("onmouseover", function () { b.style.brightness = "1.3"; });
    b.SetPanelEvent("onmouseout", function () { b.style.brightness = "1"; });
    b.SetPanelEvent("onactivate", function () {
        if (clQueueOpen(quickbuy)) {
            CL_STATE.open = true;        // switch from the Quick Buy list to the counters
            CL_STATE.switching = true;   // show them now instead of waiting for the list to close
            $.Schedule(0.6, function () { CL_STATE.switching = false; });
            clCloseQueue(quickbuy, box);
        } else {
            CL_STATE.open = !CL_STATE.open;
        }
        clSafeUpdate();
        clKeepShopFocus();
        clHighlight(CL_STATE.shop, CL_STATE.open);
    });
    CL_STATE.button = b;
}

function clRenderButton(rows) {
    var b = CL_STATE.button, t = CL_TEXT[clLang()];
    if (!clAlive(b)) return;
    b.RemoveAndDeleteChildren();
    if (rows.length) clIcon(b, CL_DATA.items[rows[0].item].icon, 46, { verticalAlign: "center", marginRight: "10px" });
    var text = clMake("Panel", b, { verticalAlign: "center", flowChildren: "down" });
    clLabel(text, t.button, { color: "#ffefd7", fontSize: "16px", fontWeight: "bold" });
    clLabel(text, rows.length + " " + t.items, {
        color: "#ffefd7", fontSize: "16px", fontWeight: "bold", textTransform: "uppercase", opacity: "0.6"
    });
}

function clSortToggle(parent, text, onToggle) {
    var b = clMake("Button", parent, {
        height: "24px", padding: "0px 8px", marginRight: "6px", verticalAlign: "center",
        borderRadius: "3px", backgroundColor: "#cdcdcd18", border: "1px solid #ffffff30"
    }, "CounterlensSort");
    b.hittest = true;
    b.hittestchildren = false;
    clLabel(b, text, { color: "#ffefd7", fontSize: "13px", verticalAlign: "center" });
    b.SetPanelEvent("onmouseover", function () { b.style.brightness = "1.4"; });
    b.SetPanelEvent("onmouseout", function () { b.style.brightness = "1"; });
    b.SetPanelEvent("onactivate", function () { clKeepShopFocus(); $.Schedule(0, onToggle); });   // not while its own click is handled
}

function clRender(root, enemies) {
    var t = CL_TEXT[clLang()];
    var rows = clRank(enemies, CL_STATE.sort);
    root.RemoveAndDeleteChildren();
    clRenderButton(clRank(enemies, "strongest"));
    CL_STATE.counts = {};
    rows.forEach(function (row) {
        CL_STATE.counts[clNormName(clName(row.item, CL_DATA.items[row.item].name))] = row.hits.length;
    });
    var head = clMake("Panel", root, { width: "100%", height: "28px", paddingLeft: "8px", paddingRight: "8px", flowChildren: "right" });
    var title = clLabel(head, t.title, {
        color: "#ffefd7", fontSize: "18px", fontWeight: "bold", width: "fill-parent-flow(1.0)", verticalAlign: "center"
    });
    if (!enemies.length) {
        clLabel(root, t.none, { color: "#b8ad9d", fontSize: "15px", marginLeft: "8px" });
        return;
    }
    clSortToggle(head, t.sort[CL_STATE.sort], function () {
        CL_STATE.sort = CL_STATE.sort === "reason" ? "strongest" : "reason";
        clRender(root, enemies);
    });
    enemies.forEach(function (h) {
        clIcon(head, CL_DATA.heroes[h].icon, 26, { verticalAlign: "center", marginLeft: "3px" });
    });
    title.text = t.title + " (" + rows.length + ")";
    // Side padding keeps the rows' glow from being clipped and leaves room for the scroll bar.
    var list = clMake("Panel", root, {
        width: "100%", flowChildren: "down", overflow: "squish scroll", padding: "4px 16px 0px 8px",
        height: 4 + Math.min(rows.length, CL_CONFIG.visibleRows) * (CL_CONFIG.rowHeight + CL_CONFIG.rowGap) + "px"
    }, "CounterlensList");
    list.hittest = true;   // needed for the mouse wheel
    rows.forEach(function (row) { clRenderRow(list, row); });
}

function clNormName(text) {
    return String(text).replace(/^#\|[a-z]+\|#/, "").trim().toLowerCase();
}

// Red tint and fading of cards you can't afford (Valve's rule for a CitadelShopMod without these classes).
function clUnaffordable(card) {
    return !["canAffordMod", "owned", "usedAsComponent", "itemDisabled", "disabledFromPurchasing"].some(function (c) {
        return card.BHasClass(c);
    }) && !card.BAscendantHasClass("gEditingBuilds") && !card.BAscendantHasClass("RestrictedItems");
}

function clMarkCard(card, count) {
    var mark = card.FindChild("CounterlensMark");
    if (!count && !mark) return;
    var look = count ? count + (clUnaffordable(card) ? "dim" : "") : "";
    if (mark && mark.GetAttributeString("look", "") === look) return;
    if (!mark) {
        mark = clMake("Panel", card, { width: "100%", height: "100%", zIndex: "20", borderRadius: "3px" }, "CounterlensMark");
        mark.hittestchildren = false;
        clLabel(mark, "", {
            horizontalAlign: "center", verticalAlign: "top", padding: "0px 4px", fontSize: "13px", fontWeight: "bold",
            backgroundColor: "#171412e6", borderRadius: "0px 0px 3px 3px"
        });
    }
    mark.SetAttributeString("look", look);
    mark.visible = !!count;
    // The tint sits on the whole card and would discolour the frame, so move it to the card's content.
    var dim = look.indexOf("dim") > 0, content = card.FindChild("background");
    if (content) {
        card.style.washColor = dim ? "none" : null;
        card.style.opacity = dim ? "1" : null;
        content.style.washColor = dim ? "#e70023ba" : null;
        content.style.opacity = dim ? "0.5" : null;
        // Average shop background: without it the glow shines through the half-transparent content.
        card.style.backgroundColor = dim ? "#7d7264" : null;
    }
    var tier = count ? CL_TIERS[Math.min(count, CL_TIERS.length - 1)] : null;
    card.style.boxShadow = tier && tier.glow ? tier.glow : null;
    if (!tier) return;
    mark.style.border = "2px solid " + tier.color;
    var label = mark.GetChild(0);
    label.text = "×" + count;
    label.style.color = tier.color;
}

// The shop's cards carry no item id, but their name label holds the localized item name.
// The game reuses card panels for other items, so every card is checked again each time.
function clHighlight(shop, on) {
    if (!CL_CONFIG.highlight || CL_STATE.highlightFailed) return;
    try {
        shop.FindChildrenWithClassTraverse("modName").forEach(function (label) {
            var card = label;
            while (card && !card.BHasClass("mod_view")) card = card.GetParent();
            if (card) clMarkCard(card, on ? CL_STATE.counts[clNormName(label.text)] || 0 : 0);
        });
    } catch (e) {
        CL_STATE.highlightFailed = true;   // the list itself keeps working
        clMsg("error: highlighting switched off: " + e + " " + (e && e.stack ? e.stack : ""));
    }
}

function clEnsureRoot(quickbuy) {
    if (clAlive(CL_STATE.root)) return CL_STATE.root;
    var old = quickbuy.FindChildTraverse("CounterlensRoot");   // left over from a script reload
    if (old) old.DeleteAsync(0);
    CL_STATE.sig = null;
    CL_STATE.root = clMake("Panel", quickbuy, {
        width: CL_CONFIG.width + "px", marginLeft: CL_CONFIG.left + "px", marginTop: CL_CONFIG.top + "px",
        horizontalAlign: "left", verticalAlign: "top", flowChildren: "down",
        padding: "8px 0px", backgroundColor: "#171412cc", borderRadius: "4px"
    }, "CounterlensRoot");
    return CL_STATE.root;
}

function clRefreshEnemies(root) {
    var enemies = clReadEnemies();
    var sig = $.Language() + "|" + enemies.join(",");
    if (sig === CL_STATE.sig) return;
    CL_STATE.sig = sig;
    clRender(root, enemies);
    clMsg("enemies: " + (enemies.join(", ") || "none yet"));
}

function clUpdate() {
    if (!clAlive(CL_STATE.shop) || !clAlive(CL_STATE.quickbuy)) {
        var hud = $.GetContextPanel();
        while (hud.GetParent()) hud = hud.GetParent();
        CL_STATE.shop = hud.FindChildTraverse("CitadelHudHeroShop");
        CL_STATE.quickbuy = hud.FindChildTraverse("CitadelHudQuickbuy");
    }
    var shop = CL_STATE.shop, quickbuy = CL_STATE.quickbuy;
    if (!shop || !quickbuy) return;
    var shopOpen = shop.visible && shop.BHasClass("gShopOpen");
    var justOpened = shopOpen && !CL_STATE.shopOpen;
    CL_STATE.shopOpen = shopOpen;
    if (justOpened) CL_STATE.shopFocus = false;
    if (shopOpen && clHasFocus(shop)) CL_STATE.shopFocus = true;
    if (shopOpen) {
        clEnsureButton(quickbuy);
        clEnsureRoot(quickbuy);
    }
    // The opened Quick Buy list uses the same space, so it takes precedence.
    var queueOpen = clQueueOpen(quickbuy);
    if (!queueOpen) CL_STATE.switching = false;
    var show = shopOpen && CL_STATE.open && (!queueOpen || CL_STATE.switching);
    if (clAlive(CL_STATE.button)) {
        CL_STATE.button.visible = shopOpen;
        CL_STATE.button.style.border = "2px solid " + (show ? "#e0a93c" : "#ffffff10");
    }
    if (clAlive(CL_STATE.root) && CL_STATE.root.visible !== show) {
        CL_STATE.root.visible = show;
        if (!show) $.DispatchEvent("UIHideTextTooltip");
    }
    if (!shopOpen) return;
    var root = CL_STATE.root;
    CL_STATE.ticks++;
    if (justOpened || CL_STATE.sig === null || CL_STATE.ticks % CL_CONFIG.enemyEvery === 0) clRefreshEnemies(root);
    // Stays on while the Quick Buy list is open; the Counters button switches list and highlights off together.
    if (justOpened || CL_STATE.ticks % CL_CONFIG.highlightEvery === 0) clHighlight(shop, CL_STATE.open);
}

function clSafeUpdate() {
    try {
        clUpdate();
    } catch (e) {
        CL_STATE.errors++;
        clMsg("error: " + e + " " + (e && e.stack ? e.stack : ""));
    }
}

function clLoop() {
    clSafeUpdate();
    if (CL_STATE.errors >= 5) { clMsg("stopped after repeated errors"); return; }   // never spam or break the HUD
    $.Schedule(CL_STATE.shopOpen ? CL_CONFIG.pollOpen : CL_CONFIG.pollClosed, clLoop);
}

// --- Item test (only with `counterlens update --debug-items`) ---------------------------------------------
// Logs what the top bar's item slots reveal to a script. Slots the game shows as "?" are logged as hidden, without details.
var CL_PROBE = { sig: null, slots: 0, api: false, every: 3.0, maxSlots: 150 };

function clProbeKeys(p) {
    var out = [];
    for (var o = p, n = 0; o && n < 5; o = Object.getPrototypeOf(o), n++)
        Object.getOwnPropertyNames(o).forEach(function (k) { if (out.indexOf(k) < 0) out.push(k); });
    return out.sort();
}

function clProbeValues(p) {
    if (!p) return "-";
    return clProbeKeys(p).filter(function (k) { return /item|mod|abil|upgrade|image|src|name|class|hero|entindex|data/i.test(k); }).map(function (k) {
        var v;
        try { v = p[k]; } catch (e) { return k + "=!"; }
        return typeof v === "function" ? null : k + "=" + String(v).substring(0, 90);
    }).filter(Boolean).join(" ");
}

function clProbeShown(p) {
    for (; p; p = p.GetParent()) if (!p.visible) return false;
    return true;
}

function clProbeItems() {
    var bar = $.GetContextPanel().GetParent(), found = [];
    ["TeamFriendly", "TeamEnemy"].forEach(function (id) {
        var team = bar.FindChild(id), cards = team && team.FindChildTraverse("PlayersContainer");
        if (!cards) return;
        var own = clReadTeam(team).local;
        for (var i = 0; i < cards.GetChildCount(); i++) {
            var card = cards.GetChild(i), badge = card.FindChildTraverse("HeroBadge"), hero = badge && CL_DATA.heroIds[String(badge.heroid)];
            var box = card.FindChildTraverse("PlayerModsContainer");
            if (!hero || !box || (own && !card.BHasClass("LocalPlayer"))) continue;   // own card = control with known items
            for (var j = 0; j < box.GetChildCount(); j++) {
                var icons = box.GetChild(j).FindChildTraverse("ModIconsContainer");
                for (var c = 0; icons && c < icons.GetChildCount(); c++)
                    for (var k = 0; k < icons.GetChild(c).GetChildCount(); k++) {
                        var icon = icons.GetChild(c).GetChild(k);
                        if (icon.visible) found.push({ who: (own ? "ME " : "ENEMY ") + hero, icon: icon });
                    }
            }
        }
    });
    var sig = found.map(function (f) { return f.who + (clProbeShown(f.icon) ? "+" : "-"); }).join("|");
    if (sig === CL_PROBE.sig) return;
    CL_PROBE.sig = sig;
    clMsg("ITEMTEST " + found.length + " filled slots");
    found.forEach(function (f) {
        if (CL_PROBE.slots++ >= CL_PROBE.maxSlots) return;
        var q = f.icon.FindChildTraverse("ItemHidden"), head = "ITEMTEST " + f.who + " " + f.icon.id + (clProbeShown(f.icon) ? " on-screen" : " off-screen");
        if (q && q.visible) { clMsg(head + " HIDDEN"); return; }
        if (!CL_PROBE.api) { CL_PROBE.api = true; clMsg("ITEMTEST API " + clProbeKeys(f.icon).join(",")); }
        var cls = Object.keys(CL_DATA.items).filter(function (k) { return f.icon.BHasClass(k); });
        clMsg(head + " ICON " + clProbeValues(f.icon) + " CLS " + cls.join(","));
        clMsg(head + " IMAGE " + clProbeValues(f.icon.FindChildTraverse("ModIconImage")) + " MODICON " + clProbeValues(f.icon.FindChildTraverse("mod_icon")));
    });
}

function clProbeLoop() {
    try { clProbeItems(); } catch (e) { clMsg("ITEMTEST stopped: " + e); return; }   // never affects the list
    $.Schedule(CL_PROBE.every, clProbeLoop);
}

// The host layout is instantiated once per team; run in one of them only.
if ($.GetContextPanel().id === "TeamEnemy") {
    if (typeof CL_DATA === "undefined") {
        clMsg("error: CL_DATA missing (counterlens_data.vjs_c not loaded)");
    } else {
        clMsg("loaded, data build " + CL_DATA.build);
        $.Schedule(1.0, clLoop);
        if (CL_DATA.meta && CL_DATA.meta.debugItems) { clMsg("ITEMTEST on"); $.Schedule(5.0, clProbeLoop); }
    }
}
