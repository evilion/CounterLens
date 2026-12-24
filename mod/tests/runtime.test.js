// Runs counterlens.js + the generated data against a minimal fake Panorama. `node --test mod/tests/`
const test = require("node:test"), assert = require("node:assert"), fs = require("node:fs"), vm = require("node:vm"), path = require("node:path");
const dir = path.join(__dirname, "../panorama/scripts");

class P {
    constructor(type, parent, id) {
        Object.assign(this, { type, kids: [], cls: new Set(), style: {}, visible: true, ev: {}, parent, ok: true });
        const fixed = id || "";   // as in Panorama: set when the panel is created, read-only afterwards
        Object.defineProperty(this, "id", { get: () => fixed, set: () => { throw new TypeError("Cannot assign to read only property 'id'"); }, enumerable: true });
        if (parent) parent.kids.push(this);
    }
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
    MoveChildAfter(c, after) { this.kids = this.kids.filter(k => k !== c); this.kids.splice(this.kids.indexOf(after) + 1, 0, c); }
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
    assert.ok(rows.length > 9); assert.equal(list.style.height, s.root().FindChildTraverse("CounterlensTeam") ? "407px" : "427px");   // 9 rows, less the team line assert.equal(list.hittest, true);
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
    assert.deepEqual([...names].sort(), ["Activated", "CitadelQuickbuyToggleShopQueue", "CitadelSelectShopTab", "UIHideTextTooltip", "UIShowTextTooltip"]);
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
const addCard = (s, name, ...cls) => {   // same nesting as citadel_shop_mod_view.xml; "#x" in cls = the card's id
    const id = (cls.find(c => c.startsWith("#")) || "#").slice(1);
    const card = new P("CitadelShopMod", s.shop, id); ["mod_view", ...cls.filter(c => !c.startsWith("#"))].forEach(c => card.cls.add(c));
    const area = new P("Panel", new P("Panel", card, "background"), ""), label = new P("Label", area, ""); label.cls.add("modName"); label.text = name;
    return { card, label, bg: card.kids[0], mark: () => card.FindChild("CounterlensMark") };
};
const ticks = (s, n = 10) => { for (let i = 0; i < n; i++) s.tick(); };
const rowsBy = (s, test) => s.root().FindChildTraverse("CounterlensList").kids.map(r => [r.texts()[0], Number(r.texts().at(-1).slice(1)), r]).find(([, n]) => test(n));
test("shop cards: number in the list's colour, frame and glow only from x4 on", () => {
    const s = setup({ friendly: [1], enemy: six }), [many, n4, row] = rowsBy(s, n => n >= 4), [few, n3] = rowsBy(s, n => n === 2 || n === 3);
    const a = addCard(s, many, "canAffordMod"), b = addCard(s, few, "canAffordMod"), other = addCard(s, "Monster Rounds", "canAffordMod"); ticks(s);
    assert.equal(a.mark().texts()[0], "×" + n4); assert.match(a.mark().style.border, /^2px/); assert.equal(a.mark().style.border.split(" ")[2], row.style.border.split(" ")[2]);
    assert.equal(a.card.style.boxShadow, "hollow " + row.style.boxShadow); assert.equal(a.mark().hittest, false);
    assert.equal(b.mark().texts()[0], "×" + n3); assert.ok(b.mark().visible); assert.match(b.mark().style.border, /^0px/); assert.equal(b.card.style.boxShadow, null);
    assert.equal(other.mark(), null); noErrors(s);
});
test("shop cards: icons of exactly the countered heroes, also after the game reuses the card", () => {
    const s = setup({ friendly: [1], enemy: six }), imgs = p => [...(p.img ? [p.img] : []), ...p.kids.flatMap(imgs)];
    const [many, n4, row] = rowsBy(s, n => n >= 4), [few, n3, row3] = rowsBy(s, n => n === 2 || n === 3);
    const c = addCard(s, many, "canAffordMod"), icons = () => imgs(c.mark()); ticks(s);
    assert.equal(icons().length, n4); assert.deepEqual(icons(), imgs(row).slice(1)); 
    const width = c.mark().kids[1].kids.reduce((w, i) => w + parseFloat(i.style.width) + parseFloat(i.style.marginLeft), 0); assert.ok(width <= 76.5, "one row, never wider than the card: " + width);
    assert.equal(c.mark().kids[1].style.marginBottom, "36px");
    const first = c.mark().kids[1].kids[0]; ticks(s); assert.equal(c.mark().kids[1].kids[0], first, "not redrawn without a change");
    c.label.text = few; ticks(s); assert.equal(icons().length, n3); assert.deepEqual(icons(), imgs(row3).slice(1)); noErrors(s);
});
test("shop cards: hovering a hero icon says why for that hero only, clicks stay with the card", () => {
    const s = setup({ friendly: [1], enemy: six }), [many, , row] = rowsBy(s, n => n >= 4), c = addCard(s, many, "canAffordMod"); ticks(s);
    const icons = c.mark().kids[1].kids; row.ev.onmouseover(); const lines = s.events.at(-1)[2].split("<br>");
    icons.forEach((icon, i) => {
        icon.ev.onmouseover(); assert.deepEqual([s.events.at(-1)[0], s.events.at(-1)[1], s.events.at(-1)[2]], ["UIShowTextTooltip", icon, lines[i]]);
        assert.equal(icon.hittest, true); assert.equal(icon.keepsFocus, true); assert.deepEqual(Object.keys(icon.ev).sort(), ["onmouseout", "onmouseover"]);
        icon.ev.onmouseout(); assert.equal(s.events.at(-1)[0], "UIHideTextTooltip");
    });
    for (const p of [c.mark(), ...c.mark().kids]) assert.equal(p.hittest, false);
    icons[0].ev.onmouseover(); s.shop.cls.delete("gShopOpen"); s.tick(); assert.equal(s.events.at(-1)[0], "UIHideTextTooltip", "never left open"); noErrors(s);
});
test("the enlarged copy of a hovered card shows the same marks and never touches mouse or tooltip", () => {
    const s = setup({ friendly: [1], enemy: six }), [many, n4] = rowsBy(s, n => n >= 4), [few, n3] = rowsBy(s, n => n === 2 || n === 3), c = addCard(s, many, "canAffordMod"); ticks(s);
    const top = c.mark().kids[1].kids[0]; top.ev.onmouseover(); const before = s.events.length;
    const tip = new P("Panel", s.hud, "CitadelModHoverTooltip"), copy = addCard(s, many, "#ModView").card; s.shop.kids.pop(); tip.kids.push(copy); copy.parent = tip; ticks(s);
    const mark = copy.FindChild("CounterlensMark"), icons = () => mark.kids[1].kids;
    assert.equal(mark.texts()[0], "×" + n4); assert.equal(icons().length, n4); assert.equal(s.events.length, before, "the open tooltip stays");
    assert.ok(icons().every(i => i.hittest === false && !Object.keys(i.ev).length));
    copy.FindChildrenWithClassTraverse("modName")[0].text = few; s.tick(); assert.equal(icons().length, n3, "follows at once"); noErrors(s);
});
test("the hovered card's icons grow to the size of the enlarged copy, and shrink back", () => {
    const s = setup({ friendly: [1], enemy: six }), [x] = rowsBy(s, n => n >= 4), [y] = rowsBy(s, n => n === 2 || n === 3), a = addCard(s, x), b = addCard(s, y);
    const size = c => c.mark().style.preTransformScale2d, hover = c => { for (const k of [a, b]) k.card.BHasHoverStyle = () => k === c; s.tick(); };
    ticks(s); hover(a); assert.equal(size(a), undefined, "no copy, no change");
    new P("Panel", s.hud, "CitadelModHoverTooltip"); hover(null); ticks(s);
    hover(a); assert.equal(size(a), "1.25"); assert.equal(size(b), undefined);
    hover(b); assert.equal(size(a), "1.0"); assert.equal(size(b), "1.25"); hover(null); assert.equal(size(b), "1.0"); noErrors(s);
});
// citadel_tooltip_mod_details.xml, as far as the mod reads it: it lies on top of the shop and the card icons' tooltips.
test("the reasons go into Valve's item description, under the popularity line", () => {
    const s = setup({ friendly: [1], enemy: six }), [many, n4] = rowsBy(s, n => n >= 4), c = addCard(s, many, "canAffordMod"); ticks(s);
    const outer = new P("Panel", s.hud, "TooltipMainColumn"), tip = new P("Panel", outer, "ModTooltipContainer");
    new P("Label", new P("Panel", tip, "Header"), "ModName").text = many; new P("Panel", tip, "PopularityContainer"); new P("Panel", tip, "ComponentsAndBuild");
    ticks(s, 8); noErrors(s);
    const box = tip.FindChild("CounterlensReasons");
    assert.ok(box && box.visible); assert.deepEqual(tip.kids.map(k => k.id), ["Header", "PopularityContainer", "CounterlensReasons", "ComponentsAndBuild"]);
    assert.equal(box.kids[0].text, "CounterLens ×" + n4); assert.equal(box.kids[1].text.split("<br>").length, n4, "one line per enemy");
    assert.ok(s.msgs.some(m => /item description found/.test(m)));
    const before = s.events.length; c.mark().kids[1].kids[0].ev.onmouseover();
    assert.equal(s.events.length, before, "no second tooltip under the description");
    tip.FindChildTraverse("ModName").text = "Nothing Like It"; s.tick(); assert.equal(box.visible, false, "an item that counters nobody: hidden");
    tip.FindChildTraverse("ModName").text = many; s.tick(); assert.ok(box.visible);
    outer.visible = false; s.tick(); assert.equal(box.visible, false, "description closed");
    outer.visible = true; tip.FindChild = () => { throw new Error("boom"); }; s.tick();
    assert.equal(s.msgs.filter(m => /item description switched off/.test(m)).length, 1); ticks(s, 8);
    assert.equal(s.msgs.filter(m => /item description switched off/.test(m)).length, 1, "once, and the rest keeps going"); noErrors.length;
});
// A shop with pages. `works`: which way of opening a page the fake game accepts.
const pages = (s, open, works) => {
    const tabs = { EShopTab_Build: "showingFavorites", FavoritesNav: "showingFavorites", EShopTab_Weapon: "showingWeapon", EShopTab_Spirit: "showingTech", EShopTab_Vitality: "showingArmor", WeaponNav: "showingWeapon", TechNav: "showingTech", ArmorNav: "showingArmor" };
    const page = id => new P("Panel", s.shop, id), out = { build: page("ShopModsSelectedBuild"), list: page("ShopModsFiltered"), sent: [] };
    for (const id of ["FavoritesNav", "WeaponNav", "TechNav", "ArmorNav"]) new P("Panel", s.shop, id);
    s.shop.cls.add(open);
    const old = s.ctx.$.DispatchEvent;
    s.ctx.$.DispatchEvent = (e, a, ...rest) => {
        old(e, a, ...rest); if (!["CitadelSelectShopTab", "Activated"].includes(e)) return;
        out.sent.push([e, a.id || a]); if (e !== works) return;
        Object.values(tabs).concat(open).forEach(c => s.shop.cls.delete(c)); s.shop.cls.add(tabs[a.id || a]);
    };
    out.card = (parent, name) => { const c = addCard(s, name, "canAffordMod").card; s.shop.kids.pop(); parent.kids.push(c); c.parent = parent; c.ScrollParentToMakePanelFit = () => { c.scrolled = true; }; return c; };
    out.run = n => { for (let i = 0; i < n; i++) s.timers.splice(0).forEach(f => f()); };
    out.click = name => rowOf(s, name).ev.onactivate();
    return out;
};
const flashed = c => !!c.FindChild("CounterlensFlash");
test("clicking a row opens the item's page and highlights its card, whichever way of switching works", () => {
    for (const works of ["CitadelSelectShopTab", "Activated"]) {
        const s = setup({ friendly: [1], enemy: six }), g = pages(s, "showingFavorites", works), c = g.card(g.list, "Slowing Hex"); g.card(g.build, "Monster Rounds");
        g.click("Slowing Hex"); assert.ok(!flashed(c), "the page is still hidden"); g.run(3);
        assert.ok(s.shop.BHasClass("showingTech")); assert.ok(flashed(c)); assert.ok(c.scrolled); const f = c.FindChild("CounterlensFlash").style; assert.match(f.border, /^3px/); assert.equal(f.boxShadow, undefined); assert.equal(f.backgroundColor, undefined); assert.equal(g.sent.at(-1)[0], works);
        g.run(15); assert.ok(!flashed(c), "the frame goes away"); assert.equal(s.timers.length, 0); noErrors(s);
    }
});
test("clicking a row prefers the build, from whichever page", () => {
    for (const works of ["CitadelSelectShopTab", "Activated"]) for (const open of ["showingFavorites", "showingTech", "showingAllItems"]) {
        const s = setup({ friendly: [1], enemy: six }), g = pages(s, open, works), inBuild = g.card(g.build, "Slowing Hex"), inList = g.card(g.list, "Slowing Hex");
        g.click("Slowing Hex"); g.run(4); assert.ok(s.shop.BHasClass("showingFavorites")); assert.ok(flashed(inBuild)); assert.ok(!flashed(inList));
        if (open === "showingFavorites") assert.deepEqual(g.sent, []); noErrors(s);
    }
});
test("clicking a row opens a build that was never loaded to look, then goes on if the item isn't there", () => {
    const start = (names, delay = 1) => {
        const s = setup({ friendly: [1], enemy: six }), g = pages(s, "showingWeapon", "CitadelSelectShopTab"), inList = g.card(g.list, "Slowing Hex"); let cards = [];
        g.click("Slowing Hex"); assert.ok(s.shop.BHasClass("showingFavorites")); assert.ok(!flashed(inList));
        g.run(delay); cards = names.map(n => g.card(g.build, n)); return { s, g, inList, cards };
    };
    const has = start(["Monster Rounds", "Slowing Hex"]); has.g.run(2); assert.ok(flashed(has.cards[1])); assert.ok(has.s.shop.BHasClass("showingFavorites")); noErrors(has.s);
    for (const names of [["Monster Rounds"], []]) {
        const { s, g, inList } = start(names); g.run(12); assert.ok(s.shop.BHasClass("showingTech")); assert.ok(flashed(inList)); g.run(20);
        g.sent.length = 0; g.click("Slowing Hex"); g.run(3); assert.deepEqual(g.sent, [], "looks only once"); assert.ok(flashed(inList)); noErrors(s);
    }
});
test("clicking a row ignores hidden cards in the build", () => {
    const s = setup({ friendly: [1], enemy: six }), g = pages(s, "showingFavorites", "CitadelSelectShopTab"), inBuild = g.card(g.build, "Slowing Hex"), inList = g.card(g.list, "Slowing Hex");
    g.card(g.build, "Monster Rounds"); inBuild.visible = false; g.click("Slowing Hex"); g.run(4); assert.ok(s.shop.BHasClass("showingTech")); assert.ok(flashed(inList)); noErrors(s);
});
test("clicking a row gives up quietly if nothing works, and stops when the shop closes", () => {
    const s = setup({ friendly: [1], enemy: six }), g = pages(s, "showingFavorites", "none"); g.card(g.build, "Monster Rounds");
    g.click("Slowing Hex"); g.run(30); assert.equal(s.timers.length, 0); assert.equal(g.sent.length, 2); assert.ok(s.msgs.some(m => /could not open/.test(m)));
    g.click("Slowing Hex"); s.shop.cls.delete("gShopOpen"); s.tick(); g.sent.length = 0; g.run(30); assert.deepEqual(g.sent, []); assert.equal(s.timers.length, 0); noErrors(s);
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
    const at = re => rows.findIndex(r => r.texts().some(t => re.test(t)));   // Slowing Hex scores more than Return Fire without enemy items
    assert.ok(at(/^Return Fire$/) >= 0 && at(/^Return Fire$/) < at(/^Slowing Hex$/), "among equal counts, enemy items decide");
    assert.match(rows[at(/^Return Fire$/)].texts()[2], /: gun build$/);
    s.root().FindChildTraverse("CounterlensSort").ev.onactivate(); s.timers.splice(0).forEach(f => f());
    const list = s.root().FindChildTraverse("CounterlensList").kids.map(r => r.texts());
    assert.match(list[0][2], /: gun build$/, "biggest threat: what enemies bought comes first");
    const plain = list.findIndex(t => t.at(-1) === "×2" && !/: gun build$/.test(t[2]));
    assert.ok(list.slice(0, plain).some(t => t.at(-1) === "×1"), "enemy items outweigh the count"); noErrors(s);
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
test("own picks say what the item does, not just that it was picked", () => {
    const s = setup({ friendly: [1], enemy: six, picks: { hero_kelvin: { upgrade_target_stun: "normal" }, hero_haze: { upgrade_target_stun: "normal" } } });
    for (const h of ["hero_kelvin", "hero_haze"]) assert.equal(s.ctx.CL_DATA.counters[h].find(c => c.item === "upgrade_target_stun").why.en, "Stuns", h);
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

test("hero icons describe the hero, the team line names what several enemies share", () => {
    const s = setup({ friendly: [1], enemy: six }); noErrors(s);
    const head = s.root().kids[0], icons = head.kids.filter(k => k.type === "Image" && k.ev && k.ev.onmouseover);
    assert.equal(icons.length, 6);
    icons[0].ev.onmouseover(); const tip = s.events.at(-1);
    assert.equal(tip[0], "UIShowTextTooltip"); assert.match(tip[2], /^Lash<br>• /); assert.ok(!/undefined|#/.test(tip[2]));
    const team = s.root().FindChildTraverse("CounterlensTeam");
    assert.match(team.text, /^Team: .+ ×\d/);
    for (const part of team.text.slice(6).split(" · ")) assert.ok(Number(part.match(/(\d+)/)[1]) >= 2, part);
    const row = s.root().FindChildTraverse("CounterlensList").kids[0], rowIcon = row.kids.find(k => k.ev && k.ev.onmouseover);
    rowIcon.ev.onmouseover(); assert.match(s.events.at(-1)[2], /<br>• /);
    assert.equal(typeof rowIcon.ev.onactivate, "function", "a click on a hero icon still shows the item in the shop");
    for (const lang of ["german", "french"]) { const g = setup({ friendly: [1], enemy: six, lang }); noErrors(g); assert.ok(!g.root().texts().some(t => /undefined|#/.test(t))); }
});
test("test log: reads only, logs changes once, and switches itself off on an error", () => {
    const s = setup({ friendly: [1], enemy: six }), before = s.events.length;
    assert.equal(s.ctx.CL_CONFIG.probe, false, "off in what gets released"); s.ctx.CL_CONFIG.probe = true;
    s.ctx.clProbe(); s.ctx.clProbe();
    const probe = s.msgs.filter(m => /PROBE/.test(m));
    assert.ok(probe.some(m => /PROBE mode: streetbrawl=false/.test(m))); assert.ok(probe.some(m => /PROBE draft: none/.test(m)));
    assert.equal(probe.length, new Set(probe).size, "no repeats"); assert.equal(s.events.length, before, "never dispatches anything");
    s.ctx.$.GetContextPanel = () => { throw new Error("boom"); };
    s.ctx.clSafeProbe(5); assert.ok(s.msgs.some(m => /PROBE error, switched off/.test(m)));
    const n = s.msgs.length; s.ctx.clSafeProbe(5); assert.equal(s.msgs.length, n);
});

// citadel_hud_top_bar: AbilityButton1-4 with Pip1-3 each; a bought upgrade has the class "upgraded" (seen in game, build 6950)
const setUps = (card, ups) => {
    for (let n = 1; n <= 4; n++) {
        const b = card.FindChildTraverse("AbilityButton" + n) || new P("Panel", new P("Panel", card, ""), "AbilityButton" + n);
        for (let q = 1; q <= 3; q++) { const pip = b.FindChildTraverse("Pip" + q) || new P("Panel", b, "Pip" + q); pip.cls[q <= ups[n - 1] ? "add" : "delete"]("upgraded"); }
    }
};
test("ability upgrades: a counter to an effect an upgrade adds waits for that upgrade", () => {
    // an entry that waits fully for one upgrade, as Reactive Barrier against Lady Geist's ult silence (upgrade 2) in the friends data
    const hero = "hero_lash", s = setup({ friendly: [all.hero_ratking], enemy: [all[hero]] }), data = s.ctx.CL_DATA;
    const entry = data.counters[hero][0], slot = 4, tier = 2, name = data.items[entry.item].name.en, card = s.teams.TeamEnemy.FindChildTraverse("c0");
    entry.need = [[slot, tier, 1]];
    const shown = () => s.root().FindChildTraverse("CounterlensList").kids.some(r => r.texts()[0] === name);
    const ups = n => [0, 1, 2, 3].map(i => i === slot - 1 ? n : 1);
    assert.ok(shown(), "no ability icons read: nothing is held back");
    setUps(card, ups(tier - 1)); ticks(s, 12); assert.ok(!shown(), `${name} against ${hero}: upgrade ${tier} of ability ${slot} not yet bought`);
    assert.ok(s.msgs.includes(`[CL] upgrades ${hero}: ${ups(tier - 1).join(",")}`));
    setUps(card, ups(tier)); ticks(s, 12); assert.ok(shown(), "bought: it counts"); noErrors(s);
    const geist = data.counters.hero_ghost.find(c => c.item === "upgrade_vex_barrier");
    if (geist) assert.deepEqual(geist.need, [[4, 2, 1]], "her ult's silence comes with its second upgrade (abilities.vdata)");
    assert.equal(s.ctx.clNeedFactor([[3, 3, 0.4]], [0, 0, 1, 0]), 1 - 0.4 * 0.75, "a part that waits counts a quarter");
});

const addDraft = (hud, names) => {   // citadel_item_draft_panel.xml / citadel_item_draft_option.xml, as far as the mod reads them
    const draft = new P("Panel", new P("Panel", hud, ""), "ItemDraft"); draft.paneltype = "CitadelItemDraftPanel";
    const title = new P("Label", draft, "DraftTitle"), box = new P("Panel", draft, "Options"), options = [];
    for (const n of names) {
        const o = new P("Panel", box, ""); o.paneltype = "CitadelItemDraftOption"; new P("Panel", o, "Rings");
        new P("Label", o, "ItemName").text = n; options.push(o);
    }
    return { draft, title, options, mark: i => options[i].FindChild("CounterlensDraftMark"), names: list => list.forEach((n, i) => { options[i].FindChildTraverse("ItemName").text = n; }) };
};
test("Street Brawl draft: marks on the offered items, a ring on the best, no shop needed", () => {
    const s = setup({ friendly: [all.hero_ratking], enemy: six });
    s.shop.DeleteAsync(); s.qb.DeleteAsync();   // no shop in Street Brawl
    const d = addDraft(s.hud, ["Healbane", "Unknown Thing", "Haunting Scream"]);
    ticks(s, 12); noErrors(s);
    assert.ok(d.mark(0).visible, "a shop item that counters enemies");
    assert.equal(d.mark(1), null, "an item the data doesn't know gets nothing");
    assert.match(s.msgs.find(m => /draft:/.test(m)), /unknown 'Unknown Thing'/, "and the log names it");
    assert.ok(d.mark(2).visible, "a draft-only item, paired by the same rules");
    assert.match(d.mark(2).texts()[0], /×\d+ /);
    const rings = [0, 2].map(i => d.mark(i).GetChild(0).style.border);
    assert.equal(rings.filter(b => /^5px solid #ffd24a/.test(b)).length, 1, "exactly one best pick, in its own colour");
    const pillOf = i => d.mark(i).GetChild(1);
    assert.ok(parseInt(pillOf(0).style.marginTop) < 0 && pillOf(0).GetChild(0).style.verticalAlign === "bottom", "the label sits above the circle");
    assert.equal(d.mark(0).hittest || d.mark(0).kids.some(k => k.hittest), false, "the mark never takes the mouse: clicks pick the item");
    assert.equal(d.options[0].kids.length, 3, "Valve's own panels stay as they are");
    const before = s.msgs.filter(m => /draft:/.test(m)).length;
    ticks(s, 12); assert.equal(s.msgs.filter(m => /draft:/.test(m)).length, before, "nothing changed: no redraw");
    d.names(["Extended Magazine", "Healbane", "Mystical Piano"]); ticks(s, 2);   // reroll: the game reuses the panels
    assert.match(s.msgs.at(-1), /draft: upgrade_clip_size .*; upgrade_healbane .*; upgrade_mystical_piano/);
    d.title.visible = false; ticks(s, 12); noErrors(s);
    assert.ok([0, 2].every(i => !d.mark(i).visible), "draft closed: the Broker reuses these panels, no mark stays");
    d.title.visible = true; ticks(s, 12);
    assert.ok(d.mark(1).visible, "and they come back with the next draft (Healbane, after the reroll)");
});
test("Street Brawl draft: an item for the own build says so", () => {
    const base = setup({ friendly: [1], enemy: [1] }).ctx;
    const gunHero = Object.keys(base.CL_DATA.heroes).find(h => { base.CL_STATE.me = h; base.CL_STATE.myItems = []; base.CL_STATE.ups = {}; return base.clMyLean() === "gun"; });
    assert.ok(gunHero, "some hero leans to the gun by its base values");
    const s = setup({ friendly: [all[gunHero]], enemy: [all.hero_lash] });
    const free = Object.keys(s.ctx.CL_DATA.items).find(k => s.ctx.CL_DATA.items[k].slot === "weapon" && !s.ctx.CL_DATA.counters.hero_lash.some(c => c.item === k));
    const items = s.ctx.CL_DATA.items, off = k => !s.ctx.CL_DATA.counters.hero_lash.some(c => c.item === k);
    const other = Object.keys(items).find(k => items[k].slot === "spirit" && off(k));
    const d = addDraft(s.hud, [items[free].name.en, items[other].name.en]);
    ticks(s, 12); noErrors(s);
    assert.ok(d.mark(0).visible); assert.equal(d.mark(0).texts()[0], "★ Fits your gun build");
    assert.equal(d.mark(1), null, "a spirit item doesn't");
    const gun2 = Object.keys(items).find(k => k !== free && items[k].slot === "weapon" && off(k));
    d.names([items[free].name.en, items[gun2].name.en]); ticks(s, 12); noErrors(s);
    assert.ok(!d.mark(0).visible, "all offered items fit: the label says nothing, so it isn't shown");
    assert.ok(!s.msgs.at(-1).includes("fit"), s.msgs.at(-1));
});
test("draft marks: an error switches only them off", () => {
    const s = setup({ friendly: [all.hero_ratking], enemy: six }), d = addDraft(s.hud, ["Healbane"]);
    d.options[0].FindChild = () => { throw new Error("boom"); };
    ticks(s, 12);
    assert.equal(s.msgs.filter(m => /draft marks switched off/.test(m)).length, 1);
    assert.ok(s.root().FindChildTraverse("CounterlensList").kids.length > 5, "the shop list keeps working");
});

// citadel_hud_top_bar_player.xml: Label.PlayerStat.kills/deaths/assists ({i:kills}), #SoulsValue ({s:gold}, html)
const setScore = (card, k, d, souls) => {
    const box = card.FindChildTraverse("KDAStats") || new P("Panel", card, "KDAStats");
    for (const [cls, v] of [["kills", k], ["deaths", d], ["assists", 0]]) {
        const l = box.kids.find(x => x.cls.has(cls)) || new P("Label", box, ""); l.cls.add("PlayerStat"); l.cls.add(cls); l.text = String(v);
    }
    (card.FindChildTraverse("SoulsValue") || new P("Label", card, "SoulsValue")).text = souls;
};
test("biggest threat: counters to an enemy far ahead of their team come first, even if they counter only them", () => {
    const s = setup({ friendly: [all.hero_ratking], enemy: six });
    const cards = s.teams.TeamEnemy.FindChildTraverse("PlayersContainer").kids;
    const ranked = hero => s.ctx.clRank(s.ctx.clReadEnemies(), "threat", {}, {}, {}, {}).slice(0, 5).filter(r => r.hits.some(h => h.hero === hero)).length;
    const keys = s.ctx.clReadEnemies(), fed = keys.reduce((a, b) => ranked(b) < ranked(a) ? b : a), at = keys.indexOf(fed);   // the one whose counters lead least
    cards.forEach((c, i) => setScore(c, i === at ? 21 : 2, i === at ? 1 : 4, i === at ? "<b>24.1k</b>" : "11,200"));
    const click = () => { s.root().FindChildTraverse("CounterlensSort").ev.onactivate(); s.timers.splice(0).forEach(f => f()); };
    ticks(s, 12); click(); noErrors(s);
    assert.match(s.root().FindChildTraverse("CounterlensSort").texts()[0], /threat/);
    const top = ahead => s.ctx.clRank(keys, "threat", {}, {}, {}, ahead).slice(0, 5).map(r => r.hits.some(h => h.hero === fed));
    assert.ok(top({}).includes(false), "even team: their counters don't lead");
    const fedTop = top(s.ctx.CL_STATE.danger);
    assert.deepEqual(fedTop.slice(0, 3), [true, true, true], "far ahead: the first three all counter them");
    assert.ok(fedTop.filter(Boolean).length > top({}).filter(Boolean).length, "and more of the first five than before");
    assert.equal(s.ctx.CL_STATE.danger[fed], 1); assert.equal(Object.keys(s.ctx.CL_STATE.danger).length, 1, "the others are even");
    const head = s.root().kids[0].kids.filter(k => k.type === "Image");
    assert.deepEqual(head.map(i => /^2px/.test(i.style.border)), keys.map(h => h === fed), "red frame on them only");
    head[at].ev.onmouseover(); assert.match(s.events.at(-1)[2], /21 kills · 1 deaths · 24,100 souls · far ahead/);
    assert.ok(s.msgs.some(m => m.startsWith(`[CL] ahead ${fed}: 1 `)));
    assert.equal(s.ctx.clCount({ text: "{i:kills}" }), null, "not filled in yet");
});
