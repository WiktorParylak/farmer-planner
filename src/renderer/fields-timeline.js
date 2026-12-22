// The plan as a timeline: one row per field, the seasons (July to June, see
// SEASON_MONTHS) across, a bar from the sowing month to the harvest month, this season's plan
// and then what the field's rotation brings, catch crops too. The crops still to
// be sown can be moved and set here (fields-timeline-edit.js); a crop growing or
// harvested opens the field, like its number does. Edit mode and the tutorial
// always use the table.

let fieldsViewMode = null;     // 'table' | 'timeline', remembered in settings
// The map (field-map.js) is its own item in the sidebar: it shows in the plan's
// place, with the season header, while this is set (showPlannerView('map')).
let fieldsMapOpen = false;
const TIMELINE_DEFAULT_AHEAD = 2, TIMELINE_MAX_AHEAD = 4;   // seasons shown after this one

function getFieldsViewMode() {
    if (fieldsViewMode === null) {
        const saved = String(getSetting('fieldsView'));
        fieldsViewMode = saved === 'timeline' ? saved : 'table';   // 'map' from before the map had its own item
    }
    return fieldsViewMode;
}

// The view on screen: edit mode and the tour use the table (the tour's steps
// about the timeline excepted).
function fieldsViewShown() {
    if (isEditMode) return 'table';
    if (fieldsMapOpen && !(typeof tut !== 'undefined' && tut.active)) return 'map';
    if (typeof tut !== 'undefined' && tut.active) {
        return typeof tutTimelineStep === 'function' && tutTimelineStep() && getFieldsViewMode() === 'timeline' ? 'timeline' : 'table';
    }
    return getFieldsViewMode();
}

function timelineIsShown() {
    return fieldsViewShown() === 'timeline';
}

// Shows the view in use and the switch's state; the switch steps aside while editing.
function updateFieldsViewUi() {
    // Editing uses the table: from the map, that's the plan.
    if (fieldsMapOpen && isEditMode) { fieldsMapOpen = false; setActiveSidebarItem('plan'); }
    const view = fieldsViewShown(), shown = view === 'timeline';
    const tableWrap = document.getElementById('fields-table-wrap');
    const timeline = document.getElementById('fields-timeline');
    const map = document.getElementById('fields-map');
    if (tableWrap) tableWrap.hidden = view !== 'table';
    if (timeline) timeline.hidden = !shown;
    if (map) map.hidden = view !== 'map';
    const sw = document.getElementById('fields-view-switch');
    if (sw) {
        sw.hidden = isEditMode || view === 'map';
        sw.querySelectorAll('button').forEach(b => {
            b.setAttribute('aria-pressed', String(b.dataset.view === getFieldsViewMode()));
        });
    }
    // Seasons ahead: only on the timeline of the current season.
    const aheadSw = document.getElementById('timeline-ahead-switch');
    if (aheadSw) {
        const farm = getAllFarms().find(f => f.id === currentFarmId);
        aheadSw.hidden = !shown || viewedSeason < ((farm && farm.currentSeason) || 1);
        const ahead = timelineAheadYears();
        aheadSw.querySelectorAll('button').forEach(b => {
            b.setAttribute('aria-pressed', String(parseInt(b.dataset.ahead, 10) === ahead));
        });
    }
}

function timelineMonthPos(month) {
    return SEASON_MONTHS.indexOf(String(month || '').toUpperCase());
}

// Months are counted from July of the viewed season (0), and run on over the
// following seasons: 14 = September of the season after. A bar is { from, to } with `to`
// exclusive, either end may lie off the axis.

// The first time this calendar month comes round, at `after` or later.
function timelineNextMonth(pos, after) {
    return after + ((pos - after % 12 + 12) % 12);
}

// One game day as a part of a month: the bars' smallest step.
function timelineDayStep(farm) {
    return 1 / feedDaysPerPeriod(farm);
}

// A crop sown at month `from`: the bar ends on the first day of its harvest,
// from the crop calendar. `until` is the end of its last harvest month, if it
// has several (an imported calendar may not fit the window: then none).
function timelineCropBar(crop, sowingMonth, from, dayStep) {
    const sow = String(sowingMonth || '').toUpperCase();
    const harvest = String((CROP_CALENDAR[crop] || {})[sow] || '').toUpperCase();
    const h = timelineMonthPos(harvest);
    if (h < 0) return { crop, sowingMonth: sow, from, to: from + 1, harvest: '', harvestAt: null };
    const at = from + ((h - ((from % 12) + 12) % 12 + 12) % 12);
    const bar = { crop, sowingMonth: sow, from, to: at + dayStep, harvest, harvestAt: at };
    const u = timelineMonthPos(cropHarvestUntil(crop, sow)), s = timelineMonthPos(sow);
    if (u >= 0 && (u - s + 12) % 12 > (h - s + 12) % 12) bar.until = at + ((u - h + 12) % 12) + 1;
    return bar;
}

