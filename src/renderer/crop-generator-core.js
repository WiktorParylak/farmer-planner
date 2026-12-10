// Crop generator — the logic, no DOM (the view is crop-generator.js).
// The player sets what matters (an order of priorities), how much land the
// generator may use and for when; the generator works out what the farm needs
// (goals), gives every field it may change a crop, and writes the plan.
// Its settings live in farm.cropGenerator (v: 2); settings of the old
// generator (no v) are replaced by the defaults the first time it opens.
// Loaded after rotation.js, before crop-generator.js.

const CG_VERSION = 2;
// What the land can be used for, in the default order.
const CG_GROUPS = ['animals', 'production', 'biogas', 'rotation', 'sale'];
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
        locks: {},             // field key -> the crop it keeps (the first season planned)
        manual: {}             // field key -> the crop the player picked instead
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
    [s.locks, s.manual].forEach(m => Object.keys(m).forEach(k => { if (typeof m[k] !== 'string') delete m[k]; }));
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
    if ((feedCropUses(crop) || {})[use] === 'ROUGHAGE') return rate * cutsPerYear(crop);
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

// The plan over all the seasons asked for: one proposal per season, each made
// on the crops the ones before it chose.
function cgPlan(farm, s) {
    const { first, count } = cgSeasons(farm, s);
    const now = farm.currentSeason || 1;
    const before = {};
    const out = [];
    for (let k = 0; k < count; k++) {
        const p = cgProposal(farm, s, first + k, before);
        p.rows.forEach(r => { (before[r.idx] = before[r.idx] || {})[first + k - now] = r.to; });
        out.push(p);
    }
    return out;
}

// --- Realistic Crop Rotation ---------------------------------------------------------
// The mod's name of a crop ('' = a fallow year).
const cgRcrToken = crop => crop ? cropOrderKey(crop).toUpperCase() : RCR_FALLOW;

// The crops before the crop of the season `offset` seasons from now on
// farmland d (RCR_DATA's entry), nearest first: the crops planned for the
// seasons in between (`planned`, season 1 first), this season's crop, then
// what the save has. This season: the save's own list.
function cgRcrBefore(d, cropKey, offset, planned, thisCrop) {
    if (offset <= 0) return rcrCropsBefore(d.rot, cropKey);
    const now = cgRcrToken(thisCrop);
    const saved = d.rot ? d.rot.history.slice() : [];
    if (d.rot && d.rot.active && d.rot.active !== now) saved.unshift(d.rot.active);
    return [...planned.slice().reverse().map(cgRcrToken), now, ...saved];
}

// N the crop before leaves (kg/ha), like rcrResidueNitrogen: its n1 plus n2
// of the last real crop before that one.
function cgRcrNitrogen(before) {
    const crops = RCR_DATA.config.crops;
    const prev = crops[before[0]];
    if (!prev || !(prev.n1 > 0)) return 0;
    const older = before.slice(1).find(c => c !== RCR_FALLOW);
    return (prev.n1 + (older && crops[older] ? crops[older].n2 : 0)) * RCR_N_PER_STEP;
}

// What the mod says about `crop` on a field in the season `offset` seasons
// from now: { warnings (its breaks; a soil disease the crop is open to, red,
// in the next season only), nKg (residue N, the farmlands' average), nFrom }.
function cgRcrCheck(field, crop, offset, planned, thisCrop) {
    if (!RCR_DATA || !crop) return { warnings: [], nKg: 0, nFrom: null };
    const key = cgRcrToken(crop);
    const data = rcrFieldData(field);
    const beforeOf = d => cgRcrBefore(d, key, offset, planned, thisCrop !== undefined ? thisCrop : field.crop);
    const warnings = rcrRotationWarnings(field, crop, beforeOf);
    const info = RCR_DATA.config.crops[key];
    if (info && offset <= 1) data.forEach(d => {
        const seen = rcrVisibleDisease(RCR_DATA.config, d.disease);
        const groups = [...new Set([...seen.infections, ...seen.reservoir].map(x => x.name))];
        groups.filter(g => info.diseases.includes(g) && (RCR_DATA.config.groups[g] || {}).relevant).forEach(g => {
            const text = t('cgRcrDisease').replace('{disease}', rcrDiseaseName(g)).replace('{crop}', translateCropName(crop))
                + (data.length > 1 ? t('rcrWarnField').replace('{id}', d.id) : '');
            if (!warnings.some(w => w.text === text)) warnings.push({ level: 'red', text, short: text, disease: g });
        });
    });
    const n = data.map(d => ({ kg: cgRcrNitrogen(beforeOf(d)), from: beforeOf(d)[0] }));
    const nKg = n.length ? Math.round(n.reduce((sum, x) => sum + x.kg, 0) / n.length) : 0;
    return { warnings, nKg, nFrom: nKg ? (n.find(x => x.kg) || {}).from : null };
}

