// Dev-time generator for `data/default-agronomy.json`: per crop, the base
// game's seed rate, harvest yield and straw from each fruitType XML, in
// litres per hectare (litersPerSqm × 10000). NOT used at runtime — run it when
// the game updates its foliage definitions.
//
// Usage:
//   node tools/generate-default-agronomy.js "<path to FS25 install>\data\foliage"
//
// Same attributes as cropAgronomyFromXml in renderer.js (which reads a map's
// own crop files at runtime), re-implemented with regex for plain Node:
//   <seeding litersPerSqm>              -> seed
//   <harvest litersPerSqm>              -> yield
//   <windrow fillType="straw" litersPerSqm> -> straw
//   <seeding needsRolling>              -> needsRolling (only when the file sets it;
//                                          FS25_CropDependentRolling rolls by it)
//   <foliageState isCut="true">         -> cutStates (1-based positions = fields.xml
//                                          growthState of a harvested crop)
//   <foliageState isHarvestReady / name="harvestReady"> -> readyStates
//   <foliageState isWithered>           -> witheredStates
//   <foliageState isRolledCut>          -> rolledCutStates
//   <foliageState regrowthStart>        -> regrowState (first one)
//   <windrow fillType> (not straw) + regrowthStart -> cutCrop, windrow, and from
//                                          <growth><seasonal> cutMonths / regrowAfter
//                                          (src/renderer/grassland-core.js, shared with the app)

const fs = require('fs');
const path = require('path');
const grass = require('../src/renderer/grassland-core');
const FS_PERIODS = ["EARLY_SPRING", "MID_SPRING", "LATE_SPRING", "EARLY_SUMMER", "MID_SUMMER", "LATE_SUMMER", "EARLY_AUTUMN", "MID_AUTUMN", "LATE_AUTUMN", "EARLY_WINTER", "MID_WINTER", "LATE_WINTER"];

// The <seasonal> table as 12 slots of { from, to } (EARLY_SPRING first).
function growthPeriods(xml) {
    const seasonal = xml.match(/<seasonal\b([^>]*)>([\s\S]*?)<\/seasonal>/);
    if (!seasonal) return null;
    const periods = FS_PERIODS.map(() => []);
    [...seasonal[2].matchAll(/<period\b([^>]*?)(?:\/>|>([\s\S]*?)<\/period>)/g)].forEach(m => {
        const idx = FS_PERIODS.indexOf(attr(m[1], 'name'));
        if (idx < 0) return;
        [...(m[2] || '').matchAll(/<update\b[^>]*>/g)].forEach(u => {
            const from = attr(u[0], 'startState'), to = attr(u[0], 'endState');
            if (from && to) periods[idx].push({ from, to });
        });
    });
    return { periods, initialState: attr(seasonal[1], 'initialState') };
}

function formatCropName(rawName) {
    return String(rawName || '')
        .replace(/[^\p{L}\p{N}_\s-]/gu, '')
        .toLowerCase()
        .split(/[_\s]+/)
        .filter(Boolean)
        .map(w => w.charAt(0).toUpperCase() + w.slice(1))
        .join(' ');
}

function attr(tag, name) {
    const m = tag.match(new RegExp('\\s' + name + '\\s*=\\s*"([^"]*)"'));
    return m ? m[1] : null;
}

function agronomy(xml) {
    const fruit = (xml.match(/<fruitType\b[^>]*>/) || [''])[0];
    const name = attr(fruit, 'name');
    if (!name) return null;
    const perHa = tag => {
        const v = parseFloat(attr(tag, 'litersPerSqm'));
        return v > 0 ? Math.round(v * 10000) : null;
    };
    const seeding = (xml.match(/<seeding\b[^>]*>/) || [''])[0];
    const harvest = (xml.match(/<harvest\b[^>]*>/) || [''])[0];
    const windrow = (xml.match(/<windrow\b[^>]*>/) || [''])[0];
    const out = {};
    if (perHa(seeding)) out.seed = perHa(seeding);
    if (perHa(harvest)) out.yield = perHa(harvest);
    if (windrow && /straw/i.test(attr(windrow, 'fillType') || '') && perHa(windrow)) out.straw = perHa(windrow);
    const rolling = attr(seeding, 'needsRolling');
    if (rolling === 'true' || rolling === 'false') out.needsRolling = rolling === 'true';
    const cutStates = [];
    [...xml.matchAll(/<foliageState\b[^>]*>/g)].forEach((m, i) => { if (attr(m[0], 'isCut') === 'true') cutStates.push(i + 1); });
    if (cutStates.length) out.cutStates = cutStates;
    const states = [...xml.matchAll(/<foliageState\b[^>]*>/g)].map(m => m[0]);
    const positions = test => states.reduce((list, tag, i) => (test(tag) ? [...list, i + 1] : list), []);
    const ready = positions(tag => attr(tag, 'isHarvestReady') === 'true' || attr(tag, 'name') === 'harvestReady');
    const withered = positions(tag => attr(tag, 'isWithered') === 'true');
    const rolledCut = positions(tag => attr(tag, 'isRolledCut') === 'true');
    const regrow = positions(tag => attr(tag, 'regrowthStart') === 'true');
    if (ready.length) out.readyStates = ready;
    if (withered.length) out.witheredStates = withered;
    if (rolledCut.length) out.rolledCutStates = rolledCut;
    if (regrow.length) out.regrowState = regrow[0];
    const windrowType = attr(windrow, 'fillType');
    if (grass.isGrasslandFruit(regrow.length > 0, windrowType)) {
        out.cutCrop = true;
        out.windrow = windrowType.toUpperCase();
        const growth = growthPeriods(xml);
        const list = states.map(tag => ({
            name: attr(tag, 'name'),
            ready: attr(tag, 'isHarvestReady') === 'true' || attr(tag, 'name') === 'harvestReady',
            yieldScale: parseFloat(attr(tag, 'yieldScale')),
            cut: attr(tag, 'isCut') === 'true'
        }));
        const plan = growth ? grass.grassCutSchedule(list, growth.periods, growth.initialState) : null;
        if (plan) Object.assign(out, plan);
    }
    return Object.keys(out).length ? { name: formatCropName(name).replace(/\s+/g, ''), data: out } : null;
}

function walk(dir, files) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(p, files);
        else if (entry.name.toLowerCase().endsWith('.xml')) files.push(p);
    }
    return files;
}

const root = process.argv[2];
if (!root || !fs.existsSync(root)) {
    console.error('Usage: node tools/generate-default-agronomy.js "<FS25>\\data\\foliage"');
    process.exit(1);
}
const result = {};
walk(root, []).forEach(file => {
    const a = agronomy(fs.readFileSync(file, 'utf-8'));
    if (a && !result[a.name]) result[a.name] = a.data;
});
const sorted = Object.fromEntries(Object.keys(result).sort().map(k => [k, result[k]]));
const out = path.join(__dirname, '..', 'data', 'default-agronomy.json');
fs.writeFileSync(out, JSON.stringify(sorted, null, 2) + '\n');
console.log(`Wrote ${Object.keys(sorted).length} crops to ${out}`);
