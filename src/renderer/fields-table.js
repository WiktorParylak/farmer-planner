// =============================================================
// SEASON PLAN TABLE: the fields table and its chips, sorting, search, the
// field window, cuts, the work planner, Edit mode (rows, split fields, area
// auto-fill), field backups and loading fields from the game.
// =============================================================
// A classic <script> loaded right after renderer.js (see index.html): its
// top-level code wires listeners to the DOM elements renderer.js looks up
// (fieldsBody, editSeasonBtn…), so it must come after it. renderer.js must not
// call anything from here while it loads — only later (DOMContentLoaded, clicks).


// Groups rows sharing the same field number so split fields
// (two crops on one physical field) can be flagged in the UI.
function getFieldNumberTotals(fields) {
    const totals = {};
    (fields || []).forEach(f => {
        const key = (f.number || '').toString().trim();
        if (!key) return;
        const area = parseFloat(f.area || 0);
        if (!totals[key]) totals[key] = { count: 0, area: 0 };
        totals[key].count += 1;
        totals[key].area += area;
    });
    return totals;
}

// Lime now tracks a real per-field pH value (field.limePh, via resolveLimePh
// above) instead of just diffing season numbers. `i` must be the field's real
// index in farm.fields (not a position in a sorted copy) since it's used to
// look up the field's soil mix — see call sites for how each resolves it.
// Returns { ph, status } — ph in [0,1] or null (never limed); status is only
// for the tooltip/accessibility ('off'|'active'|'warning', 0.75 threshold
// mirrors the old "warns from the 3rd season" cutoff at the old 0.125/harvest
// rate).
function getLimeStatus(field, i, seasonNum, rates) {
    // Current season with Precision Farming in the save: the game's own pH.
    const farm = getCurrentFarm();
    if (farm && seasonNum === (farm.currentSeason || 1)) {
        const pf = pfFieldData((field.number || '').toString().trim());
        if (pf && pf.ph) return pfLimeStatus(pf.ph);
    }
    const soilMix = getFieldSoilMix(fertPlanSoilKey(field, i), rates);
    const ph = resolveLimePh(field, seasonNum, soilMix);
    if (ph == null) return { ph: null, status: 'off' };
    return { ph, status: ph > 0.75 ? 'active' : 'warning' };
}

// Lime a field this season. The liming it replaces is kept in limePrev, so a
// mistaken click can be taken back without losing the older history.
function applyLiming(field, season) {
    if (field.limeAppliedSeason !== season) {
        field.limePrev = { season: field.limeAppliedSeason ?? null, ph: field.limePh ?? null };
    }
    field.limeAppliedSeason = season;
    field.limePh = LIME_PH_IDEAL;
}

// Take back this season's liming (back to the one before it), or clear it.
function undoLiming(field, season) {
    const prev = field.limeAppliedSeason === season ? field.limePrev : null;
    field.limeAppliedSeason = prev ? prev.season : null;
    field.limePh = prev ? prev.ph : null;
    delete field.limePrev;
}

// Fill color for the lime chip, interpolated across 3 stops as pH drops from
// ideal (field green) through amber to --color-rust (the
// old "warning" color). Returns null when never limed (chip stays empty).
const LIME_COLOR_STOPS = [
    [0, [166, 69, 43]],     // 0.0 -> --color-rust (#A6452B)
    [0.5, [201, 122, 43]],  // 0.5 -> --color-accent (#C97A2B)
    [1, [63, 107, 68]]      // 1.0 -> --color-primary (#3F6B44), freshly limed
];
function limeChipColor(ph) {
    if (ph == null) return null;
    for (let i = 0; i < LIME_COLOR_STOPS.length - 1; i++) {
        const [p0, c0] = LIME_COLOR_STOPS[i];
        const [p1, c1] = LIME_COLOR_STOPS[i + 1];
        if (ph >= p0 && ph <= p1) {
            const frac = (ph - p0) / (p1 - p0);
            const rgb = c0.map((v, idx) => Math.round(v + (c1[idx] - v) * frac));
            return `rgb(${rgb.join(',')})`;
        }
    }
    return `rgb(${LIME_COLOR_STOPS[LIME_COLOR_STOPS.length - 1][1].join(',')})`;
}

// Tooltip text for a lime chip: exact % and application season when known,
// plus a short "needs attention" suffix once it's dropped into warning range.
function buildLimeTitle(ph, status, appliedSeason) {
    if (ph == null) return t('limeTitle');
    const pct = Math.round(ph * 100);
    let title = t('limeTitleActive').replace('{pct}', pct).replace('{season}', appliedSeason);
    if (status === 'warning') title += `, ${t('limeTitleWarning')}`;
    return title;
}

// What a well-limed field's chip means, for the info box and tooltip. The
// "lime again in about n seasons" figure is the app's own model — the same
// per-harvest pH drop for the field's soil that New season applies — so it's
// labelled as an estimate. Crops with consumesLime="false" in the game don't
// lower pH at harvest or cutting, so they get no number at all.
function limeDueText(field, idx, farm, ph) {
    if (field.crop && cropKeepsLime(field.crop)) return t('limeInfoKeeps').replace('{crop}', translateCropName(field.crop));
    const drop = fieldLimePhDrop(getFieldSoilMix(fertPlanSoilKey(field, idx), getSupplyRates()));
    if (ph == null || !(drop > 0)) return '';
    const n = Math.max(1, Math.ceil((ph - 0.75) / drop - 1e-9));
    return t('limeInfoDue').replace('{n}', n).replace('{season}', ((farm && farm.currentSeason) || 1) + n);
}

function limeInfoText(field, idx, farm) {
    const { ph, pf } = getLimeStatus(field, idx, (farm && farm.currentSeason) || 1, getSupplyRates());
    const parts = [t('limeInfoPh').replace('{pct}', ph != null ? Math.round(ph * 100) : 0)];
    if (pf) parts.push(t('limeTitlePf').replace('{ph}', pf.avg.toFixed(2)).replace('{opt}', pf.optimal.toFixed(2)) + '.');
    parts.push(limeDueText(field, idx, farm, ph));
    if (pf && pf.limeL >= 1) parts.push(t('limeTitlePfNeed').replace('{l}', Math.round(pf.limeL).toLocaleString(FIN_LOCALE())) + '.');
    return parts.filter(Boolean).join(' ');
}

// Reads which crops were on each field number in the season right before the
// one being viewed (a split field has several), so we can flag "same crop as
// last season". FS25 has no crop-rotation bonus, so a repeat is the only
// thing worth flagging. Returns {} if there's no previous season or its
// archive can't be read — the warning simply doesn't show then.
function getPreviousSeasonCropMap(farm, seasonNum) {
    const map = {};
    if (!farm || !farm.folderName) return map;

    const archivePath = path.join(appDataDir, farm.folderName, 'seasons', `season_${seasonNum - 1}.json`);
    if (seasonNum > 1 && fs.existsSync(archivePath)) {
        try {
            const archiveData = JSON.parse(fs.readFileSync(archivePath, 'utf-8'));
            (archiveData.fields || []).forEach(f => {
                const key = (f.number || '').toString().trim();
                if (key && f.crop) (map[key] = map[key] || []).push(f.crop);
            });
        } catch (err) {
            // Unreadable/corrupt archive — just skip the warning, don't crash the table.
        }
    }
    // A crop that already came off this season is the one before the crop now on.
    if (seasonNum === (farm.currentSeason || 1)) {
        (farm.finishedCrops || []).forEach(f => {
            const key = (f.number || '').toString().trim();
            if (key && f.crop) map[key] = [f.crop];
        });
    }
    return map;
}

// Fields table order, shared by the read-only table and the edit cards.
// Default is by field number (numeric-aware: 2 < 10, "12-13" after "12");
// the column headers switch it (again = reverse, third click = back to default).
let fieldsSort = { key: 'number', dir: 1 };
try {
    const saved = JSON.parse(getSetting('fieldsSort') || 'null');
    if (saved && ['number', 'ha', 'crop', 'sow', 'state'].includes(saved.key)) fieldsSort = saved;
} catch (e) { /* storage unavailable — keep the default */ }

function compareFieldNumbers(a, b) {
    const na = String(a.number || '').trim(), nb = String(b.number || '').trim();
    if (!na !== !nb) return na ? -1 : 1;   // unnumbered rows last
    return na.localeCompare(nb, undefined, { numeric: true, sensitivity: 'base' });
}

function sortFieldsForDisplay(fields, currentFarmMonth) {
    const curIdx = ALL_MONTHS.indexOf(currentFarmMonth);
    // Months counted from the current in-game month, so "next up" sorts first.
    const monthRank = f => {
        const i = ALL_MONTHS.indexOf((f.sowingMonth || '').toUpperCase());
        return i < 0 ? 99 : (curIdx < 0 ? i : (i - curIdx + 12) % 12);
    };
    const stateRank = f => {
        if (f.state === 'Planted') return 2;
        return (f.sowingMonth && f.sowingMonth.toUpperCase() === currentFarmMonth) ? 0 : 1;
    };
    const { key, dir } = fieldsSort;
    return [...fields].sort((a, b) => {
        let d = 0;
        if (key === 'ha') d = (parseFloat(a.area) || 0) - (parseFloat(b.area) || 0);
        else if (key === 'crop') {
            if (!a.crop !== !b.crop) return a.crop ? -1 : 1;
            d = compareCropsGameOrder(a.crop || '', b.crop || '');
        }
        else if (key === 'sow') d = monthRank(a) - monthRank(b);
        else if (key === 'state') d = stateRank(a) - stateRank(b);
        else d = compareFieldNumbers(a, b);
        return d * dir || compareFieldNumbers(a, b);
    });
}

function updateFieldsSortHeaders() {
    document.querySelectorAll('#fields-table thead [data-sort]').forEach(th => {
        const active = fieldsSort.key === th.dataset.sort;
        th.setAttribute('aria-sort', active ? (fieldsSort.dir > 0 ? 'ascending' : 'descending') : 'none');
    });
}

document.querySelectorAll('#fields-table thead [data-sort]').forEach(th => {
    th.addEventListener('click', () => {
        if (isEditMode) return;   // don't reshuffle cards mid-edit
        const key = th.dataset.sort;
        const firstDir = key === 'ha' ? -1 : 1;
        if (fieldsSort.key !== key) fieldsSort = { key, dir: firstDir };
        else if (fieldsSort.dir === firstDir) fieldsSort = { key, dir: -firstDir };
        else fieldsSort = { key: 'number', dir: 1 };
        try { setSetting('fieldsSort', JSON.stringify(fieldsSort)); } catch (e) { /* ignore */ }
        renderSeasonView();
    });
});

// "Load from the game" in the field view's soil section: this field only, from
// Precision Farming's soil map (same as Field soil type → Load soils from the game).
function fieldViewSoilImportHtml(farm) {
    const hasSave = !!(farm && farm.saveGamePath);
    const pfOn = hasSave && modEnabled('precisionFarming');
    const why = !hasSave ? t('fieldSoilImportNoPath') : (pfOn ? t('fieldViewSoilImportHint') : t('fieldSoilImportNoPf'));
    const msg = fieldViewSoilMsg;
    fieldViewSoilMsg = '';
    return `<div class="field-view-soil-import-row"><button type="button" class="settings-btn field-view-soil-import" title="${escapeHtml(why)}" ${pfOn ? '' : 'disabled'}><i class="fa-solid fa-download" aria-hidden="true"></i> ${t('fieldViewSoilImport')}</button>${pfOn ? '' : `<span class="settings-hint">${escapeHtml(why)}</span>`}<button type="button" class="settings-btn field-view-soil-all">${t('fieldSoilOpen')}</button></div>${msg ? `<p class="settings-hint field-view-soil-msg">${msg}</p>` : ''}`;
}

function catchCropCaption(field) {
    if (!field.catchCrop) return '';
    const month = field.catchSowingMonth ? ` · ${translateMonth(field.catchSowingMonth)}` : '';
    return `<span class="ha-caption catch-crop-caption">+ ${t('catchCropShort')}: ${translateCropName(field.catchCrop)}${month}</span>`;
}

// --- Cuts (Pokosy) for grassland fields ---------------------------------------
// A timeline: sowing month -> cut 1 -> cut 2 -> … -> "add cut". Each cut has a
// month, a use (grass / hay / silage / sale) and done-checks (harvested,
// fertilized, limed, rolled). Saved on every change to field.cuts; the feed
// planner counts each cut into its use's category.
let cutsFieldIdx = null;

// --- Automatic cut plan ---------------------------------------------------------
// A grassland field gets one cut for each month its crop file says the crop is
// fully grown (cropCutMonths). A cut made this way is marked auto; changing its
// month or use by hand drops the mark. The plan is made again while nobody has
// touched it (field.cutsTouched) and no cut is done: for a field without cuts,
// or when the crop changed to another grassland.
const CUT_USE_OF_CATEGORY = Object.fromEntries(Object.entries(CUT_USE_CATEGORY).map(([use, cat]) => [cat, use]));

// The roughage the farm lacks most in the feed planner (grass, hay or silage), else hay.
function defaultCutUse(farm) {
    try {
        const plan = getFeedPlan(farm), rates = getSupplyRates();
        const rows = buildFeedBalance(buildFeedDemand(farm, plan), buildFeedSupply(farm, plan, rates), plan, farmAverageYieldFactor(farm, rates));
        let best = null;
        rows.forEach(r => {
            const use = CUT_USE_OF_CATEGORY[r.id];
            const gap = r.need - r.have - (r.stock || 0);
            if (use && gap > 0 && (!best || gap > best.gap)) best = { use, gap };
        });
        return best ? best.use : 'hay';
    } catch (e) {
        console.warn('Cuts: feed balance unreadable', e);
        return 'hay';
    }
}

// A fresh plan for the field's crop; each cut keeps the use of the same cut in
// `uses` (the plan before), else the last of them, else what the farm lacks.
function autoCutPlan(farm, field, uses) {
    const months = cropCutMonths(field.crop);
    if (!months.length) return [];
    const fallback = uses && uses.length ? null : defaultCutUse(farm);
    return months.map((month, i) => ({
        month,
        use: (uses && (uses[i] || uses[uses.length - 1])) || fallback,
        auto: true, harvested: false, fertilized: false, limed: false, rolled: false
    }));
}

// The same field number's cut uses in the season before (for the plan of a new one).
function previousCutUses(farm, field) {
    const season = (farm.currentSeason || 1) - 1;
    if (season < 1) return null;
    const key = (field.number || '').toString().trim();
    const prev = loadSeasonFields(farm, season).find(f => (f.number || '').toString().trim() === key && cropOrderKey(f.crop) === cropOrderKey(field.crop));
    const uses = prev && Array.isArray(prev.cuts) ? prev.cuts.map(c => c.use).filter(Boolean) : [];
    return uses.length ? uses : null;
}

// Makes the plan of every grassland field that needs one; true when something changed.
function fillAutoCutPlans(farm) {
    let changed = false;
    (farm.fields || []).forEach(field => {
        if (!field.crop || !isCutCrop(field.crop) || field.cutsTouched) return;
        const cuts = Array.isArray(field.cuts) ? field.cuts : [];
        const otherCrop = field.cutsCrop && cropOrderKey(field.cutsCrop) !== cropOrderKey(field.crop);
        if (cuts.length && !(otherCrop && cuts.every(c => c.auto && !c.harvested))) return;
        const plan = autoCutPlan(farm, field, previousCutUses(farm, field));
        if (!plan.length) return;
        field.cuts = plan;
        field.cutsCrop = field.crop;
        changed = true;
    });
    return changed;
}

// "Plan the cuts again": the automatic plan, keeping the uses and what's done.
function replanCuts(farm, field) {
    const old = Array.isArray(field.cuts) ? field.cuts : [];
    const plan = autoCutPlan(farm, field, old.map(c => c.use).filter(Boolean));
    if (!plan.length) return false;
    // A cut already made stays as it is, in its month.
    const done = old.filter(c => c.harvested);
    const months = new Set(done.map(c => c.month));
    field.cuts = [...done, ...plan.filter(c => !months.has(c.month))]
        .sort((a, b) => ALL_MONTHS.indexOf(a.month) - ALL_MONTHS.indexOf(b.month));
    field.cutsCrop = field.crop;
    delete field.cutsTouched;
    return true;
}

// The next season's plan of a grassland field: the same uses, nothing done yet.
function nextSeasonCuts(farm, field) {
    const uses = (Array.isArray(field.cuts) ? field.cuts : []).map(c => c.use).filter(Boolean);
    return autoCutPlan(farm, field, uses);
}

function cutsMonthOptions(selected) {
    let html = `<option value="">${t('selectMonth')}</option>`;
    ALL_MONTHS.forEach(m => { html += `<option value="${m}" ${selected === m ? 'selected' : ''}>${translateMonth(m)}</option>`; });
    return html;
}

// The lowest fertilizer / lime / roller level over the game fields a planner
// field covers that grow its crop now, or null without a save.
function cutFieldGameState(farm, field) {
    const save = (farm.saveGamePath || farm.devSaveFields) ? harvestSaveFields(farm) : null;
    if (!save) return null;
    const ids = new Set(gameFieldIds(field));
    const rows = save.filter(g => ids.has(g.id) && g.sown && saveFruitToCropKey(g.fruitType) === field.crop);
    if (!rows.length) return null;
    const low = key => Math.min(...rows.map(g => g[key] || 0));
    return { sprayLevel: low('sprayLevel'), limeLevel: low('limeLevel'), rollerLevel: low('rollerLevel') };
}

// Which done-checks a cut asks for — only what the grassland really lacks.
// The next open cut follows the field's state in the save; later cuts expect
// the cut to take the fertilizer and the rolling. Cut crops don't lower pH
// (consumesLime="false"), so lime is asked once, while the field isn't limed
// and the game requires lime. A part the link mod measured as costing no
// yield is never asked; a ticked check always stays.
function cutChecksNeeded(farm, field, idx, cutIdx) {
    const cuts = field.cuts || [];
    const scale = farm.harvestScale ? farm.harvestScale[String(field.crop || '').replace(/[_\s]+/g, '').toUpperCase()] : null;
    const matters = part => !scale || !(scale.full > 0) || typeof scale[part + '0'] !== 'number' || scale[part + '0'] < scale.full;
    const need = {
        harvested: true,
        fertilized: matters('spray'),
        limed: !(farm.gameRules && farm.gameRules.lime === false) && matters('lime'),
        rolled: cropNeedsRolling(field.crop) && matters('roller')
    };
    const game = cutFieldGameState(farm, field);
    if (game && cutIdx === cuts.findIndex(c => !c.harvested)) {
        need.fertilized = need.fertilized && game.sprayLevel < HARVEST_MAX_SPRAY_LEVEL;
        need.rolled = need.rolled && game.rollerLevel === 0;
    }
    if (need.limed && cropKeepsLime(field.crop)) {
        const limed = game ? game.limeLevel > 0 : getLimeStatus(field, idx, farm.currentSeason || 1, getSupplyRates()).status === 'active';
        if (limed || cuts.slice(0, cutIdx).some(c => c.limed)) need.limed = false;
    }
    return need;
}

