// AFC editor: edits what each breed eats and gives in AnimalFoodCalculator's
// xmls/animals.xml, inside FS25_AnimalFoodCalculator.zip in the mods folder.
// A classic <script> after mod-manager.js; the logic is in afc-editor-core.js.
// Opened from the breeding planner (Livestock) when the farm's save has
// AnimalFoodCalculator on, and from Settings → Developer with `npm start`.
// Every saved curve is also kept in Documents\Farmer Planner\afc-editor\
// changes.json, to put back on a new version of the mod.
// Safeguards: an explanation the first time; the zip the save loads
// (locateMod); a fixed copy of each mod version before its first change;
// the game checked after the player confirms; leftovers of a stopped save
// cleared; unsaved edits asked about on leaving and on closing the app;
// values kept between 0 and 10 × the mod's or the base game's, with undo;
// a warning when AFC doesn't follow its own curves (referenceSource);
// the planner's curves read again after a save.
const afcCore = require('./afc-editor-core');

const afcEd = {
    zip: null,          // path of the mod zip
    version: '',
    xml: null,          // animals.xml as in the zip
    breeds: [],         // afcParseAnimals(xml)
    sel: null,          // subType shown
    filter: '',
    edits: {},          // curveId -> keys, only curves changed and not saved
    busy: false,
    message: null,      // { text, error }
    // Herd comparison: which farm's prices, AFC scale and barns; one breed or
    // the farm's whole herd; the breed's head count and age.
    farmId: null,
    farmCtx: null,      // afcEdFarmContext() of farmId
    scope: 'breed',
    period: 'year',     // the comparison per 'month' or per 'year'
    eas: true,          // count EnhancedAnimalSystem's lactation when the farm has it
    count: 10,
    age: 24,
    open: new Set(),    // curve ids whose point table is open
    closedGroups: new Set(),
    undo: [],           // edits before each change (JSON), the last 50
    picked: new Set(),  // more breeds the curve buttons change too (besides sel)
    clipboard: null,    // { from: subType, label, curves: { 'group|tag|fill': keys } }
    zipNote: null,      // translation key when the zip isn't the one the save loads
    fromPlanner: false, // opened from the breeding planner: back to it on close
    closingApp: false
};
const AFC_ED_UNDO_MAX = 50;
const AFC_ED_MAX_FACTOR = 10;   // no value above 10 × the mod's or the base game's curve

function afcEdDataPath(...parts) {
    return path.join(appDataDir, ...parts);
}
const AFC_ED_BACKUPS = () => afcEdDataPath('backups', 'afc-mod');
const AFC_ED_CHANGES = () => afcEdDataPath('afc-editor', 'changes.json');

function afcEdReadChanges() {
    try {
        const c = JSON.parse(fs.readFileSync(AFC_ED_CHANGES(), 'utf-8'));
        return c && typeof c.curves === 'object' ? c : { curves: {} };
    } catch { return { curves: {} }; }
}

function afcEdWriteChanges(changes) {
    fs.mkdirSync(path.dirname(AFC_ED_CHANGES()), { recursive: true });
    fs.writeFileSync(AFC_ED_CHANGES(), JSON.stringify(changes, null, 2), 'utf-8');
}

// The mod zip: the copy the farm's save loads (the same search as for every
// mod), else the one picked before, else the game's mods folder (or the
// folder gameSettings.xml points the game at) — then with a note, as it may
// not be the copy the game runs.
function afcEdFindZip(farm) {
    afcEd.zipNote = null;
    if (farm && farm.saveGamePath) {
        let dir = null;
        try { dir = require('./mod-locator').locateMod(farm.saveGamePath, afcCore.AFC_EDITOR_MOD); } catch (e) { console.warn(e); }
        if (dir) {
            const zip = path.join(dir, afcCore.AFC_EDITOR_MOD + '.zip');
            if (fs.existsSync(zip)) return zip;
            afcEd.zipNote = 'afcEdUnzipped';
            return null;
        }
        afcEd.zipNote = 'afcEdZipGuess';
    }
    const saved = getSetting('afcEditorZip');
    if (saved && fs.existsSync(saved)) return saved;
    const gameDir = tlGameDir();
    const dirs = [path.join(gameDir, 'mods')];
    const ov = mmCore.readOverride(gameDir);
    if (ov && ov.active && ov.directory) dirs.unshift(ov.directory);
    for (const d of dirs) {
        const zip = path.join(d, afcCore.AFC_EDITOR_MOD + '.zip');
        if (fs.existsSync(zip)) return zip;
    }
    return null;
}

function afcEdLoad(zip) {
    afcEd.zip = zip;
    afcEd.xml = null;
    afcEd.breeds = [];
    afcEd.edits = {};
    afcEd.undo = [];
    if (!zip) return;
    const left = afcCore.afcCleanLeftovers(zip);
    if (left.length) afcEd.message = { text: t('afcEdLeftovers'), error: false };
    try {
        const r = afcCore.afcReadZip(zip);
        afcEd.xml = r.xml;
        afcEd.version = r.version;
        afcEd.breeds = afcCore.afcParseAnimals(r.xml);
    } catch (e) {
        afcEd.message = { text: t('afcEdReadError').replace('{msg}', e.message), error: true };
    }
    if (!afcEd.breeds.some(b => b.subType === afcEd.sel)) afcEd.sel = afcEd.breeds.length ? afcEd.breeds[0].subType : null;
}

// opts: { farmId, subType, fromPlanner }.
function afcEdOpen(opts = {}) {
    const view = document.getElementById('afced-view');
    if (!view) return;
    // Hide whichever screen is open (start screen or a farm) and remember it for the way back.
    afcEd.returnTo = plannerView && plannerView.style.display !== 'none' && currentFarmId != null ? 'planner' : 'dashboard';
    if (dashboardView) dashboardView.style.display = 'none';
    if (plannerView) plannerView.style.display = 'none';
    view.hidden = false;
    afcEd.message = null;
    afcEd.fromPlanner = !!opts.fromPlanner;
    const farmId = opts.farmId != null ? opts.farmId : getSetting('afcEditorFarm');
    afcEdPickFarm(farmId);
    afcEdLoad(afcEdFindZip(afcEd.farmCtx ? afcEd.farmCtx.farm : null));
    if (opts.subType && afcEd.breeds.some(b => b.subType === opts.subType)) afcEd.sel = opts.subType;
    afcEdHerdDefaults();
    afcEdRender();
}

// The editor is for farms whose save runs AnimalFoodCalculator.
function afcEdAvailable(farm) {
    return !!(farm && farm.saveGamePath && afcActive(farm));
}

// From the breeding planner: what it does, the first time, then the editor on that breed.
async function afcEdOpenFromPlanner(farm, subType) {
    if (!afcEdAvailable(farm) && !IS_DEV_BUILD) return;
    if (getSetting('afcEditorIntroSeen') !== '1') {
        const ok = await showConfirm({ title: t('afcEdIntroTitle'), body: t('afcEdIntro'), confirmText: t('afcEdIntroGo'), icon: 'fa-sliders' });
        if (!ok) return;
        setSetting('afcEditorIntroSeen', '1');
    }
    setSetting('afcEditorFarm', farm.id);
    afcEdOpen({ farmId: farm.id, subType, fromPlanner: true });
}

// ---------- the farm to compare with ----------
function afcEdFarms() {
    return getAllFarms().filter(f => f.saveGamePath || f.devMarket);
}

// Prices (year average per 1000 l), AFC's scale and curve source, feed plan and barns of a farm.
function afcEdFarmContext(farm) {
    if (!farm) return null;
    const market = getFarmMarket(farm);
    const prices = {};
    Object.keys((market && market.prices) || {}).forEach(ft => {
        const vals = market.prices[ft].filter(v => v != null);
        if (vals.length) prices[ft] = vals.reduce((s, v) => s + v, 0) / vals.length;
    });
    let mods = null;
    try { mods = farm.saveGamePath ? readAnimalMods(farm.saveGamePath, disabledModsOf(farm)) : null; }
    catch (e) { console.warn('AFC editor: animal mods of the farm unreadable', e); }
    const afc = mods && mods.afc;
    return { farm, prices, hasPrices: Object.keys(prices).length > 0, afc, eas: (mods && mods.eas) || null, scale: afc ? afc.scale : 1, plan: getFeedPlan(farm) };
}

function afcEdPickFarm(id) {
    const farms = afcEdFarms();
    const farm = farms.find(f => String(f.id) === String(id)) || null;
    afcEd.farmId = farm ? farm.id : null;
    afcEd.farmCtx = afcEdFarmContext(farm);
    if (!farm && afcEd.scope === 'farm') afcEd.scope = 'breed';
}

