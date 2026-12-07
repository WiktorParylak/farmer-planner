// Editing the plan on the timeline (fields-timeline.js draws it). A crop still to
// be sown is dragged to another month or season, or clicked to change it in a
// small window by the bar; an empty spot on a field's track (or its + button)
// adds a crop. Every change goes through timelineApplyEdit: one save, one undo
// step, even when the crop goes on several fields.
//
// This season's crop is the field's own (crop, sowingMonth, catch crop); the
// seasons after it are the field's plan (nextCrop, planAhead, see rotation.js),
// where a crop set here is marked manual and wins over the field's cycle.

let timelineDrag = null;        // the bar being dragged
let timelinePop = null;         // the open edit window: { idx, step, ... }
let timelineRenderWaiting = false;
let timelineSuppressClick = false;

// While dragging or editing, a sync redrawing the plan waits until it's over.
function timelineEditBusy() {
    return !!(timelineDrag || timelinePop);
}

function timelineEditDone() {
    if (!timelineRenderWaiting) return;
    timelineRenderWaiting = false;
    renderSeasonView();
}

// What a field looks like on the timeline now: its bars and what decides where a crop may go.
function timelineFieldCtx(farm, idx) {
    const field = farm && farm.fields[idx];
    if (!field || field.finishedMonth) return null;
    const currentMonth = farm.month ? farm.month.toUpperCase() : '';
    const nowPos = timelineMonthPos(currentMonth);
    const months = (timelineAheadYears() + 1) * 12;
    const bars = timelinePlanBars(farm, field, months, nowPos, currentMonth, false);
    return { farm, field, idx, months, nowPos, currentMonth, bars, hasCycle: !!fieldRotationInfo(farm, field), planted: field.state === 'Planted' };
}

function timelineCurrentFarm() {
    return getAllFarms().find(f => f.id === currentFarmId);
}

// A placement for this field: where `crop` sown in `month` of season index `season` goes.
function timelinePlaceFor(ctx, crop, month, season, moving) {
    return timelinePlaceCrop(ctx.bars, { crop, month, season, moving, nowPos: Math.max(ctx.nowPos, 0), hasCycle: ctx.hasCycle, planted: ctx.planted });
}

function timelineReasonText(place) {
    if (!place || place.ok) return '';
    return t(place.reason)
        .replace('{crop}', translateCropName(place.reasonCrop || ''))
        .replace('{month}', place.reasonMonth ? timelineMonthName(place.reasonMonth) : '');
}

// What the placement does, in a few words: where it lands, what it replaces, fallow years.
function timelinePlaceText(place, month, season, farm) {
    if (!place.ok) return timelineReasonText(place);
    const parts = [t('timelineLandsIn').replace('{season}', (farm.currentSeason || 1) + season).replace('{month}', timelineMonthName(month))];
    if (place.replaces) parts.push(t('timelineReplaces').replace('{crop}', translateCropName(place.replaces)));
    if (place.fallows) parts.push(t('timelineFallowYears').replace('{n}', place.fallows));
    if (place.pushes) parts.push(t('timelinePushes').replace('{crop}', translateCropName(place.pushes)));
    if (place.empties) parts.push(t('timelineLeavesEmpty'));
    return parts.join(' · ');
}

// ---------- saving ----------

// Puts `entry` ({ crop, sowingMonth, catchCrop, catchSowingMonth }) on one field where `place` says.
function timelinePutOnField(farm, field, place, entry, moving) {
    const hasCycle = !!fieldRotationInfo(farm, field);
    if (place.free) {
        timelinePutFree(farm, field, place, entry);
        return;
    }
    if (place.step === 0 && place.insertAfter == null) {
        field.crop = entry.crop;
        field.sowingMonth = entry.sowingMonth;
        field.catchCrop = entry.catchCrop || '';
        field.catchSowingMonth = entry.catchCrop ? entry.catchSowingMonth || '' : '';
        if (moving > 0) {
            const plan = fieldPlanEntries(farm, field);
            planClearStep(plan, moving, hasCycle, 'fallow');
            writeFieldPlanEntries(field, plan, hasCycle);
        }
        return;
    }
    const plan = fieldPlanEntries(farm, field);
    planPutCrop(plan, place, timelineEntry(entry), moving, hasCycle);
    writeFieldPlanEntries(field, plan, hasCycle);
}

// The field leaves its cycle: the crops the cycle has on the timeline now stay
// on the plan, as set by hand.
function timelineUnpinCycle(farm, idx) {
    const ctx = timelineFieldCtx(farm, idx);
    if (!ctx || !ctx.hasCycle) return false;
    const plan = fieldPlanEntries(farm, ctx.field);
    const last = Math.max(0, ...ctx.bars.filter(b => b.step > 0).map(b => b.step));
    rotationPlanSteps(farm, ctx.field, last).forEach(e => {
        if (plan[e.step]) return;
        const bar = ctx.bars.find(b => b.step === e.step && b.lane !== 1);
        const catchBar = ctx.bars.find(b => b.step === e.step && b.lane === 1);
        plan[e.step] = timelineEntry({ crop: e.crops[0] || '', sowingMonth: bar && !bar.fallow ? bar.sowingMonth : '',
            catchCrop: catchBar ? catchBar.crop : '', catchSowingMonth: catchBar ? catchBar.sowingMonth : '' });
    });
    delete ctx.field.rotation;
    writeFieldPlanEntries(ctx.field, plan, false);
    return true;
}

