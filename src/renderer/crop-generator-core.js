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
        cropLimits: {},         // crop -> at most so many ha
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
    if (!s.cropLimits || typeof s.cropLimits !== 'object') s.cropLimits = {};
    Object.keys(s.cropLimits).forEach(c => { if (!(s.cropLimits[c] > 0)) delete s.cropLimits[c]; });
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

// --- When ----------------------------------------------------------------------
// The month to sow `crop` from now to the end of the sowing year (July..June,
// like isSowingOverdue), or null when its window has passed.
function cgSowThisSeason(crop, month) {
    const cal = CROP_CALENDAR[crop];
    const cur = ALL_MONTHS.indexOf(String(month || '').toUpperCase());
    if (!cal) return null;
    if (cur < 0) return rotationDefaultSowMonth(crop) || null;
    for (let k = (cur - SOWING_YEAR_START + 12) % 12; k < 12; k++) {
        const m = ALL_MONTHS[(SOWING_YEAR_START + k) % 12];
        if (cal[m]) return m;
    }
    return null;
}

// This season while a field can still be sown in it, else the next one.
function cgDefaultPeriod(farm) {
    return (farm.fields || []).some(f => f.state !== 'Planted' && (parseFloat(f.area) || 0) > 0
        && cgSowThisSeason(f.crop || 'Wheat', farm.month)) ? 'this' : 'next';
}

function cgPeriod(farm, s) {
    return s.period || cgDefaultPeriod(farm);
}

// The first season the generator plans, and how many.
function cgSeasons(farm, s) {
    const period = cgPeriod(farm, s);
    const now = farm.currentSeason || 1;
    return { first: period === 'this' ? now : now + 1, count: period === 'multi' ? s.seasons : 1 };
}

// --- The land ------------------------------------------------------------------
// A field planned by hand on the timeline: its crop sown in `season` (the last,
// if two; '' for none), else null (no plan by hand).
function cgHandPlanCrop(farm, field, season) {
    if (![field.nextCrop, ...(field.planAhead || [])].some(e => e && e.manual)) return null;
    const seq = rotationTimeline(farm, field, {}, 0, season - (farm.currentSeason || 1)).filter(e => e.projected && e.season === season && e.crops.length);
    return seq.length ? seq[seq.length - 1].crops[0] : '';
}

// The last season of a lease that goes back to its owner (null: not leased,
// bought at the end, or no length set).
function cgLeaseLastSeason(field) {
    const l = field && field.lease;
    if (!l || l.then === 'buy' || !(parseInt(l.seasons, 10) > 0)) return null;
    return (parseInt(l.since, 10) || 1) + parseInt(l.seasons, 10) - 1;
}

// Every numbered field with an area and what the generator may do with it:
// state 'on' (it plans it), 'off' (left out by the player), 'growing' (sown
// this season), 'hand' (planned by hand on the timeline), 'leaseEnd' (back to
// its owner before the planned season).
function cgFields(farm, s) {
    const { first } = cgSeasons(farm, s);
    const period = cgPeriod(farm, s);
    const out = [];
    (farm.fields || []).forEach((f, idx) => {
        const area = parseFloat(f.area) || 0;
        const number = (f.number || '').toString().trim();
        if (area <= 0 || !number) return;
        const key = genFieldKey(farm, idx);
        const nth = parseInt(key.split('#')[1], 10);
        const leaseUntil = cgLeaseLastSeason(f);
        let state = 'on';
        if (s.offFields[key]) state = 'off';
        else if (period === 'this' && f.state === 'Planted') state = 'growing';
        else if (period !== 'this' && cgHandPlanCrop(farm, f, first) !== null) state = 'hand';
        else if (leaseUntil !== null && first > leaseUntil) state = 'leaseEnd';
        out.push({ idx, key, number, label: nth ? number + ' (' + (nth + 1) + ')' : number, area, crop: f.crop || '', state, leaseUntil });
    });
    return out.sort((a, b) => compareFieldNumbers(a.number, b.number) || a.idx - b.idx);
}