// Where this season's main crop starts. A crop sown earlier may lie before the
// axis, and one not sown yet whose month has gone by this season comes next season.
function timelineStart(field, sowPos, nowPos, currentMonth) {
    if (nowPos < 0) return sowPos;
    if (field.state === 'Planted') return sowPos > nowPos ? sowPos - 12 : sowPos;
    if (sowPos < nowPos && !isSowingOverdue(field, currentMonth)) return sowPos + 12;
    return sowPos;
}

// A catch crop goes in once the main crop is off the field.
function timelineCatchBar(main, catchCrop, catchMonth, after, dayStep) {
    const pos = timelineMonthPos(catchMonth);
    if (!catchCrop || pos < 0) return null;
    return { ...timelineCropBar(catchCrop, catchMonth, timelineNextMonth(pos, Math.max(after, 0)), dayStep), lane: 1 };
}

// The crops of one field along the axis, in order: this season's from the plan,
// the next from its rotation (or the crop generator), each sown once the one
// before is off the field. Catch crops run until the next crop goes in.
function timelinePlanBars(farm, field, months, nowPos, currentMonth, isPastSeason) {
    const bars = [];
    const dayStep = timelineDayStep(farm);
    let cursor = Math.max(nowPos, 0);
    let last = null;
    // What this field already finished this season, ending when it came off.
    if (!isPastSeason) {
        (farm.finishedCrops || []).filter(r => (field.id && r.id ? r.id === field.id : r.number === field.number)).forEach(r => {
            const end = timelineMonthPos(r.finishedMonth), sow = timelineMonthPos(r.sowingMonth);
            if (end < 0 || sow < 0) return;
            last = { crop: r.crop, sowingMonth: r.sowingMonth, from: end - ((end - sow + 12) % 12), to: end + dayStep, harvest: r.finishedMonth, harvestAt: end, done: true };
            bars.push(last);
        });
    }
    if (field.crop && timelineMonthPos(field.sowingMonth) >= 0) {
        const start = timelineStart(field, timelineMonthPos(field.sowingMonth), nowPos, currentMonth);
        if (isCutCrop(field.crop)) {
            const hasNext = !isPastSeason && (fieldRotationInfo(farm, field) || field.nextCrop || field.planAhead);
            last = { crop: field.crop, sowingMonth: field.sowingMonth, from: start, to: hasNext ? (Math.floor(start / 12) + 1) * 12 : months, harvest: '', harvestAt: null, grass: true, step: 0 };
            bars.push(last);
            cursor = Math.max(cursor, last.to);
        } else {
            const done = last;
            last = timelineCropBar(field.crop, field.sowingMonth, start, dayStep);
            last.step = 0;
            // Sown in the month the finished crop came off: a day after it, as below.
            if (done && done.harvestAt === start) {
                last.from = start + (dayStep < 1 ? dayStep : 0.5);
                done.to = last.from;
            }
            bars.push(last);
            const off = last.harvestAt !== null ? last.harvestAt : last.to;
            cursor = Math.max(cursor, off);
            const catchBar = timelineCatchBar(last, field.catchCrop, field.catchSowingMonth, off, dayStep);
            if (catchBar) { catchBar.step = 0; bars.push(catchBar); }
        }
    } else if (field.crop && isCutCrop(field.crop)) {
        return bars;
    }
    if (isPastSeason) return bars;

    const ahead = rotationPlanSteps(farm, field, 2 * Math.ceil(months / 12) + 2);
    for (const e of ahead) {
        if (cursor >= months) break;
        const crop = e.crops[0];
        const source = { generated: !!e.generated, manual: !!e.manual, season: (farm.currentSeason || 1) + Math.floor(cursor / 12) };
        // A fallow year: the field stands empty until the season ends.
        if (!crop) {
            const to = (Math.floor(cursor / 12) + 1) * 12;
            bars.push({ crop: '', fallow: true, step: e.step, sowingMonth: '', from: cursor, to, harvest: '', harvestAt: null, source });
            bars.forEach(b => {
                if (b.lane !== 1 || b.step == null) return;
                if (b.to > to) b.to = to;
            });
            last = null;
            cursor = to;
            continue;
        }
        // Grassland that stays on simply goes on for another season.
        if (last && isPerennialCrop(crop) && cropOrderKey(last.crop) === cropOrderKey(crop)) {
            last.to += 12;
            cursor = Math.max(cursor, last.to);
            continue;
        }
        const wanted = e.planned ? (e.sowingMonth || rotationDefaultSowMonth(crop)) : rotationSowMonth(e.slot);
        const cursorMonth = SEASON_MONTHS[Math.floor(cursor) % 12];
        const month = rotationSowMonthAfter(crop, wanted, cursorMonth, e.manual || (!e.planned && rotationSlotChoosesMonth(e.slot)));
        const pos = timelineMonthPos(month);
        if (pos < 0) continue;
        const from = timelineNextMonth(pos, cursor);
        const bar = isCutCrop(crop)
            ? { crop, sowingMonth: month, from, to: from + 12, harvest: '', harvestAt: null, grass: true }
            : timelineCropBar(crop, month, from, dayStep);
        bar.source = source;
        bar.step = e.step;
        // Sown in the month the crop before comes off: a day after its harvest,
        // or half a month each where a month is a single day.
        const start = last && last.harvestAt === from ? from + (dayStep < 1 ? dayStep : 0.5) : from;
        if (last && last.harvestAt === from) last.to = start;
        if (last && last.until > start) last.until = start;
        bar.from = start;
        bar.source.season = (farm.currentSeason || 1) + Math.floor(start / 12);
        // Set by hand for another season, and it couldn't stay there (realignFieldPlan).
        if (e.manual && e.planSeason && e.planSeason !== bar.source.season) bar.source.planSeason = e.planSeason;
        bars.forEach(b => {
            if (b.lane !== 1) return;
            if (b.to > start) b.to = start;
            if (b.until > start) b.until = start;
        });
        bars.push(bar);
        last = bar;
        const off = bar.harvestAt !== null ? bar.harvestAt : bar.to;
        cursor = off;
        if (e.catchCrop && !bar.grass) {
            const catchMonth = e.catchSowingMonth && cropSownIn(e.catchCrop, e.catchSowingMonth) ? e.catchSowingMonth : rotationCatchSowMonth(crop, month, e.catchCrop);
            const catchBar = timelineCatchBar(bar, e.catchCrop, catchMonth, off, dayStep);
            if (catchBar) { catchBar.source = source; catchBar.step = e.step; bars.push(catchBar); }
        }
    }
    return bars.filter(b => b.to > b.from && b.from < months);
}