// A field without a cycle, from timelineFreePlace: this season's crop, then the
// plan rebuilt in order, the crops that stay keeping what they had.
function timelinePutFree(farm, field, place, entry) {
    const plan0 = fieldPlanEntries(farm, field);
    const own = { crop: field.crop || '', sowingMonth: field.sowingMonth || '', catchCrop: field.catchCrop || '', catchSowingMonth: field.catchSowingMonth || '', manual: true };
    const entryOf = c => {
        if (c.isNew) return timelineEntry({ ...entry, sowingMonth: c.month });
        if (c.step === 0) return { ...own };
        return { ...(plan0[c.step] || { crop: c.crop, sowingMonth: c.month, manual: true }) };
    };
    const cur = place.current;
    if (!cur || cur.step !== 0 || cur.isNew) {
        const e = cur ? entryOf(cur) : { crop: '', sowingMonth: '' };
        if (field.crop !== e.crop) field.state = 'To Plant';
        field.crop = e.crop;
        field.sowingMonth = e.sowingMonth;
        field.catchCrop = e.catchCrop || '';
        field.catchSowingMonth = e.catchCrop ? e.catchSowingMonth || '' : '';
    }
    const plan = [undefined, ...place.steps.map(c => (c.fallow ? { ...PLAN_FALLOW } : entryOf(c)))];
    writeFieldPlanEntries(field, plan, false);
}

function timelineEntry(e) {
    const out = { crop: e.crop, sowingMonth: e.sowingMonth, manual: true };
    if (e.catchCrop) { out.catchCrop = e.catchCrop; out.catchSowingMonth = e.catchSowingMonth || ''; }
    return out;
}

// One change to the farm's fields: one save (one undo step), then the plan again.
function timelineApplyEdit(change) {
    const farm = timelineCurrentFarm();
    if (!farm) return;
    const before = JSON.parse(JSON.stringify(farm.fields));
    if (change(farm) === false) return;
    // Each crop set by hand on a field changed here keeps the season it's in now.
    const planOf = f => JSON.stringify(f ? [f.crop, f.sowingMonth, f.nextCrop, f.planAhead] : null);
    farm.fields.forEach((f, i) => { if (planOf(f) !== planOf(before[i])) stampPlanSeasons(farm, f); });
    migrateFieldKeys(farm, before, farm.fields);
    saveFarmData(farm);
    timelineRenderWaiting = false;
    renderSeasonView();
}

// ---------- the edit window ----------

function timelineMonthChoices(crop) {
    return crop ? SEASON_MONTHS.filter(m => cropSownIn(crop, m)) : [];
}

function timelineMonthSelectHtml(crop, month) {
    const months = timelineMonthChoices(crop);
    if (!months.length) return `<option value="">${escapeHtml(t('selectPlaceholder'))}</option>`;
    return months.map(m => `<option value="${m}"${m === month ? ' selected' : ''}>${escapeHtml(timelineMonthName(m))}</option>`).join('');
}

// The bar's own entry: this season's crop from the field, the next ones from the
// plan or, where the plan has none, the cycle's step.
function timelineStepEntry(ctx, step) {
    if (step === 0) {
        const f = ctx.field;
        return { crop: f.crop || '', sowingMonth: f.sowingMonth || '', catchCrop: f.catchCrop || '', catchSowingMonth: f.catchSowingMonth || '' };
    }
    const bar = ctx.bars.find(b => b.step === step && b.lane !== 1);
    const catchBar = ctx.bars.find(b => b.step === step && b.lane === 1);
    const planned = fieldPlanEntries(ctx.farm, ctx.field)[step];
    return {
        crop: bar && !bar.fallow ? bar.crop : '',
        sowingMonth: bar && !bar.fallow ? bar.sowingMonth : '',
        catchCrop: catchBar ? catchBar.crop : '',
        catchSowingMonth: catchBar ? catchBar.sowingMonth : '',
        fallow: !!(bar && bar.fallow),
        planned: !!planned
    };
}

function timelineSeasonOf(ctx, step) {
    const bar = ctx.bars.find(b => b.step === step && b.lane !== 1);
    return bar ? Math.max(0, Math.floor(Math.max(bar.from, 0) / 12)) : 0;
}

