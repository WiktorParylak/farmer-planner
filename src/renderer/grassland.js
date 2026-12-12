// Grassland (meadows, grass, alfalfa, clover…): which crops are grassland, a
// field's grassland state and its season of cuts. Everything else in the app
// asks here. The pure logic is in grassland-core.js (grassCore), the window in
// grassland-view.js. Loaded before renderer.js: constants and functions only.

// Grassland by name, only for a crop the game, the crop files and the farm say nothing about.
const GRASS_FALLBACK_CROPS = ['Grass', 'Meadow', 'Alfalfa', 'Clover', 'Teffgrass', 'Fieldgrass'];
const GRASS_FALLBACK_PERENNIAL = ['Grass', 'Meadow', 'Alfalfa', 'Clover'];
// Cut months of grassland whose crop file wasn't read (the base game's grass).
const GRASS_DEFAULT_MONTHS = ['APRIL', 'JULY', 'OCTOBER'];
// The farm's own say per crop (farm.grasslandOverrides: cropOrderKey -> true|false),
// set when the farm opens (loadFarmConfigs) and in its settings.
let GRASSLAND_OVERRIDES = {};

// -> { grass, perennial, cutMonths, regrowAfter, source }. In this order:
// the farm's own setting, the running game's crop list (Farmer Planner Link),
// the crop files (map, else base game), the names above. Grassland grows back
// after a cut and leaves a windrow that isn't straw (grassland-core.js);
// perennial = it doesn't die off, so it carries on into the next season.
// ignoreFarm: what the game and files say, without the farm's own setting.
function grasslandInfo(crop, ignoreFarm) {
    const key = cropOrderKey(crop || '');
    const none = source => ({ grass: false, perennial: false, cutMonths: [], regrowAfter: {}, source });
    if (!key) return none(null);
    const file = cropFileRead(crop);
    const live = LIVE_CROP_STATES[key];
    const override = ignoreFarm ? undefined : GRASSLAND_OVERRIDES[key];
    let grass, source;
    if (typeof override === 'boolean') { grass = override; source = 'farm'; }
    else if (live) { grass = !!(live.regrows && live.windrow && live.windrow !== 'STRAW'); source = 'game'; }
    else if (file) { grass = !!file.cutCrop; source = 'file'; }
    else { grass = GRASS_FALLBACK_CROPS.some(c => cropOrderKey(c) === key); source = 'name'; }
    if (!grass) return none(source);
    const perennial = file ? !(file.witheredStates && file.witheredStates.length)
        : source === 'name' ? GRASS_FALLBACK_PERENNIAL.some(c => cropOrderKey(c) === key) : true;
    // When it can be cut: its own file, else the base game's grass.
    const timing = (file && Array.isArray(file.cutMonths) && file.cutMonths.length) ? file : cropFileRead('Grass');
    const cutMonths = timing && Array.isArray(timing.cutMonths) && timing.cutMonths.length ? timing.cutMonths : GRASS_DEFAULT_MONTHS;
    return { grass: true, perennial, cutMonths, regrowAfter: (timing && timing.regrowAfter) || {}, source };
}

// Shorthands the rest of the app uses.
function isCutCrop(crop) { return grasslandInfo(crop).grass; }
function isPerennialCrop(crop) { return grasslandInfo(crop).perennial; }
function cropCutMonths(crop) { return grasslandInfo(crop).cutMonths; }
function cutsPerYear(crop) { return cropCutMonths(crop).length || GRASS_DEFAULT_MONTHS.length; }

// --- Age -----------------------------------------------------------------------
// Farm setting: after how many seasons grassland should be ploughed up (default 4).
const GRASSLAND_SEASONS_DEFAULT = 4;
function grasslandSeasonLimit(farm) {
    const v = parseInt(farm && farm.grasslandMaxSeasons, 10);
    return v > 0 ? v : GRASSLAND_SEASONS_DEFAULT;
}