// --- The proposal ------------------------------------------------------------------
// The crop a field's cycle gives it `offset` seasons from now ('' = fallow, null = no cycle).
function cgCycleCrop(info, offset) {
    if (!info) return null;
    return (offset > 0 ? rotationSlotAt(info.rot, info.index + offset) : info.slot).crop || '';
}

// What is planned on a field already for the season `offset` seasons from now:
// this season's crop, the next season's crop, a later step, else its cycle.
function cgPlannedCrop(farm, field, offset) {
    if (offset <= 0) return field.crop || '';
    const e = offset === 1 ? field.nextCrop : (field.planAhead || []).find(p => planAheadStep(p, farm.currentSeason || 1) === offset);
    if (e) return e.crop || '';
    const c = cgCycleCrop(fieldRotationInfo(farm, field), offset);
    return c === null ? '' : c;
}

// The goals the land is shared out for, one list in the order of the player's
// priorities: the farm's needs that are on (not bought, not made by the farm)
// and the player's own goals. { id, group, unit 'l'|'ha', res, crop (own goal),
// need, stock, fixed (given by fields the generator doesn't change), planned }.
function cgGoalList(farm, s, later) {
    const goals = cgFarmNeeds(farm, s)
        .filter(r => !r.off && !r.buyOnly && !r.fromFarm)
        .map(r => ({ id: r.id, group: r.group, unit: 'l', res: r.res, crop: null, need: r.need, stock: later ? 0 : r.stock, fixed: 0, planned: 0 }));
    s.goals.custom.filter(g => !s.goals.off[g.id]).forEach(g => goals.push({
        id: g.id, group: g.group, unit: g.unit, res: g.unit === 'l' ? 'crop:' + g.crop : null, crop: g.crop, need: g.amount, stock: 0, fixed: 0, planned: 0, custom: true
    }));
    return goals;
}

const cgLeft = g => g.need - g.stock - g.fixed - g.planned;
// Below this a goal counts as covered (litres, or hectares for a goal in ha).
const cgEnough = g => g.unit === 'ha' ? 0.01 : 1;