// Opens the window for a bar (step) or for a new crop (step null, at season/month).
function openTimelinePop(idx, anchor, { step = null, season = 0, month = '' } = {}) {
    closeTimelinePop(false);
    const farm = timelineCurrentFarm();
    const ctx = timelineFieldCtx(farm, idx);
    if (!ctx) return;
    const entry = step === null ? { crop: '', sowingMonth: month, catchCrop: '', catchSowingMonth: '' } : timelineStepEntry(ctx, step);
    if (step !== null) season = timelineSeasonOf(ctx, step);
    timelinePop = { idx, step, anchor, crop: entry.crop, month: entry.sowingMonth || month, season, catchCrop: entry.catchCrop, catchMonth: entry.catchSowingMonth, others: new Set(), entry,
        clickedMonth: step === null ? month : '' };
    const pop = document.createElement('div');
    pop.id = 'timeline-pop';
    pop.className = 'timeline-pop';
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-labelledby', 'timeline-pop-title');
    pop.setAttribute('aria-modal', 'true');
    document.body.appendChild(pop);
    renderTimelinePop();
    timelinePositionPop(pop, anchor);
    const first = pop.querySelector('.sow-pick-chip, select');
    if (first) first.focus();
}

function timelinePositionPop(pop, anchor) {
    const r = anchor && anchor.isConnected ? anchor.getBoundingClientRect() : { left: 80, right: 80, top: 80, bottom: 80 };
    const w = pop.offsetWidth, h = pop.offsetHeight;
    const vw = window.innerWidth, vh = window.innerHeight;
    // Beside the bar, so its row and the rows around stay in view; below or
    // above it only when neither side has room.
    const besideTop = Math.min(Math.max(8, r.top - 12), vh - h - 8);
    let left, top;
    if (r.right + 8 + w <= vw - 8) { left = r.right + 8; top = besideTop; }
    else if (r.left - 8 - w >= 8) { left = r.left - 8 - w; top = besideTop; }
    else {
        left = Math.min(Math.max(8, r.left), vw - w - 8);
        top = r.bottom + 6;
        if (top + h > vh - 8) top = Math.max(8, r.top - h - 6);
    }
    pop.style.left = `${left}px`;
    pop.style.top = `${top}px`;
}