// Seasons in a row the same crop has been on this field number in the archive,
// counting seasonNum (1 = sown that season). Only for fields sown before the
// sowing season was kept (field.grass.sownSeason).
function grassHistorySeasons(field, history, seasonNum) {
    const key = (field.number || '').toString().trim();
    let n = 1;
    for (let s = seasonNum - 1; s >= 1; s--) {
        const prev = (history[s] || []).some(f => (f.number || '').toString().trim() === key && cropOrderKey(f.crop) === cropOrderKey(field.crop));
        if (!prev) break;
        n++;
    }
    return n;
}

// Seasons the grassland has been on the field, counting seasonNum.
function grasslandSeasonCount(field, history, seasonNum) {
    const g = field && field.grass;
    if (g && g.sownSeason > 0 && cropOrderKey(g.crop) === cropOrderKey(field.crop)) return Math.max(1, seasonNum - g.sownSeason + 1);
    return grassHistorySeasons(field, history || {}, seasonNum);
}

function grassSownSeasonGuess(farm, field) {
    const season = (farm && farm.currentSeason) || 1;
    return season - grassHistorySeasons(field, loadSeasonHistory(farm, season), season) + 1;
}

// --- A field's grassland -----------------------------------------------------
function grassMonthOf(farm) {
    return farm ? getFarmCurrentMonth(farm) : null;
}

function newFieldGrass(farm, field, use, sownSeason) {
    return {
        crop: field.crop, sownSeason: sownSeason || null,
        start: grassMonthOf(farm) || String(field.sowingMonth || '').toUpperCase() || 'JANUARY',
        use: GRASS_USES.includes(use) ? use : 'hay', useByCut: {}, plough: false, cuts: [], prep: {}, skip: [], extra: []
    };
}

// The field's grassland for its crop now (field.grass when it is for this
// crop, else a fresh one that isn't stored), or null for a field that isn't grassland.
function fieldGrass(farm, field) {
    if (!field || !field.crop || !isCutCrop(field.crop)) return null;
    const g = field.grass;
    if (g && cropOrderKey(g.crop) === cropOrderKey(field.crop)) return g;
    return newFieldGrass(farm, field, 'hay');
}

// field.grass for its crop, stored on the field (made when missing).
function ownFieldGrass(farm, field) {
    const g = field.grass;
    if (g && cropOrderKey(g.crop) === cropOrderKey(field.crop)) {
        if (!Array.isArray(g.cuts)) g.cuts = [];
        if (!g.prep) g.prep = {};
        if (!g.useByCut) g.useByCut = {};
        return g;
    }
    field.grass = newFieldGrass(farm, field, defaultGrassUse(farm), grassSownSeasonGuess(farm, field));
    return field.grass;
}

// Every grassland field of the current season gets its state stored once (what
// the farm lacks most as its use, the season it was sown); a field whose crop
// changed loses the old one. true when something changed.
function ensureGrassFields(farm) {
    let changed = false;
    (farm.fields || []).forEach(field => {
        if (field.grass && cropOrderKey(field.grass.crop) !== cropOrderKey(field.crop)) { delete field.grass; changed = true; }
        if (!field.crop || !isCutCrop(field.crop)) return;
        if (!field.grass) { ownFieldGrass(farm, field); changed = true; }
        else if (!(field.grass.sownSeason > 0)) { field.grass.sownSeason = grassSownSeasonGuess(farm, field); changed = true; }
    });
    return changed;
}

// The season's cuts of a grassland field (grassScheduleFrom): made, then planned.
// now: the farm's month (default), or null for a season gone by (nothing dropped).
function grassFieldSchedule(farm, field, now) {
    const g = fieldGrass(farm, field);
    if (!g) return [];
    return grassCore.grassScheduleFrom(grasslandInfo(field.crop), g, now === undefined ? grassMonthOf(farm) : now);
}

// A planned cut of this month not made yet.
function grassCutDue(farm, field, month, schedule) {
    const m = String(month || '').toUpperCase();
    return !!m && (schedule || grassFieldSchedule(farm, field)).some(c => !c.done && c.month === m);
}

