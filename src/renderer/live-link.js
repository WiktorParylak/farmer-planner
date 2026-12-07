// Live data from the FS25_FarmerPlannerLink mod (link-mod/). While the game
// runs, the mod keeps four files in
//   <FarmingSimulator2025>/modSettings/FS25_FarmerPlannerLink/savegame<N>/
//   live.xml    heartbeat: time and weather, every ~10 s
//   fields.xml  a row per owned field, with the attribute names of the game's own
//               fields.xml plus stoneShare and cutShare; only when they change
//   data.xml    the game's crop list, input prices, yield factors, recipes and the
//               animal breeds as the game has them (prices, dealer ages, EAS
//               litters); only when they change
// The crop list decides the farm's crops (loadFarmConfigs) on the map it came
// from, even after the game closed: display and planning, not farm.fields.
//   history.xml one entry per finished game day (money by category, balance,
//               loan, head count), kept across games: filed into monthly.json
//               once the game's save has got past the day (mergeLinkHistory)
//   animals.xml the farm's barns and herds and the births seen; only when they change
// Each names the session that wrote it, so what an earlier game left is ignored.
// The live fields take the place of the save's in readSaveFields for what is only
// shown: yield losses, and in What to do today and the field view how a harvest
// stands. Nothing here changes the farm's fields: the plan table, the work lists,
// the field log and a new season follow the game's own saves, and a field moves on
// to its next crop when the player says so. Without the mod, or when the game is
// closed, everything reads the save as before.
// Animals: the breeding planner uses the game's breeds and prices while the
// game runs (display only). The one thing kept in the farm is the birth log,
// summed per breed into farm.offspringCalibration (young per mother of this
// game with these mods): each event once, and only for the mods it was seen with.
// Loaded after renderer.js: renderer.js only calls these at runtime.

const LIVE_LINK_MOD = 'FS25_FarmerPlannerLink';
const LIVE_LINK_FORMAT = 3;
const LIVE_HISTORY_FORMAT = 1;         // history.xml, the same as FPL.HISTORY_FORMAT
const LIVE_LINK_TICK_MS = 3000;
const LIVE_LINK_FRESH_MS = 30000;      // older live.xml = the game is closed or paused
// A field counts as harvested from this share on: machines leave odd corners behind.
const LIVE_HARVEST_DONE = 0.95;

let liveLinkTimer = null;
let liveLinkFarmId = null;
let liveLinkSeen = null;               // revisions of data.xml and fields.xml already applied
let liveLinkFileCache = {};            // path -> { key, data }
let liveLinkEverFresh = false;         // the mod wrote for this farm since it was opened
let liveLinkCareerCache = { key: null, title: '' };

// modSettings/FS25_FarmerPlannerLink/savegame<N> of the farm's save, or null.
function liveLinkDir(farm) {
    if (!farm || !farm.saveGamePath) return null;
    // A copy of a save (multiplayer, shared folder or FTP) has no modSettings
    // beside it: live data only works where the game itself runs the save.
    if (!require('./mod-locator').isInGameDir(farm.saveGamePath)) return null;
    const saveDir = path.dirname(farm.saveGamePath);
    return path.join(path.dirname(saveDir), 'modSettings', LIVE_LINK_MOD, path.basename(saveDir));
}

// The map title of the farm's save, '' when it can't be read.
function liveLinkSaveMapTitle(farm) {
    try {
        const st = fs.statSync(farm.saveGamePath);
        const key = farm.saveGamePath + ':' + st.mtimeMs;
        if (liveLinkCareerCache.key !== key) {
            const doc = new DOMParser().parseFromString(fs.readFileSync(farm.saveGamePath, 'utf-8'), 'text/xml');
            const el = doc.querySelector('mapTitle');
            liveLinkCareerCache = { key, title: el ? el.textContent.trim() : '' };
        }
        return liveLinkCareerCache.title;
    } catch (e) {
        return '';
    }
}

// A file of the mod, parsed again only when it changes. The game may be part-way
// through writing it: then the last good one stands, and the next tick tries again.
function liveLinkFile(file, parse) {
    let st;
    try { st = fs.statSync(file); } catch (e) { delete liveLinkFileCache[file]; return null; }
    const key = st.mtimeMs + ':' + st.size;
    const cached = liveLinkFileCache[file];
    if (cached && cached.key === key) return cached.data;
    try {
        const text = fs.readFileSync(file, 'utf-8').replace(/^\uFEFF/, '');
        const doc = new DOMParser().parseFromString(text, 'text/xml');
        if (doc.querySelector('parsererror')) return cached ? cached.data : null;
        const data = parse(doc.documentElement, text);
        data.mtime = st.mtimeMs;
        liveLinkFileCache[file] = { key, data };
        return data;
    } catch (e) {
        console.error('readLiveLink failed', file, e);
        return cached ? cached.data : null;
    }
}

function liveLinkNum(el, name) {
    const v = el ? parseFloat(el.getAttribute(name)) : NaN;
    return isFinite(v) ? v : null;
}