function renderTimelinePop() {
    const pop = document.getElementById('timeline-pop');
    const s = timelinePop;
    if (!pop || !s) return;
    const farm = timelineCurrentFarm();
    const ctx = timelineFieldCtx(farm, s.idx);
    if (!ctx) { closeTimelinePop(); return; }
    // A month the crop isn't sown in goes to its first one.
    const months = timelineMonthChoices(s.crop);
    if (s.crop && !months.includes(s.month)) s.month = months.includes(rotationDefaultSowMonth(s.crop)) ? rotationDefaultSowMonth(s.crop) : months[0] || '';
    const catchMonths = timelineMonthChoices(s.catchCrop);
    if (s.catchCrop && !catchMonths.includes(s.catchMonth)) s.catchMonth = catchMonths[0] || '';
    const place = s.crop && s.month ? timelinePlaceFor(ctx, s.crop, s.month, s.season, s.step) : null;
    const season0 = farm.currentSeason || 1;
    const seasons = Array.from({ length: timelineAheadYears() + 1 }, (_, i) => `<option value="${i}"${i === s.season ? ' selected' : ''}>${escapeHtml(`${t('season')} ${season0 + i}`)}</option>`).join('');
    const sel = (cls, label, options, disabled) => `<label class="timeline-pop-field"><span>${escapeHtml(label)}</span><select class="${cls}"${disabled ? ' disabled' : ''}>${options}</select></label>`;
    let msg = place ? timelinePlaceText(place, s.month, s.season, farm) : '';
    // Clicked on a month the crop isn't sown in: say where it went instead.
    if (s.crop && s.clickedMonth && s.month && s.month !== s.clickedMonth) {
        msg = t('timelineMonthMoved').replace('{crop}', translateCropName(s.crop)).replace('{month}', timelineMonthName(s.clickedMonth)) + (msg ? ' · ' + msg : '');
    }

    // The same crop on other fields: each checked on its own.
    const others = (farm.fields || []).map((f, i) => ({ f, i })).filter(o => o.i !== s.idx && String(o.f.number || '').trim() && !o.f.finishedMonth);
    const otherPlaces = new Map();
    if (place && place.ok) others.forEach(o => {
        const octx = timelineFieldCtx(farm, o.i);
        otherPlaces.set(o.i, octx ? timelinePlaceFor(octx, s.crop, s.month, s.season, null) : { ok: false, reason: 'timelineBadMonth' });
    });
    [...s.others].forEach(i => { if (!otherPlaces.get(i) || !otherPlaces.get(i).ok) s.others.delete(i); });
    // Each chip: the number and name, with the hectares where two fields share a number;
    // the tip says what grows there now and where the crop would go.
    const numberCount = {};
    (farm.fields || []).forEach(f => { const n = String(f.number || '').trim(); numberCount[n] = (numberCount[n] || 0) + 1; });
    const chips = others.map(o => {
        const p = otherPlaces.get(o.i);
        const ok = p && p.ok;
        const on = s.others.has(o.i);
        const num = String(o.f.number).trim();
        const name = fieldNameOf(farm, num);
        const ha = numberCount[num] > 1 ? `${(parseFloat(o.f.area) || 0).toFixed(2)} ha` : '';
        const now = o.f.crop ? `${t('thCrop')}: ${translateCropName(o.f.crop)}` : '';
        const tip = [`${t('thFieldNo')} ${num}${name ? ' · ' + name : ''}${ha ? ' · ' + ha : ''}`, now, ok ? timelinePlaceText(p, s.month, s.season, farm) : (p ? timelineReasonText(p) : '')].filter(Boolean).join('\n');
        const sub = [name, ha].filter(Boolean).join(' · ');
        return `<button type="button" class="timeline-pop-chip${on ? ' is-active' : ''}" data-other="${o.i}" aria-pressed="${on}"${ok ? '' : ' disabled'} title="${escapeHtml(tip)}">${on ? '<i class="fa-solid fa-check" aria-hidden="true"></i> ' : ''}<strong>${escapeHtml(num)}</strong>${sub ? `<span class="timeline-pop-chip-name">${escapeHtml(sub)}</span>` : ''}</button>`;
    }).join('');
    const fitting = [...otherPlaces.values()].filter(p => p.ok).length;

    const e = s.entry || {};
    // Left: taking the crop out (in rust) and back to the cycle; right: Cancel, Save.
    const remove = [];
    if (s.step !== null) {
        if (e.fallow) {
            if (!ctx.hasCycle) remove.push(`<button type="button" class="timeline-pop-link is-danger timeline-pop-clear" data-mode="collapse">${escapeHtml(t('timelineRemoveFallow'))}</button>`);
        } else if (e.crop) {
            remove.push(`<button type="button" class="timeline-pop-link is-danger timeline-pop-clear" data-mode="${s.step === 0 ? 'empty' : 'fallow'}">${escapeHtml(t(ctx.hasCycle && s.step > 0 ? 'timelineLeaveFallow' : 'timelineRemove'))}</button>`);
        }
        if (ctx.hasCycle && e.planned) remove.push(`<button type="button" class="timeline-pop-link timeline-pop-clear" data-mode="cycle">${escapeHtml(t('timelineBackToCycle'))}</button>`);
    }
    const name = fieldNameOf(farm, String(ctx.field.number || '').trim());

    pop.innerHTML = `<div class="timeline-pop-head">
            <span class="field-number-chip">${escapeHtml(String(ctx.field.number))}</span>
            <strong id="timeline-pop-title">${escapeHtml(s.step === null ? t('timelinePopAdd') : t('timelinePopEdit'))}</strong>
            ${name ? `<span class="timeline-pop-name">${escapeHtml(name)}</span>` : ''}
            <button type="button" class="timeline-pop-link timeline-pop-open"><i class="fa-solid fa-up-right-from-square" aria-hidden="true"></i> ${escapeHtml(t('timelineOpenField'))}</button>
        </div>
        ${ctx.hasCycle ? `<p class="timeline-pop-cycle"><span><i class="fa-solid fa-arrows-spin" aria-hidden="true"></i> ${escapeHtml(t('timelineCycleNote').replace('{name}', fieldRotationInfo(farm, ctx.field).rot.name))}</span>
            <button type="button" class="timeline-pop-link timeline-pop-unpin" title="${escapeHtml(t('timelineUnpinHint'))}">${escapeHtml(t('timelineUnpin'))}</button></p>` : ''}
        ${s.step === null ? sowPickChipsHtml(s.clickedMonth, s.crop) : ''}
        <div class="timeline-pop-grid">
            ${sel('timeline-pop-crop', t('thCrop'), cropOptionsHtml(s.crop, t('selectPlaceholder')))}
            ${sel('timeline-pop-month', t('timelinePopMonth'), timelineMonthSelectHtml(s.crop, s.month), !s.crop)}
            ${sel('timeline-pop-season', t('season'), seasons, false)}
            ${sel('timeline-pop-catch', t('thCatchCrop'), cropOptionsHtml(s.catchCrop, t('catchCropNone'), true))}
            ${s.catchCrop ? sel('timeline-pop-catch-month', t('timelinePopMonth'), timelineMonthSelectHtml(s.catchCrop, s.catchMonth)) : ''}
        </div>
        <p class="timeline-pop-msg${place && !place.ok ? ' is-invalid' : ''}" aria-live="polite">${escapeHtml(msg)}</p>
        ${others.length && place && place.ok ? `<details class="timeline-pop-others"${s.others.size || s.othersOpen ? ' open' : ''}>
            <summary>${escapeHtml(t('timelineAlsoOn'))}${s.others.size ? ` <span class="gen-count">${s.others.size}</span>` : ''}</summary>
            <div class="timeline-pop-chips">${chips}</div>
            ${fitting ? `<button type="button" class="btn btn--dashed btn--sm timeline-pop-all">${escapeHtml(t('timelineSelectFitting').replace('{n}', fitting))}</button>` : ''}
        </details>` : ''}
        <div class="timeline-pop-actions">
            <div class="timeline-pop-actions-left">${remove.join('')}</div>
            <button type="button" class="btn btn--secondary btn--sm timeline-pop-cancel">${escapeHtml(t('cancel'))}</button>
            <button type="button" class="btn btn--primary btn--sm timeline-pop-save"${place && place.ok ? '' : ' disabled'}>${escapeHtml(t('timelineSave'))}</button>
        </div>`;
}