// What a cut is for -> feed category (sale = none), and back
// (the same as grassland-core.js, which isn't loaded yet here).
const GRASS_USES = ['grass', 'hay', 'silage', 'sale'];
const GRASS_USE_CATEGORY = { grass: 'GRASS', hay: 'HAY', silage: 'SILAGE' };
const GRASS_CATEGORY_USE = { GRASS: 'grass', HAY: 'hay', SILAGE: 'silage' };

// The roughage the farm lacks most in the feed planner (grass, hay or silage), else hay.
function defaultGrassUse(farm) {
    try {
        const plan = getFeedPlan(farm), rates = getSupplyRates();
        const rows = buildFeedBalance(buildFeedDemand(farm, plan), buildFeedSupply(farm, plan, rates), plan, farmAverageYieldFactor(farm, rates));
        let best = null;
        rows.forEach(r => {
            const use = GRASS_CATEGORY_USE[r.id];
            const gap = r.need - r.have - (r.stock || 0);
            if (use && gap > 0 && (!best || gap > best.gap)) best = { use, gap };
        });
        return best ? best.use : 'hay';
    } catch (e) {
        console.warn('Grassland: feed balance unreadable', e);
        return 'hay';
    }
}

// A cut made in `month` (from: 'game' | 'user'). It takes the use of the cut
// planned next and the work done for it. A cut the player ticked in the same
// month is the one the game saw.
function grassRecordCut(farm, field, month, from) {
    const g = ownFieldGrass(farm, field);
    const m = String(month || '').toUpperCase();
    if (from === 'game') {
        const same = g.cuts.find(c => c.month === m);
        if (same) { if (same.from === 'game') return false; same.from = 'game'; return true; }
    }
    const next = grassCore.grassScheduleFrom(grasslandInfo(field.crop), g, null).find(c => !c.done);
    g.cuts.push({ month: m, use: next ? next.use : g.use, from, prep: { ...g.prep } });
    g.prep = {};
    // Grass you cut is in the ground — no seed needed for it any more.
    field.state = 'Planted';
    return true;
}

// The game's fields under a planner field that grow its crop now: the lowest
// fertilizer / lime / roller level over them, or null without a save.
function grassGameState(farm, field) {
    const save = (farm.saveGamePath || farm.devSaveFields) ? harvestSaveFields(farm) : null;
    if (!save) return null;
    const ids = new Set(gameFieldIds(field));
    const rows = save.filter(g => ids.has(g.id) && g.sown && saveFruitToCropKey(g.fruitType) === field.crop);
    if (!rows.length) return null;
    const low = key => Math.min(...rows.map(g => g[key] || 0));
    return { sprayLevel: low('sprayLevel'), limeLevel: low('limeLevel'), rollerLevel: low('rollerLevel') };
}

// Work the next cut asks for — only what the grassland really lacks:
// { fert, lime, roll }. The field's state in the save counts; a part the link
// mod measured as costing no yield is never asked. Grassland doesn't lower pH
// (consumesLime="false"), so lime only while the field isn't limed.
function grassPrepNeeded(farm, field, idx) {
    const g = fieldGrass(farm, field);
    if (!g) return { fert: false, lime: false, roll: false };
    const scale = farm.harvestScale ? farm.harvestScale[String(field.crop || '').replace(/[_\s]+/g, '').toUpperCase()] : null;
    const matters = part => !scale || !(scale.full > 0) || typeof scale[part + '0'] !== 'number' || scale[part + '0'] < scale.full;
    const need = {
        fert: matters('spray'),
        lime: !(farm.gameRules && farm.gameRules.lime === false) && matters('lime'),
        roll: cropNeedsRolling(field.crop) && matters('roller')
    };
    const game = grassGameState(farm, field);
    if (game) {
        need.fert = need.fert && game.sprayLevel < HARVEST_MAX_SPRAY_LEVEL;
        need.roll = need.roll && game.rollerLevel === 0;
    }
    if (need.lime) {
        const limed = game ? game.limeLevel > 0 : getLimeStatus(field, idx, farm.currentSeason || 1, getSupplyRates()).status === 'active';
        if (limed || (g.cuts || []).some(c => c.prep && c.prep.lime)) need.lime = false;
    }
    return need;
}

