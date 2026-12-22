// The farm on the game's own map (the PDA), for the plan's map view
// (field-map.js): the map's overview picture, the game's field outlines and
// the save's Precision Farming layers, pixel by pixel. No DOM; the reading
// runs in field-map-worker.js, the colouring in the renderer.
//   <map imageFilename="map/overview.png">  the PDA picture; the game reads the
//                                           .dds next to it (4096² DXT1 on most maps)
//   savegame/precisionFarming_phMap.grle    pH state, bits 0-4: pH = 4.375 + v × 0.125
//   savegame/precisionFarming_nitrogenMap   N state, bits 0-5: kg N/ha = (v - 1) × 5
//   savegame/precisionFarming_soilMap       soil 0..3 (bits 0-1), bit 2 = sampled
//   savegame/precisionFarming_yieldMap      yield state, bits 0-4: 50 % + (v - 1) × 2.5 %
// v = 0 is "no data" in pH, nitrogen and yield. Only reads game files.
const fs = require('fs');
const path = require('path');
const soilIo = require('./savegame-soil');
const { locateMod } = require('./mod-locator');

const FIELD_MAP_OVERVIEW_SIZE = 2048;   // the cached picture's side, px
const FIELD_MAP_GROUND_SIDE = 2048;     // the fields' grid side: 1 m on a 2 km map

// --- Values ---------------------------------------------------------------------
const FIELD_MAP_VALUE = {
    ph: v => (v & 31) ? 4.375 + (v & 31) * 0.125 : null,
    nitrogen: v => (v & 63) ? ((v & 63) - 1) * 5 : null,
    yield: v => (v & 31) ? 50 + ((v & 31) - 1) * 2.5 : null,
    soil: v => v & 3
};
// What each raster layer reads from the save, and the range its legend shows.
const FIELD_MAP_RASTERS = {
    ph: { file: 'precisionFarming_phMap.grle', min: 4.5, max: 8.25 },
    lime: { file: 'precisionFarming_phMap.grle', min: 0, max: 1.75 },
    nitrogen: { file: 'precisionFarming_nitrogenMap.grle', min: 0, max: 220 },
    soil: { file: 'precisionFarming_soilMap.grle' },
    yield: { file: 'precisionFarming_yieldMap.grle', min: 50, max: 125 }
};

// pH short of the optimum for the pixel's soil (0 at or above it).
function limeShortfall(phRaw, soilRaw) {
    const ph = FIELD_MAP_VALUE.ph(phRaw);
    return ph == null ? null : Math.max(0, soilIo.PH_OPTIMAL[soilRaw & 3] - ph);
}