// The proposal for one season (`season`, from farm.currentSeason on). `before`:
// { fieldIdx: { offset: crop } } — the crops the generator chose for the seasons
// before this one (offset 0 = this season), for a plan over several seasons. Returns { season, offset, rows, goals, usedHa, limitHa,
// byCrop, revenue, problems }. Rows: one per field of cgFields, with `reason`:
//   off / growing / hand / leaseEnd / locked / manual / perennial — not the generator's choice;
//   need (for goal `goal`) / cycle / keep / margin / fallow (no crop keeps the rules) / outside (over the land limit).
// Moisture and the field's state from Link describe the field now, not in a
// later season, so yields here count the soil only.
function cgProposal(farm, s, season, before) {
    const now = farm.currentSeason || 1;
    const offset = season - now;
    const prior = before || {};
    const rates = getSupplyRates();
    const plan = getFeedPlan(farm);
    const market = getFarmMarket(farm);
    const history = loadSeasonHistory(farm, now);
    const grassLimit = grasslandSeasonLimit(farm);
    const pool = genCropPool(s);
    const list = cgFields(farm, s);
    const land = cgLand(farm, s, list);
    const first = cgSeasons(farm, s).first;
    const goals = cgGoalList(farm, s, season > first);
    const byId = {};
    goals.forEach(g => { byId[g.id] = g; });

    // The fields, and what each one does without the generator.
    const fields = list.map(x => {
        const f = farm.fields[x.idx];
        const info = fieldRotationInfo(farm, f);
        const chosen = prior[x.idx] || {};
        // The crop of the season `i` seasons from now: chosen before, else the plan.
        const cropAt = i => chosen[i] !== undefined ? chosen[i] : (i === 0 ? f.crop || '' : cgPlannedCrop(farm, f, i));
        const current = cgPlannedCrop(farm, f, offset);
        const prevCrop = offset === 0 ? '' : cropAt(offset - 1);
        // Seasons after the first: a hand plan and the end of a lease, season by season.
        let state = x.state;
        if (season > first && state !== 'off') {
            if (cgHandPlanCrop(farm, f, season) !== null) state = 'hand';
            else if (x.leaseUntil !== null && season > x.leaseUntil) state = 'leaseEnd';
            else state = 'on';
        }
        let status = state === 'on' ? 'free' : state, keep = current;
        if (state === 'growing') keep = f.crop || '';
        else if (state === 'hand') keep = cgHandPlanCrop(farm, f, season);
        else if (state === 'leaseEnd') keep = '';
        // Picked or locked by the player: for the first season planned.
        else if (s.manual[x.key] !== undefined && season === first) { status = 'manual'; keep = s.manual[x.key]; }
        else if (s.locks[x.key] !== undefined && season === first) { status = 'locked'; keep = s.locks[x.key]; }
        else if (offset > 0 && isPerennialCrop(prevCrop) && !s.excluded.includes(prevCrop)) {
            // Grassland stays on until its limit, counting the seasons planned before this one.
            let run = 0, i = offset - 1;
            for (; i >= 1 && cropOrderKey(cropAt(i)) === cropOrderKey(prevCrop); i--) run++;
            if (i === 0 && cropOrderKey(cropAt(0)) === cropOrderKey(prevCrop)) run += grasslandSeasonCount(f, history, now);
            // Marked to plough up this season (grassland window): it doesn't carry on.
            const ploughed = i === 0 && f.grass && f.grass.plough && cropOrderKey(f.grass.crop) === cropOrderKey(prevCrop);
            if (run < grassLimit && !ploughed) { status = 'perennial'; keep = prevCrop; }
        }
        return { ...x, state, f, info, cropAt, current: current || '', status, keep: keep || '' };
    });

    // Per field and crop: rotation warnings, sowing month, yields.
    const memo = {}, timelines = {};
    const cell = (x, crop) => {
        const k = x.idx + '|' + crop;
        if (memo[k]) return memo[k];
        const base = timelines[x.idx] || (timelines[x.idx] = rotationTimeline(farm, x.f, history, 3, 0));
        const seq = base.map(e => ({ ...e, crops: e.crops.slice() }));
        let from = seq.findIndex(e => e.current);
        if (offset === 0) seq[from].crops = [crop];
        else {
            const here = x.cropAt(0);
            seq[from].crops = here ? [here] : [];
            for (let i = 1; i < offset; i++) {
                const c = x.cropAt(i);
                seq.push({ season: now + i, crops: c ? [c] : [] });
            }
            seq.push({ season, crops: [crop] });
            from += offset;
        }
        const warnings = rotationSequenceWarnings(seq, from, grassLimit);
        const planned = [];
        for (let i = 1; i < offset; i++) planned.push(x.cropAt(i));
        const rcr = cgRcrCheck(x.f, crop, offset, planned, x.cropAt(0));
        warnings.push(...rcr.warnings);
        const sow = offset === 0
            ? (cropOrderKey(crop) === cropOrderKey(x.f.crop) && x.f.sowingMonth && cgSowThisSeason(crop, farm.month) ? x.f.sowingMonth : cgSowThisSeason(crop, farm.month))
            : rotationDefaultSowMonth(crop) || null;
        return (memo[k] = { warnings, red: warnings.some(w => w.level === 'red'), sow, perHa: {}, nKg: rcr.nKg, nFrom: rcr.nFrom });
    };
    // Litres per hectare of `res` from `crop` on this field (null: it doesn't give it).
    const perHa = (x, crop, res) => {
        const c = cell(x, crop);
        if (!(res in c.perHa)) {
            const rate = res.startsWith('crop:') ? (cropOrderKey(res.slice(5)) === cropOrderKey(crop) ? getCropYieldRate(crop) : null) : cgRateFor(crop, res, plan);
            c.perHa[res] = rate === null || rate === undefined ? null : fieldExpectedYield(x.f, x.idx, crop, rates, null, rate).perHa;
        }
        return c.perHa[res];
    };
    // How much of goal g a field gives with `crop` (0: nothing).
    const amount = (x, crop, g) => {
        if (g.unit === 'ha') return cropOrderKey(crop) === cropOrderKey(g.crop) ? x.area : 0;
        const ph = perHa(x, crop, g.res);
        return ph > 0 ? ph * x.area : 0;
    };
    const usable = (x, crop) => {
        const c = cell(x, crop);
        return !!c.sow && !(s.rules.avoidRed && c.red);
    };
    const marginOf = (x, crop) => {
        const c = cell(x, crop);
        if ('margin' in c) return c.margin;
        const ft = genCropFillType(market, crop);
        const row = market && ft ? market.prices[ft] : null;
        const vals = row ? row.filter(v => v !== null) : [];
        const price = vals.length ? vals.reduce((n, v) => n + v, 0) / vals.length : null;
        const y = fieldExpectedYield(x.f, x.idx, crop, rates, null).perHa;
        c.income = price !== null && y !== null ? price * y / 1000 : null;
        const cost = fieldInputCostPerHa(farm, x.f, x.idx, crop, rates, market, null);
        let total = cost.total;
        // A later season: the N the crops planned before leave, not the save's.
        if (offset > 0 && RCR_DATA && cost.perKgN !== null) {
            const mineral = Math.max(0, cost.mineralKg + cost.legumeKg - c.nKg);
            total += (mineral - cost.mineralKg) * cost.perKgN;
        }
        c.margin = c.income !== null ? c.income - total : null;
        return c.margin;
    };

    // What a field's harvest counts for. Its crop goes to one goal only (grass
    // is hay, silage or grass, wheat is feed or the mill's) — the one `main`,
    // else the one with the most still to cover; the straw of a cereal counts
    // on top. `key`: 'fixed' for fields the generator doesn't change, 'planned'.
    const isStraw = g => g.res === 'feed:STRAW';
    const count = (x, crop, key, main) => {
        if (!crop) return;
        let to = main && !isStraw(main) ? main : null;
        if (!to) goals.forEach(g => {
            if (isStraw(g) || !(amount(x, crop, g) > 0)) return;
            if (!to || cgLeft(g) > cgLeft(to)) to = g;
        });
        goals.forEach(g => {
            if (g !== to && !isStraw(g)) return;
            const a = amount(x, crop, g);
            if (a > 0) g[key] += a;
        });
    };
    fields.filter(x => x.status !== 'free').forEach(x => count(x, x.keep, 'fixed'));

    // The land the generator plans, and the hectares of each crop it gave.
    const assigned = {};
    const byCrop = {};
    let usedHa = 0;
    // The player's own picks and locks take their land first.
    fields.filter(x => x.status === 'manual' || x.status === 'locked').forEach(x => {
        usedHa += x.area;
        if (x.keep) byCrop[x.keep] = (byCrop[x.keep] || 0) + x.area;
    });
    const shareHa = s.rules.maxSharePct / 100 * land.limitHa;
    // Why a crop can't go on a field now: 'limit' (land), 'cropLimit', 'share', or null.
    const blockedBy = (x, crop) => {
        if (usedHa + x.area > land.limitHa + 1e-6) return 'limit';
        const had = byCrop[crop] || 0;
        if (s.cropLimits[crop] > 0 && had + x.area > s.cropLimits[crop] + 1e-6) return 'cropLimit';
        // The first field of a crop always may: one big field alone can be over the share.
        if (had > 0 && had + x.area > shareHa + 1e-6) return 'share';
        return null;
    };
    const take = (x, crop, reason, goal, got) => {
        assigned[x.idx] = { crop, reason, goal: goal ? goal.id : null, got: got || 0 };
        usedHa += x.area;
        if (crop) byCrop[crop] = (byCrop[crop] || 0) + x.area;
        count(x, crop, 'planned', goal);
    };

    // A goal takes whole fields until it is covered. When one field covers what
    // is left, the smallest that does (the least over the need); else the one
    // that gives the most. Fewer rotation warnings first.
    const cover = g => {
        const crops = g.crop ? pool.filter(c => cropOrderKey(c) === cropOrderKey(g.crop)) : pool.filter(c => (g.res.startsWith('feed:') || g.res.startsWith('ft:')) && cgRateFor(c, g.res, plan) !== null);
        if (!crops.length) { g.blocked = 'nocrop'; return; }
        for (let guard = 0; guard < 400 && cgLeft(g) > cgEnough(g); guard++) {
            const left = cgLeft(g);
            const why = {};
            let best = null;
            fields.forEach(x => {
                if (x.status !== 'free' || assigned[x.idx]) return;
                crops.forEach(crop => {
                    if (!usable(x, crop)) return;
                    const got = amount(x, crop, g);
                    if (!(got > 0)) return;
                    const b = blockedBy(x, crop);
                    if (b) { why[b] = true; return; }
                    const o = { x, crop, got, full: got >= left - cgEnough(g), warn: cell(x, crop).warnings.length };
                    if (!best || (o.full !== best.full ? o.full
                        : o.warn !== best.warn ? o.warn < best.warn
                        : o.full ? o.got < best.got : o.got > best.got)) best = o;
                });
            });
            if (!best) { g.blocked = why.limit ? 'limit' : why.cropLimit ? 'cropLimit' : why.share ? 'share' : 'fields'; break; }
            take(best.x, best.crop, 'need', g, best.got);
            // The field that covered it: how much over the need it gives.
            if (cgLeft(g) < 0) assigned[best.x.idx].over = -cgLeft(g);
        }
    };

    s.priority.forEach(group => {
        if (group === 'rotation') {
            // Fields with a cycle take its step.
            fields.forEach(x => {
                if (x.status !== 'free' || assigned[x.idx] || !x.info) return;
                const crop = cgCycleCrop(x.info, offset);
                if (crop === null || (crop && (!usable(x, crop) || s.excluded.includes(crop)))) return;
                if (usedHa + x.area > land.limitHa + 1e-6) return;
                take(x, crop, 'cycle');
            });
        }
        goals.filter(g => g.group === group).sort((a, b) => cgLeft(b) - cgLeft(a)).forEach(cover);
    });

    // The land left: what is planned already when it has no warnings, else the best margin.
    fields.filter(x => x.status === 'free' && !assigned[x.idx]).sort((a, b) => b.area - a.area).forEach(x => {
        if (usedHa + x.area > land.limitHa + 1e-6) { assigned[x.idx] = { crop: x.current, reason: 'outside' }; count(x, x.current, 'fixed'); return; }
        if (x.current && pool.includes(x.current) && usable(x, x.current) && !cell(x, x.current).warnings.length) { take(x, x.current, 'keep'); return; }
        let best = null;
        pool.forEach(crop => {
            if (!usable(x, crop) || isPerennialCrop(crop) || blockedBy(x, crop)) return;
            const m = marginOf(x, crop);
            if (m === null) return;
            // A crop without rotation warnings always beats one with them.
            const score = m - 1e7 * cell(x, crop).warnings.length;
            if (!best || score > best.score) best = { crop, score };
        });
        if (best) take(x, best.crop, 'margin');
        // Nothing with a price fits: what is planned when it keeps the rules, else fallow.
        else if (x.current && pool.includes(x.current) && usable(x, x.current) && !blockedBy(x, x.current)) take(x, x.current, 'keep');
        else take(x, '', 'fallow');
    });

    // Up to three other crops for a field: for its goal first, else by margin.
    const alternatives = (x, a) => {
        const out = [];
        const seen = new Set([cropOrderKey(a.crop || '')]);
        const g = a.goal && byId[a.goal];
        if (g) {
            pool.filter(c => !seen.has(cropOrderKey(c)) && usable(x, c) && amount(x, c, g) > 0)
                .map(c => ({ crop: c, goal: g.id, got: amount(x, c, g) }))
                .sort((p, q) => q.got - p.got).slice(0, 3)
                .forEach(o => { seen.add(cropOrderKey(o.crop)); out.push(o); });
        }
        pool.filter(c => !seen.has(cropOrderKey(c)) && usable(x, c) && !isPerennialCrop(c))
            .map(c => ({ crop: c, margin: marginOf(x, c) })).filter(o => o.margin !== null)
            .sort((p, q) => q.margin - p.margin).slice(0, Math.max(0, 3 - out.length))
            .forEach(o => out.push(o));
        return out;
    };

    let revenue = 0;
    const rows = fields.map(x => {
        const a = x.status === 'free' ? assigned[x.idx] : null;
        const mine = x.status === 'manual' || x.status === 'locked' ? { crop: x.keep } : null;
        const to = a ? a.crop || '' : x.keep;
        const c = to ? cell(x, to) : { warnings: [], sow: '' };
        const reason = a ? a.reason : x.status;
        const g = a && a.goal ? byId[a.goal] : null;
        const margin = to && x.status !== 'leaseEnd' ? marginOf(x, to) : null;
        if (reason === 'margin' || reason === 'keep') revenue += (c.income || 0) * x.area;
        return {
            idx: x.idx, key: x.key, label: x.label, number: x.number, area: x.area, state: x.state, reason,
            goal: g ? g.id : null, from: x.f.crop || '', planned: x.current, to, sow: to ? c.sow || '' : '',
            got: a ? a.got : 0, overHa: a && a.over > 0 ? a.over / a.got * x.area : 0,
            margin, warnings: to ? c.warnings : [], nKg: to ? c.nKg || 0 : 0, nFrom: to ? c.nFrom || null : null,
            changed: ['need', 'cycle', 'keep', 'margin', 'fallow', 'manual', 'locked'].includes(reason) && cropOrderKey(to) !== cropOrderKey(x.current),
            alts: (a && reason !== 'outside') || mine ? alternatives(x, a || mine) : []
        };
    });

    const problems = [];
    goals.forEach(g => {
        const left = cgLeft(g);
        if (left <= cgEnough(g)) return;
        problems.push({ kind: g.blocked || 'fields', goal: g.id, left, crop: g.blocked === 'nocrop' && !g.crop ? AVAILABLE_CROPS.find(c => s.excluded.includes(c) && cgRateFor(c, g.res, plan) !== null) || null : g.crop });
    });
    rows.filter(r => r.reason === 'fallow' && r.changed).forEach(r => problems.push({ kind: 'fallow', field: r.key }));
    rows.filter(r => r.changed && r.warnings.some(w => w.level === 'red')).forEach(r => problems.push({ kind: 'red', field: r.key, text: r.warnings.find(w => w.level === 'red').text }));

    return { season, offset, rows, goals, usedHa, limitHa: land.limitHa, byCrop, revenue, problems };
}

