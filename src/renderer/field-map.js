// The plan on the game's map, its own item in the sidebar (in the plan's place,
// under the season header): the map's PDA picture with the farm's fields on it, coloured by
// the crop on them, the plan's next crop or who holds them, or pixel by pixel
// by the save's Precision Farming layers (pH, lime, nitrogen, soil, yield).
// The reading (field-map-core.js) runs in field-map-worker.js; the PDA picture
// is made there once per map and kept in Documents\Farmer Planner\cache.
// Wheel = zoom, drag = move, a click on a field of the plan opens it.
// The field window (fields-table.js) shows the same map around its field: two
// scenes (fmapScenes) share the data and the picture, each with its own view.

const fieldMapCore = require('./field-map-core');
const { locatorState: fieldMapLocatorState } = require('./mod-locator');
const FIELD_MAP_CACHE_DIR = path.join(appDataDir, 'cache', 'map-overview');
const FIELD_MAP_SOIL_IDS = ['loamySand', 'sandyLoam', 'loam', 'siltyClay'];
const FIELD_MAP_LAYERS = [
    { id: 'crop', icon: 'fa-seedling', label: 'fieldMapLayerCrop' },
    { id: 'next', icon: 'fa-forward', label: 'fieldMapLayerNext' },
    { id: 'owned', icon: 'fa-house-flag', label: 'fieldMapLayerOwned' },
    { id: 'ph', icon: 'fa-vial', label: 'fieldMapLayerPh', raster: true },
    { id: 'nitrogen', icon: 'fa-leaf', label: 'fieldMapLayerNitrogen', raster: true },
    { id: 'soil', icon: 'fa-layer-group', label: 'fieldMapLayerSoil', raster: true },
    { id: 'yield', icon: 'fa-wheat-awn', label: 'fieldMapLayerYield', raster: true }
];
const FIELD_MAP_MAX_ZOOM = 32;
// Below 1 the whole map shows smaller than the view, with room around it.
const FIELD_MAP_MIN_ZOOM = 0.4;

const fmap = {
    key: null,           // farm + save + the save's time: what `data` is
    loadingKey: null,
    data: null,          // readFieldMap's result (the test farm: its own)
    img: null,           // the PDA picture (an <img> or a canvas)
    picture: 'none',     // none | making | ready
    grids: {},           // grid side -> field ids on it (idGridAt)
    rasters: {},         // layer -> { canvas } in colour, cut to the farm's fields
    stats: {},           // layer -> per field id
    viewMap: null,       // the map the view is for
    worker: null, calls: {}, callId: 0, idleTimer: null
};

// Where the map is drawn: the plan's Map view and the field window. Each keeps
// what it shows and how: the plan it colours (fields, farm, isPast, plan,
// interestKey), its view ({ cx, cz, zoom }: world centre, zoom 1 = the whole
// map), the field under the pointer (hover), a drag, and in the field window
// the field in the middle (focus: its game field ids).
const FIELD_MAP_SCENE_KEYS = ['view', 'hover', 'drag', 'fields', 'farm', 'isPast', 'plan', 'interestKey'];
const fmapScenes = {};
['plan', 'field'].forEach(id => {
    fmapScenes[id] = { id, boxId: id === 'plan' ? 'fields-map' : 'field-modal-map', view: null, hover: null, drag: null,
        fields: [], farm: null, isPast: false, plan: {}, interestKey: '', focus: null, focusKey: '' };
});
let fmapScene = fmapScenes.plan;
// fmap.view and the rest read and write the scene being drawn or handled.
FIELD_MAP_SCENE_KEYS.forEach(k => Object.defineProperty(fmap, k, {
    get: () => fmapScene[k], set: v => { fmapScene[k] = v; }, enumerable: true
}));

// Runs fn with `scene` as the one drawn and handled.
function fieldMapInScene(scene, fn) {
    const was = fmapScene;
    fmapScene = scene;
    try { return fn(); } finally { fmapScene = was; }
}

function fieldMapBox() { return document.getElementById(fmapScene.boxId); }

// A scene's box is on screen: the Map view shown, the field window open.
function fieldMapSceneShown(scene) {
    const box = document.getElementById(scene.boxId);
    if (!box || box.hidden || !box.firstElementChild) return false;
    if (scene.id === 'field') { const m = document.getElementById('field-modal'); return !!m && m.style.display === 'flex'; }
    return true;
}

// After new data: every scene on screen.
function fieldMapRefreshAll() {
    Object.values(fmapScenes).forEach(sc => { if (fieldMapSceneShown(sc)) fieldMapInScene(sc, fieldMapRefresh); });
}

function fieldMapLayer() {
    const id = String(getSetting('fieldMapLayer') || 'crop');
    return FIELD_MAP_LAYERS.some(l => l.id === id) ? id : 'crop';
}

// --- Worker ---------------------------------------------------------------------
function fieldMapCall(op, args) {
    if (!fmap.worker) {
        const { fork } = require('child_process');
        fmap.worker = fork(path.join(__dirname, 'field-map-worker.js'), [], {
            execPath: process.execPath,
            env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
            serialization: 'advanced',
            stdio: ['ignore', 'inherit', 'inherit', 'ipc']
        });
        fmap.worker.on('message', m => {
            const done = fmap.calls[m.id];
            if (done) { delete fmap.calls[m.id]; done(m); }
        });
        fmap.worker.on('exit', () => {
            fmap.worker = null;
            Object.keys(fmap.calls).forEach(k => { fmap.calls[k]({ ok: false, error: 'worker exited' }); delete fmap.calls[k]; });
        });
    }
    clearTimeout(fmap.idleTimer);
    return new Promise((resolve, reject) => {
        const id = ++fmap.callId;
        fmap.calls[id] = m => {
            // Nothing to do for a minute: let the process go.
            if (!Object.keys(fmap.calls).length) {
                fmap.idleTimer = setTimeout(() => { if (fmap.worker && !Object.keys(fmap.calls).length) fmap.worker.kill(); }, 60000);
            }
            if (m.ok) resolve(m.result); else reject(new Error(m.error));
        };
        fmap.worker.send({ id, op, args });
    });
}

// --- Data -------------------------------------------------------------------------
function fieldMapKeyOf(farm) {
    let time = 0;
    try { time = fs.statSync(farm.saveGamePath).mtimeMs; } catch { /* no save */ }
    return [farm.id, farm.saveGamePath, time, gameFarmIdOf(farm)].join('|');
}

function fieldMapEnsureData(farm) {
    if (!farm) return;
    if (farm.id === DEV_FARM_ID) {
        if (fmap.key !== 'dev') fieldMapSetData('dev', buildDevFieldMap());
        return;
    }
    if (!farm.saveGamePath) {
        if (fmap.key !== 'nosave') fieldMapSetData('nosave', { ok: false, reason: 'nolink' });
        return;
    }
    const key = fieldMapKeyOf(farm);
    if (key === fmap.key || key === fmap.loadingKey) return;
    fmap.loadingKey = key;
    fieldMapCall('read', { save: farm.saveGamePath, farmId: gameFarmIdOf(farm), cacheDir: FIELD_MAP_CACHE_DIR, locator: fieldMapLocatorState() })
        .then(res => res, err => ({ ok: false, reason: 'parse', error: String(err && err.message || err) }))
        .then(res => {
            if (fmap.loadingKey !== key) return;
            fmap.loadingKey = null;
            fieldMapSetData(key, res);
            fieldMapRefreshAll();
        });
}

