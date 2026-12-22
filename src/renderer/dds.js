// DDS textures -> RGBA pixels, for mod icons (modDesc <iconFilename>). Only the
// first mip level. Mods ship their icons as DXT1 almost always, sometimes DXT5,
// BC7 or plain 32-bit; anything else returns null and the view shows a placeholder.

const DDS_MAGIC = 0x20534444;  // "DDS "

// DXGI formats in a DX10 header that map to the same blocks as the old FourCCs.
const DXGI_BC = { 71: 'DXT1', 72: 'DXT1', 74: 'DXT3', 75: 'DXT3', 77: 'DXT5', 78: 'DXT5' };
const DXGI_RGBA = { 28: 'rgba', 29: 'rgba', 87: 'bgra', 91: 'bgra' };

function rgb565(c) {
    const r = (c >> 11) & 31, g = (c >> 5) & 63, b = c & 31;
    return [(r << 3) | (r >> 2), (g << 2) | (g >> 4), (b << 3) | (b >> 2)];
}

// Colour part of a BC1/2/3 block at `p`, written into a 4x4 block of `out`.
function colorBlock(buf, p, out, w, h, bx, by, oneBitAlpha) {
    const c0 = buf.readUInt16LE(p), c1 = buf.readUInt16LE(p + 2);
    const a = rgb565(c0), b = rgb565(c1);
    const pal = [a.concat(255), b.concat(255)];
    if (c0 > c1 || !oneBitAlpha) {
        pal.push([0, 1, 2].map(i => ((2 * a[i] + b[i]) / 3) | 0).concat(255));
        pal.push([0, 1, 2].map(i => ((a[i] + 2 * b[i]) / 3) | 0).concat(255));
    } else {
        pal.push([0, 1, 2].map(i => ((a[i] + b[i]) / 2) | 0).concat(255));
        pal.push([0, 0, 0, 0]);
    }
    const bits = buf.readUInt32LE(p + 4);
    for (let i = 0; i < 16; i++) {
        const x = bx + (i & 3), y = by + (i >> 2);
        if (x >= w || y >= h) continue;
        const c = pal[(bits >>> (2 * i)) & 3], o = (y * w + x) * 4;
        out[o] = c[0]; out[o + 1] = c[1]; out[o + 2] = c[2]; out[o + 3] = c[3];
    }
}

function alphaExplicit(buf, p, out, w, h, bx, by) {
    for (let i = 0; i < 16; i++) {
        const x = bx + (i & 3), y = by + (i >> 2);
        if (x >= w || y >= h) continue;
        const v = (buf[p + (i >> 1)] >> ((i & 1) * 4)) & 15;
        out[(y * w + x) * 4 + 3] = v * 17;
    }
}

function alphaInterpolated(buf, p, out, w, h, bx, by) {
    const a0 = buf[p], a1 = buf[p + 1];
    const pal = [a0, a1];
    if (a0 > a1) for (let i = 1; i <= 6; i++) pal.push((((7 - i) * a0 + i * a1) / 7) | 0);
    else { for (let i = 1; i <= 4; i++) pal.push((((5 - i) * a0 + i * a1) / 5) | 0); pal.push(0, 255); }
    // 48 bits of 3-bit indices; split in two 24-bit halves to stay in 32-bit maths.
    const lo = buf[p + 2] | (buf[p + 3] << 8) | (buf[p + 4] << 16);
    const hi = buf[p + 5] | (buf[p + 6] << 8) | (buf[p + 7] << 16);
    for (let i = 0; i < 16; i++) {
        const x = bx + (i & 3), y = by + (i >> 2);
        if (x >= w || y >= h) continue;
        const idx = i < 8 ? (lo >> (3 * i)) & 7 : (hi >> (3 * (i - 8))) & 7;
        out[(y * w + x) * 4 + 3] = pal[idx];
    }
}

