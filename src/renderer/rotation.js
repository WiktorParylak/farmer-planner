// Crop rotation (płodozmian). A classic <script> loaded after fields-table.js
// (see index.html): it shares the renderer's globals (t, CROP_CALENDAR,
// AVAILABLE_CROPS, getCurrentFarm, saveFarmData, ...).
//
// Data, per farm (each map has its own crop list):
//   farm.rotations = [{ id, name, color, steps: [{ crop, catchCrop, sowingMonth, seasons }] }]
//     crop ''        = fallow; seasons > 1 = the crop stays (grass, alfalfa);
//     sowingMonth '' = the first month of the crop's sowing window.
//   field.rotation = { id, step, stepSeason, filled }
//     where the field is in its cycle this season; filled = the season the
//     planner last filled (or was told not to fill) its crop from the cycle.
//   farm.rotationAutoFill = 'auto' | 'ask' | 'off'
//
// A cycle is walked in "slots": one per season, so a 3-season grass step is
// three slots. A field's position is a slot index.

const ROTATION_COLORS = ['#c97a2b', '#5b8c3a', '#3f6fa8', '#a8553a', '#7a5aa8', '#2f8f8a', '#b0983a', '#8a4f6f'];

// Colours of the crops in the rotation grid (other crops get one from their name).
const ROTATION_CROP_COLORS = {
    WHEAT: '#d9b44a', BARLEY: '#e3c76f', OAT: '#c8b27c', CANOLA: '#e2d530', MAIZE: '#f0a02c',
    SUNFLOWER: '#f5c400', SOYBEAN: '#9bb35a', POTATO: '#b08a5a', SUGARBEET: '#c25b7a', SUGARCANE: '#7fae5a',
    COTTON: '#d8d2c4', SORGHUM: '#b0603f', RICE: '#c9d48f', RICELONGGRAIN: '#bcc98a', GRASS: '#55a05a',
    MEADOW: '#6fb06f', ALFALFA: '#7a9e4a', CLOVER: '#4f8f6a', OILSEEDRADISH: '#9a7fc0', GREENRYE: '#6f9a3a',
    PEA: '#8fc06a', GREENBEAN: '#5f9f4f', SPINACH: '#3f7f3f', CARROT: '#e07a30', PARSNIP: '#d9c89c',
    BEETROOT: '#8a2f4a', POPLAR: '#8a7a5a', GRAPE: '#6a3f7a', OLIVE: '#7a8a3f', RYE: '#b89a5a', TRITICALE: '#c4a25e'
};
function rotationCropColor(crop) {
    const key = cropOrderKey(crop);
    if (!key) return 'transparent';
    if (ROTATION_CROP_COLORS[key]) return ROTATION_CROP_COLORS[key];
    let h = 0;
    for (const ch of key) h = (h * 31 + ch.charCodeAt(0)) % 360;
    return `hsl(${h}, 45%, 55%)`;
}

// Rules for the warnings (FS25 itself has no rotation bonus — these are the
// usual farming rules of thumb).
const ROTATION_CEREALS = ['Wheat', 'Barley', 'Oat', 'Rye', 'Triticale', 'Spelt', 'Sorghum'];
// Crops that need a break (soil-borne disease and pests): at most every n-th
// season. Canola (clubroot, blackleg) and sugar beet (nematodes, Rhizoctonia)
// 1 in 3; potato (nematodes, scab), sunflower (Sclerotinia) and peas (foot rot)
// 1 in 4 — the usual advice is 3-4 and 4-6 years.
const ROTATION_BREAK_CROPS = { Canola: 3, Sugarbeet: 3, Potato: 4, Sunflower: 4, Pea: 4 };
const cropIn = (list, crop) => !!crop && list.some(c => cropOrderKey(c) === cropOrderKey(crop));

// Templates to start from: copied into the farm, then editable. Crops the
// map doesn't have are left out (a template with fewer than 2 steps isn't offered).
// Built on the game's calendars: an autumn crop (wheat, barley Sep-Oct, canola
// Aug-Sep) follows a crop harvested by then; a spring crop (beet, potato,
// maize, peas, sunflower) after a cereal gets oilseed radish over the winter
// gap, which also feeds the next crop when it's worked in. Every template
// passes the warnings below (no crop twice, at most two cereals in a row,
// break crops within their gap). sowingMonth only where the default (the
// window's first month) comes too early: a cereal after a September harvest
// goes in in October, grass after the barley harvest in August. A map whose
// calendar doesn't allow it falls back to the default (rotationSowMonth).
const ROTATION_TEMPLATES = [
    // Norfolk four-course: cereal, root crop, cereal, legume (clover -> peas).
    { key: 'norfolk', steps: [{ crop: 'Wheat', catchCrop: 'Oilseedradish' }, { crop: 'Sugarbeet' }, { crop: 'Barley', sowingMonth: 'OCTOBER', catchCrop: 'Oilseedradish' }, { crop: 'Pea' }] },
    // Canola after barley (harvested in time for an August sowing), wheat after canola.
    { key: 'cerealsCanola', steps: [{ crop: 'Canola' }, { crop: 'Wheat' }, { crop: 'Barley' }] },
    // Peas leave nitrogen for the wheat after them; canola every fifth season.
    { key: 'pea', steps: [{ crop: 'Pea' }, { crop: 'Wheat' }, { crop: 'Canola' }, { crop: 'Wheat' }, { crop: 'Barley', catchCrop: 'Oilseedradish' }] },
    // Silage maize twice (not in a row), grass sown after the barley harvest.
    { key: 'dairy', steps: [{ crop: 'Maize' }, { crop: 'Wheat', sowingMonth: 'OCTOBER', catchCrop: 'Oilseedradish' }, { crop: 'Maize' }, { crop: 'Barley', sowingMonth: 'OCTOBER' }, { crop: 'Grass', sowingMonth: 'AUGUST', seasons: 3 }] },
    { key: 'roots', steps: [{ crop: 'Potato' }, { crop: 'Wheat', catchCrop: 'Oilseedradish' }, { crop: 'Sugarbeet' }, { crop: 'Barley', sowingMonth: 'OCTOBER', catchCrop: 'Oilseedradish' }] },
    { key: 'catchCrops', steps: [{ crop: 'Wheat', catchCrop: 'Oilseedradish' }, { crop: 'Maize' }, { crop: 'Barley', sowingMonth: 'OCTOBER', catchCrop: 'Oilseedradish' }, { crop: 'Soybean' }] },
    // Warm, dry maps: sunflower one season in four, wheat straight after its September harvest.
    { key: 'sunflower', steps: [{ crop: 'Sunflower' }, { crop: 'Wheat', sowingMonth: 'OCTOBER', catchCrop: 'Oilseedradish' }, { crop: 'Maize' }, { crop: 'Barley', sowingMonth: 'OCTOBER', catchCrop: 'Oilseedradish' }] },
    // Southern maps: cotton with maize and soybeans in between.
    { key: 'cotton', steps: [{ crop: 'Cotton' }, { crop: 'Maize' }, { crop: 'Soybean' }] }
];

// The map's own spelling of a crop, or '' when the map doesn't have it.
function rotationMapCrop(crop) {
    return AVAILABLE_CROPS.find(c => cropOrderKey(c) === cropOrderKey(crop)) || '';
}

function rotationTemplateSteps(tpl) {
    return tpl.steps.map(s => ({
        crop: rotationMapCrop(s.crop),
        catchCrop: s.catchCrop ? rotationMapCrop(s.catchCrop) : '',
        sowingMonth: s.sowingMonth || '',
        seasons: s.seasons || (isPerennialCrop(s.crop) ? grasslandSeasonLimit(getCurrentFarm()) : 1)
    })).filter(s => s.crop);
}

// A cycle's colour, only as #rrggbb (it ends up in a style attribute).
function rotationColor(rot) {
    return /^#[0-9a-f]{6}$/i.test(rot && rot.color || '') ? rot.color : ROTATION_COLORS[0];
}