function parseLiveHead(root) {
    if ((parseInt(root.getAttribute('format'), 10) || 0) !== LIVE_LINK_FORMAT) {
        return { unsupported: true, modVersion: root.getAttribute('modVersion') || '' };
    }
    const time = root.querySelector(':scope > time');
    const weatherEl = root.querySelector(':scope > weather');
    // The forecast in farm.forecast's shape (readGameData): times in game minutes.
    const forecast = [...root.querySelectorAll(':scope > forecast > instance')].map(el => ({
        type: String(el.getAttribute('typeName') || '').toUpperCase(),
        startDay: parseInt(el.getAttribute('startDay'), 10),
        startMin: Math.round((liveLinkNum(el, 'startDayTime') || 0) / 60000),
        minutes: Math.round((liveLinkNum(el, 'duration') || 0) / 60000)
    })).filter(f => f.type && isFinite(f.startDay));
    return {
        session: root.getAttribute('session') || '',
        counter: parseInt(root.getAttribute('counter'), 10) || 0,
        farmId: root.getAttribute('farmId') || '',
        modVersion: root.getAttribute('modVersion') || '',
        mapTitle: (root.getAttribute('mapTitle') || '').trim(),
        errors: root.getAttribute('errors') || '',
        forecast: root.querySelector(':scope > forecast') ? forecast : null,
        time: time ? { day: liveLinkNum(time, 'day'), dayTime: liveLinkNum(time, 'dayTime'), monotonicDay: liveLinkNum(time, 'monotonicDay'), period: liveLinkNum(time, 'period'), dayInPeriod: liveLinkNum(time, 'dayInPeriod'), daysPerPeriod: liveLinkNum(time, 'daysPerPeriod') } : null,
        weather: weatherEl ? {
            temperature: liveLinkNum(weatherEl, 'temperature'),
            isRaining: weatherEl.getAttribute('isRaining') === 'true',
            groundWetness: liveLinkNum(weatherEl, 'groundWetness')
        } : null
    };
}

// rows: id -> the field's tag, read like the save's fields.xml. A row with no
// state means the mod couldn't read that field: it's owned, the save knows the rest.
function parseLiveFields(root, text) {
    const rows = {}, stones = {}, pf = {};
    for (const m of text.matchAll(/<field\s+id="(\d+)"[^>]*\/>/g)) {
        rows[m[1]] = m[0];
        const stone = m[0].match(/stoneShare="([^"]+)"/);
        if (stone) stones[m[1]] = parseFloat(stone[1]);
        const soil = parseLivePfSoil(m[0]);
        if (soil) pf[m[1]] = soil;
    }
    return { session: root.getAttribute('session') || '', rev: parseInt(root.getAttribute('rev'), 10) || 0, rows, stones, pf };
}

// Precision Farming's soil on one live field row, in readFieldSoilFromSave's
// shape: { ha, counts (soil shares 0..1, map order), sampled, ph: { avg,
// optimal, limeL, coverage } | null, nitrogen: { avg, coverage } | null }, or
// null without Precision Farming. pH and nitrogen cover the sampled part only.
function parseLivePfSoil(tag) {
    const attr = name => { const mm = tag.match(new RegExp('\\s' + name + '="([^"]*)"')); return mm ? mm[1] : null; };
    const num = name => { const v = parseFloat(attr(name)); return isFinite(v) ? v : null; };
    const soil = (attr('pfSoil') || '').split(',').map(parseFloat);
    if (soil.length !== 4 || soil.some(v => !isFinite(v))) return null;
    const ph = num('pfPh'), optimal = num('pfPhOptimal'), n = num('pfN');
    return {
        ha: num('pfHa') || 0,
        counts: soil,
        sampled: num('pfSampled') || 0,
        ph: ph != null && optimal != null ? { avg: ph, optimal, limeL: (num('pfLime') || 0) * LIME_L_PER_STATE, coverage: num('pfPhCoverage') || 0 } : null,
        nitrogen: n != null ? { avg: n, coverage: num('pfNCoverage') || 0 } : null
    };
}

// The live soil of this farm's fields while the game runs ({ id -> parseLivePfSoil }),
// else null. Only shown and used in the planner's sums, never stored in the farm.
// Asked once per table row, so the answer is kept for a second.
let liveLinkPfCache = null;
function liveLinkPfSoil(farm) {
    if (!farm) return null;
    const now = Date.now();
    if (liveLinkPfCache && liveLinkPfCache.farmId === farm.id && now - liveLinkPfCache.at < 1000) return liveLinkPfCache.pf;
    const live = liveLinkSource(farm);
    const pf = live && live.pf && Object.keys(live.pf).length ? live.pf : null;
    liveLinkPfCache = { farmId: farm.id, at: now, pf };
    return pf;
}

function parseLiveData(root) {
    const prices = {};
    root.querySelectorAll(':scope > prices > fillType').forEach(el => {
        const v = liveLinkNum(el, 'pricePerLiter');
        if (v !== null) prices[String(el.getAttribute('name') || '').toUpperCase()] = v;
    });
    const harvestScale = {};
    root.querySelectorAll(':scope > harvestScale > fruit').forEach(el => {
        const row = {};
        ['full', 'spray0', 'spray05', 'plow0', 'lime0', 'weed0', 'stubble0', 'roller0'].forEach(k => { row[k] = liveLinkNum(el, k); });
        if (row.full) harvestScale[String(el.getAttribute('name') || '').toUpperCase()] = row;
    });
    const fills = (r, tag) => [...r.querySelectorAll(':scope > ' + tag)].map(i => ({ fillType: String(i.getAttribute('fillType') || '').toUpperCase(), amount: liveLinkNum(i, 'amount') || 0 }));
    const productions = [...root.querySelectorAll(':scope > productions > production')].map(el => ({
        filename: el.getAttribute('filename') || '',
        name: el.getAttribute('name') || '',
        recipes: [...el.querySelectorAll(':scope > recipe')].map(r => ({
            id: r.getAttribute('id') || '',
            cyclesPerMonth: liveLinkNum(r, 'cyclesPerMonth') || 0,
            inputs: fills(r, 'input'),
            outputs: fills(r, 'output')
        })).filter(r => r.inputs.length || r.outputs.length)
    })).filter(p => p.filename && p.recipes.length);
    return { session: root.getAttribute('session') || '', rev: parseInt(root.getAttribute('rev'), 10) || 0, prices, harvestScale, productions, animals: parseLiveAnimalTypes(root), crops: parseLiveCrops(root) };
}