function decodeBlocks(buf, p, w, h, kind) {
    const out = new Uint8ClampedArray(w * h * 4);
    const blockBytes = kind === 'DXT1' ? 8 : 16;
    const need = Math.ceil(w / 4) * Math.ceil(h / 4) * blockBytes;
    if (p + need > buf.length) return null;
    for (let by = 0; by < h; by += 4) {
        for (let bx = 0; bx < w; bx += 4) {
            if (kind === 'DXT1') colorBlock(buf, p, out, w, h, bx, by, true);
            else {
                colorBlock(buf, p + 8, out, w, h, bx, by, false);
                if (kind === 'DXT3') alphaExplicit(buf, p, out, w, h, bx, by);
                else alphaInterpolated(buf, p, out, w, h, bx, by);
            }
            p += blockBytes;
        }
    }
    return out;
}

function maskShift(mask) {
    if (!mask) return { shift: 0, max: 0 };
    let shift = 0;
    while (!((mask >>> shift) & 1)) shift++;
    return { shift, max: mask >>> shift };
}

function decodeMasked(buf, p, w, h, bpp, masks) {
    const bytes = bpp / 8;
    if (![2, 3, 4].includes(bytes) || p + w * h * bytes > buf.length) return null;
    const ch = masks.map(maskShift);
    const out = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++, p += bytes) {
        const v = bytes === 4 ? buf.readUInt32LE(p) : bytes === 3 ? buf.readUIntLE(p, 3) : buf.readUInt16LE(p);
        for (let c = 0; c < 4; c++) {
            const { shift, max } = ch[c];
            out[i * 4 + c] = max ? Math.round((((v & masks[c]) >>> shift) / max) * 255) : 255;
        }
    }
    return out;
}

// ---- BC7 (DXGI 98/99) — the game's own HUD icons (hud_fill_*.dds) use it. ----

// Per mode: subsets, partition bits, rotation bits, index-selection bit, colour
// bits, alpha bits, p-bit per endpoint, p-bit per subset, index bits, second index bits.
const BC7_MODES = [
    { ns: 3, pb: 4, rb: 0, isb: 0, cb: 4, ab: 0, epb: 1, spb: 0, ib: 3, ib2: 0 },
    { ns: 2, pb: 6, rb: 0, isb: 0, cb: 6, ab: 0, epb: 0, spb: 1, ib: 3, ib2: 0 },
    { ns: 3, pb: 6, rb: 0, isb: 0, cb: 5, ab: 0, epb: 0, spb: 0, ib: 2, ib2: 0 },
    { ns: 2, pb: 6, rb: 0, isb: 0, cb: 7, ab: 0, epb: 1, spb: 0, ib: 2, ib2: 0 },
    { ns: 1, pb: 0, rb: 2, isb: 1, cb: 5, ab: 6, epb: 0, spb: 0, ib: 2, ib2: 3 },
    { ns: 1, pb: 0, rb: 2, isb: 0, cb: 7, ab: 8, epb: 0, spb: 0, ib: 2, ib2: 2 },
    { ns: 1, pb: 0, rb: 0, isb: 0, cb: 7, ab: 7, epb: 1, spb: 0, ib: 4, ib2: 0 },
    { ns: 2, pb: 6, rb: 0, isb: 0, cb: 5, ab: 5, epb: 1, spb: 0, ib: 2, ib2: 0 },
];

// Two-subset partitions: bit i = subset of pixel i.
const BC7_P2 = [
    0xCCCC, 0x8888, 0xEEEE, 0xECC8, 0xC880, 0xFEEC, 0xFEC8, 0xEC80, 0xC800, 0xFFEC, 0xFE80, 0xE800, 0xFFE8, 0xFF00, 0xFFF0, 0xF000,
    0xF710, 0x008E, 0x7100, 0x08CE, 0x008C, 0x7310, 0x3100, 0x8CCE, 0x088C, 0x3110, 0x6666, 0x366C, 0x17E8, 0x0FF0, 0x718E, 0x399C,
    0xAAAA, 0xF0F0, 0x5A5A, 0x33CC, 0x3C3C, 0x55AA, 0x9696, 0xA55A, 0x73CE, 0x13C8, 0x324C, 0x3BDC, 0x6996, 0xC33C, 0x9966, 0x0660,
    0x0272, 0x04E4, 0x4E40, 0x2720, 0xC936, 0x936C, 0x39C6, 0x639C, 0x9336, 0x9CC6, 0x817E, 0xE718, 0xCCF0, 0x0FCC, 0x7744, 0xEE22,
];