function newRotationId() {
    return 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

function getRotations(farm) {
    if (!farm) return [];
    if (!Array.isArray(farm.rotations)) farm.rotations = [];
    return farm.rotations;
}

function rotationById(farm, id) {
    return id ? getRotations(farm).find(r => r.id === id) || null : null;
}

function rotationFillMode(farm) {
    const v = farm && farm.rotationAutoFill;
    return ['auto', 'ask', 'off'].includes(v) ? v : 'ask';
}

// ---------- slots and positions ----------
function rotationSlots(rot) {
    const slots = [];
    (rot && rot.steps || []).forEach((step, i) => {
        const n = Math.max(1, parseInt(step.seasons, 10) || 1);
        for (let s = 1; s <= n; s++) slots.push({ step: i, stepSeason: s, seasons: n, crop: step.crop || '', catchCrop: step.catchCrop || '', sowingMonth: step.sowingMonth || '' });
    });
    return slots;
}

function rotationSlotIndex(rot, pos) {
    const slots = rotationSlots(rot);
    if (!slots.length || !pos) return 0;
    const i = slots.findIndex(s => s.step === pos.step && s.stepSeason === (pos.stepSeason || 1));
    if (i >= 0) return i;
    const first = slots.findIndex(s => s.step === pos.step);
    return first >= 0 ? first : 0;
}

function rotationSlotAt(rot, index) {
    const slots = rotationSlots(rot);
    if (!slots.length) return null;
    return slots[((index % slots.length) + slots.length) % slots.length];
}

// The field's cycle and where it is in it, or null if it has none (or the cycle is gone/empty).
function fieldRotationInfo(farm, field) {
    const rot = field && field.rotation ? rotationById(farm, field.rotation.id) : null;
    if (!rot || !rot.steps || !rot.steps.length) return null;
    const index = rotationSlotIndex(rot, field.rotation);
    return { rot, index, slot: rotationSlotAt(rot, index), length: rotationSlots(rot).length };
}

function setFieldRotationSlot(field, rot, index, extra) {
    const slot = rotationSlotAt(rot, index);
    field.rotation = { id: rot.id, step: slot.step, stepSeason: slot.stepSeason, ...(extra || {}) };
}

// First month of the crop's first sowing window in the sowing year (July..June,
// like isSowingOverdue), so winter wheat sows in autumn, not in its spring window.
function rotationDefaultSowMonth(crop) {
    const cal = crop && CROP_CALENDAR[crop];
    if (!cal) return '';
    const inCal = i => !!cal[ALL_MONTHS[(i + 12) % 12]];
    for (let k = 0; k < 12; k++) {
        const i = (SOWING_YEAR_START + k) % 12;
        if (inCal(i) && !inCal(i - 1)) return ALL_MONTHS[i];
    }
    return ALL_MONTHS.find(m => cal[m]) || '';
}

function rotationSowMonth(slot) {
    const cal = slot.crop && CROP_CALENDAR[slot.crop];
    if (slot.sowingMonth && (!cal || cal[slot.sowingMonth])) return slot.sowingMonth;
    return rotationDefaultSowMonth(slot.crop);
}

// The month to sow a crop in once the one before comes off, in `afterMonth`:
// the first its calendar allows from then on, so a field doesn't stand empty
// for a year. A month chosen by hand stays, unless its sowing window is already
// running at the harvest: then the rest of that window. No crop before: `wanted`.
function rotationSowMonthAfter(crop, wanted, afterMonth, chosen) {
    const cal = crop && CROP_CALENDAR[crop];
    const after = ALL_MONTHS.indexOf(afterMonth);
    if (!cal || after < 0) return wanted;
    const inCal = i => !!cal[ALL_MONTHS[(i + 12) % 12]];
    if (chosen) {
        if (!inCal(after)) return wanted;
        for (let k = 0; k < 12 && inCal(after - k); k++) {
            if (ALL_MONTHS[(after - k + 12) % 12] === wanted) return afterMonth;
        }
        return wanted;
    }
    for (let k = 0; k < 12; k++) {
        if (inCal(after + k)) return ALL_MONTHS[(after + k) % 12];
    }
    return wanted;
}

// Whether the slot names its own sowing month that the crop's calendar allows.
function rotationSlotChoosesMonth(slot) {
    const cal = slot.crop && CROP_CALENDAR[slot.crop];
    return !!(slot.sowingMonth && (!cal || cal[slot.sowingMonth]));
}

// The month a field's crop first comes off ('' for grassland and anything else
// without a harvest to wait for).
function rotationHarvestMonth(field) {
    if (!field.crop || isCutCrop(field.crop) || isPerennialCrop(field.crop)) return '';
    const sow = String(field.sowingMonth || '').toUpperCase();
    return String((CROP_CALENDAR[field.crop] || {})[sow] || '').toUpperCase();
}

// Puts the slot's crop on the field. Grassland that simply carries on keeps
// its crop and stays sown. afterMonth: when the crop before it comes off.
function applyRotationSlot(field, slot, afterMonth) {
    const crop = slot.crop || '';
    const ploughed = field.grass && field.grass.plough && cropOrderKey(field.grass.crop) === cropOrderKey(field.crop);
    const carriesOn = crop && isPerennialCrop(crop) && cropOrderKey(field.crop) === cropOrderKey(crop) && !ploughed;
    if (!carriesOn) {
        if (cropOrderKey(field.crop) !== cropOrderKey(crop)) field.tillage = null;
        field.crop = crop;
        field.sowingMonth = crop ? rotationSowMonthAfter(crop, rotationSowMonth(slot), afterMonth, rotationSlotChoosesMonth(slot) && !slot.generated) : '';
        field.state = 'To Plant';
    } else {
        field.state = 'Planted';
    }
    field.catchCrop = slot.catchCrop || '';
    field.catchSowingMonth = field.catchCrop ? rotationCatchSowMonth(field.crop, field.sowingMonth, field.catchCrop) : '';
}

// A catch crop goes in after the main crop's harvest: the first month its
// calendar allows from then on. A crop with a short window (carrot, buckwheat)
// can go in the month of the harvest, or it would wait most of a year.
function rotationCatchSowMonth(crop, sowMonth, catchCrop) {
    const cal = CROP_CALENDAR[catchCrop];
    const harvest = crop && CROP_CALENDAR[crop] && CROP_CALENDAR[crop][sowMonth];
    const from = ALL_MONTHS.indexOf(harvest);
    if (!cal || from < 0) return rotationDefaultSowMonth(catchCrop);
    for (let k = isCatchOnlyCrop(catchCrop) ? 1 : 0; k <= 12; k++) {
        const m = ALL_MONTHS[(from + k) % 12];
        if (cal[m]) return m;
    }
    return '';
}

// ---------- history, projection, detection ----------
function fieldPastCrops(history, number) {
    const key = (number || '').toString().trim();
    const out = {};
    Object.keys(history || {}).forEach(s => {
        out[s] = (history[s] || []).filter(f => (f.number || '').toString().trim() === key).map(f => f.crop || '').filter(Boolean);
    });
    return out;
}

// How well each slot of the cycle explains the field's current crop and the
// last seasons (recent seasons weigh more): one score per slot.
function rotationSlotScores(rot, field, history, season) {
    const past = fieldPastCrops(history, field.number);
    return rotationSlots(rot).map((_, p) => {
        let score = 0;
        for (let k = 0; k <= 5; k++) {
            const expected = rotationSlotAt(rot, p - k).crop;
            let actual = null;
            if (k === 0) actual = field.crop ? [field.crop] : null;
            else if (past[season - k] && (past[season - k].length || (history[season - k] || []).length)) actual = past[season - k];
            if (!actual) continue;
            const hit = expected ? actual.some(c => cropOrderKey(c) === cropOrderKey(expected)) : !actual.length;
            score += (hit ? 1 : -1) / (k + 1);
        }
        return score;
    });
}

// Proposes the slot the field is in this season: the one with the best score.
function detectRotationSlot(rot, field, history, season) {
    let best = 0, bestScore = -Infinity;
    rotationSlotScores(rot, field, history, season).forEach((score, p) => {
        if (score > bestScore) { bestScore = score; best = p; }
    });
    return best;
}

// The field's crops after the one on it, step by step (the k-th crop on, not
// the k-th season): a planned crop (the crop generator's, or one set by hand on
// the timeline: manual) wins over the cycle. `season` is only a guess here;
// fieldPlanSeasons says where each step really lands.
function rotationPlanSteps(farm, field, count) {
    const season = farm.currentSeason || 1;
    const info = fieldRotationInfo(farm, field);
    const out = [];
    for (let k = 1; k <= count; k++) {
        const planned = k === 1 ? field.nextCrop : (field.planAhead || []).find(e => planAheadStep(e, season) === k);
        if (planned) {
            out.push({ season: season + k, step: k, crops: planned.crop ? [planned.crop] : [], catchCrop: planned.catchCrop || '', catchSowingMonth: planned.catchSowingMonth || '',
                projected: true, planned: true, generated: !planned.manual, manual: !!planned.manual, sowingMonth: planned.sowingMonth || '', planSeason: planned.planSeason || null });
        } else if (info) {
            const slot = rotationSlotAt(info.rot, info.index + k);
            out.push({ season: season + k, step: k, crops: slot.crop ? [slot.crop] : [], catchCrop: slot.catchCrop, projected: true, slot });
        }
    }
    return out;
}

// The season each step of the field's plan is sown in (seasonOf[k], k = 0 the
// crop on the field), the way the timeline lays them out: a crop goes in once
// the one before is off, so two can share a season and a fallow year takes one.
// A step the timeline doesn't draw comes a season after the one before.
function fieldPlanSeasons(farm, field, count) {
    const season = farm.currentSeason || 1;
    const month = String(farm.month || '').toUpperCase();
    const bars = typeof timelinePlanBars === 'function'
        ? timelinePlanBars(farm, field, 12 * (count + 2), timelineMonthPos(month), month, false) : [];
    const drawn = {};
    bars.forEach(b => {
        if (b.lane === 1 || !(b.step > 0) || b.step in drawn) return;
        drawn[b.step] = season + Math.floor(Math.max(b.from, 0) / 12);
    });
    const currentDrawn = bars.some(b => b.step === 0 && b.lane !== 1);
    const out = [season];
    for (let k = 1; k <= count; k++) {
        const min = k === 1 && field.crop && !currentDrawn ? out[0] + 1 : out[k - 1];
        out[k] = k in drawn ? Math.max(drawn[k], min) : out[k - 1] + 1;
    }
    return out;
}

// Seasons around the current one for a field: up to `back` archived seasons,
// this one, and the plan's crops up to `ahead` seasons on, each in the season it
// is sown in (two in a season are two entries). [{ season, crops, catchCrop, projected, current, slot, step }]
function rotationTimeline(farm, field, history, back, ahead) {
    const season = farm.currentSeason || 1;
    const past = fieldPastCrops(history, field.number);
    const info = fieldRotationInfo(farm, field);
    const out = [];
    for (let s = Math.max(1, season - back); s < season; s++) {
        const rows = (history[s] || []).filter(f => (f.number || '').toString().trim() === (field.number || '').toString().trim());
        out.push({ season: s, crops: past[s] || [], catchCrop: rows.map(f => f.catchCrop).filter(Boolean)[0] || '', projected: false });
    }
    // Crops this field has already finished this season come first.
    (farm.finishedCrops || []).filter(r => (r.number || '').toString().trim() === (field.number || '').toString().trim())
        .forEach(r => out.push({ season, crops: r.crop ? [r.crop] : [], catchCrop: r.catchCrop || '', projected: false }));
    out.push({ season, crops: field.crop ? [field.crop] : [], catchCrop: field.catchCrop || '', projected: false, current: true, slot: info ? info.slot : null });
    if (ahead > 0) {
        const steps = rotationPlanSteps(farm, field, 2 * ahead + 2);
        const seasons = fieldPlanSeasons(farm, field, steps.length ? steps[steps.length - 1].step : 0);
        steps.forEach(e => {
            e.season = seasons[e.step];
            if (e.season <= season + ahead) out.push(e);
        });
    }
    return out;
}

// Warnings for a sequence of seasons (see ROTATION_* above). Only runs that
// reach this season or later count — the past can't be changed any more.
// fromIdx = index of the current season in seq (0 for a cycle on its own).
function rotationSequenceWarnings(seq, fromIdx, grassLimit) {
    const warn = [];
    const has = (i, pred) => (seq[i] && seq[i].crops || []).some(pred);
    const label = i => seq[i].label || (t('season') + ' ' + seq[i].season);
    for (let i = 0; i + 1 < seq.length; i++) {
        if (i + 1 < fromIdx) continue;
        const repeat = seq[i].crops.find(c => !isPerennialCrop(c) && seq[i + 1].crops.some(d => cropOrderKey(d) === cropOrderKey(c)));
        if (repeat) warn.push({ level: 'yellow', text: t('rotWarnRepeat').replace('{crop}', translateCropName(repeat)).replace('{a}', label(i)).replace('{b}', label(i + 1)) });
    }
    for (let i = 0; i + 2 < seq.length; i++) {
        if (i + 2 < fromIdx) continue;
        if ([0, 1, 2].every(k => has(i + k, c => cropIn(ROTATION_CEREALS, c)))) {
            warn.push({ level: 'red', text: t('rotWarnCereals').replace('{a}', label(i)).replace('{b}', label(i + 2)) });
            break;
        }
    }
    Object.keys(ROTATION_BREAK_CROPS).forEach(bc => {
        const minGap = ROTATION_BREAK_CROPS[bc];
        const at = seq.map((e, i) => (e.crops.some(c => cropOrderKey(c) === cropOrderKey(bc)) ? i : -1)).filter(i => i >= 0);
        for (let j = 1; j < at.length; j++) {
            if (at[j] < fromIdx) continue;
            const gap = seq[at[j]].season - seq[at[j - 1]].season;
            if (gap > 1 && gap < minGap) {
                warn.push({ level: 'red', text: t('rotWarnBreak').replace('{crop}', translateCropName(bc)).replace('{n}', minGap).replace('{a}', label(at[j - 1])).replace('{b}', label(at[j])) });
                break;
            }
        }
    });
    let run = 0, runCrop = '';
    for (let i = 0; i < seq.length; i++) {
        const g = seq[i].crops.find(c => isPerennialCrop(c));
        run = g && cropOrderKey(g) === cropOrderKey(runCrop) ? run + 1 : (g ? 1 : 0);
        runCrop = g || '';
        if (g && run > grassLimit && i >= fromIdx) {
            warn.push({ level: 'yellow', text: t('rotWarnGrass').replace('{crop}', translateCropName(g)).replace('{n}', run).replace('{max}', grassLimit) });
            break;
        }
    }
    return warn;
}

// The field's score: { level: green/yellow/red/'' , warnings, offCycle, info }.
function fieldRotationScore(farm, field, history) {
    const info = fieldRotationInfo(farm, field);
    const seq = rotationTimeline(farm, field, history, 3, 3);
    const cur = seq.findIndex(e => e.current);
    const warnings = rotationSequenceWarnings(seq, cur, grasslandSeasonLimit(farm));
    const offCycle = !!(info && field.crop && cropOrderKey(field.crop) !== cropOrderKey(info.slot.crop));
    warnings.push(...rcrRotationWarnings(field, field.crop));
    if (offCycle) warnings.unshift({ level: 'yellow', text: t('rotWarnOffCycle').replace('{crop}', translateCropName(field.crop)).replace('{want}', info.slot.crop ? translateCropName(info.slot.crop) : t('rotFallow')) });
    const known = info || seq.some(e => e.crops.length && !e.current) || field.crop;
    const level = warnings.some(w => w.level === 'red') ? 'red' : (warnings.length ? 'yellow' : (known ? 'green' : ''));
    return { level, warnings, offCycle, info };
}

// Warnings of a cycle on its own, walked twice round (so the step after the
// last one is the first again).
function rotationCycleWarnings(rot, grassLimit) {
    const slots = rotationSlots(rot);
    if (slots.length < 2) return [];
    const seq = [...slots, ...slots].map((s, i) => ({ season: i, crops: s.crop ? [s.crop] : [], label: t('rotStepN').replace('{n}', s.step + 1) }));
    const seen = new Set();
    return rotationSequenceWarnings(seq, 0, grassLimit).filter(w => !seen.has(w.text) && seen.add(w.text));
}

// ---------- new season and new month ----------
// Called by runNewSeason after the fields were cleared. Moves every field with
// a cycle one season on; fills its crop when `fill`. Returns the filled fields.
// How far on a planned crop is: `step` crops after the one on the field. Plans
// from before crops moved on field by field name a season instead.
function planAheadStep(entry, season) {
    return entry.step != null ? entry.step : entry.season - season;
}

function normalizePlanAhead(field, season) {
    if (!field.planAhead) return;
    field.planAhead = field.planAhead
        .map(e => { const { season: _s, ...rest } = e; return { ...rest, step: planAheadStep(e, season) }; })
        .filter(e => e.step >= 2);
    if (!field.planAhead.length) delete field.planAhead;
}

// The field's plan moves on by one crop: the generator's next crop, else its
// cycle's next step (put on the field only with `fill`). True if it got a crop
// that way. afterMonth: from when the new crop can go in.
function advanceFieldPlan(farm, field, fill, afterMonth) {
    const season = farm.currentSeason || 1;
    const info = fieldRotationInfo(farm, field);
    normalizePlanAhead(field, season);
    const planned = field.nextCrop;
    if (planned) {
        // A month set by hand stays (unless its window already runs at the harvest).
        applyRotationSlot(field, { crop: planned.crop || '', catchCrop: planned.catchCrop || '', sowingMonth: planned.sowingMonth || '', generated: !planned.manual }, afterMonth);
        if (field.catchCrop && planned.catchSowingMonth && cropSownIn(field.catchCrop, planned.catchSowingMonth)) field.catchSowingMonth = planned.catchSowingMonth;
    }
    delete field.nextCrop;
    if (field.planAhead) {
        const following = field.planAhead.find(e => e.step === 2);
        if (following) { const { step: _step, ...rest } = following; field.nextCrop = rest; }
        field.planAhead = field.planAhead.filter(e => e.step > 2).map(e => ({ ...e, step: e.step - 1 }));
        if (!field.planAhead.length) delete field.planAhead;
    }
    if (info) setFieldRotationSlot(field, info.rot, info.index + 1, { filled: season });
    if (planned) return true;
    if (!info || !fill) return false;
    applyRotationSlot(field, rotationSlotAt(info.rot, info.index + 1), afterMonth);
    return true;
}

// ---------- the plan set by hand (timeline) ----------
// A field's planned crops after the one on it, by step: plan[k] = { crop,
// sowingMonth, catchCrop?, catchSowingMonth?, manual?, reason? } (plan[0] unused;
// a hole = nothing planned, the cycle decides).
const PLAN_FALLOW = { crop: '', sowingMonth: '', manual: true };

function fieldPlanEntries(farm, field) {
    normalizePlanAhead(field, farm.currentSeason || 1);
    const plan = [];
    if (field.nextCrop) plan[1] = { ...field.nextCrop };
    (field.planAhead || []).forEach(e => { const { step, ...rest } = e; if (step >= 2) plan[step] = rest; });
    return plan;
}

// Without a cycle a hole is a fallow year and fallow at the end means nothing.
function planFillHoles(plan, hasCycle) {
    if (hasCycle) return plan;
    for (let k = 1; k < plan.length; k++) if (!plan[k]) plan[k] = { ...PLAN_FALLOW };
    while (plan.length > 1 && (!plan[plan.length - 1] || !plan[plan.length - 1].crop)) plan.length--;
    return plan;
}

function writeFieldPlanEntries(field, plan, hasCycle) {
    planFillHoles(plan, hasCycle);
    const clean = e => {
        const out = { ...e };
        if (!out.catchCrop) { delete out.catchCrop; delete out.catchSowingMonth; }
        return out;
    };
    delete field.nextCrop;
    delete field.planAhead;
    if (plan[1]) field.nextCrop = clean(plan[1]);
    const ahead = [];
    for (let k = 2; k < plan.length; k++) if (plan[k]) ahead.push({ step: k, ...clean(plan[k]) });
    if (ahead.length) field.planAhead = ahead;
}

// Removes the crop of step k: back to the cycle ('cycle'), a fallow year
// ('fallow'), or gone with the later crops a step earlier ('collapse', no cycle).
function planClearStep(plan, k, hasCycle, mode) {
    if (mode === 'cycle' && hasCycle) delete plan[k];
    else if (mode === 'collapse' && !hasCycle) plan.splice(k, 1);
    else plan[k] = { ...PLAN_FALLOW };
    return plan;
}

// Puts a crop on the plan where timelinePlaceCrop placed it: in place of step
// `place.step`, or (place.insertAfter) after that step with `place.fallows`
// fallow years before it. moving: the step it came from, which becomes fallow
// (or, inserted on a field without a cycle, leaves the line).
function planPutCrop(plan, place, entry, moving, hasCycle) {
    planFillHoles(plan, hasCycle);
    const crop = { ...entry, manual: true };
    if (place.insertAfter == null) {
        if (moving > 0 && moving !== place.step) plan[moving] = { ...PLAN_FALLOW };
        if (place.step > 0) plan[place.step] = crop;
        return plan;
    }
    let after = place.insertAfter;
    if (moving > 0) {
        plan.splice(moving, 1);
        if (moving <= after) after--;
    }
    const fallows = Array.from({ length: place.fallows || 0 }, () => ({ ...PLAN_FALLOW }));
    while (plan.length < after + 1) plan.push({ ...PLAN_FALLOW });
    plan.splice(after + 1, 0, ...fallows, crop);
    return plan;
}

// A crop set by hand keeps the season it was put in (planSeason): when the
// crops before it come off earlier or later than they did then, fallow years
// before it come or go. Only on a field without a cycle, where a fallow year is
// a step of its own; where that can't help, the timeline marks the crop.
function stampPlanSeasons(farm, field) {
    const plan = fieldPlanEntries(farm, field);
    if (!plan.some(e => e && e.manual)) return;
    const seasons = fieldPlanSeasons(farm, field, plan.length - 1);
    plan.forEach((e, k) => {
        if (!e) return;
        if (e.manual && e.crop) e.planSeason = seasons[k];
        else delete e.planSeason;
    });
    writeFieldPlanEntries(field, plan, true);
}

function realignFieldPlan(farm, field) {
    const marked = e => !!(e && e.manual && e.crop && e.planSeason);
    if (![field.nextCrop, ...(field.planAhead || [])].some(marked) || fieldRotationInfo(farm, field)) return false;
    const markedAt = plan => plan.map((e, i) => (i > 0 && marked(e) ? i : -1)).filter(i => i >= 0);
    let changed = false;
    // Crop by crop, the earliest first: each fix moves the ones after it too.
    for (let n = 0; n < markedAt(fieldPlanEntries(farm, field)).length; n++) {
        for (let tries = 0; tries < 6; tries++) {
            const plan = fieldPlanEntries(farm, field);
            const k = markedAt(plan)[n];
            const seasons = fieldPlanSeasons(farm, field, plan.length - 1);
            const diff = plan[k].planSeason - seasons[k];
            if (!diff) break;
            if (diff > 0) plan.splice(k, 0, ...Array.from({ length: diff }, () => ({ ...PLAN_FALLOW })));
            else {
                let i = k - 1, left = -diff;
                while (left > 0 && i >= 1 && plan[i] && !plan[i].crop) { plan.splice(i, 1); i--; left--; }
                if (left === -diff) break;
            }
            const kept = JSON.stringify([field.nextCrop, field.planAhead]);
            writeFieldPlanEntries(field, plan, false);
            const after = fieldPlanEntries(farm, field);
            const now = fieldPlanSeasons(farm, field, after.length - 1)[markedAt(after)[n]];
            // It didn't bring the crop nearer its season: put the plan back, leave it marked.
            if (Math.abs(after[markedAt(after)[n]].planSeason - now) >= Math.abs(diff)) {
                const [next, ahead] = JSON.parse(kept);
                if (next) field.nextCrop = next; else delete field.nextCrop;
                if (ahead) field.planAhead = ahead; else delete field.planAhead;
                break;
            }
            changed = true;
        }
    }
    return changed;
}

function realignFieldPlans(farm) {
    (farm.fields || []).forEach(f => realignFieldPlan(farm, f));
}

// The crop of this field comes off and its plan moves on, whatever the other
// fields do. What it grew goes to farm.finishedCrops, whole, so the season's
// archive can list it and undoFieldFinish can put it back. Grassland keeps its
// crop unless its plan says otherwise. Returns true if a next crop went on.
function finishFieldCrop(farm, idx, fill) {
    const field = farm.fields[idx];
    const season = farm.currentSeason || 1;
    const month = getFarmCurrentMonth(farm) || '';
    const afterMonth = month || rotationHarvestMonth(field);
    const rates = getSupplyRates();
    const planKey = fertPlanKey(field, idx);
    const plans = farm.supplyRates && farm.supplyRates.fertPlan;
    if (field.crop) {
        const row = JSON.parse(JSON.stringify(field));
        row.finishedSeason = season;
        row.finishedMonth = afterMonth;
        if (plans && plans[planKey]) row.finishedFert = { [planKey]: plans[planKey] };
        (farm.finishedCrops || (farm.finishedCrops = [])).push(row);
    }
    if (plans) delete plans[planKey];
    const before = field.crop;
    clearFieldForNewSeason(field, idx, season, rates);
    const filled = advanceFieldPlan(farm, field, fill, afterMonth);
    // Its sowing may be next year: not late until a window since now has gone by.
    delete field.plannedFrom;
    if (month && field.crop && (field.state !== 'Planted' || cropOrderKey(field.crop) !== cropOrderKey(before))) field.plannedFrom = month;
    return filled;
}

// The last crop this field finished this season, which can still be taken back.
function fieldFinishedRow(farm, field) {
    const rows = (farm.finishedCrops || []).filter(r => (field.id && r.id ? r.id === field.id : r.number === field.number));
    return rows[rows.length - 1] || null;
}

function undoFieldFinish(farm, idx) {
    const field = farm.fields[idx];
    const row = fieldFinishedRow(farm, field);
    if (!row) return false;
    const restored = JSON.parse(JSON.stringify(row));
    const fert = restored.finishedFert;
    delete restored.finishedSeason;
    delete restored.finishedMonth;
    delete restored.finishedFert;
    farm.fields[idx] = restored;
    farm.finishedCrops.splice(farm.finishedCrops.indexOf(row), 1);
    if (fert && farm.supplyRates) farm.supplyRates.fertPlan = { ...(farm.supplyRates.fertPlan || {}), ...fert };
    return true;
}

// Which fields move on when a season ends: crops already off the field, and
// grassland, whose year is up. Crops growing or still to be sown stay on, and
// so does a harvested crop with its catch crop still to come off.
function seasonEndFinishIndexes(farm) {
    const ctx = seasonHarvestContext(farm);
    const out = [];
    (farm.fields || []).forEach((field, i) => {
        const info = fieldRotationInfo(farm, field);
        const moves = field.crop
            ? (isCutCrop(field.crop) || isPerennialCrop(field.crop)
                || (fieldHarvestState(field, ctx.month, ctx.saveById, ctx.yearPassed) === 'harvested' && !fieldCatchStillOn(field, ctx.month, ctx.saveById)))
            : !!(field.nextCrop || (info && !info.slot.crop));
        if (moves) out.push(i);
    });
    return out;
}

// Where a field on a plan stands on its way to the next crop, for the field
// view: 'ready' (it can move on now), 'growing' (from: first harvest month),
// 'unsown', 'grass' (its cycle keeps the same crop), 'waiting' (empty, the
// cycle's crop goes on in its sowing month: from) or 'newSeason' (empty, moves
// on with the new season). Null for a field with no cycle and no generator plan.
function fieldPlanStatus(farm, field) {
    const info = fieldRotationInfo(farm, field);
    const nextCrop = field.nextCrop ? field.nextCrop.crop || '' : (info ? rotationSlotAt(info.rot, info.index + 1).crop || '' : '');
    const grass = field.crop && (isCutCrop(field.crop) || isPerennialCrop(field.crop));
    const month = getFarmCurrentMonth(farm);
    const ctx = seasonHarvestContext(farm, true);
    const ready = !!field.crop && (grass
        ? !!nextCrop && cropOrderKey(nextCrop) !== cropOrderKey(field.crop)
        : field.state === 'Planted' && (fieldInHarvestWindow(field, month) || fieldHarvestState(field, ctx.month, ctx.saveById, ctx.yearPassed) === 'harvested'));
    const base = { ready, nextCrop };
    if (!info && !field.nextCrop) return { ...base, kind: ready ? 'ready' : null };
    if (ready) return { ...base, kind: 'ready' };
    if (!field.crop) {
        if (!field.nextCrop && info.slot.crop) return { ...base, kind: 'waiting', crop: info.slot.crop, from: rotationSowMonth(info.slot) };
        return { ...base, kind: 'newSeason', crop: field.nextCrop ? field.nextCrop.crop || '' : '' };
    }
    if (grass) return { ...base, kind: 'grass' };
    if (field.state !== 'Planted') return { ...base, kind: 'unsown' };
    const s = ALL_MONTHS.indexOf((field.sowingMonth || '').toUpperCase());
    const w = fieldHarvestWindow(field);
    return { ...base, kind: 'growing', from: s >= 0 && w ? ALL_MONTHS[(s + w.first) % 12] : '' };
}

// The badge above the field view's finish buttons: why the field can or can't move on yet.
const FIELD_PLAN_BADGE = {
    ready: { icon: 'fa-wheat-awn', tone: 'ready' },
    growing: { icon: 'fa-seedling', tone: 'grow' },
    unsown: { icon: 'fa-tractor', tone: 'wait' },
    grass: { icon: 'fa-leaf', tone: 'grass' },
    waiting: { icon: 'fa-calendar-day', tone: 'wait' },
    newSeason: { icon: 'fa-rotate', tone: 'wait' }
};

// compact: the smaller one in the plan table.
function fieldPlanBadgeHtml(status, compact) {
    const look = status && FIELD_PLAN_BADGE[status.kind];
    if (!look) return '';
    const key = status.kind.charAt(0).toUpperCase() + status.kind.slice(1);
    const fill = s => s
        .replace('{month}', status.from ? translateMonth(status.from).toLowerCase() : '?')
        .replace('{crop}', translateCropName(status.crop || status.nextCrop || '') || t('rotFallow'));
    const text = status.kind === 'growing' && !status.from ? t('fieldPlanGrowingNoMonth') : fill(t('fieldPlan' + key));
    return `<span class="field-plan-badge field-plan-badge--${look.tone}${compact ? ' is-compact' : ''}" title="${escapeHtml(fill(t('fieldPlan' + key + 'Hint')))}"><i class="fa-solid ${look.icon}" aria-hidden="true"></i>${escapeHtml(text)}</span>`;
}

// Field view: move this field on, once its crop can be off, and take that back.
function fieldFinishHtml(farm, field, idx) {
    const status = fieldPlanStatus(farm, field);
    const { ready, nextCrop } = status;
    const row = fieldFinishedRow(farm, field);
    const badge = fieldPlanBadgeHtml(status);
    if (!ready && !row) return badge ? `<div class="rotation-field-actions">${badge}</div>` : '';
    const label = nextCrop && rotationFillMode(farm) !== 'off' || field.nextCrop
        ? t('fieldFinishTo').replace('{crop}', translateCropName(nextCrop))
        : t('fieldFinish');
    return `<div class="rotation-field-actions">
        ${badge}
        ${ready ? `<button type="button" class="settings-btn field-view-finish">${escapeHtml(label)}</button>` : ''}
        ${row ? `<button type="button" class="settings-btn field-view-finish-undo">${escapeHtml(t('fieldFinishUndo').replace('{crop}', translateCropName(row.crop)))}</button>` : ''}
    </div>${ready ? `<p class="settings-hint">${t('fieldFinishHint')}</p>` : ''}`;
}

function rotationFilledList(fields) {
    return fields.map(f => `${f.number}: ${f.crop ? translateCropName(f.crop) : t('rotFallow')}`).join(', ');
}

// The month to sow the slot's crop in when it's filled mid-season: its own
// month if that's this month or next, else whichever of the two the crop's
// calendar allows ('' = neither, not yet).
function rotationSowMonthSoon(slot, monthName) {
    const cur = ALL_MONTHS.indexOf((monthName || '').toUpperCase());
    const cal = slot.crop && CROP_CALENDAR[slot.crop];
    if (cur < 0 || !cal) return '';
    const soon = [ALL_MONTHS[cur], ALL_MONTHS[(cur + 1) % 12]];
    const own = rotationSowMonth(slot);
    if (soon.includes(own)) return own;
    return soon.find(m => cal[m]) || '';
}

// After the in-game month moved on: an empty field whose cycle step can be
// sown this month or next gets that crop (once per season — clearing it again
// by hand sticks). Asks first in 'ask' mode.
function rotationMonthCandidates(farm) {
    const season = farm.currentSeason || 1;
    return (farm.fields || []).filter(field => {
        if (field.crop || (field.rotation && field.rotation.filled === season)) return false;
        const info = fieldRotationInfo(farm, field);
        return info && info.slot.crop && rotationSowMonthSoon(info.slot, farm.month);
    });
}

let rotationMonthTimer = null;
function maybeFillFromRotation(farm, tries = 0) {
    if (!farm || rotationFillMode(farm) === 'off' || !farm.month) return;
    clearTimeout(rotationMonthTimer);
    rotationMonthTimer = setTimeout(async () => {
        let live = getCurrentFarm();
        if (!live || live.id !== farm.id) return;
        // Another dialog (e.g. the new-season question) or Edit first.
        const dialog = document.getElementById('app-dialog');
        if (isEditMode || (dialog && dialog.style.display === 'flex')) {
            if (tries < 20) maybeFillFromRotation(live, tries + 1);
            return;
        }
        const season = live.currentSeason || 1;
        const key = season + ':' + live.month;
        if (live.rotationFillKey === key) return;
        live.rotationFillKey = key;
        let fields = rotationMonthCandidates(live);
        // Only "this month is checked": no step, and the player's steps stay.
        if (!fields.length) { saveFarmData(live, { touch: false, keepUndo: true }); return; }
        let fill = true;
        if (rotationFillMode(live) === 'ask') {
            const preview = fields.map(f => `${f.number}: ${translateCropName(fieldRotationInfo(live, f).slot.crop)}`).join(', ');
            fill = (await showConfirm({ title: t('rotMonthFillTitle'), body: t('rotMonthFillAsk').replace('{list}', preview), confirmText: t('rotMonthFillConfirm'), icon: 'fa-arrows-spin' })) === true;
            // While the question was open the game may have saved (auto-sync):
            // the answer goes on the farm as it is now, to the fields asked about.
            const asked = new Set(fields.map(f => String(f.number)));
            live = reloadFarm(farm.id);
            if (!live || live.id !== currentFarmId) return;
            live.rotationFillKey = key;
            fields = rotationMonthCandidates(live).filter(f => asked.has(String(f.number)));
        }
        fields.forEach(f => {
            const info = fieldRotationInfo(live, f);
            if (fill) {
                applyRotationSlot(f, info.slot);
                f.sowingMonth = rotationSowMonthSoon(info.slot, live.month) || f.sowingMonth;
            }
            f.rotation.filled = season;
        });
        // Crops put on the fields are a step of their own, so they can be taken
        // back and what the player did right before stays undoable.
        saveFarmData(live, fill ? { undoStep: true } : { undoStep: false, keepUndo: true });
        if (fill) {
            if (!isEditMode) renderSeasonView();
            showAutoSyncToast(t('rotMonthFilled').replace('{list}', rotationFilledList(fields)), 6000);
        }
    }, 900);
}

// ---------- table and field view ----------
// "Norfolk 2/4 → Barley" under the crop, with the score dot.
function rotationCaptionHtml(farm, field, history) {
    const score = fieldRotationScore(farm, field, history);
    if (!score.info) return '';
    const { rot, slot, index } = score.info;
    const next = rotationSlotAt(rot, index + 1);
    const pos = `${slot.step + 1}/${rot.steps.length}` + (slot.seasons > 1 ? ` (${slot.stepSeason}/${slot.seasons})` : '');
    const title = [t('rotCaptionHint').replace('{name}', rot.name), ...score.warnings.map(w => '• ' + w.text)].join('\n');
    return `<span class="ha-caption rotation-caption" title="${escapeHtml(title)}"><span class="rotation-dot is-${score.level || 'none'}"></span>${escapeHtml(rot.name)} ${pos} → ${next.crop ? escapeHtml(translateCropName(next.crop)) : t('rotFallow')}</span>`;
}

function rotationSelectHtml(farm, selectedId, cls, attrs = '') {
    const rots = getRotations(farm);
    return `<select class="${cls}"${attrs}><option value="">${t('rotNone')}</option>${rots.map(r => `<option value="${escapeHtml(r.id)}" ${r.id === selectedId ? 'selected' : ''}>${escapeHtml(r.name)}</option>`).join('')}</select>`;
}

function rotationStepOptionsHtml(rot, selectedIndex) {
    if (!rot) return `<option value="">–</option>`;
    return rotationSlots(rot).map((s, i) => {
        const text = `${s.step + 1}. ${s.crop ? translateCropName(s.crop) : t('rotFallow')}` + (s.seasons > 1 ? ` (${s.stepSeason}/${s.seasons})` : '');
        return `<option value="${i}" ${i === selectedIndex ? 'selected' : ''}>${escapeHtml(text)}</option>`;
    }).join('');
}

// Field view section: cycle, step, Detect step, the next seasons and warnings.
function rotationFieldViewHtml(farm, field) {
    const history = loadSeasonHistory(farm, farm.currentSeason || 1);
    const score = fieldRotationScore(farm, field, history);
    const info = score.info;
    let html = `<div class="field-view-crop-grid">
        <label class="settings-field"><span>${t('rotFieldCycle')}</span>${rotationSelectHtml(farm, info ? info.rot.id : '', 'field-view-rotation')}</label>
        ${info ? `<label class="settings-field"><span>${t('rotFieldStep')}</span><select class="field-view-rotation-step">${rotationStepOptionsHtml(info.rot, info.index)}</select></label>` : ''}
    </div>`;
    if (info) {
        const seq = rotationTimeline(farm, field, history, 2, 4);
        html += `<div class="rotation-strip">${seq.map(e => rotationCellHtml(e)).join('')}</div>`;
        html += `<div class="rotation-field-actions"><button type="button" class="settings-btn field-view-rotation-detect">${t('rotDetect')}</button>${score.offCycle ? `<button type="button" class="settings-btn field-view-rotation-realign">${t('rotRealign')}</button>` : ''}${score.offCycle && info.slot.crop ? `<button type="button" class="settings-btn field-view-rotation-match-crop" title="${escapeHtml(t('rotMatchCropHint'))}">${escapeHtml(t('rotMatchCrop').replace('{crop}', translateCropName(info.slot.crop)))}</button>` : ''}</div>`;
    } else if (!getRotations(farm).length) {
        html += `<p class="settings-hint">${t('rotNoCyclesHint')}</p>`;
    }
    if (score.warnings.length) html += `<ul class="rotation-warnings">${score.warnings.map(w => `<li class="is-${w.level}">${escapeHtml(w.text)}</li>`).join('')}</ul>`;
    return html;
}

// A cycle picked for a field starts at the step its history suggests.
// Picking a cycle or a step by hand wins over the crop generator's plan for the
// field: the plan would otherwise keep the seasons it covers looking unchanged.
// Undo the generator goes back to how the fields were before the plan.
// Crops set by hand on the timeline (manual) stay.
function dropGeneratorPlan(field) {
    if (dropGeneratedEntries(field)) showAutoSyncToast(t('rotPlanDropped').replace('{n}', field.number), 4000);
}

// Removes the generator's planned crops, keeps the ones set by hand. True if any went.
function dropGeneratedEntries(field) {
    let dropped = false;
    if (field.nextCrop && !field.nextCrop.manual) { delete field.nextCrop; dropped = true; }
    if (field.planAhead) {
        const kept = field.planAhead.filter(e => e.manual);
        if (kept.length < field.planAhead.length) dropped = true;
        if (kept.length) field.planAhead = kept; else delete field.planAhead;
    }
    return dropped;
}

// A field with another crop planned (not sown yet) is asked about first: put
// the step's crop on it, or keep its crop (it then shows as off its cycle).
// ask: false (the generator and other code) never asks and keeps the crop.
// -> the farm to save: the one given, or, after a question, the farm as it is
// once answered (the cycle is saved before asking, so auto-sync or Link saving
// meanwhile isn't written over by a copy read before the question).
async function setFieldCycle(farm, field, rotId, { ask = true } = {}) {
    dropGeneratorPlan(field);
    const rot = rotationById(farm, rotId);
    if (!rot) { delete field.rotation; return farm; }
    setFieldRotationSlot(field, rot, detectRotationSlot(rot, field, loadSeasonHistory(farm, farm.currentSeason || 1), farm.currentSeason || 1));
    if (fillEmptyFieldFromRotation(farm, field)) return farm;
    const info = fieldRotationInfo(farm, field);
    if (!ask || !rotationCropDiffers(field, info)) return farm;
    const idx = farm.fields.indexOf(field);
    saveFarmData(farm);
    const answer = await showConfirm({
        title: t('rotAdjustTitle').replace('{n}', field.number),
        body: t('rotAdjustAsk').replace('{n}', field.number).replace('{crop}', translateCropName(field.crop))
            .replace('{name}', rot.name).replace('{want}', translateCropName(info.slot.crop)),
        confirmText: t('rotAdjustYes').replace('{crop}', translateCropName(info.slot.crop)),
        cancelText: t('rotAdjustKeep').replace('{crop}', translateCropName(field.crop)),
        icon: 'fa-arrows-spin'
    });
    const now = reloadFarm(farm.id);
    const nowField = now && sameFieldAt(now, idx, field);
    if (!nowField) return now;
    if (answer === true) {
        const nowInfo = fieldRotationInfo(now, nowField);
        if (nowInfo && nowInfo.slot.crop) putRotationCropOnField(now, nowField, nowInfo);
    }
    return now;
}

// The field has a crop planned, not sown yet, other than its step's crop (a fallow step asks nothing).
function rotationCropDiffers(field, info) {
    return !!(info && info.slot.crop && field.crop && field.state !== 'Planted'
        && cropOrderKey(field.crop) !== cropOrderKey(info.slot.crop));
}

function setFieldCycleStep(farm, field, index) {
    const info = fieldRotationInfo(farm, field);
    if (!info) return;
    dropGeneratorPlan(field);
    setFieldRotationSlot(field, info.rot, parseInt(index, 10) || 0);
    fillEmptyFieldFromRotation(farm, field);
}

// A field with nothing planned this season takes its step's crop as soon as
// it gets a cycle (or another step). A planned crop is never replaced, and a
// fallow step fills nothing. Marked filled, so the month fill leaves it alone;
// the plan's keys (number + crop) move along, as when the crop is picked by hand.
function fillEmptyFieldFromRotation(farm, field) {
    const info = field.crop ? null : fieldRotationInfo(farm, field);
    if (!info || !info.slot.crop) return false;
    putRotationCropOnField(farm, field, info);
    return true;
}

// The crop of the field's step goes on the field, in place of what's planned there.
function putRotationCropOnField(farm, field, info) {
    const before = JSON.parse(JSON.stringify(farm.fields));
    placeRotationCrop(farm, field, info);
    migrateFieldKeys(farm, before, farm.fields);
    showAutoSyncToast(t('rotFieldFilled').replace('{crop}', translateCropName(field.crop)), 4000);
}

function placeRotationCrop(farm, field, info) {
    applyRotationSlot(field, info.slot);
    // Mid-season, like the month fill: this month or next when the crop allows it.
    field.sowingMonth = rotationSowMonthSoon(info.slot, farm.month) || field.sowingMonth;
    field.rotation.filled = farm.currentSeason || 1;
}

// Changes from the field view section (wired in fields-table.js). Resolves to
// true when it handled the change (the cycle may ask a question first).
async function handleRotationFieldViewChange(el, farm, field) {
    // -> the farm to save, or null when the change isn't a rotation's.
    if (el.classList.contains('field-view-rotation')) return await setFieldCycle(farm, field, el.value);
    if (el.classList.contains('field-view-rotation-step')) { setFieldCycleStep(farm, field, el.value); return farm; }
    return null;
}

// ---------- the plan's two bulk buttons ----------
// "Adjust planned crops to the rotation": fields on a cycle whose planned crop
// (not sown yet) isn't their step's. [{ idx, number, from, to }]
function rotationMatchPlan(farm) {
    const out = [];
    (farm.fields || []).forEach((field, idx) => {
        const info = fieldRotationInfo(farm, field);
        if (rotationCropDiffers(field, info)) out.push({ idx, number: field.number, from: field.crop, to: info.slot.crop });
    });
    return out;
}

function applyRotationMatch(farm, changes) {
    const before = JSON.parse(JSON.stringify(farm.fields));
    changes.forEach(c => {
        const field = farm.fields[c.idx];
        const info = field && fieldRotationInfo(farm, field);
        if (info && info.slot.crop) placeRotationCrop(farm, field, info);
    });
    migrateFieldKeys(farm, before, farm.fields);
}

// "Plan the rotation for planned fields": every field with a crop and no cycle
// gets the cycle with a step of that crop that best fits its last seasons (a
// tie goes to the cycle higher in the list), at that step, so its crop stays.
// { changes: [{ idx, number, crop, rotId, rotName, index, step }], noCycle: [{ idx, number, crop }] }
function rotationAssignPlan(farm) {
    const season = farm.currentSeason || 1;
    const history = loadSeasonHistory(farm, season);
    const rots = getRotations(farm).filter(r => r.steps && r.steps.length);
    const changes = [], noCycle = [];
    (farm.fields || []).forEach((field, idx) => {
        if (!field.crop || fieldRotationInfo(farm, field)) return;
        let best = null;
        rots.forEach(rot => {
            const slots = rotationSlots(rot);
            rotationSlotScores(rot, field, history, season).forEach((score, p) => {
                if (cropOrderKey(slots[p].crop) !== cropOrderKey(field.crop)) return;
                if (!best || score > best.score) best = { score, rot, index: p, step: slots[p].step };
            });
        });
        if (best) changes.push({ idx, number: field.number, crop: field.crop, rotId: best.rot.id, rotName: best.rot.name, index: best.index, step: best.step });
        else noCycle.push({ idx, number: field.number, crop: field.crop });
    });
    return { changes, noCycle };
}

// As picking the cycle by hand, the generator's plan for the field goes.
function applyRotationAssign(farm, changes) {
    changes.forEach(c => {
        const field = farm.fields[c.idx];
        const rot = rotationById(farm, c.rotId);
        if (!field || !rot) return;
        dropGeneratedEntries(field);
        setFieldRotationSlot(field, rot, c.index);
    });
}

// A list in a confirmation: up to 15 rows, then "and N more".
function rotationChangeList(rows) {
    const shown = rows.slice(0, 15).join('\n');
    return rows.length > 15 ? shown + '\n' + t('rotListMore').replace('{n}', rows.length - 15) : shown;
}

async function runRotationMatchAll(farm) {
    const changes = rotationMatchPlan(farm);
    if (!changes.length) { showAutoSyncToast(t('rotMatchAllNone'), 3000); return; }
    const ok = await showConfirm({
        title: t('rotMatchAll'),
        body: t('rotMatchAllConfirm').replace('{n}', changes.length) + '\n\n'
            + rotationChangeList(changes.map(c => `${c.number}: ${translateCropName(c.from)} → ${translateCropName(c.to)}`)),
        confirmText: t('rotMatchAllYes'), icon: 'fa-arrows-spin'
    });
    if (ok !== true) return;
    writeFieldsBackup(farm, JSON.parse(JSON.stringify(farm.fields || [])), 'pre-rotation-match');
    applyRotationMatch(farm, changes);
    saveRotations(farm);
    renderSeasonView();
    showAutoSyncToast(t('rotMatchAllDone').replace('{n}', changes.length), 4000);
}

async function runRotationAssignAll(farm) {
    const { changes, noCycle } = rotationAssignPlan(farm);
    const missing = noCycle.length ? '\n\n' + t('rotAssignAllNoCycle') + ' ' + noCycle.map(c => `${c.number} (${translateCropName(c.crop)})`).join(', ') : '';
    if (!changes.length) {
        await showNotice(t('rotAssignAll'), t('rotAssignAllNone') + missing);
        return;
    }
    const ok = await showConfirm({
        title: t('rotAssignAll'),
        body: t('rotAssignAllConfirm').replace('{n}', changes.length) + '\n\n'
            + rotationChangeList(changes.map(c => t('rotAssignAllRow').replace('{n}', c.number).replace('{crop}', translateCropName(c.crop)).replace('{name}', c.rotName).replace('{step}', c.step + 1)))
            + missing,
        confirmText: t('rotAssignAllYes'), icon: 'fa-arrows-spin'
    });
    if (ok !== true) return;
    writeFieldsBackup(farm, JSON.parse(JSON.stringify(farm.fields || [])), 'pre-rotation-assign');
    applyRotationAssign(farm, changes);
    saveRotations(farm);
    renderSeasonView();
    showAutoSyncToast(t('rotAssignAllDone').replace('{n}', changes.length), 4000);
}

function handleRotationFieldViewClick(target, farm, field) {
    const info = fieldRotationInfo(farm, field);
    if (!info) return false;
    if (target.closest('.field-view-rotation-detect')) {
        setFieldRotationSlot(field, info.rot, detectRotationSlot(info.rot, field, loadSeasonHistory(farm, farm.currentSeason || 1), farm.currentSeason || 1));
        return true;
    }
    if (target.closest('.field-view-rotation-realign')) {
        setFieldRotationSlot(field, info.rot, rotationRealignIndex(info, field));
        return true;
    }
    if (target.closest('.field-view-rotation-match-crop')) {
        if (info.slot.crop) putRotationCropOnField(farm, field, info);
        return true;
    }
    return false;
}

// Realign: the nearest slot from here on whose crop is the one on the field.
function rotationRealignIndex(info, field) {
    for (let k = 0; k < info.length; k++) {
        if (cropOrderKey(rotationSlotAt(info.rot, info.index + k).crop) === cropOrderKey(field.crop)) return info.index + k;
    }
    return info.index;
}

// ---------- rotation window ----------
let rotationTab = 'plan';
let rotationSelectedId = null;
// Cycles ticked in the list for a bulk colour change or delete.
const rotationChecked = new Set();

function rotationCellHtml(e) {
    const crop = e.crops[0] || '';
    const text = e.crops.length ? e.crops.map(translateCropName).join(' / ') : (e.projected ? t('rotFallow') : '–');
    const cls = ['rotation-cell', e.projected ? 'is-projected' : '', e.generated ? 'is-generated' : '', e.current ? 'is-current' : '', crop ? '' : 'is-empty'].filter(Boolean).join(' ');
    const tip = `${t('season')} ${e.season}${e.generated ? ' · ' + t('rotByGenerator') : (e.manual ? ' · ' + t('timelineManual') : (e.projected ? ' · ' + t('rotProjected') : ''))}${e.catchCrop ? ' · ' + t('catchCropShort') + ': ' + translateCropName(e.catchCrop) : ''}`;
    return `<span class="${cls}" style="--crop-color:${rotationCropColor(crop)}" title="${escapeHtml(tip)}">${e.generated ? '<i class="fa-solid fa-wand-magic-sparkles" aria-hidden="true"></i> ' : (e.manual ? '<i class="fa-solid fa-hand" aria-hidden="true"></i> ' : '')}${e.crops.length === 1 ? fillIconHtml(crop) : ''}${escapeHtml(text)}${e.catchCrop ? '<span class="rotation-catch" aria-hidden="true"></span>' : ''}</span>`;
}

// The Crop rotation view in the planner sidebar (rendered by openHubPanel).
function openRotationView(tab) {
    if (tab) rotationTab = tab;
    showPlannerView('rotation');
}

function renderRotationPanel(titleEl, bodyEl) {
    titleEl.textContent = t('rotTitle');
    const farm = getCurrentFarm();
    if (!farm) { bodyEl.innerHTML = ''; return; }
    // "In the game" only while the farm's save has Realistic Crop Rotation.
    const list = [['plan', 'fa-table-cells', 'rotTabPlan'], ['cycles', 'fa-arrows-spin', 'rotTabCycles']];
    if (RCR_DATA) list.push(['game', 'fa-gamepad', 'rcrTab']);
    else if (rotationTab === 'game') rotationTab = 'plan';
    const tabs = list.map(([k, icon, key]) =>
        `<button type="button" class="view-tab rotation-tab${k === rotationTab ? ' is-active' : ''}" role="tab" aria-selected="${k === rotationTab}" data-rtab="${k}"${k === 'game' ? ' title="Realistic Crop Rotation"' : ''}><i class="fa-solid ${icon}" aria-hidden="true"></i> ${t(key)}</button>`).join('');
    const views = { cycles: rotationCyclesHtml, game: rcrOverviewHtml };
    bodyEl.innerHTML = `<div class="rotation-panel">
        <div class="view-tabs rotation-tabs" role="tablist">${tabs}</div>
        <div class="rotation-body">${(views[rotationTab] || rotationPlanHtml)(farm)}</div>
    </div>`;
}

// Re-renders the view where it is (scroll kept).
function renderRotationModal() {
    if (currentPlannerView !== 'rotation') return;
    const scroll = hubView ? hubView.scrollTop : 0;
    openHubPanel('rotation');
    if (hubView) hubView.scrollTop = scroll;
}

// The step in a grid row: "3/6", marked when the crop on the field isn't this step's.
function rotationStepLabelHtml(score) {
    const { rot, slot } = score.info;
    const pos = `${slot.step + 1}/${rot.steps.length}`;
    const seasons = slot.seasons > 1 ? `${t('season')} ${slot.stepSeason}/${slot.seasons}. ` : '';
    const tip = seasons + (score.offCycle ? t('rotRealignHint') + '. ' : '') + t('rotStepInFieldView');
    return `<span class="rotation-assign-step${score.offCycle ? ' is-off-cycle' : ''}" title="${escapeHtml(tip)}">${pos}</span>`;
}

// Grid: rows = fields, columns = past seasons, this one and the next ones.
const ROTATION_BACK = 3, ROTATION_AHEAD = 4;
function rotationPlanHtml(farm) {
    const season = farm.currentSeason || 1;
    const history = loadSeasonHistory(farm, season);
    const fields = sortFieldsForDisplay((farm.fields || []).filter(f => (f.number || '').toString().trim()), '');
    if (!fields.length) return `<p class="settings-hint">${t('rotNoFields')}</p>`;
    const first = Math.max(1, season - ROTATION_BACK);
    const cols = [];
    for (let s = first; s <= season + ROTATION_AHEAD; s++) cols.push(s);
    const nextArea = {};
    const rows = fields.map(field => {
        const idx = farm.fields.indexOf(field);
        const score = fieldRotationScore(farm, field, history);
        const seq = rotationTimeline(farm, field, history, season - first, ROTATION_AHEAD);
        // A season can hold several crops: what came off already, the crop on the
        // field, and one sown after it in the same season.
        const bySeason = {};
        seq.forEach(e => { (bySeason[e.season] || (bySeason[e.season] = [])).push(e); });
        const cellHtml = list => (list.length > 1 ? `<span class="rotation-cell-stack">${list.map(rotationCellHtml).join('')}</span>` : rotationCellHtml(list[0]));
        if (field.nextCrop || score.info) {
            const next = field.nextCrop ? field.nextCrop.crop || '' : rotationSlotAt(score.info.rot, score.info.index + 1).crop || '';
            nextArea[next] = (nextArea[next] || 0) + (parseFloat(field.area) || 0);
        }
        const tip = score.warnings.map(w => '• ' + w.text).join('\n') || t(score.level ? 'rotScoreOk' : 'rotScoreNone');
        const name = fieldNameOf(farm, field.number);
        const colCls = s => s === season ? 'is-current-col' : (s < season ? 'is-past-col' : '');
        return `<tr>
            <th scope="row" class="rotation-field-cell"><div class="rotation-field"><span class="rotation-dot is-${score.level || 'none'}" title="${escapeHtml(tip)}"></span><button type="button" class="field-open rotation-open-field" data-idx="${idx}" title="${escapeHtml(t('rotOpenField'))}"><span class="field-number-chip">${escapeHtml(String(field.number))}</span></button>
                <span class="rotation-field-meta">${name ? `<span class="rotation-field-name" title="${escapeHtml(name)}">${escapeHtml(name)}</span>` : ''}<span class="rotation-field-ha">${(parseFloat(field.area) || 0).toFixed(2)} ha</span></span></div></th>
            <td class="rotation-assign"><div class="rotation-assign-inner">${rotationSelectHtml(farm, score.info ? score.info.rot.id : '', 'rotation-plan-cycle' + (score.info ? '' : ' is-none'), ` data-idx="${idx}" aria-label="${escapeHtml(t('rotFieldCycle'))}"`)}
                ${score.info ? rotationStepLabelHtml(score) : '<span class="rotation-assign-step"></span>'}</div></td>
            ${cols.map(s => `<td class="${colCls(s)}${s === season ? ' rotation-open-cell' : ''}"${s === season ? ` data-idx="${idx}"` : ''}>${bySeason[s] ? cellHtml(bySeason[s]) : '<span class="rotation-cell is-empty">–</span>'}</td>`).join('')}
        </tr>`;
    }).join('');
    const areaList = Object.entries(nextArea).sort((a, b) => b[1] - a[1])
        .map(([c, ha]) => `<span class="rotation-area-chip" style="--crop-color:${rotationCropColor(c)}">${c ? fillIconHtml(c) + escapeHtml(translateCropName(c)) : t('rotFallow')} · ${ha.toFixed(2)} ha</span>`).join('');
    const mode = rotationFillMode(farm);
    return `<div class="rotation-toolbar">
            <label class="settings-field rotation-mode"><span>${t('rotAutoFill')}</span>
                <select id="rotation-fill-mode">${['auto', 'ask', 'off'].map(m => `<option value="${m}" ${m === mode ? 'selected' : ''}>${t('rotAutoFill_' + m)}</option>`).join('')}</select></label>
            <span class="settings-hint">${t('rotAutoFillHint')}</span>
            <div class="rotation-toolbar-actions">
                <button type="button" class="settings-btn rotation-match-all" title="${escapeHtml(t('rotMatchAllHint'))}" ${rotationMatchPlan(farm).length ? '' : 'disabled'}><i class="fa-solid fa-arrows-rotate" aria-hidden="true"></i> ${t('rotMatchAll')}</button>
                <button type="button" class="settings-btn rotation-assign-all" title="${escapeHtml(t('rotAssignAllHint'))}" ${getRotations(farm).length && fields.some(f => f.crop && !fieldRotationInfo(farm, f)) ? '' : 'disabled'}><i class="fa-solid fa-diagram-project" aria-hidden="true"></i> ${t('rotAssignAll')}</button>
            </div>
        </div>
        ${getRotations(farm).length ? '' : `<p class="settings-hint">${t('rotNoCyclesHint')}</p>`}
        <div class="rotation-grid-wrap"><table class="rotation-grid">
            <thead><tr><th class="rotation-field-cell">${t('thFieldNo')}</th><th class="rotation-assign">${t('rotFieldCycle')}</th>${cols.map(s => `<th class="${s === season ? 'is-current is-current-col' : (s > season ? 'is-projected' : 'is-past-col')}">${t('season')} ${s}${s === season ? ` <small>(${t('rotNow')})</small>` : ''}</th>`).join('')}</tr></thead>
            <tbody>${rows}</tbody>
        </table></div>
        <div class="rotation-legend">
            <span><span class="rotation-legend-cell is-current"></span>${t('rotLegendCurrent')}</span>
            <span><span class="rotation-legend-cell is-projected"></span>${t('rotLegendProjected')}</span>
            <span><span class="rotation-legend-catch"></span>${t('rotLegendCatch')}</span>
            <span><span class="rotation-dot is-green"></span><span class="rotation-dot is-yellow"></span><span class="rotation-dot is-red"></span>${t('rotLegendScore')}</span>
        </div>
        ${areaList ? `<div class="rotation-next-area"><strong>${t('rotNextArea').replace('{n}', season + 1)}</strong> ${areaList}</div>` : ''}`;
}

// "In the game" tab (Realistic Crop Rotation): every field with what the mod
// keeps for it — the crops in the game, the verdict on the planned crop, the
// diseases and the legumes' nitrogen — from the last game save.
// The mod's crops on a farmland, oldest first and the standing one last and
// outlined, the way the timeline reads. Each arrow stays with the crop before
// it, so a wrapped line ends on one and never starts with it.
function rcrChainHtml(rot) {
    const cell = (key, current) => {
        const crop = key === RCR_FALLOW ? '' : (saveFruitToCropKey(key) || '');
        return `<span class="rotation-cell${current ? ' is-current' : ''}${crop ? '' : ' is-empty'}" style="--crop-color:${rotationCropColor(crop)}"${current ? ` title="${escapeHtml(t('rcrLegendStanding'))}"` : ''}>${escapeHtml(rcrCropName(key))}</span>`;
    };
    const cells = [...rot.history].reverse().map(k => cell(k, false));
    if (rot.active) cells.push(cell(rot.active, true));
    return cells.map((c, i) => i < cells.length - 1 ? `<span class="rcr-step">${c}<i class="fa-solid fa-angle-right rcr-arrow" aria-hidden="true"></i></span>` : c).join('');
}

function rcrOverviewHtml(farm) {
    const fields = sortFieldsForDisplay((farm.fields || []).filter(f => (f.number || '').toString().trim()), '');
    const pct = v => Math.round(v * 100) + ' %';
    const count = { red: 0, yellow: 0, sick: 0, n: 0 };
    const rows = fields.map(field => {
        const idx = farm.fields.indexOf(field);
        const data = rcrFieldData(field);
        const multi = data.length > 1;
        const game = data.map(d => {
            const head = multi ? `<span class="rcr-farmland">${escapeHtml(t('rcrFieldHead').replace('{id}', d.id))}</span>` : '';
            if (!d.rot) return `<div class="rcr-crops">${head}<span class="settings-hint">${t('rcrNoHistory')}</span></div>`;
            return `<div class="rcr-crops">${head}${rcrChainHtml(d.rot) || '–'}</div>`;
        }).join('');

        const warns = rcrRotationWarnings(field, field.crop);
        const level = !field.crop ? 'none' : (warns.some(w => w.level === 'red') ? 'red' : (warns.length ? 'yellow' : 'green'));
        if (level === 'red' || level === 'yellow') count[level]++;
        const verdict = !field.crop ? `<span class="settings-hint">${t('rcrNoCrop')}</span>`
            : (warns.length ? `<ul class="rotation-warnings">${warns.map(w => `<li class="is-${w.level}">${escapeHtml(w.short)}</li>`).join('')}</ul>`
                : `<p class="rotation-ok"><span class="rotation-dot is-green"></span>${t('rcrOk')}</p>`);

        const chips = [];
        let sick = false;
        data.forEach(d => {
            const vis = rcrVisibleDisease(RCR_DATA.config, d.disease);
            const where = multi ? ` (${d.id})` : '';
            vis.infections.forEach(i => {
                sick = true;
                chips.push(`<span class="rcr-chip is-${i.severity >= 0.6 ? 'red' : 'yellow'}" title="${escapeHtml(t('rcrChipNow'))}"><i class="fa-solid fa-bug" aria-hidden="true"></i> ${escapeHtml(rcrDiseaseName(i.name))} ${pct(i.severity)}${where}</span>`);
            });
            vis.reservoir.forEach(r => chips.push(`<span class="rcr-chip is-soil" title="${escapeHtml(t('rcrSoilRisk'))}"><i class="fa-solid fa-mound" aria-hidden="true"></i> ${escapeHtml(rcrDiseaseName(r.name))} ${pct(r.load)}${where}</span>`));
        });
        if (sick) count.sick++;

        const n = rcrFieldNitrogen(field, field.crop);
        if (n) count.n++;
        const nCell = n ? `<span class="rcr-n">${n.kg} ${t('suppliesNRateUnit')}</span><small class="settings-hint">${escapeHtml(rcrCropName(n.crop))} · ${t(n.pendingKg > 0 ? 'rcrNStanding' : 'rcrNInSoil')}</small>` : '<span class="settings-hint">–</span>';

        const name = fieldNameOf(farm, field.number);
        return `<tr>
            <th scope="row" class="rotation-field-cell"><div class="rotation-field"><span class="rotation-dot is-${level}"></span><button type="button" class="field-open rotation-open-field" data-idx="${idx}" title="${escapeHtml(t('rotOpenField'))}"><span class="field-number-chip">${escapeHtml(String(field.number))}</span></button>
                <span class="rotation-field-meta">${name ? `<span class="rotation-field-name" title="${escapeHtml(name)}">${escapeHtml(name)}</span>` : ''}<span class="rotation-field-ha">${(parseFloat(field.area) || 0).toFixed(2)} ha</span></span></div></th>
            <td class="rcr-game-cell">${game}</td>
            <td class="rotation-open-cell" data-idx="${idx}">${field.crop ? `<span class="rotation-cell" style="--crop-color:${rotationCropColor(field.crop)}">${fillIconHtml(field.crop)}${escapeHtml(translateCropName(field.crop))}</span>` : '<span class="rotation-cell is-empty">–</span>'}</td>
            <td class="rcr-verdict-cell">${verdict}</td>
            <td><div class="rcr-chips">${chips.join('') || `<span class="settings-hint">${t('rcrNoDisease')}</span>`}</div></td>
            <td class="rcr-n-cell">${nCell}</td>
        </tr>`;
    }).join('');
    const stat = (cls, icon, key, n) => `<span class="rcr-stat is-${cls}${n ? '' : ' is-zero'}"><i class="fa-solid ${icon}" aria-hidden="true"></i> ${t(key).replace('{n}', n)}</span>`;
    return `<p class="settings-hint rcr-intro">${t('rcrIntro')}</p>
        <div class="rcr-summary">
            ${stat('red', 'fa-circle-exclamation', 'rcrStatRed', count.red)}
            ${stat('yellow', 'fa-triangle-exclamation', 'rcrStatYellow', count.yellow)}
            ${stat('sick', 'fa-bug', 'rcrStatSick', count.sick)}
            ${stat('n', 'fa-leaf', 'rcrStatN', count.n)}
        </div>
        ${fields.length ? `<div class="rotation-grid-wrap"><table class="rotation-grid rcr-grid">
            <thead><tr><th class="rotation-field-cell">${t('thFieldNo')}</th><th>${t('rcrColGame')}</th><th>${t('rcrColCrop')}</th><th>${t('rcrColVerdict')}</th><th>${t('rcrColDisease')}</th><th>${t('rcrColN')}</th></tr></thead>
            <tbody>${rows}</tbody>
        </table></div>` : `<p class="settings-hint">${t('rotNoFields')}</p>`}
        <div class="rotation-legend">
            <span><span class="rotation-legend-cell is-current"></span>${t('rcrLegendStanding')}</span>
            <span><span class="rotation-dot is-green"></span>${t('rcrLegendGreen')}</span>
            <span><span class="rotation-dot is-yellow"></span>${t('rcrLegendYellow')}</span>
            <span><span class="rotation-dot is-red"></span>${t('rcrLegendRed')}</span>
            <span><span class="rcr-chip is-yellow"><i class="fa-solid fa-bug" aria-hidden="true"></i></span>${t('rcrLegendNow')}</span>
            <span><span class="rcr-chip is-soil"><i class="fa-solid fa-mound" aria-hidden="true"></i></span>${t('rcrLegendSoil')}</span>
        </div>
        <p class="settings-hint">${t('rcrHint')}</p>`;
}

function rotationCyclesHtml(farm) {
    const rots = getRotations(farm);
    if (rotationSelectedId && !rots.some(r => r.id === rotationSelectedId)) rotationSelectedId = null;
    if (!rotationSelectedId && rots.length) rotationSelectedId = rots[0].id;
    const used = id => (farm.fields || []).filter(f => f.rotation && f.rotation.id === id).length;
    const templates = ROTATION_TEMPLATES.filter(tpl => rotationTemplateSteps(tpl).length >= 2);
    const others = getAllFarms().filter(f => f.id !== farm.id && Array.isArray(f.rotations) && f.rotations.length);
    Array.from(rotationChecked).forEach(id => { if (!rots.some(r => r.id === id)) rotationChecked.delete(id); });
    const list = rots.map(r => `<div class="rotation-cycle-row${rotationChecked.has(r.id) ? ' is-checked' : ''}">
        <input type="checkbox" class="rotation-cycle-check" data-id="${escapeHtml(r.id)}" ${rotationChecked.has(r.id) ? 'checked' : ''} aria-label="${escapeHtml(t('rotSelectCycle').replace('{name}', r.name))}">
        <button type="button" class="rotation-cycle-item${r.id === rotationSelectedId ? ' is-active' : ''}" data-id="${escapeHtml(r.id)}">
            <span class="rotation-swatch" style="background:${rotationColor(r)}"></span>
            <span class="rotation-cycle-name">${escapeHtml(r.name)}</span>
            <span class="rotation-cycle-meta">${escapeHtml(r.steps.map(s => s.crop ? translateCropName(s.crop) : t('rotFallow')).join(' → '))}</span>
            <span class="rotation-cycle-count" title="${escapeHtml(t('rotFieldsUsing'))}">${used(r.id)}</span>
        </button>
    </div>`).join('');
    const checkedRots = rots.filter(r => rotationChecked.has(r.id));
    const firstColor = checkedRots.length ? rotationColor(checkedRots[0]) : ROTATION_COLORS[0];
    const bulk = rots.length > 1 || checkedRots.length ? `<div class="rotation-bulk${checkedRots.length ? ' is-active' : ''}">
            <label class="rotation-bulk-all"><input type="checkbox" class="rotation-check-all" ${checkedRots.length === rots.length ? 'checked' : ''}> ${checkedRots.length ? t('rotSelectedCount').replace('{n}', checkedRots.length) : t('rotSelectAll')}</label>
            ${checkedRots.length ? `<div class="rotation-bulk-tools">
                <span class="rotation-bulk-colors">${ROTATION_COLORS.map(c => `<button type="button" class="rotation-bulk-color" data-color="${c}" style="background:${c}" title="${escapeHtml(t('rotColorSelected'))}" aria-label="${escapeHtml(t('rotColorSelected'))} ${c}"></button>`).join('')}
                <input type="color" class="rotation-bulk-custom" value="${firstColor}" title="${escapeHtml(t('rotColorSelected'))}"></span>
                <button type="button" class="settings-btn reset-btn rotation-bulk-delete">${t('rotDeleteSelected')}</button>
                <button type="button" class="settings-btn rotation-bulk-clear">${t('rotClearSelection')}</button>
            </div>` : ''}
        </div>` : '';
    const rot = rotationById(farm, rotationSelectedId);
    let editor = `<p class="settings-hint">${t('rotNoCyclesHint')}</p>`;
    if (rot) {
        const warnings = rotationCycleWarnings(rot, grasslandSeasonLimit(farm));
        editor = `<div class="rotation-editor-head">
                <input type="text" class="rotation-name" maxlength="40" value="${escapeHtml(rot.name)}" placeholder="${escapeHtml(t('rotName'))}">
                <input type="color" class="rotation-color" value="${rotationColor(rot)}" title="${escapeHtml(t('rotColor'))}">
                <button type="button" class="settings-btn rotation-duplicate">${t('rotDuplicate')}</button>
                <button type="button" class="settings-btn reset-btn rotation-delete">${t('delete')}</button>
            </div>
            <table class="rotation-steps">
                <thead><tr><th>#</th><th>${t('thCrop')}</th><th>${t('thCatchCrop')}</th><th>${t('thSowingMth')}</th><th>${t('rotSeasons')}</th><th></th></tr></thead>
                <tbody>${rot.steps.map((s, i) => `<tr data-step="${i}">
                    <td class="rotation-step-n">${i + 1}</td>
                    <td><select class="rotation-step-crop">${cropOptionsHtml(s.crop, t('rotFallow'))}</select></td>
                    <td><select class="rotation-step-catch">${cropOptionsHtml(s.catchCrop, t('catchCropNone'), true)}</select></td>
                    <td><select class="rotation-step-sow">${rotationStepMonthOptions(s)}</select></td>
                    <td><input type="number" min="1" max="30" step="1" class="rotation-step-seasons" value="${Math.max(1, parseInt(s.seasons, 10) || 1)}"></td>
                    <td class="rotation-step-tools">
                        <button type="button" class="feed-ration-tool rotation-step-up" title="${escapeHtml(t('rotMoveUp'))}" aria-label="${escapeHtml(t('rotMoveUp'))}" ${i === 0 ? 'disabled' : ''}><i class="fa-solid fa-arrow-up" aria-hidden="true"></i></button>
                        <button type="button" class="feed-ration-tool rotation-step-down" title="${escapeHtml(t('rotMoveDown'))}" aria-label="${escapeHtml(t('rotMoveDown'))}" ${i === rot.steps.length - 1 ? 'disabled' : ''}><i class="fa-solid fa-arrow-down" aria-hidden="true"></i></button>
                        <button type="button" class="feed-ration-tool feed-ration-tool--danger rotation-step-remove" title="${escapeHtml(t('delete'))}" aria-label="${escapeHtml(t('delete'))}"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>
                    </td>
                </tr>`).join('')}</tbody>
            </table>
            <button type="button" class="settings-btn rotation-step-add">+ ${t('rotAddStep')}</button>
            ${warnings.length ? `<ul class="rotation-warnings">${warnings.map(w => `<li class="is-${w.level}">${escapeHtml(w.text)}</li>`).join('')}</ul>` : (rot.steps.length > 1 ? `<p class="rotation-ok"><span class="rotation-dot is-green"></span>${t('rotCycleOk')}</p>` : '')}`;
    }
    return `<div class="rotation-cycles">
        <div class="rotation-cycle-list">
            ${bulk}
            ${list || `<p class="settings-hint">${t('rotNoCycles')}</p>`}
            <button type="button" class="settings-btn rotation-new">+ ${t('rotNew')}</button>
            <select class="rotation-template"><option value="">${t('rotFromTemplate')}</option>${templates.map(tpl => `<option value="${tpl.key}">${escapeHtml(t('rotTpl_' + tpl.key))}</option>`).join('')}</select>
            ${others.length ? `<select class="rotation-copy-farm"><option value="">${t('rotCopyFrom')}</option>${others.map(f => `<option value="${escapeHtml(f.id)}">${escapeHtml(f.name)} (${f.rotations.length})</option>`).join('')}</select>` : ''}
        </div>
        <div class="rotation-cycle-editor">${editor}</div>
    </div>`;
}

function rotationStepMonthOptions(step) {
    const cal = step.crop && CROP_CALENDAR[step.crop];
    const auto = rotationDefaultSowMonth(step.crop);
    let html = `<option value="">${t('rotSowAuto')}${auto ? ' (' + translateMonth(auto) + ')' : ''}</option>`;
    if (cal) ALL_MONTHS.filter(m => cal[m]).forEach(m => { html += `<option value="${m}" ${step.sowingMonth === m ? 'selected' : ''}>${translateMonth(m)}</option>`; });
    return html;
}

function saveRotations(farm) {
    saveFarmData(farm);
    renderRotationModal();
}

function addRotation(farm, rot) {
    const rots = getRotations(farm);
    rot.id = newRotationId();
    if (!rot.color) rot.color = ROTATION_COLORS[rots.length % ROTATION_COLORS.length];
    rots.push(rot);
    rotationSelectedId = rot.id;
    rotationTab = 'cycles';
    saveRotations(farm);
}

(function wireRotationView() {
    const body = document.getElementById('hub-panel-body');
    if (!body) return;
    body.addEventListener('click', e => {
        const tab = e.target.closest('.rotation-tab');
        if (tab) { rotationTab = tab.dataset.rtab; renderRotationModal(); }
    });

    const selectedRot = farm => rotationById(farm, rotationSelectedId);
    const stepOf = el => { const tr = el.closest('tr[data-step]'); return tr ? +tr.dataset.step : -1; };

    body.addEventListener('change', async e => {
        const el = e.target;
        const farm = getCurrentFarm();
        if (!farm || !el.closest('.rotation-panel')) return;
        if (el.id === 'rotation-fill-mode') { farm.rotationAutoFill = el.value; saveFarmData(farm); return; }
        if (el.classList.contains('rotation-cycle-check')) {
            if (el.checked) rotationChecked.add(el.dataset.id); else rotationChecked.delete(el.dataset.id);
            renderRotationModal();
            return;
        }
        if (el.classList.contains('rotation-check-all')) {
            rotationChecked.clear();
            if (el.checked) getRotations(farm).forEach(r => rotationChecked.add(r.id));
            renderRotationModal();
            return;
        }
        if (el.classList.contains('rotation-bulk-custom')) {
            if (/^#[0-9a-f]{6}$/i.test(el.value)) getRotations(farm).forEach(r => { if (rotationChecked.has(r.id)) r.color = el.value; });
            saveRotations(farm);
            return;
        }
        if (el.classList.contains('rotation-plan-cycle')) {
            const field = farm.fields[+el.dataset.idx];
            if (!field) return;
            const now = await setFieldCycle(farm, field, el.value);
            if (now) saveRotations(now);
            return;
        }
        if (el.classList.contains('rotation-template') && el.value) {
            const tpl = ROTATION_TEMPLATES.find(x => x.key === el.value);
            if (tpl) addRotation(farm, { name: t('rotTpl_' + tpl.key).split(/ \(| — /)[0], steps: rotationTemplateSteps(tpl) });
            return;
        }
        if (el.classList.contains('rotation-copy-farm') && el.value) {
            const src = getAllFarms().find(f => f.id === el.value);
            const copies = (src && src.rotations || []).map(r => ({ ...JSON.parse(JSON.stringify(r)), id: newRotationId() }));
            getRotations(farm).push(...copies);
            if (copies.length) rotationSelectedId = copies[0].id;
            saveRotations(farm);
            return;
        }
        const rot = selectedRot(farm);
        if (!rot) return;
        if (el.classList.contains('rotation-name')) rot.name = el.value.trim().slice(0, 40) || rot.name;
        else if (el.classList.contains('rotation-color')) rot.color = /^#[0-9a-f]{6}$/i.test(el.value) ? el.value : rot.color;
        else {
            const step = rot.steps[stepOf(el)];
            if (!step) return;
            if (el.classList.contains('rotation-step-crop')) {
                step.crop = el.value;
                step.sowingMonth = '';
                if (isPerennialCrop(step.crop) && (parseInt(step.seasons, 10) || 1) < 2) step.seasons = grasslandSeasonLimit(farm);
                if (!isPerennialCrop(step.crop)) step.seasons = 1;
            } else if (el.classList.contains('rotation-step-catch')) step.catchCrop = el.value;
            else if (el.classList.contains('rotation-step-sow')) step.sowingMonth = el.value;
            else if (el.classList.contains('rotation-step-seasons')) step.seasons = Math.min(30, Math.max(1, parseInt(el.value, 10) || 1));
        }
        saveRotations(farm);
    });

    body.addEventListener('click', async e => {
        const farm = getCurrentFarm();
        if (!farm || !e.target.closest('.rotation-panel')) return;
        const item = e.target.closest('.rotation-cycle-item');
        if (item) {
            // Ctrl/Shift-click ticks the cycle instead of opening it.
            if (e.ctrlKey || e.metaKey || e.shiftKey) {
                if (rotationChecked.has(item.dataset.id)) rotationChecked.delete(item.dataset.id); else rotationChecked.add(item.dataset.id);
            } else rotationSelectedId = item.dataset.id;
            renderRotationModal();
            return;
        }
        const bulkColor = e.target.closest('.rotation-bulk-color');
        if (bulkColor) {
            getRotations(farm).forEach(r => { if (rotationChecked.has(r.id)) r.color = bulkColor.dataset.color; });
            saveRotations(farm);
            return;
        }
        if (e.target.closest('.rotation-bulk-clear')) { rotationChecked.clear(); renderRotationModal(); return; }
        if (e.target.closest('.rotation-bulk-delete')) {
            const doomed = getRotations(farm).filter(r => rotationChecked.has(r.id));
            if (!doomed.length) return;
            const ids = new Set(doomed.map(r => r.id));
            const users = (farm.fields || []).filter(f => f.rotation && ids.has(f.rotation.id));
            const ok = await showConfirm({
                title: t('rotDeleteManyTitle').replace('{n}', doomed.length),
                body: doomed.map(r => r.name).join(', ') + '. ' + (users.length ? t('rotDeleteManyUsed').replace('{n}', users.length) : t('rotDeleteManyBody')),
                confirmText: t('delete'), danger: true
            });
            if (ok !== true) return;
            users.forEach(f => { delete f.rotation; });
            farm.rotations = getRotations(farm).filter(r => !ids.has(r.id));
            if (ids.has(rotationSelectedId)) rotationSelectedId = null;
            rotationChecked.clear();
            saveRotations(farm);
            return;
        }
        if (e.target.closest('.rotation-new')) {
            addRotation(farm, { name: t('rotNewName').replace('{n}', getRotations(farm).length + 1), steps: [{ crop: '', catchCrop: '', sowingMonth: '', seasons: 1 }] });
            const name = body.querySelector('.rotation-name');
            if (name) { name.focus(); name.select(); }
            return;
        }
        if (e.target.closest('.rotation-match-all')) { await runRotationMatchAll(farm); return; }
        if (e.target.closest('.rotation-assign-all')) { await runRotationAssignAll(farm); return; }
        const openField = e.target.closest('.rotation-open-field, .rotation-open-cell');
        if (openField) { openFieldModal(+openField.dataset.idx); return; }
        const rot = selectedRot(farm);
        if (!rot) return;
        if (e.target.closest('.rotation-duplicate')) {
            addRotation(farm, { ...JSON.parse(JSON.stringify(rot)), name: rot.name + ' ' + t('rotCopySuffix'), color: null });
            return;
        }
        if (e.target.closest('.rotation-delete')) {
            const users = (farm.fields || []).filter(f => f.rotation && f.rotation.id === rot.id);
            const ok = await showConfirm({
                title: t('rotDeleteTitle').replace('{name}', rot.name),
                body: users.length ? t('rotDeleteUsed').replace('{n}', users.length) : t('rotDeleteBody'),
                confirmText: t('delete'), danger: true
            });
            if (ok !== true) return;
            users.forEach(f => { delete f.rotation; });
            farm.rotations = getRotations(farm).filter(r => r.id !== rot.id);
            rotationSelectedId = null;
            saveRotations(farm);
            return;
        }
        if (e.target.closest('.rotation-step-add')) {
            rot.steps.push({ crop: '', catchCrop: '', sowingMonth: '', seasons: 1 });
            saveRotations(farm);
            return;
        }
        const i = stepOf(e.target);
        if (i < 0) return;
        // Fields stay on the same step (crop) when steps move: old index -> new.
        const remap = fn => (farm.fields || []).forEach(f => {
            if (!f.rotation || f.rotation.id !== rot.id) return;
            const to = fn(f.rotation.step);
            if (to < 0 || to >= rot.steps.length) { f.rotation.step = 0; f.rotation.stepSeason = 1; }
            else f.rotation.step = to;
        });
        const swap = j => {
            [rot.steps[i], rot.steps[j]] = [rot.steps[j], rot.steps[i]];
            remap(s => (s === i ? j : (s === j ? i : s)));
        };
        if (e.target.closest('.rotation-step-up') && i > 0) swap(i - 1);
        else if (e.target.closest('.rotation-step-down') && i < rot.steps.length - 1) swap(i + 1);
        else if (e.target.closest('.rotation-step-remove')) {
            if (rot.steps.length <= 1) return;
            rot.steps.splice(i, 1);
            // A field on the removed step starts the cycle over.
            remap(s => (s === i ? -1 : (s > i ? s - 1 : s)));
        } else return;
        saveRotations(farm);
    });
})();
