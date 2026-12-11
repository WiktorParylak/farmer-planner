// FS25_RealisticCropRotation (Squallqt): read-only. The mod keeps, per farmland
// (= field number in FS25), the crops that came off it and the diseases on it,
// in two files of the savegame; its crop table is cropConfig.xml in the mod.
//
// <savegame>/realisticCropRotation.xml
//   <farmland id lastKnownActiveCrop lastKnownGrowthState>
//     <entry crop/>…   finished crops, newest first, at most 4; "__FALLOW" = a fallow year
// <savegame>/realisticCropRotationDisease.xml
//   <farmland id crop growth>
//     <group name severity/>…   an infection; the game shows it once it damages
//                               the crop (severity at the group's destroySeverity)
//     <reservoir name load/>…   what stays in the soil for the next sensitive crop
// <mod>/cropConfig.xml
//   <diseaseGroup name plannerInterval rotationRelevant treatment destroySeverity …/>
//   <crop name family disease="A B" n1 n2 cover/>   n1/n2: nitrogen left for the
//                               next crop and the one after, in Precision Farming
//                               steps of 5 kg N/ha
//
// The rules the app applies are its own reading of what the mod says in game:
// a crop of the same family, or one open to a soil disease of a crop before it,
// comes back too soon inside the family's or the disease's interval.
const fs = require('fs');
const path = require('path');
const { openMod } = require('./savegame-soil');
const { locateMod } = require('./mod-locator');

const RCR_MOD = 'FS25_RealisticCropRotation';
const RCR_FALLOW = '__FALLOW';
// Years between two crops of a family (the mod's planner; not in cropConfig.xml).
const RCR_FAMILY_INTERVAL = { CEREAL: 2, OILSEED: 3, LEGUME: 3, VEGETABLE: 3, ROOT: 4, AROMATIC: 5 };
const RCR_N_PER_STEP = 5;   // kg N/ha in one Precision Farming nitrogen step

const RCR_TOKEN = /^[A-Z0-9_]+$/;

function rcrAttr(tag, name) {
    const m = tag.match(new RegExp('\\b' + name + '\\s*=\\s*"([^"]*)"'));
    return m ? m[1] : null;
}

// cropConfig.xml -> { groups: { NAME: { interval, relevant, treatment, destroySeverity } },
//                     crops: { NAME: { family, diseases: [], n1, n2, cover } } }
function parseRcrConfig(xml) {
    const groups = {}, crops = {};
    for (const m of xml.matchAll(/<diseaseGroup\b[^>]*>/g)) {
        const name = rcrAttr(m[0], 'name');
        if (!name) continue;
        groups[name.toUpperCase()] = {
            interval: parseInt(rcrAttr(m[0], 'plannerInterval'), 10) || 0,
            relevant: rcrAttr(m[0], 'rotationRelevant') === 'true',
            treatment: (rcrAttr(m[0], 'treatment') || 'NONE').toUpperCase(),
            destroySeverity: parseFloat(rcrAttr(m[0], 'destroySeverity')) || 0.25
        };
    }
    for (const m of xml.matchAll(/<crop\b[^>]*>/g)) {
        const name = rcrAttr(m[0], 'name');
        if (!name) continue;
        crops[name.toUpperCase()] = {
            family: (rcrAttr(m[0], 'family') || 'UNKNOWN').toUpperCase(),
            diseases: (rcrAttr(m[0], 'disease') || '').toUpperCase().split(/\s+/).filter(Boolean),
            n1: parseFloat(rcrAttr(m[0], 'n1')) || 0,
            n2: parseFloat(rcrAttr(m[0], 'n2')) || 0,
            cover: rcrAttr(m[0], 'cover') === 'true'
        };
    }
    return { groups, crops };
}

// The <farmland> blocks of a file: [{ tag, body }].
function rcrFarmlands(xml) {
    return [...xml.matchAll(/<farmland\b([^>]*?)(?:\/>|>([\s\S]*?)<\/farmland>)/g)].map(m => ({ tag: m[1], body: m[2] || '' }));
}

// realisticCropRotation.xml -> { farmlandId: { history: ['WHEAT', '__FALLOW', …], active, growth } }
function parseRcrHistory(xml) {
    const out = {};
    rcrFarmlands(xml).forEach(f => {
        const id = rcrAttr(f.tag, 'id');
        if (!id) return;
        const history = [...f.body.matchAll(/<entry\b[^>]*>/g)].map(e => (rcrAttr(e[0], 'crop') || '').toUpperCase()).filter(c => RCR_TOKEN.test(c));
        const active = (rcrAttr(f.tag, 'lastKnownActiveCrop') || '').toUpperCase();
        const growth = parseInt(rcrAttr(f.tag, 'lastKnownGrowthState'), 10);
        out[id] = { history, active: RCR_TOKEN.test(active) ? active : null, growth: isNaN(growth) ? null : growth };
    });
    return out;
}

// realisticCropRotationDisease.xml -> { farmlandId: { infections: [{ name, severity }], reservoir: [{ name, load }] } }
function parseRcrDisease(xml) {
    const out = {};
    rcrFarmlands(xml).forEach(f => {
        const id = rcrAttr(f.tag, 'id');
        if (!id) return;
        const list = (tag, value) => [...f.body.matchAll(new RegExp('<' + tag + '\\b[^>]*>', 'g'))]
            .map(e => ({ name: (rcrAttr(e[0], 'name') || '').toUpperCase(), [value]: parseFloat(rcrAttr(e[0], value)) || 0 }))
            .filter(e => RCR_TOKEN.test(e.name) && e[value] > 0);
        out[id] = { infections: list('group', 'severity'), reservoir: list('reservoir', 'load') };
    });
    return out;
}

