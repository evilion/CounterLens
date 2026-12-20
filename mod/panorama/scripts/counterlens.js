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
    frameFrom: 4,        // shop cards: frame from this many countered enemies on, below that only the number
    highlightEvery: 4,   // re-check the cards every 4th check (~0.2 s)
    liveMin: 0.2,        // enemy items must matter at least this much to change the list
    liveHit: 0.5,        // and this much to count a hero in ×N who isn't countered by that item anyway
    liveNew: 2,          // per enemy and kind of counter: at most this many items not listed for that hero anyway
    liveRank: 2          // a full 1.0 from enemy items; "threat": worth this many countered enemies, "strongest": only among equal ×N
};
var CL_LIVE_COLOR = "#ffd27a";   // reason text of rows raised by items the enemies own

// Index = number of countered enemies (4 = 4 or more).
var CL_TIERS = [
    null,
    { color: "#8d867c", glow: null },
    { color: "#ff5fc4", glow: "#ff5fc466 0px 0px 4px 0px" },   // not blue: that is Valve's Quick Buy frame
    { color: "#e0a93c", glow: "#e0a93c88 0px 0px 7px 0px" },
    { color: "#ff6a3d", glow: "#ff6a3daa 0px 0px 10px 1px" }
];

var CL_TEXT = {
    en: { title: "Counter items", button: "Counters", items: "items", sort: { reason: "Sort: A–Z, price", strongest: "Sort: Most enemies", threat: "Sort: Biggest threat" }, none: "Waiting for enemy heroes", has: "has", and: "and", or: "or" },
    de: { title: "Konter-Items", button: "Konter", items: "Items", sort: { reason: "Sortiert: A–Z, Preis", strongest: "Sortiert: Meiste Gegner", threat: "Sortiert: Größte Gefahr" }, none: "Warte auf gegnerische Helden", has: "hat", and: "und", or: "oder" }
};

var CL_SORTS = ["strongest", "threat", "reason"];   // order of the sort button

var CL_STATE = { root: null, button: null, sig: null, open: true, sort: "strongest", errors: 0,
    shop: null, quickbuy: null, shopOpen: false, shopFocus: false, switching: false, ticks: 0,
    counts: {}, highlightFailed: false, owned: {}, liveFailed: false, itemSig: "", bought: {}, boughtSig: "" };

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

function clShown(p) {
    for (; p; p = p.GetParent()) if (!p.visible) return false;
    return true;
}

// Which shop items an icon can be: its style classes give category, tier and picture. Returns the slot's key in
// CL_DATA.live.slots, or null. Items the game shows as "?" are never looked at.
function clReadSlot(icon) {
    var hidden = icon.FindChildTraverse("ItemHidden"), box = icon.FindChildTraverse("modIconContainer");
    if (!icon.visible || !box || (hidden && hidden.visible) || icon.BHasClass("isHidden") || box.BHasClass("isHidden")) return null;
    function has(c) { return box.BHasClass(c) || icon.BHasClass(c); }
    if (has("unowned")) return null;
    var kind = has("isWeapon") ? "weapon" : has("isArmor") ? "vitality" : has("isTech") ? "spirit" : null, tier = 0;
    for (var t = 1; t <= 4; t++) if (has("isTier" + t)) tier = t;
    if (!kind || !tier) return null;
    var head = kind + "|" + tier + "|", found = [];
    clSlotLooks(head).forEach(function (css) { if (css && has(css)) found.push(css); });
    if (found.length > 1) return null;   // unclear: say nothing rather than guess
    var key = head + (found[0] || "");
    return CL_DATA.live.slots[key] ? key : null;
}

var CL_LOOKS = null;   // "weapon|2|" -> picture classes of that category and tier
function clSlotLooks(head) {
    if (!CL_LOOKS) {
        CL_LOOKS = {};
        Object.keys(CL_DATA.live.slots).forEach(function (k) {
            var cut = k.lastIndexOf("|") + 1, h = k.substring(0, cut);
            (CL_LOOKS[h] = CL_LOOKS[h] || []).push(k.substring(cut));
        });
    }
    return CL_LOOKS[head] || [];
}