// data.xml's <crops>: the running game's crop list, { lang, list: [{ name,
// fillType, title, allowsSeeding, numGrowthStates, minHarvest, maxHarvest,
// cutState, regrows, firstRegrowthState, windrow }] } in the game's order, or
// null. Decoration foliage is never grown on a field.
function parseLiveCrops(root) {
    const el = root.querySelector(':scope > crops');
    if (!el) return null;
    const list = [...el.querySelectorAll(':scope > crop')].map(c => ({
        name: String(c.getAttribute('name') || '').toUpperCase(),
        fillType: String(c.getAttribute('fillType') || '').toUpperCase(),
        title: (c.getAttribute('title') || '').trim(),
        allowsSeeding: c.getAttribute('allowsSeeding') !== 'false',
        numGrowthStates: liveLinkNum(c, 'numGrowthStates'),
        minHarvest: liveLinkNum(c, 'minHarvest'),
        maxHarvest: liveLinkNum(c, 'maxHarvest'),
        cutState: liveLinkNum(c, 'cutState'),
        regrows: c.getAttribute('regrows') === 'true',
        firstRegrowthState: liveLinkNum(c, 'firstRegrowthState'),
        windrow: c.getAttribute('windrow') ? String(c.getAttribute('windrow')).toUpperCase() : null
    })).filter(c => c.name && !/^DECO/.test(c.name));
    return list.length ? { lang: (el.getAttribute('lang') || '').toLowerCase(), list } : null;
}

// What tells two crop lists apart: the names in the game's order.
function liveCropsKey(crops) {
    return crops ? crops.list.map(c => c.name).join(',') : '';
}

// The crops of the game the mod last ran on this farm's map, or null. The
// files stay when the game closes, so the list holds until a game on another
// map writes over them. Display and planning only: farm.fields keep their crops.
function liveLinkMapCrops(farm) {
    if (!farm || !farm.saveGamePath || !autoSyncSetting(farm)) return null;
    const live = readLiveLink(farm);
    if (!live || live.unsupported || live.otherMap || !live.data) return null;
    return live.data.crops || null;
}

// data.xml's <animals>: { priceMultiplier, subTypes: { NAME: { type, buyAges,
// prices: { buyPrice, sellPrice, transportPrice } as curves, offspring: [{ n, p }],
// malePart, reproduction…, inseminationCost, maxAge } } }, or null.
function parseLiveAnimalTypes(root) {
    const el = root.querySelector(':scope > animals');
    if (!el) return null;
    const subTypes = {};
    el.querySelectorAll(':scope > subType').forEach(s => {
        const name = String(s.getAttribute('name') || '').toUpperCase();
        if (!name) return;
        const curve = attr => [...s.querySelectorAll(':scope > price')]
            .map(p => ({ ageMonth: liveLinkNum(p, 'age'), value: liveLinkNum(p, attr) }))
            .filter(k => k.ageMonth !== null && k.value !== null);
        const prices = { buyPrice: curve('buy'), sellPrice: curve('sell'), transportPrice: curve('transport') };
        subTypes[name] = {
            type: String(s.getAttribute('type') || '').toUpperCase(),
            buyAges: [...s.querySelectorAll(':scope > buyAge')].map(b => liveLinkNum(b, 'age')).filter(a => a !== null).sort((a, b) => a - b),
            prices: prices.buyPrice.length && prices.sellPrice.length ? prices : null,
            offspring: [...s.querySelectorAll(':scope > offspring')].map(o => ({ n: liveLinkNum(o, 'n'), p: liveLinkNum(o, 'p') })).filter(o => o.n !== null && o.p > 0),
            malePart: s.getAttribute('malePart') || null,
            supportsReproduction: s.getAttribute('supportsReproduction') === 'true',
            reproductionMinAgeMonth: liveLinkNum(s, 'reproductionMinAgeMonth'),
            reproductionDurationMonth: liveLinkNum(s, 'reproductionDurationMonth'),
            reproductionMinHealth: liveLinkNum(s, 'reproductionMinHealth'),
            inseminationCost: liveLinkNum(s, 'inseminationCost'),
            maxAge: liveLinkNum(s, 'maxAge')
        };
    });
    return { priceMultiplier: liveLinkNum(el, 'priceMultiplier'), subTypes };
}

// animals.xml: { session, rev, barns: [{ id, filename, name, animalType, numAnimals,
// maxNumAnimals, productivity, dailyUpkeep, automaticInsemination, clusters }],
// births: [{ barn, subType, mothers, young, period, capped }] }.
function parseLiveAnimals(root) {
    const bool = (el, a) => el.hasAttribute(a) ? el.getAttribute(a) === 'true' : null;
    const barns = [...root.querySelectorAll(':scope > barn')].map(b => ({
        id: b.getAttribute('id') || '',
        filename: b.getAttribute('filename') || '',
        name: b.getAttribute('name') || '',
        animalType: String(b.getAttribute('animalType') || '').toUpperCase(),
        numAnimals: liveLinkNum(b, 'numAnimals'),
        maxNumAnimals: liveLinkNum(b, 'maxNumAnimals'),
        productivity: liveLinkNum(b, 'productivity'),
        dailyUpkeep: liveLinkNum(b, 'dailyUpkeep'),
        automaticInsemination: bool(b, 'automaticInsemination'),
        clusters: [...b.querySelectorAll(':scope > animal')].map(a => ({
            subType: String(a.getAttribute('subType') || '').toUpperCase(),
            numAnimals: liveLinkNum(a, 'numAnimals') || 0,
            age: liveLinkNum(a, 'age') || 0,
            health: liveLinkNum(a, 'health'),
            reproduction: liveLinkNum(a, 'reproduction'),
            monthsSinceLastBirth: liveLinkNum(a, 'monthsSinceLastBirth'),
            hadABirth: bool(a, 'hadABirth'),
            isInseminated: bool(a, 'isInseminated'),
            sellPrice: liveLinkNum(a, 'sellPrice')
        }))
    })).filter(b => b.id);
    const births = [...root.querySelectorAll(':scope > births > birth')].map(e => ({
        barn: e.getAttribute('barn') || '',
        subType: String(e.getAttribute('subType') || '').toUpperCase(),
        mothers: liveLinkNum(e, 'mothers') || 0,
        young: liveLinkNum(e, 'young') || 0,
        period: liveLinkNum(e, 'period'),
        capped: e.getAttribute('capped') === 'true'
    })).filter(e => e.subType && e.mothers > 0 && e.period !== null);
    return { session: root.getAttribute('session') || '', rev: parseInt(root.getAttribute('rev'), 10) || 0, barns, births, storage: parseLiveStorage(root) };
}