// --- Applying and undoing -------------------------------------------------------------
// What a field keeps for "undo": its crop this season and its plan ahead.
const CG_UNDO_PROPS = ['crop', 'sowingMonth', 'state', 'catchCrop', 'catchSowingMonth', 'tillage', 'nextCrop', 'planAhead'];
const cgClone = v => (v === undefined ? null : JSON.parse(JSON.stringify(v)));

// What applying the plan changes, season by season: [{ p, rows }] (only seasons with changes).
function cgChanges(plans) {
    return plans.map(p => ({ p, rows: p.rows.filter(r => r.changed) })).filter(c => c.rows.length);
}

// What the feed planner should use a field's crop for ('sale', 'silage'…), or
// null to leave it as it is: the goal it was planned for decides.
function cgFeedUse(p, r) {
    const g = r.goal && p.goals.find(x => x.id === r.goal);
    if (!g || !r.to) return null;
    if (g.res === 'feed:STRAW') return 'straw';
    if (g.res && g.res.startsWith('feed:')) return cgUseFor(r.to, g.res.slice(5));
    return 'sale';
}

function cgSetFeedUse(feedPlan, field, p, r, keepSet) {
    const key = fertPlanSoilKey(field, r.idx) + '::' + r.to;
    const use = cgFeedUse(p, r);
    if (use && use !== 'straw' && (!keepSet || !feedPlan.fieldUse[key])) feedPlan.fieldUse[key] = use;
    // The straw of a cereal goes to the barns when the farm needs straw.
    if (use === 'straw' || (cropStrawRate(r.to) !== null && p.goals.some(g => g.res === 'feed:STRAW'))) feedPlan.strawFields[key] = true;
}