// --- Colours ----------------------------------------------------------------------
// Precision Farming's own map colours (PrecisionFarming.xml), linear RGB as the
// game writes them; the fallback is a copy of PF 1.x for a save without the mod file.
const PF_SCALE_FALLBACK = {
    ph: [[0, '0.8631 0.0307 0.0185'], [3, '0.8879 0.0976 0.0194'], [5, '0.9131 0.2159 0.0144'], [7, '0.9647 0.3916 0.0103'],
        [9, '0.9647 0.6796 0.0021'], [11, '0.8713 0.8148 0.0123'], [13, '0.6514 0.7304 0.0212'], [15, '0.4114 0.6304 0.0352'],
        [17, '0.2159 0.5457 0.0545'], [19, '0.1361 0.5210 0.1378'], [21, '0.0561 0.4910 0.1878'], [23, '0.0037 0.3916 0.6867'],
        [25, '0.0382 0.1878 0.5029'], [29, '0.0409 0.0886 0.3763'], [31, '0.0409 0.0286 0.1763']],
    nitrogen: [[0, '0.9910 0.0000 0.0000'], [5, '0.9910 0.0454 0.0000'], [9, '0.9911 0.1042 0.0000'], [13, '0.9910 0.1715 0.0000'],
        [17, '0.9910 0.3231 0.0000'], [21, '1.0000 0.5333 0.0000'], [25, '0.6105 0.5149 0.0048'], [29, '0.3231 0.4969 0.0137'],
        [33, '0.1329 0.4735 0.0296'], [37, '0.0331 0.4564 0.0513'], [41, '0.0000 0.3441 0.0802'], [45, '0.0000 0.2441 0.1202']],
    yield: [[1, '0.9216 0.0003 0.0012'], [3, '0.9911 0.0152 0.0000'], [5, '0.9911 0.0529 0.0000'], [7, '0.9911 0.0999 0.0000'],
        [9, '0.9911 0.1714 0.0000'], [11, '0.9911 0.2664 0.0000'], [13, '1.0000 0.4125 0.0000'], [15, '1.0000 0.5457 0.0000'],
        [17, '0.7758 0.5395 0.0021'], [19, '0.5089 0.5089 0.0056'], [21, '0.3278 0.4969 0.0110'], [23, '0.1878 0.4793 0.0242'],
        [25, '0.0931 0.4793 0.0382'], [27, '0.0319 0.4621 0.0529'], [29, '0.0048 0.3419 0.0723'], [31, '0.0048 0.2619 0.1223']],
    // <levelDifferenceColor>: perfect … bad; the lime layer takes a step per 0.25 pH short.
    lime: [[0, '0.0000 0.4341 0.0802'], [1, '0.0331 0.4564 0.0513'], [2, '0.1329 0.4735 0.0296'], [3, '0.3231 0.4969 0.0137'],
        [4, '0.6105 0.5149 0.0048'], [5, '0.9910 0.3231 0.0000'], [6, '0.9911 0.0742 0.0000'], [7, '0.9910 0.0000 0.0000']]
};
// Soil types like the plan's soil bar (SOIL_BAR_COLORS in fields-table.js).
const FIELD_MAP_SOIL_COLORS = ['#d8c98a', '#9fb58a', '#9a9a96', '#2f3f63'];