function closeTimelinePop(render = true) {
    const pop = document.getElementById('timeline-pop');
    const anchorIdx = timelinePop ? timelinePop.idx : null;
    if (pop) pop.remove();
    if (!timelinePop) return;
    timelinePop = null;
    if (render) {
        timelineEditDone();
        // Back to the field's row, for the keyboard.
        const back = document.querySelector(`#fields-timeline .timeline-add[data-idx="${anchorIdx}"]`);
        if (back) back.focus();
    }
}

function timelinePopSave() {
    const s = timelinePop;
    if (!s || !s.crop || !s.month) return;
    const entry = { crop: s.crop, sowingMonth: s.month, catchCrop: s.catchCrop, catchSowingMonth: s.catchMonth };
    const others = [...s.others];
    timelinePop = null;
    document.getElementById('timeline-pop')?.remove();
    timelineApplyEdit(farm => {
        const ctx = timelineFieldCtx(farm, s.idx);
        if (!ctx) return false;
        const place = timelinePlaceFor(ctx, s.crop, s.month, s.season, s.step);
        if (!place.ok) return false;
        // Placed on every field first, from the plan as it was, then put on.
        const puts = [{ field: ctx.field, place, moving: s.step }];
        others.forEach(i => {
            const octx = timelineFieldCtx(farm, i);
            const p = octx && timelinePlaceFor(octx, s.crop, s.month, s.season, null);
            if (p && p.ok) puts.push({ field: octx.field, place: p, moving: null });
        });
        puts.forEach(p => timelinePutOnField(farm, p.field, p.place, entry, p.moving));
        if (puts.length > 1) showAutoSyncToast(t('timelineSetOn').replace('{n}', puts.length), 2500);
    });
}

// Removes the bar's crop: 'empty' (this season's crop off the plan), 'fallow',
// 'cycle' (the cycle's step again) or 'collapse' (a fallow year out).
function timelinePopClear(mode) {
    const s = timelinePop;
    if (!s) return;
    timelinePop = null;
    document.getElementById('timeline-pop')?.remove();
    timelineApplyEdit(farm => {
        const field = farm.fields[s.idx];
        if (!field) return false;
        if (mode === 'empty') {
            field.crop = '';
            field.sowingMonth = '';
            field.catchCrop = '';
            field.catchSowingMonth = '';
            return;
        }
        const hasCycle = !!fieldRotationInfo(farm, field);
        const plan = fieldPlanEntries(farm, field);
        planClearStep(plan, s.step, hasCycle, mode);
        writeFieldPlanEntries(field, plan, hasCycle);
    });
}

document.addEventListener('change', e => {
    const el = e.target;
    if (!timelinePop || !el.closest('#timeline-pop')) return;
    const s = timelinePop;
    if (el.classList.contains('timeline-pop-crop')) s.crop = el.value;
    else if (el.classList.contains('timeline-pop-month')) s.month = el.value;
    else if (el.classList.contains('timeline-pop-season')) s.season = parseInt(el.value, 10) || 0;
    else if (el.classList.contains('timeline-pop-catch')) { s.catchCrop = el.value; s.catchMonth = ''; }
    else if (el.classList.contains('timeline-pop-catch-month')) s.catchMonth = el.value;
    else return;
    const cls = [...el.classList].find(c => c.startsWith('timeline-pop-'));
    renderTimelinePop();
    const again = document.querySelector(`#timeline-pop .${cls}`);
    if (again) again.focus();
});

document.addEventListener('click', e => {
    const pop = document.getElementById('timeline-pop');
    if (!pop || !timelinePop) return;
    if (!pop.contains(e.target)) {
        // A click outside closes it (the click that opened it lands on the timeline first).
        if (!e.target.closest('#fields-timeline')) closeTimelinePop();
        return;
    }
    const s = timelinePop;
    const pick = e.target.closest('.sow-pick-chip');
    if (pick) {
        s.crop = pick.dataset.crop;
        s.month = s.clickedMonth;
        renderTimelinePop();
        const save = pop.querySelector('.timeline-pop-save:not([disabled])') || pop.querySelector('.timeline-pop-crop');
        if (save) save.focus();
        return;
    }
    const chip = e.target.closest('.timeline-pop-chip');
    if (chip) {
        const i = parseInt(chip.dataset.other, 10);
        if (s.others.has(i)) s.others.delete(i); else s.others.add(i);
        renderTimelinePop();
        const again = pop.querySelector(`.timeline-pop-chip[data-other="${i}"]`);
        if (again) again.focus();
    } else if (e.target.closest('.timeline-pop-all')) {
        pop.querySelectorAll('.timeline-pop-chip:not([disabled])').forEach(c => s.others.add(parseInt(c.dataset.other, 10)));
        renderTimelinePop();
    } else if (e.target.closest('.timeline-pop-others summary')) {
        s.othersOpen = !pop.querySelector('.timeline-pop-others').open;
    } else if (e.target.closest('.timeline-pop-save')) timelinePopSave();
    else if (e.target.closest('.timeline-pop-clear')) timelinePopClear(e.target.closest('.timeline-pop-clear').dataset.mode);
    else if (e.target.closest('.timeline-pop-unpin')) {
        // Stays open on the same crop, now on a field without a cycle.
        const { idx, step, anchor } = s;
        timelinePop = null;
        pop.remove();
        timelineApplyEdit(farm => timelineUnpinCycle(farm, idx));
        const bar = step === null ? null : document.querySelector(`#fields-timeline .timeline-bar.is-editable[data-idx="${idx}"][data-lane="0"][data-step="${step}"]`);
        openTimelinePop(idx, bar || anchor, step === null ? { season: s.season, month: s.clickedMonth } : { step });
    }
    else if (e.target.closest('.timeline-pop-open')) {
        const idx = s.idx;
        closeTimelinePop();
        openFieldModal(idx);
    } else if (e.target.closest('.timeline-pop-cancel')) closeTimelinePop();
});

