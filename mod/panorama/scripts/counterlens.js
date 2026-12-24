// Counterlens runtime: lists counter items for the current enemy team below the Quick Buy button.
// Never buys: a click on a row only opens the item's shop page (Valve's own tab event) and highlights its card. No network. Data comes from counterlens_data.js (CL_DATA),
// changed by the player's own picks in counterlens_picks.js (CL_PICKS, written by the editor).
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
    cardIcon: 18,        // shop cards: size of the countered heroes' icons; 0 = number only
    cardIconUp: 36,      // from the card's bottom (114 px high): between picture and name, which starts at about 81 px
    cardWidth: 76,       // Valve's CitadelShopMod; more icons than fit side by side overlap
    copyScale: 1.25,     // Valve's enlarged copy of a hovered card (citadel_tooltip_mod_hover)
    highlightEvery: 4,   // re-check the cards every 4th check (~0.2 s)
    liveMin: 0.2,        // enemy items must matter at least this much to change the list
    liveHit: 0.45,       // and this much to count a hero in ×N who isn't countered by that item anyway
    liveNew: 2,          // per enemy and kind of counter: at most this many items not listed for that hero anyway
    liveRank: 2,         // a full 1.0 from enemy items; "threat": worth this many countered enemies, "strongest": only among equal ×N
    resistFrom: 10, resistFull: 40,   // % bullet/spirit resist: from here on it matters / it counts in full (a hero counts in ×N from about 27 %)
    healthFull: 0.3,     // this much more max health than the enemy team's average counts in full
    leanShare: 0.7, leanSouls: 4800,  // this share of the souls spent on weapon + spirit items makes a gun or spirit build
    teamMin: 2,          // team line: a threat shows from this many enemies on
    teamMax: 4,          // ... at most this many threats
    fedKills: 8,         // kills minus deaths this far above the rest of their team: fully dangerous
    fedSouls: 0.6,       // ... or this much more souls than the rest of their team (60 %)
    fedWeight: 4,        // "Biggest threat": a fully dangerous enemy weighs 1 + 4 = 5 enemies
    fedFrom: 0.4,        // header: a red frame on enemies from this danger on
    upgradeKeep: 0.25,   // a counter that needs an ability upgrade the enemy hasn't bought counts this much of that part
    upgradeDrop: 0.5,    // ... and below this share of its weight, that enemy doesn't count for it at all yet
    draftFit: 0.5,       // Street Brawl draft: an item for the own build (gun or spirit) is worth this much
    draftEvery: 4,       // draft open: re-read the enemies every 4th check (~1 s)
    probe: false,        // true = test build: logs ability levels and the Street Brawl draft ([CL] PROBE)
    probeEvery: 2        // seconds
};
var CL_LIVE_COLOR = "#ffd27a";   // reason text of rows raised by items the enemies own

// Index = number of countered enemies (4 = 4 or more).
var CL_BEST = { color: "#ffd24a", glow: "#ffd24aaa 0px 0px 12px 2px" };   // ring of the best draft pick

var CL_TIERS = [
    null,
    { color: "#8d867c", glow: null },
    { color: "#ff5fc4", glow: "#ff5fc466 0px 0px 4px 0px" },   // not blue: that is Valve's Quick Buy frame
    { color: "#e0a93c", glow: "#e0a93c88 0px 0px 7px 0px" },
    { color: "#ff6a3d", glow: "#ff6a3daa 0px 0px 10px 1px" }
];

var CL_TEXT = {
    en: { title: "Counters", button: "Counters", items: "items", show: { all: "All", offence: "Offence", defence: "Defence" }, sort: { reason: "A–Z, price", strongest: "Most enemies", threat: "Biggest threat" }, none: "Waiting for enemy heroes", pick: "Your pick", go: "Click: show in the shop", bullet: "% bullet resist", spirit: "% spirit resist", health: " health", build: { gun: "gun build", spirit: "spirit build" }, has: "has", and: "and", or: "or", team: "Team", kills: "kills", deaths: "deaths", souls: "souls", ahead: "far ahead of their team", draftFit: "Fits your",
        threat: { heal: "Heals", cc: "Stuns, silences", slow: "Slows", spirit: "Spirit damage", burst: "Burst damage", dot: "Damage over time",
            debuff: "Debuffs", gun: "Gun damage", melee: "Melee", channel: "Channelled abilities", barrier: "Barriers", tank: "Tanky",
            summons: "Summons", movement: "Movement abilities", flying: "Flies" },
        builds: { gun: "gun builds", spirit: "spirit builds" } },
    de: { title: "Konter", button: "Konter", items: "Items", show: { all: "Alle", offence: "Offensiv", defence: "Defensiv" }, sort: { reason: "A–Z, Preis", strongest: "Meiste Gegner", threat: "Größte Gefahr" }, none: "Warte auf gegnerische Helden", pick: "Eigene Wahl", go: "Klick: im Shop zeigen", bullet: " % Kugelresistenz", spirit: " % Spirit-Resistenz", health: " Leben", build: { gun: "Waffen-Build", spirit: "Spirit-Build" }, has: "hat", and: "und", or: "oder", team: "Team", kills: "Kills", deaths: "Tode", souls: "Seelen", ahead: "weit vor dem eigenen Team", draftFit: "Passt zu deinem",
        threat: { heal: "Heilt", cc: "Betäubt, bringt zum Schweigen", slow: "Verlangsamt", spirit: "Spirit-Schaden", burst: "Burst-Schaden",
            dot: "Schaden über Zeit", debuff: "Debuffs", gun: "Waffenschaden", melee: "Nahkampf", channel: "Kanalisierte Fähigkeiten",
            barrier: "Barrieren", tank: "Viel Leben", summons: "Beschwörungen", movement: "Bewegungsfähigkeiten", flying: "Fliegt" },
        builds: { gun: "Waffen-Builds", spirit: "Spirit-Builds" } }
};

var CL_SORTS = ["strongest", "threat", "reason"];   // order of the sort button
var CL_SHOWS = ["all", "offence", "defence"];            // order of the button next to it

var CL_STATE = { root: null, button: null, sig: null, open: true, sort: "strongest", show: "all", errors: 0,
    shop: null, quickbuy: null, shopOpen: false, shopFocus: false, switching: false, ticks: 0,
    cards: {}, cardTip: false, jump: 0, buildTried: false, flash: null, copy: null, marked: [], grown: null, highlightFailed: false, owned: {}, liveFailed: false, stats: {}, statsFailed: false, score: {}, scoreFailed: false, danger: {}, ups: {}, upsFailed: false, me: null, myItems: [], off: {}, itemSig: "", bought: {}, boughtSig: "" };

// Own picks: weight of each strength. "off" hides the item for that hero. "*" = every hero, unless the hero has its own entry.
var CL_PICK_W = { strong: 1.5, normal: 0.8, weak: 0.3 };

function clMsg(msg) { $.Msg("[CL] " + msg); }

function clApplyPicks(picks) {
    var all = (picks && picks.heroes) || {}, n = 0, known = {};   // item -> what it does, as our own list says for other heroes
    Object.keys(CL_DATA.counters).forEach(function (hero) {
        CL_DATA.counters[hero].forEach(function (c) { known[c.item] = known[c.item] || c.why; });
    });
    Object.keys(CL_DATA.counters).forEach(function (hero) {
        var mine = {}, list = CL_DATA.counters[hero], off = CL_STATE.off[hero] = {};
        [all["*"], all[hero]].forEach(function (p) { Object.keys(p || {}).forEach(function (item) { mine[item] = p[item]; }); });
        Object.keys(mine).forEach(function (item) {
            var level = mine[item], role = CL_DATA.live.answers[item];
            if (!CL_DATA.items[item] || (level !== "off" && !CL_PICK_W[level])) return;   // e.g. an item Valve removed
            n++;
            if (level === "off") { off[item] = true; list = list.filter(function (c) { return c.item !== item; }); return; }
            var c = list.filter(function (x) { return x.item === item; })[0];
            if (!c) list.push(c = { item: item, why: role ? CL_DATA.live.roles[role].label : known[item] || { en: CL_TEXT.en.pick, de: CL_TEXT.de.pick } });
            c.w = CL_PICK_W[level];
            c.mine = true;
        });
        CL_DATA.counters[hero] = list;
    });
    if (n) clMsg("own picks applied");
}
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