// Head count and age of the breed: the farm's herd of it when it has one.
function afcEdHerdDefaults() {
    const farm = afcEd.farmCtx && afcEd.farmCtx.farm;
    let heads = 0, ageSum = 0;
    ((farm && farm.animalBuildings) || []).forEach(b => (b.clusters || []).forEach(c => {
        if (c.subType !== afcEd.sel) return;
        heads += c.numAnimals;
        ageSum += c.age * c.numAnimals;
    }));
    afcEd.count = heads || 10;
    afcEd.age = heads ? Math.round(ageSum / heads) : 24;
}

// The species of a breed: the mod's <animal type>, else the planner's guess.
function afcEdTypeOf(subType) {
    const b = afcEd.breeds.find(x => x.subType === subType);
    return (b && b.type) || animalTypeOf(subType);
}

// The ration a group eats on the farm (default ration of the species without a farm).
// A mixer ration can only be read for the farm open in the planner.
function afcEdRation(subType, barnId) {
    const ctx = afcEd.farmCtx;
    const type = afcEdTypeOf(subType);
    const plan = ctx ? ctx.plan : getFeedPlan(null);
    const r = type ? resolveRation(type, plan, barnId) : null;
    const asked = barnId != null && plan.barnRations && plan.barnRations[barnId] ? plan.barnRations[barnId][type] : plan.rations[type];
    const mixerLost = !!(asked && String(asked).startsWith('mixer:') && (!ctx || ctx.farm.id !== currentFarmId));
    return { ration: r, mixerLost };
}

// EAS lactation factors of a group's next 12 months (null when EAS isn't counted).
// A group typed in has no breeding state of its own: it's taken as inseminated,
// having calved already once it's old enough to breed.
function afcEdEasMonths(c) {
    const eas = afcEd.eas && afcEd.farmCtx && afcEd.farmCtx.eas;
    if (!eas) return null;
    const type = afcEdTypeOf(c.subType);
    const def = getReproductionDef(c.subType);
    const minAge = def ? parseFloat(def.minAgeMonth) || 0 : 0;
    const state = 'hadABirth' in c ? c : { ...c, hadABirth: c.age >= minAge, isInseminated: true, monthsSinceLastBirth: 0, reproduction: 0 };
    return projectedClusterMonths(state).map(m => {
        const milk = easMilkFactor(eas, type, m);
        return { food: easFoodFactor(eas, type, m), milk: milk === null ? 1 : milk };
    });
}

// The groups the comparison counts: the breed typed in, or every group of the farm's barns.
function afcEdHerdGroups() {
    const out = { groups: [], mixerLost: false, barns: [] };
    const push = (id, c, barnId) => {
        const { ration, mixerLost } = afcEdRation(c.subType, barnId);
        if (mixerLost) out.mixerLost = true;
        out.groups.push({
            id, subType: c.subType, numAnimals: c.numAnimals, age: c.age,
            efficiency: ration ? ration.efficiency / 100 : 1,
            ingredients: ration ? ration.ingredients : null, absolute: !!(ration && ration.absolute),
            months: afcEdEasMonths(c)
        });
    };
    if (afcEd.scope === 'farm' && afcEd.farmCtx) {
        const farm = afcEd.farmCtx.farm;
        (farm.animalBuildings || []).forEach(b => {
            out.barns.push({ id: String(b.id), name: buildingDisplayName(farm, b) });
            (b.clusters || []).forEach((c, i) => push(b.id + '#' + i, c, b.id));
        });
    } else if (afcEd.sel) {
        const farm = afcEd.farmCtx && afcEd.farmCtx.farm;
        const barn = ((farm && farm.animalBuildings) || []).find(b => (b.clusters || []).some(c => c.subType === afcEd.sel));
        push('breed', { subType: afcEd.sel, numAnimals: afcEd.count, age: afcEd.age }, barn ? barn.id : null);
    }
    return out;
}

// One comparison: the mod's curves, the editor's, and the base game's.
function afcEdHerdResult() {
    const { groups, mixerLost, barns } = afcEdHerdGroups();
    const byType = new Map(afcEd.breeds.map(b => [b.subType, b]));
    const prices = afcEd.farmCtx ? afcEd.farmCtx.prices : {};
    const scale = afcEd.farmCtx ? afcEd.farmCtx.scale : 1;
    const of = keysOf => st => byType.has(st) ? afcCore.afcBreedCurves(byType.get(st), keysOf) : null;
    return {
        mod: afcCore.afcHerdEconomics(groups, of(c => c.keys), prices, scale),
        now: afcCore.afcHerdEconomics(groups, of(afcEdKeys), prices, scale),
        base: afcCore.afcHerdEconomics(groups, st => DEFAULT_ANIMALS[st] || null, prices, scale),
        mixerLost, barns, groups
    };
}

async function afcEdClose() {
    if (afcEd.busy) return;
    const n = afcEdChangedIds().length;
    if (n && !(await showConfirm({ title: t('afcEdTitle'), body: t('afcEdLeaveUnsaved').replace('{n}', n), danger: true }))) return;
    afcEd.edits = {};
    afcEd.undo = [];
    afcEd.picked.clear();
    afcEd.clipboard = null;
    document.getElementById('afced-view').hidden = true;
    // Back to the screen it was opened from — never the start screen over an open farm.
    if (afcEd.returnTo === 'planner' && currentFarmId != null && plannerView) {
        plannerView.style.display = 'flex';
        if (afcEd.fromPlanner && typeof showPlannerView === 'function' && getCurrentFarm()) showPlannerView('breednorms');
    } else if (dashboardView) dashboardView.style.display = 'flex';
}

// Undo: the edits as they were before each change.
function afcEdRemember() {
    afcEd.undo.push(JSON.stringify(afcEd.edits));
    if (afcEd.undo.length > AFC_ED_UNDO_MAX) afcEd.undo.shift();
}
function afcEdUndo() {
    if (!afcEd.undo.length) return;
    afcEd.edits = JSON.parse(afcEd.undo.pop());
    afcEd.message = null;
}

// The highest value a curve may take: 10 × the larger of the mod's and the base game's.
function afcEdLimit(curve) {
    const base = afcEdBaseKeys(afcEdBreedOf(curve), curve) || [];
    const top = Math.max(0, ...curve.keys.map(k => k.value), ...base.map(k => k.value));
    return top > 0 ? top * AFC_ED_MAX_FACTOR : Infinity;
}
function afcEdOverLimit(curve, keys) {
    const limit = afcEdLimit(curve);
    return keys.some(k => k.value > limit);
}
function afcEdTooBig(curve, keys) {
    const limit = afcEdLimit(curve);
    if (!keys.some(k => k.value > limit)) return false;
    afcEd.message = { text: t('afcEdTooBig').replace('{max}', afcEdNum(limit)).replace('{x}', AFC_ED_MAX_FACTOR), error: true };
    return true;
}

function afcEdCurve(id) {
    for (const b of afcEd.breeds) for (const c of b.curves) if (c.id === id) return c;
    return null;
}

// The curve as it is now in the editor (edited or as in the file).
function afcEdKeys(curve) {
    return afcEd.edits[curve.id] || curve.keys;
}

function afcEdChangedIds() {
    return Object.keys(afcEd.edits).filter(id => {
        const c = afcEdCurve(id);
        return c && !afcCore.afcSameKeys(afcCore.afcCleanKeys(afcEd.edits[id]), c.keys);
    });
}

function afcEdSetKeys(curve, keys) {
    afcEd.edits[curve.id] = keys;
    if (afcCore.afcSameKeys(afcCore.afcCleanKeys(keys), curve.keys) && keys.length === curve.keys.length) delete afcEd.edits[curve.id];
}

// The base game's curve for the same breed and fill type, to compare with.
function afcEdFillType(curve) {
    return afcCore.afcCurveFillType(curve);
}
function afcEdBaseKeys(subType, curve) {
    const d = DEFAULT_ANIMALS[subType];
    if (!d) return null;
    if (curve.group === 'input') return d[curve.tag] || null;
    if (curve.group === 'price') return (d.prices || {})[curve.tag] || null;
    return (d.production || {})[afcEdFillType(curve)] || null;
}
function afcEdCurveLabel(curve) {
    if (curve.group === 'input' && afcCore.AFC_EDITOR_INPUTS.includes(curve.tag)) return t('breedNorm_' + curve.tag);
    if (curve.group === 'price') return t('afcEdPrice_' + curve.tag);
    return formatFillType(afcEdFillType(curve));
}

// A base game curve as editor points. The game writes a jump as two points at
// one age (milk 0 → 150 at 12 months); the editor keeps one point per age, so
// the first of them moves a month earlier (a one-month ramp instead).
function afcEdBaseCopy(base) {
    const out = [];
    base.forEach((k, i) => {
        const next = base[i + 1];
        if (next && next.ageMonth === k.ageMonth) {
            const prev = out[out.length - 1];
            if (k.ageMonth - 1 > (prev ? prev.ageMonth : -1)) out.push({ ageMonth: k.ageMonth - 1, value: k.value });
            return;
        }
        out.push({ ageMonth: k.ageMonth, value: k.value });
    });
    return out;
}