// animals.xml <storage>: { bales: [{ fillType, wrapped, count, litres,
// fermenting, fermentingPct }], bunkers: [{ id, state, fillType, litres,
// fermentingPct, compactedPct }] }, or null from a mod without it.
function parseLiveStorage(root) {
    const el = root.querySelector(':scope > storage');
    if (!el) return null;
    const bales = [...el.querySelectorAll(':scope > bales')].map(b => ({
        fillType: String(b.getAttribute('fillType') || '').toUpperCase(),
        wrapped: b.getAttribute('wrapped') === 'true',
        count: liveLinkNum(b, 'count') || 0,
        litres: liveLinkNum(b, 'litres') || 0,
        fermenting: liveLinkNum(b, 'fermenting') || 0,
        fermentingPct: liveLinkNum(b, 'fermentingPct')
    })).filter(b => b.fillType && b.count > 0);
    const bunkers = [...el.querySelectorAll(':scope > bunker')].map(b => ({
        id: b.getAttribute('id') || '',
        state: STORAGE_BUNKER_STATES[liveLinkNum(b, 'state')] || null,
        fillType: String(b.getAttribute('fillType') || '').toUpperCase(),
        litres: liveLinkNum(b, 'litres') || 0,
        fermentingPct: liveLinkNum(b, 'fermentingPct'),
        compactedPct: liveLinkNum(b, 'compactedPct')
    })).filter(b => b.id);
    return { bales, bunkers };
}

// The forecast with the game's clock now, from the running game when the
// Link is live, else from the last save: { list, gameDay, dayMinutes } or null.
// Shown only, never stored.
function todayForecastSource(farm) {
    const live = farm && farm.saveGamePath && autoSyncSetting(farm) ? readLiveLink(farm) : null;
    if (live && live.fresh && live.forecast && live.time && live.time.day > 0) {
        return { list: live.forecast, gameDay: live.time.day, dayMinutes: Math.floor((live.time.dayTime || 0) / 60000), live: true };
    }
    if (!farm || !Array.isArray(farm.forecast) || !farm.gameDay) return null;
    return { list: farm.forecast, gameDay: farm.gameDay, dayMinutes: farm.dayMinutes || 0, live: false };
}

// The farm's loose bales and bunker silos as the running game has them, with
// the game's days per month, or null. Shown only: farm.storage keeps the save's.
function liveStorage(farm) {
    if (!farm || !farm.saveGamePath || !autoSyncSetting(farm)) return null;
    const live = readLiveLink(farm);
    if (!live || !live.fresh || live.farmId !== gameFarmIdOf(farm) || !live.animals || !live.animals.storage) return null;
    return Object.assign({ daysPerPeriod: (live.time && live.time.daysPerPeriod) || 1 }, live.animals.storage);
}

// Sums the birth log into farm.offspringCalibration. Each event counts once
// (session + barn + month + breed, the last OFFSPRING_SEEN_MAX remembered);
// a full barn (base game: no room, no young) doesn't count. A breed measured
// with other animal mods starts over, the old measure kept as "previous".
// Returns whether anything changed.
const OFFSPRING_SEEN_MAX = 200;
function applyLiveBirths(farm, animals, session) {
    if (!animals || !animals.births.length) return false;
    const cal = farm.offspringCalibration && typeof farm.offspringCalibration === 'object' ? farm.offspringCalibration : {};
    const seen = Array.isArray(cal._seen) ? cal._seen : [];
    const mods = animalModsKey(farm);
    let changed = false;
    animals.births.forEach(e => {
        // The mod's period never repeats within a game, so it names a birth
        // without the session: loading an older save again doesn't count its
        // births a second time. (Keys saved with the session still match.)
        const key = [e.barn, e.period, e.subType].join('|');
        if (seen.includes(key) || seen.includes(session + '|' + key)) return;
        seen.push(key);
        changed = true;
        if (e.capped) return;
        let m = cal[e.subType];
        if (m && m.mods !== mods) m = { previous: { mothers: m.mothers, young: m.young, births: m.births, mods: m.mods } };
        m = Object.assign({ mothers: 0, young: 0, births: 0 }, m || {});
        m.mothers += e.mothers;
        m.young += e.young;
        m.births += 1;
        m.lastPeriod = e.period;
        m.source = 'link';
        m.mods = mods;
        cal[e.subType] = m;
    });
    if (!changed) return false;
    cal._seen = seen.slice(-OFFSPRING_SEEN_MAX);
    farm.offspringCalibration = cal;
    return true;
}

// Breeds with an offspring measurement, for the settings ("_seen" is bookkeeping).
function offspringMeasuredBreeds(farm) {
    const cal = farm && farm.offspringCalibration;
    return cal ? Object.keys(cal).filter(k => k !== '_seen' && cal[k] && cal[k].births > 0) : [];
}