// Three-subset partitions: one digit per pixel.
const BC7_P3 = [
    '0011001102212222', '0001001122112221', '0000200122112211', '0222002200110111',
    '0000000011221122', '0011001100220022', '0022002211111111', '0011001122112211',
    '0000000011112222', '0000111111112222', '0000111122222222', '0012001200120012',
    '0112011201120112', '0122012201220122', '0011011211221222', '0011200122002220',
    '0001001101121122', '0111001120012200', '0000112211221122', '0022002200221111',
    '0111011102220222', '0001000122212221', '0000001101220122', '0000110022102210',
    '0122012200110000', '0012001211222222', '0110122112210110', '0000011012211221',
    '0022110211020022', '0110011020022222', '0011012201220011', '0000200022112221',
    '0000000211221222', '0222002200120011', '0011001200220222', '0120012001200120',
    '0000111122220000', '0120120120120120', '0120201212010120', '0011220011220011',
    '0011112222000011', '0101010122222222', '0000000021212121', '0022112200221122',
    '0022001100220011', '0220122102201221', '0101222222220101', '0000212121212121',
    '0101010101012222', '0222011102220111', '0002111200021112', '0000211221122112',
    '0222011101110222', '0002111211120002', '0110011001102222', '0000000021122112',
    '0110011022222222', '0022001100110022', '0022112211220022', '0000000000002112',
    '0002000100020001', '0222122202221222', '0101222222222222', '0111201122012220',
].map(s => Array.from(s, Number));

// Anchor pixel (its index has one bit less) of subset 1 in two-subset blocks,
// and of subsets 1 and 2 in three-subset blocks. Subset 0's anchor is pixel 0.
const BC7_ANCHOR2 = [
    15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15,
    15, 2, 8, 2, 2, 8, 8, 15, 2, 8, 2, 2, 8, 8, 2, 2,
    15, 15, 6, 8, 2, 8, 15, 15, 2, 8, 2, 2, 2, 15, 15, 6,
    6, 2, 6, 8, 15, 15, 2, 2, 15, 15, 15, 15, 15, 2, 2, 15,
];
const BC7_ANCHOR3A = [
    3, 3, 15, 15, 8, 3, 15, 15, 8, 8, 6, 6, 6, 5, 3, 3,
    3, 3, 8, 15, 3, 3, 6, 10, 5, 8, 8, 6, 8, 5, 15, 15,
    8, 15, 3, 5, 6, 10, 8, 15, 15, 3, 15, 5, 15, 15, 15, 15,
    3, 15, 5, 5, 5, 8, 5, 10, 5, 10, 8, 13, 15, 12, 3, 3,
];
const BC7_ANCHOR3B = [
    15, 8, 8, 3, 15, 15, 3, 8, 15, 15, 15, 15, 15, 15, 15, 8,
    15, 8, 15, 3, 15, 8, 15, 8, 3, 15, 6, 10, 15, 15, 10, 8,
    15, 3, 15, 10, 10, 8, 9, 10, 6, 15, 8, 15, 3, 6, 6, 8,
    15, 3, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 3, 15, 15, 8,
];

const BC7_WEIGHTS = {
    2: [0, 21, 43, 64],
    3: [0, 9, 18, 27, 37, 46, 55, 64],
    4: [0, 4, 9, 13, 17, 21, 26, 30, 34, 38, 43, 47, 51, 55, 60, 64],
};

function bc7Subset(ns, part, i) {
    if (ns === 1) return 0;
    if (ns === 2) return (BC7_P2[part] >> i) & 1;
    return BC7_P3[part][i];
}