// Every curve of a breed (of one group, if given) set to the base game's;
// curves the base game hasn't got stay as they are. -> number of curves set.
function afcEdBreedToBase(subType, group) {
    const breed = afcEd.breeds.find(b => b.subType === subType);
    if (!breed) return 0;
    let n = 0;
    breed.curves.filter(c => !group || c.group === group).forEach(c => {
        const base = afcEdBaseKeys(subType, c);
        if (!base || !base.length) return;
        afcEdSetKeys(c, afcEdBaseCopy(base));
        n++;
    });
    afcEd.message = { text: t('afcEdToBaseDone').replace('{n}', n), error: false };
    return n;
}

// ---------- several breeds at once ----------
// A curve id is SUBTYPE|group|tag|fill; the same curve of another breed has the same tail.
function afcEdBreedOf(curve) {
    return curve.id.split('|')[0];
}
function afcEdTail(curve) {
    return curve.id.split('|').slice(1).join('|');
}
function afcEdMatchCurve(subType, tail) {
    return afcEdCurve(subType + '|' + tail);
}

// The breeds a curve button changes: the one shown, then the picked ones in list order.
function afcEdTargets() {
    if (!afcEd.sel) return [];
    return [afcEd.sel, ...afcEd.breeds.map(b => b.subType).filter(st => st !== afcEd.sel && afcEd.picked.has(st))];
}

// fn(curve) on the same curves (tails) of every target breed; fn returns a
// translation key of why it skipped that curve, or nothing when it changed it.
// -> { done: [subType], skipped: [{ subType, why }] }
function afcEdForTargets(tails, fn) {
    const out = { done: [], skipped: [] };
    afcEdTargets().forEach(st => {
        let changed = false, why = null;
        tails.forEach(tail => {
            const c = afcEdMatchCurve(st, tail);
            const r = c ? fn(c) : 'afcEdSkipNoCurve';
            if (r) why = why || r; else changed = true;
        });
        if (changed) out.done.push(st); else out.skipped.push({ subType: st, why });
    });
    return out;
}

// "Changed 4 of 5 breeds. Skipped: Bull Angus (no such curve)."
function afcEdBatchMessage(r) {
    const all = r.done.length + r.skipped.length;
    let text = t('afcEdBatchDone').replace('{n}', r.done.length).replace('{all}', all);
    if (r.skipped.length) {
        const list = r.skipped.map(s => `${formatAnimalName(s.subType)} (${t(s.why || 'afcEdSkipNoCurve').replace('{x}', AFC_ED_MAX_FACTOR)})`).join(', ');
        text += ' ' + t('afcEdBatchSkipped').replace('{list}', list);
    }
    afcEd.message = { text, error: !r.done.length };
}

// A curve button on every target breed: 'mult' (by x), 'base' or 'reset'.
// One undo step; nothing changed → no step and the reason shown.
function afcEdCurveAction(act, curve, x) {
    const tail = afcEdTail(curve);
    afcEdRemember();
    const r = afcEdForTargets([tail], c => {
        if (act === 'reset') { delete afcEd.edits[c.id]; return null; }
        if (act === 'base') {
            const base = afcEdBaseKeys(afcEdBreedOf(c), c);
            if (!base || !base.length) return 'afcEdSkipNoBase';
            afcEdSetKeys(c, afcEdBaseCopy(base));
            return null;
        }
        const scaled = afcEdKeys(c).map(k => ({ ageMonth: k.ageMonth, value: Math.round(k.value * x * 10000) / 10000 }));
        if (afcEdOverLimit(c, scaled)) return 'afcEdSkipLimit';
        afcEdSetKeys(c, scaled);
        return null;
    });
    if (!r.done.length) afcEd.undo.pop();
    if (r.done.length + r.skipped.length > 1) afcEdBatchMessage(r);
    else if (r.skipped.length && r.skipped[0].why === 'afcEdSkipLimit') {
        const scaled = afcEdKeys(curve).map(k => ({ ageMonth: k.ageMonth, value: k.value * x }));
        afcEdTooBig(curve, scaled);
    }
    return r;
}

// "As in the base game" for a group or the whole breed, on every target breed.
function afcEdBreedsToBase(group) {
    const targets = afcEdTargets();
    afcEdRemember();
    const r = { done: [], skipped: [] };
    let curves = 0;
    targets.forEach(st => {
        const n = afcEdBreedToBase(st, group);
        curves += n;
        if (n) r.done.push(st); else r.skipped.push({ subType: st, why: 'afcEdSkipNoBase' });
    });
    if (!r.done.length) afcEd.undo.pop();
    if (targets.length > 1) afcEdBatchMessage(r);
    else afcEd.message = { text: t('afcEdToBaseDone').replace('{n}', curves), error: false };
    return r;
}

// Copy: one curve, a group or the whole breed shown, as it is now in the editor.
function afcEdCopy(curves, label) {
    const out = {};
    curves.forEach(c => { out[afcEdTail(c)] = afcEdKeys(c).map(k => ({ ...k })); });
    afcEd.clipboard = { from: afcEd.sel, label, curves: out };
    afcEd.message = { text: t('afcEdCopied').replace('{what}', label).replace('{breed}', formatAnimalName(afcEd.sel)), error: false };
}

// Paste onto every target breed: the same curves by tail; missing ones and
// ones over the limit are skipped. One undo step.
function afcEdPaste() {
    const clip = afcEd.clipboard;
    if (!clip) return null;
    afcEdRemember();
    const r = afcEdForTargets(Object.keys(clip.curves), c => {
        const keys = afcCore.afcCleanKeys(clip.curves[afcEdTail(c)]);
        if (afcEdOverLimit(c, keys)) return 'afcEdSkipLimit';
        afcEdSetKeys(c, keys);
        return null;
    });
    if (!r.done.length) afcEd.undo.pop();
    afcEdBatchMessage(r);
    return r;
}

// ---------- render ----------
function afcEdRender() {
    afcEdRenderSide();
    afcEdRenderMain();
}