function linearToSrgb(c) {
    const v = c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
    return Math.max(0, Math.min(255, Math.round(v * 255)));
}
function pfColor(text) {
    return String(text).trim().split(/\s+/).slice(0, 3).map(Number).map(linearToSrgb);
}
function hexColor(hex) {
    const n = parseInt(String(hex).replace('#', ''), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

// Stops [[state, "r g b"]] -> 256 colours, one per raw state, blended between stops.
function scaleLut(stops) {
    const pts = stops.map(([v, c]) => [v, pfColor(c)]).sort((a, b) => a[0] - b[0]);
    const lut = new Array(256);
    for (let v = 0; v < 256; v++) {
        let i = 0;
        while (i + 1 < pts.length && pts[i + 1][0] <= v) i++;
        const a = pts[i], b = pts[Math.min(i + 1, pts.length - 1)];
        const t = b[0] > a[0] ? Math.max(0, Math.min(1, (v - a[0]) / (b[0] - a[0]))) : 0;
        lut[v] = a[1].map((c, k) => Math.round(c + (b[1][k] - c) * t));
    }
    return lut;
}

// PrecisionFarming.xml text -> { ph, nitrogen, yield, lime } stops (missing
// blocks from the fallback).
function parsePfScales(xml) {
    const out = {};
    const attr = (tag, name) => (tag.match(new RegExp('\\b' + name + '="([^"]*)"')) || [])[1];
    const stopsOf = (blockRe, tag, key) => {
        const block = (String(xml || '').match(blockRe) || [])[0] || '';
        const seen = new Set(), stops = [];
        for (const m of block.matchAll(new RegExp('<' + tag + '\\b[^>]*>', 'g'))) {
            const v = parseInt(attr(m[0], key), 10), c = attr(m[0], 'color');
            if (!Number.isFinite(v) || !c || seen.has(v)) continue;
            seen.add(v);
            stops.push([v, c]);
        }
        return stops.length >= 2 ? stops : null;
    };
    out.ph = stopsOf(/<pHValues\b[\s\S]*?<\/pHValues>/, 'pHValue', 'value');
    out.nitrogen = stopsOf(/<nitrogenValues\b[\s\S]*?<\/nitrogenValues>/, 'nitrogenValue', 'value');
    out.yield = stopsOf(/<yieldValues\b[\s\S]*?<\/yieldValues>/, 'yieldValue', 'value');
    out.lime = stopsOf(/<pHMap\b[\s\S]*?<\/pHMap>/, 'levelDifferenceColor', 'levelDifference');
    Object.keys(PF_SCALE_FALLBACK).forEach(k => { if (!out[k]) out[k] = PF_SCALE_FALLBACK[k]; });
    return out;
}

let pfScaleCache = null;
function readPfScales(careerSavegamePath) {
    let mod = null;
    try {
        const dir = careerSavegamePath ? locateMod(careerSavegamePath, 'FS25_precisionFarming') : null;
        if (!dir) return parsePfScales('');
        const file = fs.existsSync(path.join(dir, 'FS25_precisionFarming.zip')) ? path.join(dir, 'FS25_precisionFarming.zip') : path.join(dir, 'FS25_precisionFarming');
        const st = fs.statSync(file);
        const stamp = `${file}|${st.size}|${st.mtimeMs}`;
        if (pfScaleCache && pfScaleCache.stamp === stamp) return pfScaleCache.scales;
        mod = soilIo.openMod(dir, 'FS25_precisionFarming');
        const xml = mod ? (mod.read('PrecisionFarming.xml') || '').toString('utf-8') : '';
        pfScaleCache = { stamp, scales: parsePfScales(xml) };
        return pfScaleCache.scales;
    } catch {
        return parsePfScales('');
    } finally {
        if (mod) mod.close();
    }
}

// One raster layer in colour: { w, h, data: RGBA } at the layer's own grid,
// transparent outside `mask` (1 = show; same grid) and where there's no data.
// Pixels without a soil sample get `faint` alpha in pH, lime and nitrogen —
// Precision Farming knows them, the player hasn't measured them.
function buildLayerRgba(kind, map, mask, opts = {}) {
    const L = map.layers || {};
    const base = kind === 'lime' ? L.ph : L[kind];
    if (!base) return null;
    const { w, h } = base, soil = L.soil && L.soil.w === w && L.soil.h === h ? L.soil : null;
    const out = new Uint8ClampedArray(w * h * 4);
    const solid = opts.alpha || 225, faint = opts.faint || 95;
    const scales = map.scales || parsePfScales('');
    const lut = kind === 'soil' ? FIELD_MAP_SOIL_COLORS.map(hexColor) : scaleLut(scales[kind]);
    const sampledMatters = kind === 'ph' || kind === 'lime' || kind === 'nitrogen';
    for (let i = 0; i < w * h; i++) {
        if (mask && !mask[i]) continue;
        const v = base.data[i];
        let c;
        if (kind === 'soil') c = lut[v & 3];
        else if (kind === 'lime') {
            const short = limeShortfall(v, soil ? soil.data[i] : 2);
            if (short == null) continue;
            c = lut[Math.min(7, Math.ceil(short / 0.25 - 1e-9))];
        } else {
            const mv = kind === 'nitrogen' ? v & 63 : v & 31;
            if (!mv) continue;
            c = lut[mv];
        }
        const o = i * 4;
        out[o] = c[0]; out[o + 1] = c[1]; out[o + 2] = c[2];
        out[o + 3] = sampledMatters && soil && !(soil.data[i] & 4) ? faint : solid;
    }
    return { w, h, data: out };
}

// The value a raster layer shows at one pixel of its grid (null = no data).
function layerValueAt(kind, map, i) {
    const L = map.layers || {};
    if (kind === 'lime') {
        if (!L.ph) return null;
        return limeShortfall(L.ph.data[i], L.soil && L.soil.w === L.ph.w ? L.soil.data[i] : 2);
    }
    const layer = L[kind];
    return layer ? FIELD_MAP_VALUE[kind](layer.data[i]) : null;
}

// Whether the pixel's soil was sampled (null when the save has no soil map).
function sampledAt(map, w, i) {
    const s = map.layers && map.layers.soil;
    return s && s.w === w ? !!(s.data[i] & 4) : null;
}


// --- Fields as the game shows them -------------------------------------------------
// The PDA draws a field where the ground is worked, not along the map's field
// outlines: a strip worked between two fields joins them, a corner ploughed
// over the line grows the field, an unworked bit isn't there. Each side² cell
// (1 m on a 2 km map) is worked when most of the save's densityMap_ground
// pixels in it are (any channel ≠ 0), and belongs to the field of the farmland
// under it — only farmlands in `keep` (ids of the map's fields and the
// farm's own land). -> Uint16Array side² of field ids (0 = none).
function groundFieldLabels(ground, farmlands, side, keep) {
    const out = new Uint16Array(side * side);
    const step = ground.dim / side, half = (step * step) / 2;
    const count = new Uint16Array(side * side);
    const gv = ground.values, dim = ground.dim;
    for (let y = 0; y < dim; y++) {
        const row = Math.floor(y / step) * side, o = y * dim;
        for (let x = 0; x < dim; x++) if (gv[o + x]) count[row + Math.floor(x / step)]++;
    }
    const fx = farmlands.w / side, fy = farmlands.h / side;
    for (let y = 0; y < side; y++) {
        const frow = Math.floor((y + 0.5) * fy) * farmlands.w;
        for (let x = 0; x < side; x++) {
            const i = y * side + x;
            if (count[i] < half) continue;
            const id = farmlands.data[frow + Math.floor((x + 0.5) * fx)];
            if (id && keep.has(id)) out[i] = id;
        }
    }
    return out;
}

// Labels -> fields [{ id, rings }] in world metres (outer edges and holes; fill
// even-odd). Bits smaller than minM2 (a stray pass) are left out.
function fieldsFromLabels(labels, side, mapSize, minM2 = 200) {
    const { traceLabelOutlines } = require('./tramlines-core');
    const cell = mapSize / side, half = mapSize / 2;
    const out = [];
    traceLabelOutlines(labels, side, cell, 1).forEach((rings, id) => {
        const kept = rings.filter(r => ringArea(r) >= minM2).map(r => r.map(([x, z]) => [x - half, z - half]));
        if (kept.length) out.push({ id: String(id), rings: kept });
    });
    return out.sort((a, b) => Number(a.id) - Number(b.id));
}

function ringArea(pts) {
    let a = 0;
    pts.forEach(([x, z], i) => { const [x2, z2] = pts[(i + 1) % pts.length]; a += x * z2 - x2 * z; });
    return Math.abs(a) / 2;
}

// The map's field polygons as fields [{ id, rings }] with one ring each.
function fieldsFromPolygons(polys) {
    const byId = {};
    polys.forEach(p => { (byId[p.id] = byId[p.id] || { id: String(p.id), rings: [] }).rings.push(p.pts); });
    return Object.values(byId);
}

// Field ids on a side² grid from the fields' rings (holes left out).
function idGridFromFields(fields, mapSize, side) {
    const out = new Uint16Array(side * side);
    fields.forEach(f => {
        const id = Number(f.id) || 0;
        if (!id) return;
        f.rings.forEach(r => {
            soilIo.scanPolygon(soilIo.polygonOnGrid(r, mapSize, side), side, (x, y) => { const i = y * side + x; out[i] = out[i] === id ? 0 : id; });
        });
    });
    return out;
}

// Per field id from its grid: area (m²), bounding box and the spot deepest
// inside it (for its number: inside even an L-shaped field) with how far that
// is from the edge, r (m). { id: { area, x0, z0, x1, z1, x, z, r } }, world metres.
function fieldGridInfo(idGrid, mapSize) {
    const { side, data } = idGrid, cell = mapSize / side, half = mapSize / 2;
    // Chamfer distance to the field's edge (3 per step across, 4 diagonally).
    const dist = new Uint16Array(side * side);
    const at = (i, j) => (data[j] === data[i] ? dist[j] : 0);
    for (let y = 0; y < side; y++) {
        for (let x = 0; x < side; x++) {
            const i = y * side + x;
            if (!data[i]) continue;
            let d = 65535;
            if (x > 0) d = Math.min(d, at(i, i - 1) + 3); else d = 3;
            if (y > 0) {
                d = Math.min(d, at(i, i - side) + 3);
                if (x > 0) d = Math.min(d, at(i, i - side - 1) + 4);
                if (x < side - 1) d = Math.min(d, at(i, i - side + 1) + 4);
            } else d = 3;
            dist[i] = d;
        }
    }
    for (let y = side - 1; y >= 0; y--) {
        for (let x = side - 1; x >= 0; x--) {
            const i = y * side + x;
            if (!data[i]) continue;
            let d = dist[i];
            d = x < side - 1 ? Math.min(d, at(i, i + 1) + 3) : 3;
            if (y < side - 1) {
                d = Math.min(d, at(i, i + side) + 3);
                if (x < side - 1) d = Math.min(d, at(i, i + side + 1) + 4);
                if (x > 0) d = Math.min(d, at(i, i + side - 1) + 4);
            } else d = 3;
            dist[i] = d;
        }
    }
    const out = {};
    for (let y = 0; y < side; y++) {
        for (let x = 0; x < side; x++) {
            const i = y * side + x, id = data[i];
            if (!id) continue;
            const o = out[id] || (out[id] = { n: 0, x0: x, z0: y, x1: x, z1: y, best: -1, bx: x, bz: y });
            o.n++;
            if (x < o.x0) o.x0 = x; if (x > o.x1) o.x1 = x; if (y < o.z0) o.z0 = y; if (y > o.z1) o.z1 = y;
            if (dist[i] > o.best) { o.best = dist[i]; o.bx = x; o.bz = y; }
        }
    }
    const res = {};
    Object.entries(out).forEach(([id, o]) => {
        res[id] = {
            area: o.n * cell * cell,
            x0: o.x0 * cell - half, z0: o.z0 * cell - half, x1: (o.x1 + 1) * cell - half, z1: (o.z1 + 1) * cell - half,
            x: (o.bx + 0.5) * cell - half, z: (o.bz + 0.5) * cell - half, r: (o.best / 3) * cell
        };
    });
    return res;
}

// The map's field-id grid resampled to w² (nearest cell).
function idGridAt(map, w) {
    const g = map.idGrid;
    if (!g) return idGridFromFields(map.fields, map.mapSize, w);
    if (g.side === w) return g.data;
    const out = new Uint16Array(w * w), f = g.side / w;
    for (let y = 0; y < w; y++) {
        const row = Math.floor((y + 0.5) * f) * g.side;
        for (let x = 0; x < w; x++) out[y * w + x] = g.data[row + Math.floor((x + 0.5) * f)];
    }
    return out;
}

// Per field id: { avg, n, sampled } of a raster layer over the field's pixels
// with data (ids: idGridAt on the layer's grid). Soil: share of each type.
function fieldLayerStats(kind, map, ids) {
    const L = map.layers || {};
    const base = kind === 'lime' ? L.ph : L[kind];
    if (!base) return {};
    const acc = {};
    for (let i = 0; i < ids.length; i++) {
        if (!ids[i]) continue;
        const id = String(ids[i]);
        const a = acc[id] || (acc[id] = { sum: 0, n: 0, px: 0, sampled: 0, soil: [0, 0, 0, 0] });
        a.px++;
        if (L.soil && L.soil.w === base.w && (L.soil.data[i] & 4)) a.sampled++;
        if (kind === 'soil') { a.soil[base.data[i] & 3]++; a.n++; continue; }
        const v = layerValueAt(kind, map, i);
        if (v == null) continue;
        a.sum += v; a.n++;
    }
    const out = {};
    Object.entries(acc).forEach(([id, a]) => {
        out[id] = kind === 'soil'
            ? { shares: a.soil.map(c => c / Math.max(1, a.n)), n: a.n, sampled: a.sampled / a.px }
            : { avg: a.n ? a.sum / a.n : null, n: a.n, cover: a.n / a.px, sampled: a.sampled / a.px };
    });
    return out;
}

// --- The overview picture ----------------------------------------------------------
// Where the map's PDA picture is cached and whether it's there already:
// { png, ready, job } — job is what buildOverview needs to make it. null when
// the map names no picture.
function overviewJob(map, cacheDir) {
    const raw = (map.cfg.match(/<map\b[^>]*\simageFilename="([^"]+)"/) || [])[1];
    if (!raw || !map.src || !cacheDir) return null;
    const rel = String(raw).replace(/\\/g, '/').replace(/^\$/, '');
    let stamp = rel;
    try { const st = fs.statSync(map.src.path); stamp = `${map.src.path}|${st.size}|${st.mtimeMs}|${rel}`; } catch { /* stamp by name */ }
    const outDir = path.join(cacheDir, String(map.modName || 'map').replace(/[^\w.-]/g, '_'));
    const png = path.join(outDir, 'overview.png'), indexFile = path.join(outDir, 'index.json');
    let ready = false;
    try { ready = JSON.parse(fs.readFileSync(indexFile, 'utf-8')).stamp === stamp && fs.existsSync(png); } catch { /* not yet */ }
    return { png, ready, job: { modsDir: map.src.modsDir, modName: map.src.modName, rel, png, indexFile, stamp } };
}

// The dark frame map makers fade the PDA picture into at its edges, which the
// game's map leaves out: per side, how far in (share of the picture) the
// brightness gets back to that of the land next to it. Measured along lines
// across the middle of each side; the median line counts. -> { l, t, r, b }
function overviewFrame(rgba, w, h) {
    const lum = (x, y) => { const i = (y * w + x) * 4; return (rgba[i] + rgba[i + 1] + rgba[i + 2]) / 3; };
    const median = a => { const b = [...a].sort((x, y) => x - y); return b.length ? b[b.length >> 1] : 0; };
    const side = (len, across, at) => {
        const out = [], max = Math.floor(len * 0.15);
        for (let k = 1; k < 32; k++) {
            const c = Math.floor(across * (0.2 + 0.6 * k / 32)), ref = [];
            for (let d = max; d < Math.floor(len * 0.25); d++) ref.push(at(d, c));
            const goal = median(ref) * 0.85;
            if (!(goal > 8)) continue;
            // A frame starts near black at the very edge; darker land isn't one.
            let d = 0;
            if (at(0, c) < goal * 0.35) while (d < max && at(d, c) < goal) d++;
            out.push(d);
        }
        const d = median(out);
        return d / len < 0.005 ? 0 : d / len;
    };
    return {
        l: side(w, h, (d, c) => lum(d, c)),
        r: side(w, h, (d, c) => lum(w - 1 - d, c)),
        t: side(h, w, (d, c) => lum(c, d)),
        b: side(h, w, (d, c) => lum(c, h - 1 - d))
    };
}

// Halves an opaque RGBA picture (2×2 average).
function halveRgba(src, w, h) {
    const W = w >> 1, H = h >> 1, out = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
            const o = (y * W + x) * 4, a = (2 * y * w + 2 * x) * 4, b = a + w * 4;
            for (let k = 0; k < 4; k++) out[o + k] = (src[a + k] + src[a + 4 + k] + src[b + k] + src[b + 4 + k] + 2) >> 2;
        }
    }
    return out;
}