// Tab goes round the window while it's open.
document.addEventListener('keydown', e => {
    if (e.key !== 'Tab' || !timelinePop) return;
    const pop = document.getElementById('timeline-pop');
    if (!pop) return;
    const items = [...pop.querySelectorAll('button:not([disabled]), select:not([disabled]), summary')].filter(el => el.offsetParent !== null);
    if (!items.length) return;
    const first = items[0], last = items[items.length - 1];
    if (!pop.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
    else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
});

document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    if (timelineDrag) { e.preventDefault(); timelineEndDrag(false); return; }
    if (timelinePop) { e.preventDefault(); e.stopPropagation(); closeTimelinePop(); }
}, true);

// ---------- clicks on the timeline (called from fields-timeline.js) ----------

// The month under the pointer on a track: 0 = July of this season.
function timelineTrackPos(track, clientX, months) {
    const r = track.getBoundingClientRect();
    return Math.min(months - 1, Math.max(0, Math.floor((clientX - r.left) / r.width * months)));
}

// True when the click was the editor's (the timeline then doesn't open the field).
function timelineEditClick(e) {
    if (timelineSuppressClick) { timelineSuppressClick = false; return true; }
    const add = e.target.closest('.timeline-add');
    if (add) {
        const idx = parseInt(add.dataset.idx, 10);
        const ctx = timelineFieldCtx(timelineCurrentFarm(), idx);
        // The first season after the crops on it.
        const last = ctx ? ctx.bars.filter(b => b.lane !== 1 && b.step != null).pop() : null;
        const season = last ? Math.min(timelineAheadYears(), Math.floor(Math.max(last.harvestAt != null ? last.harvestAt : last.to - 0.01, 0) / 12) + 1) : 0;
        openTimelinePop(idx, add, { season: ctx && !ctx.field.crop && !last ? 0 : season });
        return true;
    }
    const bar = e.target.closest('.timeline-bar.is-editable');
    if (bar) {
        openTimelinePop(parseInt(bar.dataset.idx, 10), bar, { step: parseInt(bar.dataset.step, 10) });
        return true;
    }
    const track = e.target.closest('.timeline-track.is-editable');
    if (track && !e.target.closest('.timeline-bar')) {
        const idx = parseInt(track.dataset.idx, 10);
        const ctx = timelineFieldCtx(timelineCurrentFarm(), idx);
        if (!ctx) return false;
        const pos = timelineTrackPos(track, e.clientX, ctx.months);
        // A spot on a crop's harvest window or on a fallow year goes to that step.
        openTimelinePop(idx, track, { season: Math.floor(pos / 12), month: SEASON_MONTHS[pos % 12] });
        // The window opens by the spot clicked.
        const pop = document.getElementById('timeline-pop');
        if (pop) timelinePositionPop(pop, { getBoundingClientRect: () => ({ left: e.clientX - 20, right: e.clientX, top: e.clientY - 10, bottom: e.clientY + 10 }), isConnected: true });
        return true;
    }
    // Anywhere else on the timeline the window closes.
    if (timelinePop) { closeTimelinePop(); return true; }
    return false;
}

// ---------- dragging ----------

// The month nearest to `pos` (a month on the axis, may be a fraction) the crop is sown in.
function timelineSnapPos(crop, pos, months) {
    let best = null;
    for (let p = 0; p < months; p++) {
        if (!cropSownIn(crop, SEASON_MONTHS[p % 12])) continue;
        if (best === null || Math.abs(p - pos) < Math.abs(best - pos)) best = p;
    }
    return best;
}

// What a move does: read out (aria-live under the timeline) and shown in a tip
// over the bar (`at`: the element it sits over; none = only read out).
function timelineDragHint(text, invalid, at) {
    const hint = document.querySelector('#fields-timeline .timeline-drag-hint');
    if (hint) {
        hint.textContent = text || '';
        hint.classList.toggle('is-invalid', !!invalid);
    }
    let tip = document.getElementById('timeline-drag-tip');
    if (!text || !at || !at.isConnected) { if (tip) tip.remove(); return; }
    if (!tip) {
        tip = document.createElement('div');
        tip.id = 'timeline-drag-tip';
        tip.className = 'timeline-drag-tip';
        tip.setAttribute('aria-hidden', 'true');
        document.body.appendChild(tip);
    }
    tip.textContent = text;
    tip.classList.toggle('is-invalid', !!invalid);
    const r = at.getBoundingClientRect();
    const left = Math.min(Math.max(8, r.left), window.innerWidth - tip.offsetWidth - 8);
    const top = r.top - tip.offsetHeight - 6;
    tip.style.left = `${left}px`;
    tip.style.top = `${top < 8 ? r.bottom + 6 : top}px`;
}