// The how-to under the legend, until the player says they've got it; the ?
// in the legend brings it back.
function timelineHelpHidden() {
    return String(getSetting('timelineHelpHidden')) === 'true';
}

// kind: 'edit' (moved and set here), 'open' (opens the field) or 'static'.
function timelineBarHtml(bar, cls, label, title, idx, kind, months) {
    const from = Math.max(bar.from, 0), to = Math.min(bar.to, months);
    if (to <= from) return '';
    const classes = ['timeline-bar', cls, `timeline-bar--lane${bar.lane || 0}`];
    if (bar.harvestAt !== null && bar.harvestAt !== undefined && bar.harvestAt < months) classes.push('has-harvest');
    if (bar.from < 0) classes.push('cont-left');
    if (bar.to > months) classes.push('cont-right');
    if (bar.source) classes.push('is-projected');
    if (bar.source && bar.source.manual) classes.push('is-manual');
    if (bar.source && bar.source.planSeason) classes.push('is-drifted');
    if (kind === 'edit') classes.push('is-editable');
    const style = `left:${from / months * 100}%;width:${(to - from) / months * 100}%`;
    const hand = bar.source && bar.source.planSeason ? '<i class="fa-solid fa-triangle-exclamation timeline-bar-manual" aria-hidden="true"></i>'
        : (bar.source && bar.source.manual ? '<i class="fa-solid fa-hand timeline-bar-manual" aria-hidden="true"></i>' : '');
    const inner = `${hand}${bar.fallow ? '' : fillIconHtml(bar.crop, 'timeline-bar-icon')}<span class="timeline-bar-label">${escapeHtml(label)}</span>`;
    // The rest of the harvest window, dashed, past the bar.
    const until = Math.min(bar.until || 0, months);
    const windowHtml = until > to
        ? `<span class="timeline-bar-window timeline-bar--lane${bar.lane || 0}" style="left:${to / months * 100}%;width:${(until - to) / months * 100}%"></span>`
        : '';
    if (kind === 'edit') {
        const drag = bar.lane !== 1 && !bar.fallow && !bar.grass ? ' data-draggable="1"' : '';
        const full = escapeHtml(title + ' · ' + t('timelineEditHint'));
        return windowHtml + `<button type="button" class="${classes.join(' ')}" data-idx="${idx}" data-step="${bar.step}" data-lane="${bar.lane || 0}"${drag} style="${style}" title="${full}" aria-label="${full}">${inner}</button>`;
    }
    return windowHtml + (kind === 'open'
        ? `<button type="button" class="${classes.join(' ')} field-open" data-idx="${idx}" style="${style}" title="${escapeHtml(title)}" aria-label="${escapeHtml(title)}">${inner}</button>`
        : `<span class="${classes.join(' ')}" style="${style}" title="${escapeHtml(title)}">${inner}</span>`);
}