// What the game says about animals right now, for display and the planner's
// sums only: { defs (data.xml's breeds), barns (animals.xml) }, or null when
// the mod isn't live for this farm.
function liveAnimals(farm) {
    if (!farm || !farm.saveGamePath || !autoSyncSetting(farm)) return null;
    const live = readLiveLink(farm);
    if (!live || !live.fresh || live.farmId !== gameFarmIdOf(farm)) return null;
    const defs = live.data && live.data.animals ? live.data.animals : null;
    const barns = live.animals ? live.animals.barns : null;
    return defs || barns ? { defs, barns } : null;
}

// The game's sell price of the farm's herds against the breed's curve: what
// health and the economy do to an animal's price. 1 when it can't be told.
function liveAnimalPriceFactor(live, subType) {
    const def = live && live.defs && live.defs.subTypes[subType];
    if (!def || !def.prices || !live.barns) return 1;
    const ratios = [];
    live.barns.forEach(b => b.clusters.forEach(c => {
        if (c.subType !== subType || !(c.sellPrice > 0)) return;
        const curve = interpolateNeedCurve(def.prices.sellPrice, c.age);
        if (curve > 0) ratios.push(c.sellPrice / curve);
    }));
    if (!ratios.length) return 1;
    ratios.sort((a, b) => a - b);
    const mid = ratios[Math.floor(ratios.length / 2)];
    return mid > 0.2 && mid < 5 ? mid : 1;
}

// What the mod says for this farm: live.xml's values plus { mtime, ageMs, fresh,
// writing, otherMap, unsupported, fields, data }, or null when it never wrote for
// this save. writing = the mod wrote lately; fresh = also usable for this farm. It
// isn't when the file has another format (unsupported) or comes from a game on
// another map in the same save slot (otherMap). fields and data are null until
// this game session has written them.
function readLiveLink(farm) {
    const dir = liveLinkDir(farm);
    if (!dir) return null;
    const head = liveLinkFile(path.join(dir, 'live.xml'), parseLiveHead);
    if (!head) return null;
    const ageMs = Date.now() - head.mtime;
    const writing = ageMs >= -5000 && ageMs < LIVE_LINK_FRESH_MS;
    const saveMap = head.unsupported ? '' : liveLinkSaveMapTitle(farm);
    const otherMap = !!(saveMap && head.mapTitle) && saveMap.toLowerCase() !== head.mapTitle.toLowerCase();
    const ofThisGame = file => (file && !head.unsupported && file.session === head.session ? file : null);
    return Object.assign({}, head, {
        ageMs, writing, otherMap,
        fresh: writing && !otherMap && !head.unsupported,
        fields: ofThisGame(liveLinkFile(path.join(dir, 'fields.xml'), parseLiveFields)),
        data: ofThisGame(liveLinkFile(path.join(dir, 'data.xml'), parseLiveData)),
        animals: ofThisGame(liveLinkFile(path.join(dir, 'animals.xml'), parseLiveAnimals))
    });
}

// history.xml: { format, farmId, mapTitle, days: [{ day, dpp, balance, loan,
// animals, cats, noStats }] } in day order.
function parseLiveHistory(root) {
    const days = [...root.querySelectorAll(':scope > day')].map(el => {
        const cats = {};
        el.querySelectorAll(':scope > stat').forEach(s => {
            const v = parseInt(s.getAttribute('value'), 10);
            if (s.getAttribute('name') && isFinite(v)) cats[s.getAttribute('name')] = v;
        });
        return { day: parseInt(el.getAttribute('day'), 10), dpp: liveLinkNum(el, 'daysPerPeriod'), balance: liveLinkNum(el, 'balance'),
            loan: liveLinkNum(el, 'loan'), animals: liveLinkNum(el, 'animals'), cats, noStats: el.getAttribute('noStats') === 'true' };
    }).filter(d => d.day > 0).sort((a, b) => a.day - b.day);
    return { format: parseInt(root.getAttribute('format'), 10) || 0, farmId: root.getAttribute('farmId') || '', mapTitle: root.getAttribute('mapTitle') || '', days };
}

// The farm's history.xml, or null: kept across games, so no session is
// asked for, only this farm's game farm on this farm's map.
function liveHistory(farm) {
    if (!farm || !farm.saveGamePath || !autoSyncSetting(farm)) return null;
    const dir = liveLinkDir(farm);
    const hist = dir && liveLinkFile(path.join(dir, 'history.xml'), parseLiveHistory);
    if (!hist || hist.format !== LIVE_HISTORY_FORMAT || hist.farmId !== gameFarmIdOf(farm)) return null;
    const saveMap = liveLinkSaveMapTitle(farm);
    if (saveMap && hist.mapTitle && saveMap.toLowerCase() !== hist.mapTitle.toLowerCase()) return null;
    return hist;
}