function fieldMapSetData(key, data) {
    const sameMap = data && data.ok && fmap.data && fmap.data.ok && fmap.data.modName === data.modName && fmap.data.mapSize === data.mapSize;
    fmap.key = key;
    fmap.data = data;
    fmap.grids = {};
    fmap.rasters = {};
    fmap.stats = {};
    Object.values(fmapScenes).forEach(sc => { sc.hover = null; if (!sameMap) sc.view = null; });
    if (!sameMap) { fmap.img = null; fmap.picture = 'none'; fmap.autoCut = 0; fmap.picEdit = null; }
    if (!data || !data.ok) return;
    if (!data.info) data.info = fieldMapCore.fieldGridInfo(data.idGrid, data.mapSize);
    if (data.overviewRgba) {
        const { w, h, data: px } = data.overviewRgba;
        const c = document.createElement('canvas');
        c.width = w; c.height = h;
        c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(px), w, h), 0, 0);
        fmap.img = c;
        fmap.autoCut = fieldMapFrameCut(c);
        fmap.picture = 'ready';
    } else if (data.overview && !(sameMap && fmap.picture !== 'none')) {
        const ov = data.overview;
        const load = png => {
            if (!png || fmap.data !== data) { if (fmap.data === data) { fmap.picture = 'none'; fieldMapRefreshAll(); } return; }
            const img = new Image();
            img.onload = () => {
                if (fmap.data !== data) return;
                fmap.img = img;
                fmap.autoCut = fieldMapFrameCut(img);
                fmap.picture = 'ready';
                Object.values(fmapScenes).forEach(sc => { sc.view = null; });
                fieldMapRefreshAll();
            };
            img.onerror = () => { if (fmap.data === data) { fmap.picture = 'none'; fieldMapRefreshAll(); } };
            img.src = require('url').pathToFileURL(png).href + '?v=' + encodeURIComponent(ov.job.stamp);
        };
        fmap.picture = 'making';
        if (ov.ready) load(ov.png);
        else fieldMapCall('overview', { job: ov.job }).then(r => load(r && r.png), () => load(null));
    }
}

// The plan's entries on each game field id (a field "3-4" on 3 and 4).
function fieldMapPlanOf(fields) {
    const byId = {};
    (fields || []).forEach((field, idx) => {
        String(field.number || '').split(/[^0-9]+/).filter(Boolean).map(s => String(parseInt(s, 10))).forEach(id => {
            (byId[id] = byId[id] || []).push({ field, idx });
        });
    });
    return byId;
}

// The fields the PF layers are shown on: the plan's and the farm's own land.
function fieldMapInterest() {
    const ids = new Set(Object.keys(fmap.plan));
    ((fmap.data && fmap.data.owned) || []).forEach(id => ids.add(String(id)));
    return ids;
}

// Field ids on a side² grid (cached).
function fieldMapGrid(side) {
    if (!fmap.grids[side]) fmap.grids[side] = fieldMapCore.idGridAt(fmap.data, side);
    return fmap.grids[side];
}

function fieldMapBaseLayer(kind) {
    const L = (fmap.data && fmap.data.layers) || {};
    if (kind === 'crop') return L.fruits;
    return kind === 'lime' ? L.ph : L[kind];
}

// Drawn pixel by pixel: the PF layers, and the crop now when the save's
// crops could be read (else each field in its plan crop's colour).
function fieldMapIsRaster(layer) {
    const def = FIELD_MAP_LAYERS.find(l => l.id === layer);
    return !!(def && def.raster) || (layer === 'crop' && !!fieldMapBaseLayer('crop'));
}

// The game's name of the crop growing at a cell of the crop layer ('' = none).
function fieldMapFruitAt(i) {
    const fr = fieldMapBaseLayer('crop');
    const v = fr && fr.data[i];
    return v ? formatCropName(fr.names[v] || '') : '';
}

// The crop layer: every field's ground in the colour of what grows there.
function fieldMapCropRgba(fr) {
    const grid = fieldMapGrid(fr.w), px = new Uint8ClampedArray(fr.w * fr.h * 4);
    const probe = document.createElement('canvas').getContext('2d');
    const rgb = {};
    Object.entries(fr.names).forEach(([v, name]) => {
        probe.fillStyle = '#000';
        probe.fillStyle = rotationCropColor(formatCropName(name));
        const hex = String(probe.fillStyle);
        rgb[v] = /^#[0-9a-f]{6}$/i.test(hex) ? [1, 3, 5].map(k => parseInt(hex.slice(k, k + 2), 16)) : null;
    });
    for (let i = 0; i < fr.data.length; i++) {
        const c = grid[i] && rgb[fr.data[i]];
        if (!c) continue;
        const o = i * 4;
        px[o] = c[0]; px[o + 1] = c[1]; px[o + 2] = c[2]; px[o + 3] = 200;
    }
    return { w: fr.w, h: fr.h, data: px };
}

// Cached per kind and the scene's fields of interest (the scenes may colour different plans).
function fieldMapRaster(kind) {
    const key = fmap.interestKey + '|' + kind;
    if (fmap.rasters[key] !== undefined) return fmap.rasters[key];
    const base = fieldMapBaseLayer(kind);
    let out = null;
    if (base) {
        const grid = fieldMapGrid(base.w), interest = fieldMapInterest();
        const mask = new Uint8Array(grid.length);
        for (let i = 0; i < grid.length; i++) mask[i] = grid[i] && (!interest.size || interest.has(String(grid[i]))) ? 1 : 0;
        const rgba = kind === 'crop' ? fieldMapCropRgba(base) : fieldMapCore.buildLayerRgba(kind, fmap.data, mask);
        if (rgba) {
            const c = document.createElement('canvas');
            c.width = rgba.w; c.height = rgba.h;
            c.getContext('2d').putImageData(new ImageData(rgba.data, rgba.w, rgba.h), 0, 0);
            out = { canvas: c };
        }
    }
    fmap.rasters[key] = out;
    return out;
}

function fieldMapStats(kind) {
    if (!fmap.stats[kind]) {
        const base = fieldMapBaseLayer(kind);
        fmap.stats[kind] = base ? fieldMapCore.fieldLayerStats(kind, fmap.data, fieldMapGrid(base.w)) : {};
    }
    return fmap.stats[kind];
}

// --- Colours of the field layers --------------------------------------------------------
function fieldMapCropOf(id, layer) {
    const entries = fmap.plan[id];
    if (!entries) return '';
    const e = entries[0];
    if (layer === 'crop') return e.field.crop || '';
    if (fmap.isPast || !fmap.farm) return '';
    const step = (typeof rotationPlanSteps === 'function' ? rotationPlanSteps(fmap.farm, e.field, 1) : [])[0];
    return step && step.crops && step.crops[0] ? step.crops[0] : '';
}

// 'owned' | 'leased' | 'plan' | '' for the ownership layer.
function fieldMapHoldOf(id) {
    const entries = fmap.plan[id];
    if (entries && entries.some(e => e.field.lease)) return 'leased';
    if (((fmap.data && fmap.data.owned) || []).map(String).includes(String(id))) return 'owned';
    return entries ? 'plan' : '';
}

function fieldMapCss(name, fallback) {
    const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return v || fallback;
}

// Colours that stand out on the map's greens.
function fieldMapHoldColor(hold) {
    return { owned: fieldMapCss('--color-sky', '#3E7089'), leased: fieldMapCss('--color-accent', '#C97A2B'), plan: fieldMapCss('--color-rust', '#A6452B') }[hold] || '';
}

// --- Drawing ------------------------------------------------------------------------
function fieldMapCanvas() { const box = fieldMapBox(); return box ? box.querySelector('.fields-map-canvas') : null; }

function fieldMapSize() {
    const c = fieldMapCanvas();
    return c ? { w: c.clientWidth, h: c.clientHeight } : { w: 0, h: 0 };
}

// The share of the picture cut off each side by default: its dark frame (the
// widest side's, so the map stays square). Kept inside where the player placed the picture.
function fieldMapFrameCut(img) {
    try {
        const n = 512, c = document.createElement('canvas');
        c.width = n; c.height = n;
        const ctx = c.getContext('2d');
        ctx.drawImage(img, 0, 0, n, n);
        const f = fieldMapCore.overviewFrame(ctx.getImageData(0, 0, n, n).data, n, n);
        return Math.min(0.1, Math.max(f.l, f.t, f.r, f.b));
    } catch (e) { return 0; }
}

// Where the picture lies under the fields, in world metres { x0, z0, x1, z1 }:
// where the game puts it, unless the player moved or stretched it (Align the
// picture with the fields), kept per map. The game's PDA (IngameMap,
// mapExtensionScaleFactor 0.5, mapExtensionOffset 0.25) draws the map's world
// in the middle half of the picture: the picture is twice the map across,
// centred on it, the land around the map in the outer quarter on each side.
function fieldMapPicSaved() {
    let all = {};
    try { all = JSON.parse(getSetting('fieldMapPictures') || '{}') || {}; } catch (e) { /* none */ }
    const r = fmap.data && all[fmap.data.modName];
    return r && ['x0', 'z0', 'x1', 'z1'].every(k => typeof r[k] === 'number') && r.x1 > r.x0 && r.z1 > r.z0 ? r : null;
}

