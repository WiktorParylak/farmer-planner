// Grassland window and the small grassland bits of the plan (state badge,
// field view line, farm settings). The logic is in grassland.js; loaded after
// fields-table.js.

let grassFieldIdx = null;

// "2/3 cuts" for the state column, with "Cut now" when a cut is due this month.
function grassBadgeHtml(farm, field, idx, isPastSeason, month) {
    const schedule = grassFieldSchedule(farm, field, isPastSeason ? null : undefined);
    const done = schedule.filter(c => c.done).length;
    const text = schedule.length ? t('grassBadge').replace('{done}', done).replace('{n}', schedule.length) : t('grassBadgeNone');
    const cls = `badge badge--cuts${schedule.length && done === schedule.length ? ' is-complete' : ''}`;
    const title = escapeHtml(t('grassOpenHint'));
    const badge = `<span class="${cls}"><i class="fa-solid fa-scissors" aria-hidden="true"></i> ${escapeHtml(text)}</span>`;
    if (isPastSeason) return `<span title="${title}">${badge}</span>`;
    const due = grassCutDue(farm, field, month, schedule)
        ? `<button type="button" class="grass-open" data-idx="${idx}" title="${title}"><span class="badge badge--job">${escapeHtml(t('grassCutDueNow'))}</span></button>` : '';
    return `<div class="state-pills"><button type="button" class="grass-open" data-idx="${idx}" title="${title}">${badge}</button>${due}</div>`;
}

// One line for the field view: cuts made of planned, and what they go to.
function grassSummaryText(farm, field) {
    const g = fieldGrass(farm, field);
    const schedule = grassFieldSchedule(farm, field);
    const done = schedule.filter(c => c.done).length;
    return t('grassSummary').replace('{done}', done).replace('{n}', schedule.length).replace('{use}', t('grassUse_' + (g ? g.use : 'hay')));
}

// Month names come in capitals for headers; in a sentence Polish writes them in lower case.
function grassMonthWord(m) {
    const w = translateMonth(m).toLowerCase();
    return currentLang === 'pl' ? w : w.charAt(0).toUpperCase() + w.slice(1);
}

function grassLitres(l) {
    return Math.round(l).toLocaleString(FIN_LOCALE()) + ' l';
}

