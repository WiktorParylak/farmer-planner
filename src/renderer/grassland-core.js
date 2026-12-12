// Grassland logic without the DOM, shared by the app (renderer.js reads a
// map's crop files) and tools/generate-default-agronomy.js (the base game's).
//
// What the game treats as grassland: a fruit type that grows back after it is
// cut (<foliageState regrowthStart="true">) and leaves a windrow that isn't
// straw (grass_windrow, alfalfa_windrow…). Sugarcane and poplar grow back too,
// but leave no windrow, so they are not grassland.
//
// When it can be cut comes from its <growth><seasonal> table: a field takes
// one step by a period's rules as that period ends, so a step shows from the
// next period on (the same rule as the crop calendar in parseCropGrowthXml).

const GRASS_PERIOD_TO_MONTH = ["MARCH", "APRIL", "MAY", "JUNE", "JULY", "AUGUST", "SEPTEMBER", "OCTOBER", "NOVEMBER", "DECEMBER", "JANUARY", "FEBRUARY"];
const GRASS_MONTHS = ["JANUARY", "FEBRUARY", "MARCH", "APRIL", "MAY", "JUNE", "JULY", "AUGUST", "SEPTEMBER", "OCTOBER", "NOVEMBER", "DECEMBER"];

// regrows: the file has a regrowthStart state; windrowFillType: <windrow fillType>.
function isGrasslandFruit(regrows, windrowFillType) {
    return !!regrows && !!windrowFillType && !/straw/i.test(windrowFillType);
}

// states: [{ name, ready, yieldScale, cut }] in file order; periods: 12 slots
// (EARLY_SPRING first) of [{ from, to }]; initialState: <seasonal initialState>.
// -> { cutMonths: [month], regrowAfter: { cutMonth: readyMonth } } or null.
// A cut is planned when the field is fully grown: the state named
// harvestReady, else a ready state at full yield, else the last ready one.
function grassCutSchedule(states, periods, initialState) {
    const ready = states.filter(s => s.ready);
    if (!ready.length) return null;
    const full = ready.find(s => s.name === 'harvestReady') || ready.find(s => !(s.yieldScale < 1)) || ready[ready.length - 1];
    const cut = states.find(s => s.cut);
    if (!full || !cut) return null;
    const step = (state, p) => {
        const rule = (periods[p] || []).find(u => u.from === state);
        return rule ? rule.to : state;
    };

    // A cut in each month: the first month it is fully grown again (none in a
    // year → no entry).
    const regrowAfter = {};
    for (let p = 0; p < 12; p++) {
        let state = cut.name;
        for (let n = 0; n < 12; n++) {
            state = step(state, (p + n) % 12);
            if (state === full.name) { regrowAfter[GRASS_PERIOD_TO_MONTH[p]] = GRASS_PERIOD_TO_MONTH[(p + n + 1) % 12]; break; }
        }
    }

    // A year of cuts: an established field cut every time it is fully grown,
    // from January with the file's initial state; the third year is kept, by
    // then the start doesn't matter.
    let state = initialState || full.name;
    let p = 10;   // JANUARY
    const cuts = [];
    for (let n = 0; n < 36; n++) {
        if (state === full.name) {
            if (n >= 24) cuts.push(GRASS_PERIOD_TO_MONTH[p]);
            state = cut.name;
        }
        state = step(state, p);
        p = (p + 1) % 12;
    }
    if (!cuts.length) return null;
    cuts.sort((a, b) => GRASS_MONTHS.indexOf(a) - GRASS_MONTHS.indexOf(b));
    return { cutMonths: cuts, regrowAfter };
}

// --- A grassland field's season ---------------------------------------------
// field.grass = { crop, sownSeason, start, use, useByCut, plough, cuts, prep }:
//   start     month the season's cuts count from (set at sowing / New Season)
//   use       what a cut is for unless useByCut says otherwise: grass|hay|silage|sale
//   useByCut  { [cut number]: use } for single cuts (1 = the season's first)
//   plough    plough up at the end of this season instead of carrying on
//   cuts      cuts MADE: [{ month, use, from: 'game'|'user', prep }]
//   prep      work done for the next cut: { fert, lime, roll }
//   skip      months of cuts to come the player removed: [month]
//   extra     months of cuts to come the player added: [month]
// Cuts still to come are never stored: grassScheduleFrom works them out from
// the last cut made, so a cut made earlier or later moves the rest along; skip
// and extra change only the months they name.

const GRASS_USES = ['grass', 'hay', 'silage', 'sale'];
const GRASS_USE_CATEGORY = { grass: 'GRASS', hay: 'HAY', silage: 'SILAGE' };

function grassMonthIdx(m) {
    return GRASS_MONTHS.indexOf(String(m || '').toUpperCase());
}