function afcEdRenderSide() {
    const side = document.getElementById('afced-side');
    if (!side) return;
    const changed = new Set(afcEdChangedIds().map(id => id.split('|')[0]));
    const nChanged = afcEdChangedIds().length;
    const mine = Object.keys(afcEdReadChanges().curves).length;
    const backups = afcCore.afcBackupList(AFC_ED_BACKUPS());
    const q = afcEd.filter.trim().toLowerCase();
    const byType = {};
    afcEd.breeds.forEach(b => {
        const name = String(formatAnimalName(b.subType));
        if (q && !b.subType.toLowerCase().includes(q) && !name.toLowerCase().includes(q)) return;
        (byType[b.type] = byType[b.type] || []).push({ b, name });
    });
    const dis = afcEd.busy ? 'disabled' : '';
    const targets = new Set(afcEdTargets());
    side.innerHTML = `
        <p class="settings-hint">${escapeHtml(t('afcEdForAll'))}</p>
        ${afcEd.zipNote ? `<p class="afced-msg is-error" role="status">${escapeHtml(t(afcEd.zipNote))}</p>` : ''}
        <div class="afced-zip">
            <strong>${escapeHtml(t('afcEdZip'))}</strong>
            <span class="afced-path">${afcEd.zip ? escapeHtml(afcEd.zip) : escapeHtml(t('afcEdNoZip'))}</span>
            ${afcEd.version ? `<span class="afced-meta">${escapeHtml(t('afcEdVersion').replace('{v}', afcEd.version))}</span>` : ''}
            <button type="button" class="settings-btn" data-act="zip" ${dis}>${escapeHtml(t('afcEdChooseZip'))}</button>
        </div>
        ${afcEd.message ? `<p class="afced-msg ${afcEd.message.error ? 'is-error' : ''}" role="status">${escapeHtml(afcEd.message.text)}</p>` : ''}
        <div class="tl-row">
            <button type="button" class="settings-btn is-active" data-act="save" ${nChanged && !afcEd.busy ? '' : 'disabled'}>${escapeHtml(t('afcEdSave').replace('{n}', nChanged))}</button>
            <button type="button" class="settings-btn" data-act="discard" ${nChanged && !afcEd.busy ? '' : 'disabled'}>${escapeHtml(t('afcEdDiscard'))}</button>
            <button type="button" class="settings-btn" data-act="undo" ${afcEd.undo.length && !afcEd.busy ? '' : 'disabled'}><i class="fa-solid fa-rotate-left" aria-hidden="true"></i> ${escapeHtml(t('afcEdUndo'))}</button>
        </div>
        <input type="text" class="afced-filter" placeholder="${escapeHtml(t('afcEdFilter'))}" value="${escapeHtml(afcEd.filter)}">
        ${targets.size > 1 ? `<div class="afced-picked" role="status">
            <span>${escapeHtml(t('afcEdPicked').replace('{n}', targets.size))}</span>
            <button type="button" class="btn btn--secondary btn--sm" data-act="clear-picked">${escapeHtml(t('afcEdPickedClear'))}</button>
        </div>` : ''}
        <div class="afced-breeds">
            ${Object.keys(byType).map(type => {
                const list = byType[type];
                const n = list.filter(({ b }) => targets.has(b.subType)).length;
                const typeName = formatAnimalName(type);
                return `<label class="afced-type">
                    <input type="checkbox" class="fp-check afced-pick-type" data-type="${escapeHtml(type)}" ${n === list.length ? 'checked' : ''} data-mixed="${n > 0 && n < list.length ? '1' : ''}" aria-label="${escapeHtml(t('afcEdPickType').replace('{type}', typeName))}">
                    <span>${escapeHtml(typeName)}</span>
                </label>` + list.map(({ b, name }) => `
                <div class="afced-breed-row">
                    <input type="checkbox" class="fp-check afced-pick" data-sub="${escapeHtml(b.subType)}" ${targets.has(b.subType) ? 'checked' : ''} ${b.subType === afcEd.sel ? 'disabled' : ''} aria-label="${escapeHtml(t('afcEdPickBreed').replace('{name}', name))}">
                    <button type="button" class="afced-breed ${b.subType === afcEd.sel ? 'is-active' : ''}" data-sub="${escapeHtml(b.subType)}">
                        <span>${escapeHtml(name)}</span><small>${escapeHtml(b.subType)}</small>${changed.has(b.subType) ? '<i class="fa-solid fa-circle afced-dot" aria-hidden="true"></i>' : ''}
                    </button>
                </div>`).join('');
            }).join('')}
        </div>
        <div class="afced-box">
            <strong>${escapeHtml(t('afcEdMyChanges'))}</strong>
            <p class="settings-hint">${escapeHtml(t('afcEdMyChangesHint'))}</p>
            <div class="tl-row">
                <button type="button" class="settings-btn" data-act="mine" ${mine && afcEd.xml && !afcEd.busy ? '' : 'disabled'}>${escapeHtml(t('afcEdApplyMine').replace('{n}', mine))}</button>
                <button type="button" class="settings-btn" data-act="export" ${mine ? '' : 'disabled'}>${escapeHtml(t('afcEdExport'))}</button>
                <button type="button" class="settings-btn" data-act="import" ${afcEd.xml && !afcEd.busy ? '' : 'disabled'}>${escapeHtml(t('afcEdImport'))}</button>
            </div>
        </div>
        <div class="afced-box">
            <strong>${escapeHtml(t('afcEdBackups'))}</strong>
            ${backups.length ? `<div class="tl-row">
                <select class="afced-backup">${backups.map(f => `<option value="${escapeHtml(f)}">${escapeHtml(path.basename(f))}</option>`).join('')}</select>
                <button type="button" class="settings-btn" data-act="restore" ${afcEd.zip && !afcEd.busy ? '' : 'disabled'}>${escapeHtml(t('afcEdRestore'))}</button>
            </div>` : `<p class="settings-hint">${escapeHtml(t('afcEdNoBackups'))}</p>`}
        </div>`;
    side.querySelectorAll('.afced-pick-type[data-mixed="1"]').forEach(el => { el.indeterminate = true; });
}

// A species box picks (or drops) every breed of it shown in the list; the breed shown stays.
function afcEdPickType(type, on) {
    const q = afcEd.filter.trim().toLowerCase();
    afcEd.breeds.filter(b => b.type === type).forEach(b => {
        const name = String(formatAnimalName(b.subType)).toLowerCase();
        if (q && !b.subType.toLowerCase().includes(q) && !name.includes(q)) return;
        if (on) afcEd.picked.add(b.subType); else afcEd.picked.delete(b.subType);
    });
}

function afcEdNum(v) {
    return afcCore.afcCleanKeys([{ ageMonth: 0, value: v }]).length ? String(Math.round(v * 10000) / 10000) : '';
}

// A value of a curve for reading (not for the inputs): 2 decimals, local format.
function afcEdFmt(v) {
    return Number.isFinite(v) ? v.toLocaleString(FIN_LOCALE(), { maximumFractionDigits: 2 }) : '–';
}

// How far a value is from the base game's, in whole percent (−81 = 81 % less).
// null when there is nothing to compare with: no base value, a base of 0, or
// an amount on the other side of zero (a loss against a profit).
function afcEdPct(value, base) {
    if (!Number.isFinite(value) || !Number.isFinite(base) || Math.abs(base) < 1e-9) return null;
    if (value !== 0 && Math.sign(value) !== Math.sign(base)) return null;
    return Math.round((value - base) / Math.abs(base) * 100);
}

// The small neutral badge with that percent: "−81 %", "+12 %", "0 %".
function afcEdPctBadge(value, base) {
    const p = afcEdPct(value, base);
    if (p === null) return '';
    const text = (p > 0 ? '+' : p < 0 ? '−' : '') + Math.abs(p).toLocaleString(FIN_LOCALE()) + ' %';
    return `<span class="afced-pct" title="${escapeHtml(t('afcEdPctTitle').replace('{p}', text))}">${text}</span>`;
}

// The icon of what a curve or a table row is about (the barn balance's icons).
function afcEdIconHtml(fillType) {
    if (!fillType) return `<span class="barn-stat-icon barn-stat-icon--product" aria-hidden="true"><i class="fa-solid fa-coins" aria-hidden="true"></i></span>`;
    return `<span class="barn-stat-icon barn-stat-icon--${fillIconTone(fillType)}" aria-hidden="true"><i class="fa-solid ${fillIcon(fillType)}" aria-hidden="true"></i></span>`;
}
function afcEdCurveFill(curve) {
    if (curve.group === 'price') return null;
    if (curve.group === 'input') return String(curve.tag).toUpperCase();
    return afcEdFillType(curve);
}

// The three lines' key, the same in the table and above the charts.
function afcEdLegendHtml() {
    const item = (cls, key) => `<span class="afced-key"><span class="afced-swatch afced-swatch--${cls}" aria-hidden="true"></span>${escapeHtml(t(key))}</span>`;
    return `<div class="afced-legend">${item('now', 'afcEdColNow')}${item('file', 'afcEdColMod')}${item('base', 'afcEdColBase')}</div>`;
}

// The curve now (line, area under it), as in the mod (dashed) and in the base
// game (dotted), on a light grid; the herd's age marked. Labels are HTML over
// the SVG, which stretches to the card's width.
function afcEdChartHtml(now, file, base, age) {
    const all = [now, file, base || []].flat();
    if (!all.length) return '';
    const W = 420, H = 120;
    const maxA = Math.max(12, age || 0, ...all.map(k => k.ageMonth)) * 1.1;
    const topV = Math.max(1e-9, ...all.map(k => k.value));
    const maxV = topV * 1.15;
    const X = a => (a / maxA * W).toFixed(1), Y = v => (H - v / maxV * H).toFixed(1);
    const ext = keys => [...keys, { ageMonth: maxA, value: keys[keys.length - 1].value }];
    const pts = keys => keys && keys.length ? ext(keys).map(k => `${X(k.ageMonth)},${Y(k.value)}`).join(' ') : '';
    const area = now.length ? `0,${H} ${X(0)},${Y(now[0].value)} ${pts(now)} ${W},${H}` : '';
    const grid = [0.25, 0.5, 0.75].map(f => `<line class="afced-grid-line" x1="0" x2="${W}" y1="${(H * f).toFixed(1)}" y2="${(H * f).toFixed(1)}"/>`).join('');
    const showAge = age != null && age <= maxA;
    const agePct = showAge ? age / maxA * 100 : 0;
    return `<div class="afced-chart-wrap">
        <svg class="afced-chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">
            ${grid}
            ${area ? `<polygon class="afced-area-now" points="${area}"/>` : ''}
            ${base ? `<polyline class="afced-line-base" points="${pts(base)}"/>` : ''}
            <polyline class="afced-line-file" points="${pts(file)}"/>
            <polyline class="afced-line-now" points="${pts(now)}"/>
            ${showAge ? `<line class="afced-age-line" x1="${X(age)}" x2="${X(age)}" y1="0" y2="${H}"/>` : ''}
        </svg>
        <span class="afced-axis-max">${escapeHtml(afcEdFmt(topV))}</span>
        ${showAge ? `<span class="afced-age-label" style="left:${agePct.toFixed(1)}%">${escapeHtml(t('afcEdMonthsShort').replace('{n}', age))}</span>` : ''}
    </div>
    <div class="afced-axis"><span>0</span><span>${escapeHtml(t('afcEdMonthsShort').replace('{n}', Math.round(maxA / 1.1)))}</span></div>`;
}