function fieldMapPicRect() {
    const half = fmap.data.mapSize / 2;
    return fmap.picEdit || fieldMapPicSaved() || { x0: -2 * half, z0: -2 * half, x1: 2 * half, z1: 2 * half };
}

// The part of the map shown, in world metres: the whole picture less its dark
// frame, as the PDA lets you move over all of it (without a picture: the map;
// while aligning: the picture's place and as much again around it, at the scale
// from before, so the view holds still). span = the longer side.
function fieldMapFrame() {
    const half = fmap.data.mapSize / 2, p = fieldMapPicRect();
    let f;
    if (fmap.picEdit) return { x0: -4 * half, z0: -4 * half, x1: 4 * half, z1: 4 * half, span: fmap.picEditSpan || 4 * half };
    if (!fmap.img) f = { x0: -half, z0: -half, x1: half, z1: half };
    else {
        const a = fmap.autoCut || 0, cw = (p.x1 - p.x0) * a, ch = (p.z1 - p.z0) * a;
        f = { x0: p.x0 + cw, z0: p.z0 + ch, x1: p.x1 - cw, z1: p.z1 - ch };
        if (!(f.x1 > f.x0 && f.z1 > f.z0)) f = { x0: -half, z0: -half, x1: half, z1: half };
    }
    f.span = Math.max(f.x1 - f.x0, f.z1 - f.z0);
    return f;
}

// The farm's own fields: the plan's, else the land the save says is yours.
function fieldMapOwnIds() {
    const ids = new Set(Object.keys(fmap.plan));
    if (!ids.size) ((fmap.data && fmap.data.owned) || []).forEach(id => ids.add(String(id)));
    return ids;
}

// The view on the farm's main group of fields: the spot with the most field
// area within a sixth of the map (400 m at least), and the fields around it (the whole map
// when the farm has none on it). Fields far off stay a zoom-out away.
function fieldMapFitView() {
    const d = fmap.data;
    if (!d || !d.ok) return;
    if (fmapScene.focus) { fieldMapFitFocus(); return; }
    const ids = fieldMapOwnIds();
    const own = [...ids].map(id => d.info[id]).filter(Boolean)
        .map(i => ({ ...i, x: (i.x0 + i.x1) / 2, z: (i.z0 + i.z1) / 2 }));
    if (!own.length) { fmap.view = { cx: 0, cz: 0, zoom: 1 }; fieldMapClampView(); return; }
    const radius = Math.max(400, d.mapSize / 6);
    const near = (a, b) => Math.hypot(a.x - b.x, a.z - b.z) <= radius;
    let best = null, bestArea = -1;
    own.forEach(a => {
        const sum = own.filter(b => near(a, b)).reduce((s, b) => s + b.area, 0);
        if (sum > bestArea) { bestArea = sum; best = a; }
    });
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    own.filter(b => near(best, b)).forEach(b => {
        x0 = Math.min(x0, b.x0); x1 = Math.max(x1, b.x1); z0 = Math.min(z0, b.z0); z1 = Math.max(z1, b.z1);
    });
    // Zoom 1 = the map across the canvas's shorter side; the fields with a margin.
    const { w, h } = fieldMapSize(), cw = w || 800, ch = h || 600;
    const scale = Math.min(cw / Math.max(1, x1 - x0), ch / Math.max(1, z1 - z0)) / 1.15;
    const zoom = scale / (Math.min(cw, ch) / fieldMapFrame().span);
    fmap.view = { cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, zoom: Math.max(1, Math.min(FIELD_MAP_MAX_ZOOM, zoom)) };
    fieldMapClampView();
}

// The field window: its field in the middle with the land around it (the
// fields next to it in view), like the PDA zoomed in on it.
function fieldMapFitFocus() {
    const d = fmap.data, boxes = fmapScene.focus.map(id => d.info[id]).filter(Boolean);
    if (!boxes.length) { fmapScene.focus = null; fieldMapFitView(); return; }
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    boxes.forEach(b => { x0 = Math.min(x0, b.x0); x1 = Math.max(x1, b.x1); z0 = Math.min(z0, b.z0); z1 = Math.max(z1, b.z1); });
    // At least 250 m across, so a small field still shows where it lies.
    const pad = v => Math.max(250, v) / 2;
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, hw = pad(x1 - x0), hz = pad(z1 - z0);
    const { w, h } = fieldMapSize(), cw = w || 800, ch = h || 600;
    const scale = Math.min(cw / (2 * hw), ch / (2 * hz)) / 1.8;
    const zoom = scale / (Math.min(cw, ch) / fieldMapFrame().span);
    fmap.view = { cx, cz, zoom: Math.max(1, Math.min(FIELD_MAP_MAX_ZOOM, zoom)) };
    // The view stays on the field: no zooming out past this, the middle within the field.
    fmapScene.focusLock = { x0, z0, x1, z1, minZoom: fmap.view.zoom };
    fieldMapClampView();
}

function fieldMapScale() {
    const { w, h } = fieldMapSize();
    return Math.min(w, h) / fieldMapFrame().span * fmap.view.zoom;
}

function fieldMapToScreen(wx, wz) {
    const { w, h } = fieldMapSize(), s = fieldMapScale(), v = fmap.view;
    return [(wx - v.cx) * s + w / 2, (wz - v.cz) * s + h / 2];
}

function fieldMapToWorld(px, py) {
    const { w, h } = fieldMapSize(), s = fieldMapScale(), v = fmap.view;
    return [(px - w / 2) / s + v.cx, (py - h / 2) / s + v.cz];
}