// Month names come in capitals; a sentence wants "October".
function timelineMonthName(month) {
    const name = translateMonth(month);
    return name.charAt(0) + name.slice(1).toLowerCase();
}

function timelineCropTitle(bar) {
    const name = translateCropName(bar.crop);
    const sown = t('timelineSown').replace('{month}', timelineMonthName(bar.sowingMonth));
    if (bar.grass) return `${name}: ${sown}`;
    if (!bar.harvest) return `${name}: ${sown} · ${t('timelineNoHarvest')}`;
    const crossesYear = Math.floor(bar.harvestAt / 12) > Math.floor(bar.from / 12);
    return `${name}: ${sown} · ${t(crossesYear ? 'timelineHarvestNextYear' : 'timelineHarvest').replace('{month}', timelineMonthName(bar.harvest))}`;
}

function timelineMainClass(field, currentMonth, isPastSeason) {
    if (field.state === 'Planted') return 'is-sown';
    if (isPastSeason) return 'is-planned';
    const sow = String(field.sowingMonth || '').toUpperCase();
    if (sow && sow === currentMonth) return 'is-now';
    if (isSowingOverdue(field, currentMonth)) return 'is-overdue';
    return 'is-planned';
}

// Grassland's marks for the season's cuts (grassland.js): made ones full,
// planned ones outlined, each from the month the season's cuts count from on.
function timelineCutsHtml(farm, field, months, isPastSeason) {
    const g = fieldGrass(farm, field);
    let cursor = Math.max(0, timelineMonthPos(g && g.start));
    return grassFieldSchedule(farm, field, isPastSeason ? null : undefined).map(cut => {
        const pos = timelineMonthPos(cut.month);
        if (pos < 0) return '';
        cursor = timelineNextMonth(pos, cursor);
        if (cursor >= months) return '';
        const title = [t('timelineCut').replace('{n}', cut.n).replace('{month}', timelineMonthName(cut.month)), t('grassUse_' + cut.use),
            cut.done ? t('timelineCutDone') : '', cut.from === 'game' ? t('grassFromGame') : ''].filter(Boolean).join(' · ');
        return `<span class="timeline-cut${cut.done ? ' is-done' : ''}" style="left:${(cursor + 0.5) / months * 100}%" title="${escapeHtml(title)}"></span>`;
    }).join('');
}

// Which bars are set on the timeline: the crops still to come (not grown or
// harvested, not grassland this season), their catch crops and fallow years.
function timelineBarKind(bar, field, isPastSeason) {
    if (isPastSeason) return 'static';
    if (field.finishedMonth) return bar.source ? 'static' : 'open';
    if (bar.done || bar.step == null) return bar.source ? 'static' : 'open';
    if (bar.step === 0 && (field.state === 'Planted' || bar.grass) && bar.lane !== 1) return 'open';
    return 'edit';
}

function timelineTrackHtml(bars, field, idx, currentMonth, isPastSeason, months, farm) {
    let html = '';
    bars.forEach(bar => {
        const name = bar.fallow ? t('rotFallow') : translateCropName(bar.crop);
        const planned = !bar.source && !bar.lane && !bar.grass;
        const cls = bar.fallow ? 'is-fallow' : (bar.done ? 'is-sown' : (bar.lane === 1 ? 'is-catch' : (bar.grass ? 'is-grass' : (planned ? timelineMainClass(field, currentMonth, isPastSeason) : 'is-planned'))));
        let title = bar.fallow ? t('rotFallow') : timelineCropTitle(bar);
        if (bar.lane === 1) title = t('catchCropShort') + ' · ' + title;
        if (bar.source) title = `${t('season')} ${bar.source.season} · ${t(bar.source.manual ? 'timelineManual' : (bar.source.generated ? 'rotByGenerator' : 'rotProjected'))} · ${title}`;
        if (bar.source && bar.source.planSeason) title += ' · ' + t('timelineDrifted').replace('{a}', bar.source.planSeason).replace('{b}', bar.source.season);
        html += timelineBarHtml(bar, cls, name, title, idx, timelineBarKind(bar, field, isPastSeason), months);
    });
    if (field.crop && isCutCrop(field.crop)) html += timelineCutsHtml(farm, field, months, isPastSeason);
    return html;
}