// Slot keys of the items one top bar card shows.
function clReadItems(card) {
    var out = [], box = card.FindChildTraverse("PlayerModsContainer");
    if (!box || !clShown(box)) return out;
    for (var i = 0; i < box.GetChildCount(); i++) {
        var group = box.GetChild(i), columns = group.visible && group.FindChildTraverse("ModIconsContainer");
        for (var c = 0; columns && c < columns.GetChildCount(); c++)
            for (var k = 0; k < columns.GetChild(c).GetChildCount(); k++) {
                var key = clReadSlot(columns.GetChild(c).GetChild(k));
                if (key) out.push(key);
            }
    }
    return out.sort();
}

// hero -> slot keys of the enemy team. A failure only switches this part off.
function clReadOwned(enemies) {
    var out = {}, bar = $.GetContextPanel().GetParent();
    if (CL_STATE.liveFailed || !CL_DATA.live || !CL_DATA.live.slots || !enemies.length) return out;
    try {
        ["TeamFriendly", "TeamEnemy"].forEach(function (id) {
            var team = bar.FindChild(id), cards = team && team.FindChildTraverse("PlayersContainer");
            if (!cards || clReadTeam(team).local) return;
            for (var i = 0; i < cards.GetChildCount(); i++) {
                var badge = cards.GetChild(i).FindChildTraverse("HeroBadge"), hero = badge && CL_DATA.heroIds[String(badge.heroid)];
                if (hero && !out[hero]) out[hero] = clReadItems(cards.GetChild(i));
            }
        });
    } catch (e) {
        CL_STATE.liveFailed = true;
        clMsg("error: enemy items switched off: " + e + " " + (e && e.stack ? e.stack : ""));
        return {};
    }
    return out;
}

// Items the local player already has, as item key -> true. Items built into a bigger one count too, as in the shop.
function clReadBought(shop) {
    var out = {}, live = CL_DATA.live, bar = $.GetContextPanel().GetParent();
    if (CL_STATE.liveFailed || !live || !live.slots) return out;
    function add(key) {
        out[key] = true;
        (live.parts[key] || []).forEach(function (k) { out[k] = true; });
    }
    try {
        ["TeamFriendly", "TeamEnemy"].forEach(function (id) {
            var team = bar.FindChild(id), cards = team && team.FindChildTraverse("PlayersContainer");
            for (var i = 0; cards && i < cards.GetChildCount(); i++) {
                if (!cards.GetChild(i).BHasClass("LocalPlayer")) continue;
                clReadItems(cards.GetChild(i)).forEach(function (key) {
                    if (live.slots[key].items.length === 1) add(live.slots[key].items[0]);   // lookalikes: only the shop card knows
                });
            }
        });
    } catch (e) {
        CL_STATE.liveFailed = true;
        clMsg("error: items switched off: " + e + " " + (e && e.stack ? e.stack : ""));
        return {};
    }
    if (CL_STATE.highlightFailed) return out;   // the shop cards can't be read; the top bar still works
    try {
        var byName = {};
        Object.keys(CL_DATA.items).forEach(function (k) { byName[clNormName(clName(k, CL_DATA.items[k].name))] = k; });
        shop.FindChildrenWithClassTraverse("modName").forEach(function (label) {
            var key = byName[clNormName(label.text)], card = label;
            while (key && card && !card.BHasClass("mod_view")) card = card.GetParent();
            if (key && card && !card.BHasClass("IgnoreOwnership") && (card.BHasClass("owned") || card.BHasClass("usedAsComponent"))) add(key);
        });
    } catch (e) {
        CL_STATE.highlightFailed = true;
        clMsg("error: shop cards can't be read: " + e + " " + (e && e.stack ? e.stack : ""));
    }
    return out;
}

