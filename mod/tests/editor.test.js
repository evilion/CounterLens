// The editor's file writer. The fixtures are built here, so no compiled mod is needed.
const test = require("node:test"), assert = require("node:assert"), crypto = require("node:crypto"), zlib = require("node:zlib"), vm = require("node:vm");
const P = require("../../editor/pack.js");
const le = (...v) => Buffer.concat(v.map(x => { const b = Buffer.alloc(4); b.writeUInt32LE(x); return b; }));
const PICKS = "panorama/scripts/counterlens_picks.vjs_c";

function script(src) {   // header, block table, RED2 (with the CRC), DATA
    const red = Buffer.concat([Buffer.from("edit"), le(zlib.crc32(src)), Buffer.from("info")]), body = Buffer.from(src);
    const start = 16 + 24 + red.length;
    return new Uint8Array(Buffer.concat([le(start + body.length, 0x0004000c, 8, 2), Buffer.from("RED2"), le(20, red.length), Buffer.from("DATA"), le(start - 32, body.length), red, body]));
}

test("checksums match the standard ones", () => {
    for (const n of [0, 1, 55, 56, 63, 64, 65, 5000]) {
        const b = crypto.randomBytes(n);
        assert.equal(Buffer.from(P.md5(b)).toString("hex"), crypto.createHash("md5").update(b).digest("hex"));
        assert.equal(P.crc32(b), zlib.crc32(b));
    }
});
test("the saved mod has the picks, valid sizes and checksums", () => {
    const other = new Uint8Array([1, 2, 3]), v = Buffer.from(P.build({ [PICKS]: script("old"), "panorama/layout/a.vxml_c": other }, { hero_x: { upgrade_y: "off" } }));
    const tree = v.readUInt32LE(8), data = v.readUInt32LE(12), end = 28 + tree + data;
    assert.equal(v.length, end + 48); assert.equal(v.readUInt32LE(0), 0x55aa1234);
    const md5 = b => crypto.createHash("md5").update(b).digest("hex");
    assert.equal(v.subarray(end, end + 16).toString("hex"), md5(v.subarray(28, 28 + tree)));
    assert.equal(v.subarray(end + 32).toString("hex"), md5(v.subarray(0, end + 32)));
    const at = v.indexOf("counterlens_picks\0") + 18, f = v.subarray(28 + tree + v.readUInt32LE(at + 8)).subarray(0, v.readUInt32LE(at + 12));
    assert.equal(v.readUInt32LE(at), zlib.crc32(f)); assert.equal(f.readUInt32LE(0), f.length);
    const src = f.subarray(f.readUInt32LE(32) + 32); assert.equal(f.readUInt32LE(36), src.length); assert.equal(f.readUInt32LE(44), zlib.crc32(src));
    const ctx = vm.createContext({}); vm.runInContext(src.toString(), ctx); assert.equal(ctx.CL_PICKS.heroes.hero_x.upgrade_y, "off");
});
test("picks files: unknown entries are skipped, other files refused", () => {
    const f = h => JSON.stringify({ format: "counterlens-picks", version: 1, heroes: h });
    const r = P.parse(f({ a: { x: "strong", gone: "weak", y: "huge" }, "*": { y: "off" }, b: { x: "off" }, constructor: { x: "off" } }), { a: 1 }, { x: 1, y: 1 });
    assert.deepEqual(r, { heroes: { a: { x: "strong" }, "*": { y: "off" } }, skipped: 4 });
    for (const t of ["{}", "null", "x", '{"format":"counterlens-picks","version":2,"heroes":{}}']) assert.throws(() => P.parse(t, {}, {}));
});