// Files the Link's days into the monthly rows (after mergeFinanceDays): only
// days the save has got past, so a game left without saving adds nothing;
// never over a day the save has; a month no save saw gets its row from its
// last day. Days are listed in row.linkDays, such rows have fromLink. Returns
// true when a row changed.
function mergeLinkHistory(rows, farm, gameData) {
    const hist = liveHistory(farm);
    const reached = parseInt(gameData.gameDay, 10);
    const dpp = parseInt(gameData.daysPerPeriod, 10) || 1;
    if (!hist || !(reached > 0) || !rows.length) return false;
    const offset = parseInt(farm.monthlyPeriodOffset, 10) || 0;
    const after = parseInt(farm.linkHistoryAfter, 10) || 0;
    const first = rows[0].period;
    let changed = false;
    hist.days.forEach(d => {
        if (d.day >= reached || d.day <= after || (d.dpp && d.dpp !== dpp)) return;
        const gamePeriod = Math.floor((d.day - 1) / dpp);
        const period = gamePeriod + offset;
        if (period < first) return;
        let row = rows.find(r => r.period === period);
        if (!row) {
            row = { period, month: FS_PERIOD_TO_MONTH[gamePeriod % 12], gameYear: Math.floor(gamePeriod / 12) + 1, gameDay: d.day,
                appSeason: farm.currentSeason || 1, recordedAt: new Date().toISOString(), balance: d.balance, loan: d.loan,
                equipment: null, animals: d.animals, avgHealth: null, production: {}, productionEst: null, fromLink: true };
            const at = rows.findIndex(r => r.period > period);
            rows.splice(at < 0 ? rows.length : at, 0, row);
            changed = true;
        } else if (row.fromLink && d.day > (row.gameDay || 0)) {
            Object.assign(row, { gameDay: d.day, balance: d.balance, loan: d.loan, animals: d.animals });
            changed = true;
        }
        const fd = row.financeDays || (row.financeDays = {});
        if (d.noStats || fd[d.day]) return;
        fd[d.day] = d.cats;
        row.linkDays = [...(row.linkDays || []), d.day];
        changed = true;
    });
    return changed;
}

// How much of the monthly history came from the Link: { days, months }.
function linkHistoryCounts(farm) {
    const rows = loadMonthlyHistory(farm);
    return {
        days: rows.reduce((n, r) => n + (r.linkDays ? r.linkDays.length : 0), 0),
        months: rows.filter(r => r.fromLink).length
    };
}

// Takes the Link's days and months out of the history; days up to the last
// one filed stay out, later ones come in again.
function removeLinkHistory(farm) {
    const rows = loadMonthlyHistory(farm);
    let last = parseInt(farm.linkHistoryAfter, 10) || 0;
    rows.forEach(r => (r.linkDays || []).forEach(d => { last = Math.max(last, d); }));
    const kept = rows.filter(r => !r.fromLink);
    kept.forEach(r => {
        (r.linkDays || []).forEach(d => { if (r.financeDays) delete r.financeDays[d]; });
        delete r.linkDays;
    });
    saveMonthlyHistory(farm, kept);
    farm.linkHistoryAfter = last;
    saveFarmData(farm, { touch: false });
}

// What readSaveFields reads on top of the save while the game runs: { rows,
// stones, session, rev } when the mod is live for this farm's game farm, else null.
function liveLinkSource(farm) {
    if (!autoSyncSetting(farm)) return null;
    const live = readLiveLink(farm);
    if (!live || !live.fresh || !live.fields) return null;
    if (live.farmId !== gameFarmIdOf(farm)) return null;
    return live.fields;
}

// The game's price per 1000 l when buying a fill type (seeds, fertilizer,
// lime), with the economy difficulty applied — what the mod last reported, or null.
function liveInputPrice(farm, fillType) {
    const v = farm && farm.liveInputPrices ? farm.liveInputPrices[fillType] : null;
    return typeof v === 'number' && v > 0 ? v * 1000 : null;
}

// Fill types the app prices as inputs; the rest of the mod's list is not kept.
const LIVE_LINK_INPUT_FILLTYPES = ['SEEDS', 'FERTILIZER', 'LIQUIDFERTILIZER', 'LIME', 'HERBICIDE', 'MANURE', 'LIQUIDMANURE', 'DIGESTATE', 'DIESEL', 'DEF', 'SILAGE_ADDITIVE', 'MINERAL_FEED', 'ROADSALT'];

function stopLiveLink() {
    if (liveLinkTimer) { clearInterval(liveLinkTimer); liveLinkTimer = null; }
    liveLinkFarmId = null;
    liveLinkSeen = null;
    liveLinkEverFresh = false;
    renderLiveLinkBadge(null);
}

function startLiveLink(farmId) {
    stopLiveLink();
    const farm = getAllFarms().find(f => f.id === farmId);
    if (!farm || !farm.saveGamePath || !autoSyncSetting(farm)) return;
    liveLinkFarmId = farmId;
    liveLinkTimer = setInterval(runLiveLinkTick, LIVE_LINK_TICK_MS);
    runLiveLinkTick();
}

function runLiveLinkTick() {
    if (liveLinkFarmId == null || currentFarmId !== liveLinkFarmId) { stopLiveLink(); return; }
    const farm = getAllFarms().find(f => f.id === liveLinkFarmId);
    if (!farm) { stopLiveLink(); return; }
    const live = readLiveLink(farm);
    if (live && live.fresh) liveLinkEverFresh = true;
    renderLiveLinkBadge(live);
    if (!live || !live.fresh) return;
    const fieldsRev = live.session + ':' + (live.fields ? live.fields.rev : 0);
    const dataRev = live.session + ':' + (live.data ? live.data.rev : 0);
    const animalsRev = live.session + ':' + (live.animals ? live.animals.rev : 0);
    const seen = liveLinkSeen || {};
    if (fieldsRev === seen.fieldsRev && dataRev === seen.dataRev && animalsRev === seen.animalsRev) return;
    // Same as auto-sync: never under an open edit; try again on the next tick.
    if (isEditMode) return;
    liveLinkSeen = { fieldsRev, dataRev, animalsRev };
    if (dataRev !== seen.dataRev && live.data) {
        applyLiveLinkToFarm(farm, live);
        // Another crop list than the one loaded (the first from the game, or
        // other mods): the farm's crops are read again.
        if (live.data.crops && liveCropsKey(live.data.crops) !== LIVE_CROPS_KEY) {
            loadFarmConfigs(getAllFarms().find(f => f.id === liveLinkFarmId) || farm);
            renderSeasonView();
        }
    }
    // The birth log: the only animal data the farm keeps (see the top).
    if (animalsRev !== seen.animalsRev && live.animals && live.farmId === gameFarmIdOf(farm)) {
        const now = getAllFarms().find(f => f.id === liveLinkFarmId) || farm;
        if (applyLiveBirths(now, live.animals, live.session)) saveFarmData(now, { touch: false });
    }
    if (animalsRev !== seen.animalsRev && live.animals && live.animals.storage && currentPlannerView === 'storage') openHubPanel('storage');
    if (fieldsRev !== seen.fieldsRev) {
        const now = getAllFarms().find(f => f.id === liveLinkFarmId) || farm;
        const stones = live.fields ? Object.keys(live.fields.stones).length > 0 : false;
        if (stones && !now.stonesEnabled) { now.stonesEnabled = true; saveFarmData(now, { touch: false }); }
        renderTodayPanel();
    }
}