function timelineAheadYears() {
    const n = parseInt(getSetting('timelineAhead'), 10);
    return n >= 1 && n <= TIMELINE_MAX_AHEAD ? n : TIMELINE_DEFAULT_AHEAD;
}

// The game year a season began in: this season's from the farm, a past one's
// from its archive (kept since 0.11.1), else counted back a year a season.
function timelineSeasonStartYear(farm, season) {
    const current = (farm && farm.currentSeason) || 1;
    const now = farmSeasonStartYear(farm);
    if (season < current && farm && farm.folderName) {
        try {
            const data = JSON.parse(fs.readFileSync(path.join(appDataDir, farm.folderName, 'seasons', `season_${season}.json`), 'utf-8'));
            if (parseInt(data.seasonStartYear, 10) > 0) return parseInt(data.seasonStartYear, 10);
        } catch (e) { /* no archive: counted back */ }
    }
    return now > 0 ? now + season - current : null;
}

// One season across the head: its number, and under it the two game years it spans.
function timelineSeasonHeadHtml(season, startYear) {
    const years = startYear > 0 && season > 0
        ? `<span class="timeline-year-span">${escapeHtml(t('timelineSeasonYears').replace('{a}', startYear).replace('{b}', startYear + 1))}</span>`
        : '';
    return `<span class="timeline-year-season">${escapeHtml(`${t('season')} ${season}`)}</span>${years}`;
}