function afcEdCurveHtml(subType, curve) {
    const keys = afcEdKeys(curve);
    const base = afcEdBaseKeys(subType, curve);
    const fileAt = age => { const k = curve.keys.find(x => x.ageMonth === age); return k ? afcEdNum(k.value) : '–'; };
    const baseAt = age => base && base.length ? afcEdNum(interpolateNeedCurve(base, age)) : '–';
    const edited = !!afcEd.edits[curve.id];
    const id = escapeHtml(curve.id);
    const age = afcEd.age;
    const at = k => k && k.length ? afcCore.afcCurveAt(k, age) : null;
    const vNow = at(keys), vMod = at(curve.keys), vBase = base && base.length ? interpolateNeedCurve(base, age) : null;
    const val = (cls, key, v, badge) => `<span class="afced-val afced-val--${cls}"><span class="afced-swatch afced-swatch--${cls}" aria-hidden="true"></span>${escapeHtml(t(key))} <b>${escapeHtml(afcEdFmt(v))}</b>${badge || ''}</span>`;
    const hasBase = !!(base && base.length);
    // With more breeds picked the buttons change them all, so they stay on.
    const targets = afcEdTargets();
    const multi = targets.length > 1;
    const anyEdited = targets.some(st => afcEd.edits[st + '|' + afcEdTail(curve)]);
    return `<section class="afced-curve ${edited ? 'is-edited' : ''}" data-curve="${id}">
        <header class="afced-curve-head">
            ${afcEdIconHtml(afcEdCurveFill(curve))}
            <h3>${escapeHtml(afcEdCurveLabel(curve))}${curve.fillType ? ` <small>${escapeHtml(curve.fillType)}</small>` : ''}</h3>
            ${edited ? `<span class="afced-edited">${escapeHtml(t('afcEdEditedBadge'))}</span>` : ''}
        </header>
        <div class="afced-curve-tools">
            <span class="afced-mult">${escapeHtml(t('afcEdMultiply'))}
                <input type="number" class="afced-mult-x" min="0" step="0.05" value="1" data-k="${id}|mult" aria-label="${escapeHtml(t('afcEdMultiply'))}">
                <button type="button" class="btn btn--secondary btn--sm" data-act="mult">${escapeHtml(t('afcEdApply'))}</button></span>
            <button type="button" class="btn btn--secondary btn--sm" data-act="base" ${multi || (hasBase && !afcCore.afcSameKeys(afcEdBaseCopy(base), keys)) ? '' : 'disabled'} title="${escapeHtml(hasBase ? '' : t('afcEdNoBase'))}">${escapeHtml(t('afcEdToBase'))}</button>
            <button type="button" class="btn btn--secondary btn--sm" data-act="reset" ${anyEdited ? '' : 'disabled'}>${escapeHtml(t('afcEdResetCurve'))}</button>
            <button type="button" class="btn btn--secondary btn--sm afced-copy" data-act="copy" title="${escapeHtml(t('afcEdCopyHint'))}"><i class="fa-regular fa-copy" aria-hidden="true"></i> ${escapeHtml(t('afcEdCopy'))}</button>
        </div>
        ${afcEdChartHtml(keys, curve.keys, base, age)}
        <div class="afced-vals" aria-label="${escapeHtml(t('afcEdAtAge').replace('{age}', age))}">
            <span class="afced-vals-age">${escapeHtml(t('afcEdAtAge').replace('{age}', age))}</span>
            ${val('now', 'afcEdColNow', vNow, hasBase ? afcEdPctBadge(vNow, vBase) : '')}
            ${val('file', 'afcEdColMod', vMod, hasBase ? afcEdPctBadge(vMod, vBase) : '')}
            ${hasBase ? val('base', 'afcEdColBase', vBase) : ''}
        </div>
        <details class="afced-points" data-points="${id}" ${edited || afcEd.open.has(curve.id) ? 'open' : ''}>
        <summary>${escapeHtml(t('afcEdPointsFold').replace('{n}', keys.length))}</summary>
        ${multi ? `<p class="settings-hint">${escapeHtml(t('afcEdPointsOneBreed').replace('{breed}', formatAnimalName(subType)))}</p>` : ''}
        <table class="data-table afced-table"><thead><tr>
            <th>${escapeHtml(t('afcEdAge'))}</th><th>${escapeHtml(t('afcEdValue'))}</th>
            <th>${escapeHtml(t('afcEdInFile'))}</th><th>${escapeHtml(t('afcEdBase'))}</th><th></th>
        </tr></thead><tbody>
            ${keys.map((k, i) => `<tr>
                <td><input type="number" min="0" step="1" class="afced-in" data-row="${i}" data-field="ageMonth" data-k="${id}|${i}|a" value="${afcEdNum(k.ageMonth)}"></td>
                <td><input type="number" min="0" step="any" class="afced-in" data-row="${i}" data-field="value" data-k="${id}|${i}|v" value="${afcEdNum(k.value)}"></td>
                <td class="afced-ref">${fileAt(k.ageMonth)}</td>
                <td class="afced-ref">${baseAt(k.ageMonth)}</td>
                <td><button type="button" class="afced-del" data-act="del" data-row="${i}" title="${escapeHtml(t('afcEdRemovePoint'))}" aria-label="${escapeHtml(t('afcEdRemovePoint'))}"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button></td>
            </tr>`).join('')}
        </tbody></table>
        <button type="button" class="btn btn--dashed btn--sm" data-act="add">${escapeHtml(t('afcEdAddPoint'))}</button>
        </details>
    </section>`;
}

const AFC_ED_GROUP_ICONS = { input: 'fa-bowl-food', output: 'fa-bottle-droplet', price: 'fa-coins' };
const AFC_ED_GROUP_LABELS = { input: 'afcEdIntake', output: 'afcEdOutput', price: 'afcEdPrices' };

// Above the curves when more breeds are picked: which ones the buttons change.
function afcEdBatchHtml() {
    const targets = afcEdTargets();
    if (targets.length < 2) return '';
    return `<details class="afced-batch">
        <summary><i class="fa-solid fa-layer-group" aria-hidden="true"></i> ${escapeHtml(t('afcEdBatchBar').replace('{n}', targets.length))}</summary>
        <p>${escapeHtml(targets.map(st => formatAnimalName(st)).join(', '))}</p>
        <p class="settings-hint">${escapeHtml(t('afcEdBatchHint'))}</p>
    </details>`;
}

// Copy the whole breed, and paste what was copied onto the breed (or the picked ones).
function afcEdClipHtml() {
    const clip = afcEd.clipboard;
    return `<button type="button" class="btn btn--secondary afced-copy" data-act="copy-breed" title="${escapeHtml(t('afcEdCopyHint'))}"><i class="fa-regular fa-copy" aria-hidden="true"></i> ${escapeHtml(t('afcEdCopyBreed'))}</button>
        ${clip ? `<button type="button" class="btn btn--accent afced-paste" data-act="paste"><i class="fa-solid fa-paste" aria-hidden="true"></i> ${escapeHtml(t('afcEdPaste').replace('{what}', clip.label).replace('{breed}', formatAnimalName(clip.from)))}</button>` : ''}`;
}

function afcEdRenderMain() {
    const main = document.getElementById('afced-main');
    if (!main) return;
    const focused = document.activeElement && main.contains(document.activeElement) ? document.activeElement.dataset.k : null;
    const breed = afcEd.breeds.find(b => b.subType === afcEd.sel);
    if (!breed) {
        main.innerHTML = `<p class="hub-panel-note">${escapeHtml(afcEd.zip ? t('afcEdNoBreeds') : t('afcEdNoZip'))}</p>`;
        return;
    }
    const hasBase = !!DEFAULT_ANIMALS[breed.subType] || afcEdTargets().length > 1;
    const changed = new Set(afcEdChangedIds());
    const group = (g, label, hint) => {
        const curves = breed.curves.filter(c => c.group === g);
        if (!curves.length) return '';
        const n = curves.filter(c => changed.has(c.id)).length;
        return `<details class="afced-group-box" data-group="${g}" ${afcEd.closedGroups.has(g) ? '' : 'open'}>
            <summary class="afced-group"><i class="fa-solid ${AFC_ED_GROUP_ICONS[g]}" aria-hidden="true"></i> ${escapeHtml(t(label))}${n ? ` <span class="afced-edited">${escapeHtml(t('afcEdChangedCount').replace('{n}', n))}</span>` : ''}</summary>
            <div class="afced-group-tools">
                <button type="button" class="btn btn--secondary btn--sm" data-act="breed-base" data-group="${g}" ${hasBase ? '' : 'disabled'}>${escapeHtml(t('afcEdGroupToBase'))}</button>
                <button type="button" class="btn btn--secondary btn--sm afced-copy" data-act="copy-group" data-group="${g}" title="${escapeHtml(t('afcEdCopyHint'))}"><i class="fa-regular fa-copy" aria-hidden="true"></i> ${escapeHtml(t('afcEdCopyGroup'))}</button>
                ${hint ? `<span class="settings-hint">${escapeHtml(t(hint))}</span>` : ''}
            </div>
            <div class="afced-grid">${curves.map(c => afcEdCurveHtml(breed.subType, c)).join('')}</div>
        </details>`;
    };
    main.innerHTML = `<div class="afced-title-row">
            <h2 class="afced-title">${escapeHtml(formatAnimalName(breed.subType))} <small>${escapeHtml(breed.subType)}</small></h2>
            <div class="afced-title-actions">
                ${afcEdClipHtml()}
                <button type="button" class="btn btn--secondary" data-act="breed-base" ${hasBase ? '' : 'disabled'} title="${escapeHtml(hasBase ? t('afcEdBreedToBaseHint') : t('afcEdNoBase'))}">${escapeHtml(t('afcEdBreedToBase'))}</button>
            </div>
        </div>
        ${afcEdBatchHtml()}
        ${afcEdHerdHtml()}
        <div class="afced-legend-row">${afcEdLegendHtml()}<span class="settings-hint">${escapeHtml(t('afcEdUnitsNote'))}</span></div>
        ${group('input', 'afcEdIntake')}
        ${group('output', 'afcEdOutput')}
        ${group('price', 'afcEdPrices', 'afcEdPricesHint')}`;
    if (focused) {
        const el = [...main.querySelectorAll('[data-k]')].find(e => e.dataset.k === focused);
        if (el) el.focus();
    }
}