// Takes what the mod wrote into the farm: only durable values kept outside the
// fields (yield factors, input prices, production recipes), so they keep
// working when the game is closed. Nothing here may change farm.fields.
function applyLiveLinkToFarm(farm, live) {
    const data = live.data;
    let changed = false;
    let refreshSave = false;
    const keep = (key, value) => {
        if (value === null || value === undefined) return false;
        if (JSON.stringify(farm[key]) === JSON.stringify(value)) return false;
        farm[key] = value;
        changed = true;
        return true;
    };
    if (Object.keys(data.harvestScale).length) keep('harvestScale', data.harvestScale);
    const inputs = {};
    LIVE_LINK_INPUT_FILLTYPES.forEach(ft => { if (data.prices[ft]) inputs[ft] = Math.round(data.prices[ft] * 10000) / 10000; });
    if (Object.keys(inputs).length) keep('liveInputPrices', inputs);
    if (data.productions.length) {
        const book = Object.assign({}, farm.productionRecipes || {});
        data.productions.forEach(p => {
            book[p.filename] = { name: p.name, recipes: p.recipes.map(r => ({ id: r.id, cyclesPerMonth: r.cyclesPerMonth, inputs: r.inputs, outputs: r.outputs })) };
        });
        // New recipes show up in the productions read from placeables.xml.
        if (keep('productionRecipes', book)) refreshSave = true;
    }

    if (refreshSave) applyGameSaveToFarm(farm);
    if (!changed) return;
    saveFarmData(farm, { touch: false });
    renderSeasonView();
}

// Header badge: "Live" while the mod writes, "From the save" once it stopped.
// Hidden for farms that never got live data in this session.
function renderLiveLinkBadge(live) {
    const el = document.getElementById('live-link-badge');
    if (!el) return;
    if (!live || (!live.fresh && !liveLinkEverFresh)) { el.hidden = true; return; }
    el.hidden = false;
    el.classList.toggle('is-live', !!live.fresh);
    el.innerHTML = live.fresh
        ? `<span class="live-link-dot" aria-hidden="true"></span>${escapeHtml(t('liveBadgeLive'))}`
        : `<i class="fa-solid fa-floppy-disk" aria-hidden="true"></i> ${escapeHtml(t('liveBadgeSave'))}`;
    el.title = live.fresh ? t('liveBadgeLiveHint') : t('liveBadgeSaveHint');
}

// The mod zip shipped with the app (resources/), or built from link-mod/ when
// started with `npm start`. null if neither works.
function liveLinkModZip() {
    const shipped = path.join(process.resourcesPath || '', LIVE_LINK_MOD + '.zip');
    if (process.resourcesPath && fs.existsSync(shipped)) return shipped;
    try {
        return require(path.join(__dirname, '..', '..', 'tools', 'build-link-mod.js')).buildLinkMod();
    } catch (e) {
        console.error('build-link-mod failed', e);
        return null;
    }
}

// <version> of a modDesc.xml text.
function liveLinkDescVersion(bytes) {
    const m = bytes ? bytes.toString('utf8').match(/<version>([^<]+)<\/version>/) : null;
    return m ? m[1].trim() : '';
}

function liveLinkCompareVersions(a, b) {
    const pa = String(a).split('.').map(n => parseInt(n, 10) || 0);
    const pb = String(b).split('.').map(n => parseInt(n, 10) || 0);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
        if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
    }
    return 0;
}

// { state: 'live' | 'off' | 'oldRunning' | 'format' | 'otherMap' | 'idle' |
//   'inactive' | 'old' | 'missing' | 'nosave', installed, bundled, modsDir, zip, live }
function liveLinkStatus(farm) {
    if (!farm || !farm.saveGamePath) return { state: 'nosave' };
    const dirs = modFiles.findModsDirs(farm.saveGamePath);
    const installed = liveLinkDescVersion(modFiles.readModFile(dirs, `$moddir$${LIVE_LINK_MOD}/modDesc.xml`));
    const zip = liveLinkModZip();
    let bundled = '';
    try {
        const entries = zip ? modFiles.readZipDirectory(zip) : null;
        const entry = entries && entries.get('moddesc.xml');
        bundled = entry ? liveLinkDescVersion(modFiles.readZipEntry(zip, entry)) : '';
    } catch (e) { /* the version check is optional */ }
    const live = readLiveLink(farm);
    let state;
    if (live && live.writing && live.unsupported) state = 'format';
    else if (live && live.writing && live.otherMap) state = 'otherMap';
    else if (live && live.fresh && !autoSyncSetting(farm)) state = 'off';
    else if (live && live.fresh && bundled && liveLinkCompareVersions(live.modVersion, bundled) < 0) state = 'oldRunning';
    else if (live && live.fresh) state = 'live';
    else if (!installed) state = 'missing';
    else if (bundled && liveLinkCompareVersions(installed, bundled) < 0) state = 'old';
    else if (!activeModsInSave(farm.saveGamePath).has(LIVE_LINK_MOD)) state = 'inactive';
    else state = 'idle';
    return { state, installed, bundled, modsDir: dirs[0] || null, zip, live };
}