function renderFieldsTimeline(fields) {
    updateFieldsViewUi();
    const box = document.getElementById('fields-timeline');
    if (!box || !timelineIsShown()) return;
    // Not under a bar being dragged or the edit window (fields-timeline-edit.js).
    if (typeof timelineEditBusy === 'function' && timelineEditBusy()) { timelineRenderWaiting = true; return; }

    const farm = getAllFarms().find(f => f.id === currentFarmId);
    const currentMonth = farm && farm.month ? farm.month.toUpperCase() : '';
    const isPastSeason = viewedSeason < ((farm && farm.currentSeason) || 1);
    const nowPos = isPastSeason ? -1 : timelineMonthPos(currentMonth);
    const list = fields || [];
    // A past season gets its own season and the next, where its winter crops end.
    const ahead = isPastSeason ? 1 : timelineAheadYears();
    const years = ahead + 1, months = years * 12;
    const nowBand = nowPos < 0 ? '' : `<span class="timeline-now" style="left:${nowPos / months * 100}%;width:${100 / months}%"></span>`;

    const firstStart = timelineSeasonStartYear(farm, viewedSeason);
    let yearHead = '', head = '';
    // Holiday look (holiday.js): a little tree over December.
    const xmas = typeof holidayIsOn === 'function' && holidayIsOn();
    for (let y = 0; y < years; y++) {
        const label = timelineSeasonHeadHtml(viewedSeason + y, firstStart > 0 ? firstStart + y : null);
        yearHead += `<th scope="colgroup" colspan="12" class="timeline-year">${label}</th>`;
        head += SEASON_MONTHS.map((m, i) => `<th scope="col" class="timeline-month${i === 0 && y ? ' is-year-start' : ''}${y === 0 && i === nowPos ? ' is-now' : ''}" title="${escapeHtml(timelineMonthName(m))}">${escapeHtml(translateMonth(m).slice(0, 3))}${m === 'DECEMBER' && xmas ? '<i class="fa-solid fa-tree timeline-xmas" aria-hidden="true"></i>' : ''}</th>`).join('');
    }

    const rows = sortFieldsForDisplay(list, currentMonth)
        .filter(field => fieldMatchesSearch(field, farm))
        .map(field => {
            const idx = list.indexOf(field);
            const parts = String(field.number || '').split('-').map(n => n.trim()).filter(Boolean);
            const chips = (parts.length ? parts : ['–']).map(n => `<span class="field-number-chip">${escapeHtml(n)}</span>`).join('<span class="field-number-sep">–</span>');
            const fieldName = fieldNameOf(farm, (field.number || '').toString().trim());
            const label = `<span class="field-number-chips">${chips}</span>${fieldName ? `<span class="field-name">${escapeHtml(fieldName)}</span>` : ''}`;
            const bars = timelinePlanBars(farm, field, months, nowPos, currentMonth, isPastSeason);
            const hasCatch = bars.some(b => b.lane === 1);
            const editable = !isPastSeason && !field.finishedMonth && idx < ((farm && farm.fields) || []).length;
            return `<tr>
                <th scope="row" class="timeline-field">${isPastSeason ? label : `<button type="button" class="field-open timeline-field-open" data-idx="${idx}" title="${escapeHtml(t('fieldViewOpenHint'))}">${label}</button>`}
                    <span class="ha-caption">${(parseFloat(field.area) || 0).toFixed(2)} ha</span>${!editable ? '' : `<button type="button" class="timeline-add" data-idx="${idx}" aria-label="${escapeHtml(t('timelineAddTo').replace('{n}', field.number || ''))}" title="${escapeHtml(t('timelineAddTo').replace('{n}', field.number || ''))}"><i class="fa-solid fa-plus" aria-hidden="true"></i></button>`}</th>
                <td colspan="${months}" class="timeline-track${hasCatch ? ' has-catch' : ''}${editable ? ' is-editable' : ''}" data-idx="${idx}">${nowBand}${timelineTrackHtml(bars, field, idx, currentMonth, isPastSeason, months, farm)}</td>
            </tr>`;
        }).join('');

    const searching = !!fieldSearchQuery() && list.length > 0;
    const body = rows || (searching ? `<tr class="fields-search-empty"><td colspan="${months + 1}">${escapeHtml(t('fieldsSearchNone'))}</td></tr>`
        : (!isEditMode && typeof fieldsEmptyStateHtml === 'function' ? fieldsEmptyStateHtml(getCurrentFarm(), months + 1) : ''));
    const swatch = (cls, key) => `<span class="timeline-legend-item"><span class="timeline-swatch ${cls}"></span>${escapeHtml(t(key))}</span>`;
    const scroller = box.querySelector('.timeline-scroll');
    const scrollLeft = scroller ? scroller.scrollLeft : 0;
    box.innerHTML = `<div class="timeline-scroll">
        <table class="timeline-table" style="--timeline-months:${months};--timeline-years:${years};min-width:${132 + months * 44}px">
            <thead><tr><th scope="col" rowspan="2" class="timeline-field">${escapeHtml(t('thFieldNo'))}</th>${yearHead}</tr><tr>${head}</tr></thead>
            <tbody>${body}</tbody>
        </table>
        </div>
        <div class="timeline-legend">
            ${swatch('is-planned', 'timelineLegendPlanned')}${swatch('is-now', 'plantNow')}${swatch('is-overdue', 'overdue')}${swatch('is-sown', 'planted')}${swatch('is-catch', 'timelineLegendCatch')}${swatch('is-grass', 'timelineLegendGrass')}
            <span class="timeline-legend-item"><span class="timeline-cut is-done timeline-cut--legend"></span>${escapeHtml(t('timelineLegendCut'))}</span>
            <span class="timeline-legend-item"><span class="timeline-swatch is-harvest"></span>${escapeHtml(t('timelineLegendHarvest'))}</span>
            ${isPastSeason ? '' : swatch('is-planned is-projected', 'rotProjected')}
            ${isPastSeason ? '' : `<span class="timeline-legend-item"><span class="timeline-swatch is-planned is-projected is-manual"><i class="fa-solid fa-hand" aria-hidden="true"></i></span>${escapeHtml(t('timelineManual'))}</span>`}
            ${isPastSeason ? '' : swatch('is-fallow', 'rotFallow')}
            ${isPastSeason || !timelineHelpHidden() ? '' : `<button type="button" class="timeline-legend-help" id="timeline-help-show" title="${escapeHtml(t('timelineEditIntro'))}" aria-label="${escapeHtml(t('timelineHelpShow'))}"><i class="fa-solid fa-circle-question" aria-hidden="true"></i></button>`}
        </div>
        ${isPastSeason || timelineHelpHidden() ? '' : `<p class="timeline-edit-hint">${escapeHtml(t('timelineEditIntro'))} <button type="button" class="gen-link-btn" id="timeline-help-hide">${escapeHtml(t('timelineHelpHide'))}</button></p>`}
        <p class="timeline-drag-hint" aria-live="polite"></p>`;
    box.querySelector('.timeline-scroll').scrollLeft = scrollLeft;
}