function renderGrassModal() {
    const farm = getCurrentFarm();
    const field = farm && (farm.fields || [])[grassFieldIdx];
    const body = document.getElementById('grass-body');
    if (!body) return;
    if (!field || !isCutCrop(field.crop)) { body.innerHTML = ''; return; }
    const g = fieldGrass(farm, field);
    const month = getFarmCurrentMonth(farm);
    const schedule = grassFieldSchedule(farm, field);
    const label = [(field.number || '').toString().trim(), translateCropName(field.crop)].filter(Boolean).join(' · ');
    document.getElementById('grass-title').textContent = t('grassTitle').replace('{field}', label);
    document.getElementById('grass-intro').textContent = t('grassIntro');

    // How the meadow stands in the game right now (Farmer Planner Link).
    const meadow = meadowLiveText(meadowLiveState(field, todayLiveFieldsById(farm)));
    const liveEl = document.getElementById('grass-live');
    liveEl.hidden = !meadow;
    liveEl.innerHTML = meadow ? `<span class="live-link-dot" aria-hidden="true"></span> ${escapeHtml(meadow)}` : '';

    // Age and ploughing up.
    const season = farm.currentSeason || 1;
    const age = grasslandSeasonCount(field, loadSeasonHistory(farm, season), season);
    const limit = grasslandSeasonLimit(farm);
    const perennial = isPerennialCrop(field.crop);
    let html = `<section class="grass-section grass-head">
        <div class="grass-age${perennial && age >= limit && !g.plough ? ' is-over' : ''}">
            <b>${escapeHtml(t('grassAgeOf').replace('{n}', age).replace('{max}', limit))}</b>
            ${perennial && age >= limit && !g.plough ? `<small>${escapeHtml(t('grassAgeOver'))}</small>` : ''}
            ${perennial ? '' : `<small>${escapeHtml(t('grassAnnual'))}</small>`}
        </div>
        ${perennial ? `<button type="button" class="cg-toggle grass-plough" aria-pressed="${!!g.plough}">
            <span class="cg-switch" aria-hidden="true"></span>
            <span class="cg-toggle-text"><b>${escapeHtml(t('grassPlough'))}</b><small>${escapeHtml(t('grassPloughHint'))}</small></span>
        </button>` : ''}
    </section>`;

    // What the cuts go to.
    html += `<section class="grass-section">
        <div class="hub-panel-subtitle">${escapeHtml(t('grassUseTitle'))}</div>
        <div class="cg-chips" role="group" aria-label="${escapeHtml(t('grassUseTitle'))}">${GRASS_USES.map(u => `<button type="button" class="cg-chip grass-use" data-use="${u}" aria-pressed="${g.use === u}">${escapeHtml(t('grassUse_' + u))}</button>`).join('')}</div>
    </section>`;

    // The season at a glance: twelve months from where its cuts count from.
    const startIdx = Math.max(0, ALL_MONTHS.indexOf(String(g.start || '').toUpperCase()));
    const months = ALL_MONTHS.slice(startIdx).concat(ALL_MONTHS.slice(0, startIdx));
    const byMonth = {};
    schedule.forEach(c => { (byMonth[c.month] = byMonth[c.month] || []).push(c); });
    html += `<section class="grass-section">
        <div class="hub-panel-subtitle">${escapeHtml(t('grassMonthsTitle'))}</div>
        <ol class="grass-months">${months.map(m => {
            const cuts = byMonth[m] || [];
            const state = cuts.some(c => c.done) ? 'is-done' : cuts.length ? 'is-planned' : '';
            const tip = cuts.map(c => `${t('grassCutN').replace('{n}', c.n)} · ${t(c.done ? 'grassStatusDone' : 'grassStatusPlanned')}`).join(', ');
            return `<li class="grass-month ${state}${m === month ? ' is-now' : ''}"${tip ? ` data-fp-tip="${escapeHtml(tip)}"` : ''}>
                <span class="grass-month-name">${escapeHtml(translateMonth(m).slice(0, 3))}</span>
                <span class="grass-month-mark" aria-hidden="true">${cuts.length ? '<i class="fa-solid fa-scissors"></i>' : ''}</span>
                ${cuts.length ? `<span class="grass-month-sr">${escapeHtml(tip)}</span>` : ''}
            </li>`;
        }).join('')}</ol>
    </section>`;

    // The cuts, one row each.
    const next = schedule.find(c => !c.done);
    const need = grassPrepNeeded(farm, field, grassFieldIdx);
    const perCut = fieldExpectedYield(field, grassFieldIdx, field.crop, getSupplyRates(), farm).litres;
    const fromGame = escapeHtml(t('grassFromGameHint'));
    html += `<section class="grass-section">
        <div class="hub-panel-subtitle">${escapeHtml(t('grassCutsTitle'))}</div>
        <ul class="grass-cuts">`;
    schedule.forEach(c => {
        const status = c.done
            ? (c.from === 'game' ? `<span class="grass-status is-game" title="${fromGame}"><i class="fa-solid fa-gamepad" aria-hidden="true"></i> ${escapeHtml(t('grassFromGame'))}</span>` : `<span class="grass-status is-done">${escapeHtml(t('grassStatusDone'))}</span>`)
            : `<span class="grass-status${c.month === month ? ' is-now' : ''}">${escapeHtml(t(c.month === month ? 'grassStatusNow' : 'grassStatusPlanned'))}</span>`;
        const useLabel = t('grassUseOf').replace('{n}', c.n);
        const use = `<select class="feed-input grass-cut-use" data-n="${c.n}" data-done="${c.done ? 1 : 0}" aria-label="${escapeHtml(useLabel)}">${GRASS_USES.map(u => `<option value="${u}" ${c.use === u ? 'selected' : ''}>${escapeHtml(t('grassUse_' + u))}</option>`).join('')}</select>`;
        const prep = c === next ? ['fert', 'lime', 'roll'].filter(k => need[k] || c.prep[k]).map(k =>
            `<button type="button" class="grass-prep" data-key="${k}" aria-pressed="${!!c.prep[k]}"><span class="cg-check" aria-hidden="true"><i class="fa-solid fa-check"></i></span> ${escapeHtml(t('grassPrep_' + k))}</button>`).join('') : '';
        const removeLabel = escapeHtml(t('grassRemove').replace('{n}', c.n));
        const action = c.done
            ? `<button type="button" class="grass-undo" data-n="${c.n}" title="${escapeHtml(t('grassUndo'))}" aria-label="${escapeHtml(t('grassUndo'))}"><i class="fa-solid fa-rotate-left" aria-hidden="true"></i></button>`
            : `<span class="grass-cut-actions">${c === next ? `<button type="button" class="settings-btn grass-mark" data-month="${c.month}">${escapeHtml(t('grassMarkDone'))}</button>` : ''}<button type="button" class="grass-undo grass-remove" data-month="${c.month}" title="${removeLabel}" aria-label="${removeLabel}"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button></span>`;
        html += `<li class="grass-cut${c.done ? ' is-done' : ''}">
            <div class="grass-cut-head"><b>${escapeHtml(t('grassCutN').replace('{n}', c.n))}</b> <span>${escapeHtml(grassMonthWord(c.month))}</span> ${status}</div>
            <div class="grass-cut-row">${use}${perCut > 0 ? `<span class="grass-cut-yield">≈ ${grassLitres(perCut)}</span>` : ''}${action}</div>
            ${prep ? `<div class="grass-cut-prep"><span>${escapeHtml(t('grassPrepTitle'))}</span>${prep}</div>` : ''}
        </li>`;
    });
    if (!schedule.length) html += `<li class="grass-cut is-empty">${escapeHtml(t('grassNoCuts'))}</li>`;
    // A cut can be planned after the last one made, from this month on.
    const lastDone = schedule.filter(c => c.done).pop();
    const lastIdx = lastDone ? months.indexOf(lastDone.month) : -1;
    const nowIdx = months.indexOf(month);
    const canPlan = m => { const i = months.indexOf(m); return i > lastIdx && i >= nowIdx && !schedule.some(c => !c.done && c.month === m); };
    const own = (g.skip && g.skip.length) || (g.extra && g.extra.length);
    html += `</ul>
        <div class="grass-add">
            <label>${escapeHtml(t('grassAddIn'))} <select class="feed-input grass-add-month">${months.map(m => `<option value="${m}" data-plan="${canPlan(m) ? 1 : 0}" ${m === month ? 'selected' : ''}>${escapeHtml(translateMonth(m))}</option>`).join('')}</select></label>
            <button type="button" class="settings-btn grass-add-btn" data-kind="made"><i class="fa-solid fa-check" aria-hidden="true"></i> ${escapeHtml(t('grassAddMadeBtn'))}</button>
            <button type="button" class="settings-btn grass-add-btn" data-kind="planned" ${canPlan(month) ? '' : 'disabled'} title="${escapeHtml(t('grassAddPlannedHint'))}"><i class="fa-solid fa-plus" aria-hidden="true"></i> ${escapeHtml(t('grassAddPlannedBtn'))}</button>
            ${own ? `<button type="button" class="settings-btn grass-reset">${escapeHtml(t('grassResetPlan'))}</button>` : ''}
        </div>
    </section>`;

    // What the season gives.
    const y = grassCore.grassYield(schedule, perCut);
    const parts = FEED_ROUGHAGE.filter(c => y[c] > 0).map(c => `${grassLitres(y[c])} ${feedCategoryLabel(c)}`);
    if (y.sale > 0) parts.push(`${grassLitres(y.sale)} ${t('grassUse_sale')}`);
    if (parts.length) html += `<p class="grass-total">${escapeHtml(t('grassTotal').replace('{list}', parts.join(' · ')))}</p>`;
    body.innerHTML = html;
}