// ---------- herd comparison ----------
function afcEdQty(v) {
    return Math.round(v).toLocaleString(FIN_LOCALE()) + ' l';
}

// "▲ +3 400 l (+12 %)" / "▼ −…": the change from the mod's value to the edited one.
function afcEdDiffHtml(mod, now, money) {
    const d = now - mod;
    if (Math.abs(d) < 0.5) return '<span class="afced-diff">–</span>';
    const sign = d > 0 ? '+' : '−';
    const abs = money ? finMoney(Math.abs(d)) : afcEdQty(Math.abs(d));
    const pct = Math.abs(mod) >= 0.5 ? ` (${sign}${Math.round(Math.abs(d / mod) * 100)} %)` : '';
    return `<span class="afced-diff ${d > 0 ? 'is-up' : 'is-down'}"><span aria-hidden="true">${d > 0 ? '▲' : '▼'}</span> ${sign}${abs}${pct}</span>`;
}

function afcEdHerdHtml() {
    const ctx = afcEd.farmCtx;
    const farms = afcEdFarms();
    const r = afcEdHerdResult();
    const per = afcEd.period;
    const [mod, now, base] = [r.mod[per], r.now[per], r.base[per]];
    const money = !!(ctx && ctx.hasPrices);
    const noBase = r.base.skipped.length > 0 && afcEd.scope === 'breed';
    const fmtOf = isMoney => v => `<span class="afced-num">${isMoney ? finMoney(v) : afcEdQty(v)}</span>`;
    const row = (label, get, opts = {}) => {
        const m = get(mod), n = get(now), b = get(base);
        const fmt = fmtOf(opts.money);
        const badge = v => noBase ? '' : afcEdPctBadge(v, b);
        const neg = opts.money && opts.total && n < 0 ? ' is-negative' : '';
        return `<tr class="${opts.cls || ''}"><th scope="row"><span class="barn-balance-name">${opts.icon !== undefined ? afcEdIconHtml(opts.icon) : ''}${escapeHtml(label)}</span></th>
            <td class="afced-col-file">${fmt(m)}${badge(m)}</td>
            <td class="afced-col-now${neg}">${fmt(n)}${badge(n)}</td>
            <td>${afcEdDiffHtml(m, n, opts.money)}</td>
            <td class="afced-ref">${noBase ? '–' : fmt(b)}</td></tr>`;
    };
    const sub = (icon, key) => `<tr class="afced-subhead"><th colspan="5" scope="colgroup"><i class="fa-solid ${icon}" aria-hidden="true"></i> ${escapeHtml(t(key))}</th></tr>`;
    const outs = [...new Set([mod, now, base].flatMap(x => Object.keys(x.out)))].sort();
    const notes = [];
    const scale = ctx ? ctx.scale : 1;
    notes.push(t('afcEdYearNote').replace('{x}', scale.toLocaleString(FIN_LOCALE(), { maximumFractionDigits: 2 })));
    if (ctx && ctx.afc && ctx.afc.enabled && ctx.afc.referenceSource !== 'custom') {
        notes.push(t('afcEdSourceNote').replace('{src}', t('afcSource_' + ctx.afc.referenceSource) || ctx.afc.referenceSource));
    }
    if (r.mod.skipped.length) notes.push(t('afcEdSkipped').replace('{list}', r.mod.skipped.map(st => formatAnimalName(st)).join(', ')));
    if (money) {
        notes.push(t('afcEdPricesNote'));
        const unpriced = [...new Set([...r.mod.unpriced, ...r.now.unpriced])];
        if (unpriced.length) notes.push(t('afcEdUnpriced').replace('{list}', unpriced.map(ft => ft === 'FOOD' ? t('afcEdUnpricedFeed') : formatFillType(ft)).join(', ')));
    } else notes.push(t('afcEdNoPrices'));
    if (r.mixerLost) notes.push(t('afcEdMixerLost'));
    if (ctx && ctx.eas && afcEd.eas) notes.push(t(afcEd.scope === 'breed' ? 'afcEdEasBreedNote' : 'afcEdEasNote'));

    // Per building: the groups' year totals added up per barn.
    let byBarn = '';
    if (afcEd.scope === 'farm' && r.barns.length) {
        const sum = (res, barnId, k) => res.groups.filter(g => g.id.split('#')[0] === barnId).reduce((s, g) => s + g.year[k], 0);
        byBarn = `<details class="afced-barns" data-group="barns" ${afcEd.closedGroups.has('barns') ? '' : 'open'}>
            <summary>${escapeHtml(t('afcEdByBarn'))}</summary>
            <table class="data-table afced-herd-table"><thead><tr>
                <th>${escapeHtml(t('afcEdBarnCol'))}</th><th>${escapeHtml(t('breedNorm_food'))}</th>
                ${money ? `<th>${escapeHtml(t('afcEdRevenue'))}</th><th>${escapeHtml(t('afcEdProfit'))}</th>` : ''}
            </tr></thead><tbody>
            ${r.barns.map(b => `<tr><th scope="row">${escapeHtml(b.name)}</th>
                <td>${afcEdQty(sum(r.mod, b.id, 'food'))} → ${afcEdQty(sum(r.now, b.id, 'food'))}</td>
                ${money ? `<td>${finMoney(sum(r.mod, b.id, 'revenue'))} → ${finMoney(sum(r.now, b.id, 'revenue'))}</td>
                <td>${finMoney(sum(r.mod, b.id, 'profit'))} → ${finMoney(sum(r.now, b.id, 'profit'))} ${afcEdDiffHtml(sum(r.mod, b.id, 'profit'), sum(r.now, b.id, 'profit'), true)}</td>` : ''}
            </tr>`).join('')}
            </tbody></table></details>`;
    }

    // The three figures to read first: profit, feed and the main product.
    const mainOut = outs.slice().sort((a, b) => (now.out[b] || 0) - (now.out[a] || 0)).find(ft => !/MANURE|DIGESTATE/.test(ft)) || outs[0];
    const kpi = (label, get, isMoney, icon) => {
        const m = get(mod), n = get(now), b = get(base);
        const fmt = fmtOf(isMoney);
        return `<div class="breed-plan-kpi afced-kpi">
            <span>${icon !== undefined ? afcEdIconHtml(icon) : ''}${escapeHtml(label)}</span>
            <b class="${isMoney && n < 0 ? 'is-negative' : ''}">${fmt(n)}</b>
            <span class="afced-kpi-sub">${noBase ? '' : afcEdPctBadge(n, b)} ${afcEdDiffHtml(m, n, isMoney)}</span>
            <span class="afced-kpi-ref"><span class="afced-swatch afced-swatch--file" aria-hidden="true"></span>${fmt(m)}${noBase ? '' : ` · <span class="afced-swatch afced-swatch--base" aria-hidden="true"></span>${fmt(b)}`}</span>
        </div>`;
    };
    const kpis = r.groups.length ? `<div class="breed-plan-kpis afced-kpis">
        ${money ? kpi(t('afcEdProfit'), x => x.profit, true, null) : ''}
        ${kpi(t('breedNorm_food'), x => x.food, false, 'FOOD')}
        ${mainOut ? kpi(formatFillType(mainOut), x => x.out[mainOut] || 0, false, mainOut) : ''}
    </div>` : '';

    const seg = (act, val, cur, label) => `<button type="button" data-herd="${act}" data-val="${val}" aria-pressed="${val === cur}">${escapeHtml(t(label))}</button>`;
    return `<details class="afced-herd" data-group="herd" ${afcEd.closedGroups.has('herd') ? '' : 'open'}>
        <summary class="afced-group"><i class="fa-solid fa-cow" aria-hidden="true"></i> ${escapeHtml(t('afcEdHerd'))}</summary>
        <div class="afced-herd-controls">
            <label class="settings-field">${escapeHtml(t('afcEdHerdFarm'))}
                <select class="afced-farm" data-k="herd|farm">
                    <option value="">${escapeHtml(t('afcEdHerdNoFarm'))}</option>
                    ${farms.map(f => `<option value="${escapeHtml(String(f.id))}" ${String(f.id) === String(afcEd.farmId) ? 'selected' : ''}>${escapeHtml(f.name || String(f.id))}</option>`).join('')}
                </select></label>
            <div class="fields-view-switch" role="group" aria-label="${escapeHtml(t('afcEdHerd'))}">${seg('scope', 'breed', afcEd.scope, 'afcEdScopeBreed')}${ctx ? seg('scope', 'farm', afcEd.scope, 'afcEdScopeFarm') : ''}</div>
            ${afcEd.scope === 'breed' ? `
                <label class="settings-field">${escapeHtml(t('afcEdHeads'))} <input type="number" min="0" step="1" class="afced-herd-in" data-field="count" data-k="herd|count" value="${afcEd.count}"></label>
                <label class="settings-field">${escapeHtml(t('afcEdAgeMonths'))} <input type="number" min="0" step="1" class="afced-herd-in" data-field="age" data-k="herd|age" value="${afcEd.age}"></label>` : ''}
            <div class="fields-view-switch" role="group" aria-label="${escapeHtml(t('afcEdPerYear'))}">${seg('period', 'month', per, 'afcEdPerMonth')}${seg('period', 'year', per, 'afcEdPerYear')}</div>
            <label class="settings-check afced-eas" title="${escapeHtml(ctx && ctx.eas ? '' : t('afcEdEasNone'))}">
                <input type="checkbox" class="fp-check afced-eas-in" data-k="herd|eas" ${ctx && ctx.eas ? '' : 'disabled'} ${ctx && ctx.eas && afcEd.eas ? 'checked' : ''}>
                <span>${escapeHtml(t('afcEdEas'))}${ctx && ctx.eas ? '' : `<small>${escapeHtml(t('afcEdEasNone'))}</small>`}</span></label>
        </div>
        ${kpis}
        ${r.groups.length ? `<table class="data-table afced-herd-table"><thead><tr>
            <th></th>
            <th class="afced-col-file"><span class="afced-swatch afced-swatch--file" aria-hidden="true"></span>${escapeHtml(t('afcEdColMod'))}</th>
            <th class="afced-col-now"><span class="afced-swatch afced-swatch--now" aria-hidden="true"></span>${escapeHtml(t('afcEdColNow'))}</th>
            <th>${escapeHtml(t('afcEdColDiff'))}</th>
            <th class="afced-ref"><span class="afced-swatch afced-swatch--base" aria-hidden="true"></span>${escapeHtml(t('afcEdColBase'))}</th>
        </tr></thead><tbody>
            ${sub('fa-bowl-food', 'afcEdIntake')}
            ${row(t('breedNorm_food'), x => x.food, { icon: 'FOOD' })}
            ${row(t('breedNorm_water'), x => x.water, { icon: 'WATER' })}
            ${row(t('breedNorm_straw'), x => x.straw, { icon: 'STRAW' })}
            ${outs.length ? sub('fa-bottle-droplet', 'afcEdOutput') : ''}
            ${outs.map(ft => row(formatFillType(ft), x => x.out[ft] || 0, { icon: ft })).join('')}
            ${money ? sub('fa-coins', 'afcEdGroupMoney')
                + row(t('afcEdRevenue'), x => x.revenue, { money: true })
                + row(t('afcEdFeedCost'), x => x.feedCost, { money: true })
                + row(t('afcEdProfit'), x => x.profit, { money: true, total: true, cls: 'afced-total' }) : ''}
            ${[mod, now, base].some(x => x.sellValue > 0) ? row(t(per === 'year' ? 'afcEdSellValueYear' : 'afcEdSellValueMonth'), x => x.sellValue, { money: true, cls: 'afced-sep' }) : ''}
        </tbody></table>` : `<p class="settings-hint">${escapeHtml(t('afcEdNoHerd'))}</p>`}
        ${byBarn}
        <details class="barn-notes afced-notes-fold">
            <summary><i class="fa-solid fa-circle-info" aria-hidden="true"></i> ${escapeHtml(t('barnHowCalculated'))}</summary>
            <ul class="afced-notes">${notes.map(n => `<li>${escapeHtml(n)}</li>`).join('')}</ul>
        </details>
    </details>`;
}