// Reads the picture (the .dds the game uses, or the .png itself), shrinks it
// to FIELD_MAP_OVERVIEW_SIZE and writes the PNG. Takes seconds: run it in the
// worker. -> { png } or { png: null }.
function buildOverview(job) {
    const mod = soilIo.openMod(job.modsDir, job.modName);
    if (!mod) return { png: null };
    try {
        const { decodeDds, shrinkRgba } = require('./dds');
        const { encodePngRgba } = require('./tramlines-core');
        let pngBuf = null;
        const dds = mod.read(job.rel.replace(/\.[^./]+$/, '.dds'));
        const img = dds ? decodeDds(dds) : null;
        if (img) {
            let { width: w, height: h, data } = img;
            while (w > FIELD_MAP_OVERVIEW_SIZE && h > FIELD_MAP_OVERVIEW_SIZE && w % 2 === 0 && h % 2 === 0) {
                data = halveRgba(data, w, h); w >>= 1; h >>= 1;
            }
            if (w !== h || w > FIELD_MAP_OVERVIEW_SIZE) {
                const size = Math.min(FIELD_MAP_OVERVIEW_SIZE, Math.max(w, h));
                data = shrinkRgba(data, w, h, size); w = h = size;
            }
            pngBuf = encodePngRgba(data, w, h);
        } else if (/\.png$/i.test(job.rel)) {
            pngBuf = mod.read(job.rel);
        }
        if (!pngBuf) return { png: null };
        fs.mkdirSync(path.dirname(job.png), { recursive: true });
        const tmp = job.png + '.tmp';
        fs.writeFileSync(tmp, pngBuf);
        fs.renameSync(tmp, job.png);
        fs.writeFileSync(job.indexFile, JSON.stringify({ stamp: job.stamp }));
        return { png: job.png };
    } finally {
        mod.close();
    }
}