// { farmHa, pickedHa, limitHa }: the farm's fields, the ones the generator may
// plan, and the land it may use (the player's limit, never more than picked).
function cgLand(farm, s, fields) {
    const list = fields || cgFields(farm, s);
    const sum = arr => arr.reduce((n, x) => n + x.area, 0);
    const pickedHa = sum(list.filter(x => x.state === 'on'));
    return { farmHa: sum(list), pickedHa, limitHa: s.limitHa === null ? pickedHa : Math.min(s.limitHa, pickedHa) };
}

// --- What matters ----------------------------------------------------------------
// What each group stands for on this farm: { group: { available, names… } }.
function cgGroupInfo(farm) {
    const barns = (farm.animalBuildings || []).filter(b => (b.clusters || []).some(c => animalTypeOf(c.subType) && c.numAnimals > 0));
    const prods = (farm.productions || []).filter(p => p.kind !== 'mixer' && (p.recipes || []).some(r => r.enabled));
    const byKind = kind => prods.filter(p => (p.kind === 'biogas') === (kind === 'biogas')).map(p => p.name);
    const cycles = (farm.fields || []).filter(f => fieldRotationInfo(farm, f)).length;
    const heads = barns.reduce((n, b) => n + b.clusters.reduce((m, c) => m + (c.numAnimals || 0), 0), 0);
    return {
        animals: { available: barns.length > 0, names: barns.map(b => buildingDisplayName(farm, b)), heads },
        production: { available: byKind('production').length > 0, names: byKind('production') },
        biogas: { available: byKind('biogas').length > 0, names: byKind('biogas') },
        rotation: { available: cycles > 0, fields: cycles },
        sale: { available: true }
    };
}

function cgMovePriority(s, group, by) {
    const i = s.priority.indexOf(group);
    const j = i + by;
    if (i < 0 || j < 0 || j >= s.priority.length) return false;
    s.priority.splice(i, 1);
    s.priority.splice(j, 0, group);
    return true;
}

// --- Crops -------------------------------------------------------------------------
// Every crop the generator could use, ticked or not: { crop, on, fromMap, limitHa }.
function cgCropChoices(s) {
    const base = BASE_CROP_ORDER.map(cropOrderKey);
    return genCropPool(null).map(crop => ({
        crop,
        on: !s.excluded.includes(crop),
        fromMap: !base.includes(cropOrderKey(crop)),
        limitHa: s.cropLimits[crop] > 0 ? s.cropLimits[crop] : null
    }));
}

// Crops the generator may use that Realistic Crop Rotation has no rules for.
function cgCropsWithoutRcr(s) {
    if (!RCR_DATA) return [];
    const known = RCR_DATA.config.crops || {};
    return genCropPool(s).filter(c => !known[cropOrderKey(c).toUpperCase()]);
}

// --- Goals -----------------------------------------------------------------------
// Inputs that never come off a field (bought or made by the game itself).
const CG_IGNORED_INPUTS = ['WATER', 'SEEDS', 'FERTILIZER', 'LIQUIDFERTILIZER', 'HERBICIDE', 'LIME', 'DIESEL', 'DEF',
    'ELECTRICCHARGE', 'METHANE', 'ROADSALT', 'BOARDS', 'WOOD', 'WOODCHIPS'];
// Made by the animals on the farm — no land needed for them.
const CG_FARM_INPUTS = ['MANURE', 'LIQUIDMANURE', 'DIGESTATE'];
// The crop a shortfall of roughage is counted in ("about X ha of …").
const CG_ROUGHAGE_REFERENCE = { GRASS: 'Grass', HAY: 'Grass', SILAGE: 'Maize' };