// Writes the plan's changes into the farm (this season's crop, the next
// season's crop, later steps) and the feed planner's uses, with a backup of the
// fields and an undo for this season. Returns how many fields changed.
function cgApply(farm, plans) {
    const now = farm.currentSeason || 1;
    const changes = cgChanges(plans);
    if (!changes.length) return 0;
    writeFieldsBackup(farm, JSON.parse(JSON.stringify(farm.fields || [])), 'generator');
    const feedPlan = getFeedPlan(farm);
    const undo = { at: new Date().toISOString(), season: now, fields: [], fieldUse: cgClone(feedPlan.fieldUse || {}), strawFields: cgClone(feedPlan.strawFields || {}) };
    const seen = new Set();
    changes.forEach((c, i) => c.rows.forEach(r => {
        const field = farm.fields[r.idx];
        if (!field) return;
        if (!seen.has(r.idx)) {
            seen.add(r.idx);
            const before = {};
            CG_UNDO_PROPS.forEach(k => { before[k] = cgClone(field[k]); });
            undo.fields.push({ idx: r.idx, number: field.number, before });
        }
        if (c.p.offset === 0) {
            applyRotationSlot(field, { crop: r.to, catchCrop: '', sowingMonth: r.sow || '', generated: true });
            if (r.sow) field.sowingMonth = r.sow;
        } else {
            const plan = fieldPlanEntries(farm, field);
            plan[c.p.offset] = { crop: r.to, sowingMonth: r.sow || '' };
            writeFieldPlanEntries(field, plan, !!fieldRotationInfo(farm, field));
        }
        // The nearest season decides what the feed planner uses the field and crop for.
        cgSetFeedUse(feedPlan, field, c.p, r, i > 0);
    }));
    const { tmr, ...rest } = feedPlan;
    farm.feedPlan = { ...rest, tmrShares: tmr };
    const s = getCropGenSettings(farm);
    s.undo = undo;
    s.manual = {};
    s.locks = {};
    return seen.size;
}