function bc7IsAnchor(ns, part, i) {
    if (i === 0) return true;
    if (ns === 2) return i === BC7_ANCHOR2[part];
    if (ns === 3) return i === BC7_ANCHOR3A[part] || i === BC7_ANCHOR3B[part];
    return false;
}

function bc7Expand(v, bits) {
    v <<= 8 - bits;
    return (v | (v >> bits)) & 255;
}

function bc7Block(buf, p, out, w, h, bx, by) {
    let pos = 0;
    const bits = n => {
        let v = 0;
        for (let k = 0; k < n; k++, pos++) v |= ((buf[p + (pos >> 3)] >> (pos & 7)) & 1) << k;
        return v;
    };
    let mode = 0;
    while (mode < 8 && !bits(1)) mode++;
    const put = (i, c) => {
        const x = bx + (i & 3), y = by + (i >> 2);
        if (x >= w || y >= h) return;
        const o = (y * w + x) * 4;
        out[o] = c[0]; out[o + 1] = c[1]; out[o + 2] = c[2]; out[o + 3] = c[3];
    };
    if (mode === 8) { for (let i = 0; i < 16; i++) put(i, [0, 0, 0, 0]); return; }
    const m = BC7_MODES[mode];
    const part = bits(m.pb), rot = bits(m.rb), isb = bits(m.isb);
    const ne = m.ns * 2;
    // ep[endpoint][channel] as raw bits first, expanded below.
    const ep = [];
    for (let e = 0; e < ne; e++) ep.push([0, 0, 0, 255]);
    for (let c = 0; c < 3; c++) for (let e = 0; e < ne; e++) ep[e][c] = bits(m.cb);
    if (m.ab) for (let e = 0; e < ne; e++) ep[e][3] = bits(m.ab);
    const pbits = [];
    if (m.epb) for (let e = 0; e < ne; e++) pbits.push(bits(1));
    else if (m.spb) for (let s = 0; s < m.ns; s++) { const b = bits(1); pbits.push(b, b); }
    for (let e = 0; e < ne; e++) {
        const pb = pbits.length ? 1 : 0;
        for (let c = 0; c < 3; c++) ep[e][c] = bc7Expand(pb ? (ep[e][c] << 1) | pbits[e] : ep[e][c], m.cb + pb);
        if (m.ab) ep[e][3] = bc7Expand(pb ? (ep[e][3] << 1) | pbits[e] : ep[e][3], m.ab + pb);
    }
    const idx = [], idx2 = [];
    for (let i = 0; i < 16; i++) idx.push(bits(m.ib - (bc7IsAnchor(m.ns, part, i) ? 1 : 0)));
    if (m.ib2) for (let i = 0; i < 16; i++) idx2.push(bits(m.ib2 - (i === 0 ? 1 : 0)));
    const lerp = (a, b, wt) => ((64 - wt) * a + wt * b + 32) >> 6;
    for (let i = 0; i < 16; i++) {
        const s = bc7Subset(m.ns, part, i);
        const e0 = ep[s * 2], e1 = ep[s * 2 + 1];
        let ci = idx[i], cBits = m.ib, ai = idx[i], aBits = m.ib;
        if (m.ib2) {
            ai = idx2[i]; aBits = m.ib2;
            if (isb) { ci = idx2[i]; cBits = m.ib2; ai = idx[i]; aBits = m.ib; }
        }
        const cw = BC7_WEIGHTS[cBits][ci], aw = BC7_WEIGHTS[aBits][ai];
        const c = [lerp(e0[0], e1[0], cw), lerp(e0[1], e1[1], cw), lerp(e0[2], e1[2], cw), lerp(e0[3], e1[3], aw)];
        if (rot) { const k = rot - 1, tmp = c[3]; c[3] = c[k]; c[k] = tmp; }
        put(i, c);
    }
}