// "2,450" / "31%" -> number, or null while the game has not filled the label in.
function clNumber(panel, cls, percent) {
    var label = panel && panel.FindChildrenWithClassTraverse(cls)[0], text = label ? String(label.text).replace(/\s|%/g, "") : "";
    if (!/^-?\d[\d.,]*$/.test(text)) return null;
    return percent ? parseFloat(text.replace(",", ".")) : parseInt(text.replace(/[.,]/g, ""), 10);
}

// hero -> { hp, bullet, spirit } of the enemy team, from the game's own scoreboard (max health, resists in %).
// Rounded, so the list isn't redrawn for every small change.
function clReadStats(enemies) {
    var out = {}, bar = $.GetContextPanel().GetParent();
    if (CL_STATE.statsFailed || !enemies.length) return out;
    try {
        ["TeamFriendly", "TeamEnemy"].forEach(function (id) {
            var team = bar.FindChild(id), cards = team && team.FindChildTraverse("PlayersContainer");
            if (!cards || clReadTeam(team).local) return;
            for (var i = 0; i < cards.GetChildCount(); i++) {
                var card = cards.GetChild(i), badge = card.FindChildTraverse("HeroBadge"), hero = badge && CL_DATA.heroIds[String(badge.heroid)];
                var box = card.FindChildTraverse("PlayerStatDetails");
                if (!hero || out[hero] || !box || !clShown(box)) continue;
                var hp = clNumber(box.FindChildTraverse("Stat_Health"), "statNumberLg", false);
                var bullet = clNumber(box.FindChildTraverse("Stat_BulletResist"), "statNumberSm", true);
                var spirit = clNumber(box.FindChildTraverse("Stat_SpiritResist"), "statNumberSm", true);
                if (!(hp > 0) || bullet === null || spirit === null) continue;   // not filled in: the items still tell something
                out[hero] = { hp: Math.round(hp / 100) * 100, bullet: Math.round(bullet / 5) * 5, spirit: Math.round(spirit / 5) * 5 };
            }
        });
    } catch (e) {
        CL_STATE.statsFailed = true;
        clMsg("error: enemy stats switched off: " + e + " " + (e && e.stack ? e.stack : ""));
        return {};
    }
    return out;
}

// hero -> [upgrades of abilities 1-4], 0-3 each: the filled pips under the ability icons of the top bar cards.
// Both teams; the local player's hero and items go to CL_STATE.me / myItems. A failure only switches this part off.
function clReadUpgrades() {
    var out = {}, bar = $.GetContextPanel().GetParent();
    if (CL_STATE.upsFailed) return out;
    try {
        ["TeamFriendly", "TeamEnemy"].forEach(function (id) {
            var team = bar.FindChild(id), cards = team && team.FindChildTraverse("PlayersContainer");
            for (var i = 0; cards && i < cards.GetChildCount(); i++) {
                var card = cards.GetChild(i), badge = card.FindChildTraverse("HeroBadge"), hero = badge && CL_DATA.heroIds[String(badge.heroid)];
                if (!hero) continue;
                if (card.BHasClass("LocalPlayer")) { CL_STATE.me = hero; CL_STATE.myItems = clReadItems(card); }
                if (out[hero]) continue;
                var ups = [];
                for (var n = 1; n <= 4 && ups; n++) {
                    var b = card.FindChildTraverse("AbilityButton" + n);
                    if (!b) { ups = null; break; }
                    var k = 0;
                    for (var q = 1; q <= 3; q++) { var pip = b.FindChildTraverse("Pip" + q); if (pip && pip.BHasClass("upgraded")) k++; }
                    ups.push(k);
                }
                if (ups) out[hero] = ups;   // no ability icons on the card: nothing is held back for this hero
            }
        });
    } catch (e) {
        CL_STATE.upsFailed = true;
        clMsg("error: ability upgrades switched off: " + e + " " + (e && e.stack ? e.stack : ""));
        return {};
    }
    return out;
}

// Share of a counter's weight that is kept while the enemy lacks the upgrades it needs ([ability, upgrade, share]).
function clNeedFactor(need, ups) {
    if (!need || !ups) return 1;
    var miss = 0;
    need.forEach(function (n) { if ((ups[n[0] - 1] || 0) < n[1]) miss += n[2]; });
    return 1 - Math.min(1, miss) * (1 - CL_CONFIG.upgradeKeep);
}

// "12.3k", "12,345", "<b>12 345</b>" -> number, or null while the game has not filled the label in ("{i:kills}").
function clCount(label) {
    var text = label ? String(label.text).replace(/<[^>]*>/g, "").replace(/\s/g, "") : "";
    var m = /^(\d+(?:[.,]\d+)?)([kK]?)$/.exec(text);
    if (!m) return /^\d{1,3}([.,]\d{3})+$/.test(text) ? parseInt(text.replace(/[.,]/g, ""), 10) : null;
    return m[2] ? Math.round(parseFloat(m[1].replace(",", ".")) * 1000) : parseInt(m[1].replace(/[.,]/g, ""), 10);
}

// hero -> { k, d, a, souls } of the enemy team, from the top bar cards (citadel_hud_top_bar_player.xml).
function clReadScore(enemies) {
    var out = {}, bar = $.GetContextPanel().GetParent();
    if (CL_STATE.scoreFailed || !enemies.length) return out;
    try {
        ["TeamFriendly", "TeamEnemy"].forEach(function (id) {
            var team = bar.FindChild(id), cards = team && team.FindChildTraverse("PlayersContainer");
            if (!cards || clReadTeam(team).local) return;
            for (var i = 0; i < cards.GetChildCount(); i++) {
                var card = cards.GetChild(i), badge = card.FindChildTraverse("HeroBadge"), hero = badge && CL_DATA.heroIds[String(badge.heroid)];
                if (!hero || out[hero]) continue;
                function stat(cls) { return clCount(card.FindChildrenWithClassTraverse(cls).filter(function (l) { return l.BHasClass("PlayerStat"); })[0]); }
                var k = stat("kills"), d = stat("deaths"), a = stat("assists"), souls = clCount(card.FindChildTraverse("SoulsValue"));
                if (k === null || d === null) continue;
                out[hero] = { k: k, d: d, a: a || 0, souls: souls };
            }
        });
    } catch (e) {
        CL_STATE.scoreFailed = true;
        clMsg("error: kills and souls switched off: " + e + " " + (e && e.stack ? e.stack : ""));
        return {};
    }
    return out;
}

// Souls an enemy has spent on items: the fallback when the souls number can't be read.
function clSpent(owned) {
    return (owned || []).reduce(function (n, key) { return n + 800 * Math.pow(2, key.split("|")[1] - 1); }, 0);
}

// hero -> 0..1: how far an enemy is ahead of the rest of their team, by kills minus deaths and by souls.
function clDanger(enemies, score, owned) {
    var out = {};
    function souls(h) { return score[h] && score[h].souls !== null && score[h].souls !== undefined ? score[h].souls : clSpent(owned && owned[h]); }
    enemies.forEach(function (h) {
        var others = enemies.filter(function (o) { return o !== h; });
        if (!others.length) return;
        var kills = 0, soulsPart = 0;
        if (score[h]) {
            var known = others.filter(function (o) { return score[o]; });
            var avg = known.length ? known.reduce(function (n, o) { return n + score[o].k - score[o].d; }, 0) / known.length : 0;
            kills = Math.max(0, Math.min(1, (score[h].k - score[h].d - avg) / CL_CONFIG.fedKills));
        }
        var avgSouls = others.reduce(function (n, o) { return n + souls(o); }, 0) / others.length;
        if (avgSouls >= 3000) soulsPart = Math.max(0, Math.min(1, (souls(h) / avgSouls - 1) / CL_CONFIG.fedSouls));
        var v = Math.min(1, 0.6 * kills + 0.6 * soulsPart + 0.4 * Math.min(kills, soulsPart));
        if (v > 0.05) out[h] = Math.round(v * 20) / 20;
    });
    return out;
}