// Which feed-planner use of a crop gives feed category `cat` (null = none).
function cgUseFor(crop, cat) {
    const uses = feedCropUses(crop);
    if (isFeedPickKey(cat)) {
        if (!feedKeyFillTypes(cat).includes(genCropFillType(null, crop))) return null;
        return uses ? Object.keys(uses).find(u => u !== 'silage' && uses[u] !== 'ROUGHAGE') || null : 'feed';
    }
    if (!uses) return null;
    return Object.keys(uses).find(u => uses[u] === cat || (uses[u] === 'ROUGHAGE' && FEED_ROUGHAGE.includes(cat))) || null;
}

// Litres a year per hectare of `res` from `crop` before the field's soil (null = it doesn't give it).
function cgRateFor(crop, res, plan) {
    const [kind, id] = res.split(':');
    if (kind === 'ft') return genCropFillType(null, crop) === id || cropOrderKey(crop) === cropOrderKey(id) ? getCropYieldRate(crop) : null;
    if (kind !== 'feed') return null;
    if (id === 'STRAW') return cropStrawRate(crop) !== null ? (plan.strawYield || cropStrawRate(crop)) : null;
    const use = cgUseFor(crop, id);
    if (!use) return null;
    const rate = getCropYieldRate(crop) || 0;
    if ((feedCropUses(crop) || {})[use] === 'ROUGHAGE') return rate * cutsPerYear(crop, plan);
    if (use === 'silage') return FEED_SILAGE_OWN_YIELD.includes(crop) ? rate : plan.chaffYield;
    return rate;
}

// The crop a goal's amount is counted in hectares of (null: none fits).
function cgReferenceCrop(res) {
    const [kind, id] = res.split(':');
    if (kind === 'ft') return AVAILABLE_CROPS.find(c => genCropFillType(null, c) === id) || null;
    if (kind !== 'feed') return null;
    const cat = feedKeyCategory(id);
    const ref = CG_ROUGHAGE_REFERENCE[cat] || FEED_REFERENCE_CROP[cat];
    if (ref && AVAILABLE_CROPS.includes(ref)) return ref;
    return AVAILABLE_CROPS.find(c => cgUseFor(c, id)) || null;
}

function cgResourceLabel(res) {
    const [kind, id] = res.split(':');
    return kind === 'feed' ? feedCategoryLabel(id) : feedFillTypeName(id);
}

function cgResourceIcon(res) {
    const [kind, id] = res.split(':');
    return kind === 'feed' ? (FEED_CATEGORY_ICONS[feedKeyCategory(id)] || 'fa-wheat-awn') : 'fa-wheat-awn';
}