function timelineStartDrag(bar, e) {
    const track = bar.closest('.timeline-track');
    const idx = parseInt(bar.dataset.idx, 10);
    const ctx = timelineFieldCtx(timelineCurrentFarm(), idx);
    if (!track || !ctx) return;
    const step = parseInt(bar.dataset.step, 10);
    const own = ctx.bars.find(b => b.step === step && b.lane !== 1);
    if (!own) return;
    const r = track.getBoundingClientRect();
    const grabPos = (e.clientX - r.left) / r.width * ctx.months - Math.max(own.from, 0);
    timelineDrag = { bar, track, idx, step, ctx, crop: own.crop, from: Math.floor(Math.max(own.from, 0)), grabPos, startX: e.clientX, active: false, pointerId: e.pointerId, place: null };
}

// Every month the crop can go to, lit up on its row while it's dragged
// (under the bars, so they stay readable): green where it goes in, orange where
// it replaces a crop.
function timelineShowDropZones(d) {
    const html = [];
    for (let p = 0; p < d.ctx.months; p++) {
        const month = SEASON_MONTHS[p % 12];
        if (!cropSownIn(d.crop, month)) continue;
        const place = p === d.from ? { ok: true } : timelinePlaceFor(d.ctx, d.crop, month, Math.floor(p / 12), d.step);
        if (!place.ok) continue;
        // Orange where it takes another crop's place.
        html.push(`<span class="timeline-drop-zone${place.replaces ? ' is-replace' : ''}" aria-hidden="true" style="left:${p / d.ctx.months * 100}%;width:${100 / d.ctx.months}%"></span>`);
    }
    d.track.insertAdjacentHTML('afterbegin', html.join(''));
}

function timelineMoveDrag(e) {
    const d = timelineDrag;
    if (!d) return;
    if (!d.active) {
        if (Math.abs(e.clientX - d.startX) < 4) return;
        d.active = true;
        try { d.bar.setPointerCapture(d.pointerId); } catch (err) { /* not captured */ }
        d.bar.classList.add('is-dragging');
        d.ghost = d.bar.cloneNode(true);
        d.ghost.classList.remove('is-dragging', 'is-editable');
        d.ghost.classList.add('is-ghost');
        d.ghost.removeAttribute('data-step');
        d.ghost.setAttribute('aria-hidden', 'true');
        d.ghost.tabIndex = -1;
        d.track.appendChild(d.ghost);
        timelineShowDropZones(d);
        document.documentElement.classList.add('is-timeline-dragging');
    }
    // Near an edge the timeline scrolls on.
    const scroller = d.track.closest('.timeline-scroll');
    if (scroller) {
        const sr = scroller.getBoundingClientRect();
        if (e.clientX > sr.right - 40) scroller.scrollLeft += 16;
        else if (e.clientX < sr.left + 172) scroller.scrollLeft -= 16;
    }
    const r = d.track.getBoundingClientRect();
    const pos = timelineSnapPos(d.crop, (e.clientX - r.left) / r.width * d.ctx.months - d.grabPos, d.ctx.months);
    if (pos === null) return;
    d.pos = pos;
    d.ghost.style.left = `${pos / d.ctx.months * 100}%`;
    const season = Math.floor(pos / 12), month = SEASON_MONTHS[pos % 12];
    d.place = pos === d.from ? null : timelinePlaceFor(d.ctx, d.crop, month, season, d.step);
    const invalid = d.place && !d.place.ok;
    d.ghost.classList.toggle('is-invalid', !!invalid);
    timelineDragHint(d.place ? timelinePlaceText(d.place, month, season, d.ctx.farm) : '', invalid, d.ghost);
}

function timelineEndDrag(drop) {
    const d = timelineDrag;
    if (!d) return;
    timelineDrag = null;
    document.documentElement.classList.remove('is-timeline-dragging');
    if (d.ghost) d.ghost.remove();
    d.track.querySelectorAll('.timeline-drop-zone').forEach(z => z.remove());
    d.bar.classList.remove('is-dragging');
    timelineDragHint('');
    if (!d.active) { timelineEditDone(); return; }
    timelineSuppressClick = true;
    setTimeout(() => { timelineSuppressClick = false; }, 0);
    if (!drop || !d.place || !d.place.ok) { timelineEditDone(); return; }
    const month = SEASON_MONTHS[d.pos % 12], season = Math.floor(d.pos / 12);
    timelineApplyEdit(farm => {
        const ctx = timelineFieldCtx(farm, d.idx);
        if (!ctx) return false;
        const place = timelinePlaceFor(ctx, d.crop, month, season, d.step);
        if (!place.ok) return false;
        const entry = timelineStepEntry(ctx, d.step);
        // The catch crop keeps its own month only if it still fits after the move.
        timelinePutOnField(farm, ctx.field, place, { ...entry, crop: d.crop, sowingMonth: month, catchSowingMonth: '' }, d.step);
    });
}