// threat -> { v: 0..1, items: [slot keys, strongest first] }: what a hero's items make dangerous.
// Items and abilities multiply: melee items on a melee hero count far more than on anyone else.
function clLiveThreats(hero, owned) {
    var live = CL_DATA.live, skills = live.heroes[hero] || {}, sum = {}, out = {};
    (owned || []).forEach(function (key) {
        var t = live.slots[key].t;
        Object.keys(t).forEach(function (k) {
            var s = sum[k] || (sum[k] = { total: 0, parts: [] });
            s.total += t[k];
            s.parts.push({ key: key, v: t[k] });
        });
    });
    function add(threat, v, parts) {
        if (v <= 0) return;
        var o = out[threat] || (out[threat] = { v: 0, parts: [] });
        o.v = Math.min(1, o.v + v);
        parts.forEach(function (p) { if (!o.parts.some(function (q) { return q.key === p.key; })) o.parts.push(p); });
    }
    Object.keys(sum).forEach(function (k) {
        var level = sum[k].total / (sum[k].total + 1), spread = live.spread[k];   // the tenth gun item adds less than the first
        if (spread) {
            Object.keys(spread).forEach(function (t) { add(t, level * spread[t] * (skills[t] || 0), sum[k].parts); });
        } else {
            add(k, level * (0.4 + 0.6 * (skills[live.skillOf[k] || k] || 0)) * 1.4, sum[k].parts);
        }
    });
    Object.keys(out).forEach(function (k) {
        out[k].items = out[k].parts.sort(function (a, b) { return b.v - a.v || (a.key < b.key ? -1 : 1); }).map(function (p) { return p.key; });
    });
    return out;
}

// counter item -> { v, items } for one enemy and the items that enemy owns.
function clLiveAnswers(hero, owned) {
    var live = CL_DATA.live, out = {}, threats, byRole = {};
    if (!owned || !owned.length) return out;
    threats = clLiveThreats(hero, owned);
    Object.keys(live.roles).forEach(function (role) {
        var t = live.roles[role].t, v = 0, best = 0, items = [];
        Object.keys(t).forEach(function (k) {
            if (!threats[k]) return;
            var part = t[k] * threats[k].v;
            v += part;
            if (part > best) { best = part; items = threats[k].items; }
        });
        if (v >= CL_CONFIG.liveMin) byRole[role] = { v: Math.min(1, v), items: items.slice(0, 3), why: live.roles[role].label };
    });
    Object.keys(live.answers).forEach(function (item) { if (byRole[live.answers[item]]) out[item] = byRole[live.answers[item]]; });
    return out;
}

// "Melee Charge and Crushing Fists"; items that look the same are named as "Split Shot or Titanic Magazine".
function clJoin(list, word) {
    return list.length < 2 ? list.join("") : list.slice(0, -1).join(", ") + " " + word + " " + list[list.length - 1];
}

function clSlotName(key) {
    var names = CL_DATA.live.slots[key].items.map(function (k) { return clPlain(clName(k, CL_DATA.live.names[k])); });
    return clJoin(names, CL_TEXT[clLang()].or);
}

function clOwnedText(hero, keys) {
    var t = CL_TEXT[clLang()], names = keys.map(clSlotName);
    return clPlain(clName(hero, CL_DATA.heroes[hero].name)) + " " + t.has + " " + clJoin(names, t.and);
}

