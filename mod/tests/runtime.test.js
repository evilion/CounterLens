// Runs counterlens.js + the generated data against a minimal fake Panorama. `node --test mod/tests/`
const test = require("node:test"), assert = require("node:assert"), fs = require("node:fs"), vm = require("node:vm"), path = require("node:path");
const dir = path.join(__dirname, "../panorama/scripts");

class P {
    constructor(type, parent, id) { Object.assign(this, { type, id: id || "", kids: [], cls: new Set(), style: {}, visible: true, ev: {}, parent, ok: true }); if (parent) parent.kids.push(this); }
    GetParent() { return this.parent || null; }
    GetChildCount() { return this.kids.length; }
    GetChild(i) { return this.kids[i]; }
    BHasClass(c) { return this.cls.has(c); }
    BHasHoverStyle() { return false; }
    IsValid() { return this.ok; }
    FindChildTraverse(id) { for (const k of this.kids) { if (k.id === id) return k; const r = k.FindChildTraverse(id); if (r) return r; } return null; }
    BAscendantHasClass(c) { for (let p = this; p; p = p.parent) if (p.cls.has(c)) return true; return false; }
    FindChildrenWithClassTraverse(c) { return this.kids.flatMap(k => [...(k.cls.has(c) ? [k] : []), ...k.FindChildrenWithClassTraverse(c)]); }
    SetAttributeString(k, v) { this.attr = { ...this.attr, [k]: v }; }
    GetAttributeString(k, d) { return this.attr?.[k] ?? d; }
    FindChild(id) { return this.kids.find(k => k.id === id) || null; }
    RemoveAndDeleteChildren() { this.kids = []; }
    DeleteAsync() { this.ok = false; this.parent.kids = this.parent.kids.filter(k => k !== this); }
    SetImage(s) { assert.match(s, /^s2r:\/\/panorama\/images\/.*_(psd|png)\.vtex$/); this.img = s; }
    SetPanelEvent(n, f) { this.ev[n] = f; }
    SetDisableFocusOnMouseDown(v) { this.keepsFocus = v; }
    SetFocus() { P.focus = this; }
    BHasKeyFocus() { return P.focus === this; }
    BHasDescendantKeyFocus() { for (let p = P.focus?.parent; p; p = p.parent) if (p === this) return true; return false; }
    texts() { return [this.text, ...this.kids.flatMap(k => k.texts())].filter(Boolean); }
}

function setup({ friendly, enemy, localIn = "TeamFriendly", lang = "english", toggleArgs = 1, picks }) {
    const hud = new P("Panel", null, "CitadelHudRoot"), shop = new P("Panel", hud, "CitadelHudHeroShop"), qb = new P("Panel", hud, "CitadelHudQuickbuy");
    shop.cls.add("gShopOpen");
    new P("Panel", new P("Panel", qb, "SummaryContainer"), "QuickbuyShopSummary");
    // hud_playerintents uses the same ids as the top bar and comes first in the tree.
    const intents = new P("Panel", hud, "HudPlayerIntents");
    for (const id of ["TeamFriendly", "TeamEnemy"]) new P("Panel", new P("Panel", intents, id), "PlayersContainer");
    const bar = new P("Panel", hud, "TeamsContainer"), teams = {};
    for (const [id, ids] of [["TeamFriendly", friendly], ["TeamEnemy", enemy]]) {
        teams[id] = new P("Panel", bar, id);
        const c = new P("Panel", teams[id], "PlayersContainer");
        ids.forEach((h, i) => { const card = new P("Panel", c, "c" + i); if (id === localIn && i === 0) card.cls.add("LocalPlayer"); new P("Panel", card, "HeroBadge").heroid = h; });
    }
    let next; const timers = []; const msgs = [], events = [];
    const $ = { Msg: m => msgs.push(m), GetContextPanel: () => teams.TeamEnemy, Schedule: (t, f) => { if (f.name === "clLoop") next = f; else timers.push(f); }, Language: () => lang, Localize: t => t, CreatePanel: (t, p, id) => new P(t, p, id), DispatchEvent: (...a) => { events.push(a); if (a[0] === "CitadelQuickbuyToggleShopQueue" && a.length === toggleArgs) qb.cls.delete("gQuickbuyShopShowQueue"); } };
    const ctx = vm.createContext({ $ });
    for (const f of ["counterlens_data.js", "counterlens_picks.js", "counterlens.js"]) {
        vm.runInContext(fs.readFileSync(path.join(dir, f), "utf8"), ctx);
        if (picks && f === "counterlens_picks.js") ctx.CL_PICKS = { heroes: picks };
    }
    const tick = () => { const f = next; next = null; f(); };
    tick();
    return { timers, button: () => qb.FindChildTraverse("CounterlensButton"), hud, shop, qb, teams, msgs, events, tick, ctx, root: () => qb.FindChildTraverse("CounterlensRoot") };
}
const ids = ctx => Object.fromEntries(Object.entries(ctx.CL_DATA.heroIds).map(([i, k]) => [k, Number(i)]));
const all = ids(setup({ friendly: [0], enemy: [0] }).ctx);
const six = ["hero_lash", "hero_viper", "hero_kelvin", "hero_yamato", "hero_haze", "hero_inferno"].map(h => all[h]);
const noErrors = s => assert.deepEqual(s.msgs.filter(m => /error/.test(m)), []);