// Work done for the next cut, by hand or from the game; linked to the field:
// lime = fresh liming (pH 100%), roll = the rolling chip on.
function grassSetPrep(farm, field, key, on) {
    const g = ownFieldGrass(farm, field);
    g.prep = { ...g.prep, [key]: !!on };
    if (key === 'lime' && on) applyLiming(field, farm.currentSeason || 1);
    if (key === 'roll') { field.rolling = !!on; field.rollingDone = !!on; }
}

// What the field log just found, on grassland fields. A row of several game
// fields counts once all of them show it this month. Mowing = a cut made this
// month; fertilizer or manure, lime, rolling = work for the next cut. Returns
// the rows it changed.
const GRASS_LOG_PREP = { fert: ['fertilize', 'manure'], lime: ['lime'], roll: ['roll'] };
function grassApplyGameEvents(farm, log, found, stamp) {
    const sameCrop = (a, b) => cropOrderKey(a || '') === cropOrderKey(b || '');
    const month = String(stamp.m || '').toUpperCase();
    const allThisMonth = (ids, types, crop) => ids.every(id => log.events.some(e => types.includes(e.type) && e.id === id
        && e.y === stamp.y && e.m === stamp.m && (!crop || sameCrop(e.crop, crop))));
    return (farm.fields || []).filter(field => {
        if (!field.crop || !isCutCrop(field.crop)) return false;
        const ids = gameFieldIds(field);
        const hit = found.filter(x => ids.includes(x.id));
        if (!hit.length) return false;
        let changed = false;
        if (hit.some(x => x.type === 'mow' && sameCrop(x.crop, field.crop)) && allThisMonth(ids, ['mow'], field.crop)) {
            changed = grassRecordCut(farm, field, month, 'game') || changed;
        }
        Object.entries(GRASS_LOG_PREP).forEach(([key, types]) => {
            if (!hit.some(x => types.includes(x.type)) || !allThisMonth(ids, types)) return;
            const g = ownFieldGrass(farm, field);
            if (g.prep[key]) return;
            grassSetPrep(farm, field, key, true);
            changed = true;
        });
        return changed;
    });
}

// New Season on a grassland field: it carries on (true) unless it is ploughed
// up or dies off. Carrying on keeps its use and sowing season; the cuts start over.
function grassNewSeason(farm, field) {
    const g = field.grass && cropOrderKey(field.grass.crop) === cropOrderKey(field.crop) ? field.grass : null;
    if (!field.crop || !isPerennialCrop(field.crop) || (g && g.plough)) {
        delete field.grass;
        return false;
    }
    if (g) {
        field.grass = { ...g, start: grassMonthOf(farm) || g.start, cuts: [], prep: {}, plough: false, skip: [], extra: [] };
    }
    return true;
}

// --- Old farms -----------------------------------------------------------------
// The cut plan before 0.12.0 (field.cuts) becomes field.grass, once per farm
// (farm.grassSchema). The sowing season comes from the archive. true when changed.
function migrateFarmGrass(farm) {
    if (!farm || farm.grassSchema >= 1) return false;
    const season = farm.currentSeason || 1;
    let history = null;
    (farm.fields || []).forEach(field => {
        if (!(Array.isArray(field.cuts) && field.cuts.length)) {
            delete field.cuts; delete field.cutsCrop; delete field.cutsTouched;
            return;
        }
        if (!history) history = farm.folderName ? loadSeasonHistory(farm, season) : {};
        const ageField = { number: field.number, crop: field.cutsCrop || field.crop };
        grassCore.migrateFieldCuts(field, { sownSeason: season - grassHistorySeasons(ageField, history, season) + 1 });
    });
    if (farm.feedPlan) delete farm.feedPlan.grassCuts;
    farm.grassSchema = 1;
    return true;
}

// An archived season's fields read from before 0.12.0 (in memory only).
function migrateSeasonFieldsGrass(fields) {
    (fields || []).forEach(f => { if (f && ('cuts' in f || 'cutsCrop' in f || 'cutsTouched' in f)) grassCore.migrateFieldCuts(f); });
    return fields;
}