// Changes the open field and saves; fn(farm, field).
function updateGrassField(fn) {
    const farm = getAllFarms().find(f => f.id === currentFarmId);
    const field = farm && (farm.fields || [])[grassFieldIdx];
    if (!field || !isCutCrop(field.crop)) return;
    fn(farm, field);
    saveFarmData(farm);
    rerenderKeepingFocus(renderGrassModal, document.getElementById('grass-body'));
}

window.openGrassModal = function (idx) {
    grassFieldIdx = idx;
    renderGrassModal();
    openModal(document.getElementById('grass-modal'));
};

(function wireGrassModal() {
    const modal = document.getElementById('grass-modal');
    const body = document.getElementById('grass-body');
    if (!modal || !body) return;
    const close = () => { closeModal(modal); grassFieldIdx = null; renderSeasonView(); };
    document.getElementById('grass-close').addEventListener('click', close);
    modal.addEventListener('click', e => { if (e.target === modal) close(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && modal.style.display === 'flex') close(); });
    body.addEventListener('click', e => {
        const plough = e.target.closest('.grass-plough');
        if (plough) { updateGrassField((farm, f) => { const g = ownFieldGrass(farm, f); g.plough = !g.plough; }); return; }
        const use = e.target.closest('.grass-use');
        if (use) { updateGrassField((farm, f) => { ownFieldGrass(farm, f).use = use.dataset.use; }); return; }
        const prep = e.target.closest('.grass-prep');
        if (prep) { updateGrassField((farm, f) => { grassSetPrep(farm, f, prep.dataset.key, prep.getAttribute('aria-pressed') !== 'true'); }); return; }
        const mark = e.target.closest('.grass-mark');
        if (mark) {
            // Cut now, or in its month when the game's month isn't known.
            updateGrassField((farm, f) => { grassRecordCut(farm, f, getFarmCurrentMonth(farm) || mark.dataset.month, 'user'); });
            return;
        }
        const remove = e.target.closest('.grass-remove');
        if (remove) {
            updateGrassField((farm, f) => { grassCore.grassSetPlanned(grasslandInfo(f.crop), ownFieldGrass(farm, f), remove.dataset.month, false); });
            return;
        }
        if (e.target.closest('.grass-reset')) {
            updateGrassField((farm, f) => { const g = ownFieldGrass(farm, f); g.skip = []; g.extra = []; });
            return;
        }
        const undo = e.target.closest('.grass-undo');
        if (undo) {
            updateGrassField((farm, f) => {
                const g = ownFieldGrass(farm, f);
                const made = grassCore.grassScheduleFrom(grasslandInfo(f.crop), g, null).filter(c => c.done);
                const cut = made[parseInt(undo.dataset.n, 10) - 1];
                const i = cut ? g.cuts.findIndex(c => String(c.month).toUpperCase() === cut.month) : -1;
                if (i >= 0) g.cuts.splice(i, 1);
            });
            return;
        }
        const add = e.target.closest('.grass-add-btn');
        if (add) {
            const sel = body.querySelector('.grass-add-month');
            if (!sel || !sel.value) return;
            if (add.dataset.kind === 'planned') {
                updateGrassField((farm, f) => { grassCore.grassSetPlanned(grasslandInfo(f.crop), ownFieldGrass(farm, f), sel.value, true); });
            } else {
                updateGrassField((farm, f) => { grassRecordCut(farm, f, sel.value, 'user'); });
            }
        }
    });
    body.addEventListener('change', e => {
        const month = e.target.closest('.grass-add-month');
        if (month) {
            const opt = month.selectedOptions[0];
            const plan = body.querySelector('.grass-add-btn[data-kind="planned"]');
            if (plan) plan.disabled = !opt || opt.dataset.plan !== '1';
            return;
        }
        const sel = e.target.closest('.grass-cut-use');
        if (!sel) return;
        const n = parseInt(sel.dataset.n, 10);
        updateGrassField((farm, f) => {
            const g = ownFieldGrass(farm, f);
            if (sel.dataset.done === '1') {
                const made = grassCore.grassScheduleFrom(grasslandInfo(f.crop), g, null).filter(c => c.done);
                const cut = made[n - 1];
                const stored = cut && g.cuts.find(c => String(c.month).toUpperCase() === cut.month);
                if (stored) stored.use = sel.value;
            } else {
                g.useByCut = { ...g.useByCut, [n]: sel.value };
                if (sel.value === g.use) delete g.useByCut[n];
            }
        });
    });
    // The grassland window from the feed planner and elsewhere outside the plan table.
    document.addEventListener('click', e => {
        const btn = e.target.closest('.grass-open');
        if (!btn || isEditMode || btn.closest('#fields-body')) return;
        openGrassModal(parseInt(btn.dataset.idx, 10));
    });
})();