// ---------- keyboard: ←/→ a month, Shift a season ----------

function timelineKeyMove(bar, dir, bySeason) {
    const idx = parseInt(bar.dataset.idx, 10), step = parseInt(bar.dataset.step, 10);
    const ctx = timelineFieldCtx(timelineCurrentFarm(), idx);
    if (!ctx) return;
    const own = ctx.bars.find(b => b.step === step && b.lane !== 1);
    if (!own || own.fallow || own.grass) return;
    const from = Math.floor(Math.max(own.from, 0));
    let pos = null;
    if (bySeason) pos = from + 12 * dir;
    else for (let p = from + dir; p >= 0 && p < ctx.months; p += dir) if (cropSownIn(own.crop, SEASON_MONTHS[p % 12])) { pos = p; break; }
    if (pos === null || pos < 0 || pos >= ctx.months) return;
    const month = SEASON_MONTHS[pos % 12], season = Math.floor(pos / 12);
    const place = timelinePlaceFor(ctx, own.crop, month, season, step);
    if (!place.ok) { timelineDragHint(timelineReasonText(place), true, bar); timelineHintLater(); return; }
    timelineApplyEdit(farm => {
        const c = timelineFieldCtx(farm, idx);
        const entry = timelineStepEntry(c, step);
        timelinePutOnField(farm, c.field, timelinePlaceFor(c, own.crop, month, season, step), { ...entry, sowingMonth: month, catchSowingMonth: '' }, step);
    });
    // The bar moved keeps the focus.
    const again = document.querySelector(`#fields-timeline .timeline-bar.is-editable[data-idx="${idx}"][data-lane="0"][data-step="${place.step}"]`);
    if (again) again.focus();
    timelineDragHint(timelinePlaceText(place, month, season, timelineCurrentFarm()), false, again);
    timelineHintLater();
}

// The tip from a key press goes after a while (the next one moves it on).
let timelineHintTimer = null;
function timelineHintLater() {
    clearTimeout(timelineHintTimer);
    timelineHintTimer = setTimeout(() => { if (!timelineDrag) timelineDragHint(''); }, 2500);
}

// Over an empty month of a field's row: a dashed "+" where a click adds a crop.
function timelineHoverAdd(e) {
    let mark = document.getElementById('timeline-hover-add');
    const track = !timelineDrag && !timelinePop && !isEditMode ? e.target.closest('.timeline-track.is-editable') : null;
    if (!track || e.target.closest('.timeline-bar')) { if (mark) mark.remove(); return; }
    const months = parseInt(getComputedStyle(track.closest('.timeline-table')).getPropertyValue('--timeline-months'), 10) || 36;
    const pos = timelineTrackPos(track, e.clientX, months);
    if (!mark || mark.parentNode !== track) {
        if (mark) mark.remove();
        mark = document.createElement('span');
        mark.id = 'timeline-hover-add';
        mark.className = 'timeline-hover-add';
        mark.setAttribute('aria-hidden', 'true');
        mark.innerHTML = '<i class="fa-solid fa-plus"></i>';
        track.appendChild(mark);
    }
    mark.style.left = `${pos / months * 100}%`;
    mark.style.width = `${100 / months}%`;
}

const fieldsTimelineEditEl = document.getElementById('fields-timeline');
if (fieldsTimelineEditEl) {
    fieldsTimelineEditEl.addEventListener('pointerdown', e => {
        if (e.button !== 0 || isEditMode || timelinePop) return;
        const bar = e.target.closest('.timeline-bar.is-editable[data-draggable]');
        if (bar) timelineStartDrag(bar, e);
    });
    fieldsTimelineEditEl.addEventListener('pointermove', e => { timelineMoveDrag(e); timelineHoverAdd(e); });
    fieldsTimelineEditEl.addEventListener('pointerleave', () => { const m = document.getElementById('timeline-hover-add'); if (m) m.remove(); });
    // A double click on a crop opens its field, as a click did before the timeline could be edited.
    fieldsTimelineEditEl.addEventListener('dblclick', e => {
        const bar = e.target.closest('.timeline-bar.is-editable');
        if (!bar || isEditMode) return;
        closeTimelinePop(false);
        timelineEditDone();
        openFieldModal(parseInt(bar.dataset.idx, 10));
    });
    fieldsTimelineEditEl.addEventListener('pointerup', () => timelineEndDrag(true));
    fieldsTimelineEditEl.addEventListener('pointercancel', () => timelineEndDrag(false));
    fieldsTimelineEditEl.addEventListener('keydown', e => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        const bar = e.target.closest('.timeline-bar.is-editable[data-draggable]');
        if (!bar) return;
        e.preventDefault();
        timelineKeyMove(bar, e.key === 'ArrowLeft' ? -1 : 1, e.shiftKey);
    });
}