function clPlain(text) { return String(text).replace(/^#\|[a-z]+\|#/, ""); }

function clReadEnemies() {
    // Never search the whole HUD for these ids: hud_playerintents has panels with the same names.
    var bar = $.GetContextPanel().GetParent();
    var a = clReadTeam(bar.FindChild("TeamFriendly")), b = clReadTeam(bar.FindChild("TeamEnemy"));
    if (a.local === b.local) return [];   // spectating, or cards not ready
    return a.local ? b.heroes : a.heroes;
}

// sort "reason": what the item prevents (A-Z), then price. "strongest": most enemies countered, then score.
// "threat": what the enemies have bought can outweigh the number of enemies.
// Items the enemies own (`owned`: hero -> slot keys) raise matching counters and can add new ones.
function clRank(enemies, sort, owned) {
    var byItem = {};
    enemies.forEach(function (hero) {
        (CL_DATA.counters[hero] || []).forEach(function (c) {
            if (!CL_DATA.items[c.item]) return;
            var r = byItem[c.item] || (byItem[c.item] = { item: c.item, score: 0, hits: [], why: c.why, best: 0, live: 0, top: null });
            r.score += c.w;
            r.hits.push({ hero: hero, why: c.why, abilities: c.abilities || [] });
            if (c.w > r.best) { r.best = c.w; r.why = c.why; }
        });
        var answers = clLiveAnswers(hero, owned && owned[hero]), added = {}, listed = {};
        (CL_DATA.counters[hero] || []).forEach(function (c) { listed[c.item] = true; });
        // Items already listed for this hero first, then cheap ones, so one kind of counter never floods the list.
        Object.keys(answers).filter(function (item) { return CL_DATA.items[item]; }).sort(function (x, y) {
            return (listed[y] ? 1 : 0) - (listed[x] ? 1 : 0) || CL_DATA.items[x].cost - CL_DATA.items[y].cost || (x < y ? -1 : 1);
        }).forEach(function (item) {
            var role = CL_DATA.live.answers[item], n = added[role] = (added[role] || 0) + 1;
            var a = answers[item];
            if (!listed[item] && (n > CL_CONFIG.liveNew || a.v < CL_CONFIG.liveHit)) return;
            var r = byItem[item] || (byItem[item] = { item: item, score: 0, hits: [], why: a.why, best: 0, live: 0, top: null });
            var hit = r.hits.filter(function (h) { return h.hero === hero; })[0];
            if (!hit) r.hits.push(hit = { hero: hero, why: a.why, abilities: [] });
            hit.live = a;
            r.score += a.v;
            r.live += a.v;
            if (!r.top || a.v > r.top.v) r.top = { hero: hero, v: a.v, items: a.items, why: a.why };
        });
    });
    var rows = Object.keys(byItem).filter(function (k) { return !CL_STATE.bought[k]; }).map(function (k) { return byItem[k]; });

    var lang = clLang();
    function cost(r) { return CL_DATA.items[r.item].cost; }
    function strength(r) { return r.score + (CL_CONFIG.liveRank - 1) * r.live; }
    function strongest(x, y) {
        return y.hits.length - x.hits.length || strength(y) - strength(x) || cost(x) - cost(y) || (x.item < y.item ? -1 : 1);
    }
    function danger(r) { return r.hits.length + CL_CONFIG.liveRank * r.live; }
    if (sort === "strongest") return rows.sort(strongest);
    if (sort === "threat") return rows.sort(function (x, y) { return danger(y) - danger(x) || strongest(x, y); });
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
        if (abilities.length) line += " (" + abilities.join(", ") + ")";
        if (!h.live) return line;
        if (h.live.why[lang] !== h.why[lang]) line += "; " + h.live.why[lang];
        return line + " · " + clOwnedText(h.hero, h.live.items);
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
    var line = clMake("Panel", text, { width: "100%", height: "20px", flowChildren: "right" });
    clLabel(line, clName(row.item, item.name), {
        color: "#ffefd7", fontSize: "16px", fontWeight: "bold", width: "fill-parent-flow(1.0)", height: "20px", textOverflow: "shrink"
    });
    clLabel(line, clPrice(item.cost), { color: "#b8ad9d", fontSize: "13px", marginLeft: "6px", marginRight: "8px", verticalAlign: "center" });
    // Short here (the framed icon is the hero it is about); the tooltip has the full sentence for every hero.
    var why = row.top ? row.top.why[clLang()] + ": " + clSlotName(row.top.items[0]) : row.why[clLang()];
    clLabel(text, why, {
        color: row.top ? CL_LIVE_COLOR : "#b8ad9d", fontSize: "13px", width: "100%", height: "17px", textOverflow: "shrink"
    });
    row.hits.forEach(function (h) {
        var icon = clIcon(p, CL_DATA.heroes[h.hero].icon, 28, { verticalAlign: "center", marginLeft: "2px" });
        if (row.top && row.top.hero === h.hero) { icon.style.border = "1px solid " + CL_LIVE_COLOR; icon.style.borderRadius = "4px"; }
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
    var rows = clRank(enemies, CL_STATE.sort, CL_STATE.owned);
    root.RemoveAndDeleteChildren();
    clRenderButton(clRank(enemies, "strongest", CL_STATE.owned));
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
        CL_STATE.sort = CL_SORTS[(CL_SORTS.indexOf(CL_STATE.sort) + 1) % CL_SORTS.length];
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

// Cards the game shows normally. All others (too expensive, disabled, restricted) are greyed out or tinted by the game.
function clBuyable(card) {
    return card.BHasClass("canAffordMod") && !card.BHasClass("itemDisabled") && !card.BHasClass("disabledFromPurchasing") &&
        (!card.BAscendantHasClass("RestrictedItems") || card.BHasClass("AllowedInRestrictedShop"));
}

// Like Valve's Quick Buy frame, the mark is part of the card, so it fades with a greyed-out card; only the glow is ours to drop.
function clMarkCard(card, count) {
    var mark = card.FindChild("CounterlensMark");
    if (!count && !mark) return;
    var buyable = clBuyable(card), look = count ? count + (buyable ? "" : "dim") : "";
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
    var tier = count ? CL_TIERS[Math.min(count, CL_TIERS.length - 1)] : null;
    var framed = count >= CL_CONFIG.frameFrom;   // below that only the number
    card.style.boxShadow = framed && buyable && tier.glow ? tier.glow : null;
    if (!tier) return;
    mark.style.border = (framed ? "2px solid " : "0px solid ") + tier.color;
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

function clRefreshEnemies(root, justOpened) {
    var enemies = clReadEnemies(), owned = clReadOwned(enemies), bought = clReadBought(CL_STATE.shop);
    var boughtSig = Object.keys(bought).sort().join(",");
    var sig = $.Language() + "|" + enemies.join(","), itemSig = JSON.stringify(owned);
    if (sig === CL_STATE.sig && boughtSig === CL_STATE.boughtSig && (itemSig === CL_STATE.itemSig || (!justOpened && clReading(root)))) return;
    if (sig !== CL_STATE.sig) clMsg("enemies: " + (enemies.join(", ") || "none yet"));
    enemies.forEach(function (h) {
        if (String(owned[h] || "") !== String(CL_STATE.owned[h] || "")) clMsg("items " + h + ": " + (owned[h] || []).join(", "));
    });
    CL_STATE.sig = sig;
    CL_STATE.bought = bought;
    CL_STATE.boughtSig = boughtSig;
    CL_STATE.itemSig = itemSig;
    CL_STATE.owned = owned;
    clRender(root, enemies);
}

// Redrawing resets the scroll position and the tooltip, so an enemy's purchase waits while the list is being read.
function clReading(root) {
    var list = root.FindChildTraverse("CounterlensList");
    return root.visible && !!list && (root.BHasHoverStyle() || !!list.scrolloffset_y);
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
    if (justOpened || CL_STATE.sig === null || CL_STATE.ticks % CL_CONFIG.enemyEvery === 0) clRefreshEnemies(root, justOpened);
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

// The host layout is instantiated once per team; run in one of them only.
if ($.GetContextPanel().id === "TeamEnemy") {
    if (typeof CL_DATA === "undefined") {
        clMsg("error: CL_DATA missing (counterlens_data.vjs_c not loaded)");
    } else {
        clMsg("loaded, data build " + CL_DATA.build);
        $.Schedule(1.0, clLoop);
    }
}