// "gun", "spirit" or null: what a hero has spent most souls on.
function clLean(owned) {
    var souls = { weapon: 0, spirit: 0, vitality: 0 };
    (owned || []).forEach(function (key) { var p = key.split("|"); souls[p[0]] += 800 * Math.pow(2, p[1] - 1); });
    var sum = souls.weapon + souls.spirit;
    if (sum < CL_CONFIG.leanSouls) return null;
    return souls.weapon >= CL_CONFIG.leanShare * sum ? "gun" : souls.spirit >= CL_CONFIG.leanShare * sum ? "spirit" : null;
}
// Kinds of counter that make no sense against the other build.
var CL_LEAN_DROPS = { gun: ["spirit_safety", "burst_safety"], spirit: ["bullet_safety", "fire_rate_cut", "disarm"] };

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
function clLiveAnswers(hero, owned, stat, avgHp) {
    var live = CL_DATA.live, out = {}, threats, byRole = {}, lean = clLean(owned);
    if ((!owned || !owned.length) && !stat) return out;
    threats = clLiveThreats(hero, owned);
    if (lean) {
        var kind = lean === "gun" ? "weapon|" : "spirit|", seen = threats[lean];
        threats[lean] = { v: Math.max(0.7, seen ? seen.v : 0), items: seen ? seen.items : owned.filter(function (k) { return k.indexOf(kind) === 0; }), lean: lean };
    }
    function level(v) { return Math.max(0, Math.min(1, v)); }
    if (stat) {   // the real numbers beat the guess from the items
        ["bullet", "spirit"].forEach(function (k) {
            var v = level((stat[k] - CL_CONFIG.resistFrom) / (CL_CONFIG.resistFull - CL_CONFIG.resistFrom));
            if (v) threats[k + "_armor"] = { v: v, items: [], stat: k }; else delete threats[k + "_armor"];
        });
        var more = avgHp ? level((stat.hp / avgHp - 1) / CL_CONFIG.healthFull) : 0;
        if (more > (threats.tank ? threats.tank.v : 0)) threats.tank = { v: more, items: [], stat: "health" };
    }
    Object.keys(live.roles).forEach(function (role) {
        var t = live.roles[role].t, v = 0, best = 0, items = [], from = null, build = null;
        if (lean && CL_LEAN_DROPS[lean].indexOf(role) >= 0) return;
        Object.keys(t).forEach(function (k) {
            if (!threats[k]) return;
            var part = t[k] * threats[k].v;
            v += part;
            if (part > best) { best = part; items = threats[k].items; from = threats[k].stat || null; build = threats[k].lean || null; }
        });
        if (v >= CL_CONFIG.liveMin) byRole[role] = { v: Math.min(1, v), items: items.slice(0, 3), stat: from, build: build, why: live.roles[role].label };
    });
    Object.keys(live.answers).forEach(function (item) { if (byRole[live.answers[item]]) out[item] = byRole[live.answers[item]]; });
    return out;
}

// "Melee Charge and Crushing Fists"; items that look the same are named as "Split Shot or Titanic Magazine".
function clJoin(list, word) {
    return list.length < 2 ? list.join("") : list.slice(0, -1).join(", ") + " " + word + " " + list[list.length - 1];
}

function clSlotName(key) {
    var names = CL_DATA.live.slots[key].items.map(function (k) { return clPlain(clName(k, CL_DATA.items[k].name)); });
    return clJoin(names, CL_TEXT[clLang()].or);
}

function clOwnedText(hero, keys) {
    var t = CL_TEXT[clLang()], names = keys.map(clSlotName);
    return clPlain(clName(hero, CL_DATA.heroes[hero].name)) + " " + t.has + " " + clJoin(names, t.and);
}