// What the farm needs in a year, one row per product:
// { id, res, group, need (litres with the reserve), stock, short, consumers
//   [{ group, name, litres }], buyOnly, fromFarm, off, edited, refCrop, refHa }.
// group: the first of the player's priorities that uses it.
function cgFarmNeeds(farm, s) {
    const plan = getFeedPlan(farm);
    const reserve = 1 + s.rules.reservePct / 100;
    const rows = {};
    const add = (res, group, name, litres, stock) => {
        if (!(litres > 0)) return;
        const r = rows[res] || (rows[res] = { res, need: 0, stock: 0, consumers: [] });
        r.need += litres * reserve;
        if (stock) r.stock = Math.max(r.stock, stock);
        const c = r.consumers.find(x => x.group === group && x.name === name);
        if (c) c.litres += litres; else r.consumers.push({ group, name, litres });
    };

    // Animals: the feed planner's yearly need per category and the stock it counts.
    const demand = buildFeedDemand(farm, plan);
    const stock = feedStockCategoriesFor(farm, plan);
    (farm.animalBuildings || []).filter(b => (b.clusters || []).some(c => animalTypeOf(c.subType))).forEach(b => {
        const need = buildBarnFeedNeed(b, plan, farm);
        Object.entries(need.byCategory).forEach(([c, l]) => add('feed:' + c, 'animals', buildingDisplayName(farm, b), l, stock[c] || 0));
    });
    if (demand.byCategory.MINERAL > 0 && rows['feed:MINERAL']) rows['feed:MINERAL'].buyOnly = true;

    // Productions and biogas plants with a recipe switched on (feed mixers are
    // already inside the rations above).
    const productions = (farm.productions || []).filter(p => p.kind !== 'mixer');
    const isCrop = ft => AVAILABLE_CROPS.some(c => genCropFillType(null, c) === ft);
    const producers = {};
    productions.forEach(p => p.recipes.filter(r => r.enabled).forEach(r => r.outputs.forEach(o => {
        (producers[o.fillType] = producers[o.fillType] || []).push({ p, r, amount: o.amount });
    })));
    const addInput = (p, ft, litres, via) => {
        const group = p.kind === 'biogas' ? 'biogas' : 'production';
        const name = via ? p.name + ' (' + via + ')' : p.name;
        if (CG_IGNORED_INPUTS.includes(ft)) return;
        const cat = FEED_FILLTYPE_CATEGORY[ft];
        if (CG_FARM_INPUTS.includes(ft)) { add('farm:' + ft, group, name, litres, 0); rows['farm:' + ft].fromFarm = true; return; }
        if (cat && FEED_ROUGHAGE.includes(cat) && !isCrop(ft)) { add('feed:' + cat, group, name, litres, 0); return; }
        add('ft:' + ft, group, name, litres, (p.stock && p.stock[ft]) || 0);
        if (!isCrop(ft)) rows['ft:' + ft].buyOnly = true;
    };
    productions.forEach(p => p.recipes.filter(r => r.enabled).forEach(r => r.inputs.forEach(i => {
        const litres = i.amount * r.cyclesPerMonth * FEED_PERIODS_PER_YEAR;
        // An input another production of the farm makes (flour from the mill):
        // what that one needs for it, one step back.
        const made = !isCrop(i.fillType) && (producers[i.fillType] || []).find(x => x.p !== p);
        if (made) {
            const cycles = litres / (made.amount || 1);
            made.r.inputs.forEach(j => addInput(p, j.fillType, j.amount * cycles, made.p.name));
            return;
        }
        addInput(p, i.fillType, litres);
    })));

    return Object.values(rows).map(r => {
        r.id = r.res;
        r.group = s.priority.find(g => r.consumers.some(c => c.group === g)) || r.consumers[0].group;
        r.off = !!s.goals.off[r.id];
        r.edited = s.goals.amounts[r.id] > 0;
        if (r.edited) r.need = s.goals.amounts[r.id];
        r.short = Math.max(0, r.need - r.stock);
        r.refCrop = r.buyOnly || r.fromFarm ? null : cgReferenceCrop(r.res);
        const rate = r.refCrop ? cgRateFor(r.refCrop, r.res, plan) : null;
        r.refHa = rate > 0 ? r.short / rate : null;
        return r;
    }).sort((a, b) => s.priority.indexOf(a.group) - s.priority.indexOf(b.group) || b.short - a.short);
}

// A goal of the player's own: so much of a crop (litres) or so much land (ha).
function cgAddCustomGoal(s, crop, amount, unit, group) {
    if (!crop || !(amount > 0) || !['l', 'ha'].includes(unit)) return null;
    const goal = { id: 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), crop, amount, unit, group: CG_GROUPS.includes(group) ? group : 'sale' };
    s.goals.custom.push(goal);
    return goal;
}

function cgRemoveCustomGoal(s, id) {
    const n = s.goals.custom.length;
    s.goals.custom = s.goals.custom.filter(g => g.id !== id);
    delete s.goals.off[id];
    return s.goals.custom.length < n;
}

// How many goals the proposal works for: the farm's needs that are on and
// short, and the player's own ones that are on.
function cgActiveGoalCount(farm, s, needs) {
    return (needs || cgFarmNeeds(farm, s)).filter(r => !r.off && !r.buyOnly && !r.fromFarm && r.short > 0).length
        + s.goals.custom.filter(g => !s.goals.off[g.id]).length;
}