// --- Crops in the ground -------------------------------------------------------------
// densityMap_fruits: per pixel the crop's number in the game's list (low 6
// bits; 0 = none) and its growth state (high 6). The save doesn't say which
// number is which crop, but fields.xml names the crop on every field: the
// number covering most of a field is that crop. -> { idx: 'MAIZE' }
function fruitNamesFromFields(fruits, ids, fieldsXml) {
    const crop = {};
    for (const m of String(fieldsXml || '').matchAll(/<field\b[^>]*\bid="(\d+)"[^>]*\bfruitType="([A-Za-z0-9_]+)"/g)) {
        if (m[2] !== 'UNKNOWN') crop[m[1]] = m[2];
    }
    const per = {};
    for (let i = 0; i < ids.length; i++) {
        const id = ids[i], v = fruits[i];
        if (!id || !v || !crop[id]) continue;
        const c = per[id] || (per[id] = {});
        c[v] = (c[v] || 0) + 1;
    }
    const votes = {};
    Object.entries(per).forEach(([id, c]) => {
        const top = Object.entries(c).sort((a, b) => b[1] - a[1])[0];
        const v = votes[top[0]] || (votes[top[0]] = {});
        v[crop[id]] = (v[crop[id]] || 0) + 1;
    });
    const names = {};
    Object.entries(votes).forEach(([idx, v]) => { names[idx] = Object.entries(v).sort((a, b) => b[1] - a[1])[0][0]; });
    return names;
}

