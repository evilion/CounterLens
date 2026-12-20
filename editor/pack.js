// Writes the mod in the browser: own picks -> counterlens_picks.vjs_c -> pak01_dir.vpk -> zip. No libraries, no network.
// Tested by mod/tests/editor.test.js.
"use strict";
var CLPack = (function () {
    var PICKS = "panorama/scripts/counterlens_picks.vjs_c";
    var LEVELS = ["strong", "normal", "weak", "off"];

    function u16(v) { return [v & 255, v >>> 8 & 255]; }
    function u32(v) { return [v & 255, v >>> 8 & 255, v >>> 16 & 255, v >>> 24 & 255]; }
    function read32(b, i) { return (b[i] | b[i + 1] << 8 | b[i + 2] << 16 | b[i + 3] << 24) >>> 0; }
    function utf8(s) { return new TextEncoder().encode(s); }
    function join(parts) {
        var n = 0, at = 0;
        parts.forEach(function (p) { n += p.length; });
        var out = new Uint8Array(n);
        parts.forEach(function (p) { out.set(p, at); at += p.length; });
        return out;
    }

    var table = [];
    for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ c >>> 1 : c >>> 1; table[n] = c >>> 0; }
    function crc32(b) {
        var c = 0xFFFFFFFF;
        for (var i = 0; i < b.length; i++) c = table[(c ^ b[i]) & 255] ^ c >>> 8;
        return (c ^ 0xFFFFFFFF) >>> 0;
    }

    var K = [], R = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
    for (var q = 0; q < 64; q++) K[q] = Math.floor(Math.abs(Math.sin(q + 1)) * 4294967296) | 0;
    function md5(b) {
        var len = b.length, m = new Uint8Array((len + 8 >> 6) * 64 + 64);
        m.set(b); m[len] = 128;
        m.set(u32(len << 3), m.length - 8); m.set(u32(len >>> 29), m.length - 4);
        var h = [0x67452301, 0xefcdab89 | 0, 0x98badcfe | 0, 0x10325476];
        for (var o = 0; o < m.length; o += 64) {
            var a = h[0], x = h[1], y = h[2], d = h[3];
            for (var i = 0; i < 64; i++) {
                var f, g;
                if (i < 16) { f = x & y | ~x & d; g = i; }
                else if (i < 32) { f = d & x | ~d & y; g = (5 * i + 1) % 16; }
                else if (i < 48) { f = x ^ y ^ d; g = (3 * i + 5) % 16; }
                else { f = y ^ (x | ~d); g = 7 * i % 16; }
                f = f + a + K[i] + read32(m, o + g * 4) | 0;
                var r = R[(i >> 4) * 4 + i % 4];
                a = d; d = y; y = x; x = x + (f << r | f >>> 32 - r) | 0;
            }
            h = [h[0] + a | 0, h[1] + x | 0, h[2] + y | 0, h[3] + d | 0];
        }
        return new Uint8Array([].concat(u32(h[0]), u32(h[1]), u32(h[2]), u32(h[3])));
    }

    // A compiled script is a header, the RED2 edit record (with the source's CRC) and the source itself as the last block.
    function replaceSource(resource, source) {
        var at = 8 + read32(resource, 8), blocks = read32(resource, 12), data = -1;
        for (var i = 0; i < blocks; i++) if (String.fromCharCode.apply(null, resource.subarray(at + i * 12, at + i * 12 + 4)) === "DATA") data = at + i * 12;
        if (data < 0) throw new Error("script file has no DATA block");
        var start = data + 4 + read32(resource, data + 4), size = read32(resource, data + 8);
        if (start + size !== resource.length) throw new Error("DATA is not the last block");
        var head = resource.slice(0, start), old = u32(crc32(resource.subarray(start))), hits = [];
        for (var p = 0; p + 4 <= start; p++) if (old.every(function (v, j) { return head[p + j] === v; })) hits.push(p);
        if (hits.length !== 1) throw new Error("checksum not found in the script file");
        head.set(u32(crc32(source)), hits[0]);
        head.set(u32(source.length), data + 8);
        head.set(u32(start + source.length), 0);
        return join([head, source]);
    }

    function vpk(files) {   // {path: bytes} -> VPK version 2, everything in one file
        var tree = {}, body = [], at = 0, dir = [];
        Object.keys(files).sort().forEach(function (path) {
            var slash = path.lastIndexOf("/"), dot = path.lastIndexOf("."), ext = path.slice(dot + 1), folder = path.slice(0, slash);
            ((tree[ext] = tree[ext] || {})[folder] = tree[ext][folder] || []).push({ name: path.slice(slash + 1, dot), bytes: files[path] });
        });
        function text(s) { dir.push(utf8(s), [0]); }
        Object.keys(tree).forEach(function (ext) {
            text(ext);
            Object.keys(tree[ext]).forEach(function (folder) {
                text(folder);
                tree[ext][folder].forEach(function (f) {
                    text(f.name);
                    dir.push([].concat(u32(crc32(f.bytes)), u16(0), u16(0x7fff), u32(at), u32(f.bytes.length), u16(0xffff)));
                    body.push(f.bytes); at += f.bytes.length;
                });
                dir.push([0]);
            });
            dir.push([0]);
        });
        dir.push([0]);
        var t = join(dir), head = new Uint8Array([].concat(u32(0x55aa1234), u32(2), u32(t.length), u32(at), u32(0), u32(48), u32(0)));
        var all = join([head, t].concat(body, [md5(t), md5(new Uint8Array(0))]));
        return join([all, md5(all)]);
    }

    function zip(name, bytes) {   // one file, stored without compression
        var n = utf8(name), sums = [].concat(u32(crc32(bytes)), u32(bytes.length), u32(bytes.length), u16(n.length), u16(0));
        var when = [].concat(u16(0), u16(0x21)), local = join([u32(0x04034b50), u16(20), u16(0), u16(0), when, sums, n, bytes]);
        var central = join([u32(0x02014b50), u16(20), u16(20), u16(0), u16(0), when, sums, u16(0), u16(0), u16(0), u32(0), u32(0), n]);
        return join([local, central, u32(0x06054b50), u32(0), u16(1), u16(1), u32(central.length), u32(local.length), u16(0)]);
    }

    function source(picks) {
        return "// Own picks. Change them in the CounterLens editor.\nvar CL_PICKS = " +
            JSON.stringify({ format: "counterlens-picks", version: 1, heroes: picks }) + ";\n";
    }

    // files: the mod's compiled files as {path: bytes}
    function build(files, picks) {
        var out = Object.assign({}, files);
        if (!out[PICKS]) throw new Error("the mod has no picks file");
        out[PICKS] = replaceSource(out[PICKS], utf8(source(picks)));
        return vpk(out);
    }

    // Text of a picks file -> { heroes, skipped }. Throws if it is something else.
    function parse(text, heroes, items) {
        var p = JSON.parse(text), out = {}, skipped = 0;
        if (!p || p.format !== "counterlens-picks" || typeof p.heroes !== "object" || !p.heroes) throw new Error("format");
        if (p.version !== 1) throw new Error("version");
        Object.keys(p.heroes).forEach(function (h) {
            Object.keys(p.heroes[h] || {}).forEach(function (i) {
                var level = p.heroes[h][i];
                if (!(h === "*" || Object.hasOwn(heroes, h)) || !Object.hasOwn(items, i) || LEVELS.indexOf(level) < 0) { skipped++; return; }
                (out[h] = out[h] || {})[i] = level;
            });
        });
        return { heroes: out, skipped: skipped };
    }

    return { build: build, zip: zip, parse: parse, source: source, md5: md5, crc32: crc32 };
})();
if (typeof module !== "undefined") module.exports = CLPack;