function fieldMapDraw() {
    const c = fieldMapCanvas();
    const box = fieldMapBox();
    if (!c || !box || box.hidden) return;
    const { w, h } = fieldMapSize();
    if (!w || !h) return;
    const dpr = window.devicePixelRatio || 1;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
    const ctx = c.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const d = fmap.data;
    if (!d || !d.ok) return;
    if (!fmap.view) fieldMapFitView();
    const M = d.mapSize, s = fieldMapScale();
    const [ox, oy] = fieldMapToScreen(-M / 2, -M / 2);
    const layer = fieldMapLayer(), raster = fieldMapIsRaster(layer);
    // Everything inside the shown part of the map only.
    const fr = fieldMapFrame(), [fx0, fy0] = fieldMapToScreen(fr.x0, fr.z0);
    ctx.save();
    ctx.beginPath();
    ctx.rect(fx0, fy0, (fr.x1 - fr.x0) * s, (fr.z1 - fr.z0) * s);
    ctx.clip();

    if (fmap.img) {
        const p = fieldMapPicRect(), [px0, py0] = fieldMapToScreen(p.x0, p.z0);
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(fmap.img, px0, py0, (p.x1 - p.x0) * s, (p.z1 - p.z0) * s);
    } else {
        ctx.fillStyle = fieldMapCss('--color-surface-alt', '#E6DAB4');
        ctx.fillRect(ox, oy, M * s, M * s);
    }
    // A shade over the picture so the colours read, darker off the farm's fields.
    const ownIds = fieldMapOwnIds();
    // A field's edges and holes as one path (filled even-odd).
    const tracePolys = list => list.forEach(f => f.rings.forEach(r => {
        r.forEach(([x, z], i) => { const [px, py] = fieldMapToScreen(x, z); if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py); });
        ctx.closePath();
    }));
    // Over all that shows, the land around the map too (no seam at its edge).
    const fw = (fr.x1 - fr.x0) * s, fh = (fr.z1 - fr.z0) * s;
    ctx.fillStyle = raster ? 'rgba(12, 18, 14, 0.3)' : 'rgba(12, 18, 14, 0.12)';
    ctx.fillRect(fx0, fy0, fw, fh);
    if (ownIds.size) {
        ctx.beginPath();
        ctx.rect(fx0, fy0, fw, fh);
        tracePolys(d.fields.filter(f => ownIds.has(String(f.id))));
        ctx.fillStyle = 'rgba(12, 18, 14, 0.38)';
        ctx.fill('evenodd');
    }

    if (raster) {
        const r = fieldMapRaster(layer);
        if (r) {
            ctx.imageSmoothingEnabled = false;
            ctx.drawImage(r.canvas, ox, oy, M * s, M * s);
        }
    }

    const searching = typeof fieldSearchQuery === 'function' && !!fieldSearchQuery();
    const matches = id => !searching || (fmap.plan[id] || []).some(e => fieldMatchesSearch(e.field, fmap.farm));
    const tracePath = f => { ctx.beginPath(); tracePolys([f]); };
    // Fields: the vector layers fill the plan's, every field gets its outline,
    // the farm's own on top in white.
    const fieldsInOrder = [...d.fields].sort((a, b) => (ownIds.has(String(a.id)) ? 1 : 0) - (ownIds.has(String(b.id)) ? 1 : 0));
    fieldsInOrder.forEach(f => {
        const id = String(f.id), inPlan = !!fmap.plan[id], own = ownIds.has(id);
        tracePath(f);
        if (!raster && matches(id)) {
            const color = layer === 'owned' ? fieldMapHoldColor(fieldMapHoldOf(id)) : (inPlan ? rotationCropColor(fieldMapCropOf(id, layer)) : '');
            if (color && color !== 'transparent') {
                ctx.globalAlpha = 0.62;
                ctx.fillStyle = color;
                ctx.fill('evenodd');
                ctx.globalAlpha = 1;
            }
        }
        if (own && matches(id)) {
            // A dark edge under the white line keeps it visible on light ground.
            ctx.lineWidth = 4;
            ctx.strokeStyle = 'rgba(12, 18, 14, 0.55)';
            ctx.stroke();
            ctx.lineWidth = 2;
            ctx.strokeStyle = '#ffffff';
        } else {
            ctx.lineWidth = 1;
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
        }
        ctx.stroke();
    });
    // The field window: the other fields and land dimmed, its field outlined.
    const focus = fmapScene.focus ? d.fields.filter(f => fmapScene.focus.includes(String(f.id))) : [];
    if (focus.length) {
        ctx.beginPath();
        ctx.rect(fx0, fy0, fw, fh);
        tracePolys(focus);
        ctx.fillStyle = 'rgba(12, 18, 14, 0.42)';
        ctx.fill('evenodd');
        focus.forEach(f => {
            tracePath(f);
            ctx.lineWidth = 6;
            ctx.strokeStyle = 'rgba(12, 18, 14, 0.6)';
            ctx.stroke();
            ctx.lineWidth = 3;
            ctx.strokeStyle = '#ffffff';
            ctx.stroke();
        });
    }
    if (fmap.hover) {
        ctx.lineWidth = 3;
        ctx.strokeStyle = fieldMapCss('--color-accent', '#C97A2B');
        d.fields.filter(f => String(f.id) === fmap.hover.id).forEach(f => { tracePath(f); ctx.stroke(); });
    }

    // Numbers of the farm's fields at the spot deepest inside each, smaller
    // when the field is narrow on screen; the biggest fields first, and a number
    // that would cover one already drawn is left out (zoom in to see it).
    const font = fieldMapCss('--font-body', 'sans-serif');
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const placed = [];
    [...ownIds].filter(id => d.info[id] && matches(id)).map(id => [id, d.info[id]])
        .sort((a, b) => b[1].area - a[1].area).forEach(([id, b]) => {
        const small = b.r * 2 * s < 30;
        const size = small ? 10 : 12, hgt = small ? 15 : 18;
        ctx.font = `700 ${size}px ${font}`;
        const [px, py] = fieldMapToScreen(b.x, b.z);
        const tw = ctx.measureText(id).width + (small ? 7 : 10);
        const box = { x: px - tw / 2, y: py - hgt / 2, w: tw, h: hgt };
        if (placed.some(o => box.x < o.x + o.w + 2 && o.x < box.x + box.w + 2 && box.y < o.y + o.h + 2 && o.y < box.y + box.h + 2)) return;
        placed.push(box);
        ctx.fillStyle = 'rgba(28, 42, 32, 0.85)';
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(box.x, box.y, box.w, box.h, hgt / 2); else ctx.rect(box.x, box.y, box.w, box.h);
        ctx.fill();
        ctx.fillStyle = '#F8F3E4';
        ctx.fillText(id, px, py + 0.5);
    });
    ctx.restore();
    if (fmap.picEdit) fieldMapDrawAlign(ctx);
}

// --- Align the picture with the fields ----------------------------------------------------
// The picture being placed, as a rectangle on screen.
function fieldMapAlignRect() {
    const p = fmap.picEdit;
    const [x0, y0] = fieldMapToScreen(p.x0, p.z0);
    const [x1, y1] = fieldMapToScreen(p.x1, p.z1);
    return { x0, y0, x1, y1 };
}

// The picture's edges with a handle in the middle of each.
function fieldMapDrawAlign(ctx) {
    const r = fieldMapAlignRect(), accent = fieldMapCss('--color-accent', '#C97A2B');
    ctx.lineWidth = 2;
    ctx.strokeStyle = accent;
    ctx.strokeRect(r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0);
    const mx = (r.x0 + r.x1) / 2, my = (r.y0 + r.y1) / 2;
    [[r.x0, my, 8, 28], [r.x1, my, 8, 28], [mx, r.y0, 28, 8], [mx, r.y1, 28, 8]].forEach(([x, y, hw, hh]) => {
        ctx.fillStyle = accent;
        ctx.fillRect(x - hw / 2, y - hh / 2, hw, hh);
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(x - hw / 2, y - hh / 2, hw, hh);
    });
}

// What a press at px, py grabs while aligning: an edge ('l' | 't' | 'r' | 'b',
// within 10 px), the picture ('move') or nothing (the view moves).
function fieldMapAlignGrabAt(px, py) {
    const r = fieldMapAlignRect(), near = 10;
    const inY = py > r.y0 - near && py < r.y1 + near, inX = px > r.x0 - near && px < r.x1 + near;
    const opts = [];
    if (inY) opts.push(['l', Math.abs(px - r.x0)], ['r', Math.abs(px - r.x1)]);
    if (inX) opts.push(['t', Math.abs(py - r.y0)], ['b', Math.abs(py - r.y1)]);
    const best = opts.filter(o => o[1] <= near).sort((a, b) => a[1] - b[1])[0];
    if (best) return best[0];
    return px > r.x0 && px < r.x1 && py > r.y0 && py < r.y1 ? 'move' : null;
}

// Drags what was grabbed (from: the picture when the press began) by the
// pointer's move since the press. An edge scales the whole picture about its
// centre, keeping its proportions: the opposite edge moves out as far, so the
// centre stays put. The picture keeps a tenth of the map's size.
function fieldMapAlignDrag(grab, from, dxPx, dyPx) {
    const s = fieldMapScale(), dx = dxPx / s, dz = dyPx / s, min = fmap.data.mapSize / 10;
    const w = from.x1 - from.x0, h = from.z1 - from.z0;
    let p = { ...from };
    if (grab === 'move') p = { x0: from.x0 + dx, x1: from.x1 + dx, z0: from.z0 + dz, z1: from.z1 + dz };
    else {
        const grow = { l: -dx, r: dx, t: -dz, b: dz }[grab];
        const across = grab === 'l' || grab === 'r' ? w : h;
        const k = Math.max(min / Math.min(w, h), (across + 2 * grow) / across);
        const nw = w * k, nh = h * k, mx = (from.x0 + from.x1) / 2, mz = (from.z0 + from.z1) / 2;
        p = { x0: mx - nw / 2, x1: mx + nw / 2, z0: mz - nh / 2, z1: mz + nh / 2 };
    }
    fmap.picEdit = p;
    fieldMapAlignBar();
    fieldMapDraw();
}

function fieldMapAlignNudge(dx, dz) {
    const p = fmap.picEdit;
    fmap.picEdit = { x0: p.x0 + dx, x1: p.x1 + dx, z0: p.z0 + dz, z1: p.z1 + dz };
    fieldMapAlignBar();
    fieldMapDraw();
}