// info: { cutMonths, regrowAfter }; grass: field.grass; now: the farm's month
// (null = keep cuts planned in past months).
// -> [{ n, month, done, from, use, prep }] in season order, made cuts first.
// A cut planned in a month already past that wasn't made is dropped; the ones
// after it still follow from it.
function grassScheduleFrom(info, grass, now) {
    const g = grass || {};
    const start = grassMonthIdx(g.start) >= 0 ? grassMonthIdx(g.start) : 0;
    const rel = m => (grassMonthIdx(m) - start + 12) % 12;
    const cutMonths = ((info && info.cutMonths) || []).filter(m => grassMonthIdx(m) >= 0).slice().sort((a, b) => rel(a) - rel(b));
    const regrow = (info && info.regrowAfter) || {};
    const made = (g.cuts || []).filter(c => grassMonthIdx(c.month) >= 0).slice().sort((a, b) => rel(a.month) - rel(b.month));
    const nowRel = grassMonthIdx(now) >= 0 ? rel(now) : -1;

    // Ready again after a cut in month m: the crop file's regrowth, else the
    // next month it is fully grown; nothing past the season's end.
    const after = m => {
        const r = regrow[String(m).toUpperCase()];
        const next = r ? r : cutMonths.find(c => rel(c) > rel(m));
        return next && rel(next) > rel(m) ? String(next).toUpperCase() : null;
    };
    const planned = [];
    let m = made.length ? after(made[made.length - 1].month) : cutMonths[0] || null;
    for (let guard = 0; m && guard < 12; guard++) {
        if (nowRel < 0 || rel(m) >= nowRel) planned.push(m);
        m = after(m);
    }
    // The player's own: removed months out, added ones in (after the last cut
    // made, not in months gone by).
    const up = x => String(x).toUpperCase();
    const skip = new Set((g.skip || []).map(up));
    const lastRel = made.length ? rel(made[made.length - 1].month) : -1;
    const ownPlanned = planned.filter(x => !skip.has(x));
    (g.extra || []).map(up).forEach(x => {
        if (grassMonthIdx(x) < 0 || rel(x) <= lastRel || (nowRel >= 0 && rel(x) < nowRel) || ownPlanned.includes(x)) return;
        ownPlanned.push(x);
    });
    ownPlanned.sort((a, b) => rel(a) - rel(b));

    const useOf = n => (g.useByCut && GRASS_USES.includes(g.useByCut[n]) ? g.useByCut[n] : GRASS_USES.includes(g.use) ? g.use : 'hay');
    const out = made.map((c, i) => ({ n: i + 1, month: String(c.month).toUpperCase(), done: true, from: c.from || 'user', use: GRASS_USES.includes(c.use) ? c.use : useOf(i + 1), prep: c.prep || {} }));
    ownPlanned.forEach(month => {
        const n = out.length + 1;
        out.push({ n, month, done: false, from: null, use: useOf(n), prep: n === made.length + 1 ? (g.prep || {}) : {} });
    });
    return out;
}

// A cut to come in `month` added (on) or removed (!on). grass.skip and
// grass.extra keep only what differs from the worked-out plan. Changes grass.
function grassSetPlanned(info, grass, month, on) {
    const m = String(month || '').toUpperCase();
    if (grassMonthIdx(m) < 0) return false;
    const auto = grassScheduleFrom(info, { ...grass, skip: [], extra: [] }, null).filter(c => !c.done).map(c => c.month);
    grass.skip = (grass.skip || []).filter(x => String(x).toUpperCase() !== m);
    grass.extra = (grass.extra || []).filter(x => String(x).toUpperCase() !== m);
    if (on && !auto.includes(m)) grass.extra.push(m);
    if (!on && auto.includes(m)) grass.skip.push(m);
    return true;
}

// Litres a season of cuts gives, by feed category: { GRASS, HAY, SILAGE, sale, total }.
function grassYield(schedule, perCut) {
    const out = { GRASS: 0, HAY: 0, SILAGE: 0, sale: 0, total: 0 };
    const l = perCut > 0 ? perCut : 0;
    (schedule || []).forEach(c => {
        const cat = GRASS_USE_CATEGORY[c.use];
        if (cat) out[cat] += l; else out.sale += l;
        out.total += l;
    });
    return out;
}

// An old field's cut plan (field.cuts with auto / harvested / game checks,
// cutsCrop, cutsTouched) as field.grass. Cuts made keep their month, use and
// checks; the plan's uses carry on per cut number; the checks of the first
// cut not made become the work done for the next cut. Changes field.
function migrateFieldCuts(field, { sownSeason = null, start = null } = {}) {
    const old = Array.isArray(field.cuts) ? field.cuts : [];
    const crop = field.cutsCrop || field.crop || '';
    delete field.cuts;
    delete field.cutsCrop;
    delete field.cutsTouched;
    if (!old.length) return field;
    const uses = old.map(c => c.use).filter(u => GRASS_USES.includes(u));
    const count = {};
    uses.forEach(u => { count[u] = (count[u] || 0) + 1; });
    const use = Object.keys(count).sort((a, b) => count[b] - count[a])[0] || 'hay';
    const useByCut = {};
    old.forEach((c, i) => { if (GRASS_USES.includes(c.use) && c.use !== use) useByCut[i + 1] = c.use; });
    const prepOf = c => ({ fert: !!c.fertilized, lime: !!c.limed, roll: !!c.rolled });
    const made = old.filter(c => c.harvested && grassMonthIdx(c.month) >= 0)
        .map(c => ({ month: String(c.month).toUpperCase(), use: GRASS_USES.includes(c.use) ? c.use : use, from: c.game && c.game.harvested ? 'game' : 'user', prep: prepOf(c) }));
    const next = old.find(c => !c.harvested);
    // The old plan ran January to December.
    const months = old.map(c => grassMonthIdx(c.month)).filter(i => i >= 0);
    const firstMonth = months.length ? GRASS_MONTHS[Math.min(...months)] : null;
    field.grass = {
        crop, sownSeason, start: start || firstMonth || 'JANUARY', use, useByCut, plough: false,
        cuts: made, prep: next ? prepOf(next) : {}
    };
    return field;
}

module.exports = {
    isGrasslandFruit, grassCutSchedule, grassScheduleFrom, grassSetPlanned, grassYield, migrateFieldCuts,
    GRASS_PERIOD_TO_MONTH, GRASS_MONTHS, GRASS_USES, GRASS_USE_CATEGORY
};