// Where a crop sown in `month` of season index `season` (0 = this one) lands in
// a field's plan, from the field's bars (timelinePlanBars).
//
// A field without a cycle takes a crop wherever it fits in time
// (timelineFreePlace): the other crops stay where they are, fallow years fill
// the seasons between, and a crop it overlaps is replaced (one only, and not
// one already sown).
//
// On a field with a cycle a step is "the k-th crop of the cycle", one a season:
//   a step already in that season -> { step } (it takes its place, or, being the
//     moved crop itself, only its month changes),
//   an empty field this season -> { step: 0 },
// else { ok: false, reason } (a translation key; reasonCrop/reasonMonth fill it).
// moving: the step dragged (null when adding). This season's crop (moving 0),
// not sown yet, can go to a later season on a field without a cycle: the field
// then stands empty this season ({ empties }), unless a crop planned after it comes first.
function timelinePlaceCrop(bars, { crop, month, season: s, moving = null, nowPos = 0, hasCycle = false, planted = false }) {
    const fail = (reason, extra) => ({ ok: false, reason, ...(extra || {}) });
    const mpos = timelineMonthPos(month);
    if (!crop || mpos < 0 || !cropSownIn(crop, month)) return fail('timelineBadMonth');
    const target = mpos + 12 * s;
    if (s === 0 && target < nowPos) return fail('timelineMonthPast');
    const chain = bars.filter(b => b.lane !== 1 && b.step != null && !b.done).map(b => ({
        step: b.step, crop: b.crop, month: b.sowingMonth, fallow: !!b.fallow, grass: !!b.grass, harvest: b.harvest, from: b.from,
        off: b.harvestAt != null ? b.harvestAt : b.to, season: Math.floor(Math.max(b.from, 0) / 12)
    }));
    // This season's crop stays in this season once it's sown.
    if (moving === 0 && s !== 0 && planted) return fail('timelinePlanted');
    if (!hasCycle) return timelineFreePlace(chain, { crop, month, target, season: s, moving, nowPos, planted });
    const others = chain.filter(c => c.step !== moving);
    const before = step => others.filter(c => c.step < step).pop() || null;
    const fits = step => {
        const p = before(step);
        return !p || p.fallow || target >= p.off ? null : fail('timelineTooEarly', { reasonCrop: p.crop, reasonMonth: p.harvest });
    };
    const self = chain.find(c => c.step === moving);
    // One crop a season in a cycle: this season's stays (take the field off its cycle to move it).
    if (moving === 0 && s !== 0) return fail('timelineCurrentStays');
    if (self && self.season === s && !others.some(c => c.season === s)) return fits(moving) || { ok: true, step: moving };
    const here = others.find(c => c.season === s);
    if (here) {
        if (here.step === 0 && planted) return fail('timelinePlanted');
        return fits(here.step) || { ok: true, step: here.step, replaces: here.fallow ? '' : here.crop };
    }
    // Nothing on the field this season (an empty field): this season's crop.
    if (s === 0 && !chain.some(c => c.step === 0)) return { ok: true, step: 0 };
    return fail('timelineNoSlotCycle');
}