test("lists items grouped by reason, then by price", () => {
    const s = setup({ friendly: [all.hero_ratking], enemy: six }); noErrors(s);
    for (let i = 0; i < 2; i++) { s.root().FindChildTraverse("CounterlensSort").ev.onactivate(); s.timers.splice(0).forEach(f => f()); }
    const list = s.root().FindChildTraverse("CounterlensList"), rows = list.kids;
    assert.ok(rows.length > 9); assert.equal(list.style.height, "427px"); assert.equal(list.hittest, true);
    assert.ok(s.root().texts().includes(`Counters (${rows.length})`));
    const info = rows.map(r => { const [, price, why, n] = r.texts(); return { why, price: Number(price.replace(",", "")), n: Number(n.slice(1)) }; });
    const order = [...new Set(info.map(i => i.why))];
    assert.equal(info.filter((x, i) => i && x.why !== info[i - 1].why).length, order.length - 1, "each reason is one block");
    info.forEach((x, i) => { if (i && x.why === info[i - 1].why) assert.ok(x.price >= info[i - 1].price); });
    assert.deepEqual(order, [...order].sort());
    rows[0].ev.onmouseover(); assert.equal(s.events.at(-1)[0], "UIShowTextTooltip"); assert.ok(!/undefined/.test(s.events.at(-1)[2]));
});
test("enemy is the team without the local player", () => {
    const s = setup({ friendly: [all.hero_lash], enemy: [all.hero_haze], localIn: "TeamEnemy" }); noErrors(s);
    assert.match(s.root().kids[0].kids.at(-1).img, /lash/);
});
test("hideout: no heroes yet, then they load", () => {
    const s = setup({ friendly: [all.hero_ratking], enemy: [0] }); noErrors(s);
    assert.ok(s.root().texts().includes("Waiting for enemy heroes"));
    s.teams.TeamEnemy.FindChildTraverse("HeroBadge").heroid = all.hero_lash; for (let i = 0; i < 10; i++) s.tick();
    assert.ok(s.root().texts().includes("Slowing Hex"));
});
test("hidden while the Quick Buy list is open or the shop is closed", () => {
    const s = setup({ friendly: [1], enemy: six });
    s.qb.cls.add("gQuickbuyShopShowQueue"); s.tick(); assert.equal(s.root().visible, false);
    s.qb.cls.clear(); s.tick(); assert.equal(s.root().visible, true);
    s.shop.visible = false; s.tick(); assert.equal(s.root().visible, false); noErrors(s);
});
test("German names have no grammar markers, other languages fall back", () => {
    for (const lang of ["german", "french"]) { const s = setup({ friendly: [1], enemy: six, lang }); noErrors(s); assert.ok(!s.root().texts().some(t => /#|undefined/.test(t))); }
});
test("button next to Quick Buy toggles the list and shows the item count", () => {
    const s = setup({ friendly: [1], enemy: six }); const b = s.button();
    assert.equal(b.parent.id, "SummaryContainer"); assert.match(b.texts()[1], /^\d\d items$/);
    b.ev.onactivate(); assert.equal(s.root().visible, false); s.tick(); assert.equal(s.root().visible, false);
    b.ev.onactivate(); assert.equal(s.root().visible, true);
    s.shop.visible = false; s.tick(); assert.equal(b.visible, false); noErrors(s);
});
test("button switches from the Quick Buy list to the counters", () => {
    for (const toggleArgs of [1, 2]) {
        const s = setup({ friendly: [1], enemy: six, toggleArgs });
        s.qb.cls.add("gQuickbuyShopShowQueue"); s.tick(); assert.equal(s.root().visible, false);
        s.button().ev.onactivate(); assert.equal(s.root().visible, true, "shown at once"); s.timers.forEach(f => f()); s.tick();
        assert.equal(s.root().visible, true); noErrors(s);
        assert.equal(s.events.filter(e => e[0] === "CitadelQuickbuyToggleShopQueue").length, toggleArgs);
    }
});
test("only harmless UI events are ever dispatched", () => {
    const src = fs.readFileSync(path.join(dir, "counterlens.js"), "utf8");
    const names = new Set([...src.matchAll(/DispatchEvent\("(\w+)"/g)].map(m => m[1]));
    assert.deepEqual([...names].sort(), ["CitadelQuickbuyToggleShopQueue", "UIHideTextTooltip", "UIShowTextTooltip"]);
});
test("sort button goes through most enemies, biggest threat and reason/price, and back", () => {
    for (const lang of ["english", "german"]) {
        const s = setup({ friendly: [1], enemy: six, lang });
        const names = () => s.root().FindChildTraverse("CounterlensList").kids.map(r => r.texts()[0]);
        const click = () => { s.root().FindChildTraverse("CounterlensSort").ev.onactivate(); s.timers.splice(0).forEach(f => f()); };
        const before = names();
        const counts = s.root().FindChildTraverse("CounterlensList").kids.map(r => Number(r.texts().at(-1).slice(1)));
        assert.deepEqual(counts, [...counts].sort((a, b) => b - a), "strongest is the default");
        click(); assert.match(s.root().FindChildTraverse("CounterlensSort").texts()[0], /threat|Gefahr/); assert.deepEqual(names(), before, "same order while no enemy owns items");
        click(); assert.notDeepEqual(names(), before); assert.deepEqual(names().sort(), [...before].sort());
        for (let i = 0; i < 12; i++) s.tick();
        assert.match(s.root().FindChildTraverse("CounterlensSort").texts()[0], /A–Z/);
        click(); assert.deepEqual(names(), before); noErrors(s);
    }
});
const addCard = (s, name, ...cls) => {   // same nesting as citadel_shop_mod_view.xml
    const card = new P("CitadelShopMod", s.shop, ""); ["mod_view", ...cls].forEach(c => card.cls.add(c));
    const area = new P("Panel", new P("Panel", card, "background"), ""), label = new P("Label", area, ""); label.cls.add("modName"); label.text = name;
    return { card, label, bg: card.kids[0], mark: () => card.FindChild("CounterlensMark") };
};
const ticks = (s, n = 10) => { for (let i = 0; i < n; i++) s.tick(); };
const rowsBy = (s, test) => s.root().FindChildTraverse("CounterlensList").kids.map(r => [r.texts()[0], Number(r.texts().at(-1).slice(1)), r]).find(([, n]) => test(n));
test("shop cards: number in the list's colour, frame and glow only from x4 on", () => {
    const s = setup({ friendly: [1], enemy: six }), [many, n4, row] = rowsBy(s, n => n >= 4), [few, n3] = rowsBy(s, n => n === 2 || n === 3);
    const a = addCard(s, many, "canAffordMod"), b = addCard(s, few, "canAffordMod"), other = addCard(s, "Monster Rounds", "canAffordMod"); ticks(s);
    assert.equal(a.mark().texts()[0], "×" + n4); assert.match(a.mark().style.border, /^2px/); assert.equal(a.mark().style.border.split(" ")[2], row.style.border.split(" ")[2]);
    assert.equal(a.card.style.boxShadow, row.style.boxShadow); assert.equal(a.mark().hittest, false);
    assert.equal(b.mark().texts()[0], "×" + n3); assert.ok(b.mark().visible); assert.match(b.mark().style.border, /^0px/); assert.equal(b.card.style.boxShadow, null);
    assert.equal(other.mark(), null); noErrors(s);
});
test("greyed-out cards keep the game's look: a plain frame, no glow, no colours of ours", () => {
    const s = setup({ friendly: [1], enemy: six }), [many] = rowsBy(s, n => n >= 4);
    const cards = [[], ["canAffordMod", "itemDisabled"], ["canAffordMod", "disabledFromPurchasing"]].map(cls => addCard(s, many, ...cls)); ticks(s);
    for (const c of cards) {
        assert.match(c.mark().style.border, /^2px/); assert.equal(c.card.style.boxShadow, null);
        for (const st of [c.card.style, c.bg.style]) for (const k of ["washColor", "opacity", "backgroundColor"]) assert.equal(st[k], undefined, k);
    }
    cards[0].card.cls.add("canAffordMod"); ticks(s); assert.ok(cards[0].card.style.boxShadow, "affordable again");
    cards[0].card.cls.delete("canAffordMod"); ticks(s); assert.equal(cards[0].card.style.boxShadow, null); noErrors(s);
});
test("highlights follow reused cards and the Counters button, but survive Quick Buy", () => {
    const s = setup({ friendly: [1], enemy: six }); const c = addCard(s, "Slowing Hex"); ticks(s);
    s.qb.cls.add("gQuickbuyShopShowQueue"); ticks(s); assert.equal(c.mark().visible, true); s.qb.cls.clear(); ticks(s);
    c.label.text = "Monster Rounds"; ticks(s); assert.equal(c.mark().visible, false); assert.equal(c.card.style.boxShadow, null);
    c.label.text = "Slowing Hex"; ticks(s); assert.equal(c.mark().visible, true);
    s.button().ev.onactivate(); assert.equal(c.mark().visible, false); noErrors(s);
});
test("a failure while highlighting never stops the list", () => {
    const s = setup({ friendly: [1], enemy: six }); s.shop.FindChildrenWithClassTraverse = () => { throw new Error("boom"); };
    ticks(s, 40); assert.equal(s.msgs.filter(m => /boom/.test(m)).length, 1); assert.equal(s.root().visible, true);
});
test("German cards are matched by their German name", () => {
    const s = setup({ friendly: [1], enemy: six, lang: "german" });
    const c = addCard(s, s.ctx.CL_DATA.items.upgrade_containment.name.de); ticks(s); assert.ok(c.mark().visible);
});

// Gives the i-th enemy a set of items, as [slot key in CL_DATA.live.slots, extra classes].
const giveItems = (s, i, slots, team = "TeamEnemy") => {
    const card = s.teams[team].kids[0].kids[i]; card.kids = card.kids.filter(k => k.id !== "PlayerModsContainer");
    const column = new P("Panel", new P("Panel", new P("Panel", new P("Panel", card, "PlayerModsContainer"), "mod_universal"), "ModIconsContainer"), "");
    return slots.map(([key, ...extra]) => {
        const [kind, tier, css] = key.split("|"), icon = new P("CitadelModIcon", column, "ModIcon"), box = new P("Panel", icon, "modIconContainer");
        for (const c of [{ weapon: "isWeapon", vitality: "isArmor", spirit: "isTech" }[kind], "isTier" + tier, css, ...extra]) if (c) box.cls.add(c);
        new P("Panel", icon, "ItemHidden").visible = false; return icon;
    });
};
const slotOf = (s, name) => [Object.entries(s.ctx.CL_DATA.live.slots).find(([, v]) => v.items.some(k => s.ctx.CL_DATA.items[k].name.en === name))[0]];
const rowOf = (s, name) => s.root().FindChildTraverse("CounterlensList").kids.find(r => r.texts()[0] === name);
const reopen = s => { s.shop.visible = false; s.tick(); s.shop.visible = true; s.tick(); };
test("enemy items: melee items on a melee hero raise the melee answer and say why", () => {
    const s = setup({ friendly: [1], enemy: [all.hero_atlas, all.hero_haze] });
    const place = () => s.root().FindChildTraverse("CounterlensList").kids.findIndex(r => r.texts()[0] === "Rebuttal"), before = place();
    giveItems(s, 0, [slotOf(s, "Melee Charge"), slotOf(s, "Crushing Fists")]); reopen(s); noErrors(s);
    assert.ok(place() >= 0 && (before < 0 || place() < before));
    assert.deepEqual(rowOf(s, "Rebuttal").texts().slice(1, 3), ["800", "Punishes melee: Crushing Fists"]);
    assert.deepEqual(rowOf(s, "Rebuttal").kids.filter(k => k.img && /^1px/.test(k.style.border)).map(k => /atlas|bull/.test(k.img)), [true], "only the hero it is about is framed");
    rowOf(s, "Rebuttal").ev.onmouseover(); assert.match(s.events.at(-1)[2], /Abrams: .* · Abrams has Crushing Fists and Melee Charge/);
    giveItems(s, 0, []); reopen(s); assert.equal(place(), before, "sold again");
});
test("strongest: more countered enemies always come first, enemy items decide among equals", () => {
    const s = setup({ friendly: [1], enemy: [all.hero_gigawatt, all.hero_hornet] });
    giveItems(s, 1, ["Vampiric Burst", "Sharpshooter", "Burst Fire", "Spellslinger"].map(n => slotOf(s, n))); reopen(s); noErrors(s);
    const rows = s.root().FindChildTraverse("CounterlensList").kids, counts = rows.map(r => Number(r.texts().at(-1).slice(1)));
    assert.deepEqual(counts, [...counts].sort((a, b) => b - a)); assert.ok(new Set(counts).size > 1);
    assert.match(rows[counts.indexOf(1)].texts()[2], /: gun build$/);
    s.root().FindChildTraverse("CounterlensSort").ev.onactivate(); s.timers.splice(0).forEach(f => f());
    const first = s.root().FindChildTraverse("CounterlensList").kids[0].texts();
    assert.match(first[2], /: gun build$/, "biggest threat: enemy items outweigh the count"); assert.equal(first.at(-1), "×1"); noErrors(s);
});
test("enemy items and abilities multiply", () => {
    const s = setup({ friendly: [1], enemy: six }), heal = [slotOf(s, "Infuser")[0], slotOf(s, "Healing Rite")[0]];
    const v = hero => s.ctx.clLiveAnswers(hero, heal).upgrade_healbane?.v ?? 0;
    assert.ok(v("hero_nurse") > 1.5 * v("hero_gigawatt"), v("hero_nurse") + " " + v("hero_gigawatt"));
    const one = s.ctx.clLiveThreats("hero_haze", slotOf(s, "Rapid Rounds")).gun?.v ?? 0, big = s.ctx.clLiveThreats("hero_haze", slotOf(s, "Glass Cannon")).gun.v;
    assert.ok(big > one, "expensive items count more"); noErrors(s);
});
test("enemy items: hidden, invisible, unowned, unclear and own items are never used", () => {
    const s = setup({ friendly: [all.hero_lash], enemy: [all.hero_atlas] }), k = slotOf(s, "Crushing Fists")[0];
    const [q, gone, label] = giveItems(s, 0, [[k, "isHidden"], [k], [k], [k, "unowned"], [k, "ricochet"], ["weapon|5|x"]]);
    gone.visible = false; label.FindChildTraverse("ItemHidden").visible = true; giveItems(s, 0, [[k]], "TeamFriendly");
    assert.deepEqual({ ...s.ctx.clReadOwned(["hero_atlas"]) }.hero_atlas.length, 0); reopen(s);
    assert.ok(!s.msgs.some(m => /items hero/.test(m))); assert.ok(!s.root().texts().some(t => /Crushing Fists$/.test(t) && /:/.test(t))); noErrors(s);
});
test("items that look the same are named together and use only what they share", () => {
    const s = setup({ friendly: [1], enemy: [all.hero_haze] }), key = slotOf(s, "Titanic Magazine")[0];
    assert.match(s.ctx.clOwnedText("hero_haze", [key]), /^Haze has (Split Shot or Titanic Magazine|Titanic Magazine or Split Shot)$/);
    for (const [k, slot] of Object.entries(s.ctx.CL_DATA.live.slots)) if (slot.items.length > 1) assert.ok(Object.values(slot.t).every(v => v > 0 && v <= 1), k);
});
test("a purchase does not redraw the list while it is being read", () => {
    const s = setup({ friendly: [1], enemy: [all.hero_atlas] }); let hover = true; s.root().BHasHoverStyle = () => hover;
    giveItems(s, 0, [slotOf(s, "Crushing Fists")]); ticks(s, 20); assert.ok(!s.root().texts().some(t => /: Crushing Fists$/.test(t)));
    hover = false; ticks(s, 20); assert.ok(s.root().texts().some(t => /: Crushing Fists$/.test(t))); noErrors(s);
});
test("a failure while reading items leaves the normal list", () => {
    const s = setup({ friendly: [1], enemy: [all.hero_atlas] }), [i] = giveItems(s, 0, [slotOf(s, "Crushing Fists")]);
    i.FindChildTraverse = () => { throw new Error("boom"); }; ticks(s, 40);
    assert.equal(s.msgs.filter(m => /items switched off.*boom/.test(m)).length, 1); assert.ok(s.root().FindChildTraverse("CounterlensList").kids.length > 5);
});
test("bought items leave the list, the count and the shop frames, and come back when sold", () => {
    const s = setup({ friendly: [1], enemy: six }), c = addCard(s, "Slowing Hex", "canAffordMod"), count = () => s.button().texts()[1]; ticks(s);
    const n = parseInt(count()); assert.ok(rowOf(s, "Slowing Hex")); assert.ok(c.mark().visible);
    s.root().BHasHoverStyle = () => true;   // a purchase of your own shows at once
    giveItems(s, 0, [slotOf(s, "Slowing Hex")], "TeamFriendly"); ticks(s, 20);
    assert.equal(rowOf(s, "Slowing Hex"), undefined); assert.equal(parseInt(count()), n - 1); assert.equal(c.mark().visible, false);
    giveItems(s, 0, [], "TeamFriendly"); ticks(s, 20); assert.ok(rowOf(s, "Slowing Hex")); assert.ok(c.mark().visible); noErrors(s);
});
test("bought items: parts of a bigger item go too, lookalikes only when the shop card says so", () => {
    const s = setup({ friendly: [1], enemy: six }), L = s.ctx.CL_DATA.live, unique = k => Object.entries(L.slots).find(([, v]) => v.items.length === 1 && v.items[0] === k);
    const big = Object.keys(L.parts).find(k => unique(k) && L.parts[k].length), bought = () => Object.keys(s.ctx.clReadBought(s.shop));
    giveItems(s, 0, [[unique(big)[0]]], "TeamFriendly"); assert.deepEqual(bought().sort(), [big, ...L.parts[big]].sort());
    giveItems(s, 0, [slotOf(s, "Spellbreaker")], "TeamFriendly"); assert.deepEqual(bought(), []);
    addCard(s, "Indomitable"); const c = addCard(s, "Spellbreaker", "owned"); assert.ok(bought().includes("upgrade_spellbreaker") && !bought().includes("upgrade_auto_cleanse"));
    c.card.cls.delete("owned"); c.card.cls.add("usedAsComponent"); assert.ok(bought().includes("upgrade_spellbreaker"));
    giveItems(s, 0, [], "TeamFriendly"); giveItems(s, 0, [slotOf(s, "Slowing Hex")], "TeamEnemy"); c.card.cls.clear(); assert.deepEqual(bought(), [], "enemy items are not yours"); noErrors(s);
});
test("German enemy item text", () => {
    const s = setup({ friendly: [1], enemy: [all.hero_atlas], lang: "german" });
    giveItems(s, 0, [slotOf(s, "Melee Charge"), slotOf(s, "Crushing Fists")]); reopen(s); noErrors(s);
    assert.ok(!s.root().texts().some(t => /#|undefined/.test(t)));
    s.root().FindChildTraverse("CounterlensList").kids.forEach(r => r.ev.onmouseover()); assert.ok(s.events.some(e => / · Abrams hat .+ und /.test(e[2])));
});

test("clicking our panels never takes the key focus from the shop", () => {
    const s = setup({ friendly: [1], enemy: six }), list = () => s.root().FindChildTraverse("CounterlensList");
    const walk = p => [p, ...p.kids.flatMap(walk)];
    for (const p of [...walk(s.root()), ...walk(s.button())]) assert.equal(p.keepsFocus, true, p.type + " " + p.id);
    s.shop.SetFocus(); s.tick();
    for (const click of [() => list().kids[0], () => s.button(), () => s.root().FindChildTraverse("CounterlensSort"), () => s.root().FindChildTraverse("CounterlensShow")]) {
        P.focus = null; s.tick(); click().ev.onactivate(); assert.equal(P.focus, s.shop);
    }
    const search = new P("TextEntry", s.shop, "SearchTextEntry"); search.SetFocus(); s.tick();
    list().kids[0].ev.onactivate(); assert.equal(P.focus, search, "typing in the shop search goes on");
    P.focus = null; s.shop.cls.delete("gShopOpen"); s.tick(); list().kids[0].ev.onactivate(); assert.equal(P.focus, null, "shop closed");
    noErrors(s);
});

test("own picks: add, hide, change strength, and a hero's entry beats the one for all heroes", () => {
    const plain = setup({ friendly: [0], enemy: six }), n = Object.keys(plain.ctx.CL_DATA.items);
    const key = name => n.find(k => plain.ctx.CL_DATA.items[k].name.en === name), list = plain.ctx.CL_DATA.counters.hero_lash, first = list[0].item;
    const unused = n.find(k => !Object.values(plain.ctx.CL_DATA.counters).some(l => l.some(c => c.item === k)) && !plain.ctx.CL_DATA.live.answers[k]);
    const s = setup({ friendly: [0], enemy: six, picks: { hero_lash: { [first]: "off", [unused]: "strong", upgrade_gone: "strong" }, "*": { [key("Healbane")]: "off" }, hero_haze: { [key("Healbane")]: "weak" } } });
    noErrors(s); const c = s.ctx.CL_DATA.counters, has = (h, i) => c[h].find(x => x.item === i);
    assert.ok(!has("hero_lash", first)); assert.equal(has("hero_lash", unused).w, 1.5); assert.equal(has("hero_lash", unused).why.en, "Your pick"); assert.ok(!has("hero_lash", "upgrade_gone"));
    assert.ok(!has("hero_abrams" in c ? "hero_abrams" : "hero_atlas", key("Healbane"))); assert.equal(has("hero_haze", key("Healbane")).w, 0.3);
    assert.ok(s.msgs.some(m => /own picks applied/.test(m)));
});
test("hidden items don't come back through enemy items, broken picks are ignored", () => {
    const s = setup({ friendly: [0], enemy: [all.hero_atlas], picks: { "*": Object.fromEntries(Object.keys(setup({ friendly: [0], enemy: [0] }).ctx.CL_DATA.items).map(i => [i, "off"])) } });
    giveItems(s, 0, [slotOf(s, "Crushing Fists")]); ticks(s, 20); assert.equal(s.root().FindChildTraverse("CounterlensList")?.kids.filter(k => k.kids.length).length || 0, 0); noErrors(s);
    const b = setup({ friendly: [0], enemy: six, picks: { hero_lash: 5, "*": "x" } }); assert.ok(b.root().FindChildTraverse("CounterlensList").kids.length > 5);
});

const giveStats = (s, i, hp, bullet, spirit) => {
    const card = s.teams.TeamEnemy.kids[0].kids[i]; card.kids = card.kids.filter(k => k.id !== "PlayerStatDetails");
    const box = new P("Panel", card, "PlayerStatDetails");
    for (const [id, c, v] of [["Stat_Health", "statNumberLg", hp], ["Stat_BulletResist", "statNumberSm", bullet], ["Stat_SpiritResist", "statNumberSm", spirit]]) {
        const l = new P("Label", new P("Panel", box, id), ""); l.cls.add(c); l.text = v;
    }
};
test("enemy stats: high resist brings the items that lower it, with the number as the reason", () => {
    const s = setup({ friendly: [1], enemy: [all.hero_haze, all.hero_lash] });
    const shred = n => rowOf(s, n)?.texts(), hits = n => Number((shred(n) || ["×0"]).at(-1).slice(1)), before = hits("Bullet Resist Shredder");
    giveStats(s, 0, "2,450", "42%", "-5%"); giveStats(s, 1, "2.500", "40%", "0%"); reopen(s); noErrors(s);
    assert.equal(hits("Bullet Resist Shredder"), 2); assert.ok(before < 2);
    assert.equal(shred("Bullet Resist Shredder")[2], "Lowers bullet resist: 40% bullet resist");
    rowOf(s, "Bullet Resist Shredder").ev.onmouseover(); assert.match(s.events.at(-1)[2], /Haze: .* · 40% bullet resist/);
    giveStats(s, 0, "2,450", "0%", "45%"); giveStats(s, 1, "2,500", "0%", "45%"); reopen(s);
    assert.ok(["Mystic Vulnerability", "Spirit Shredder", "Spirit Sap"].some(n => hits(n) === 2)); assert.ok(hits("Bullet Resist Shredder") < 2);
    assert.ok(s.msgs.some(m => /stats hero_haze: \{"hp":2500,"bullet":0,"spirit":45\}/.test(m))); noErrors(s);
});
test("enemy stats: empty or unresolved labels and hidden panels are ignored, a failure only switches stats off", () => {
    const s = setup({ friendly: [1], enemy: [all.hero_haze] }), read = () => JSON.stringify(s.ctx.clReadStats(["hero_haze"]));
    for (const v of ["", "{s:stat_max_health}", "0"]) { giveStats(s, 0, v, "40%", "0%"); assert.equal(read(), "{}"); }
    giveStats(s, 0, "2000", "40%", "0%"); assert.notEqual(read(), "{}");
    const box = s.teams.TeamEnemy.FindChildTraverse("PlayerStatDetails"); box.visible = false; assert.equal(read(), "{}"); box.visible = true;
    box.FindChildTraverse = () => { throw new Error("boom"); }; ticks(s, 40);
    assert.equal(s.msgs.filter(m => /stats switched off.*boom/.test(m)).length, 1); assert.ok(s.root().FindChildTraverse("CounterlensList").kids.length > 5);
});
test("a gun or spirit build brings the matching defence and drops the other one, except own picks", () => {
    const D = setup({ friendly: [0], enemy: [0] }).ctx.CL_DATA, role = r => Object.keys(D.live.answers).filter(k => D.live.answers[k] === r);
    const listed = (h, r) => role(r).some(i => D.counters[h].some(c => c.item === i)), hero = Object.keys(D.counters).find(h => listed(h, "spirit_safety"));
    const guns = ["weapon|3|", "weapon|4|"].flatMap(p => Object.keys(D.live.slots).filter(k => k.startsWith(p)).slice(0, 2)), magic = ["spirit|3|", "spirit|4|"].flatMap(p => Object.keys(D.live.slots).filter(k => k.startsWith(p)).slice(0, 2));
    const run = (owned, picks) => { const s = setup({ friendly: [1], enemy: [all[hero]], picks }); const r = s.ctx.clRank([hero], "strongest", { [hero]: owned }, {}).map(x => D.live.answers[x.item]); noErrors(s); return r; };
    assert.ok(run([]).includes("spirit_safety"));
    const gun = run(guns); assert.ok(gun.includes("bullet_safety") && !gun.includes("spirit_safety") && !gun.includes("burst_safety"));
    const spirit = run(magic); assert.ok(spirit.includes("spirit_safety") && !spirit.includes("bullet_safety"));
    assert.ok(run(guns, { [hero]: { [role("spirit_safety")[0]]: "weak" } }).includes("spirit_safety"));
});
test("much more health than the team's average brings health damage", () => {
    const s = setup({ friendly: [1], enemy: six }), n = () => { const r = rowOf(s, "Decay"); return r ? r.texts() : []; };
    six.forEach((_, i) => giveStats(s, i, i ? "2000" : "3600", "0%", "0%")); reopen(s); noErrors(s);
    assert.match(n()[2] || "", /: 3,600 health$/);
});

test("second button: all, offence, defence; list, count and shop cards follow", () => {
    for (const lang of ["english", "german"]) {
        const s = setup({ friendly: [1], enemy: six, lang }), D = s.ctx.CL_DATA, nm = k => lang === "german" ? D.items[k].name.de : D.items[k].name.en;
        const names = () => s.root().FindChildTraverse("CounterlensList").kids.map(r => r.texts()[0]), count = () => parseInt(s.button().texts()[1]);
        const click = () => { s.root().FindChildTraverse("CounterlensShow").ev.onactivate(); s.timers.splice(0).forEach(f => f()); ticks(s); };
        const hex = addCard(s, nm("upgrade_containment")); ticks(s); const before = names(); assert.ok(hex.mark().visible);
        click(); const off = names(); assert.match(s.root().FindChildTraverse("CounterlensShow").texts()[0], /^Offen/);
        assert.ok(off.includes(nm("upgrade_containment"))); assert.equal(count(), off.length); assert.ok(hex.mark().visible);
        click(); const def = names(); assert.match(s.root().FindChildTraverse("CounterlensShow").texts()[0], /^Defen/);
        assert.ok(def.length && off.length); assert.ok(!def.includes(nm("upgrade_containment"))); assert.equal(hex.mark().visible, false);
        assert.deepEqual([...off, ...def].sort(), [...before].sort());
        click(); assert.deepEqual(names(), before); noErrors(s);
    }
});