// ---------- actions ----------
function afcEdOnMainChange(e) {
    if (e.target.classList.contains('afced-farm')) {
        setSetting('afcEditorFarm', e.target.value || null);
        afcEdPickFarm(e.target.value);
        afcEdHerdDefaults();
        afcEdRenderMain();
        return;
    }
    if (e.target.classList.contains('afced-eas-in')) {
        afcEd.eas = e.target.checked;
        afcEdRenderMain();
        return;
    }
    if (e.target.classList.contains('afced-herd-in')) {
        const v = parseInt(e.target.value, 10);
        if (v >= 0) afcEd[e.target.dataset.field] = v;
        afcEdRenderMain();
        return;
    }
    const input = e.target.closest('.afced-in');
    if (!input) return;
    const curve = afcEdCurve(input.closest('[data-curve]').dataset.curve);
    const keys = afcEdKeys(curve).map(k => ({ ...k }));
    const v = parseFloat(input.value);
    const row = keys[+input.dataset.row];
    if (!row || !(v >= 0)) { afcEd.message = { text: t('afcEdNegative'), error: true }; afcEdRender(); return; }
    row[input.dataset.field] = v;
    if (input.dataset.field === 'value' && afcEdTooBig(curve, keys)) { afcEdRender(); return; }
    afcEdRemember();
    // Ages stay in order; two points at one age become one.
    afcEdSetKeys(curve, input.dataset.field === 'ageMonth' ? afcCore.afcCleanKeys(keys) : keys);
    afcEdRender();
}

function afcEdOnMainClick(e) {
    const herd = e.target.closest('[data-herd]');
    if (herd) {
        afcEd[herd.dataset.herd] = herd.dataset.val;
        afcEdRenderMain();
        return;
    }
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const act = btn.dataset.act;
    const breed = afcEd.breeds.find(b => b.subType === afcEd.sel);
    if (act === 'breed-base') {
        afcEdBreedsToBase(btn.dataset.group || null);
        afcEdRender();
        return;
    }
    if (act === 'paste') { afcEdPaste(); afcEdRender(); return; }
    if (act === 'copy-breed' && breed) { afcEdCopy(breed.curves, t('afcEdClipBreed')); afcEdRender(); return; }
    if (act === 'copy-group' && breed) {
        afcEdCopy(breed.curves.filter(c => c.group === btn.dataset.group), t(AFC_ED_GROUP_LABELS[btn.dataset.group]));
        afcEdRender();
        return;
    }
    const curve = afcEdCurve(btn.closest('[data-curve]').dataset.curve);
    if (act === 'copy') { afcEdCopy([curve], afcEdCurveLabel(curve)); afcEdRender(); return; }
    // Multiply, base game and mod's values: every picked breed.
    if (act === 'mult') {
        const x = parseFloat(btn.parentElement.querySelector('.afced-mult-x').value);
        if (x >= 0) afcEdCurveAction('mult', curve, x);
        afcEdRender();
        return;
    }
    if (act === 'base' || act === 'reset') { afcEdCurveAction(act, curve); afcEdRender(); return; }
    // Points: only the breed shown.
    const keys = afcEdKeys(curve).map(k => ({ ...k }));
    if (act === 'del') {
        afcEdRemember();
        keys.splice(+btn.dataset.row, 1);
        afcEdSetKeys(curve, keys);
    } else if (act === 'add') {
        afcEdRemember();
        const last = keys[keys.length - 1];
        keys.push({ ageMonth: last ? last.ageMonth + 12 : 0, value: last ? last.value : 0 });
        afcEdSetKeys(curve, keys);
    } else return;
    afcEdRender();
}

// Which point tables and groups are open survives a new render.
function afcEdOnToggle(e) {
    const d = e.target;
    if (!(d instanceof HTMLDetailsElement)) return;
    if (d.dataset.points) {
        if (d.open) afcEd.open.add(d.dataset.points); else afcEd.open.delete(d.dataset.points);
    } else if (d.dataset.group) {
        if (d.open) afcEd.closedGroups.delete(d.dataset.group); else afcEd.closedGroups.add(d.dataset.group);
    }
}