function fieldMapAlignStart() {
    if (!(fmap.data && fmap.data.ok && fmap.img)) return;
    fmap.picEditSpan = fieldMapFrame().span;
    fmap.picEdit = { ...fieldMapPicRect() };
    fmap.hover = null;
    fieldMapShowTip(null);
    fieldMapRefresh();
}

// how: 'save' | 'reset' | 'cancel'
function fieldMapAlignEnd(how) {
    if (!fmap.picEdit) return;
    const mod = fmap.data && fmap.data.modName;
    if (mod && how !== 'cancel') {
        let all = {};
        try { all = JSON.parse(getSetting('fieldMapPictures') || '{}') || {}; } catch (e) { /* none */ }
        const round = v => Math.round(v * 100) / 100, p = fmap.picEdit;
        if (how === 'save') all[mod] = { x0: round(p.x0), z0: round(p.z0), x1: round(p.x1), z1: round(p.z1) };
        else delete all[mod];
        try { setSetting('fieldMapPictures', JSON.stringify(all)); } catch (e) { /* not kept */ }
    }
    fmap.picEdit = null;
    fieldMapClampView();
    fieldMapRefresh();
}

// The bar under the map while aligning: what to do, where the picture is, the buttons.
function fieldMapAlignBar() {
    const box = fieldMapBox(), el = box && box.querySelector('.fields-map-crop');
    if (!el) return;
    el.hidden = !fmap.picEdit;
    if (!fmap.picEdit) { el.innerHTML = ''; delete el.dataset.ready; return; }
    const half = fmap.data.mapSize / 2, p = fmap.picEdit;
    const m = v => fieldMapFmt(v, 1);
    const where = t('fieldMapAlignWhere').replace('{x}', m((p.x0 + p.x1) / 2)).replace('{z}', m((p.z0 + p.z1) / 2))
        .replace('{w}', m(p.x1 - p.x0)).replace('{h}', m(p.z1 - p.z0)).replace('{map}', m(2 * half));
    const text = `<p class="fields-map-crop-hint">${escapeHtml(t('fieldMapAlignHint'))}</p><p class="fields-map-crop-sides">${escapeHtml(where)}</p>`;
    if (el.dataset.ready) { el.querySelector('.fields-map-crop-text').innerHTML = text; return; }
    el.dataset.ready = '1';
    el.innerHTML = `<div class="fields-map-crop-text">${text}</div>
        <div class="fields-map-crop-actions">
            <button type="button" class="btn btn--sm btn--secondary" data-align="cancel">${escapeHtml(t('fieldMapAlignCancel'))}</button>
            <button type="button" class="btn btn--sm btn--secondary" data-align="reset">${escapeHtml(t('fieldMapAlignReset'))}</button>
            <button type="button" class="btn btn--sm" data-align="save">${escapeHtml(t('fieldMapAlignSave'))}</button>
        </div>`;
}

