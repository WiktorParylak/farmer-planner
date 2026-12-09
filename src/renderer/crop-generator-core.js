// Crop generator — the logic, no DOM (the view is crop-generator.js).
// The player sets what matters (an order of priorities), how much land the
// generator may use and for when; the generator works out what the farm needs
// (goals), gives every field it may change a crop, and writes the plan.
// Its settings live in farm.cropGenerator (v: 2); settings of the old
// generator (no v) are replaced by the defaults the first time it opens.
// Loaded after rotation.js, before crop-generator.js.

const CG_VERSION = 2;
// What the land can be used for, in the default order.
const CG_GROUPS = ['animals', 'production', 'rotation', 'sale', 'biogas'];
const CG_GROUP_ICONS = { animals: 'fa-cow', production: 'fa-industry', rotation: 'fa-arrows-spin', sale: 'fa-coins', biogas: 'fa-fire' };
const CG_STEPS = ['settings', 'goals', 'proposal', 'apply'];
const CG_PERIODS = ['this', 'next', 'multi'];
const CG_MAX_SEASONS = 5;

function cgDefaultSettings() {
    return {
        v: CG_VERSION,
        step: 0,
        priority: CG_GROUPS.slice(),
        limitHa: null,          // null = all the fields picked
        offFields: {},          // field key -> true: left out
        period: null,           // null = this season while fields are still to be sown, else next
        seasons: 3,             // with period 'multi'
        excluded: [],           // crops it may not use
        rules: { avoidRed: true, maxSharePct: 40, reservePct: 10 },
        goals: { off: {}, amounts: {}, custom: [] },
        locks: {},
        manual: {}
    };
}

// The farm's settings, made whole (a missing or bad value gets its default).
function getCropGenSettings(farm) {
    let s = farm.cropGenerator;
    if (!s || s.v !== CG_VERSION) s = farm.cropGenerator = cgDefaultSettings();
    const d = cgDefaultSettings();
    if (!(s.step >= 0 && s.step < CG_STEPS.length)) s.step = 0;
    if (!Array.isArray(s.priority) || s.priority.length !== CG_GROUPS.length || CG_GROUPS.some(g => !s.priority.includes(g))) s.priority = d.priority;
    if (s.limitHa !== null && !(s.limitHa >= 0)) s.limitHa = null;
    if (!s.offFields || typeof s.offFields !== 'object') s.offFields = {};
    if (s.period !== null && !CG_PERIODS.includes(s.period)) s.period = null;
    if (!(s.seasons >= 2 && s.seasons <= CG_MAX_SEASONS)) s.seasons = d.seasons;
    if (!Array.isArray(s.excluded)) s.excluded = [];
    if (!s.rules || typeof s.rules !== 'object') s.rules = d.rules;
    if (typeof s.rules.avoidRed !== 'boolean') s.rules.avoidRed = true;
    if (!(s.rules.maxSharePct > 0 && s.rules.maxSharePct <= 100)) s.rules.maxSharePct = d.rules.maxSharePct;
    if (!(s.rules.reservePct >= 0 && s.rules.reservePct <= 50)) s.rules.reservePct = d.rules.reservePct;
    if (!s.goals || typeof s.goals !== 'object') s.goals = d.goals;
    ['off', 'amounts'].forEach(k => { if (!s.goals[k] || typeof s.goals[k] !== 'object') s.goals[k] = {}; });
    if (!Array.isArray(s.goals.custom)) s.goals.custom = [];
    if (!s.locks || typeof s.locks !== 'object') s.locks = {};
    if (!s.manual || typeof s.manual !== 'object') s.manual = {};
    return s;
}

// A field's key for picks, locks and manual choices: its number, and which of
// the rows with that number it is (a field shared by two crops has two rows).
function genFieldKey(farm, idx) {
    const f = farm.fields[idx];
    const num = (f.number || '').toString().trim();
    let n = 0;
    for (let i = 0; i < idx; i++) if ((farm.fields[i].number || '').toString().trim() === num) n++;
    return num + '#' + n;
}

// The fill type a crop is harvested as (the save's market names it when it has one).
function genCropFillType(market, crop) {
    if (market) return marketCropFillType(market, crop);
    if (!crop || MARKET_UNSOLD_CROPS.includes(crop)) return null;
    return MARKET_CROP_FILLTYPE[crop] || String(crop).replace(/[_\s]+/g, '').toUpperCase();
}

// Crops that can be sown as a main crop and have a yield and a calendar.
function genCropPool(settings) {
    const excluded = (settings && settings.excluded) || [];
    return AVAILABLE_CROPS.filter(c => CROP_CALENDAR[c] && getCropYieldRate(c) !== null
        && !(isCatchOnlyCrop(c) && !isPerennialCrop(c)) && !MARKET_UNSOLD_CROPS.includes(c)
        && !excluded.includes(c));
}