// The save's crops on a side² grid (the middle pixel of each cell):
// { w, h, data (crop number), state (growth state), names } or null.
function readFruitLayer(saveDir, idGrid) {
    const p = path.join(saveDir, 'densityMap_fruits.gdm');
    if (!fs.existsSync(p)) return null;
    const g = require('./tramlines-core').gdmDecode(fs.readFileSync(p));
    const side = idGrid.side, step = g.dim / side, off = Math.floor(step / 2);
    const data = new Uint8Array(side * side), state = new Uint8Array(side * side);
    for (let y = 0; y < side; y++) {
        const row = (Math.floor(y * step) + off) * g.dim;
        for (let x = 0; x < side; x++) {
            const v = g.values[row + Math.floor(x * step) + off];
            data[y * side + x] = v & 63;
            state[y * side + x] = (v >> 6) & 63;
        }
    }
    let fieldsXml = '';
    try { fieldsXml = fs.readFileSync(path.join(saveDir, 'fields.xml'), 'utf-8'); } catch { /* no names */ }
    return { w: side, h: side, data, state, names: fruitNamesFromFields(data, idGrid.data, fieldsXml) };
}

// --- Main entry ---------------------------------------------------------------------
// { ok:true, mapTitle, modName, mapSize, fields: [{ id, pts }], owned: [ids],
//   layers: { soil, ph, nitrogen, yield, fruits } ({ w, h, data } or absent), scales,
//   overview: { png, ready, job } | null }
// or { ok:false, reason } (reasons as readFieldSoilFromSave).
function readFieldMap(careerSavegamePath, farmId, cacheDir) {
    let mod = null;
    try {
        if (!careerSavegamePath || !fs.existsSync(careerSavegamePath)) return { ok: false, reason: 'nosave' };
        const saveDir = path.dirname(careerSavegamePath);
        const career = fs.readFileSync(careerSavegamePath, 'utf-8');
        const mapTitle = (career.match(/<mapTitle>([^<]+)<\/mapTitle>/) || [])[1] || '';
        const map = soilIo.openSaveMap(careerSavegamePath, career);
        if (!map.ok) return map;
        mod = map.mod;
        const flFile = soilIo.infoLayerFile(map.i3d, 'farmlands');
        const farmlands = flFile ? soilIo.readLayer(mod, map.mapRel(flFile)) : null;
        const polys = farmlands ? soilIo.fieldPolygonsWithIds(map.i3d, farmlands, map.mapSize) : [];
        if (!polys.length) return { ok: false, reason: 'nofields', modName: map.modName };
        const owned = soilIo.readOwnedFarmlands(saveDir, farmId);

        // Fields from the worked ground, like the PDA; the map's outlines
        // when the save has no ground map (or it can't be read).
        let fields = null, idGrid = null, shapes = 'outlines';
        const groundPath = path.join(saveDir, 'densityMap_ground.gdm');
        if (fs.existsSync(groundPath)) {
            try {
                const ground = require('./tramlines-core').gdmDecode(fs.readFileSync(groundPath));
                const side = Math.min(FIELD_MAP_GROUND_SIDE, ground.dim);
                const keep = new Set([...polys.map(p => Number(p.id)), ...owned.map(Number)]);
                const labels = groundFieldLabels(ground, farmlands, side, keep);
                fields = fieldsFromLabels(labels, side, map.mapSize);
                idGrid = { side, data: labels };
                shapes = 'ground';
            } catch { fields = null; }
        }
        if (!fields || !fields.length) {
            fields = fieldsFromPolygons(polys);
            idGrid = { side: 1024, data: idGridFromFields(fields, map.mapSize, 1024) };
            shapes = 'outlines';
        }

        const layers = {};
        ['soil', 'ph', 'nitrogen', 'yield'].forEach(kind => {
            const p = path.join(saveDir, FIELD_MAP_RASTERS[kind].file);
            try { if (fs.existsSync(p)) layers[kind] = soilIo.decodeGrle(fs.readFileSync(p)); } catch { /* a layer we can't read stays off */ }
        });
        try { const fr = readFruitLayer(saveDir, idGrid); if (fr) layers.fruits = fr; } catch { /* no crops then */ }
        return {
            ok: true, mapTitle, modName: map.modName, mapSize: map.mapSize, fields, idGrid, shapes,
            info: fieldGridInfo(idGrid, map.mapSize),
            owned, layers,
            scales: readPfScales(careerSavegamePath),
            overview: overviewJob(map, cacheDir)
        };
    } catch (e) {
        return { ok: false, reason: 'parse', error: String(e && e.message || e) };
    } finally {
        if (mod) mod.close();
    }
}

module.exports = {
    FIELD_MAP_RASTERS, FIELD_MAP_VALUE, FIELD_MAP_SOIL_COLORS, FIELD_MAP_OVERVIEW_SIZE,
    readFieldMap, readFruitLayer, fruitNamesFromFields, buildOverview, overviewJob, parsePfScales, scaleLut, pfColor, linearToSrgb,
    overviewFrame, buildLayerRgba, layerValueAt, sampledAt, limeShortfall, fieldLayerStats,
    groundFieldLabels, fieldsFromLabels, fieldsFromPolygons, idGridFromFields, idGridAt, ringArea, fieldGridInfo
};