// --- Text ---------------------------------------------------------------------------
function fieldMapFmt(v, digits) {
    return Number(v).toLocaleString(FIN_LOCALE(), { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

function fieldMapValueText(kind, v) {
    if (v == null) return t('fieldMapNoData');
    if (kind === 'ph') return `pH ${fieldMapFmt(v, 2)}`;
    if (kind === 'nitrogen') return `${fieldMapFmt(v, 0)} kg N/ha`;
    if (kind === 'yield') return `${fieldMapFmt(v, 1)} %`;
    if (kind === 'lime') return v <= 0 ? t('fieldMapLimeOk') : t('fieldMapLimeShort').replace('{v}', fieldMapFmt(v, 2));
    if (kind === 'soil') return soilLabel(FIELD_MAP_SOIL_IDS[v & 3]);
    return String(v);
}

function fieldMapEmptyText(d) {
    const reason = d && d.reason;
    if (reason === 'nolink') return t('fieldMapNoSave');
    if (reason === 'dlcmap') return t('fieldMapDlc');
    if (reason === 'nomod') return t('fieldMapNoMod').replace('{mod}', d.modName || '');
    if (reason === 'noinstall' || reason === 'nomap') return t('fieldMapNoInstall');
    if (reason === 'nofields') return t('fieldMapNoFields');
    return t('fieldMapFailed');
}

function fieldMapStatusText() {
    if (fmap.loadingKey && (!fmap.data || !fmap.data.ok)) return t('fieldMapLoading');
    if (fmap.data && !fmap.data.ok) return fieldMapEmptyText(fmap.data);
    return '';
}

// Below the map: what the colours mean.
function fieldMapLegendHtml() {
    const d = fmap.data;
    if (!d || !d.ok) return '';
    const layer = fieldMapLayer();
    const swatch = (color, label) => `<span class="fields-map-key"><span class="fields-map-swatch" style="background:${escapeHtml(color)}"></span>${label}</span>`;
    if (layer === 'crop' && fieldMapBaseLayer('crop')) {
        const fr = fieldMapBaseLayer('crop'), grid = fieldMapGrid(fr.w), interest = fieldMapInterest(), count = {};
        for (let i = 0; i < fr.data.length; i++) {
            if (!grid[i] || !fr.data[i] || (interest.size && !interest.has(String(grid[i])))) continue;
            const name = fieldMapFruitAt(i);
            if (name) count[name] = (count[name] || 0) + 1;
        }
        const crops = Object.keys(count).sort((a, b) => translateCropName(a).localeCompare(translateCropName(b)));
        const source = `<span class="fields-map-source"><i class="fa-solid fa-floppy-disk" aria-hidden="true"></i> ${escapeHtml(t('fieldMapFromSave'))}</span>`;
        if (!crops.length) return `<p class="fields-map-note">${escapeHtml(t('fieldMapNoCrops'))}</p><div class="fields-map-notes">${source}</div>`;
        return `<div class="fields-map-keys">${crops.map(c => swatch(rotationCropColor(c), `${fillIconHtml(c, 'fields-map-key-icon')}${escapeHtml(translateCropName(c))}`)).join('')}</div><div class="fields-map-notes">${source}</div>`;
    }
    if (layer === 'crop' || layer === 'next') {
        const crops = [...new Set(Object.keys(fmap.plan).map(id => fieldMapCropOf(id, layer)).filter(Boolean))]
            .sort((a, b) => translateCropName(a).localeCompare(translateCropName(b)));
        if (!crops.length) return `<p class="fields-map-note">${escapeHtml(t(layer === 'next' && fmap.isPast ? 'fieldMapNextPast' : 'fieldMapNoCrops'))}</p>`;
        return `<div class="fields-map-keys">${crops.map(c => swatch(rotationCropColor(c), `${fillIconHtml(c, 'fields-map-key-icon')}${escapeHtml(translateCropName(c))}`)).join('')}</div>`;
    }
    if (layer === 'owned') {
        return `<div class="fields-map-keys">${['owned', 'leased', 'plan'].map(k => swatch(fieldMapHoldColor(k), escapeHtml(t('fieldMapHold_' + k)))).join('')}</div>`;
    }
    const base = fieldMapBaseLayer(layer);
    if (!base) return `<p class="fields-map-note">${escapeHtml(t(layer === 'yield' ? 'fieldMapNoYield' : 'fieldMapNoPf'))}</p>`;
    const source = `<span class="fields-map-source"><i class="fa-solid fa-floppy-disk" aria-hidden="true"></i> ${escapeHtml(t('fieldMapFromSave'))}</span>`;
    const faded = layer === 'ph' || layer === 'nitrogen'
        ? `<span class="fields-map-source"><span class="fields-map-swatch is-faded" aria-hidden="true"></span>${escapeHtml(t('fieldMapUnsampled'))}</span>` : '';
    if (layer === 'soil') {
        const keys = fieldMapCore.FIELD_MAP_SOIL_COLORS.map((c, i) => swatch(c, escapeHtml(soilLabel(FIELD_MAP_SOIL_IDS[i])))).join('');
        return `<div class="fields-map-keys">${keys}</div><div class="fields-map-notes">${source}</div>`;
    }
    // A colour bar from the game's own scale, with its ends and middle.
    const r = fieldMapCore.FIELD_MAP_RASTERS[layer];
    const lut = fieldMapCore.scaleLut(d.scales[layer]);
    const states = layer === 'nitrogen' ? [1, 9, 17, 25, 33, 41, 45] : [1, 5, 9, 13, 17, 21, 25, 29, 31];
    const grad = states.map(v => `rgb(${lut[v].join(',')})`).join(', ');
    const mid = (r.min + r.max) / 2;
    const ends = [r.min, mid, r.max].map(v => `<span>${escapeHtml(fieldMapValueText(layer, v))}</span>`).join('');
    return `<div class="fields-map-scale"><span class="fields-map-bar-gradient" style="background:linear-gradient(90deg, ${grad})"></span><span class="fields-map-scale-ends">${ends}</span></div>`
        + `<div class="fields-map-notes">${source}${faded}</div>`;
}

function fieldMapTipHtml(hit) {
    const id = hit.id, entries = fmap.plan[id] || [];
    const layer = fieldMapLayer();
    const name = entries.length ? fieldNameOf(fmap.farm, String(entries[0].field.number || '').trim()) : '';
    let html = `<strong>${escapeHtml(t('fieldMapField').replace('{n}', id))}${name ? ' · ' + escapeHtml(name) : ''}</strong>`;
    if (!entries.length) html += `<span>${escapeHtml(t(fieldMapHoldOf(id) === 'owned' ? 'fieldMapOwnedNotPlanned' : 'fieldMapNotInPlan'))}</span>`;
    else {
        const crops = [...new Set(entries.map(e => e.field.crop).filter(Boolean))];
        if (layer === 'next') {
            const next = fieldMapCropOf(id, 'next');
            html += `<span>${next ? `${fillIconHtml(next, 'fields-map-key-icon')}${escapeHtml(t('fieldMapNextIs').replace('{c}', translateCropName(next)))}` : escapeHtml(t('fieldMapNoNext'))}</span>`;
        } else {
            html += `<span>${crops.length ? crops.map(c => `${fillIconHtml(c, 'fields-map-key-icon')}${escapeHtml(translateCropName(c))}`).join(', ') : escapeHtml(t('fieldMapNoCrop'))}</span>`;
        }
    }
    if (layer === 'owned') html += `<span>${escapeHtml(t('fieldMapHold_' + (fieldMapHoldOf(id) || 'none')))}</span>`;
    if (layer === 'crop' && fieldMapBaseLayer('crop')) {
        const here = fieldMapFruitAt(hit.cell(fieldMapBaseLayer('crop').w));
        html += `<span>${escapeHtml(t('fieldMapInGame'))}: ${here ? `${fillIconHtml(here, 'fields-map-key-icon')}${escapeHtml(translateCropName(here))}` : escapeHtml(t('fieldMapNoCrop'))}</span>`;
    } else if (fieldMapIsRaster(layer) && fieldMapBaseLayer(layer)) {
        const base = fieldMapBaseLayer(layer);
        const here = fieldMapCore.layerValueAt(layer, fmap.data, hit.cell(base.w));
        const st = fieldMapStats(layer)[id];
        html += `<span>${escapeHtml(t('fieldMapHere'))}: ${escapeHtml(fieldMapValueText(layer, layer === 'soil' ? base.data[hit.cell(base.w)] : here))}</span>`;
        if (st) {
            let avg;
            if (layer === 'soil') {
                const mix = {};
                st.shares.forEach((p, i) => { if (p > 0) mix[FIELD_MAP_SOIL_IDS[i]] = p * 100; });
                avg = soilMixLabel(mix);
            } else avg = fieldMapValueText(layer, st.avg);
            html += `<span>${escapeHtml(t('fieldMapFieldAvg'))}: ${escapeHtml(avg)}</span>`;
            if (layer === 'ph') {
                // How much lime the spot and the field need: pH short of the soil's optimum.
                const short = fieldMapCore.layerValueAt('lime', fmap.data, hit.cell(base.w)), lime = fieldMapStats('lime')[id];
                html += `<span>${escapeHtml(t('fieldMapLimeLabel'))}: ${escapeHtml(fieldMapValueText('lime', short))}</span>`;
                if (lime && lime.avg != null) html += `<span>${escapeHtml(t('fieldMapFieldAvg'))}: ${escapeHtml(fieldMapValueText('lime', lime.avg))}</span>`;
            }
            if (layer !== 'yield' && st.sampled < 0.999) html += `<span class="fields-map-tip-faint">${escapeHtml(t('fieldMapSampledShare').replace('{p}', Math.round(st.sampled * 100)))}</span>`;
        }
    }
    if (entries.length && !fmap.isPast && !fmapScene.focus) html += `<span class="fields-map-tip-faint">${escapeHtml(t('fieldMapClickToOpen'))}</span>`;
    return html;
}

// --- View -----------------------------------------------------------------------------
// The field window adds, under the legend, the field's own numbers (fieldMapValuesHtml).
function fieldMapStageHtml(scene) {
    return `<div class="fields-map-bar"></div>
        <div class="fields-map-stage">
            <canvas class="fields-map-canvas" tabindex="0"></canvas>
            <div class="fields-map-zoom" role="group">
                <button type="button" data-zoom="in" aria-label="${escapeHtml(t('fieldMapZoomIn'))}"><i class="fa-solid fa-magnifying-glass-plus" aria-hidden="true"></i></button>
                <button type="button" data-zoom="out" aria-label="${escapeHtml(t('fieldMapZoomOut'))}"><i class="fa-solid fa-magnifying-glass-minus" aria-hidden="true"></i></button>
                <button type="button" data-zoom="fit" aria-label="${escapeHtml(t('fieldMapFit'))}"><i class="fa-solid fa-expand" aria-hidden="true"></i></button>
                <button type="button" data-zoom="align" aria-label="${escapeHtml(t('fieldMapAlign'))}" aria-pressed="false"><i class="fa-solid fa-up-down-left-right" aria-hidden="true"></i></button>
            </div>
            <div class="fields-map-status" role="status" hidden></div>
            <div class="fields-map-tip" hidden></div>
        </div>
        <div class="fields-map-crop" hidden></div>
        <div class="fields-map-legend"></div>${scene && scene.id === 'field' ? `<div class="fields-map-values"></div>
        <div class="fields-map-actions"><button type="button" class="settings-btn field-tl-paste"><i class="fa-solid fa-road" aria-hidden="true"></i> <span>${escapeHtml(t('fieldTlPaste'))}</span></button></div>` : ''}`;
}

// The field window, under the map: the field's averages from the save's layers
// (area-weighted over a field made of several game fields).
function fieldMapValuesHtml() {
    const d = fmap.data, ids = fmapScene.focus || [];
    if (!d || !d.ok || !ids.length) return '';
    const area = id => (d.info[id] && d.info[id].area) || 1;
    const avg = kind => {
        const st = fieldMapStats(kind);
        const list = ids.map(id => [st[id], area(id)]).filter(([x]) => x && x.avg != null);
        const total = list.reduce((sum, [, a]) => sum + a, 0);
        return total ? list.reduce((sum, [x, a]) => sum + x.avg * a, 0) / total : null;
    };
    const tiles = [];
    const tile = (label, value, hint) => tiles.push(`<div class="fields-map-value"${hint ? ` title="${escapeHtml(hint)}"` : ''}><span class="fields-map-value-label">${escapeHtml(label)}</span><span class="fields-map-value-num">${escapeHtml(value)}</span></div>`);
    const has = kind => !!fieldMapBaseLayer(kind);
    if (has('ph')) {
        const ph = avg('ph'), lime = avg('lime');
        tile(t('fieldMapLayerPh'), fieldMapValueText('ph', ph), lime != null ? `${t('fieldMapLimeLabel')}: ${fieldMapValueText('lime', lime)}` : '');
    }
    if (has('nitrogen')) tile(t('fieldMapLayerNitrogen'), fieldMapValueText('nitrogen', avg('nitrogen')));
    if (has('soil')) {
        const st = fieldMapStats('soil'), mix = {};
        ids.forEach(id => { const x = st[id]; if (x) x.shares.forEach((p, i) => { if (p > 0) mix[FIELD_MAP_SOIL_IDS[i]] = (mix[FIELD_MAP_SOIL_IDS[i]] || 0) + p * area(id); }); });
        if (Object.keys(mix).length) tile(t('fieldMapLayerSoil'), soilMixLabel(mix));
        const sampled = ids.map(id => [st[id], area(id)]).filter(([x]) => x);
        const total = sampled.reduce((sum, [, a]) => sum + a, 0);
        if (total) tile(t('fieldMapSamplesLabel'), `${Math.round(sampled.reduce((sum, [x, a]) => sum + x.sampled * a, 0) / total * 100)} %`);
    }
    if (has('yield') && avg('yield') != null) tile(t('fieldMapLayerYield'), fieldMapValueText('yield', avg('yield')));
    return tiles.length ? `<div class="fields-map-values-grid">${tiles.join('')}</div>` : '';
}

function fieldMapBarHtml() {
    const d = fmap.data, layer = fieldMapLayer();
    const chips = FIELD_MAP_LAYERS.map(l => {
        const off = l.raster && !(d && d.ok && fieldMapBaseLayer(l.id));
        return `<button type="button" class="fields-map-layer${off ? ' is-off' : ''}" data-layer="${l.id}" aria-pressed="${l.id === layer}"><i class="fa-solid ${l.icon}" aria-hidden="true"></i>${escapeHtml(t(l.label))}</button>`;
    }).join('');
    const picture = fmap.picture === 'making' ? `<span class="fields-map-making"><i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i> ${escapeHtml(t('fieldMapPicture'))}</span>` : '';
    return `<div class="fields-map-layers" role="group" aria-label="${escapeHtml(t('fieldMapLayersLabel'))}">${chips}</div>${picture}`;
}

// Everything but the canvas, then the canvas.
function fieldMapRefresh() {
    const box = fieldMapBox();
    if (!box || box.hidden || !box.firstElementChild) return;
    box.querySelector('.fields-map-bar').innerHTML = fieldMapBarHtml();
    box.querySelector('.fields-map-legend').innerHTML = fieldMapLegendHtml();
    const status = box.querySelector('.fields-map-status'), text = fieldMapStatusText();
    status.hidden = !text;
    status.textContent = text;
    const canvas = box.querySelector('.fields-map-canvas');
    canvas.setAttribute('aria-label', t('fieldMapCanvasLabel'));
    // No map: nothing left of one drawn before (drawing waits for a size).
    if (!(fmap.data && fmap.data.ok)) canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
    // The tooltip follows the pointer: with it elsewhere, it goes; under it, it's redone.
    const tip = box.querySelector('.fields-map-tip');
    if (!canvas.matches(':hover') || !fmap.hover || !(fmap.data && fmap.data.ok)) { fmap.hover = null; tip.hidden = true; }
    else if (!tip.hidden) tip.innerHTML = fieldMapTipHtml(fmap.hover);
    const zoom = { in: 'fieldMapZoomIn', out: 'fieldMapZoomOut', fit: 'fieldMapFit', align: 'fieldMapAlign' };
    box.querySelectorAll('.fields-map-zoom button').forEach(b => {
        b.title = t(zoom[b.dataset.zoom]);
        b.setAttribute('aria-label', t(zoom[b.dataset.zoom]));
    });
    box.querySelector('.fields-map-zoom').hidden = !(fmap.data && fmap.data.ok);
    const alignBtn = box.querySelector('[data-zoom="align"]');
    alignBtn.setAttribute('aria-pressed', String(!!fmap.picEdit));
    // Lining up the picture is the Map view's (the field window shows where it lies).
    alignBtn.hidden = !fmap.img || fmapScene.id !== 'plan';
    const values = box.querySelector('.fields-map-values');
    if (values) values.innerHTML = fieldMapValuesHtml();
    // Built once with the stage: its text follows the language.
    const tlPaste = box.querySelector('.field-tl-paste span');
    if (tlPaste) tlPaste.textContent = t('fieldTlPaste');
    if (fmapScene.id === 'plan') fieldMapAlignBar();
    box.querySelector('.fields-map-legend').hidden = !!fmap.picEdit;
    fieldMapDraw();
}

// From renderFieldsTable, like the timeline: `fields` are the viewed season's.
function renderFieldsMap(fields) {
    fieldMapInScene(fmapScenes.plan, () => renderFieldsMapScene(fields));
}

// The field window's map: `field` in the middle, the farm's current plan coloured.
function renderFieldWindowMap(farm, field) {
    const scene = fmapScenes.field, box = document.getElementById(scene.boxId);
    if (!box || !farm || !field) return;
    fieldMapInScene(scene, () => {
        if (!box.firstElementChild) {
            box.innerHTML = fieldMapStageHtml(scene);
            fieldMapWire(box, scene);
        }
        const ids = gameFieldIds(field);
        if (ids.join(',') !== scene.focusKey) { scene.focusKey = ids.join(','); scene.view = null; scene.hover = null; scene.focusLock = null; }
        scene.focus = ids.length ? ids : null;
        fmap.farm = farm;
        fmap.fields = farm.fields || [];
        fmap.isPast = false;
        fmap.plan = fieldMapPlanOf(fmap.fields);
        fmap.interestKey = [...fieldMapInterest()].sort().join(',');
        fieldMapEnsureData(farm);
        fieldMapRefresh();
    });
}

function renderFieldsMapScene(fields) {
    const box = document.getElementById('fields-map');
    // Leaving the map leaves aligning its picture.
    if (!box || fieldsViewShown() !== 'map') { if (fmap.picEdit) fmap.picEdit = null; return; }
    if (!box.firstElementChild) {
        box.innerHTML = fieldMapStageHtml(fmapScenes.plan);
        fieldMapWire(box, fmapScenes.plan);
    }
    const farm = getCurrentFarm();
    fmap.farm = farm;
    fmap.fields = fields || [];
    fmap.isPast = !!farm && viewedSeason < (farm.currentSeason || 1);
    fmap.plan = fieldMapPlanOf(fmap.fields);
    fmap.interestKey = [...fieldMapInterest()].sort().join(',');
    fieldMapEnsureData(farm);
    fieldMapRefresh();
}

// --- Pointer and keys -------------------------------------------------------------------
function fieldMapHitAt(px, py) {
    const d = fmap.data;
    if (!d || !d.ok || !fmap.view || fmap.picEdit) return null;
    const [wx, wz] = fieldMapToWorld(px, py), M = d.mapSize;
    const u = (wx + M / 2) / M, v = (wz + M / 2) / M;
    const fr = fieldMapFrame();
    if (u < 0 || v < 0 || u >= 1 || v >= 1 || wx < fr.x0 || wx > fr.x1 || wz < fr.z0 || wz > fr.z1) return null;
    const { side, data } = d.idGrid;
    const id = data[Math.floor(v * side) * side + Math.floor(u * side)];
    if (!id) return null;
    // The field window is about its own field: the ones around it don't answer the mouse.
    if (fmapScene.focus && !fmapScene.focus.includes(String(id))) return null;
    return { id: String(id), cell: w => Math.floor(v * w) * w + Math.floor(u * w) };
}

// The field window's lock on its field (from fieldMapFitFocus); none while aligning the picture.
function fieldMapFocusLock() {
    return fmapScene.focus && !fmap.picEdit ? fmapScene.focusLock || null : null;
}

function fieldMapZoomAt(px, py, factor) {
    if (!fmap.view) return;
    const [wx, wz] = fieldMapToWorld(px, py);
    const lock = fieldMapFocusLock();
    fmap.view.zoom = Math.max(lock ? lock.minZoom : FIELD_MAP_MIN_ZOOM, Math.min(FIELD_MAP_MAX_ZOOM, fmap.view.zoom * factor));
    const { w, h } = fieldMapSize(), s = fieldMapScale();
    fmap.view.cx = wx - (px - w / 2) / s;
    fmap.view.cz = wz - (py - h / 2) / s;
    fieldMapClampView();
    fieldMapDraw();
}

// Keeps the view on the map: its edge doesn't move in past the screen's,
// and a map smaller than the screen sits in the middle.
function fieldMapClampView() {
    const lock = fieldMapFocusLock();
    if (lock) {
        fmap.view.zoom = Math.max(lock.minZoom, fmap.view.zoom);
        fmap.view.cx = Math.max(lock.x0, Math.min(lock.x1, fmap.view.cx));
        fmap.view.cz = Math.max(lock.z0, Math.min(lock.z1, fmap.view.cz));
        return;
    }
    const fr = fieldMapFrame(), { w, h } = fieldMapSize(), s = fieldMapScale();
    const fit = (c, lo, hi, half) => (hi - lo <= 2 * half ? (lo + hi) / 2 : Math.max(lo + half, Math.min(hi - half, c)));
    fmap.view.cx = fit(fmap.view.cx, fr.x0, fr.x1, (w || 800) / s / 2);
    fmap.view.cz = fit(fmap.view.cz, fr.z0, fr.z1, (h || 600) / s / 2);
}

function fieldMapShowTip(hit, px, py) {
    const box = fieldMapBox(), tip = box && box.querySelector('.fields-map-tip');
    if (!tip) return;
    if (!hit) { tip.hidden = true; return; }
    tip.innerHTML = fieldMapTipHtml(hit);
    tip.hidden = false;
    const { w, h } = fieldMapSize();
    const tw = tip.offsetWidth, th = tip.offsetHeight;
    tip.style.left = `${Math.max(6, Math.min(w - tw - 6, px + 14))}px`;
    tip.style.top = `${py + 14 + th > h ? Math.max(6, py - th - 10) : py + 14}px`;
}

// The field window's Paste tramlines: the tool on the farm's save, on this field.
function fieldMapPasteTramlines() {
    const farm = fmap.farm, d = fmap.data, ids = fmapScene.focus || [];
    if (!farm || !farm.saveGamePath) { showNotice(t('tlTitle'), t('tlFieldNoSave'), true); return; }
    let box = null;
    ids.map(id => d && d.ok && d.info[id]).filter(Boolean).forEach(b => {
        box = box ? { x0: Math.min(box.x0, b.x0), z0: Math.min(box.z0, b.z0), x1: Math.max(box.x1, b.x1), z1: Math.max(box.z1, b.z1) } : { x0: b.x0, z0: b.z0, x1: b.x1, z1: b.z1 };
    });
    const close = document.getElementById('field-modal-close');
    if (close) close.click();
    tlOpenForField(path.dirname(farm.saveGamePath), box, d && d.ok ? d.mapSize : 0);
}

// In the field window, another field of the plan opens in its place.
function fieldMapOpen(id) {
    const entries = fmap.plan[id];
    if (!entries || fmap.isPast) return;
    if (fmapScene.focus && fmapScene.focus.includes(String(id))) return;
    openFieldModal(entries[0].idx);
}

function fieldMapWire(box, scene) {
    const canvas = box.querySelector('.fields-map-canvas');
    // Every handler acts on its own scene.
    const on = (el, type, fn, opts) => el.addEventListener(type, e => fieldMapInScene(scene, () => fn(e)), opts);
    const local = e => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    on(canvas, 'wheel', e => {
        if (!e.deltaY) return;
        e.preventDefault();
        const [px, py] = local(e);
        fieldMapZoomAt(px, py, e.deltaY < 0 ? 1.25 : 0.8);
    }, { passive: false });
    on(canvas, 'pointerdown', e => {
        if (e.button !== 0 && e.button !== 1) return;
        const [px, py] = local(e);
        const grab = fmap.picEdit && e.button === 0 ? fieldMapAlignGrabAt(px, py) : null;
        fmap.drag = { x: px, y: py, moved: false, grab, pic: fmap.picEdit && { ...fmap.picEdit }, view: fmap.view ? { ...fmap.view } : null };
        try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* a pointer the browser doesn't track */ }
    });
    on(canvas, 'pointermove', e => {
        const [px, py] = local(e);
        const drag = fmap.drag;
        if (drag && drag.grab) { drag.moved = true; fieldMapAlignDrag(drag.grab, drag.pic, px - drag.x, py - drag.y); return; }
        if (fmap.picEdit) {
            const grab = fieldMapAlignGrabAt(px, py);
            canvas.style.cursor = { l: 'ew-resize', r: 'ew-resize', t: 'ns-resize', b: 'ns-resize', move: 'move' }[grab] || '';
        } else canvas.style.cursor = '';
        if (drag && drag.view) {
            if (!drag.moved && Math.hypot(px - drag.x, py - drag.y) > 4) { drag.moved = true; canvas.classList.add('is-dragging'); fieldMapShowTip(null); }
            if (drag.moved) {
                const s = fieldMapScale();
                fmap.view.cx = drag.view.cx - (px - drag.x) / s;
                fmap.view.cz = drag.view.cz - (py - drag.y) / s;
                fieldMapClampView();
                fieldMapDraw();
                return;
            }
        }
        const hit = fieldMapHitAt(px, py);
        const changed = (hit && hit.id) !== (fmap.hover && fmap.hover.id);
        fmap.hover = hit;
        canvas.classList.toggle('is-clickable', !!(hit && fmap.plan[hit.id] && !fmap.isPast && !fmapScene.focus));
        fieldMapShowTip(hit, px, py);
        if (changed) fieldMapDraw();
    });
    on(canvas, 'pointerup', e => {
        const drag = fmap.drag;
        fmap.drag = null;
        canvas.classList.remove('is-dragging');
        if (!drag || drag.moved || e.button !== 0) return;
        const hit = fieldMapHitAt(...local(e));
        if (hit) fieldMapOpen(hit.id);
    });
    on(canvas, 'pointerleave', () => {
        if (fmap.drag) return;
        fmap.hover = null;
        fieldMapShowTip(null);
        fieldMapDraw();
    });
    on(canvas, 'keydown', e => {
        if (!fmap.view) return;
        const { w, h } = fieldMapSize(), step = 60 / fieldMapScale();
        const moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
        if (moves[e.key] && fmap.picEdit) {
            // Aligning: the arrows move the picture 1 m, with Shift 10 m.
            const m = e.shiftKey ? 10 : 1, dir = moves[e.key].map(v => Math.sign(v) * m);
            fieldMapAlignNudge(dir[0], dir[1]);
        } else if (moves[e.key]) {
            fmap.view.cx += moves[e.key][0];
            fmap.view.cz += moves[e.key][1];
            fieldMapClampView();
            fieldMapDraw();
        } else if (e.key === 'Escape' && fmap.picEdit) fieldMapAlignEnd('cancel');
        else if (e.key === '+' || e.key === '=') fieldMapZoomAt(w / 2, h / 2, 1.25);
        else if (e.key === '-') fieldMapZoomAt(w / 2, h / 2, 0.8);
        else if (e.key === '0') { fieldMapFitView(); fieldMapDraw(); }
        else return;
        e.preventDefault();
    });
    on(box, 'click', e => {
        if (e.target.closest('.field-tl-paste')) { fieldMapPasteTramlines(); return; }
        const chip = e.target.closest('.fields-map-layer');
        if (chip) {
            if (chip.dataset.layer === fieldMapLayer()) return;
            try { setSetting('fieldMapLayer', chip.dataset.layer); } catch (err) { /* ignore */ }
            fmap.hover = null;
            fieldMapShowTip(null);
            fieldMapRefresh();
            return;
        }
        const align = e.target.closest('[data-align]');
        if (align) { fieldMapAlignEnd(align.dataset.align); return; }
        const zoom = e.target.closest('.fields-map-zoom button');
        if (!zoom || !fmap.view) return;
        const { w, h } = fieldMapSize();
        if (zoom.dataset.zoom === 'align') { if (fmap.picEdit) fieldMapAlignEnd('cancel'); else fieldMapAlignStart(); }
        else if (zoom.dataset.zoom === 'fit') {
            if (fmap.picEdit) { fmap.view = { cx: 0, cz: 0, zoom: 1 }; fieldMapClampView(); } else fieldMapFitView();
            fieldMapDraw();
        }
        else fieldMapZoomAt(w / 2, h / 2, zoom.dataset.zoom === 'in' ? 1.5 : 1 / 1.5);
    });
    if (typeof ResizeObserver === 'function') new ResizeObserver(() => fieldMapInScene(scene, fieldMapDraw)).observe(box.querySelector('.fields-map-stage'));
}

// --- The test farm's map ---------------------------------------------------------------
// The test farm has no save: a small map of its own (dev-farm.js) stands in.
function buildDevFieldMap() {
    const sample = require('./dev-farm').devFieldMap();
    return { ...sample, scales: fieldMapCore.parsePfScales('') };
}