// The undo of the last apply, while it is still this season's (a new season
// clears it: it would put last season's crops back).
function cgUndoInfo(farm) {
    const undo = farm && farm.cropGenerator && farm.cropGenerator.undo;
    if (!undo || !Array.isArray(undo.fields)) return null;
    if (undo.season != null && undo.season !== (farm.currentSeason || 1)) return null;
    return undo;
}

// Puts the fields back as they were. Crops set by hand on the timeline since
// then stay, a fallow year in place of a generator's crop before them.
function cgUndo(farm) {
    const undo = cgUndoInfo(farm);
    if (!undo) return false;
    undo.fields.forEach(u => {
        const field = farm.fields[u.idx];
        if (!field || String(field.number) !== String(u.number)) return;
        const manual = fieldPlanEntries(farm, field).map(e => (e && e.manual ? e : null));
        CG_UNDO_PROPS.forEach(k => {
            if (u.before[k] === null) delete field[k];
            else field[k] = cgClone(u.before[k]);
        });
        if (manual.some(Boolean)) {
            const plan = fieldPlanEntries(farm, field);
            manual.forEach((e, k) => { if (e) plan[k] = e; });
            writeFieldPlanEntries(field, plan, !!fieldRotationInfo(farm, field));
        }
    });
    const feedPlan = getFeedPlan(farm);
    feedPlan.fieldUse = undo.fieldUse || {};
    feedPlan.strawFields = undo.strawFields || {};
    const { tmr, ...rest } = feedPlan;
    farm.feedPlan = { ...rest, tmrShares: tmr };
    delete farm.cropGenerator.undo;
    return true;
}