function renderCutsModal() {
    const farm = getCurrentFarm();
    const field = farm && (farm.fields || [])[cutsFieldIdx];
    const body = document.getElementById('cuts-body');
    if (!field || !body) return;
    const label = [(field.number || '').toString().trim(), translateCropName(field.crop)].filter(Boolean).join(' · ');
    document.getElementById('cuts-title').textContent = t('cutsTitle').replace('{field}', label);
    const perCut = fieldExpectedYield(field, cutsFieldIdx, field.crop, getSupplyRates(), farm).litres;
    const ageN = grasslandSeasonCount(field, loadSeasonHistory(farm, farm.currentSeason || 1), farm.currentSeason || 1);
    const readyMonths = cropCutMonths(field.crop);
    document.getElementById('cuts-intro').textContent = t(readyMonths.length ? 'cutsIntroAuto' : 'cutsIntroNoYield')
        + ' ' + t('cutsGrassAge').replace('{n}', ageN).replace('{max}', grasslandSeasonLimit(farm));

    const cuts = Array.isArray(field.cuts) ? field.cuts : [];
    const allChecks = [['harvested', 'cutHarvested'], ['fertilized', 'cutFertilized'], ['limed', 'cutLimed'], ['rolled', 'cutRolled']];
    const litres = l => Math.round(l).toLocaleString(FIN_LOCALE()) + ' l';
    const fromGame = escapeHtml(t('cutsFromGameHint'));
    // Month names come in capitals for the header; in a sentence Polish writes them in lower case.
    const monthWord = m => { const w = translateMonth(m).toLowerCase(); return currentLang === 'pl' ? w : w.charAt(0).toUpperCase() + w.slice(1); };
    // How the meadow stands in the game right now (Farmer Planner Link).
    const meadow = meadowLiveText(meadowLiveState(field, todayLiveFieldsById(farm)));
    const liveEl = document.getElementById('cuts-live');
    if (liveEl) {
        liveEl.hidden = !meadow;
        liveEl.innerHTML = meadow ? `<span class="live-link-dot" aria-hidden="true"></span> ${escapeHtml(meadow)}` : '';
    }
    let html = '';
    cuts.forEach((c, i) => {
        const need = cutChecksNeeded(farm, field, cutsFieldIdx, i);
        const checks = allChecks.filter(([k]) => need[k] || c[k]);
        const early = cutTooEarly(field, i);
        const badges = [
            c.auto ? `<span class="cuts-badge" title="${escapeHtml(t('cutsAutoHint'))}">${escapeHtml(t('cutsAuto'))}</span>` : '',
            c.game && c.game.harvested ? `<span class="cuts-badge cuts-badge--game" title="${fromGame}"><i class="fa-solid fa-gamepad" aria-hidden="true"></i> ${escapeHtml(t('cutsFromGame'))}</span>` : ''
        ].join('');
        html += `${i ? '<span class="cuts-link" aria-hidden="true"></span>' : ''}
        <div class="cuts-node${c.harvested ? ' is-done' : ''}">
            <span class="cuts-node-label">${t('cutsCutN').replace('{n}', i + 1)}${badges}</span>
            <button type="button" class="cuts-remove" data-cut="${i}" title="${t('cutsRemove')}" aria-label="${t('cutsRemove')}"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>
            <select class="feed-input cuts-month" data-cut="${i}" aria-label="${escapeHtml(t('cutsCutN').replace('{n}', i + 1))}">${cutsMonthOptions(c.month)}</select>
            ${early ? `<span class="cuts-warn"><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> ${escapeHtml(t('cutsTooEarly').replace('{month}', monthWord(early)))}</span>` : ''}
            <div class="cuts-use-row">
                <select class="feed-input cuts-use" data-cut="${i}">${CUT_USES.map(u => `<option value="${u}" ${c.use === u ? 'selected' : ''}>${t('cutUse_' + u)}</option>`).join('')}</select>
                ${perCut > 0 ? `<span class="cuts-yield">≈ ${litres(perCut)}</span>` : ''}
            </div>
            <div class="cuts-checks">${checks.map(([k, lbl]) => `<label><input type="checkbox" class="fp-check cuts-check" data-cut="${i}" data-key="${k}" ${c[k] ? 'checked' : ''}> <span>${t(lbl)}</span>${c.game && c.game[k] ? ` <i class="fa-solid fa-gamepad cuts-game-mark" title="${fromGame}" aria-label="${fromGame}"></i>` : ''}</label>`).join('')}</div>
        </div>`;
    });
    html += `${cuts.length ? '<span class="cuts-link" aria-hidden="true"></span>' : ''}
        <button type="button" class="cuts-add"><i class="fa-solid fa-plus" aria-hidden="true"></i> ${t('cutsAdd')}</button>`;
    body.innerHTML = html;
    const summary = document.getElementById('cuts-summary');
    if (summary) {
        const parts = [];
        if (cuts.length && perCut > 0) parts.push(t('cutsTotal').replace('{n}', cuts.length).replace('{l}', litres(perCut * cuts.length)));
        if (readyMonths.length) parts.push(t('cutsReadyMonths').replace('{list}', readyMonths.map(monthWord).join(', ')));
        summary.textContent = parts.join(' · ');
        summary.hidden = !parts.length;
    }
    const replan = document.getElementById('cuts-replan');
    if (replan) replan.hidden = !readyMonths.length;
    const add = body.querySelector('.cuts-add');
    if (add) add.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

// A cut planned before the field can have grown back from the cut before it:
// the month it is fully grown again (crop file), or null. A cut made is past
// warning.
function cutTooEarly(field, i) {
    const cuts = field.cuts || [];
    const prev = cuts[i - 1], cut = cuts[i];
    const a = cropFileRead(field.crop);
    if (!prev || !cut || cut.harvested || !prev.month || !cut.month || !a || !a.regrowAfter) return null;
    const ready = a.regrowAfter[String(prev.month).toUpperCase()];
    if (!ready) return null;
    const from = ALL_MONTHS.indexOf(String(prev.month).toUpperCase());
    const gap = m => (ALL_MONTHS.indexOf(m) - from + 12) % 12;
    return gap(String(cut.month).toUpperCase()) < gap(ready) ? ready : null;
}

function updateCutsField(fn) {
    const allFarms = getAllFarms();
    const farm = allFarms.find(f => f.id === currentFarmId);
    const field = farm && (farm.fields || [])[cutsFieldIdx];
    if (!field) return;
    if (!Array.isArray(field.cuts)) field.cuts = [];
    fn(field);
    saveFarmData(farm);
    renderCutsModal();
}

window.openCutsModal = function (idx) {
    cutsFieldIdx = idx;
    renderCutsModal();
    openModal(document.getElementById('cuts-modal'));
};

(function wireCutsModal() {
    const modal = document.getElementById('cuts-modal');
    const body = document.getElementById('cuts-body');
    if (!modal || !body) return;
    const close = () => { closeModal(modal); cutsFieldIdx = null; renderSeasonView(); };
    document.getElementById('cuts-close').addEventListener('click', close);
    const replan = document.getElementById('cuts-replan');
    if (replan) replan.addEventListener('click', () => updateCutsField(f => { replanCuts(getCurrentFarm(), f); }));
    modal.addEventListener('click', e => { if (e.target === modal) close(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && modal.style.display === 'flex') close(); });
    body.addEventListener('change', e => {
        const el = e.target;
        const i = el.dataset.cut;
        // A month or use picked by hand: the cut is the player's now, and the plan isn't made again.
        if (el.classList.contains('cuts-month')) {
            updateCutsField(f => { f.cuts[+i].month = el.value; delete f.cuts[+i].auto; f.cutsTouched = true; });
        } else if (el.classList.contains('cuts-use')) {
            updateCutsField(f => { f.cuts[+i].use = el.value; delete f.cuts[+i].auto; f.cutsTouched = true; });
        } else if (el.classList.contains('cuts-check')) {
            updateCutsField(f => {
                f.cuts[+i][el.dataset.key] = el.checked;
                // Linked to the field: limed = fresh liming (pH 100%), rolled = rolling chip on.
                if (el.dataset.key === 'limed' && el.checked) applyLiming(f, (getCurrentFarm() || {}).currentSeason || 1);
                if (el.dataset.key === 'rolled') { f.rolling = f.cuts.some(c => c.rolled); f.rollingDone = f.rolling; }
            });
        }
    });
    body.addEventListener('click', e => {
        if (e.target.closest('.cuts-add')) {
            updateCutsField(f => {
                const last = f.cuts[f.cuts.length - 1];
                const from = last ? last.month : (f.sowingMonth || '').toUpperCase();
                const idx = ALL_MONTHS.indexOf(from);
                const month = idx >= 0 ? ALL_MONTHS[(idx + 1) % 12] : '';
                f.cuts.push({ month, use: last ? last.use : 'hay', harvested: false, fertilized: false, limed: false, rolled: false });
                f.cutsTouched = true;
                // Grass you cut is in the ground — no seed needed for it any more.
                f.state = 'Planted';
            });
        }
        const rm = e.target.closest('.cuts-remove');
        if (rm) updateCutsField(f => { f.cuts.splice(+rm.dataset.cut, 1); f.cutsTouched = true; });
    });
})();

// State column: grassland gets a "Cuts" button (done / planned) that opens
// the cuts timeline; everything else the sown / not sown badge (a toggle in
// the current season).
// Grassland age is shown under the crop name (grassAgeCaption), not here, so
// the state column stays narrow.
// A planned cut of this month not made yet.
function fieldCutDue(field, month) {
    const m = String(month || '').toUpperCase();
    return !!m && (Array.isArray(field.cuts) ? field.cuts : []).some(c => !c.harvested && String(c.month || '').toUpperCase() === m);
}

function stateCellHtml(field, idx, isPastSeason, stateDisplay, month) {
    if (isCutCrop(field.crop)) {
        const cuts = Array.isArray(field.cuts) ? field.cuts : [];
        const done = cuts.filter(c => c.harvested).length;
        const text = cuts.length ? t('cutsBadge').replace('{done}', done).replace('{n}', cuts.length) : t('cutsBadgeEmpty');
        const cls = `badge badge--cuts${cuts.length && done === cuts.length ? ' is-complete' : ''}`;
        const title = t('cutsOpenHint');
        return isPastSeason
            ? `<span class="${cls}" title="${title}"><i class="fa-solid fa-scissors" aria-hidden="true"></i> ${text}</span>`
            : `<div class="state-pills"><button type="button" class="cuts-open" data-idx="${idx}" title="${title}"><span class="${cls}"><i class="fa-solid fa-scissors" aria-hidden="true"></i> ${text}</span></button>${fieldCutDue(field, month) ? `<button type="button" class="cuts-open" data-idx="${idx}" title="${title}"><span class="badge badge--job">${escapeHtml(t('cutDueNow'))}</span></button>` : ''}</div>`;
    }
    return isPastSeason ? stateDisplay : `<button type="button" class="state-toggle" data-idx="${idx}" title="${t('stateToggleHint')}">${stateDisplay}</button>`;
}

// --- Field view ("Pole") -----------------------------------------------------
// Everything about one field in one place: soil mix (editable), pH and lime,
// nitrogen and the fertilization plan, feed use, cuts, work, and what grew
// there in past seasons. Opened from the field number in the table.
let fieldModalIdx = null;
let fieldModalNumber = null;   // the open field's number, to find it again if the list changes

// After a change from outside (auto-sync, Link, another player) the open field
// window shows the farm as it is now, still on the same field.
function refreshOpenFieldModal() {
    const modal = document.getElementById('field-modal');
    if (fieldModalIdx === null || !modal || modal.style.display !== 'flex') return;
    const farm = getCurrentFarm();
    const fields = (farm && farm.fields) || [];
    if (!fields[fieldModalIdx] || String(fields[fieldModalIdx].number) !== String(fieldModalNumber)) {
        const idx = fields.findIndex(f => String(f.number) === String(fieldModalNumber));
        if (idx < 0) { closeModal(modal); fieldModalIdx = null; return; }
        fieldModalIdx = idx;
    }
    rerenderKeepingFocus(renderFieldModal, modal.querySelector('.modal-content'));
}
// One-shot status line under the soil section after "Load from the game".
let fieldViewSoilMsg = '';

// FS25_MoistureSystem: today's moisture for the main and catch crop, and the
// yield factor when one is harvested this month (see fieldMoistureInfo).
function fieldMoistureLineHtml(field, farm) {
    return [[field.crop, field.sowingMonth], [field.catchCrop, field.catchSowingMonth]].map(([crop, sow]) => {
        const m = crop ? fieldMoistureInfo(field, crop, sow, farm) : null;
        return m ? `<p class="settings-hint field-view-moisture">${t('yieldForecastColMoisture')} · ${escapeHtml(translateCropName(crop))}: ${moistureCellHtml(m.moisture, m.def, m.factor, m.now)}</p>` : '';
    }).join('');
}

// The game's yield multiplier for the crop in the ground now (link mod data):
// "Expected yield 7 600 l/ha (-12 %: fertilizer -8 %, lime -4 %)".
function fieldHarvestLineHtml(field, idx, farm) {
    if (!field.crop) return '';
    const y = fieldExpectedYield(field, idx, field.crop, getSupplyRates(), farm);
    if (!y.state || y.perHa === null) return '';
    const txt = harvestLossText(y.state);
    const perHa = Math.round(y.perHa).toLocaleString(FIN_LOCALE());
    const tail = txt.loss > 0
        ? ` <span class="yield-loss is-loss">(${txt.short}${txt.parts ? ': ' + escapeHtml(txt.parts) : ''})</span>`
        : ` <span class="yield-loss is-ok">${escapeHtml(t('harvestNoLoss'))}</span>`;
    return `<p class="settings-hint field-view-harvest">${escapeHtml(t('harvestExpected').replace('{l}', perHa))}${tail}</p>`;
}

// Precision Farming as the running game holds it (Farmer Planner Link): how much
// of the field is sampled, its soils and, over the sampled part, pH and
// nitrogen. Shown only; nothing of it is kept in the farm. '' when not live.
function fieldLivePfHtml(farm, field, soilKey) {
    const live = typeof liveLinkPfSoil === 'function' && modEnabled('precisionFarming') ? liveLinkPfSoil(farm) : null;
    const parts = live ? gameFieldIds(field).map(id => live[id]).filter(Boolean) : [];
    if (!parts.length) return '';
    const w = p => p.ha || 1;
    const total = parts.reduce((s, p) => s + w(p), 0);
    const sampled = parts.reduce((s, p) => s + p.sampled * w(p), 0) / total;
    const ids = soilTypeList().map(s => s.id);
    const mix = {};
    parts.forEach(p => p.counts.forEach((c, i) => { if (ids[i] && c > 0) mix[ids[i]] = (mix[ids[i]] || 0) + c * w(p); }));
    const values = [t('pfLiveSampled').replace('{pct}', Math.round(sampled * 100)), escapeHtml(soilMixLabel(mix))];
    const pf = sampled > 0 ? pfFieldData(soilKey) : null;
    if (pf && pf.live && pf.ph) values.push(t('pfLivePh').replace('{ph}', pf.ph.avg.toFixed(2)).replace('{opt}', pf.ph.optimal.toFixed(2)));
    if (pf && pf.live && pf.nitrogen) values.push(t('pfLiveN').replace('{n}', Math.round(pf.nitrogen.avg).toLocaleString(FIN_LOCALE())));
    const hint = sampled <= 0 ? 'pfLiveNoSamples' : (sampled < 0.995 ? 'pfLivePartHint' : 'pfLiveHint');
    return `<p class="field-view-pf-live">${values.join(' · ')}</p><p class="settings-hint">${t(hint)}</p>`;
}

let fieldViewTab = 'crop';

function renderFieldModal() {
    const farm = getCurrentFarm();
    const field = farm && (farm.fields || [])[fieldModalIdx];
    const body = document.getElementById('field-modal-body');
    if (!field || !body) return;
    const idx = fieldModalIdx;
    const rates = getSupplyRates();
    const num = (field.number || '').toString().trim();
    const soilKey = fertPlanSoilKey(field, idx);
    const planKey = fertPlanKey(field, idx);
    const area = parseFloat(field.area) || 0;
    const season = farm.currentSeason || 1;
    const fmt = (v, d = 0) => Number(v).toLocaleString(FIN_LOCALE(), { maximumFractionDigits: d });

    const name = fieldNameOf(farm, num);
    document.getElementById('field-modal-title').textContent = t('fieldViewTitle').replace('{field}', num || '–')
        + (name ? ' · ' + name : '')
        + (field.crop ? ' · ' + translateCropName(field.crop) : '');
    const summary = [
        `${area.toFixed(2)} ha${field.areaSource === 'game' ? ' (' + t('fieldViewFromGame') + ')' : ''}`,
        field.catchCrop ? t('catchCropShort') + ': ' + translateCropName(field.catchCrop) : '',
        field.sowingMonth ? t('thSowingMth') + ': ' + translateMonth(field.sowingMonth) : '',
        field.state === 'Planted' ? t('planted') : t('toPlant'),
        field.tillage === 'plowed' ? t('tillagePlowed') : (field.tillage === 'noTill' ? t('tillageNoTill') : ''),
        field.lease ? t('leaseLabel') : ''
    ].filter(Boolean).join(' · ');
    document.getElementById('field-modal-summary').textContent = summary;

    // One tab open at a time; what stays above them says which field this is.
    const tabs = { crop: '', work: '', soil: '', history: '' };
    const section = (title, inner) => `<section class="settings-group field-view-section"><h4>${title}</h4>${inner}</section>`;

    // Everything about this field's crop is edited here and saved straight away:
    // crop, catch crop, months, state, tillage and the rotation cycle.
    const sel = (cls, label, options, hint) => `<label class="settings-field"><span${hint ? ` title="${escapeHtml(hint)}"` : ''}>${label}</span><select class="${cls}">${options}</select></label>`;
    // Two values side by side: [value, text, colour modifier of .tillage-switch-option].
    const choice = (cls, label, current, options) => `<div class="settings-field"><span>${label}</span><div class="tillage-switch field-view-switch" role="group" aria-label="${escapeHtml(label)}">${options.map(([v, text, mod]) => `<button type="button" class="tillage-switch-option tillage-switch-option--${mod} ${cls}${current === v ? ' is-active' : ''}" data-value="${v}" aria-pressed="${current === v}">${text}</button>`).join('')}</div></div>`;
    const identity = fieldViewIdentityHtml(farm, field, num, name);
    tabs.crop += section(t('fieldViewCrop'), `<div class="field-view-crop-grid">
        ${sel('field-view-crop', t('thCrop'), cropOptionsHtml(field.crop, t('selectPlaceholder')))}
        ${sel('field-view-sow', t('thSowingMth'), generateMonthOptionsHtml(field.crop, field.sowingMonth))}
        ${sowPickChipsHtml(field.sowingMonth, field.crop)}
        ${choice('field-view-state', t('thState'), field.state === 'Planted' ? 'Planted' : 'To Plant', [['To Plant', t('toPlant'), 'plowed'], ['Planted', t('planted'), 'notill']])}
        ${choice('field-view-tillage', t('thTillage'), field.tillage || '', [['plowed', t('tillagePlowed'), 'plowed'], ['noTill', t('tillageNoTill'), 'notill']])}
    </div><p class="settings-hint">${t('fieldViewCropHint')}</p>${fieldMoistureLineHtml(field, farm)}${fieldHarvestLineHtml(field, idx, farm)}${fieldFinishHtml(farm, field, idx)}`);
    tabs.crop += section(t('thCatchCrop'), `<div class="field-view-crop-grid">
        ${sel('field-view-catch', t('thCrop'), cropOptionsHtml(field.catchCrop, t('catchCropNone'), true), t('catchCropHint'))}
        ${field.catchCrop ? sel('field-view-catch-sow', t('thSowingMth'), generateMonthOptionsHtml(field.catchCrop, field.catchSowingMonth)) : ''}
    </div>`);
    tabs.crop += section(t('rotTitle'), rotationFieldViewHtml(farm, field));
    const rcr = fieldRcrHtml(field);
    if (rcr) tabs.crop += section(t('rcrTitle'), rcr);

    // Soil (editable — same data as the Field soil type view).
    const mix = (rates.fieldSoil && rates.fieldSoil[soilKey]) || {};
    tabs.soil += section(t('fieldViewSoil'), `<div class="field-soil-grid">${soilTypeList().map(s => `<label class="settings-field">
            <span>${escapeHtml(soilLabel(s.id))}</span>
            <input type="number" min="0" max="100" step="1" class="field-view-soil" data-soil="${s.id}" value="${mix[s.id] != null ? mix[s.id] : ''}" placeholder="0">
        </label>`).join('')}</div>${soilMixBarHtml(soilKey)}<p class="settings-hint">${t('fieldViewSoilHint')}</p>${fieldViewSoilImportHtml(farm)}`);

    const livePf = fieldLivePfHtml(farm, field, soilKey);
    if (livePf) tabs.soil += section(t('fieldViewPfLive'), livePf);

    // pH and lime.
    const lime = getLimeStatus(field, idx, season, rates);
    let limeText;
    if (lime.pf) {
        limeText = t('limeTitlePf').replace('{ph}', lime.pf.avg.toFixed(2)).replace('{opt}', lime.pf.optimal.toFixed(2))
            + (lime.pf.limeL >= 1 ? ' · ' + t('limeTitlePfNeed').replace('{l}', fmt(lime.pf.limeL)) : '');
    } else if (lime.ph != null) {
        limeText = buildLimeTitle(lime.ph, lime.status, field.limeAppliedSeason);
    } else {
        limeText = t('fieldViewNoLime');
    }
    tabs.soil += section(t('fieldViewLime'), `<p>${escapeHtml(limeText)}</p>`);

    // Notes pinned to this field (added and edited in Notes).
    if (num) {
        const fieldNotes = loadNotes(farm).filter(n => noteHasField(n, num));
        tabs.history += section(t('fieldViewNotes'), fieldNotes.length
            ? `<ul class="field-view-notes">${fieldNotes.map(n => `<li><strong>${escapeHtml(n.title)}</strong>${(n.months || []).length ? ` <span class="settings-hint">${n.months.map(translateMonth).join(', ')}</span>` : ''}</li>`).join('')}</ul>`
            : `<p class="settings-hint">${t('fieldViewNotesNone')}</p>`);
    }

    // Nitrogen: a simple fertilization plan (the full one stays in Supplies).
    if (field.crop && area > 0) {
        const d = computeFieldFertPlan(planKey, soilKey, field.crop, area, rates);
        const kgN = t('suppliesNRateUnit');
        const status = d.covered
            ? `<span class="fertplan-status is-covered">${t('fertPlanCovered')}</span>`
            : `${fmt(d.mineralRate)} ${kgN} · ${fmt(d.mineralLitres * area * d.buffer)} l`;
        tabs.soil += section(t('fieldViewFert'), `
            <p class="details-category field-view-fert-target"><span>${t('fertPlanColTarget')}</span><span class="details-category-value">${fmt(d.targetRate)} ${kgN}</span></p>
            <label class="fertplan-field">
                <span>${t('fertPlanColExisting')}</span>
                <span class="fertplan-input-wrap"><input type="number" min="0" step="5" class="field-view-fert" data-key="existingN" value="${d.existingRate > 0 && !d.existingFromGame ? d.existingRate : ''}" placeholder="${d.existingFromGame ? d.existingRate : 0}"><span class="supply-unit">${kgN}</span></span>
                ${d.existingFromGame ? `<small class="fertplan-from-game">${t('fertPlanExistingFromGame')}</small>` : ''}
            </label>
            <label class="fertplan-field">
                <span>${t('fertPlanColOrg')}</span>
                <span class="fertplan-input-wrap"><input type="number" min="0" step="5" class="field-view-fert" data-key="orgN" value="${d.orgRate > 0 ? d.orgRate : ''}" placeholder="0"><span class="supply-unit">${kgN}</span></span>
            </label>
            ${fertOrgVolHtml(d, fmt)}
            ${fertLegumeHtml(d, fmt)}
            <p class="details-category field-view-fert-result"><span>${t('fertPlanColMineralN')}</span><span class="details-category-value">${status}</span></p>
            <label class="fertplan-field fertplan-checkbox-field">
                <span>${t('fertPlanManureApplied')}</span>
                <input type="checkbox" class="field-view-fert-done" data-prop="manure" ${field.manure ? 'checked' : ''}>
            </label>
            <label class="fertplan-field fertplan-checkbox-field">
                <span>${t('fertPlanFertilizerApplied')}</span>
                <input type="checkbox" class="field-view-fert-done" data-prop="fertilizer" ${field.fertilizer ? 'checked' : ''}>
            </label>`);
    }

    // Feed use (same choices as the Feed planner).
    const plan = getFeedPlan(farm);
    const feedRows = buildFeedSupply(farm, plan, rates).rows.filter(r => r.key === planKey || r.key === planKey + ':catch');
    if (feedRows.length) {
        tabs.crop += section(t('fieldViewFeed'), feedRows.map(r => {
            const label = translateCropName(r.crop) + (r.isCatch ? ' (' + t('catchCropShort') + ')' : '');
            if (r.use === 'cuts') return `<p>${escapeHtml(label)}: ${t('feedUseCuts').replace('{n}', r.cuts)}</p>`;
            const opts = ['sale', ...r.uses].map(u => `<option value="${u}" ${r.use === u ? 'selected' : ''}>${t('feedUse_' + u)}</option>`).join('');
            return `<label class="settings-field"><span>${escapeHtml(label)}</span><select class="field-view-use" data-key="${escapeHtml(r.key)}">${opts}</select></label>`;
        }).join(''));
    }

    // Cuts / work / treatments.
    const work = [];
    if (isCutCrop(field.crop)) {
        const cuts = Array.isArray(field.cuts) ? field.cuts : [];
        work.push(`<p>${cuts.length ? t('cutsBadge').replace('{done}', cuts.filter(c => c.harvested).length).replace('{n}', cuts.length) : t('cutsBadgeEmpty')}</p>
            <button type="button" class="settings-btn field-view-cuts">${t('cutsOpenHint')}</button>`);
    } else if (field.crop) {
        // The work list itself, ticked off right here; reorder / add / remove in the work window.
        const list = withSowFromState(field, fieldWork(field) || suggestedWork(field, idx, farm));
        work.push((list.length
            ? `<ul class="field-view-work-list">${workListItemsHtml(field, list, (w, i) => `<li class="${w.done ? 'is-done' : ''}"><label><input type="checkbox" class="field-view-work-check fp-check" data-i="${i}" ${w.done ? 'checked' : ''}> ${escapeHtml(workStepLabel(field, w))}${workStepTagHtml(field, w)}</label></li>`)}</ul>`
            : `<p class="settings-hint">${t('workEmpty')}</p>`)
            + `<p class="settings-hint">${t(fieldWork(field) ? 'workIntro' : 'workIntroSuggested')}</p>
            <button type="button" class="settings-btn field-view-work"><i class="fa-solid fa-list-check" aria-hidden="true"></i> ${t('workEditList')}</button>`);
    }
    const state = (v, map) => t(map[v] || map['']);
    const rollingLine = cropNeedsRolling(field.crop) ? ' · ' + t(field.rolling ? (field.rollingDone ? 'rollingDone' : 'rollingPlanned') : 'rollingOff') : '';
    work.push(`<p class="settings-hint">${state(field.weeds || '', WEEDS_TITLES)}${rollingLine}</p>`);
    tabs.work += section(t('fieldViewWork'), work.join(''));

    tabs.history += section(t('fieldLogTitle'), fieldLogSectionHtml(farm, gameFieldIds(field)));

    // History of this field number.
    const history = loadSeasonHistory(farm, season);
    const past = Object.keys(history).map(Number).sort((a, b) => b - a).map(s => {
        const crops = (history[s] || []).filter(f => (f.number || '').toString().trim() === num && f.crop).map(f => translateCropName(f.crop));
        return crops.length ? `<li>${t('season')} ${s}: ${escapeHtml(crops.join(', '))}</li>` : '';
    }).filter(Boolean);
    tabs.history += section(t('fieldViewHistory'), past.length ? `<ul class="field-view-history">${past.join('')}</ul>` : `<p class="settings-hint">${t('fieldViewNoHistory')}</p>`);

    const tabBtn = (id, label) => `<button type="button" class="settings-tab field-view-tab${fieldViewTab === id ? ' is-active' : ''}" role="tab" aria-selected="${fieldViewTab === id}" data-tab="${id}">${t(label)}</button>`;
    body.innerHTML = identity
        + `<div class="settings-tabs field-view-tabs" role="tablist">${tabBtn('crop', 'fieldViewTabCrop')}${tabBtn('work', 'fieldViewTabWork')}${tabBtn('soil', 'fieldViewTabSoil')}${tabBtn('history', 'fieldViewTabHistory')}</div>`
        + Object.keys(tabs).map(id => `<div class="field-view-pane" data-pane="${id}" role="tabpanel"${fieldViewTab === id ? '' : ' hidden'}>${tabs[id]}</div>`).join('');
}

// Realistic Crop Rotation: what the mod knows about the field in the game — its
// last crops, outbreaks the game shows and diseases left in the soil. '' without the mod.
function fieldRcrHtml(field) {
    const data = rcrFieldData(field).filter(d => d.rot || d.disease);
    if (!data.length) return '';
    const pct = v => Math.round(v * 100) + ' %';
    const treat = g => {
        const tr = (RCR_DATA.config.groups[g] || {}).treatment || 'NONE';
        return tr === 'NONE' ? t('rcrTreatNone') : t('rcrTreat_' + tr);
    };
    return data.map(d => {
        const vis = rcrVisibleDisease(RCR_DATA.config, d.disease);
        return [
            data.length > 1 ? `<div class="hub-panel-subtitle">${escapeHtml(t('rcrFieldHead').replace('{id}', d.id))}</div>` : '',
            `<div class="rcr-field-row"><span class="rcr-field-label">${t('rcrHistory')}</span><div class="rcr-crops">${(d.rot && rcrChainHtml(d.rot)) || '–'}</div></div>`,
            vis.infections.length
                ? `<ul class="rotation-warnings">${vis.infections.map(i => `<li class="is-${i.severity >= 0.6 ? 'red' : 'yellow'}">${escapeHtml(t('rcrInfection').replace('{disease}', rcrDiseaseName(i.name)).replace('{pct}', pct(i.severity)).replace('{treat}', treat(i.name)))}</li>`).join('')}</ul>`
                : `<p class="settings-hint">${t('rcrNoInfection')}</p>`,
            vis.reservoir.length
                ? `<div class="rcr-field-row"><span class="rcr-field-label">${t('rcrSoilRisk')}</span><div class="rcr-chips">${vis.reservoir.map(r => `<span class="rcr-chip is-soil"><i class="fa-solid fa-mound" aria-hidden="true"></i> ${escapeHtml(rcrDiseaseName(r.name))} ${pct(r.load)}</span>`).join('')}</div></div>`
                : ''
        ].join('');
    }).join('') + `<p class="settings-hint">${t('rcrHint')}</p>`;
}

// Number, name, area and lease: above the tabs, saved as soon as they change.
function fieldViewIdentityHtml(farm, field, num, name) {
    const shared = (farm.fields || []).filter(f => (f.number || '').toString().trim() === num).length > 1;
    const size = farm.fieldSizes && farm.fieldSizes[num] !== undefined ? farm.fieldSizes[num] : '';
    const lease = field.lease || null;
    return `<section class="settings-group field-view-section field-view-identity"><div class="field-view-identity-grid">
        <label class="settings-field"><span>${t('thFieldNo')}</span><input type="text" class="field-view-number" value="${escapeHtml(num)}"></label>
        <label class="settings-field"><span>${t('thFieldHa')}</span><input type="text" inputmode="decimal" class="field-view-area" value="${escapeHtml(String(field.area || ''))}" placeholder="0.00"${field.areaSource === 'game' ? ` title="${escapeHtml(t('fieldViewFromGame'))}"` : ''}></label>
        ${shared ? `<label class="settings-field"><span title="${escapeHtml(t('fieldSizeHint'))}">${t('fieldSizeLabel')}</span><input type="text" inputmode="decimal" class="field-view-size" value="${escapeHtml(String(size))}" placeholder="0.00"></label>` : ''}
        ${num ? `<label class="settings-field field-view-name-field"><span>${t('fieldName')}</span><input type="text" class="field-view-name" maxlength="40" value="${escapeHtml(name)}" placeholder="${escapeHtml(t('fieldNamePlaceholder'))}"></label>` : ''}
    </div>
    <div class="field-view-lease-row">
        <label class="lease-check"><input type="checkbox" class="field-view-lease fp-check" ${lease ? 'checked' : ''}> ${t('leaseLabel')}</label>
        ${lease ? `<label class="settings-field"><span>${t('leaseSeasons')}</span><input type="number" min="1" max="50" step="1" class="field-view-lease-seasons" value="${lease.seasons || ''}" placeholder="–"></label>
        <label class="settings-field"><span>${t('leaseThen')}</span><select class="field-view-lease-then">
            <option value="return" ${lease.then === 'return' ? 'selected' : ''}>${t('leaseReturn')}</option>
            <option value="buy" ${lease.then === 'buy' ? 'selected' : ''}>${t('leaseBuy')}</option>
        </select></label>` : ''}
    </div></section>`;
}

// A new number moves the field's soil, plan and name with it, as Edit does. A
// number another row has makes both one field shared by two crops, so ask.
async function changeFieldNumberFromView(idx, value) {
    const refresh = () => rerenderKeepingFocus(renderFieldModal, document.querySelector('#field-modal .modal-content'));
    const to = (value || '').trim();
    const farm = getCurrentFarm();
    const field = farm && (farm.fields || [])[idx];
    if (!field) return;
    if (to === (field.number || '').toString().trim()) { refresh(); return; }
    if (!to) {
        refresh();
        showNotice(t('missingFieldNumberTitle'), t('fieldNumberEmpty'), true);
        return;
    }
    if (farm.fields.some((f, i) => i !== idx && (f.number || '').toString().trim() === to)) {
        const yes = await showConfirm({
            title: t('fieldNumberTakenTitle').replace('{n}', to),
            body: t('fieldNumberTakenBody'),
            confirmText: t('fieldNumberTakenConfirm')
        });
        if (yes !== true) { refresh(); return; }
    }
    const live = getCurrentFarm();
    const before = JSON.parse(JSON.stringify(live.fields));
    live.fields[idx].number = to;
    if (idx === fieldModalIdx) fieldModalNumber = to;
    migrateFieldKeys(live, before, live.fields);
    saveFarmData(live);
    refresh();
}

window.openFieldModal = function (idx, tab) {
    markFieldViewKnown();
    fieldModalIdx = idx;
    const openFarm = getCurrentFarm();
    fieldModalNumber = openFarm && openFarm.fields[idx] ? openFarm.fields[idx].number : null;
    fieldViewTab = tab || 'crop';
    renderFieldModal();
    const modal = document.getElementById('field-modal');
    if (modal) {
        openModal(modal);
        const content = modal.querySelector('.modal-content');
        if (content) content.scrollTop = 0;
    }
};

(function wireFieldModal() {
    const modal = document.getElementById('field-modal');
    const body = document.getElementById('field-modal-body');
    if (!modal || !body) return;
    const close = () => { closeModal(modal); fieldModalIdx = null; renderSeasonView(); renderRotationModal(); };
    document.getElementById('field-modal-close').addEventListener('click', close);
    modal.addEventListener('click', e => { if (e.target === modal) close(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && modal.style.display === 'flex') close(); });
    body.addEventListener('change', async e => {
        const el = e.target;
        const farm = getCurrentFarm();
        const field = farm && (farm.fields || [])[fieldModalIdx];
        if (!field) return;
        const rotated = await handleRotationFieldViewChange(el, farm, field);
        if (rotated) {
            saveFarmData(rotated);
            rerenderKeepingFocus(renderFieldModal, modal.querySelector('.modal-content'));
        } else if (el.classList.contains('field-view-number')) {
            changeFieldNumberFromView(fieldModalIdx, el.value);
        } else if (el.classList.contains('field-view-area')) {
            const n = parseDecimal(el.value);
            if (!isNaN(n) && n >= 0 && n !== (parseFloat(field.area) || 0)) {
                field.area = String(n);
                // Typed by hand: overrides the area from the game.
                field.areaSource = 'manual';
                saveFarmData(farm);
            }
            rerenderKeepingFocus(renderFieldModal, modal.querySelector('.modal-content'));
        } else if (el.classList.contains('field-view-size')) {
            const key = (field.number || '').toString().trim();
            const n = parseDecimal(el.value);
            farm.fieldSizes = { ...(farm.fieldSizes || {}) };
            if (!el.value.trim()) delete farm.fieldSizes[key];
            else if (!isNaN(n) && n > 0) farm.fieldSizes[key] = n;
            saveFarmData(farm);
            rerenderKeepingFocus(renderFieldModal, modal.querySelector('.modal-content'));
        } else if (el.matches('.field-view-lease, .field-view-lease-seasons, .field-view-lease-then')) {
            const wrap = el.closest('.field-view-lease-row');
            const on = wrap.querySelector('.field-view-lease').checked;
            const seasons = wrap.querySelector('.field-view-lease-seasons');
            const then = wrap.querySelector('.field-view-lease-then');
            field.lease = on ? leaseFromValues(field.lease, farm, seasons ? seasons.value : '', then ? then.value : 'return') : null;
            saveFarmData(farm);
            rerenderKeepingFocus(renderFieldModal, modal.querySelector('.modal-content'));
        } else if (el.classList.contains('field-view-name')) {
            setFieldName(farm, field.number, el.value);
            saveFarmData(farm);
            rerenderKeepingFocus(renderFieldModal, modal.querySelector('.modal-content'));
        } else if (el.matches('.field-view-crop, .field-view-sow, .field-view-catch, .field-view-catch-sow')) {
            const before = JSON.parse(JSON.stringify(farm.fields));
            if (el.classList.contains('field-view-crop')) {
                field.crop = el.value;
                // A month picked first stays when the crop can be sown in it.
                if (field.crop && !cropSownIn(field.crop, field.sowingMonth)) field.sowingMonth = '';
            } else if (el.classList.contains('field-view-sow')) {
                field.sowingMonth = el.value;
            } else if (el.classList.contains('field-view-catch')) {
                field.catchCrop = el.value;
                field.catchSowingMonth = '';
            } else {
                field.catchSowingMonth = el.value;
            }
            // Fertilization plan, feed use and straw are keyed by number + crop.
            migrateFieldKeys(farm, before, farm.fields);
            saveFarmData(farm);
            rerenderKeepingFocus(renderFieldModal, modal.querySelector('.modal-content'));
        } else if (el.classList.contains('field-view-soil')) {
            const r = getSupplyRates();
            const k = fertPlanSoilKey(field, fieldModalIdx);
            if (!r.fieldSoil) r.fieldSoil = {};
            if (!r.fieldSoil[k]) r.fieldSoil[k] = {};
            const n = parseFloat(el.value);
            if (el.value === '' || isNaN(n) || n <= 0) delete r.fieldSoil[k][el.dataset.soil];
            else r.fieldSoil[k][el.dataset.soil] = n;
            if (Object.keys(r.fieldSoil[k]).length === 0) delete r.fieldSoil[k];
            saveSupplyRates(r);
            rerenderKeepingFocus(renderFieldModal, modal.querySelector('.modal-content'));
        } else if (el.classList.contains('field-view-fert')) {
            setFertPlanValue(fertPlanKey(field, fieldModalIdx), el.dataset.key, el.value);
            rerenderKeepingFocus(renderFieldModal, modal.querySelector('.modal-content'));
        } else if (el.classList.contains('field-view-work-check')) {
            const i = +el.dataset.i;
            changeFieldWork(farm, field, fieldModalIdx, (work, f, fm) => setWorkStepDone(work, i, el.checked, f, fm));
            saveFarmData(farm);
            rerenderKeepingFocus(renderFieldModal, modal.querySelector('.modal-content'));
        } else if (el.classList.contains('field-view-fert-done')) {
            field[el.dataset.prop] = el.checked;
            saveFarmData(farm);
            rerenderKeepingFocus(renderFieldModal, modal.querySelector('.modal-content'));
        } else if (el.classList.contains('field-view-use')) {
            const plan = getFeedPlan(farm);
            plan.fieldUse[el.dataset.key] = el.value;
            saveFeedPlan(plan);
            renderFieldModal();
        }
    });
    body.addEventListener('click', e => {
        const tabBtn = e.target.closest('.field-view-tab');
        if (tabBtn) {
            fieldViewTab = tabBtn.dataset.tab;
            renderFieldModal();
            modal.querySelector('.modal-content').scrollTop = 0;
            return;
        }
        const farm = getCurrentFarm();
        const idx = fieldModalIdx;
        const field = farm && (farm.fields || [])[idx];
        if (!field) return;
        const pick = e.target.closest('.sow-pick-chip');
        if (pick) {
            const before = JSON.parse(JSON.stringify(farm.fields));
            field.crop = pick.dataset.crop;
            migrateFieldKeys(farm, before, farm.fields);
            saveFarmData(farm);
            rerenderKeepingFocus(renderFieldModal, modal.querySelector('.modal-content'));
            return;
        }
        const stateBtn = e.target.closest('.field-view-state');
        if (stateBtn) {
            field.state = stateBtn.dataset.value;
            syncSowStep(field);
            saveFarmData(farm);
            rerenderKeepingFocus(renderFieldModal, modal.querySelector('.modal-content'));
            return;
        }
        // Clicking the active choice clears it, as in Edit.
        const tillageBtn = e.target.closest('.field-view-tillage');
        if (tillageBtn) {
            field.tillage = field.tillage === tillageBtn.dataset.value ? null : tillageBtn.dataset.value;
            saveFarmData(farm);
            rerenderKeepingFocus(renderFieldModal, modal.querySelector('.modal-content'));
            return;
        }
        const finishBtn = e.target.closest('.field-view-finish, .field-view-finish-undo');
        if (finishBtn) {
            const crop = field.crop;
            if (finishBtn.classList.contains('field-view-finish')) {
                finishFieldCrop(farm, idx, rotationFillMode(farm) !== 'off');
                showAutoSyncToast(t('fieldFinishDone').replace('{crop}', translateCropName(crop)), 3000);
            } else {
                undoFieldFinish(farm, idx);
            }
            saveFarmData(farm);
            renderSeasonView();
            rerenderKeepingFocus(renderFieldModal, modal.querySelector('.modal-content'));
            return;
        }
        if (handleRotationFieldViewClick(e.target, farm, field)) {
            saveFarmData(farm);
            rerenderKeepingFocus(renderFieldModal, modal.querySelector('.modal-content'));
            return;
        }
        if (e.target.closest('.field-view-soil-all')) {
            close();
            showPlannerView('fieldsoil');
            return;
        }
        if (e.target.closest('.field-view-soil-import')) {
            fieldViewSoilMsg = importFieldSoilFromGame(farm, fertPlanSoilKey(field, idx));
            rerenderKeepingFocus(renderFieldModal, modal.querySelector('.modal-content'));
            return;
        }
        if (e.target.closest('.field-view-cuts')) {
            close();
            openCutsModal(idx);
        } else if (e.target.closest('.field-view-work')) {
            close();
            workReturnToField = idx;
            openWorkModal(idx);
        }
    });
})();

// --- Field work queue ("Prace") ----------------------------------------------
// field.work = [{ step, done }] in the order you do them — catch crop and main
// crop in one list (e.g. green rye: fertilize, mow, bale, wrap; then beet:
// cultivate, sow, fertilize, weeds). The button next to the state shows the
// next step. Without a list of your own it suggests one from the sowing month:
// before it -> cultivate / lime, in it -> cultivate / sow / roll, after -> fertilize / weeds.
// Lime only while the pH needs it (the game's pH with Precision Farming) and
// the crop uses lime up; no weeds step on a ploughed field.
// A list of your own belongs to the crops it was made for (field.workFor): plan
// another crop or catch crop, however that happens, and the suggestion is back.
// With a catch crop the list has two parts, each under its own heading: the
// catch crop's steps carry part: 'catch', the main crop's none.
const WORK_STEPS = ['merge', 'fertilize', 'manure', 'lime', 'mow', 'bale', 'harvestWrap', 'harvest', 'mulch', 'cultivate', 'plow', 'stones', 'sow', 'sowCatch', 'roll', 'weeds'];
// Done on the ground before sowing, so still done when another crop is planned instead.
const GROUND_WORK_STEPS = ['cultivate', 'plow', 'stones', 'lime'];

// The crops a work list is made for.
function workCropsKey(field) {
    return cropOrderKey(field.crop) + '|' + cropOrderKey(field.catchCrop);
}

// A row joining several game fields ("10-11") has to be worked as one first:
// the strip between them cultivated or ploughed over. Once ticked off it's
// remembered per field number (farm.mergedFields), so it isn't suggested again.
function needsMerging(field, farm) {
    const parts = String(field.number || '').split(/[^0-9]+/).filter(Boolean);
    const key = String(field.number || '').trim();
    return parts.length > 1 && !(farm && farm.mergedFields && farm.mergedFields[key]);
}

// A catch crop comes before the main crop (green rye before beet) when it's
// sown before the main crop's harvest, counting from the main sowing month;
// sown at or after that harvest (a rotation's catch crop) it comes after.
// Without a calendar or months to compare, before — as it always was.
function catchCropComesFirst(field) {
    const sow = (field.sowingMonth || '').toUpperCase();
    const catchSow = (field.catchSowingMonth || '').toUpperCase();
    const harvest = String((CROP_CALENDAR[field.crop] || {})[sow] || '').toUpperCase();
    const from = ALL_MONTHS.indexOf(sow);
    if (from < 0 || ALL_MONTHS.indexOf(catchSow) < 0 || ALL_MONTHS.indexOf(harvest) < 0) return true;
    const offset = m => (ALL_MONTHS.indexOf(m) - from + 12) % 12;
    if (!offset(harvest)) return true;
    return offset(catchSow) < offset(harvest);
}

// Deep Tillage (FS25_SubsoilerNoWeeds): sowing on "Cultivated" ground plants no
// weeds. Before sowing the ground says so, after it the weeds the save shows.
function deepTilledFrom(games, grows) {
    return games.every(g => (grows ? g.weedState === 0 : g.groundType === 'CULTIVATED'));
}

function fieldDeepTilledNoWeeds(field, active = modEnabled('deepTillage')) {
    return !!(active && field.deepTilled && field.weeds !== 'needed');
}

// idx: the field's index in farm.fields (for its soil mix, see getLimeStatus).
function suggestedWork(field, idx, farm) {
    const steps = [];
    // Green cover and forage are mown and baled, a crop grown for itself is harvested.
    const catchSteps = isCatchOnlyCrop(field.catchCrop) || isCutCrop(field.catchCrop)
        ? ['sowCatch', 'fertilize', 'mow', 'bale', 'harvestWrap']
        : ['sowCatch', 'fertilize', 'harvest'];
    const catchFirst = field.catchCrop && catchCropComesFirst(field);
    if (catchFirst) steps.push(...catchSteps);
    const mainFrom = steps.length;
    const sow = ALL_MONTHS.indexOf((field.sowingMonth || '').toUpperCase());
    const cur = ALL_MONTHS.indexOf(((farm && farm.month) || '').toUpperCase());
    // Months until the sowing month (0 = this month), wrapping round the year.
    const until = sow >= 0 && cur >= 0 ? (sow - cur + 12) % 12 : 0;
    const sown = field.state === 'Planted';
    const plowed = field.tillage === 'plowed';
    // Mechanics switched off in the game settings get no steps (null = unknown, keep them).
    const rules = (farm && farm.gameRules) || {};
    if (!sown) {
        if (needsMerging(field, farm)) steps.push('merge');
        // The game asks for ploughing (see syncWorkFromSave): plough first, then the seedbed.
        if (!plowed && field.plowRequired) steps.push('plow');
        steps.push(plowed ? 'plow' : 'cultivate');
        // Stones the link mod found (see syncWorkFromSave): collect them before sowing.
        if (field.stones !== undefined && rules.stones !== false) steps.push('stones');
        if (until > 0 && rules.lime !== false && !cropKeepsLime(field.crop)
            && getLimeStatus(field, idx, (farm && farm.currentSeason) || 1, getSupplyRates()).status !== 'active') steps.push('lime');
        steps.push('sow');
        if (field.rolling && cropNeedsRolling(field.crop)) steps.push('roll');
    }
    steps.push('fertilize');
    if (!plowed && rules.weeds !== false && !fieldDeepTilledNoWeeds(field)) steps.push('weeds');
    const mainTo = steps.length;
    if (field.catchCrop && !catchFirst) steps.push(...catchSteps);
    const groundDone = fieldWork(field) ? [] : (field.work || []).filter(w => w.done && !w.part && GROUND_WORK_STEPS.includes(w.step)).map(w => w.step);
    return steps.map((step, i) => {
        if (field.catchCrop && (i < mainFrom || i >= mainTo)) return { step, done: false, part: 'catch' };
        return { step, done: groundDone.includes(step) };
    });
}

// A step's name: with a catch crop, sowing says whose.
function workStepLabel(field, w) {
    return t(w.step === 'sow' && field.catchCrop ? 'work_sowMain' : 'work_' + w.step);
}

// The list's items, with a heading wherever the part changes ("Crop: wheat",
// "Catch crop: oilseed radish"). Lists made before the parts have none.
function workListItemsHtml(field, list, itemHtml) {
    const parts = !!field.catchCrop && list.some(w => w.part === 'catch');
    let html = '', prev = null;
    list.forEach((w, i) => {
        const part = w.part === 'catch' ? 'catch' : 'main';
        if (parts && part !== prev) {
            const crop = translateCropName(part === 'catch' ? field.catchCrop : field.crop);
            html += `<li class="work-part-head">${escapeHtml(t(part === 'catch' ? 'workPartCatch' : 'workPartMain').replace('{crop}', crop))}</li>`;
        }
        prev = part;
        html += itemHtml(w, i);
    });
    return html;
}

// Moves a step one place: within its part a swap, across a heading it joins
// the part next to it and stays where it is.
function moveWorkStep(work, i, dir) {
    const j = i + dir;
    if (!work[i] || !work[j]) return;
    if ((work[i].part || '') === (work[j].part || '')) { [work[i], work[j]] = [work[j], work[i]]; return; }
    if (work[j].part) work[i].part = work[j].part;
    else delete work[i].part;
}

// A new step goes at the end of its part ('catch' or '' for the main crop).
function addWorkStep(work, step, part, field) {
    const item = part ? { step, done: false, part } : { step, done: false };
    let at = -1;
    work.forEach((w, i) => { if ((w.part || '') === part) at = i; });
    if (at < 0) {
        // The part's first step: before the other part if it comes first.
        const first = part ? catchCropComesFirst(field) : !catchCropComesFirst(field);
        at = first ? -1 : work.length - 1;
    }
    work.splice(at + 1, 0, item);
}

// The field's own list, or null when it never had one or it was made for other
// crops (then the month-based suggestion shows). A list you emptied stays empty
// (field.workCleared) — an empty field.work without the flag is how older
// versions cleared it.
function fieldWork(field) {
    if (!Array.isArray(field.work) || field.workFor !== workCropsKey(field)) return null;
    return field.work.length || field.workCleared ? field.work : null;
}

// Next step for the table button: your list, else the month-based suggestion.
// The field's state is the one truth for sowing: a Sow step is done exactly
// when the field is sown (the state badge and the checklist can't disagree).
// Work found in the save (field.workDetected, see syncWorkFromSave) ticks its
// steps too: a flag every step of that kind, a count that many of them (a
// step ticked by hand uses one up); weeds and rolling follow their chips.
function withSowFromState(field, list) {
    const det = field.workDetected || {};
    const left = {};
    Object.keys(det).forEach(k => { if (typeof det[k] === 'number') left[k] = det[k]; });
    return list.map(w => {
        if (w.step === 'sow') return { ...w, done: field.state === 'Planted' };
        if (left[w.step] > 0) {
            left[w.step]--;
            return w.done ? w : { ...w, done: true };
        }
        if (w.done) return w;
        const found = det[w.step] === true
            || (w.step === 'weeds' && (field.weeds === 'done' || field.weeds === 'hoed'))
            || (w.step === 'roll' && !!field.rollingDone);
        return found ? { ...w, done: true } : w;
    });
}

// Unticking a step by hand drops what the save said about it.
function forgetDetectedStep(field, step) {
    const det = field.workDetected;
    if (!det || det[step] === undefined) return;
    if (typeof det[step] === 'number' && det[step] > 1) det[step]--;
    else delete det[step];
    if (!Object.keys(det).length) delete field.workDetected;
}

// Writes the state into the field's own list (after the state changed elsewhere).
function syncSowStep(field) {
    const own = fieldWork(field);
    if (own) field.work = withSowFromState(field, own);
}

// Is this job for now? The one rule behind the table's job badge (faded when
// not) and What to do today (lists it only when it is). Sowing and harvest wait
// for their month. Your own list and a sown field's jobs are always for now; on
// a field still to be sown the ground work starts the month before its sowing.
function fieldJobDue(field, step, month, part) {
    if (!month) return true;
    const sow = (field.sowingMonth || '').toUpperCase();
    if (step === 'sow') return sow === month || isSowingOverdue(field, month);
    // The catch crop goes in from its month on (up to half a year late).
    if (step === 'sowCatch') {
        const from = ALL_MONTHS.indexOf(month), to = ALL_MONTHS.indexOf((field.catchSowingMonth || '').toUpperCase());
        return to < 0 || from < 0 || (from - to + 12) % 12 < 6;
    }
    if (step === 'harvest') {
        return fieldInHarvestWindow(part === 'catch' ? { ...field, crop: field.catchCrop, sowingMonth: field.catchSowingMonth } : field, month);
    }
    if (field.state === 'Planted' || fieldWork(field) || isSowingOverdue(field, month)) return true;
    const from = ALL_MONTHS.indexOf(month), to = ALL_MONTHS.indexOf(sow);
    return to < 0 || from < 0 || (to - from + 12) % 12 <= 1;
}

function nextWorkStep(field, idx, farm) {
    const list = withSowFromState(field, fieldWork(field) || suggestedWork(field, idx, farm));
    const next = list.find(w => !w.done);
    return { next, done: list.filter(w => w.done).length, total: list.length, own: !!fieldWork(field) };
}

// State column of a field with a crop (current season): the state, sown or to
// sow (click toggles it), coloured by how urgent the sowing is (badgeCls:
// planted / plant now / overdue / to plant; stateLabel in the tooltip). The job
// at hand (click ticks it off, right-click steps back) is in the Next column:
// workNextChipHtml.
function workCellHtml(field, idx, farm, badgeCls, stateLabel) {
    const label = t(field.state === 'Planted' ? 'planted' : 'toPlant');
    const state = `<button type="button" class="state-toggle" data-idx="${idx}" title="${escapeHtml(stateLabel + ' · ' + t('stateToggleHint'))}"><span class="badge ${badgeCls}">${escapeHtml(label)}</span></button>`;
    return `<div class="state-pills">${state}</div>`;
}

// The field's next job, in the table's Next column next to its plan badge ('' when none is left).
function workNextChipHtml(field, idx, farm) {
    if (!field.crop || isCutCrop(field.crop)) return '';
    const { next, done, total } = nextWorkStep(field, idx, farm);
    if (!next) return '';
    const count = done ? ` <span class="work-count">${done}/${total}</span>` : '';
    const due = fieldJobDue(field, next.step, getFarmCurrentMonth(farm), next.part);
    const hint = t('workBadgeHint') + (due ? '' : ' ' + t('workLaterHint'));
    return `<button type="button" class="work-open work-open--badge" data-idx="${idx}" title="${escapeHtml(hint)}"><span class="badge badge--job${due ? '' : ' badge--job-later'}">${escapeHtml(workStepLabel(field, next))}${count}</span></button>`;
}

// A small tag after a step the game itself asks for (ploughing required), or
// how much of the field is still under stones.
function workStepTagHtml(field, w) {
    if (w.done) return '';
    if (w.step === 'stones' && field.stones > 0) {
        const pct = Math.max(1, Math.round(field.stones * 100));
        return ` <span class="work-tag" title="${escapeHtml(t('workStonesHint'))}">${escapeHtml(t('workStonesShare').replace('{pct}', pct))}</span>`;
    }
    if (w.step !== 'plow' || !field.plowRequired) return '';
    return ` <span class="work-tag work-tag--required" title="${escapeHtml(t('workRequiredByGameHint'))}">${escapeHtml(t('workRequiredByGame'))}</span>`;
}

let workFieldIdx = null;
// Opened from the field view: closing the work window goes back there.
let workReturnToField = null;

function renderWorkModal() {
    const farm = getCurrentFarm();
    const field = farm && (farm.fields || [])[workFieldIdx];
    if (!field) return;
    const label = [(field.number || '').toString().trim(), translateCropName(field.crop), field.catchCrop ? '+ ' + translateCropName(field.catchCrop) : ''].filter(Boolean).join(' · ');
    document.getElementById('work-title').textContent = t('workTitle').replace('{field}', label);
    const own = fieldWork(field);
    document.getElementById('work-intro').textContent = t(own ? 'workIntro' : 'workIntroSuggested');
    const list = withSowFromState(field, own || suggestedWork(field, workFieldIdx, farm));
    const listEl = document.getElementById('work-list');
    listEl.innerHTML = list.length ? '' : `<li class="work-item work-item--empty">${escapeHtml(t('workListEmpty'))}</li>`;
    listEl.innerHTML += workListItemsHtml(field, list, (w, i) => `<li class="work-item${w.done ? ' is-done' : ''}">
        <label><input type="checkbox" class="work-check" data-i="${i}" ${w.done ? 'checked' : ''}> ${escapeHtml(workStepLabel(field, w))}${workStepTagHtml(field, w)}</label>
        <span class="work-item-btns">
            <button type="button" class="feed-ration-tool work-move" data-i="${i}" data-dir="-1" ${i ? '' : 'disabled'} title="${t('workUp')}" aria-label="${t('workUp')}"><i class="fa-solid fa-arrow-up" aria-hidden="true"></i></button>
            <button type="button" class="feed-ration-tool work-move" data-i="${i}" data-dir="1" ${i < list.length - 1 ? '' : 'disabled'} title="${t('workDown')}" aria-label="${t('workDown')}"><i class="fa-solid fa-arrow-down" aria-hidden="true"></i></button>
            <button type="button" class="feed-ration-tool feed-ration-tool--danger work-remove" data-i="${i}" title="${t('workRemove')}" aria-label="${t('workRemove')}"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>
        </span></li>`);
    // With a catch crop a new step goes in the part picked for it.
    const options = (part, steps) => steps.map(s => `<option value="${part}:${s}">${escapeHtml(workStepLabel(field, { step: s }))}</option>`).join('');
    const mainSteps = WORK_STEPS.filter(s => s !== 'sowCatch' && (s !== 'roll' || cropNeedsRolling(field.crop)));
    const catchSteps = ['sowCatch', 'fertilize', 'manure', 'mow', 'bale', 'harvestWrap', 'harvest', 'mulch'];
    const group = (part, key, steps) => `<optgroup label="${escapeHtml(t(key).replace('{crop}', translateCropName(part ? field.catchCrop : field.crop)))}">${options(part, steps)}</optgroup>`;
    document.getElementById('work-add-select').innerHTML = field.catchCrop
        ? (catchCropComesFirst(field)
            ? group('catch', 'workPartCatch', catchSteps) + group('', 'workPartMain', mainSteps)
            : group('', 'workPartMain', mainSteps) + group('catch', 'workPartCatch', catchSteps))
        : options('', mainSteps);
}

// Any change turns the shown list (suggested or own) into the field's own list.
// One field's list, without saving (the work modal and the bulk bar save after).
function changeFieldWork(farm, field, idx, fn) {
    field.work = withSowFromState(field, fieldWork(field) || suggestedWork(field, idx, farm));
    field.workFor = workCropsKey(field);
    fn(field.work, field, farm);
    syncSowStep(field);
    // Emptied on purpose: keep it empty instead of suggesting again.
    if (field.work.length) delete field.workCleared;
    else field.workCleared = true;
}

// Ticks a step on or off, with what that step means for the field itself.
function setWorkStepDone(work, i, done, field, farm) {
    work[i].done = done;
    if (!done) forgetDetectedStep(field, work[i].step);
    if (!done && work[i].step === 'weeds' && (field.weeds === 'done' || field.weeds === 'hoed')) {
        field.weeds = 'needed';
        markWeedsManual(farm, field);
    }
    if (!done && work[i].step === 'roll') field.rollingDone = false;
    // Sowing done = the field is sown.
    if (work[i].step === 'sow') field.state = done ? 'Planted' : 'To Plant';
    if (work[i].step === 'weeds' && done) {
        field.weeds = 'done';
        markWeedsManual(farm, field);
    }
    if (work[i].step === 'roll') { if (done) field.rolling = true; field.rollingDone = done; }
    if (work[i].step === 'merge') {
        const key = String(field.number || '').trim();
        farm.mergedFields = { ...(farm.mergedFields || {}) };
        if (done) farm.mergedFields[key] = true;
        else delete farm.mergedFields[key];
    }
}

function updateWorkField(fn) {
    const allFarms = getAllFarms();
    const farm = allFarms.find(f => f.id === currentFarmId);
    const field = farm && (farm.fields || [])[workFieldIdx];
    if (!field) return;
    changeFieldWork(farm, field, workFieldIdx, fn);
    saveFarmData(farm);
    renderWorkModal();
}

window.openWorkModal = function (idx) {
    workFieldIdx = idx;
    renderWorkModal();
    openModal(document.getElementById('work-modal'));
};

(function wireWorkModal() {
    const modal = document.getElementById('work-modal');
    const listEl = document.getElementById('work-list');
    if (!modal || !listEl) return;
    const close = () => {
        closeModal(modal);
        workFieldIdx = null;
        renderSeasonView();
        if (workReturnToField != null) { const i = workReturnToField; workReturnToField = null; openFieldModal(i, 'work'); }
    };
    document.getElementById('work-close').addEventListener('click', close);
    modal.addEventListener('click', e => { if (e.target === modal) close(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && modal.style.display === 'flex') close(); });
    listEl.addEventListener('change', e => {
        if (!e.target.classList.contains('work-check')) return;
        const i = +e.target.dataset.i;
        updateWorkField((work, field, farm) => setWorkStepDone(work, i, e.target.checked, field, farm));
    });
    listEl.addEventListener('click', e => {
        const mv = e.target.closest('.work-move');
        if (mv) {
            updateWorkField(work => moveWorkStep(work, +mv.dataset.i, +mv.dataset.dir));
            return;
        }
        const rm = e.target.closest('.work-remove');
        if (rm) updateWorkField(work => { work.splice(+rm.dataset.i, 1); });
    });
    document.getElementById('work-add-btn').addEventListener('click', () => {
        const [part, step] = document.getElementById('work-add-select').value.split(':');
        if (step) updateWorkField((work, field) => addWorkStep(work, step, part, field));
    });
    document.getElementById('work-suggest-btn').addEventListener('click', () => {
        updateWorkField((work, field, farm) => { work.splice(0, work.length, ...suggestedWork(field, workFieldIdx, farm)); });
    });
})();

// --- Several fields at once (Edit mode) ------------------------------------
// A checkbox on every card and a bar that only fills the selected cards'
// inputs, so Save / Cancel / backups work as for typing. Shift+click on a card
// selects it, Ctrl+click deselects it. The selection is UI-only.
function bulkBarEl() { return document.getElementById('bulk-bar'); }

// The table outside Edit has no selection: just keep the bar hidden.
function renderBulkBar() {
    const bar = bulkBarEl();
    if (!bar) return;
    bar.hidden = true;
    bar.innerHTML = '';
}

function setCardSelected(row, on) {
    const box = row && row.querySelector('.edit-bulk-check');
    if (!box || row.classList.contains('is-bulk-selected') === on) { if (box) box.checked = on; return; }
    box.checked = on;
    row.classList.toggle('is-bulk-selected', on);
    // Replays the pop / release animation on every change.
    row.classList.remove('is-bulk-anim-on', 'is-bulk-anim-off');
    void row.offsetWidth;
    row.classList.add(on ? 'is-bulk-anim-on' : 'is-bulk-anim-off');
}

// What a selected card passes on to the other selected ones. Number, area
// and name stay per field.
const MIRRORED_INPUTS = ['field-crop', 'field-sow', 'field-catch-crop', 'field-catch-sow',
    'field-lease', 'field-lease-seasons', 'field-lease-then'];

function selectedEditRows(except) {
    return fieldsBody ? [...fieldsBody.querySelectorAll('tr.field-edit-tr.is-bulk-selected')].filter(r => r !== except) : [];
}

function flashMirrored(row) {
    row.classList.remove('is-bulk-mirror');
    void row.offsetWidth;
    row.classList.add('is-bulk-mirror');
}

// A select only takes a value it offers (a month another crop can't be sown in stays as it was).
function setSelectValue(sel, value) {
    if ([...sel.options].some(o => o.value === value)) sel.value = value;
}

function mirrorToSelected(el) {
    const src = el.closest('tr.field-edit-tr');
    if (!isEditMode || !src || !src.classList.contains('is-bulk-selected')) return;
    const cls = MIRRORED_INPUTS.find(c => el.classList.contains(c));
    if (!cls) return;
    selectedEditRows(src).forEach(row => {
        const target = row.querySelector('.' + cls);
        if (!target) return;
        if (cls === 'field-crop' || cls === 'field-catch-crop') {
            target.value = el.value;
            const month = cls === 'field-crop' ? '.field-sow' : '.field-catch-sow';
            row.querySelector(month).innerHTML = generateMonthOptionsHtml(el.value, src.querySelector(month).value || null);
        } else if (el.type === 'checkbox') {
            target.checked = el.checked;
        } else if (target.tagName === 'SELECT') {
            setSelectValue(target, el.value);
        } else {
            target.value = el.value;
        }
        syncCardOptionalCells(row);
        flashMirrored(row);
    });
}

if (fieldsBody) fieldsBody.addEventListener('input', e => {
    if (e.target.matches('input.field-lease-seasons')) mirrorToSelected(e.target);
});

if (fieldsBody) fieldsBody.addEventListener('change', e => {
    const box = e.target.closest('.edit-bulk-check');
    if (!box) { mirrorToSelected(e.target); return; }
    const row = box.closest('tr');
    const on = box.checked;
    row.classList.toggle('is-bulk-selected', !on);   // let setCardSelected see a change
    setCardSelected(row, on);
    updateEditBulkCount();
});

// Shift+click selects, Ctrl+click deselects — on the checkbox or anywhere on
// the card that isn't a field to type in or a button.
if (fieldsBody) fieldsBody.addEventListener('click', e => {
    if (!isEditMode || !(e.shiftKey || e.ctrlKey || e.metaKey)) return;
    const row = e.target.closest('tr.field-edit-tr');
    if (!row) return;
    const onBox = !!e.target.closest('.field-card-select');
    if (!onBox && e.target.closest('input, select, textarea, button, a')) return;
    if (onBox && e.target.tagName !== 'INPUT') e.preventDefault();   // the label would toggle again
    const want = !!e.shiftKey && !(e.ctrlKey || e.metaKey);
    row.classList.toggle('is-bulk-selected', !want);
    setCardSelected(row, want);
    updateEditBulkCount();
}, true);

// Shift+click would also select the text between two clicks.
if (fieldsBody) fieldsBody.addEventListener('mousedown', e => {
    if (isEditMode && e.shiftKey && e.target.closest('tr.field-edit-tr')
        && !e.target.closest('input, select, textarea')) e.preventDefault();
});

(function wireBulkBar() {
    const bar = bulkBarEl();
    if (!bar) return;
    bar.addEventListener('change', e => {
        if (e.target.id === 'edit-bulk-all') {
            fieldsBody.querySelectorAll('tr.field-edit-tr').forEach(row => setCardSelected(row, e.target.checked));
            updateEditBulkCount();
        } else if (e.target.id === 'eb-crop') {
            bar.querySelector('#eb-sow').innerHTML = generateMonthOptionsHtml(e.target.value, null);
        } else if (e.target.id === 'eb-catch') {
            // No catch crop = none: no months to offer.
            bar.querySelector('#eb-catch-sow').innerHTML = e.target.value ? generateMonthOptionsHtml(e.target.value, null) : `<option value="">${t('selectCropFirst')}</option>`;
        }
    });
    bar.addEventListener('click', e => {
        const btn = e.target.closest('[data-ebulk]');
        if (btn) applyEditBulk(btn.dataset.ebulk, bar);
    });
})();

// Edit mode: the bar is rebuilt with the cards; ticking cards only updates its count.
function renderEditBulkBar() {
    const bar = bulkBarEl();
    if (!bar) return;
    bar.hidden = false;
    bar.innerHTML = `<label class="bulk-select-all"><input type="checkbox" id="edit-bulk-all" class="fp-check"> ${t('bulkSelectAll')}</label>
        <span class="bulk-count"></span>
        <span class="bulk-hint">${t('bulkKeysHint')}</span>
        <span class="bulk-controls">
            <span class="bulk-group">
                <select id="eb-crop" aria-label="${t('thCrop')}">${cropOptionsHtml('', t('thCrop'))}</select>
                <select id="eb-sow" aria-label="${t('thSowingMth')}"><option value="">${t('selectCropFirst')}</option></select>
                <button type="button" class="btn btn--sm btn--secondary" data-ebulk="crop">${t('bulkSetCrop')}</button>
            </span>
            <span class="bulk-group">
                <select id="eb-catch" aria-label="${t('thCatchCrop')}">${cropOptionsHtml('', t('catchCropNone'), true)}</select>
                <select id="eb-catch-sow" aria-label="${t('thCatchSowingMth')}"><option value="">${t('selectCropFirst')}</option></select>
                <button type="button" class="btn btn--sm btn--secondary" data-ebulk="catch">${t('bulkSetCatch')}</button>
            </span>
            <span class="bulk-group">
                <button type="button" class="btn btn--sm btn--secondary" data-ebulk="sown">${t('planted')}</button>
                <button type="button" class="btn btn--sm btn--secondary" data-ebulk="unsown">${t('toPlant')}</button>
            </span>
            <span class="bulk-group">
                <button type="button" class="btn btn--sm btn--secondary" data-ebulk="plowed">${t('tillagePlowed')}</button>
                <button type="button" class="btn btn--sm btn--secondary" data-ebulk="noTill">${t('tillageNoTill')}</button>
                <button type="button" class="btn btn--sm" data-ebulk="noTillage" title="${t('bulkNoTillageHint')}">–</button>
            </span>
            <button type="button" class="btn btn--sm btn--secondary" data-ebulk="merge" title="${t('bulkMergeHint')}"><i class="fa-solid fa-object-group" aria-hidden="true"></i> ${t('bulkMerge')}</button>
            <button type="button" class="btn btn--sm btn--danger" data-ebulk="delete">${t('bulkDelete')}</button>
        </span>`;
    updateEditBulkCount();
}

function editBulkRows() {
    return fieldsBody ? [...fieldsBody.querySelectorAll('.edit-bulk-check:checked')].map(b => b.closest('tr')) : [];
}

function updateEditBulkCount() {
    const bar = bulkBarEl();
    if (!bar || !fieldsBody) return;
    const total = fieldsBody.querySelectorAll('.edit-bulk-check').length;
    const n = editBulkRows().length;
    const count = bar.querySelector('.bulk-count');
    if (count) count.textContent = n ? t('bulkSelected').replace('{n}', n) : t('bulkPickCards');
    const controls = bar.querySelector('.bulk-controls');
    if (controls) controls.hidden = !n;
    const all = bar.querySelector('#edit-bulk-all');
    if (all) { all.checked = total > 0 && n === total; all.indeterminate = n > 0 && n < total; }
}

// Joins the selected cards into the first one: its number becomes all their
// game field numbers ("10-11-12", in order, each once), its area their sum;
// crop, month and the rest stay the first card's. The other cards go, as with
// Delete — Save keeps it, Cancel undoes it. A row of several game fields then
// gets "Merge the fields" in its work list (see needsMerging).
function mergeEditRows(rows) {
    if (rows.length < 2) { showAutoSyncToast(t('bulkMergeNeedTwo')); return; }
    const parts = [];
    rows.forEach(row => {
        String(row.querySelector('.field-number').value || '').split(/[^0-9]+/).filter(Boolean)
            .map(s => String(parseInt(s, 10))).forEach(p => { if (!parts.includes(p)) parts.push(p); });
    });
    parts.sort((a, b) => a - b);
    const area = rows.reduce((sum, row) => sum + (parseFloat(String(row.querySelector('.field-area').value).replace(',', '.')) || 0), 0);
    const [keep, ...rest] = rows;
    keep.querySelector('.field-number').value = parts.join('-');
    keep.querySelector('.field-area').value = area.toFixed(2);
    rest.forEach(r => r.remove());
    updateSplitHints();
    flashMirrored(keep);
    updateEditBulkCount();
    showAutoSyncToast(t('bulkMerged').replace('{n}', rows.length).replace('{field}', parts.join('-')));
}

// Writes into the selected cards' inputs as if typed there.
function applyEditBulk(action, bar) {
    const rows = editBulkRows();
    if (!rows.length) return;
    if (action === 'delete') {
        rows.forEach(r => r.remove());
        updateSplitHints();
        updateEditBulkCount();
        return;
    }
    if (action === 'merge') {
        mergeEditRows(rows);
        return;
    }
    rows.forEach(row => {
        if (action === 'crop') {
            const crop = bar.querySelector('#eb-crop').value;
            if (!crop) return;
            row.querySelector('.field-crop').value = crop;
            row.querySelector('.field-sow').innerHTML = generateMonthOptionsHtml(crop, bar.querySelector('#eb-sow').value || null);
        } else if (action === 'catch') {
            const crop = bar.querySelector('#eb-catch').value;
            row.querySelector('.field-catch-crop').value = crop;
            row.querySelector('.field-catch-sow').innerHTML = generateMonthOptionsHtml(crop, bar.querySelector('#eb-catch-sow').value || null);
            syncCardOptionalCells(row);
        } else if (action === 'sown' || action === 'unsown') {
            // Not on the card: the row carries it to the save (see buildFieldEditCard).
            row.dataset.state = action === 'sown' ? 'Planted' : 'To Plant';
            flashMirrored(row);
        } else {
            row.dataset.tillage = action === 'plowed' || action === 'noTill' ? action : '';
            flashMirrored(row);
        }
    });
    const label = { sown: t('planted'), unsown: t('toPlant'), plowed: t('tillagePlowed'), noTill: t('tillageNoTill'), noTillage: t('bulkNoTillageHint') }[action];
    if (label) showAutoSyncToast(t('bulkSetDone').replace('{what}', label).replace('{n}', rows.length));
}

// The job badge / line in the table: dir 1 ticks off the next job (left click
// on the badge), -1 unticks the last one done (right click on the badge or
// the "→" line). Same as ticking it in the work list (Sow sets the state).
// unsow: right-click on the "Planted" badge — takes the sowing back. A sown
// field's suggested list has no Sow step any more, so the same happens on the
// "→" line when nothing in its list is ticked yet.
function stepFieldWork(idx, dir, unsow) {
    const allFarms = getAllFarms();
    const farm = allFarms.find(f => f.id === currentFarmId);
    const field = farm && (farm.fields || [])[idx];
    if (!field) return;
    // "Plant now" isn't sown yet: its right-click steps back like the job badge.
    unsow = !!unsow && field.state === 'Planted';
    const list = withSowFromState(field, fieldWork(field) || suggestedWork(field, idx, farm));
    let i = -1;
    if (dir > 0) i = list.findIndex(w => !w.done);
    else if (!unsow) for (let j = list.length - 1; j >= 0; j--) if (list[j].done) { i = j; break; }
    if (dir < 0 && field.state === 'Planted' && (unsow || i < 0) && !list.some(w => w.step === 'sow')) {
        field.state = 'To Plant';
        syncSowStep(field);
        saveFarmData(farm);
        renderSeasonView();
        showAutoSyncToast(t('workStepUndoneToast').replace('{job}', t('work_sow')));
        return;
    }
    if (unsow) i = list.findIndex(w => w.step === 'sow' && w.done);
    if (i < 0) return;
    changeFieldWork(farm, field, idx, (work, f, fm) => setWorkStepDone(work, i, dir > 0, f, fm));
    saveFarmData(farm);
    renderSeasonView();
    showAutoSyncToast(t(dir > 0 ? 'workStepDoneToast' : 'workStepUndoneToast').replace('{job}', workStepLabel(field, list[i])));
}

// Right-click on the N chip: the field's full fertilization plan.
if (fieldsBody) fieldsBody.addEventListener('contextmenu', e => {
    // The "Planted" / "Plant now" badge too: back one job (from Planted that's Sow).
    const workBtn = e.target.closest('.work-open, .state-toggle');
    if (workBtn && !isEditMode) {
        e.preventDefault();
        stepFieldWork(parseInt(workBtn.dataset.idx, 10), -1, workBtn.classList.contains('state-toggle'));
        return;
    }
    const fertBtn = e.target.closest('.fert-open');
    if (!fertBtn || isEditMode) return;
    e.preventDefault();
    const farm = getCurrentFarm();
    const idx = parseInt(fertBtn.dataset.idx, 10);
    const field = farm && (farm.fields || [])[idx];
    if (!field) return;
    const num = (field.number || '').toString().trim();
    openFieldFertPlan(fertPlanKey(field, idx), fertPlanSoilKey(field, idx), num || ('#' + (idx + 1)), field.crop, parseFloat(field.area) || 0);
});

// Main table quick edits, current season only (past seasons render plain
// badges/chips): the state badge toggles sown / not sown and the rolling chip
// cycles rolling (none / to roll / rolled) straight away; the lime chip asks first in a small
// dialog — lime a field, lime it again when it's running low, or take a
// mistaken liming back.
if (fieldsBody) fieldsBody.addEventListener('click', async e => {
    const cutsBtn = e.target.closest('.cuts-open');
    if (cutsBtn && !isEditMode) { openCutsModal(parseInt(cutsBtn.dataset.idx, 10)); return; }
    if (e.target.closest('.field-open-callout-close')) { markFieldViewKnown(); return; }
    const fieldBtn = e.target.closest('.field-open');
    if (fieldBtn && !isEditMode) { openFieldModal(parseInt(fieldBtn.dataset.idx, 10)); return; }
    const fertBtn = e.target.closest('.fert-open');
    if (fertBtn && !isEditMode) {
        openFieldModal(parseInt(fertBtn.dataset.idx, 10), 'soil');
        const target = document.querySelector('#field-modal-body .field-view-fert-target');
        if (target) target.closest('section').scrollIntoView({ block: 'start' });
        return;
    }
    const workBtn = e.target.closest('.work-open');
    if (workBtn && !isEditMode) {
        if (workBtn.classList.contains('work-open--badge')) stepFieldWork(parseInt(workBtn.dataset.idx, 10), 1);
        else openWorkModal(parseInt(workBtn.dataset.idx, 10));
        return;
    }
    const btn = e.target.closest('.state-toggle, .rolling-toggle, .lime-toggle, .weeds-toggle');
    if (!btn) {
        // Anywhere else on a row (not a control, not selecting text) opens the
        // field, as its number does.
        if (isEditMode || tut.active || e.target.closest('button, a, input, select, textarea, label, [role="button"], [contenteditable]')) return;
        if (String(window.getSelection ? window.getSelection() : '').trim()) return;
        const row = e.target.closest('tr');
        const open = row && row.querySelector('.field-open');
        if (open) openFieldModal(parseInt(open.dataset.idx, 10));
        return;
    }
    if (isEditMode) return;
    const allFarms = getAllFarms();
    const farm = allFarms.find(f => f.id === currentFarmId);
    const idx = parseInt(btn.dataset.idx, 10);
    const field = farm && (farm.fields || [])[idx];
    if (!field) return;

    if (btn.classList.contains('state-toggle')) {
        field.state = field.state !== 'Planted' ? 'Planted' : 'To Plant';
        syncSowStep(field);
    } else if (btn.classList.contains('rolling-toggle')) {
        // none -> to roll -> rolled -> none
        if (!field.rolling) { field.rolling = true; field.rollingDone = false; }
        else if (!field.rollingDone) field.rollingDone = true;
        else { field.rolling = false; field.rollingDone = false; }
    } else if (btn.classList.contains('weeds-toggle')) {
        // none -> to do -> sprayed -> weeded mechanically -> none
        field.weeds = field.weeds === 'needed' ? 'done' : (field.weeds === 'done' ? 'hoed' : (field.weeds === 'hoed' ? null : 'needed'));
        markWeedsManual(farm, field);
    } else {
        const label = [(field.number || '').toString().trim(), field.crop ? translateCropName(field.crop) : ''].filter(Boolean).join(' · ') || '–';
        const { ph, status } = getLimeStatus(field, idx, farm.currentSeason || 1, getSupplyRates());
        const pct = ph != null ? Math.round(ph * 100) : 0;
        const remove = status === 'active';
        if (remove) {
            // pH is fine: the chip is a gauge — show what it means and when
            // lime is due again. Taking a liming back is a separate, deliberate step.
            const canRemove = field.limeAppliedSeason != null || field.limePh != null;
            const choice = await showDialog({
                title: t('limeConfirmTitle').replace('{field}', label),
                body: limeInfoText(field, idx, farm),
                confirmText: t('limeInfoOk'),
                icon: 'fa-flask',
                extraText: canRemove ? t('limeInfoRemove') : ''
            });
            if (choice !== 'extra') return;
            const sure = await showConfirm({
                title: t('limeConfirmTitle').replace('{field}', label),
                body: t('limeConfirmOff').replace('{pct}', pct),
                confirmText: t('limeConfirmOffBtn'),
                icon: 'fa-rotate-left',
                danger: true
            });
            if (sure !== true) return;
        } else {
            // Limed in the app this season but the pH still reads low (e.g. the
            // game's pH before the next sync): offer to take it back.
            const limedNow = field.limeAppliedSeason === (farm.currentSeason || 1);
            const ok = await showConfirm({
                title: t('limeConfirmTitle').replace('{field}', label),
                body: t(limedNow ? 'limeConfirmAgainLimedNow' : (status === 'off' ? 'limeConfirmOn' : 'limeConfirmAgain')).replace('{pct}', pct),
                confirmText: t('limeConfirmOnBtn'),
                icon: 'fa-flask',
                extraText: limedNow ? t('limeUndo') : ''
            });
            if (ok === 'extra') {
                undoLiming(field, farm.currentSeason || 1);
                saveFarmData(farm);
                renderSeasonView();
                return;
            }
            if (ok !== true) return;
        }
        if (remove) undoLiming(field, farm.currentSeason || 1);
        else applyLiming(field, farm.currentSeason || 1);
    }
    saveFarmData(farm);
    renderSeasonView();
});

// Fields of every archived season before `seasonNum` -> { [season]: fields }.
function loadSeasonHistory(farm, seasonNum) {
    const out = {};
    for (let s = 1; s < seasonNum; s++) out[s] = loadSeasonFields(farm, s);
    return out;
}

// Seasons in a row the same grassland crop has been on this field number,
// counting the viewed one (1 = sown this season).
function grasslandSeasonCount(field, history, seasonNum) {
    const key = (field.number || '').toString().trim();
    let n = 1;
    for (let s = seasonNum - 1; s >= 1; s--) {
        const prev = (history[s] || []).some(f => (f.number || '').toString().trim() === key && cropOrderKey(f.crop) === cropOrderKey(field.crop));
        if (!prev) break;
        n++;
    }
    return n;
}

// Farm setting: after how many seasons grassland should be ploughed up (default 4).
const GRASSLAND_SEASONS_DEFAULT = 4;
function grasslandSeasonLimit(farm) {
    const v = parseInt(farm && farm.grasslandMaxSeasons, 10);
    return v > 0 ? v : GRASSLAND_SEASONS_DEFAULT;
}

// "⟳ season 3" on its own line under the crop name (the repeat badge moves
// down with it, so a monoculture never widens the row).
function grassAgeCaption(age, rotationBadge) {
    return `<span class="ha-caption grass-age-caption" title="${escapeHtml(age.title)}">${rotationBadge.trim()} <span class="grass-age${age.over ? ' is-over' : ''}">${t('grassAge').replace('{n}', age.n)}</span></span>`;
}

function grasslandAge(field, history, seasonNum, limit) {
    if (!isPerennialCrop(field.crop)) return null;
    const n = grasslandSeasonCount(field, history, seasonNum);
    const over = n >= limit;
    return { n, over, title: t(over ? 'grassAgeOverHint' : 'grassAgeHint').replace('{n}', n).replace('{max}', limit) };
}

// Sowing window = the run of months in the crop calendar that holds the
// planned month. Overdue: not sown and the window already ended in this
// sowing year, which runs July..June — so in July an April sowing is next
// spring's, not a missed one (SOWING_YEAR_START, renderer.js).
function isSowingOverdue(field, currentMonth) {
    if (!field.crop || field.state === 'Planted' || !currentMonth) return false;
    const cal = CROP_CALENDAR[field.crop];
    const sow = (field.sowingMonth || '').toUpperCase();
    if (!cal || !sow || !cal[sow]) return false;
    const idx = m => ALL_MONTHS.indexOf(m);
    const inWindow = m => !!cal[ALL_MONTHS[(m + 12) % 12]];
    const cur = idx(currentMonth);
    if (cur < 0 || inWindow(cur)) return false;
    let end = idx(sow);
    for (let i = 0; i < 11 && inWindow(end + 1); i++) end++;
    // Put on the field after the crop before it came off: counted from then.
    const from = idx(field.plannedFrom || '');
    if (from >= 0) return (end - from + 24) % 12 < (cur - from + 12) % 12;
    const posInYear = m => (m - SOWING_YEAR_START + 24) % 12;
    return posInYear(end) < posInYear(cur);
}

// Small stacked bar of the field's soil types (only when its soil is known).
// Like Precision Farming's soil map: loamy sand faded yellow, sandy loam faded
// green, loam grey, silty clay navy.
const SOIL_BAR_COLORS = { loamySand: '#d8c98a', sandyLoam: '#9fb58a', loam: '#9a9a96', siltyClay: '#2f3f63' };
function soilMixBarHtml(key) {
    const rates = getSupplyRates();
    if (!key || !rates.fieldSoil || !rates.fieldSoil[key]) return '';
    const mix = getFieldSoilMix(key, rates);
    const total = Object.values(mix).reduce((s, v) => s + v, 0);
    if (!total) return '';
    const parts = Object.entries(mix).map(([id, v]) => `<span style="flex:${v}; background:${SOIL_BAR_COLORS[id] || '#999'}"></span>`).join('');
    return `<span class="soil-mix-bar" title="${escapeHtml(soilMixLabel(mix))}">${parts}</span>`;
}

// Rolling: nothing / to roll (field.rolling) / rolled (field.rollingDone) —
// same three states and colours as weeds. Cycles on click in the current season.
// No chip for a crop that isn't rolled (FS25_CropDependentRolling, see cropNeedsRolling).
function rollingChipHtml(field, idx, isPastSeason) {
    if (!cropNeedsRolling(field.crop)) return '';
    const state = field.rolling ? (field.rollingDone ? 'done' : 'needed') : '';
    const title = t(state === 'needed' ? 'rollingPlanned' : (state === 'done' ? 'rollingDone' : 'rollingOff'));
    const cls = `treatment-chip treatment-chip--rolling${state ? ' is-' + state : ''}`;
    const icon = '<i class="fa-solid fa-grip-lines" aria-hidden="true"></i>';
    if (isPastSeason) return state ? `<span class="${cls}" title="${title}">${icon}</span>` : '';
    return `<button type="button" class="${cls} table-chip-toggle rolling-toggle" data-idx="${idx}" title="${title} · ${t('rollingClickHint')}">${icon}</button>`;
}

// Weeds: nothing / to spray / sprayed / weeded mechanically (hoe, weeder).
// Cycles on click in the current season; the savegame sync sets "to spray"
// when the game has live weeds on the field. Grassland gets no weeds in the
// game, so no chip; a field being ploughed this season shows it greyed out
// (ploughing buries the weeds) unless it's already done.
const WEEDS_STATES = ['needed', 'done', 'hoed'];
const WEEDS_TITLES = { needed: 'weedsNeeded', done: 'weedsDone', hoed: 'weedsHoed', '': 'weedsNone' };
function weedsChipHtml(field, idx, isPastSeason) {
    if (isPerennialCrop(field.crop) || isCutCrop(field.crop)) return '';
    const state = WEEDS_STATES.includes(field.weeds) ? field.weeds : '';
    const plowed = field.tillage === 'plowed';
    const skip = (plowed || fieldDeepTilledNoWeeds(field)) && state !== 'done' && state !== 'hoed';
    const title = t(skip ? (plowed ? 'weedsPlowed' : 'weedsDeepTilled') : WEEDS_TITLES[state]);
    const cls = `treatment-chip treatment-chip--weeds${state ? ' is-' + state : ''}${skip ? ' is-skip' : ''}`;
    const icon = `<i class="fa-solid ${state === 'hoed' ? 'fa-broom' : 'fa-spray-can-sparkles'}" aria-hidden="true"></i>`;
    if (isPastSeason) return state ? `<span class="${cls}" title="${title}">${icon}</span>` : '';
    return `<button type="button" class="${cls} table-chip-toggle weeds-toggle" data-idx="${idx}" title="${title} · ${t('weedsClickHint')}">${icon}</button>`;
}

// Fertilization: the "applied" ticks of the field's nitrogen plan — nothing /
// natural only (rust outline) / mineral, with or without natural (green).
// Click opens the field view at its nitrogen section.
function fertChipHtml(field, idx, isPastSeason) {
    if (!field.crop) return '';
    const state = field.fertilizer ? 'mineral' : (field.manure ? 'natural' : '');
    const title = t(field.fertilizer && field.manure ? 'fertChipBoth' : (state === 'mineral' ? 'fertChipMineral' : (state === 'natural' ? 'fertChipNatural' : 'fertChipNone')));
    const cls = `treatment-chip treatment-chip--fert${state ? ' is-' + state : ''}`;
    if (isPastSeason) return state ? `<span class="${cls}" title="${title}">N</span>` : '';
    return `<button type="button" class="${cls} table-chip-toggle fert-open" data-idx="${idx}" title="${title} · ${t('fertChipClickHint')}">N</button>`;
}

// ---------- field names and search ----------
// A name belongs to the physical field (keyed by its number, like
// farm.fieldSizes), so it carries over to every season and to every crop row
// sharing that number.
function fieldNameOf(farm, number) {
    const key = (number || '').toString().trim();
    return (key && farm && farm.fieldNames && farm.fieldNames[key]) || '';
}

function setFieldName(farm, number, name) {
    const key = (number || '').toString().trim();
    if (!key || !farm) return;
    const value = (name || '').trim().slice(0, 40);
    if (!farm.fieldNames) farm.fieldNames = {};
    if (value) farm.fieldNames[key] = value;
    else delete farm.fieldNames[key];
}

// Lower case without diacritics ("Łąka" -> "laka", "Weizen" stays), so a
// search doesn't depend on typing Polish or German letters.
function searchFold(text) {
    return String(text || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l').replace(/ß/g, 'ss');
}

function fieldSearchQuery() {
    const input = document.getElementById('fields-search');
    return input && !isEditMode ? searchFold(input.value.trim()) : '';
}

// Every word of the query has to appear in the field's number, name, crop
// (main or catch, in the app's language or as stored) or crop rotation.
function fieldMatchesSearch(field, farm) {
    const query = fieldSearchQuery();
    if (!query) return true;
    const haystack = searchFold([
        field.number, fieldNameOf(farm, field.number),
        field.crop, field.crop && translateCropName(field.crop),
        field.catchCrop, field.catchCrop && translateCropName(field.catchCrop),
        (fieldRotationInfo(farm, field) || { rot: {} }).rot.name
    ].filter(Boolean).join(' '));
    return query.split(/\s+/).every(word => haystack.includes(word));
}

(function wireFieldSearch() {
    const input = document.getElementById('fields-search');
    if (!input) return;
    input.addEventListener('input', () => renderSeasonView());
    input.addEventListener('keydown', e => {
        if (e.key === 'Escape' && input.value) {
            e.stopPropagation();
            input.value = '';
            renderSeasonView();
        }
    });
    // Ctrl+F in the season plan jumps to the search (not with a dialog open or in Edit).
    document.addEventListener('keydown', e => {
        if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'f') return;
        const planOpen = plannerView && plannerView.style.display !== 'none';
        const dialogOpen = Array.from(document.querySelectorAll('.modal')).some(m => m.style.display === 'flex');
        if (!planOpen || dialogOpen || isEditMode) return;
        e.preventDefault();
        input.focus();
        input.select();
    });
})();

function clearFieldSearch() {
    const input = document.getElementById('fields-search');
    if (input) input.value = '';
}

// Settings come back as strings.
function fieldViewKnown() {
    return String(getSetting('fieldViewOpened')) === 'true';
}

function fieldOpenCalloutHtml() {
    return `<span class="field-open-callout" role="note">${escapeHtml(t('fieldOpenCallout'))}<button type="button" class="field-open-callout-close" aria-label="${escapeHtml(t('close'))}"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button></span>`;
}

function markFieldViewKnown() {
    if (fieldViewKnown()) return;
    setSetting('fieldViewOpened', 'true');
    document.querySelectorAll('.field-open-callout').forEach(el => el.remove());
    document.querySelectorAll('.field-open.has-callout').forEach(el => el.classList.remove('has-callout'));
}

// A past season's fields that gave nothing in it and went on to the next one:
// greyed rows under the season's crops (not in its totals). An archive from
// before they were kept says only that they went on.
function carriedOverRowsHtml(farm, month) {
    const archive = loadSeasonArchive(farm, viewedSeason);
    if (!archive) return '';
    const next = viewedSeason + 1;
    const head = text => `<tr class="fields-carried-head"><td colspan="7">${escapeHtml(text)}</td></tr>`;
    if (!Array.isArray(archive.carriedOver)) return head(t('seasonCarriedOld').replace('{n}', next));
    const rows = sortFieldsForDisplay(archive.carriedOver, month).filter(f => fieldMatchesSearch(f, farm));
    if (!rows.length) return '';
    return head(t('seasonCarriedHead').replace('{n}', next)) + rows.map(field => {
        const parts = String(field.number || '').split('-').map(n => n.trim()).filter(Boolean);
        const chips = (parts.length ? parts : [field.number || '–']).map(n => `<span class="field-number-chip">${escapeHtml(String(n))}</span>`).join('<span class="field-number-sep">–</span>');
        const name = fieldNameOf(farm, (field.number || '').toString().trim());
        return `<tr class="field-carried-row">
            <td class="field-number-cell"><span class="field-number-chips">${chips}</span>${name ? `<span class="field-name">${escapeHtml(name)}</span>` : ''}</td>
            <td>${parseFloat(field.area || 0).toFixed(2)} ha</td>
            <td class="crop-cell">${escapeHtml(translateCropName(field.crop))}</td>
            <td>${field.sowingMonth ? translateMonth(field.sowingMonth) : '-'}</td>
            <td colspan="3"><span class="field-carried-note">${escapeHtml(t('seasonCarriedTo').replace('{n}', next))}</span></td>
        </tr>`;
    }).join('');
}

function renderFieldsTable(fields) {
    updateFieldsSortHeaders();
    if (!fieldsBody) return;
    if (fieldsTable) fieldsTable.classList.remove('is-edit-cards');

    const farm = getAllFarms().find(f => f.id === currentFarmId);
    const currentFarmMonth = farm && farm.month ? farm.month.toUpperCase() : "";
    const fieldSizes = (farm && farm.fieldSizes) ? farm.fieldSizes : {};
    const prevCropMap = getPreviousSeasonCropMap(farm, viewedSeason);
    const isPastSeason = viewedSeason < ((farm && farm.currentSeason) || 1);

    let htmlString = "";
    let shownCount = 0;    // rows left by the search
    let totalArea = 0;     // rows with a crop planned
    let sownArea = 0;      // ...of which already sown
    const seasonHistory = loadSeasonHistory(farm, viewedSeason);
    const grassLimit = grasslandSeasonLimit(farm);
    // Few players find the field view: the first row points at it until it's opened once.
    const showOpenCallout = !isPastSeason && !fieldViewKnown() && !(typeof tut !== 'undefined' && tut.active);
    let openCalloutShown = false;

    if (fields && fields.length > 0) {
        const numberTotals = getFieldNumberTotals(fields);
        const sortedFields = sortFieldsForDisplay(fields, currentFarmMonth);

        sortedFields.forEach(field => {
            const area = parseFloat(field.area || 0);
            if (field.crop) totalArea += area;
            if (field.crop && field.state === 'Planted') sownArea += area;
            // The search only hides rows; the totals below still cover every field.
            if (!fieldMatchesSearch(field, farm)) return;
            shownCount++;

            const key = (field.number || '').toString().trim();
            const fieldName = fieldNameOf(farm, key);
            const group = numberTotals[key];
            const isSplit = group && group.count > 1;

            const isRotationRepeat = !!(field.crop && prevCropMap[key] && prevCropMap[key].some(c => cropOrderKey(c) === cropOrderKey(field.crop)));
            // Realistic Crop Rotation: the game's own history of the field (this season only).
            const modRotation = isPastSeason ? [] : rcrRotationWarnings(field, field.crop);
            const rotationTitle = [isRotationRepeat ? t('rotationWarning') : '', ...modRotation.map(w => w.text)].filter(Boolean).join('\n');
            const rotationBadge = rotationTitle
                ? ` <span class="badge badge--rotation-warn" title="${escapeHtml(rotationTitle)}"><i class="fa-solid fa-rotate" aria-hidden="true"></i></span>`
                : '';
            const grassAge = grasslandAge(field, seasonHistory, viewedSeason, grassLimit);

            let areaCell = `${area.toFixed(2)} ha`;
            if (isSplit) {
                // Prefer the physical field size the user entered; fall back to
                // the sum of what's actually been allocated to crops so far.
                const savedSize = fieldSizes[key];
                const displayTotal = (savedSize !== undefined && savedSize !== null) ? parseFloat(savedSize) : group.area;
                const unassigned = displayTotal - group.area;

                let extra = `${t('of')} ${displayTotal.toFixed(2)} ${t('totalHa')}`;
                if (Math.abs(unassigned) > 0.005) {
                    extra += unassigned > 0
                        ? ` · <span class="ha-caption--warn">${unassigned.toFixed(2)} ${t('haNotAssigned')}</span>`
                        : ` · <span class="ha-caption--warn">${t('overBy')} ${Math.abs(unassigned).toFixed(2)} ha</span>`;
                }
                areaCell = `${area.toFixed(2)} ha<span class="ha-caption">${extra}</span>`;
            }
            const plotHa = farmlandAreaForKey(key);
            if (plotHa !== null) areaCell += `<span class="ha-caption ha-caption--farmland">${t('farmlandPlot')}: ${plotHa.toFixed(2)} ha</span>`;
            areaCell += soilMixBarHtml(key);

            let stateDisplay;
            // A field with a crop: its state pill takes this colour (workCellHtml).
            let stateBadge = 'badge--to-plant', stateLabel = t('toPlant');

            if (field.state === 'Planted') {
                stateDisplay = `<span class="badge badge--planted">${t('planted')}</span>`;
                stateBadge = 'badge--planted'; stateLabel = t('planted');
            } else {
                const sowMonth = field.sowingMonth ? field.sowingMonth.toUpperCase() : "";
                if (sowMonth === currentFarmMonth && sowMonth !== "") {
                    stateDisplay = `<span class="badge badge--plant-now">${t('plantNow')}</span>`;
                    stateBadge = 'badge--plant-now'; stateLabel = t('plantNow');
                } else if (!isPastSeason && isSowingOverdue(field, currentFarmMonth)) {
                    stateDisplay = `<span class="badge badge--overdue" title="${t('overdueHint')}">${t('overdue')}</span>`;
                    stateBadge = 'badge--overdue'; stateLabel = t('overdue') + ' — ' + t('overdueHint');
                } else {
                    stateDisplay = `<span class="badge badge--to-plant">${t('toPlant')}</span>`;
                }
            }

            // Real index in the (unsorted) fields array — needed for
            // fertPlanSoilKey/fertPlanKey below AND for the lime pH lookup,
            // which must key soil mix the same way buildSuppliesFertRows does.
            const origIdx = fields.indexOf(field);
            const { ph: limePh, status: limeStatus, pf: limePf } = getLimeStatus(field, origIdx, viewedSeason, getSupplyRates());
            const limeColor = limeChipColor(limePh);
            const limeTitle = limePf
                ? t('limeTitlePf').replace('{ph}', limePf.avg.toFixed(2)).replace('{opt}', limePf.optimal.toFixed(2))
                    + (limePf.limeL >= 1 ? ' · ' + t('limeTitlePfNeed').replace('{l}', Math.round(limePf.limeL).toLocaleString(FIN_LOCALE())) : '')
                : buildLimeTitle(limePh, limeStatus, field.limeAppliedSeason);
            const limedNow = !isPastSeason && field.limeAppliedSeason != null && field.limeAppliedSeason === ((farm && farm.currentSeason) || 1);
            let limeHint = limeTitle + (limedNow ? ` · ${t('limedThisSeason')}` : '');
            if (!isPastSeason && limeStatus === 'active') {
                const due = limeDueText(field, origIdx, farm, limePh);
                if (due) limeHint += `\n${due}`;
            }

            const numberParts = String(field.number || '').split('-').map(n => n.trim()).filter(Boolean);
            const numberChipsHtml = numberParts.length
                ? numberParts.map(n => `<span class="field-number-chip">${n}</span>`).join('<span class="field-number-sep">–</span>')
                : `<span class="field-number-chip">${field.number || '–'}</span>`;
            const numberCellTitle = numberParts.length > 1 ? ` title="${field.number}"` : '';

            const calloutHere = showOpenCallout && !openCalloutShown;
            if (calloutHere) openCalloutShown = true;
            htmlString += `
                <tr class="${isSplit ? 'field-split-row' : ''}${field.lease ? ' field-lease-row' : ''}">
                    <td class="field-number-cell"${numberCellTitle}>${isPastSeason
                        ? `<span class="field-number-chips">${numberChipsHtml}</span>${fieldName ? `<span class="field-name">${escapeHtml(fieldName)}</span>` : ''}`
                        : `<button type="button" class="field-open${calloutHere ? ' has-callout' : ''}" data-idx="${origIdx}" title="${t('fieldViewOpenHint')}"><span class="field-number-chips">${numberChipsHtml}<i class="fa-solid fa-up-right-from-square field-open-icon" aria-hidden="true"></i></span>${fieldName ? `<span class="field-name">${escapeHtml(fieldName)}</span>` : ''}</button>${calloutHere ? fieldOpenCalloutHtml() : ''}`}${leaseBadgeHtml(field, viewedSeason)}</td>
                    <td>${areaCell}</td>
                    <td class="crop-cell">${field.crop ? translateCropName(field.crop) : '-'}${grassAge ? '' : rotationBadge}${grassAge ? grassAgeCaption(grassAge, rotationBadge) : ''}${catchCropCaption(field)}${isPastSeason ? '' : rotationCaptionHtml(farm, field, seasonHistory)}</td>
                    <td>${field.sowingMonth ? translateMonth(field.sowingMonth) : '-'}</td>
                    <td>${!isPastSeason && field.crop && !isCutCrop(field.crop) ? workCellHtml(field, origIdx, farm, stateBadge, stateLabel) : stateCellHtml(field, origIdx, isPastSeason, stateDisplay, farm ? getFarmCurrentMonth(farm) : null)}</td>
                    <td class="plan-next-cell">${isPastSeason || !farm ? '' : `<div class="state-pills">${workNextChipHtml(field, origIdx, farm)}${fieldPlanBadgeHtml(fieldPlanStatus(farm, field), true)}</div>`}</td>
                    <td class="treatments-cell">
                        ${(() => {
                            // Current season: chips are buttons (lime asks first, rolling toggles).
                            const tag = isPastSeason ? 'span' : 'button';
                            const btnAttrs = isPastSeason ? '' : ` type="button" data-idx="${origIdx}"`;
                            const limeHtml = `<${tag}${btnAttrs} class="treatment-chip treatment-chip--lime${isPastSeason ? '' : ' table-chip-toggle lime-toggle'}${limedNow ? ' is-limed-now' : ''}"${limeColor ? ` style="--lime-color:${limeColor}; --lime-pct:${Math.round(limePh * 100)}%;"` : ''} title="${escapeHtml(limeHint)}${isPastSeason ? '' : ' · ' + t('limeClickHint')}">
                                <span class="lime-fill"></span>
                                <span class="lime-letter" data-letter="${t('limeLetter')}">${t('limeLetter')}</span>
                            </${tag}>`;
                            const rollingHtml = rollingChipHtml(field, origIdx, isPastSeason);
                            return limeHtml + fertChipHtml(field, origIdx, isPastSeason) + rollingHtml + weedsChipHtml(field, origIdx, isPastSeason);
                        })()}
                    </td>
                </tr>
            `;
        });
    }
    if (isPastSeason) htmlString += carriedOverRowsHtml(farm, currentFarmMonth);
    const searching = !!fieldSearchQuery() && fields && fields.length > 0;
    if (searching && !shownCount) {
        htmlString = `<tr class="fields-search-empty"><td colspan="7">${escapeHtml(t('fieldsSearchNone'))}</td></tr>`;
    }
    if (!isPastSeason && !isEditMode && !(fields && fields.length)) htmlString = fieldsEmptyStateHtml(farm, 7);
    fieldsBody.innerHTML = htmlString;
    renderFieldsTimeline(fields);
    renderBulkBar();
    const countEl = document.getElementById('fields-search-count');
    if (countEl) {
        countEl.hidden = !searching;
        if (searching) countEl.textContent = t('fieldsSearchCount').replace('{n}', shownCount).replace('{total}', fields.length);
    }

    if (totalSumEl) totalSumEl.innerText = totalArea.toFixed(2) + " ha";
    const sownSumEl = document.getElementById('sown-ha-sum');
    if (sownSumEl) sownSumEl.textContent = t('sownAreaSum').replace('{ha}', sownArea.toFixed(2));
    const farmlandSumEl = document.getElementById('farmland-ha-sum');
    if (farmlandSumEl) {
        const owned = (FARMLAND_INFO && FARMLAND_INFO.ok) ? FARMLAND_INFO.owned.filter(id => FARMLAND_INFO.areas[id] !== undefined) : [];
        farmlandSumEl.hidden = !owned.length;
        if (owned.length) {
            const plotsHa = owned.reduce((s, id) => s + FARMLAND_INFO.areas[id], 0);
            farmlandSumEl.textContent = t('farmlandTotal').replace('{ha}', plotsHa.toFixed(2)).replace('{n}', owned.length);
        }
    }
    const csvBtn = document.getElementById('export-csv-btn');
    if (csvBtn) csvBtn.hidden = !(fields && fields.length);
}

// The sowing months to pick from: the crop's own, or with no crop yet every
// month (the current one marked), so the month can come first and the crop
// list then puts the crops sown in it on top (cropOptionsHtml).
function generateMonthOptionsHtml(cropName, selectedMonth) {
    const validMonths = !cropName ? [...ALL_MONTHS]
        : (CROP_CALENDAR[cropName] ? Object.keys(CROP_CALENDAR[cropName]).sort((a, b) => ALL_MONTHS.indexOf(a) - ALL_MONTHS.indexOf(b)) : []);
    if (validMonths.length === 0) return `<option value="">${t('selectCropFirst')}</option>`;
    const farm = !cropName && typeof getCurrentFarm === 'function' ? getCurrentFarm() : null;
    const now = farm ? getFarmCurrentMonth(farm) : null;

    let html = `<option value="">${t('selectMonth')}</option>`;
    validMonths.forEach(m => {
        html += `<option value="${m}" ${selectedMonth === m ? 'selected' : ''}>${translateMonth(m)}${m === now ? ' ' + t('monthNowMark') : ''}</option>`;
    });
    return html;
}

// Can this crop be sown in this month (its calendar)?
function cropSownIn(crop, month) {
    return !!(crop && month && CROP_CALENDAR[crop] && CROP_CALENDAR[crop][month]);
}

// Every crop the farm's map offers, in the game's own menu order — plus the
// currently selected one, so a field keeps a crop the map no longer lists.
// Crops that make sense as a catch crop (międzyplon) before the main crop: the
// ones grown only as that, and main crops quick enough to fit after a harvest.
const CATCH_ONLY_CROPS = ['Greenrye', 'Oilseedradish', 'Grass'];
const CATCH_CROPS = [...CATCH_ONLY_CROPS, 'Buckwheat', 'Clover', 'Alfalfa', 'Silagemaize', 'Carrot', 'Beetroot', 'Parsnip', 'Beans', 'Greenbean'];
function isCatchOnlyCrop(crop) {
    return CATCH_ONLY_CROPS.some(c => cropOrderKey(c) === cropOrderKey(crop || ''));
}
function isCatchCropChoice(crop) {
    return CATCH_CROPS.some(c => cropOrderKey(c) === cropOrderKey(crop || ''));
}

// onlyCatch: list just the catch crops (a saved choice outside it stays listed).
function cropOptionsHtml(selected, emptyLabel, onlyCatch = false) {
    const crops = AVAILABLE_CROPS.filter(c => !onlyCatch || isCatchCropChoice(c));
    if (selected && !crops.includes(selected)) crops.push(selected);
    let html = `<option value="">${emptyLabel}</option>`;
    crops.forEach(c => {
        html += `<option value="${escapeHtml(c)}" ${selected === c ? 'selected' : ''}>${escapeHtml(translateCropName(c))}</option>`;
    });
    return html;
}

// Month first: with a sowing month and no crop yet, the crops sown in that
// month as chips to pick from (the crop list still has them all). '' otherwise.
function sowPickChipsHtml(month, crop) {
    if (!month || crop) return '';
    const fits = AVAILABLE_CROPS.filter(c => cropSownIn(c, month));
    // Month names come in capitals for the menus; in a sentence Polish writes them in lower case.
    const low = translateMonth(month).toLowerCase();
    const word = currentLang === 'pl' ? low : low.charAt(0).toUpperCase() + low.slice(1);
    if (!fits.length) return `<p class="settings-hint sow-pick">${escapeHtml(t('cropsSownInNone').replace('{month}', word))}</p>`;
    return `<div class="sow-pick" role="group" aria-label="${escapeHtml(t('cropsSownIn').replace('{month}', word))}">
        <span class="sow-pick-label">${escapeHtml(t('cropsSownIn').replace('{month}', word))}</span>
        <div class="gen-crop-chips">${fits.map(c => `<button type="button" class="rotation-area-chip sow-pick-chip" style="--crop-color:${rotationCropColor(c)}" data-crop="${escapeHtml(c)}">${escapeHtml(translateCropName(c))}</button>`).join('')}</div>
    </div>`;
}

// Builds one editable field as a self-contained "tile" — a <tr> holding a
// single full-width <td> with a card inside. Keeping it inside a <tr> means all
// the existing save / split-hint logic (which walks `#fields-body tr` and
// `row.querySelector('.field-*')`) keeps working unchanged.
// Field data the edit card has no inputs for — carried through edit mode as is.
// Rolling is set with the chip in the table, so it rides along here too; id
// is the field's stable identity (see ensureFieldIds).
const FIELD_EXTRA_KEYS = ['id', 'plowRequired', 'stones', 'weeds', 'weedsManual', 'deepTilled', 'work', 'workFor', 'workCleared', 'workDetected', 'workSeen', 'workRise', 'groundSeen', 'groundBaseline', 'lease', 'areaSource', 'rolling', 'rollingDone', 'limePrev', 'rotation', 'nextCrop', 'planAhead', 'plannedFrom', 'cutsCrop', 'cutsTouched'];

// --- Stable field ids --------------------------------------------------------
// Soil, field size and name, fertilization plan, feed use and straw are stored under
// the field's number ("12") or number + crop ("12::Wheat"). Every field row
// also has a stable id, so when Edit season changes a number or a crop that
// data is moved to the new key instead of being left behind.
function newFieldId() {
    return 'f' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

// Gives every field of the farm an id. Returns true if any was added.
function ensureFieldIds(farm) {
    let added = false;
    (farm && farm.fields || []).forEach(f => { if (!f.id) { f.id = newFieldId(); added = true; } });
    return added;
}

// Moves per-field data from old keys to new ones for fields (matched by id)
// whose number or crop changed in an edit. A key still used by another field
// is copied, not moved; an existing value under the new key wins.
function migrateFieldKeys(farm, oldFields, newFields) {
    const byId = {};
    (oldFields || []).forEach(f => { if (f.id) byId[f.id] = f; });
    const num = f => (f.number || '').toString().trim();
    const planKey = f => num(f) + '::' + (f.crop || '');
    const stillUsed = (key, kind) => newFields.some(f => (kind === 'num' ? num(f) : planKey(f)) === key);
    const move = (store, from, to, kind) => {
        if (!store || from === to || store[from] === undefined) return;
        if (store[to] === undefined) store[to] = JSON.parse(JSON.stringify(store[from]));
        if (!stillUsed(from, kind)) delete store[from];
    };
    const rates = farm.supplyRates || null;
    const plan = farm.feedPlan || null;
    newFields.forEach(f => {
        const old = f.id && byId[f.id];
        if (!old) return;
        if (num(old) && num(old) !== num(f)) {
            if (rates) move(rates.fieldSoil, num(old), num(f), 'num');
            move(farm.fieldSizes, num(old), num(f), 'num');
            move(farm.fieldNames, num(old), num(f), 'num');
        }
        if (num(old) && planKey(old) !== planKey(f)) {
            if (rates) move(rates.fertPlan, planKey(old), planKey(f), 'plan');
            if (plan) {
                [['', ''], [':catch', ':catch']].forEach(([a, b]) => {
                    move(plan.fieldUse, planKey(old) + a, planKey(f) + b, 'plan');
                    move(plan.strawFields, planKey(old) + a, planKey(f) + b, 'plan');
                });
            }
        }
    });
}
function fieldExtras(field) {
    const out = {};
    FIELD_EXTRA_KEYS.forEach(k => { if (field && field[k] !== undefined) out[k] = field[k]; });
    return out;
}

function buildFieldEditCard(field, opts) {
    opts = opts || {};
    field = field || {};
    const farm = opts.farm || null;
    const isNew = !!opts.isNew;
    const isSplit = !!opts.isSplit;

    const cropOptions = cropOptionsHtml(field.crop, t('selectPlaceholder'));
    const catchCropOptions = cropOptionsHtml(field.catchCrop, t('catchCropNone'), true);

    const monthOptions = generateMonthOptionsHtml(isNew ? '' : field.crop, isNew ? null : field.sowingMonth);
    const catchMonthOptions = generateMonthOptionsHtml(field.catchCrop, field.catchSowingMonth);

    const lease = field.lease || null;
    const key = (field.number || '').toString().trim();
    const savedSize = (farm && farm.fieldSizes && key && farm.fieldSizes[key] !== undefined) ? farm.fieldSizes[key] : '';
    // State, tillage and lime aren't on the card (the field window and the
    // table set them): they ride along on the row and go back unchanged on
    // save — the bulk bar's Sown / Plough buttons write them here too.
    // opts.origIdx = this field's real index in farm.fields (not a position in
    // a sorted render copy), so the soil-mix lookup behind the pH model keys
    // the same way it does everywhere else.
    const limePh = isNew ? null : resolveLimePh(field, (farm && farm.currentSeason) || 1, getFieldSoilMix(fertPlanSoilKey(field, opts.origIdx), getSupplyRates()));
    const limeSeason = (field.limeAppliedSeason !== undefined && field.limeAppliedSeason !== null) ? field.limeAppliedSeason : '';

    return `
        <tr class="field-edit-tr${isSplit ? ' field-split-row' : ''}${field.lease ? ' field-lease-row' : ''}" data-extra="${escapeHtml(JSON.stringify(fieldExtras(field)))}" data-manure="${field.manure ? '1' : '0'}" data-fertilizer="${field.fertilizer ? '1' : '0'}" data-cuts="${escapeHtml(JSON.stringify(Array.isArray(field.cuts) ? field.cuts : []))}"
            data-state="${field.state === 'Planted' ? 'Planted' : 'To Plant'}" data-tillage="${field.tillage === 'plowed' || field.tillage === 'noTill' ? field.tillage : ''}" data-lime-season="${limeSeason}" data-lime-ph="${limePh != null ? limePh : ''}">
            <td colspan="7">
                <div class="field-card">
                    <label class="field-card-select" title="${t('bulkSelectCard')}"><input type="checkbox" class="edit-bulk-check fp-check" aria-label="${t('bulkSelectCard')}"></label>
                    <button type="button" class="delete-row-btn field-card-delete" data-click="field-delete" title="${t('delete')}" aria-label="${t('delete')}"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>
                    <div class="field-card-row">
                        <div class="fc-cell fc-cell--num">
                            <span class="fc-label">${t('thFieldNo')}</span>
                            <span class="field-num-group">
                                <input aria-label="${t('thFieldNo')}" type="text" class="edit-input field-number" value="${field.number || ''}" placeholder="#" title="${t('combineNumbersHint')}">
                                <button type="button" class="field-number-add-btn" data-click="field-append-number" title="${t('combineNumbersHint')}" aria-label="${t('combineNumbersHint')}">+</button>
                            </span>
                        </div>
                        <div class="fc-cell fc-cell--area">
                            <span class="fc-label">${t('thFieldHa')}</span>
                            <input aria-label="${t('thFieldHa')}" type="text" class="edit-input field-area" value="${field.area || ''}" data-orig="${escapeHtml(String(field.area || ''))}" placeholder="0.00">
                        </div>
                    </div>
                    <div class="field-card-row field-card-row--grid">
                        <div class="fc-cell">
                            <span class="fc-label">${t('thCrop')}</span>
                            <select aria-label="${t('thCrop')}" class="edit-input field-crop" data-change="field-crop">${cropOptions}</select>
                        </div>
                        <div class="fc-cell">
                            <span class="fc-label">${t('thSowingMth')}</span>
                            <select aria-label="${t('thSowingMth')}" class="edit-input field-sow" data-change="field-sow">${monthOptions}</select>
                        </div>
                    </div>
                    <div class="fc-sow-pick">${sowPickChipsHtml(isNew ? '' : field.sowingMonth, field.crop)}</div>
                    <div class="field-card-row field-card-row--grid field-card-row--catch">
                        <div class="fc-cell">
                            <span class="fc-label" title="${t('catchCropHint')}">${t('thCatchCrop')}</span>
                            <select aria-label="${t('thCatchCrop')}" class="edit-input field-catch-crop" data-change="field-catch-crop">${catchCropOptions}</select>
                        </div>
                        <div class="fc-cell fc-cell--catch-sow"${field.catchCrop ? '' : ' hidden'}>
                            <span class="fc-label">${t('thCatchSowingMth')}</span>
                            <select aria-label="${t('thCatchSowingMth')}" class="edit-input field-catch-sow">${catchMonthOptions}</select>
                        </div>
                        <div class="fc-cell">
                            <span class="fc-label">${t('leaseLabel')}</span>
                            <label class="lease-check"><input type="checkbox" class="field-lease fp-check" ${lease ? 'checked' : ''}> ${t('leaseYes')}</label>
                        </div>
                        <div class="fc-cell fc-cell--lease-detail"${lease ? '' : ' hidden'}>
                            <span class="fc-label">${t('leaseSeasons')}</span>
                            <input aria-label="${t('leaseSeasons')}" type="number" min="1" max="50" step="1" class="edit-input field-lease-seasons" value="${lease ? lease.seasons || '' : ''}" placeholder="–">
                        </div>
                        <div class="fc-cell fc-cell--lease-detail"${lease ? '' : ' hidden'}>
                            <span class="fc-label">${t('leaseThen')}</span>
                            <select aria-label="${t('leaseThen')}" class="edit-input field-lease-then">
                                <option value="return" ${lease && lease.then === 'return' ? 'selected' : ''}>${t('leaseReturn')}</option>
                                <option value="buy" ${lease && lease.then === 'buy' ? 'selected' : ''}>${t('leaseBuy')}</option>
                            </select>
                        </div>
                    </div>
                    <div class="field-card-foot">
                        <input type="text" class="edit-input field-size-input" value="${savedSize}" placeholder="${t('fieldSizeLabel')}" title="${t('fieldSizeHint')}" style="display:none;">
                        <span class="split-hint"></span>
                    </div>
                </div>
            </td>
        </tr>
    `;
}

function renderEditTableWithDropdowns(fields) {
    if (!fieldsBody) return;
    if (fieldsTable) fieldsTable.classList.add('is-edit-cards');

    const farm = getAllFarms().find(f => f.id === currentFarmId);
    const currentFarmMonth = farm && farm.month ? farm.month.toUpperCase() : "";

    const numberTotals = getFieldNumberTotals(fields);

    const sortedFields = sortFieldsForDisplay(fields, currentFarmMonth);

    let htmlString = "";
    sortedFields.forEach((field) => {
        const key = (field.number || '').toString().trim();
        const isSplit = !!(key && numberTotals[key] && numberTotals[key].count > 1);
        htmlString += buildFieldEditCard(field, { farm, isSplit, origIdx: fields.indexOf(field) });
    });

    htmlString += `
        <tr class="add-field-tr">
            <td colspan="7" class="add-row-trigger" data-click="field-add-row" title="${t('addRowSplitHint')}">
                ${t('addNewField')}
            </td>
        </tr>
    `;

    fieldsBody.innerHTML = htmlString;
    updateSplitHints();
    renderEditBulkBar();
}

// A month picked before keeps when the new crop can be sown in it.
window.onCropChange = function (selectEl) {
    const row = selectEl.closest('tr');
    const sow = row.querySelector('.field-sow'), month = sow.value;
    sow.innerHTML = generateMonthOptionsHtml(selectEl.value, !selectEl.value || cropSownIn(selectEl.value, month) ? month : null);
    updateSowPick(row);
};

// The month first: chips of the crops sown in it, under the card's selects.
window.onSowChange = function (selectEl) {
    updateSowPick(selectEl.closest('tr'));
};

function updateSowPick(row) {
    const box = row && row.querySelector('.fc-sow-pick');
    if (box) box.innerHTML = sowPickChipsHtml(row.querySelector('.field-sow').value, row.querySelector('.field-crop').value);
}

// A chip picks the crop as the list would (change event: mirrored to the
// other selected cards like a pick in the list).
if (fieldsBody) fieldsBody.addEventListener('click', e => {
    const chip = isEditMode && e.target.closest('.fc-sow-pick .sow-pick-chip');
    if (!chip) return;
    const sel = chip.closest('tr').querySelector('.field-crop');
    sel.value = chip.dataset.crop;
    sel.dispatchEvent(new Event('change', { bubbles: true }));
});

window.onCatchCropChange = function (selectEl) {
    const row = selectEl.closest('tr');
    row.querySelector('.field-catch-sow').innerHTML = generateMonthOptionsHtml(selectEl.value, null);
    syncCardOptionalCells(row);
};

// Edit card: the catch crop's month only with a catch crop, the lease length
// and "then" only on a leased field.
function syncCardOptionalCells(row) {
    const catchSel = row.querySelector('.field-catch-crop');
    const lease = row.querySelector('.field-lease');
    const sowCell = row.querySelector('.fc-cell--catch-sow');
    if (sowCell && catchSel) sowCell.hidden = !catchSel.value;
    row.querySelectorAll('.fc-cell--lease-detail').forEach(c => { c.hidden = !(lease && lease.checked); });
}

if (fieldsBody) fieldsBody.addEventListener('change', e => {
    if (!e.target.classList || !e.target.classList.contains('field-lease')) return;
    const row = e.target.closest('tr');
    if (row) syncCardOptionalCells(row);
});

window.deleteFieldRow = function (btn) {
    btn.closest('tr').remove();
    updateSplitHints();
};

// Recomputes, for every row in the edit-mode fields table, how much ha
// is used by other crop(s) sharing the same field number, and — if a
// field size was entered anywhere in that group — how much is left to sow.
function updateSplitHints() {
    if (!fieldsBody) return;

    const rows = Array.from(fieldsBody.querySelectorAll('tr')).filter(r => r.querySelector('.field-number'));
    const groups = {};

    rows.forEach(row => {
        const numInput = row.querySelector('.field-number');
        const key = (numInput.value || '').trim();

        const sizeInput = row.querySelector('.field-size-input');
        const hint = row.querySelector('.split-hint');
        if (sizeInput) sizeInput.style.display = 'none';
        if (hint) hint.textContent = '';
        row.classList.remove('has-split-info');

        if (!key) return;
        const areaInput = row.querySelector('.field-area');
        const area = parseDecimal(areaInput.value || '0') || 0;
        if (!groups[key]) groups[key] = [];
        groups[key].push({ row, area });
    });

    Object.keys(groups).forEach(key => {
        const group = groups[key];
        if (group.length < 2) return;

        const total = group.reduce((sum, r) => sum + r.area, 0);

        // Use the first non-empty "field size" entered anywhere in the group.
        let fieldSize = null;
        group.forEach(({ row }) => {
            row.classList.add('has-split-info');
            const sizeInput = row.querySelector('.field-size-input');
            if (sizeInput) {
                sizeInput.style.display = 'block';
                if (fieldSize === null && sizeInput.value) {
                    const parsed = parseDecimal(sizeInput.value);
                    if (!isNaN(parsed)) fieldSize = parsed;
                }
            }
        });

        // Mirror the field size across every row in the group so it only
        // has to be typed once — but never touch the box the user is
        // actively typing in.
        if (fieldSize !== null) {
            group.forEach(({ row }) => {
                const sizeInput = row.querySelector('.field-size-input');
                if (sizeInput && document.activeElement !== sizeInput && sizeInput.value.trim() === '') {
                    sizeInput.value = fieldSize;
                }
            });
        }

        group.forEach(({ row, area }) => {
            const hint = row.querySelector('.split-hint');
            if (!hint) return;
            const usedElsewhere = total - area;
            let text = `${t('usedByOthersHere')}: ${usedElsewhere.toFixed(2)} ha`;
            if (fieldSize !== null) {
                const remaining = fieldSize - total;
                text += remaining >= 0
                    ? ` · ${remaining.toFixed(2)} ${t('stillFree')}`
                    : ` · ${t('overFieldSizeBy')} ${Math.abs(remaining).toFixed(2)} ha`;
            }
            hint.textContent = text;
        });
    });
}
window.updateSplitHints = updateSplitHints;

if (fieldsBody) {
    fieldsBody.addEventListener('input', (e) => {
        if (!isEditMode) return;
        // Typing an area by hand: no longer ours to fill in.
        if (e.target.classList.contains('field-area')) delete e.target.dataset.auto;
        if (e.target.classList.contains('field-area') ||
            e.target.classList.contains('field-number') ||
            e.target.classList.contains('field-size-input')) {
            updateSplitHints();
        }
    });
    fieldsBody.addEventListener('change', (e) => {
        if (!isEditMode || !e.target.classList.contains('field-number')) return;
        autoFillFieldArea(e.target.closest('tr'));
        updateSplitHints();
    });
}

// Hectares of one game field number from what the farm already knows: its
// saved field size, the saved rows with that number (split rows summed), then
// the save's real field area (Precision Farming). null = unknown.
function knownFieldHa(farm, id, saveAreas) {
    const size = parseFloat((farm.fieldSizes || {})[id]);
    if (!isNaN(size) && size > 0) return size;
    const rowsHa = (farm.fields || []).filter(f => (f.number || '').toString().trim() === id)
        .reduce((s, f) => s + (parseFloat(f.area) || 0), 0);
    if (rowsHa > 0) return rowsHa;
    return saveAreas[id] != null ? saveAreas[id] : null;
}

// After a field number is typed in Edit: fills the row's area with the sum of
// the fields it names ("10-11-12" -> 10 + 11 + 12). Leaves an area typed by
// hand alone, and rows sharing a number (split between crops) too.
function autoFillFieldArea(row) {
    const farm = getCurrentFarm();
    const numInput = row && row.querySelector('.field-number');
    const areaInput = row && row.querySelector('.field-area');
    if (!farm || !numInput || !areaInput) return;
    const cell = areaInput.closest('.fc-cell') || areaInput.parentElement;
    let hint = cell.querySelector('.area-auto-hint');
    if (!hint) {
        hint = document.createElement('span');
        hint.className = 'area-auto-hint';
        cell.appendChild(hint);
    }
    hint.textContent = '';

    const number = numInput.value.trim();
    const ids = number.split(/[^0-9]+/).filter(Boolean).map(s => String(parseInt(s, 10)));
    if (!ids.length) return;
    const shared = Array.from(fieldsBody.querySelectorAll('.field-number'))
        .some(other => other !== numInput && other.value.trim() === number);
    if (shared) return;
    const current = parseDecimal(areaInput.value || '0') || 0;
    const untouched = areaInput.value === (areaInput.dataset.orig || '');
    if (current > 0 && !areaInput.dataset.auto && !untouched) return;
    // A single number on a row that already has its area: nothing to add up.
    if (ids.length === 1 && current > 0 && !areaInput.dataset.auto) return;

    const save = readSaveFields(farm);
    const saveAreas = {};
    if (save.ok) save.fields.forEach(f => { if (f.areaHa != null) saveAreas[f.id] = f.areaHa; });
    const parts = ids.map(id => ({ id, ha: knownFieldHa(farm, id, saveAreas) }));
    const missing = parts.filter(p => p.ha == null).map(p => p.id);
    if (missing.length) {
        hint.textContent = t('areaAutoMissing').replace('{fields}', missing.join(', '));
        return;
    }
    areaInput.value = parts.reduce((s, p) => s + p.ha, 0).toFixed(2);
    areaInput.dataset.auto = '1';
    if (ids.length > 1) hint.textContent = t('areaAutoSum').replace('{fields}', ids.join(' + '));
}

window.addNewFieldRow = function () {
    const farm = getAllFarms().find(f => f.id === currentFarmId);

    const tpl = document.createElement('template');
    tpl.innerHTML = buildFieldEditCard({}, { farm, isNew: true }).trim();
    const newRow = tpl.content.firstElementChild;

    fieldsBody.insertBefore(newRow, fieldsBody.lastElementChild);
    updateSplitHints();
    const numInput = newRow.querySelector('.field-number');
    if (numInput) numInput.focus();
};

// --- Field backups (backups/*.json) ---------------------------------------
// Written on entering and saving Edit season (and before a restore); only the
// newest FIELD_BACKUPS_KEPT stay, so the farm folder and its export don't grow
// forever. Settings -> danger zone can put one of them back.
const FIELD_BACKUPS_KEPT = 20;

function fieldBackupsDir(farm) {
    return path.join(appDataDir, farm.folderName, 'backups');
}

function writeFieldsBackup(farm, fieldsData, prefix) {
    try {
        const dir = fieldBackupsDir(farm);
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        const now = new Date();
        const stamp = now.toISOString().replace(/[:.]/g, '-');
        const file = path.join(dir, `${prefix}_backup-${stamp}.json`);
        fs.writeFileSync(file, JSON.stringify({ action: prefix, timestamp: now.toISOString(), fields: fieldsData }, null, 2), 'utf-8');
        listFieldBackups(farm).slice(FIELD_BACKUPS_KEPT).forEach(b => {
            try { fs.rmSync(b.file); } catch (e) { /* locked — try again next time */ }
        });
    } catch (err) {
        console.error('Could not write a fields backup:', err);
    }
}

// Newest first: [{ file, action, timestamp, count }]
function listFieldBackups(farm) {
    const dir = farm && farm.folderName ? fieldBackupsDir(farm) : null;
    if (!dir || !fs.existsSync(dir)) return [];
    return fs.readdirSync(dir).filter(n => n.endsWith('.json')).map(n => {
        const file = path.join(dir, n);
        try {
            const data = JSON.parse(fs.readFileSync(file, 'utf-8'));
            return { file, action: data.action || '', timestamp: data.timestamp || fs.statSync(file).mtime.toISOString(), count: (data.fields || []).length };
        } catch (e) {
            return null;
        }
    }).filter(Boolean).sort((x, y) => y.timestamp.localeCompare(x.timestamp));
}

function renderFieldBackupChoice(farm) {
    const select = document.getElementById('fields-backup-select');
    const row = document.getElementById('fields-backup-row');
    if (!select || !row) return;
    const list = listFieldBackups(farm);
    row.hidden = !list.length;
    select.innerHTML = list.map(b => {
        const when = new Date(b.timestamp).toLocaleString(FIN_LOCALE(), { dateStyle: 'short', timeStyle: 'short' });
        return `<option value="${escapeHtml(b.file)}">${escapeHtml(when)} · ${escapeHtml(t('backupAction_' + b.action) || b.action)} · ${t('backupFields').replace('{n}', b.count)}</option>`;
    }).join('');
}

async function restoreFieldsBackup() {
    const farm = getCurrentFarm();
    const select = document.getElementById('fields-backup-select');
    if (!farm || !select || !select.value) return;
    let data;
    try { data = JSON.parse(fs.readFileSync(select.value, 'utf-8')); } catch (e) { return; }
    const settingsModalEl = document.getElementById('settings-modal');
    if (settingsModalEl) settingsModalEl.style.display = 'none';
    const ok = await showDialog({
        title: t('restoreFieldsTitle'),
        body: t('restoreFieldsBody').replace('{when}', select.options[select.selectedIndex].text),
        confirmText: t('restoreFieldsConfirm'),
        cancelText: t('cancel'),
        danger: true,
        icon: 'fa-clock-rotate-left'
    });
    if (!ok || !(await discardEditsIfConfirmed())) return;
    writeFieldsBackup(farm, farm.fields || [], 'pre-restore');
    farm.fields = Array.isArray(data.fields) ? data.fields : [];
    saveFarmData(farm);
    viewedSeason = farm.currentSeason || 1;
    renderSeasonView();
}

const restoreFieldsBtn = document.getElementById('restore-fields-btn');
if (restoreFieldsBtn) restoreFieldsBtn.addEventListener('click', () => restoreFieldsBackup());

// "Fields from game": fills the fields table from the savegame. Owned fields
// missing from the table are added (number + area); rows whose area is empty
// or came from the game get the game's area (Precision Farming's field area,
// summed for joined numbers like "12-13"); a row whose planned crop is what's
// growing in the game is marked sown. A hand-typed area stays — it overrides.
// The planned crop itself is never touched: planning is the point.
// A farm with no fields yet (every new farm): what to do next, instead of an
// empty table. With a save: load its fields; without: link one, or add by hand.
function fieldsEmptyStateHtml(farm, colspan) {
    const hasSave = !!(farm && farm.saveGamePath && fs.existsSync(farm.saveGamePath));
    const btn = (action, icon, text, primary) => `<button type="button" class="settings-btn${primary ? ' save-btn' : ''}" data-empty-action="${action}"><i class="fa-solid ${icon}" aria-hidden="true"></i> ${escapeHtml(text)}</button>`;
    return `<tr class="fields-empty-state"><td colspan="${colspan}"><div class="fields-empty">
        <p class="fields-empty-title">${escapeHtml(t('fieldsEmptyTitle'))}</p>
        <p class="fields-empty-text">${escapeHtml(t(hasSave ? 'fieldsEmptyWithSave' : 'fieldsEmptyNoSave'))}</p>
        <div class="fields-empty-actions">
            ${hasSave ? btn('load', 'fa-file-import', t('fieldsEmptyLoad'), true) : btn('settings', 'fa-link', t('fieldsEmptyLinkSave'), true)}
            ${btn('edit', 'fa-pen', t('fieldsEmptyAddByHand'), false)}
        </div>
    </div></td></tr>`;
}

document.addEventListener('click', e => {
    const btn = e.target.closest && e.target.closest('[data-empty-action]');
    if (!btn) return;
    const action = btn.dataset.emptyAction;
    if (action === 'load') loadFieldsFromGame();
    else if (action === 'edit') { const edit = document.getElementById('edit-season-btn'); if (edit) edit.click(); }
    else if (action === 'settings') {
        const open = document.getElementById('settings-btn');
        if (open) open.click();
        if (typeof showSettingsTab === 'function') showSettingsTab('save');
    }
});

async function loadFieldsFromGame() {
    const allFarms = getAllFarms();
    const farm = allFarms.find(f => f.id === currentFarmId);
    if (!farm || isEditMode) return;
    useSaveFarm(farm);
    if (farm.saveGamePath && !(await confirmGameFarm(farm))) return;
    const save = readSaveFields(farm, { saved: true });
    if (!save.ok) { await showNotice(t('loadFieldsTitle'), t('loadFieldsNoSave'), true); return; }

    const byId = {};
    save.fields.forEach(f => { byId[f.id] = f; });
    const usePfArea = modEnabled('precisionFarming');
    const partsOf = num => String(num || '').split(/[^0-9]+/).filter(Boolean).map(s => String(parseInt(s, 10)));
    const counts = {};
    (farm.fields || []).forEach(f => { const k = String(f.number || '').trim(); counts[k] = (counts[k] || 0) + 1; });

    const covered = new Set();
    let added = 0, areas = 0, sown = 0, keptManual = 0;
    writeFieldsBackup(farm, farm.fields || [], 'pre-import');
    (farm.fields || []).forEach(field => {
        const ids = partsOf(field.number);
        ids.forEach(id => covered.add(id));
        const games = ids.map(id => byId[id]).filter(Boolean);
        if (!games.length || games.length !== ids.length) return;
        // Area: whole (not split) rows only — the game knows the plot, not your split.
        const key = String(field.number || '').trim();
        const gameHa = usePfArea && games.every(g => g.areaHa != null) ? games.reduce((s, g) => s + g.areaHa, 0) : null;
        if (gameHa != null && counts[key] === 1) {
            const cur = parseFloat(field.area) || 0;
            if (!cur || field.areaSource === 'game') {
                if (Math.abs(cur - gameHa) > 0.005 || field.areaSource !== 'game') { field.area = gameHa.toFixed(2); field.areaSource = 'game'; areas++; }
            } else if (Math.abs(cur - gameHa) > 0.005) {
                keptManual++;
            }
        }
        // Sown: the planned crop is what's growing there in the game.
        if (field.crop && field.state !== 'Planted' && games.every(g => saveFieldGrowsCrop(g, field.crop))) {
            field.state = 'Planted';
            syncSowStep(field);
            sown++;
        }
    });
    save.fields.forEach(g => {
        if (covered.has(String(g.id))) return;
        farm.fields = farm.fields || [];
        farm.fields.push({
            number: String(g.id),
            area: usePfArea && g.areaHa != null ? g.areaHa.toFixed(2) : '0',
            areaSource: usePfArea && g.areaHa != null ? 'game' : undefined,
            crop: '', sowingMonth: '', state: 'To Plant', tillage: null,
            catchCrop: '', catchSowingMonth: '', rolling: false, cuts: [], manure: false, fertilizer: false,
            id: newFieldId()
        });
        added++;
    });
    syncWeedsFromSave(farm);
    saveFarmData(farm);
    renderSeasonView();
    await showNotice(t('loadFieldsTitle'), loadFieldsMessage({
        own: save.fields.length, all: save.mapFieldCount, added, areas, sown, keptManual,
        farmName: gameFarmNameOf(farm), noPf: !usePfArea
    }));
}

// The "Fields from game" summary: how many of the map's fields are on the
// player's land (only those are added), which farm of a multiplayer save that
// is, and why no area came from the game without Precision Farming.
function loadFieldsMessage({ own, all, added, areas, sown, keptManual, farmName, noPf }) {
    const lines = [];
    if (farmName) lines.push(t('loadFieldsFarm').replace('{farm}', farmName));
    if (all) lines.push(t('loadFieldsOwned').replace('{own}', own).replace('{all}', all));
    lines.push(t('loadFieldsDone').replace('{a}', added).replace('{h}', areas).replace('{s}', sown)
        + (keptManual ? ' ' + t('loadFieldsKeptManual').replace('{n}', keptManual) : ''));
    lines.push(t('loadFieldsOwnedHint'));
    if (noPf) lines.push(t('loadFieldsNoPfArea'));
    return lines.join('\n');
}

const loadFieldsBtn = document.getElementById('load-fields-btn');
if (loadFieldsBtn) loadFieldsBtn.addEventListener('click', () => loadFieldsFromGame());

// Lease (dzierżawa) from an edit card: { since, seasons, then } or null.
// "since" is the season it was first marked leased — kept across edits.
function readLeaseInputs(row, farm) {
    const on = row.querySelector('.field-lease');
    if (!on || !on.checked) return null;
    let prev = null;
    try { prev = JSON.parse(row.dataset.extra || '{}').lease || null; } catch (e) { /* none */ }
    return leaseFromValues(prev, farm, row.querySelector('.field-lease-seasons').value, row.querySelector('.field-lease-then').value);
}

function leaseFromValues(prev, farm, seasonsValue, thenValue) {
    const seasons = parseInt(seasonsValue, 10);
    const out = {
        since: prev && prev.since ? prev.since : (farm.currentSeason || 1),
        seasons: seasons > 0 ? seasons : null,
        then: thenValue === 'buy' ? 'buy' : 'return'
    };
    // A lease read from Field Leasing keeps the game's numbers (next sync refreshes them).
    if (prev && prev.source === 'game') ['source', 'months', 'minMonths', 'monthlyFee'].forEach(k => { out[k] = prev[k]; });
    return out;
}

// Field Leasing (FS25_FieldLeasing): <savegame>/fieldLeasingAgreements.xml
//   <fieldLeasingAgreements priceMultiplier="%" minDuration="months">
//     <fieldLeaseAgreement farmlandId farmId price duration="months so far"/>
// Monthly fee = price × priceMultiplier / 100 / 12 (FieldLeasingManager:
// getPriceMultiplier); the lease can't be ended before minDuration months.
// -> { minMonths, byFarmland: { id: { months, monthlyFee } } } for SAVE_FARM_ID.
function parseFieldLeasing(xml) {
    const root = (xml.match(/<fieldLeasingAgreements\b[^>]*>/) || [''])[0];
    const num = (tag, name) => parseFloat((tag.match(new RegExp('\\s' + name + '="([^"]*)"')) || [])[1]);
    const mult = num(root, 'priceMultiplier');
    const out = { minMonths: num(root, 'minDuration') || 12, byFarmland: {} };
    for (const m of xml.matchAll(/<fieldLeaseAgreement\s[^>]*>/g)) {
        if (String(num(m[0], 'farmId')) !== SAVE_FARM_ID) continue;
        const id = String(num(m[0], 'farmlandId'));
        out.byFarmland[id] = {
            months: num(m[0], 'duration') || 0,
            monthlyFee: (num(m[0], 'price') || 0) * ((isNaN(mult) ? 1 : mult) / 100) / 12
        };
    }
    return out;
}

// Marks planner fields whose plots are leased in the game (any of the plots
// of a joined number like "12-13"); a lease that came from the game and ended
// there is cleared. Leases you typed in yourself stay. Returns true if changed.
function syncLeasesFromSave(farm) {
    if (!farm.saveGamePath || !modEnabled('fieldLeasing')) return false;
    let leasing;
    try {
        leasing = parseFieldLeasing(fs.readFileSync(path.join(path.dirname(farm.saveGamePath), 'fieldLeasingAgreements.xml'), 'utf-8'));
    } catch (e) {
        return false;
    }
    let changed = false;
    (farm.fields || []).forEach(field => {
        const ids = String(field.number || '').split(/[^0-9]+/).filter(Boolean).map(s => String(parseInt(s, 10)));
        const leased = ids.map(id => leasing.byFarmland[id]).filter(Boolean);
        const prev = field.lease || null;
        let next = prev;
        if (leased.length) {
            next = {
                since: prev && prev.since ? prev.since : (farm.currentSeason || 1),
                seasons: prev ? prev.seasons || null : null,
                then: prev ? prev.then || 'return' : 'return',
                source: 'game',
                months: Math.max(...leased.map(l => l.months)),
                minMonths: leasing.minMonths,
                monthlyFee: Math.round(leased.reduce((s, l) => s + l.monthlyFee, 0))
            };
        } else if (prev && prev.source === 'game') {
            next = null;
        }
        if (JSON.stringify(next) !== JSON.stringify(prev)) { field.lease = next; changed = true; }
    });
    return changed;
}

// Table badge: "Lease 2/5" — season of the lease out of its length; red with
// what to do (buy / give back) once the term is reached.
function leaseBadgeHtml(field, seasonNum) {
    const lease = field.lease;
    if (!lease) return '';
    if (lease.source === 'game') {
        const months = parseInt(lease.months, 10) || 0;
        const min = parseInt(lease.minMonths, 10) || 0;
        const left = Math.max(0, min - months);
        const fee = finMoney(parseFloat(lease.monthlyFee) || 0);
        const title = t('leaseGameHint').replace('{fee}', fee) + ' ' + (left ? t('leaseGameMinLeft').replace('{n}', left) : t('leaseGameCanEnd'));
        return `<span class="lease-caption${left ? '' : ' is-free'}" title="${escapeHtml(title)}">${t('leaseGameBadge').replace('{n}', months).replace('{s}', Math.floor(months / 12) + 1)}</span>`;
    }
    const n = Math.max(1, seasonNum - (lease.since || seasonNum) + 1);
    const over = lease.seasons && n >= lease.seasons;
    const text = lease.seasons ? t('leaseBadge').replace('{n}', n).replace('{m}', lease.seasons) : t('leaseBadgeOpen').replace('{n}', n);
    const title = over ? t(lease.then === 'buy' ? 'leaseEndBuy' : 'leaseEndReturn') : t('leaseBadgeHint').replace('{s}', lease.since || seasonNum);
    return `<span class="lease-caption${over ? ' is-over' : ''}" title="${title}">${text}</span>`;
}

// Reads the edit-mode table back into field objects. Rows that have data but
// no field number come back in missingNumber (their number inputs) instead of
// being silently dropped.
function collectEditedFields(farm) {
    const fields = [];
    const fieldSizes = { ...(farm.fieldSizes || {}) };
    const missingNumber = [];

    fieldsBody.querySelectorAll('tr').forEach(row => {
        const numInput = row.querySelector('.field-number');
        if (!numInput) return;
        if (!numInput.value.trim()) {
            // A row with something filled in but no field number would be
            // dropped on save — report it instead of losing it silently.
            const cropSel = row.querySelector('.field-crop');
            const areaInput = row.querySelector('.field-area');
            if ((cropSel && cropSel.value) || (areaInput && areaInput.value.trim())) missingNumber.push(numInput);
            return;
        }
        let rawArea = row.querySelector('.field-area').value || "0";
        const parsedArea = parseDecimal(rawArea);
        rawArea = isNaN(parsedArea) ? '0' : String(parsedArea);
        // An area typed by hand overrides the one from the game.
        const areaInput = row.querySelector('.field-area');
        const areaEdited = areaInput && areaInput.dataset.orig !== undefined && areaInput.value !== areaInput.dataset.orig;

        // State, tillage and lime come back as the card got them (or as the
        // bulk bar set them). A limed field keeps the season and pH it was
        // limed at: saving doesn't restart the clock. data-lime-ph was stamped
        // from resolveLimePh() at render time, so it's right even for a field
        // that predates the pH model.
        const stateValue = row.dataset.state === 'Planted' ? 'Planted' : 'To Plant';
        const tillage = row.dataset.tillage === 'plowed' || row.dataset.tillage === 'noTill' ? row.dataset.tillage : null;
        let limeAppliedSeason = null;
        let limePh = null;
        if (row.dataset.limePh) {
            const original = row.dataset.limeSeason ? parseInt(row.dataset.limeSeason) : null;
            const isFresh = original === null || isNaN(original);
            limeAppliedSeason = isFresh ? (farm.currentSeason || 1) : original;
            const originalPh = parseFloat(row.dataset.limePh);
            limePh = isFresh || isNaN(originalPh) ? LIME_PH_IDEAL : originalPh;
        }

        const catchCropSelect = row.querySelector('.field-catch-crop');
        const catchCrop = catchCropSelect ? catchCropSelect.value : '';

        fields.push({
            number: numInput.value,
            area: rawArea,
            crop: row.querySelector('.field-crop').value,
            sowingMonth: row.querySelector('.field-sow').value,
            catchCrop: catchCrop,
            catchSowingMonth: catchCrop ? row.querySelector('.field-catch-sow').value : '',
            state: stateValue,
            tillage: tillage,
            limeAppliedSeason: limeAppliedSeason,
            limePh: limePh,
            // Manure/fertilizer toggles moved to the per-field fertilization
            // plan; the edit card no longer shows them, so just carry
            // through whatever was already on the field when edit mode
            // opened (stamped onto the row as data attributes).
            cuts: (() => { try { return JSON.parse(row.dataset.cuts || '[]'); } catch { return []; } })(),
            manure: row.dataset.manure === '1',
            fertilizer: row.dataset.fertilizer === '1',
            ...(() => { try { return JSON.parse(row.dataset.extra || '{}'); } catch { return {}; } })(),
            ...(areaEdited ? { areaSource: 'manual' } : {}),
            lease: readLeaseInputs(row, farm)
        });
        const added = fields[fields.length - 1];
        if (!added.id) added.id = newFieldId();

        const sizeInput = row.querySelector('.field-size-input');
        if (sizeInput && sizeInput.value) {
            const parsedSize = parseDecimal(sizeInput.value);
            if (!isNaN(parsedSize)) fieldSizes[numInput.value.trim()] = parsedSize;
        }
    });
    return { fields, fieldSizes, missingNumber };
}

// JSON of the edit table as it was right after entering edit mode — Cancel and
// leaving the planner only ask for confirmation when the table differs from it.
let editSnapshot = null;

function editTableSnapshot(farm) {
    const { fields, fieldSizes } = collectEditedFields(farm);
    return JSON.stringify({ fields, fieldSizes });
}

function setEditModeUi(on) {
    isEditMode = on;
    if (editSeasonBtn) editSeasonBtn.title = on ? '' : t('editFieldsHint');
    if (on) hideUndoToast();
    if (editSeasonBtn) {
        const label = editSeasonBtn.querySelector('.edit-main-label');
        const icon = editSeasonBtn.querySelector('i');
        if (label) {
            label.dataset.i18n = on ? 'saveChanges' : 'edit';
            label.textContent = t(label.dataset.i18n);
        }
        if (icon) icon.className = 'fa-solid ' + (on ? 'fa-check' : 'fa-pen');
        editSeasonBtn.classList.toggle('is-saving', on);
    }
    const cancelBtn = document.getElementById('cancel-edit-btn');
    if (cancelBtn) cancelBtn.hidden = !on;
    const loadBtn = document.getElementById('load-fields-btn');
    if (loadBtn && on) loadBtn.hidden = true;
    // Starting a new season mid-edit would throw the edits away.
    if (newSeasonBtn) newSeasonBtn.style.display = on ? 'none' : '';
    const undoSeasonHead = document.getElementById('undo-season-header-btn');
    if (undoSeasonHead && on) undoSeasonHead.hidden = true;
    // Edit lists every field, so the search steps aside until it's done.
    const searchWrap = document.getElementById('fields-search-wrap');
    if (searchWrap) searchWrap.hidden = on;
    if (!on) editSnapshot = null;
    // Edit cards live in the table, whichever view was open.
    updateFieldsViewUi();
    // The Today panel stays out of the way while editing.
    if (typeof renderTodayPanel === 'function') renderTodayPanel();
    document.querySelectorAll('.season-nav-btn').forEach(b => {
        const reachable = b.id === 'prev-season-btn' ? viewedSeason > 1 : viewedSeason < ((getCurrentFarm() || {}).currentSeason || 1);
        b.disabled = on || !reachable;
        b.title = on ? t('seasonNavLocked') : '';
    });
}

// Leaves edit mode without saving. Asks first when something was changed.
// Resolves false if the user chose to keep editing.
// Closing the app with unsaved changes in Edit (the title bar's ×, Alt+F4):
// asked first, like leaving Edit any other way.
let editClosingApp = false;
window.addEventListener('beforeunload', e => {
    if (editClosingApp || !isEditMode) return;
    const farm = getCurrentFarm();
    if (!farm || editSnapshot === null || editTableSnapshot(farm) === editSnapshot) return;
    e.returnValue = false;
    setTimeout(async () => {
        if (!(await discardEditsIfConfirmed())) return;
        editClosingApp = true;
        ipcRenderer.send('window-close');
    }, 0);
});

async function discardEditsIfConfirmed() {
    if (!isEditMode) return true;
    const farm = getCurrentFarm();
    const dirty = farm && editSnapshot !== null && editTableSnapshot(farm) !== editSnapshot;
    if (dirty) {
        const ok = await showDialog({
            title: t('discardEditsTitle'),
            body: t('discardEditsBody'),
            confirmText: t('discardEditsConfirm'),
            cancelText: t('discardEditsKeep'),
            danger: true,
            icon: 'fa-triangle-exclamation'
        });
        if (!ok) return false;
    }
    setEditModeUi(false);
    renderSeasonView();
    return true;
}

if (editSeasonBtn) {
    editSeasonBtn.addEventListener('click', () => {
        if (!currentFarmId) return;

        const allFarms = getAllFarms();
        const idx = allFarms.findIndex(f => f.id === currentFarmId);
        if (idx === -1) return;
        const farm = allFarms[idx];

        const createBackup = (fieldsData, prefix) => writeFieldsBackup(farm, fieldsData, prefix);

        if (isEditMode) {
            // Leaving edit mode: save.

            const { fields: newFields, fieldSizes: newFieldSizes, missingNumber } = collectEditedFields(allFarms[idx]);
            fieldsBody.querySelectorAll('.field-number.is-invalid').forEach(el => el.classList.remove('is-invalid'));
            if (missingNumber.length) {
                missingNumber.forEach(el => el.classList.add('is-invalid'));
                missingNumber[0].focus();
                showNotice(t('missingFieldNumberTitle'), t('missingFieldNumberBody'), true);
                return;
            }

            // 1. Store the edited fields on the farm.
            migrateFieldKeys(allFarms[idx], allFarms[idx].fields || [], newFields);
            allFarms[idx].fields = newFields;
            allFarms[idx].fieldSizes = newFieldSizes;
            saveFarmData(allFarms[idx]);

            // 2. Back up the fields as they are after the edit.
            createBackup(newFields, "post-edit");

            setEditModeUi(false);
            renderSeasonView();

        } else {
            // Entering edit mode.

            // Back up the fields as they are now, so a botched edit can be undone
            // from the copy made just before it.
            createBackup(farm.fields || [], "pre-edit");

            renderEditTableWithDropdowns(farm.fields || []);
            setEditModeUi(true);
            editSnapshot = editTableSnapshot(farm);
        }
    });
}

const cancelEditBtn = document.getElementById('cancel-edit-btn');
if (cancelEditBtn) cancelEditBtn.addEventListener('click', () => { discardEditsIfConfirmed(); });
if (fieldsBody) fieldsBody.addEventListener('input', e => {
    if (e.target.classList && e.target.classList.contains('field-number')) e.target.classList.remove('is-invalid');
});

// --- The plan as a CSV file (for a spreadsheet or to print) ---------------
// The viewed season's fields by number. Polish and German spreadsheets read
// ';' with a decimal comma; English ones ',' with a point. A BOM keeps the
// letters right in Excel, and a cell that starts like a formula (= + - @)
// gets a ' so a field name can't run as one.
function fieldsCsv(farm, seasonNum) {
    const fields = loadSeasonFields(farm, seasonNum);
    const isCurrent = seasonNum >= ((farm && farm.currentSeason) || 1);
    const sep = currentLang === 'en' ? ',' : ';';
    const num = v => {
        const n = parseFloat(v);
        if (isNaN(n)) return '';
        const s = n.toFixed(2);
        return sep === ';' ? s.replace('.', ',') : s;
    };
    const cell = v => {
        let s = String(v == null ? '' : v);
        if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
        return /["\r\n]/.test(s) || s.includes(sep) ? '"' + s.replace(/"/g, '""') + '"' : s;
    };
    const order = f => { const n = parseInt(f.field.number, 10); return isNaN(n) ? Infinity : n; };
    const rows = fields.map((field, idx) => ({ field, idx }))
        .sort((a, b) => order(a) - order(b) || String(a.field.number || '').localeCompare(String(b.field.number || '')));
    const head = [t('thFieldNo'), t('fieldName'), t('thFieldHa'), t('thCrop'), t('thSowingMth'), t('thState'), t('thPlanNext'), t('thCatchCrop'), t('csvCatchSowing')];
    const lines = [head.map(cell).join(sep)];
    rows.forEach(({ field, idx }) => {
        let job = '';
        if (isCurrent && field.crop && !isCutCrop(field.crop)) {
            const { next } = nextWorkStep(field, idx, farm);
            if (next) job = workStepLabel(field, next);
        }
        lines.push([
            (field.number || '').toString().trim(),
            fieldNameOf(farm, field.number),
            num(field.area),
            field.crop ? translateCropName(field.crop) : '',
            field.crop && field.sowingMonth ? translateMonth(field.sowingMonth) : '',
            field.crop ? t(field.state === 'Planted' ? 'planted' : 'toPlant') : '',
            job,
            field.catchCrop ? translateCropName(field.catchCrop) : '',
            field.catchCrop && field.catchSowingMonth ? translateMonth(field.catchSowingMonth) : ''
        ].map(cell).join(sep));
    });
    return '\uFEFF' + lines.join('\r\n') + '\r\n';
}

async function exportFieldsCsv() {
    const farm = getCurrentFarm();
    if (!farm) return;
    const season = viewedSeason || farm.currentSeason || 1;
    const safeName = (farm.name || 'farm').replace(/[/\\?%*:|"<>]/g, '-');
    const result = await ipcRenderer.invoke('show-save-dialog', {
        title: t('exportCsv'),
        defaultPath: `${safeName} - ${t('season')} ${season}.csv`,
        filters: [{ name: 'CSV', extensions: ['csv'] }]
    });
    if (result.canceled || !result.filePath) return;
    try {
        fs.writeFileSync(result.filePath, fieldsCsv(farm, season), 'utf-8');
        showAutoSyncToast(t('exportCsvDone').replace('{file}', path.basename(result.filePath)), 4000);
    } catch (err) {
        console.warn('CSV export failed', err);
        showNotice(t('noticeErrorTitle'), t('exportCsvError'), true);
    }
}

const exportCsvBtn = document.getElementById('export-csv-btn');
if (exportCsvBtn) exportCsvBtn.addEventListener('click', () => exportFieldsCsv());