// Farm settings → Savegame: what the mod is doing and how to install it.
function renderLiveLinkSettings(farm) {
    const box = document.getElementById('live-link-info');
    if (!box) return;
    const s = liveLinkStatus(farm);
    if (s.state === 'nosave') { box.hidden = true; return; }
    box.hidden = false;
    const icon = { live: 'fa-circle-check', off: 'fa-circle-pause', idle: 'fa-circle-pause', inactive: 'fa-circle-exclamation', format: 'fa-circle-exclamation', otherMap: 'fa-circle-exclamation', old: 'fa-circle-up', oldRunning: 'fa-circle-up', missing: 'fa-circle-info' }[s.state];
    const running = s.live && s.live.modVersion;
    let detail = t('liveState_' + s.state)
        .replace('{version}', (s.state === 'oldRunning' ? running : s.installed) || '')
        .replace('{bundled}', s.bundled || '')
        .replace('{map}', (s.live && s.live.mapTitle) || '');
    if (s.state === 'idle' && s.live) detail += ' ' + t('liveLastData').replace('{time}', new Date(s.live.mtime).toLocaleString(currentLang));
    if ((s.state === 'live' || s.state === 'oldRunning') && s.live.errors) detail += ' ' + t('liveModErrors').replace('{list}', s.live.errors);
    box.innerHTML = `
        <span>${escapeHtml(t('liveSettingsTitle'))}</span>
        <p class="live-link-state is-${s.state}"><i class="fa-solid ${icon}" aria-hidden="true"></i> ${escapeHtml(detail)}</p>
        <small class="settings-hint">${escapeHtml(t('liveSettingsHint'))}</small>
        <div class="live-link-actions">
            ${s.zip ? `<button type="button" class="settings-btn" data-live-act="zip"><i class="fa-solid fa-file-zipper" aria-hidden="true"></i> ${escapeHtml(t('liveShowModFile'))}</button>` : ''}
            ${s.modsDir ? `<button type="button" class="settings-btn" data-live-act="mods"><i class="fa-solid fa-folder-open" aria-hidden="true"></i> ${escapeHtml(t('liveOpenModsFolder'))}</button>` : ''}
            <button type="button" class="settings-btn" data-live-act="refresh"><i class="fa-solid fa-rotate" aria-hidden="true"></i> ${escapeHtml(t('liveCheckAgain'))}</button>
        </div>
        ${liveHistorySettingsHtml(farm)}
        ${liveOffspringSettingsHtml(farm)}`;
    box.onclick = (e) => {
        const btn = e.target.closest('[data-live-act]');
        if (!btn) return;
        const act = btn.dataset.liveAct;
        const { shell } = require('electron');
        if (act === 'zip' && s.zip) shell.showItemInFolder(s.zip);
        else if (act === 'mods' && s.modsDir) shell.openPath(s.modsDir);
        else if (act === 'refresh') renderLiveLinkSettings(getAllFarms().find(f => f.id === farm.id) || farm);
        else if (act === 'clearHistory') {
            const now = getAllFarms().find(f => f.id === farm.id) || farm;
            removeLinkHistory(now);
            renderLiveLinkSettings(now);
        }
        else if (act === 'clearOffspring') {
            const now = getAllFarms().find(f => f.id === farm.id) || farm;
            delete now.offspringCalibration;
            saveFarmData(now, { touch: false });
            renderLiveLinkSettings(now);
        }
    };
}

// Days and months the Link filled into the monthly history, with a way out.
function liveHistorySettingsHtml(farm) {
    const n = linkHistoryCounts(farm);
    if (!n.days && !n.months) return '';
    return `<div class="live-offspring">
        <span>${escapeHtml(t('liveHistoryTitle'))}</span>
        <p class="settings-hint">${escapeHtml(t('liveHistoryRow').replace('{days}', n.days).replace('{months}', n.months))}</p>
        <button type="button" class="settings-btn" data-live-act="clearHistory"><i class="fa-solid fa-eraser" aria-hidden="true"></i> ${escapeHtml(t('liveHistoryClear'))}</button>
    </div>`;
}

// The young per mother measured from the mod's birth log, breed by breed.
function liveOffspringSettingsHtml(farm) {
    const breeds = offspringMeasuredBreeds(farm);
    if (!breeds.length) return '';
    const cal = farm.offspringCalibration;
    const rows = breeds.map(st => {
        const m = cal[st];
        const per = m.mothers > 0 ? (m.young / m.mothers).toLocaleString(FIN_LOCALE(), { maximumFractionDigits: 2 }) : '–';
        const used = !!measuredOffspring(farm, st);
        return `<li>${escapeHtml(formatAnimalName(st))}: ${escapeHtml(t('liveOffspringRow').replace('{n}', per).replace('{births}', m.births).replace('{mothers}', m.mothers))}${used ? '' : ` <small>(${escapeHtml(m.mods !== animalModsKey(farm) ? t('liveOffspringOtherMods') : t('liveOffspringTooFew'))})</small>`}</li>`;
    }).join('');
    return `<div class="live-offspring">
        <span>${escapeHtml(t('liveOffspringTitle'))}</span>
        <ul>${rows}</ul>
        <button type="button" class="settings-btn" data-live-act="clearOffspring"><i class="fa-solid fa-eraser" aria-hidden="true"></i> ${escapeHtml(t('liveOffspringClear'))}</button>
    </div>`;
}