// A field without a cycle: the crop goes in at `target` if it overlaps no other
// crop (or replaces the one it overlaps in that season). Returns { ok, free, current, steps, step,
// replaces, pushes, fallows }: current = this season's crop afterwards (the
// field's own, or the new one), steps = the plan after it in order ({ fallow }
// or a crop: { step: its step now, or isNew }), step = where the new crop lands.
function timelineFreePlace(chain, { crop, month, target, season: s, moving, nowPos, planted }) {
    const fail = (reason, extra) => ({ ok: false, reason, ...(extra || {}) });
    const mine = { step: moving, crop, month, pos: target, isNew: true };
    if (isCutCrop(crop)) mine.off = target + 12;
    else {
        const bar = timelineCropBar(crop, month, target, 0);
        mine.off = bar.harvestAt !== null ? bar.harvestAt : bar.to;
    }
    const rest = chain.filter(c => !c.fallow && c.step !== moving).map(c => ({ ...c, pos: Math.floor(c.from) }));
    // On the field at the same time: a crop is sown in the month the one before comes off at the earliest.
    const hits = rest.filter(c => target < c.off && mine.off > c.pos);
    const noRoom = c => fail('timelineNoRoom', { reasonCrop: c.crop, reasonMonth: c.harvest });
    if (hits.length > 1) return noRoom(hits[0]);
    let kept = rest, replaces = '';
    if (hits.length) {
        const h = hits[0];
        if (h.step === 0 && planted) return fail('timelinePlanted');
        // Only a crop dropped on in its own season is replaced, not one running into it.
        if ((h.step === 0 && h.grass) || h.season !== s) return noRoom(h);
        kept = rest.filter(c => c !== h);
        replaces = h.crop;
    }
    const list = [...kept, mine].sort((a, b) => a.pos - b.pos);
    // This season's crop is the first: the field's own, or the new one in this season.
    const own = kept.find(c => c.step === 0);
    let current = null, pushes = '';
    if (moving === 0) {
        // Moved later: the first crop in this season (if any) is this season's.
        const first = list[0];
        current = (first === mine ? s : first.season) === 0 ? first : null;
    } else if (own && list[0] === own) current = own;
    else if (list[0] === mine && s === 0) {
        current = mine;
        if (own) pushes = own.crop;
    } else if (own) return noRoom(own);
    const ahead = current ? list.slice(1) : list;
    // As timelinePlanBars: nothing goes in before now.
    let cursor = Math.max(nowPos, 0, current ? current.off : 0);
    const steps = [];
    let step = current === mine ? 0 : null, fallows = 0;
    for (const c of ahead) {
        // Fallow years until the season it's sown in.
        let f = 0;
        if (timelineNextMonth(((c.pos % 12) + 12) % 12, cursor) < c.pos) f = Math.floor(c.pos / 12) - Math.floor(cursor / 12);
        for (let i = 0; i < f; i++) steps.push({ fallow: true });
        steps.push(c);
        if (c === mine) { step = steps.length; fallows = f; }
        cursor = c.off;
    }
    return { ok: true, free: true, current, steps, step, replaces, pushes, fallows, empties: moving === 0 && !current };
}

const fieldsTimelineEl = document.getElementById('fields-timeline');
if (fieldsTimelineEl) fieldsTimelineEl.addEventListener('click', e => {
    if (isEditMode) return;
    if (typeof timelineEditClick === 'function' && timelineEditClick(e)) return;
    const btn = e.target.closest('.field-open');
    if (btn) openFieldModal(parseInt(btn.dataset.idx, 10));
});

// Switching what the fields area shows slides the old view out and the new one
// in. Only on these clicks: a sync redrawing the plan stays still. `back` turns
// the direction round. The name goes on the two views for the switch alone, since
// it would make each of them a stacking context the rest of the time.
let fieldsViewSwitches = 0;
function switchFieldsView(update, back) {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!document.startViewTransition || reduced) { update(); return; }
    const root = document.documentElement;
    root.classList.add('is-fields-switching');
    root.dataset.viewDir = back ? 'back' : 'forward';
    fieldsViewSwitches++;
    const transition = document.startViewTransition(update);
    transition.ready.catch(() => { /* cut short by the next click */ });
    transition.finished.catch(() => {}).then(() => {
        fieldsViewSwitches--;
        if (!fieldsViewSwitches) root.classList.remove('is-fields-switching');
    });
}

const timelineAheadSwitchEl = document.getElementById('timeline-ahead-switch');
if (timelineAheadSwitchEl) timelineAheadSwitchEl.addEventListener('click', e => {
    const btn = e.target.closest('button[data-ahead]');
    if (!btn) return;
    const ahead = parseInt(btn.dataset.ahead, 10);
    if (ahead === timelineAheadYears()) return;
    switchFieldsView(() => {
        try { setSetting('timelineAhead', btn.dataset.ahead); } catch (err) { /* ignore */ }
        renderSeasonView();
    }, ahead < timelineAheadYears());
});

const timelineBoxEl = document.getElementById('fields-timeline');
if (timelineBoxEl) timelineBoxEl.addEventListener('click', e => {
    const hide = e.target.closest('#timeline-help-hide'), show = e.target.closest('#timeline-help-show');
    if (!hide && !show) return;
    setSetting('timelineHelpHidden', hide ? 'true' : 'false');
    renderSeasonView();
});

const fieldsViewSwitchEl = document.getElementById('fields-view-switch');
if (fieldsViewSwitchEl) fieldsViewSwitchEl.addEventListener('click', e => {
    const btn = e.target.closest('button[data-view]');
    if (!btn || btn.dataset.view === getFieldsViewMode()) return;
    const order = ['table', 'timeline'];
    const back = order.indexOf(btn.dataset.view) < order.indexOf(getFieldsViewMode());
    switchFieldsView(() => {
        fieldsViewMode = btn.dataset.view;
        try { setSetting('fieldsView', fieldsViewMode); } catch (err) { /* ignore */ }
        renderSeasonView();
    }, back);
});