// --- Farm settings: which crops are grassland ----------------------------------
// One chip per crop of the farm; pressed = grassland. The farm keeps only what
// differs from what the game and the crop files say (farm.grasslandOverrides).
function renderGrasslandCropChips() {
    const box = document.getElementById('grassland-crops');
    if (!box) return;
    box.innerHTML = AVAILABLE_CROPS.map(crop => {
        const on = isCutCrop(crop);
        const own = typeof GRASSLAND_OVERRIDES[cropOrderKey(crop)] === 'boolean';
        const tip = t(own ? 'grasslandCropOwn' : 'grasslandCropAuto');
        return `<button type="button" class="cg-chip grassland-crop" data-crop="${escapeHtml(crop)}" aria-pressed="${on}" data-fp-tip="${escapeHtml(tip)}">${fillIconHtml(crop)}${escapeHtml(translateCropName(crop))}${own ? ' <small>' + escapeHtml(t('grasslandCropOwnShort')) + '</small>' : ''}</button>`;
    }).join('');
}

// The chips as farm.grasslandOverrides, or null when the list isn't there.
function grasslandCropChipOverrides() {
    const box = document.getElementById('grassland-crops');
    if (!box || !box.children.length) return null;
    const out = {};
    box.querySelectorAll('.grassland-crop').forEach(chip => {
        const on = chip.getAttribute('aria-pressed') === 'true';
        if (on !== grasslandInfo(chip.dataset.crop, true).grass) out[cropOrderKey(chip.dataset.crop)] = on;
    });
    return out;
}

(function wireGrasslandCropChips() {
    const box = document.getElementById('grassland-crops');
    if (!box) return;
    box.addEventListener('click', e => {
        const chip = e.target.closest('.grassland-crop');
        if (!chip) return;
        chip.setAttribute('aria-pressed', chip.getAttribute('aria-pressed') === 'true' ? 'false' : 'true');
        // Settings save as they change (renderer.js).
        applyFarmSettings(chip);
        renderGrasslandCropChips();
        const again = box.querySelector(`.grassland-crop[data-crop="${CSS.escape(chip.dataset.crop)}"]`);
        if (again) again.focus();
    });
})();