function decodeBc7(buf, p, w, h) {
    if (p + Math.ceil(w / 4) * Math.ceil(h / 4) * 16 > buf.length) return null;
    const out = new Uint8ClampedArray(w * h * 4);
    for (let by = 0; by < h; by += 4) {
        for (let bx = 0; bx < w; bx += 4, p += 16) bc7Block(buf, p, out, w, h, bx, by);
    }
    return out;
}

// Buffer -> { width, height, data: Uint8ClampedArray RGBA } or null.
function decodeDds(buf) {
    if (!buf || buf.length < 128 || buf.readUInt32LE(0) !== DDS_MAGIC) return null;
    const h = buf.readUInt32LE(12), w = buf.readUInt32LE(16);
    if (!w || !h || w > 8192 || h > 8192) return null;
    const pfFlags = buf.readUInt32LE(80);
    const fourCC = buf.toString('latin1', 84, 88);
    let data = null;
    if (fourCC === 'DX10') {
        const dxgi = buf.readUInt32LE(128);
        if (DXGI_BC[dxgi]) data = decodeBlocks(buf, 148, w, h, DXGI_BC[dxgi]);
        else if (dxgi === 98 || dxgi === 99) data = decodeBc7(buf, 148, w, h);
        else if (DXGI_RGBA[dxgi] === 'rgba') data = decodeMasked(buf, 148, w, h, 32, [0xff, 0xff00, 0xff0000, 0xff000000]);
        else if (DXGI_RGBA[dxgi] === 'bgra') data = decodeMasked(buf, 148, w, h, 32, [0xff0000, 0xff00, 0xff, 0xff000000]);
    } else if (pfFlags & 0x4) {
        if (fourCC === 'DXT1' || fourCC === 'DXT3' || fourCC === 'DXT5') data = decodeBlocks(buf, 128, w, h, fourCC);
        else if (fourCC === 'DXT2' || fourCC === 'DXT4') data = decodeBlocks(buf, 128, w, h, fourCC === 'DXT2' ? 'DXT3' : 'DXT5');
    } else if (pfFlags & 0x40) {
        const masks = [buf.readUInt32LE(92), buf.readUInt32LE(96), buf.readUInt32LE(100), (pfFlags & 0x1) ? buf.readUInt32LE(104) : 0];
        data = decodeMasked(buf, 128, w, h, buf.readUInt32LE(88), masks);
    }
    return data ? { width: w, height: h, data } : null;
}

// Box filter on premultiplied alpha, so transparent pixels don't darken the edges.
// A smaller image is scaled up (nearest pixel).
function shrinkRgba(src, w, h, size) {
    const out = new Uint8Array(size * size * 4);
    const fx = w / size, fy = h / size;
    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            let r = 0, g = 0, b = 0, a = 0, n = 0;
            const y0 = Math.floor(y * fy), y1 = Math.max(y0 + 1, Math.floor((y + 1) * fy));
            for (let sy = y0; sy < y1; sy++) {
                const x0 = Math.floor(x * fx), x1 = Math.max(x0 + 1, Math.floor((x + 1) * fx));
                for (let sx = x0; sx < x1; sx++) {
                    const o = (sy * w + sx) * 4, al = src[o + 3];
                    r += src[o] * al; g += src[o + 1] * al; b += src[o + 2] * al; a += al; n++;
                }
            }
            const o = (y * size + x) * 4;
            if (a) { out[o] = Math.round(r / a); out[o + 1] = Math.round(g / a); out[o + 2] = Math.round(b / a); }
            out[o + 3] = Math.round(a / n);
        }
    }
    return out;
}

// DDS -> a size² PNG (fill type icons), or null for a format we can't read.
function ddsIconPng(buf, size) {
    const dds = decodeDds(buf);
    if (!dds) return null;
    const { encodePngRgba } = require('./tramlines-core');
    return encodePngRgba(shrinkRgba(dds.data, dds.width, dds.height, size), size, size);
}

module.exports = { decodeDds, ddsIconPng, shrinkRgba };