async function afcEdOnSideClick(e) {
    const breedBtn = e.target.closest('.afced-breed');
    if (breedBtn) {
        afcEd.sel = breedBtn.dataset.sub;
        afcEdHerdDefaults();
        afcEdRender();
        document.getElementById('afced-main').scrollTop = 0;
        return;
    }
    const btn = e.target.closest('[data-act]');
    if (!btn || afcEd.busy) return;
    const act = btn.dataset.act;
    if (act === 'zip') await afcEdChooseZip();
    else if (act === 'save') await afcEdSave();
    else if (act === 'discard') { afcEdRemember(); afcEd.edits = {}; afcEd.message = null; }
    else if (act === 'undo') afcEdUndo();
    else if (act === 'clear-picked') { afcEd.picked.clear(); afcEd.message = null; }
    else if (act === 'mine') { afcEdRemember(); afcEdApplyChanges(afcEdReadChanges().curves); }
    else if (act === 'export') await afcEdExport();
    else if (act === 'import') await afcEdImport();
    else if (act === 'restore') await afcEdRestore(document.querySelector('#afced-side .afced-backup').value);
    afcEdRender();
}

async function afcEdChooseZip() {
    const n = afcEdChangedIds().length;
    if (n && !(await showConfirm({ title: t('afcEdTitle'), body: t('afcEdLeaveUnsaved').replace('{n}', n), danger: true }))) return;
    const res = await ipcRenderer.invoke('show-open-dialog', {
        properties: ['openFile'],
        defaultPath: afcEd.zip || path.join(tlGameDir(), 'mods'),
        filters: [{ name: 'ZIP', extensions: ['zip'] }]
    });
    if (!res || res.canceled || !res.filePaths.length) return;
    setSetting('afcEditorZip', res.filePaths[0]);
    afcEd.message = null;
    afcEdLoad(res.filePaths[0]);
}

// Puts saved or imported curves into the editor (not into the zip yet).
function afcEdApplyChanges(curves) {
    let n = 0, skipped = 0;
    Object.keys(curves || {}).forEach(id => {
        const c = afcEdCurve(id);
        if (!c) { skipped++; return; }
        afcEdSetKeys(c, afcCore.afcCleanKeys(curves[id]));
        n++;
    });
    afcEd.message = { text: t('afcEdApplied').replace('{n}', n).replace('{s}', skipped), error: false };
}

// The game holds the mod's zip while it runs.
async function afcEdGameClosed() {
    if (!(await gameIsRunning())) return true;
    await showNotice(t('afcEdTitle'), gameRunningText('afcEdGameRunning'), true);
    return false;
}

// AFC only uses its own animals.xml when its reference source is "custom":
// otherwise the saved curves change nothing in the game.
function afcEdSourceWarning() {
    const afc = afcEd.farmCtx && afcEd.farmCtx.afc;
    if (!afc || !afc.enabled || afc.referenceSource === 'custom') return '';
    return t('afcEdSaveSourceWarn').replace('{src}', t('afcSource_' + afc.referenceSource) || afc.referenceSource);
}

// After a save or a restore: the planner and the barns read the new curves.
function afcEdReloadFarm() {
    const farm = getCurrentFarm();
    if (farm && typeof loadFarmConfigs === 'function') {
        try { loadFarmConfigs(farm); } catch (e) { console.warn('AFC editor: reload of the farm failed', e); }
    }
}

async function afcEdSave() {
    const ids = afcEdChangedIds();
    if (!ids.length || !afcEd.zip) return;
    const warn = afcEdSourceWarning();
    const ok = await showConfirm({
        title: t('afcEdSaveConfirmTitle'),
        body: t('afcEdSaveConfirm').replace('{n}', ids.length).replace('{zip}', afcEd.zip).replace('{dir}', AFC_ED_BACKUPS())
            + (warn ? '\n\n' + warn : ''),
        danger: !!warn
    });
    if (!ok) return;
    // The game holds the zip while it runs: checked now, right before writing.
    if (!(await afcEdGameClosed())) return;
    const edits = {};
    ids.forEach(id => { edits[id] = afcEd.edits[id]; });
    afcEd.busy = true;
    afcEdRender();
    try {
        const r = afcCore.afcApplyEdits(afcEd.xml, edits);
        const backup = await afcCore.afcSaveZip(afcEd.zip, r.xml, AFC_ED_BACKUPS());
        const changes = afcEdReadChanges();
        r.changed.forEach(id => { changes.curves[id] = afcCore.afcCleanKeys(edits[id]); });
        changes.mod = afcCore.AFC_EDITOR_MOD;
        changes.version = afcEd.version;
        changes.updated = new Date().toISOString();
        afcEdWriteChanges(changes);
        afcEdLoad(afcEd.zip);
        afcEdReloadFarm();
        afcEd.message = { text: t('afcEdSaved').replace('{n}', r.changed.length).replace('{file}', path.basename(backup)), error: false };
    } catch (e) {
        console.error('AFC editor: save failed', e);
        afcEd.message = { text: t('afcEdError').replace('{msg}', e.message), error: true };
    } finally {
        afcEd.busy = false;
    }
}

async function afcEdExport() {
    const res = await ipcRenderer.invoke('show-save-dialog', {
        defaultPath: 'afc-editor-changes.json',
        filters: [{ name: 'JSON', extensions: ['json'] }]
    });
    if (!res || res.canceled || !res.filePath) return;
    fs.writeFileSync(res.filePath, JSON.stringify(afcEdReadChanges(), null, 2), 'utf-8');
}

async function afcEdImport() {
    const res = await ipcRenderer.invoke('show-open-dialog', {
        properties: ['openFile'],
        filters: [{ name: 'JSON', extensions: ['json'] }]
    });
    if (!res || res.canceled || !res.filePaths.length) return;
    let curves = null;
    try { curves = JSON.parse(fs.readFileSync(res.filePaths[0], 'utf-8')).curves; } catch { /* below */ }
    if (!curves || typeof curves !== 'object') {
        afcEd.message = { text: t('afcEdImportBad'), error: true };
        return;
    }
    afcEdRemember();
    afcEdApplyChanges(curves);
}

async function afcEdRestore(backup) {
    if (!backup || !afcEd.zip) return;
    const n = afcEdChangedIds().length;
    const body = t('afcEdRestoreConfirm').replace('{file}', path.basename(backup)) + (n ? '\n\n' + t('afcEdLeaveUnsaved').replace('{n}', n) : '');
    if (!(await showConfirm({ title: t('afcEdBackups'), body, danger: true }))) return;
    if (!(await afcEdGameClosed())) return;
    try {
        const current = await afcCore.afcRestoreZip(afcEd.zip, backup, AFC_ED_BACKUPS());
        afcEdLoad(afcEd.zip);
        afcEdReloadFarm();
        afcEd.message = { text: t('afcEdRestored').replace('{file}', current ? path.basename(current) : '–'), error: false };
    } catch (e) {
        console.error('AFC editor: restore failed', e);
        afcEd.message = { text: t('afcEdError').replace('{msg}', e.message), error: true };
    }
}

// Closing the app with unsaved curves: asked first (the title bar's ×, Alt+F4).
window.addEventListener('beforeunload', e => {
    const view = document.getElementById('afced-view');
    if (afcEd.closingApp || !view || view.hidden || !afcEdChangedIds().length) return;
    e.returnValue = false;
    setTimeout(async () => {
        const n = afcEdChangedIds().length;
        if (!(await showConfirm({ title: t('afcEdTitle'), body: t('afcEdQuitUnsaved').replace('{n}', n), danger: true }))) return;
        afcEd.closingApp = true;
        ipcRenderer.send('window-close');
    }, 0);
});

(function initAfcEditor() {
    const open = document.getElementById('afced-open-btn');
    if (open) {
        open.hidden = !IS_DEV_BUILD;
        open.addEventListener('click', () => {
            closeModal(document.getElementById('app-settings-modal'));
            afcEdOpen();
        });
    }
    const back = document.getElementById('afced-back');
    if (back) back.addEventListener('click', afcEdClose);
    const side = document.getElementById('afced-side');
    if (side) {
        side.addEventListener('click', afcEdOnSideClick);
        side.addEventListener('change', e => {
            const pick = e.target.closest('.afced-pick, .afced-pick-type');
            if (!pick) return;
            if (pick.classList.contains('afced-pick-type')) afcEdPickType(pick.dataset.type, pick.checked);
            else if (pick.checked) afcEd.picked.add(pick.dataset.sub);
            else afcEd.picked.delete(pick.dataset.sub);
            afcEdRender();
        });
        side.addEventListener('input', e => {
            if (!e.target.classList.contains('afced-filter')) return;
            afcEd.filter = e.target.value;
            const pos = e.target.selectionStart;
            afcEdRenderSide();
            const f = side.querySelector('.afced-filter');
            f.focus();
            f.setSelectionRange(pos, pos);
        });
    }
    const main = document.getElementById('afced-main');
    if (main) {
        main.addEventListener('change', afcEdOnMainChange);
        main.addEventListener('click', afcEdOnMainClick);
        main.addEventListener('toggle', afcEdOnToggle, true);
    }
})();