// -> null when the mod isn't in the save, else { config, fields, disease }
//    (fields / disease are {} until the game has saved with the mod).
// knownConfig: the crop table read before (auto-sync re-reads only the save).
function readRealisticCropRotation(careerSavegamePath, knownConfig = null) {
    if (!careerSavegamePath || !fs.existsSync(careerSavegamePath)) return null;
    let career = '';
    try { career = fs.readFileSync(careerSavegamePath, 'utf-8'); } catch { return null; }
    if (!new RegExp('<mod\\b[^>]*\\bmodName="' + RCR_MOD + '"').test(career)) return null;
    const dir = path.dirname(careerSavegamePath);
    const read = (file, parse) => {
        try { return parse(fs.readFileSync(path.join(dir, file), 'utf-8')); } catch { return {}; }
    };
    let config = knownConfig;
    let mod = null;
    if (!config) try {
        const modsDir = locateMod(careerSavegamePath, RCR_MOD);
        mod = modsDir ? openMod(modsDir, RCR_MOD) : null;
        const xml = mod && mod.read('cropConfig.xml');
        config = xml ? parseRcrConfig(xml.toString('utf-8')) : null;
    } catch (e) { console.warn('Realistic Crop Rotation crop table unreadable', e); }
    finally { if (mod) mod.close(); }
    return {
        config: config || { groups: {}, crops: {} },
        fields: read('realisticCropRotation.xml', parseRcrHistory),
        disease: read('realisticCropRotationDisease.xml', parseRcrDisease)
    };
}

// The crops before a crop on a farmland, nearest first: what stands on it now
// (unless it is that crop), then the finished ones. cropKey: e.g. 'WHEAT'.
function rcrCropsBefore(entry, cropKey) {
    if (!entry) return [];
    const before = [...entry.history];
    if (entry.active && entry.active !== cropKey) before.unshift(entry.active);
    return before;
}

// Why a crop comes back too soon after the crops before it (nearest first):
// [{ kind: 'family'|'disease', crop, years, interval, family?, group? }], worst first.
function rcrReturnConflicts(config, before, cropKey) {
    const crop = config && config.crops[cropKey];
    if (!crop || crop.cover) return [];
    const out = [];
    let years = 0;
    before.forEach(prevKey => {
        const prev = config.crops[prevKey];
        // A cover crop (standing between two main crops) isn't a year of its own; a fallow year is.
        if (prev && prev.cover) return;
        years++;
        if (prevKey === RCR_FALLOW || !prev) return;
        const familyInterval = prev.family === crop.family ? RCR_FAMILY_INTERVAL[crop.family] || 0 : 0;
        if (years < familyInterval) out.push({ kind: 'family', crop: prevKey, years, interval: familyInterval, family: crop.family });
        crop.diseases.filter(g => prev.diseases.includes(g)).forEach(g => {
            const group = config.groups[g];
            if (group && group.relevant && years < group.interval && group.interval > familyInterval) {
                out.push({ kind: 'disease', crop: prevKey, years, interval: group.interval, group: g });
            }
        });
    });
    return out.sort((a, b) => (b.interval - b.years) - (a.interval - a.years));
}

// Nitrogen the mod leaves for a crop when the crop before it is tilled in,
// kg N/ha: that crop's n1 plus n2 of the last real crop before it (only crops
// with n1 leave any). -> { kg, crop, pending } — pending: the crop before still
// stands, so the nitrogen isn't in the soil (nor in the game's nitrogen map) yet.
function rcrResidueNitrogen(config, entry, cropKey) {
    const none = { kg: 0, crop: null, pending: false };
    if (!config || !entry) return none;
    const before = rcrCropsBefore(entry, cropKey);
    const prev = config.crops[before[0]];
    if (!prev || !(prev.n1 > 0)) return none;
    const older = before.slice(1).find(c => c !== RCR_FALLOW);
    const n2 = older && config.crops[older] ? config.crops[older].n2 : 0;
    return { kg: (prev.n1 + n2) * RCR_N_PER_STEP, crop: before[0], pending: !!entry.active && entry.active !== cropKey };
}

// The outbreaks the game shows on a farmland (an infection still hidden from
// the player stays hidden here too), and the soil's leftover risk.
function rcrVisibleDisease(config, disease) {
    if (!disease) return { infections: [], reservoir: [] };
    const groups = (config && config.groups) || {};
    return {
        infections: disease.infections.filter(i => i.severity >= ((groups[i.name] || {}).destroySeverity || 0.25)),
        reservoir: disease.reservoir.filter(r => r.load >= 0.01)
    };
}

module.exports = {
    RCR_MOD, RCR_FALLOW, RCR_FAMILY_INTERVAL, RCR_N_PER_STEP, readRealisticCropRotation, parseRcrConfig, parseRcrHistory, parseRcrDisease,
    rcrCropsBefore, rcrReturnConflicts, rcrResidueNitrogen, rcrVisibleDisease
};