// What an answer is based on: "40% bullet resist", "gun build" or the first item.
function clStatText(a, stat) {
    return (a.stat === "health" ? clPrice(stat.hp) : stat[a.stat]) + CL_TEXT[clLang()][a.stat];
}
function clCause(a) { return a.build ? CL_TEXT[clLang()].build[a.build] : a.stat ? clStatText(a, a.numbers) : a.items.length ? clSlotName(a.items[0]) : ""; }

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
// `stats`: hero -> max health and resists. A gun build also drops the spirit defence for that hero, and the other way round.
// `ups`: hero -> ability upgrades. A counter that answers an effect an upgrade adds counts less until the enemy has it.
// `ahead`: hero -> 0..1 (clDanger). "threat" puts counters to an enemy who is far ahead first.
function clRank(enemies, sort, owned, stats, ups, ahead) {
    var byItem = {}, known = enemies.filter(function (h) { return stats && stats[h]; });
    var avgHp = known.length > 1 ? known.reduce(function (n, h) { return n + stats[h].hp; }, 0) / known.length : 0;
    enemies.forEach(function (hero) {
        var drops = CL_LEAN_DROPS[clLean(owned && owned[hero])] || [];
        (CL_DATA.counters[hero] || []).forEach(function (c) {
            if (!CL_DATA.items[c.item]) return;
            if (!c.mine && drops.indexOf(CL_DATA.live.answers[c.item]) >= 0) return;
            var f = c.mine ? 1 : clNeedFactor(c.need, ups && ups[hero]), w = c.w * f;
            if (f < CL_CONFIG.upgradeDrop) return;   // e.g. Lady Geist's silence: only once her ult has its second upgrade
            var r = byItem[c.item] || (byItem[c.item] = { item: c.item, score: 0, hits: [], why: c.why, best: 0, live: 0, top: null });
            r.score += w;
            r.hits.push({ hero: hero, why: c.why, abilities: c.abilities || [], w: w });
            if (w > r.best) { r.best = w; r.why = c.why; }
        });
        var answers = clLiveAnswers(hero, owned && owned[hero], stats && stats[hero], avgHp), added = {}, listed = {};
        (CL_DATA.counters[hero] || []).forEach(function (c) { listed[c.item] = true; });
        // Items already listed for this hero first, then cheap ones, so one kind of counter never floods the list.
        Object.keys(answers).filter(function (item) { return CL_DATA.items[item] && !(CL_STATE.off[hero] || {})[item]; }).sort(function (x, y) {
            return (listed[y] ? 1 : 0) - (listed[x] ? 1 : 0) || CL_DATA.items[x].cost - CL_DATA.items[y].cost || (x < y ? -1 : 1);
        }).forEach(function (item) {
            var role = CL_DATA.live.answers[item], n = added[role] = (added[role] || 0) + 1;
            var a = answers[item];
            a.numbers = stats && stats[hero];
            if (!listed[item] && (n > CL_CONFIG.liveNew || a.v < CL_CONFIG.liveHit)) return;
            var r = byItem[item] || (byItem[item] = { item: item, score: 0, hits: [], why: a.why, best: 0, live: 0, top: null });
            var hit = r.hits.filter(function (h) { return h.hero === hero; })[0];
            if (!hit) r.hits.push(hit = { hero: hero, why: a.why, abilities: [], w: 0 });
            hit.live = a;
            r.score += a.v;
            r.live += a.v;
            if (!r.top || a.v > r.top.v) r.top = { hero: hero, v: a.v, items: a.items, why: a.why, stat: a.stat, build: a.build, numbers: a.numbers };
        });
    });
    var rows = Object.keys(byItem).filter(function (k) { return !CL_STATE.bought[k]; }).map(function (k) { return byItem[k]; });

    var lang = clLang();
    function cost(r) { return CL_DATA.items[r.item].cost; }
    function strength(r) { return r.score + (CL_CONFIG.liveRank - 1) * r.live; }
    function strongest(x, y) {
        return y.hits.length - x.hits.length || strength(y) - strength(x) || cost(x) - cost(y) || (x.item < y.item ? -1 : 1);
    }
    // Each countered enemy counts 1 plus what their items add; an enemy far ahead counts up to 1 + fedWeight,
    // in full only for a strong counter (weight 0.6 and up), so a weak one against them doesn't jump to the top.
    function danger(r) {
        return r.hits.reduce(function (n, h) {
            var v = 1 + CL_CONFIG.liveRank * (h.live ? h.live.v : 0), d = (ahead && ahead[h.hero]) || 0;
            return n + v + CL_CONFIG.fedWeight * d * v * Math.min(1, (h.w + (h.live ? h.live.v : 0)) / 0.6);
        }, 0);
    }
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

// The reasons for every countered hero, or only for one.
function clTooltip(row, hero) {
    var lang = clLang();
    return row.hits.filter(function (h) { return !hero || h.hero === hero; }).map(function (h) {
        var line = clName(h.hero, CL_DATA.heroes[h.hero].name) + ": " + h.why[lang];
        var abilities = h.abilities.map(function (a) { return clName(a, CL_DATA.abilities[a] || {}); });
        if (abilities.length) line += " (" + abilities.join(", ") + ")";
        if (!h.live) return line;
        if (h.live.why[lang] !== h.why[lang]) line += "; " + h.live.why[lang];
        if (h.live.stat) return line + " · " + clStatText(h.live, h.live.numbers);
        return h.live.items.length ? line + " · " + clOwnedText(h.hero, h.live.items) : line;
    }).join("<br>");
}

// What a hero is known for: its most distinctive threats and the abilities behind them (from the game files).
function clHeroAbout(hero) {
    var t = CL_TEXT[clLang()], h = CL_DATA.heroes[hero], lines = [clName(hero, h.name)], sc = CL_STATE.score[hero];
    if (sc) lines.push(sc.k + " " + t.kills + " · " + sc.d + " " + t.deaths + (sc.souls ? " · " + clPrice(sc.souls) + " " + t.souls : "") +
        ((CL_STATE.danger[hero] || 0) >= CL_CONFIG.fedFrom ? " · " + t.ahead : ""));
    (h.about || []).forEach(function (a) {
        var abilities = a[1].map(function (k) { return clName(k, CL_DATA.abilities[k] || {}); });
        lines.push("• " + (t.threat[a[0]] || a[0]) + (abilities.length ? " (" + abilities.join(", ") + ")" : ""));
    });
    return lines.join("<br>");
}

// "Team: Heals ×3 · Movement abilities ×2 · 2 gun builds", or "" when nothing stands out.
function clTeamLine(enemies) {
    var t = CL_TEXT[clLang()], count = {}, builds = { gun: 0, spirit: 0 }, parts = [];
    enemies.forEach(function (hero) {
        (CL_DATA.heroes[hero].about || []).forEach(function (a) { count[a[0]] = (count[a[0]] || 0) + 1; });
        var lean = clLean(CL_STATE.owned[hero]);
        if (lean) builds[lean]++;
    });
    Object.keys(count).filter(function (k) { return count[k] >= CL_CONFIG.teamMin; })
        .sort(function (a, b) { return count[b] - count[a] || (a < b ? -1 : 1); }).slice(0, CL_CONFIG.teamMax)
        .forEach(function (k) { parts.push((t.threat[k] || k) + " ×" + count[k]); });
    ["gun", "spirit"].forEach(function (k) { if (builds[k] >= CL_CONFIG.teamMin) parts.push(builds[k] + " " + t.builds[k]); });
    return parts.length ? t.team + ": " + parts.join(" · ") : "";
}

// Hovering a hero icon describes the hero; a click still does what the row does.
function clHeroIcon(parent, hero, size, style, onActivate) {
    var icon = clIcon(parent, CL_DATA.heroes[hero].icon, size, style);
    icon.hittest = true;
    icon.SetPanelEvent("onmouseover", function () { $.DispatchEvent("UIShowTextTooltip", icon, clHeroAbout(hero)); });
    icon.SetPanelEvent("onmouseout", function () { $.DispatchEvent("UIHideTextTooltip"); });
    if (onActivate) icon.SetPanelEvent("onactivate", onActivate);
    return icon;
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
    var why = row.top ? row.top.why[clLang()] + ": " + clCause(row.top) : row.why[clLang()];
    clLabel(text, why, {
        color: row.top ? CL_LIVE_COLOR : "#b8ad9d", fontSize: "13px", width: "100%", height: "17px", textOverflow: "shrink"
    });
    function jump() { clKeepShopFocus(); clJump(row.item); }
    row.hits.forEach(function (h) {
        var icon = clHeroIcon(p, h.hero, 28, { verticalAlign: "center", marginLeft: "2px" }, jump);
        if (row.top && row.top.hero === h.hero) { icon.style.border = "1px solid " + CL_LIVE_COLOR; icon.style.borderRadius = "4px"; }
    });
    clLabel(p, "×" + row.hits.length, {
        color: tier.color, fontSize: "18px", fontWeight: "bold", width: "34px", textAlign: "center", verticalAlign: "center"
    });
    p.hittest = true;   // children are not hit-tested (clMake), except the hero icons
    p.SetPanelEvent("onmouseover", function () { $.DispatchEvent("UIShowTextTooltip", p, clTooltip(row) + "<br><br>" + CL_TEXT[clLang()].go); });
    p.SetPanelEvent("onmouseout", function () { $.DispatchEvent("UIHideTextTooltip"); });
    p.SetPanelEvent("onactivate", jump);
}

// The shop's pages: the class the shop has while one is open, the panel with its cards (the three categories share one),
// Valve's name for the tab, and its button.
var CL_BUILD = { cls: "showingFavorites", page: "ShopModsSelectedBuild", tab: "EShopTab_Build", nav: "FavoritesNav" };
var CL_TABS = {
    weapon: { cls: "showingWeapon", page: "ShopModsFiltered", tab: "EShopTab_Weapon", nav: "WeaponNav" },
    spirit: { cls: "showingTech", page: "ShopModsFiltered", tab: "EShopTab_Spirit", nav: "TechNav" },
    vitality: { cls: "showingArmor", page: "ShopModsFiltered", tab: "EShopTab_Vitality", nav: "ArmorNav" }
};

// The item's card on a page (without a name: any card), or null. Pages keep their cards while they are closed.
function clFindCard(shop, tab, name) {
    var page = shop.FindChildTraverse(tab.page), labels = page ? page.FindChildrenWithClassTraverse("modName") : [];
    for (var i = 0; i < labels.length; i++) {
        var text = clNormName(labels[i].text);
        if (name ? text !== name : !text || text.charAt(0) === "{") continue;   // "{s:mod_name}" = not filled in yet
        var card = labels[i];
        while (card && !card.BHasClass("mod_view")) card = card.GetParent();
        for (var p = card; p && p !== page && p.visible;) p = p.GetParent();   // the game hides cards it doesn't use
        if (card && p === page) return card;
    }
    return null;
}

// Two ways to open a page; the caller checks whether it worked.
function clOpenTab(shop, tab, attempt) {
    if (attempt === 0) { $.DispatchEvent("CitadelSelectShopTab", tab.tab); return; }
    var nav = shop.FindChildTraverse(tab.nav);
    if (nav) $.DispatchEvent("Activated", nav, "mouse");
}

// Shows an item in the shop: in the player's build if it is there, else on its category's page.
// The game fills the build page only when it is first opened, so until then it has to be opened to look.
function clJump(item) {
    var id = ++CL_STATE.jump, data = CL_DATA.items[item], name = clNormName(clName(item, data.name)), tab = null, attempt = 0, waits = 0;
    function step() {
        var shop = CL_STATE.shop;
        if (id !== CL_STATE.jump || !clAlive(shop) || !CL_STATE.shopOpen) return;   // a newer click, or the shop was closed
        try {
            if (!tab) {
                var unknown = !CL_STATE.buildTried && !clFindCard(shop, CL_BUILD);
                tab = unknown || clFindCard(shop, CL_BUILD, name) ? CL_BUILD : CL_TABS[data.slot];
            }
            if (shop.BHasClass(tab.cls)) {
                var card = clFindCard(shop, tab, name);
                if (card) { clFlash(card); return; }
                // Its cards may still be loading. A build that has some is given a moment for the rest; there may be no build at all.
                if (++waits > (tab === CL_BUILD ? clFindCard(shop, tab) ? 3 : 8 : 10)) {
                    if (tab !== CL_BUILD) { clMsg("jump: no card for " + item); return; }
                    CL_STATE.buildTried = true;
                    tab = CL_TABS[data.slot];
                    attempt = waits = 0;
                }
            } else if (attempt > 1) {
                clMsg("jump: could not open " + tab.tab);
                if (tab !== CL_BUILD) return;
                tab = CL_TABS[data.slot];
                attempt = 0;
            } else {
                try { clOpenTab(shop, tab, attempt); } catch (e) { clMsg("jump: way " + attempt + " failed: " + e); }
                attempt++;
            }
            $.Schedule(0.1, step);
        } catch (e) {
            clMsg("error: jump: " + e);
        }
    }
    step();
}

// Scrolls to the card and lets a border blink on it. No box shadow: the game fills the whole panel with it.
// Active items have round top corners, except where Valve puts the cart (left) or the build page's tier corner (right).
function clFlash(card) {
    if (clAlive(CL_STATE.flash)) CL_STATE.flash.DeleteAsync(0);
    var round = card.BHasClass("isActiveItem"), left = round && !card.BHasClass("quickbuy"), right = round && !card.BAscendantHasClass("showingFavorites");
    var frame = CL_STATE.flash = clMake("Panel", card, {
        width: "100%", height: "100%", zIndex: "30", border: "3px solid #ffe27a",
        borderRadius: (left ? "40px " : "2px ") + (right ? "40px" : "2px") + " 2px 2px"
    }, "CounterlensFlash");
    if (typeof card.ScrollParentToMakePanelFit === "function") card.ScrollParentToMakePanelFit(1, false);
    var blinks = 8;
    function blink() {
        if (!clAlive(frame)) return;
        if (!blinks--) { frame.DeleteAsync(0); return; }
        frame.style.opacity = blinks % 2 ? "0.0" : "1.0";
        $.Schedule(0.3, blink);
    }
    $.Schedule(0.6, blink);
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

function clToggle(parent, id, text, onToggle) {
    var b = clMake("Button", parent, {
        height: "24px", padding: "0px 8px", marginRight: "6px", verticalAlign: "center",
        borderRadius: "3px", backgroundColor: "#cdcdcd18", border: "1px solid #ffffff30"
    }, id);
    b.hittest = true;
    b.hittestchildren = false;
    clLabel(b, text, { color: "#ffefd7", fontSize: "13px", verticalAlign: "center" });
    b.SetPanelEvent("onmouseover", function () { b.style.brightness = "1.4"; });
    b.SetPanelEvent("onmouseout", function () { b.style.brightness = "1"; });
    b.SetPanelEvent("onactivate", function () { clKeepShopFocus(); $.Schedule(0, onToggle); });   // not while its own click is handled
}

// "offence": used against the enemy (Slowing Hex). "defence": protects you (Spirit Resilience).
function clFilter(rows) {
    if (CL_STATE.show === "all") return rows;
    return rows.filter(function (r) { return (CL_DATA.live.defence.indexOf(r.item) >= 0) === (CL_STATE.show === "defence"); });
}

function clRender(root, enemies) {
    var t = CL_TEXT[clLang()];
    var rows = clFilter(clRank(enemies, CL_STATE.sort, CL_STATE.owned, CL_STATE.stats, CL_STATE.ups, CL_STATE.danger));   // the shop cards and the button follow it too
    root.RemoveAndDeleteChildren();
    clRenderButton(clFilter(clRank(enemies, "strongest", CL_STATE.owned, CL_STATE.stats, CL_STATE.ups)));
    CL_STATE.cards = {};   // localized item name -> row of the list
    rows.forEach(function (row) {
        CL_STATE.cards[clNormName(clName(row.item, CL_DATA.items[row.item].name))] = row;
    });
    var head = clMake("Panel", root, { width: "100%", height: "28px", paddingLeft: "8px", paddingRight: "8px", flowChildren: "right" });
    var title = clLabel(head, t.title, {
        color: "#ffefd7", fontSize: "18px", fontWeight: "bold", width: "fill-parent-flow(1.0)", verticalAlign: "center", textOverflow: "shrink"   // two buttons and six icons share the row
    });
    if (!enemies.length) {
        clLabel(root, t.none, { color: "#b8ad9d", fontSize: "15px", marginLeft: "8px" });
        return;
    }
    clToggle(head, "CounterlensShow", t.show[CL_STATE.show], function () {
        CL_STATE.show = CL_SHOWS[(CL_SHOWS.indexOf(CL_STATE.show) + 1) % CL_SHOWS.length];
        clRender(root, enemies);
    });
    clToggle(head, "CounterlensSort", t.sort[CL_STATE.sort], function () {
        CL_STATE.sort = CL_SORTS[(CL_SORTS.indexOf(CL_STATE.sort) + 1) % CL_SORTS.length];
        clRender(root, enemies);
    });
    enemies.forEach(function (h) {
        var fed = (CL_STATE.danger[h] || 0) >= CL_CONFIG.fedFrom;   // far ahead of their team: red frame
        clHeroIcon(head, h, 26, { verticalAlign: "center", marginLeft: "3px", borderRadius: "3px", border: (fed ? "2px solid #ff3b30" : "0px solid #00000000") });
    });
    title.text = t.title + " (" + rows.length + ")";
    var team = clTeamLine(enemies), teamHeight = team ? 20 : 0;
    if (team) clMake("Label", root, { color: "#b8ad9d", fontSize: "13px", width: "100%", height: "18px", marginTop: "2px",
        paddingLeft: "8px", paddingRight: "8px", textOverflow: "shrink" }, "CounterlensTeam").text = team;   // a panel's id is read-only
    // Side padding keeps the rows' glow from being clipped and leaves room for the scroll bar.
    var list = clMake("Panel", root, {
        width: "100%", flowChildren: "down", overflow: "squish scroll", padding: "4px 16px 0px 8px",
        height: 4 + Math.min(rows.length * (CL_CONFIG.rowHeight + CL_CONFIG.rowGap),
            CL_CONFIG.visibleRows * (CL_CONFIG.rowHeight + CL_CONFIG.rowGap) - teamHeight) + "px"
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
// Clicks must reach the card (buy, queue): the mark ignores the mouse, and its hero icons only listen for hovering, never for clicks.
// `copy`: the enlarged card the game lays over a hovered one. It only shows the marks; the mouse stays with the card below.
function clMarkCard(card, name, copy) {
    var row = CL_STATE.cards[name], heroes = row ? row.hits.map(function (h) { return h.hero; }) : [];
    var mark = card.FindChild("CounterlensMark"), count = heroes.length;
    if (!count && !mark) return;
    var buyable = clBuyable(card), look = count ? name + "|" + heroes.join(",") + (buyable ? "" : "|dim") : "";
    if (mark && mark.GetAttributeString("look", "") === look) return;
    if (!mark) {
        mark = clMake("Panel", card, { width: "100%", height: "100%", zIndex: "20", borderRadius: "3px" }, "CounterlensMark");
        clLabel(mark, "", {
            horizontalAlign: "left", verticalAlign: "top", marginTop: "20px", padding: "0px 3px", fontSize: "13px", fontWeight: "bold",
            backgroundColor: "#171412e6", borderRadius: "0px 3px 3px 0px"
        });
        // Over the picture's lower edge. Not over the card's edge: the game cuts that off, and two-line names reach down there.
        clMake("Panel", mark, {
            horizontalAlign: "center", verticalAlign: "bottom", marginBottom: CL_CONFIG.cardIconUp + "px", flowChildren: "right"
        });
    }
    mark.SetAttributeString("look", look);
    mark.visible = !!count;
    var tier = count ? CL_TIERS[Math.min(count, CL_TIERS.length - 1)] : null;
    var framed = count >= CL_CONFIG.frameFrom;   // below that only the number
    if (!copy) clHideCardTip();
    card.style.boxShadow = framed && buyable && tier.glow ? "hollow " + tier.glow : null;   // hollow: else it fills cards the game dims
    if (!tier) return;
    mark.style.border = (framed ? "2px solid " : "0px solid ") + tier.color;
    var label = mark.GetChild(0);
    label.text = "×" + count;
    label.style.color = tier.color;
    clCardHeroes(mark.GetChild(1), name, heroes, copy);
}

// An icon that is redrawn or closed with the shop gets no "mouse out".
function clHideCardTip() {
    if (CL_STATE.cardTip) $.DispatchEvent("UIHideTextTooltip");
    CL_STATE.cardTip = false;
}

function clCardHeroes(box, name, heroes, copy) {
    box.RemoveAndDeleteChildren();
    if (!CL_CONFIG.cardIcon) return;
    var tooWide = heroes.length * CL_CONFIG.cardIcon - CL_CONFIG.cardWidth, shift = tooWide > 0 ? tooWide / (heroes.length - 1) : 0;
    heroes.forEach(function (h, i) {
        var icon = clIcon(box, CL_DATA.heroes[h].icon, CL_CONFIG.cardIcon, {
            backgroundColor: "#171412", borderRadius: "3px", marginLeft: (i ? -shift.toFixed(1) : 0) + "px"
        });
        if (copy) return;
        icon.hittest = true;
        icon.SetPanelEvent("onmouseover", function () {
            var row = CL_STATE.cards[name], text = row && clTooltip(row, h);   // looked up now: enemy items change the reasons
            if (!text || clAlive(CL_STATE.details)) return;   // the item description shows the reasons, above this
            CL_STATE.cardTip = true;
            $.DispatchEvent("UIShowTextTooltip", icon, text);
        });
        icon.SetPanelEvent("onmouseout", clHideCardTip);
    });
}

// The shop's cards carry no item id, but their name label holds the localized item name.
// The game reuses card panels for other items, so every card is checked again each time.
function clHighlight(shop, on) {
    if (!CL_CONFIG.highlight || CL_STATE.highlightFailed) return;
    try {
        if (!clAlive(CL_STATE.copy)) {   // made by the game at the first hover, outside the shop
            var top = shop;
            while (top.GetParent()) top = top.GetParent();
            CL_STATE.copy = top.FindChildTraverse("CitadelModHoverTooltip");
            if (CL_STATE.copy) clMsg("hover copy found");
        }
        CL_STATE.marked = [];
        shop.FindChildrenWithClassTraverse("modName").forEach(function (label) {
            var card = label;
            while (card && !card.BHasClass("mod_view")) card = card.GetParent();
            if (!card) return;
            clMarkCard(card, on ? clNormName(label.text) : "");
            var mark = card.FindChild("CounterlensMark");
            if (mark && mark.visible) CL_STATE.marked.push(card);
        });
    } catch (e) {
        CL_STATE.highlightFailed = true;   // the list itself keeps working
        clMsg("error: highlighting switched off: " + e + " " + (e && e.stack ? e.stack : ""));
    }
}

function clMarkCopy(on) {
    if (!CL_CONFIG.highlight || CL_STATE.highlightFailed || !clAlive(CL_STATE.copy)) return;
    try {
        var card = CL_STATE.copy.FindChildTraverse("ModView"), label = card && card.FindChildrenWithClassTraverse("modName")[0];
        if (label) clMarkCard(card, on ? clNormName(label.text) : "", true);
        clFitHovered();
    } catch (e) {
        CL_STATE.highlightFailed = true;
        clMsg("error: highlighting switched off: " + e + " " + (e && e.stack ? e.stack : ""));
    }
}

// The copy only shows the icons, the mouse hits those of the card below it. So those grow to the copy's size, hidden behind it.
function clFitHovered() {
    var over = CL_STATE.marked.filter(function (c) { return clAlive(c) && c.BHasHoverStyle(); })[0] || null;
    if (over === CL_STATE.grown) return;
    [[CL_STATE.grown, "1.0"], [over, String(CL_CONFIG.copyScale)]].forEach(function (x) {
        var mark = clAlive(x[0]) && x[0].FindChild("CounterlensMark");
        if (mark) mark.style.preTransformScale2d = x[1];
    });
    CL_STATE.grown = over;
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
    var enemies = clReadEnemies(), owned = clReadOwned(enemies), bought = clReadBought(CL_STATE.shop), stats = clReadStats(enemies);
    var ups = clReadUpgrades(), score = clReadScore(enemies), danger = clDanger(enemies, score, owned), boughtSig = Object.keys(bought).sort().join(",");
    var sig = $.Language() + "|" + enemies.join(","), itemSig = JSON.stringify([owned, stats, danger, enemies.map(function (h) { return ups[h] || null; })]);
    if (sig === CL_STATE.sig && boughtSig === CL_STATE.boughtSig && (itemSig === CL_STATE.itemSig || (!justOpened && clReading(root)))) return;
    if (sig !== CL_STATE.sig) CL_STATE.buildTried = false;   // new match, new build
    if (sig !== CL_STATE.sig) clMsg("enemies: " + (enemies.join(", ") || "none yet"));
    enemies.forEach(function (h) {
        if (String(owned[h] || "") !== String(CL_STATE.owned[h] || "")) clMsg("items " + h + ": " + (owned[h] || []).join(", "));
    });
    CL_STATE.sig = sig;
    CL_STATE.bought = bought;
    CL_STATE.boughtSig = boughtSig;
    CL_STATE.itemSig = itemSig;
    enemies.forEach(function (h) {
        var a = JSON.stringify(stats[h]);
        if (a !== JSON.stringify(CL_STATE.stats[h])) clMsg("stats " + h + ": " + (a || "none"));
    });
    enemies.forEach(function (h) {
        if (String(ups[h] || "") !== String(CL_STATE.ups[h] || "")) clMsg("upgrades " + h + ": " + (ups[h] || []).join(","));
    });
    CL_STATE.owned = owned;
    CL_STATE.stats = stats;
    enemies.forEach(function (h) {
        if ((danger[h] || 0) !== (CL_STATE.danger[h] || 0)) clMsg("ahead " + h + ": " + (danger[h] || 0) + " " + JSON.stringify(score[h] || null));
    });
    CL_STATE.ups = ups;
    CL_STATE.score = score;
    CL_STATE.danger = danger;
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
    if (!shopOpen) {
        clHideCardTip();
        return;
    }
    var root = CL_STATE.root;
    CL_STATE.ticks++;
    if (justOpened || CL_STATE.sig === null || CL_STATE.ticks % CL_CONFIG.enemyEvery === 0) clRefreshEnemies(root, justOpened);
    // Stays on while the Quick Buy list is open; the Counters button switches list and highlights off together.
    if (justOpened || CL_STATE.ticks % CL_CONFIG.highlightEvery === 0) clHighlight(shop, CL_STATE.open);
    clMarkCopy(CL_STATE.open);   // every time, so the marks don't blink when a card is hovered
    clMarkDetails(CL_STATE.open);
}

// Valve's item description (citadel_tooltip_mod_details) lies on top of everything in the shop, so the reasons go
// into it, under "Purchased ... in x% of matches". Found once the game has made it; any error switches only this off.
function clMarkDetails(on) {
    if (CL_STATE.detailsFailed) return;
    try {
        var tip = CL_STATE.details;
        if (!clAlive(tip)) {
            if (CL_STATE.ticks % CL_CONFIG.highlightEvery !== 0) return;
            var top = CL_STATE.shop;
            while (top.GetParent()) top = top.GetParent();
            tip = top.FindChildTraverse("ModTooltipContainer");
            if (!tip || !tip.FindChildTraverse("ModName")) return;
            CL_STATE.details = tip;
            clMsg("item description found");
        }
        var box = tip.FindChild("CounterlensReasons"), name = tip.FindChildTraverse("ModName");
        var row = on && clShown(tip) && name ? CL_STATE.cards[clNormName(name.text)] : null;
        if (!row) { if (box) box.visible = false; return; }
        if (!box) {
            box = clMake("Panel", tip, { width: "100%", flowChildren: "down", padding: "6px 14px 8px 14px", backgroundColor: "#171412cc" }, "CounterlensReasons");
            var pop = tip.FindChild("PopularityContainer");
            if (pop) tip.MoveChildAfter(box, pop);
            clLabel(box, "", { fontSize: "15px", fontWeight: "bold", marginBottom: "2px" });
            clLabel(box, "", { fontSize: "15px", color: "#e0d6c4", width: "100%" }).html = true;
        }
        var tier = CL_TIERS[Math.min(row.hits.length, CL_TIERS.length - 1)], text = clTooltip(row);
        box.GetChild(0).text = "CounterLens ×" + row.hits.length;
        box.GetChild(0).style.color = tier.color;
        if (box.GetChild(1).text !== text) box.GetChild(1).text = text;
        box.visible = true;
    } catch (e) {
        CL_STATE.detailsFailed = true;
        clMsg("error: reasons in the item description switched off: " + e + " " + (e && e.stack ? e.stack : ""));
    }
}

// TEST BUILD ONLY: what the HUD shows about ability levels and the Street Brawl draft. Logs only changes; any error
// switches it off for good. Never clicks or changes anything.
var CL_PROBE = { last: {}, off: false, at: 0 };
var CL_PROBE_CLASSES = ["active", "Active", "upgraded", "Upgraded", "filled", "Filled", "purchased", "on", "On", "enabled",
    "unlocked", "Unlocked", "isUpgraded", "Selected", "selected", "level1", "Level1", "pipActive", "PipActive"];
function clProbeLog(key, text) {
    if (CL_PROBE.last[key] === text) return;
    CL_PROBE.last[key] = text;
    clMsg("PROBE " + key + ": " + text);
}
function clProbeClasses(p) {
    return CL_PROBE_CLASSES.filter(function (c) { return p.BHasClass(c); }).join("+");
}
function clProbe() {
    var hud = $.GetContextPanel();
    while (hud.GetParent()) hud = hud.GetParent();
    clProbeLog("mode", "streetbrawl=" + hud.BHasClass("gStreetBrawl") + " pve=" + hud.BHasClass("gPVE"));
    var bar = $.GetContextPanel().GetParent();
    ["TeamFriendly", "TeamEnemy"].forEach(function (id) {
        var team = bar.FindChild(id), cards = team && team.FindChildTraverse("PlayersContainer");
        for (var i = 0; cards && i < cards.GetChildCount(); i++) {
            var card = cards.GetChild(i), badge = card.FindChildTraverse("HeroBadge"), hero = badge && CL_DATA.heroIds[String(badge.heroid)];
            if (!hero) continue;
            var who = (card.BHasClass("LocalPlayer") ? "ME " : "") + hero, parts = [];
            var lvl = card.FindChildrenWithClassTraverse("HeroLevelLabel")[0];
            parts.push("lvl=" + (lvl ? String(lvl.text) : "?"));
            for (var n = 1; n <= 4; n++) {
                var b = card.FindChildTraverse("AbilityButton" + n);
                if (!b) { parts.push(n + ":none"); continue; }
                var label = b.FindChildrenWithClassTraverse("abilityLevelCounter")[0], box = b.FindChildTraverse("AbilityLevelContainer");
                var pips = [1, 2, 3].map(function (k) {
                    var pip = b.FindChildTraverse("Pip" + k);
                    return pip ? (pip.visible ? "v" : "h") + (clProbeClasses(pip) ? "[" + clProbeClasses(pip) + "]" : "") : "-";
                }).join("/");
                parts.push(n + ":" + (b.visible ? "" : "hidden,") + "label=" + (label ? String(label.text) : "?") + (box && !box.visible ? "(h)" : "") +
                    ",pips=" + pips + (clProbeClasses(b) ? ",btn[" + clProbeClasses(b) + "]" : ""));
            }
            if (card.BHasClass("LocalPlayer")) parts.push("items=" + clReadItems(card).join(" "));
            clProbeLog("abilities " + who, parts.join(" | "));
        }
    });
    var title = hud.FindChildTraverse("DraftTitle");
    if (!title) { clProbeLog("draft", "none"); return; }
    var draft = title, chain = [];
    while (draft && draft.paneltype !== "CitadelItemDraftPanel") draft = draft.GetParent();
    for (var a = draft; a && chain.length < 8; a = a.GetParent()) chain.push((a.id || "-") + ":" + a.paneltype);
    clProbeLog("draft panel", chain.join(" < ") + " shown=" + clShown(title));
    if (!draft || !clShown(title)) return;
    function text(id) { var l = draft.FindChildTraverse(id); return l ? String(l.text) + (l.visible ? "" : "(h)") : "?"; }
    var opts = clFindAll(draft, "ItemName", [], 0).map(function (name) {
        var o = name.GetParent();
        function on(id) { var x = o.FindChildTraverse(id); return x && x.visible ? id.replace("Indicator", "") + " " : ""; }
        return String(name.text) + " [" + on("RareIndicator") + on("LegendaryIndicator") + on("EnhancedIndicator") + on("BonusIndicator") +
            (o.visible ? "" : "hidden ") + o.paneltype + "]";
    });
    clProbeLog("draft", "count=" + text("CountLabel") + " rerolls=" + text("ReRollCount") + " " + text("Enhancements") + " options: " + opts.join("; "));
}
function clSafeProbe(dt) {
    if (!CL_CONFIG.probe || CL_PROBE.off) return;
    CL_PROBE.at += dt;
    if (CL_PROBE.at < CL_CONFIG.probeEvery) return;
    CL_PROBE.at = 0;
    try { clProbe(); } catch (e) { CL_PROBE.off = true; clMsg("PROBE error, switched off: " + e); }
}

// ---- Street Brawl: no shop and no list. The draft offers three items; each gets a mark: how many enemies it answers and
// why, or that it fits the own build. The best of the three gets a ring. Read only: the mark never takes the mouse.
var CL_DRAFT = { title: null, panel: null, look: 0, sig: "", ticks: 0, names: null, failed: false, marks: [] };

function clFindAll(p, id, out, depth) {
    if (!p || depth > 14) return out;
    for (var i = 0; i < p.GetChildCount(); i++) {
        var c = p.GetChild(i);
        if (c.id === id) out.push(c);
        clFindAll(c, id, out, depth + 1);
    }
    return out;
}

// localized item name (any language in the data) -> key, shop and draft-only items
function clDraftKey(text) {
    if (!CL_DRAFT.names) {
        CL_DRAFT.names = {};
        [CL_DATA.items, CL_DATA.brawl || {}].forEach(function (set) {
            Object.keys(set).forEach(function (k) {
                Object.keys(set[k].name).forEach(function (l) { CL_DRAFT.names[clNormName(set[k].name[l])] = k; });
            });
        });
    }
    return CL_DRAFT.names[clNormName(text)] || null;
}

// "gun", "spirit" or null for the local player: from the items, else from the hero and the abilities they upgraded.
function clMyLean() {
    var me = CL_STATE.me, lean = clLean(CL_STATE.myItems);
    if (lean || !me) return lean;
    var base = (CL_DATA.live && CL_DATA.live.heroes[me]) || {}, slots = (CL_DATA.heroes[me] || {}).slots || {}, ups = CL_STATE.ups[me] || [];
    function points(kind) { return (slots[kind] || []).reduce(function (n, s) { return n + (ups[s - 1] || 0); }, 0); }
    var gun = (base.gun || 0) + 0.1 * points("gun"), spirit = (base.spirit || 0) + 0.1 * points("spirit");
    return gun >= spirit + 0.2 ? "gun" : spirit >= gun + 0.2 ? "spirit" : null;
}

// { hits, score, why, fit } of one offered item against the enemies, their items, stats and upgrades.
function clDraftScore(key, enemies, rows, lean) {
    var out = { hits: [], score: 0, why: null, fit: false }, best = 0;
    if (CL_DATA.brawl && CL_DATA.brawl[key]) {
        (CL_DATA.brawlCounters.items[key] || []).forEach(function (c) {   // [hero, w, role, need?]
            var h = c[0], f = clNeedFactor(c[3], CL_STATE.ups[h]), w = c[1] * f;
            if (enemies.indexOf(h) < 0 || f < CL_CONFIG.upgradeDrop) return;
            out.hits.push(h);
            out.score += w;
            if (w > best) { best = w; out.why = CL_DATA.brawlCounters.why[c[2]]; }
        });
    } else if (rows[key]) {
        var r = rows[key];
        out.hits = r.hits.map(function (h) { return h.hero; });
        out.score = r.score + (CL_CONFIG.liveRank - 1) * r.live;
        out.why = r.top && r.top.v > r.best ? r.top.why : r.why;
    }
    var slot = (CL_DATA.items[key] || CL_DATA.brawl[key]).slot;
    out.fit = !!lean && slot === (lean === "gun" ? "weapon" : "spirit");
    if (out.fit) out.score += CL_CONFIG.draftFit;
    return out;
}

function clDraftMark(option, a, best) {
    var mark = option.FindChild("CounterlensDraftMark"), t = CL_TEXT[clLang()], shown = !!a && (a.hits.length > 0 || a.fit);
    if (!mark && !shown) return;
    if (!mark) {
        mark = clMake("Panel", option, { width: "100%", height: "100%", zIndex: "20" }, "CounterlensDraftMark");
        CL_DRAFT.marks.push(mark);
        clMake("Panel", mark, { width: "100%", height: "100%", borderRadius: "50%" });   // ring of the best pick
        // above the circle (the option draws outside its box: overflow noclip), clear of Valve's BONUS and RARE badges
        var above = clMake("Panel", mark, { width: "100%", height: "80px", marginTop: "-84px" });
        var pill = clMake("Panel", above, {
            horizontalAlign: "center", verticalAlign: "bottom", maxWidth: "380px", flowChildren: "down",
            padding: "3px 10px", backgroundColor: "#171412e6", borderRadius: "6px"
        });
        var line = clMake("Panel", pill, { horizontalAlign: "center", flowChildren: "right" });
        clLabel(line, "", { fontSize: "22px", fontWeight: "bold", verticalAlign: "center", textOverflow: "shrink" });
        clMake("Panel", line, { flowChildren: "right", verticalAlign: "center", marginLeft: "6px" });
        clLabel(pill, "", { fontSize: "18px", color: "#b8ad9d", horizontalAlign: "center", textOverflow: "shrink" });
    }
    mark.visible = shown;
    if (!shown) return;
    var tier = CL_TIERS[Math.max(1, Math.min(a.hits.length, CL_TIERS.length - 1))], lang = clLang();
    var ring = mark.GetChild(0), pill = mark.GetChild(1).GetChild(0), line = pill.GetChild(0), label = line.GetChild(0), icons = line.GetChild(1), sub = pill.GetChild(1);
    ring.style.border = best ? "5px solid " + CL_BEST.color : "0px solid " + CL_BEST.color;   // own colour: Valve's rings are grey
    ring.style.boxShadow = best ? "hollow " + CL_BEST.glow : null;
    label.text = (best ? "★ " : "") + (a.hits.length ? "×" + a.hits.length + " " + clPlain(a.why ? a.why[lang] || a.why.en : "") : t.draftFit + " " + t.build[clMyLean()]);
    label.style.color = a.hits.length ? tier.color : "#e0d6c4";
    icons.RemoveAndDeleteChildren();
    a.hits.slice(0, 6).forEach(function (h) { clIcon(icons, CL_DATA.heroes[h].icon, 24, { marginLeft: "2px", borderRadius: "3px" }); });
    sub.text = a.hits.length && a.fit ? t.draftFit + " " + t.build[clMyLean()] : "";
    sub.visible = !!sub.text;
}

function clDraftUpdate() {
    if (CL_DRAFT.failed || !CL_DATA.brawlCounters) return;
    if (!clAlive(CL_DRAFT.title)) {   // searching the whole HUD is slow: only every few seconds until found
        if (CL_DRAFT.look-- > 0) return;
        CL_DRAFT.look = 8;
        var hud = $.GetContextPanel();
        while (hud.GetParent()) hud = hud.GetParent();
        CL_DRAFT.title = hud.FindChildTraverse("DraftTitle");
        for (CL_DRAFT.panel = CL_DRAFT.title; CL_DRAFT.panel && CL_DRAFT.panel.paneltype !== "CitadelItemDraftPanel"; ) CL_DRAFT.panel = CL_DRAFT.panel.GetParent();
        if (!CL_DRAFT.panel) { CL_DRAFT.title = null; return; }
    }
    if (!clShown(CL_DRAFT.title)) {   // draft closed: other screens (the Broker) reuse these panels, so no mark may stay
        if (CL_DRAFT.sig) CL_DRAFT.marks.forEach(function (m) { if (clAlive(m)) m.visible = false; });
        CL_DRAFT.sig = "";
        return;
    }
    var options = clFindAll(CL_DRAFT.panel, "ItemName", [], 0).map(function (name) { return { panel: name.GetParent(), key: clDraftKey(name.text), name: String(name.text) }; });
    var fresh = CL_DRAFT.ticks++ % CL_CONFIG.draftEvery === 0;
    if (fresh) {
        var enemies = clReadEnemies();
        CL_STATE.ups = clReadUpgrades();
        CL_DRAFT.enemies = enemies;
        CL_DRAFT.owned = clReadOwned(enemies);
        CL_DRAFT.stats = clReadStats(enemies);
    }
    var sig = JSON.stringify([options.map(function (o) { return o.key; }), CL_DRAFT.enemies, CL_DRAFT.owned, CL_DRAFT.stats, CL_STATE.ups, CL_STATE.myItems]);
    if (sig === CL_DRAFT.sig) return;
    CL_DRAFT.sig = sig;
    var rows = {}, lean = clMyLean();
    clRank(CL_DRAFT.enemies || [], "strongest", CL_DRAFT.owned, CL_DRAFT.stats, CL_STATE.ups).forEach(function (r) { rows[r.item] = r; });
    var scores = options.map(function (o) { return o.key ? clDraftScore(o.key, CL_DRAFT.enemies || [], rows, lean) : null; });
    if (scores.every(function (a) { return a && a.fit; })) scores.forEach(function (a) { a.fit = false; a.score -= CL_CONFIG.draftFit; });   // all fit: says nothing
    var top = scores.reduce(function (m, a) { return a && a.score > m ? a.score : m; }, 0);
    options.forEach(function (o, i) {
        var a = scores[i];
        clDraftMark(o.panel, a, !!a && top > 0 && a.score === top && scores.filter(function (b) { return b && b.score === top; }).length === 1);
    });
    clMsg("draft: " + options.map(function (o, i) { var a = scores[i]; return (o.key || "unknown '" + o.name + "'") + (a ? " x" + a.hits.length + " " + a.score.toFixed(2) + (a.fit ? " fit" : "") : ""); }).join("; "));
}

function clSafeDraft() {
    try {
        clDraftUpdate();
    } catch (e) {
        CL_DRAFT.failed = true;   // the draft marks only: the shop part keeps running
        clMsg("error: draft marks switched off: " + e + " " + (e && e.stack ? e.stack : ""));
    }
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
    clSafeDraft();
    clSafeProbe(CL_STATE.shopOpen ? CL_CONFIG.pollOpen : CL_CONFIG.pollClosed);
    if (CL_STATE.errors >= 5) { clMsg("stopped after repeated errors"); return; }   // never spam or break the HUD
    $.Schedule(CL_STATE.shopOpen ? CL_CONFIG.pollOpen : CL_CONFIG.pollClosed, clLoop);
}

// The host layout is instantiated once per team; run in one of them only.
if ($.GetContextPanel().id === "TeamEnemy") {
    if (typeof CL_DATA === "undefined") {
        clMsg("error: CL_DATA missing (counterlens_data.vjs_c not loaded)");
    } else {
        clMsg("loaded, data build " + CL_DATA.build);
        try { clApplyPicks(typeof CL_PICKS === "undefined" ? null : CL_PICKS); } catch (e) { clMsg("error: own picks ignored: " + e); }
        $.Schedule(1.0, clLoop);
    }
}
