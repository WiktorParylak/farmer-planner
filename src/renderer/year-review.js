// Your year on the farm, 27 December – 15 January, part of the holiday look
// (holiday.js): a few cards about the calendar year that is ending — the
// in-game months played, the fields, the money, the animals — and one card to
// save as a picture. Counted only from what the farm already keeps: monthly.json
// (a row per in-game month, stamped with the real date it was read) and the
// field log. Reads, never writes. Loaded after holiday.js and field-log.js.

const yearReview = { farmId: null, year: null, slides: [], at: 0 };

// The calendar year looked back on: this one in December, last one in January.
function yearReviewYear(date) {
    return date.getMonth() === 11 ? date.getFullYear() : date.getFullYear() - 1;
}

function yearReviewActive(date) {
    return holidayIsOn() && holidayPeriod(date) === 'newyear';
}

// Everything the cards show, or null when the farm has no month from that year.
// rows: monthly.json; log: field_log.json (or null).
function yearReviewStats(rows, log, year) {
    const stamp = r => (r && r.recordedAt ? new Date(r.recordedAt) : null);
    const inYear = (rows || []).filter(r => { const d = stamp(r); return d && d.getFullYear() === year; });
    if (!inYear.length) return null;
    const before = (rows || []).filter(r => { const d = stamp(r); return d && d.getFullYear() < year; }).slice(-1)[0] || null;
    const first = inYear[0], last = inYear[inYear.length - 1];

    const cats = {};
    inYear.forEach(r => Object.values(r.financeDays || {}).forEach(c => finAddCats(cats, c)));
    const money = Object.keys(cats).length ? finSummary(cats) : null;

    // Field log events between the last month before the year and the last one in it.
    const dayFrom = before && before.gameDay != null ? before.gameDay : -Infinity;
    const dayTo = last.gameDay != null ? last.gameDay : Infinity;
    const events = log && Array.isArray(log.events) ? log.events.filter(e => e.day > dayFrom && e.day <= dayTo) : [];
    const crops = {};
    let harvested = 0, sown = 0, mown = 0, lost = 0;
    events.forEach(e => {
        const ha = e.ha || 0;
        if (e.type === 'harvest' && e.crop) { harvested += ha; crops[e.crop] = (crops[e.crop] || 0) + ha; }
        else if (e.type === 'sow') sown += ha;
        else if (e.type === 'mow') mown += ha;
        else if (e.type === 'withered' || e.type === 'cleared') lost += ha;
    });
    const topCrops = Object.keys(crops).map(crop => ({ crop, ha: crops[crop] })).sort((a, b) => b.ha - a.ha);

    const animals = inYear.map(r => r.animals || 0);
    return {
        year,
        months: new Set(inYear.map(r => r.period)).size,
        from: { month: first.month, year: first.gameYear },
        to: { month: last.month, year: last.gameYear },
        balanceStart: before ? before.balance : first.balance,
        balanceEnd: last.balance,
        money,
        fields: events.length ? { jobs: events.length, worked: new Set(events.map(e => e.id)).size, harvested, sown, mown, lost, topCrops } : null,
        animals: Math.max(...animals) > 0 ? { now: animals[animals.length - 1], start: before ? before.animals || 0 : animals[0], most: Math.max(...animals) } : null
    };
}

function yearReviewFarm() {
    const farms = getAllFarms();
    return farms.find(f => f.id === yearReview.farmId) || null;
}

function yrNum(v, digits = 0) {
    return Number(v || 0).toLocaleString(FIN_LOCALE(), { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

function yrMonthText(p) {
    return t('yrMonthYear').replace('{month}', translateMonth(p.month || '')).replace('{n}', p.year != null ? p.year : '?');
}

// The cards, as HTML. The last one is the one saved as a picture.
function yearReviewSlides(farm, stats, year) {
    const name = escapeHtml(farm ? farm.name : '');
    if (!stats) {
        return [`<div class="yr-slide yr-slide--intro">
            <span class="yr-kicker">${escapeHtml(t('yrKicker'))}</span>
            <span class="yr-big">${year}</span>
            <h4 class="yr-title">${escapeHtml(t('yrEmptyTitle'))}</h4>
            <p class="yr-text">${escapeHtml(t('yrEmptyBody').replace('{year}', year))}</p>
        </div>`];
    }
    const slides = [];
    slides.push(`<div class="yr-slide yr-slide--intro">
        <span class="yr-kicker">${escapeHtml(t('yrKicker'))}</span>
        <span class="yr-big">${year}</span>
        <h4 class="yr-title">${name}</h4>
        <p class="yr-text"><strong class="yr-num">${stats.months}</strong> ${escapeHtml(t('yrMonthsPlayed'))}</p>
        <p class="yr-sub">${escapeHtml(t('yrSpan').replace('{from}', yrMonthText(stats.from)).replace('{to}', yrMonthText(stats.to)))}</p>
    </div>`);

    if (stats.fields) {
        const f = stats.fields, top = f.topCrops.slice(0, 4);
        const max = top.length ? top[0].ha : 1;
        slides.push(`<div class="yr-slide">
            <span class="yr-kicker"><i class="fa-solid fa-wheat-awn" aria-hidden="true"></i> ${escapeHtml(t('yrFieldsTitle'))}</span>
            <span class="yr-big">${yrNum(f.harvested, 1)} <small>ha</small></span>
            <p class="yr-text">${escapeHtml(t('yrHarvested'))}</p>
            ${top.length ? `<ul class="yr-bars">${top.map(c => `<li><span class="yr-bar-label">${escapeHtml(translateCropName(c.crop))}</span>
                <span class="yr-bar"><span style="width:${Math.max(4, Math.round(c.ha / max * 100))}%"></span></span><span class="yr-bar-val">${yrNum(c.ha, 1)} ha</span></li>`).join('')}</ul>` : ''}
            <div class="yr-facts">
                <span><strong>${yrNum(f.sown, 1)} ha</strong> ${escapeHtml(t('yrSown'))}</span>
                <span><strong>${f.jobs}</strong> ${escapeHtml(t('yrJobs').replace('{n}', f.worked))}</span>
                ${f.mown > 0 ? `<span><strong>${yrNum(f.mown, 1)} ha</strong> ${escapeHtml(t('yrMown'))}</span>` : ''}
            </div>
        </div>`);
    }

    const change = stats.balanceEnd - stats.balanceStart;
    slides.push(`<div class="yr-slide">
        <span class="yr-kicker"><i class="fa-solid fa-coins" aria-hidden="true"></i> ${escapeHtml(t('yrMoneyTitle'))}</span>
        <span class="yr-big ${change >= 0 ? 'is-up' : 'is-down'}">${escapeHtml(finSigned(change))}</span>
        <p class="yr-text">${escapeHtml(t('yrBalanceChange').replace('{from}', finMoney(stats.balanceStart)).replace('{to}', finMoney(stats.balanceEnd)))}</p>
        ${stats.money ? `<div class="yr-facts">
            <span><strong>${escapeHtml(finMoney(stats.money.income))}</strong> ${escapeHtml(t('yrIncome'))}</span>
            <span><strong>${escapeHtml(finMoney(stats.money.cost))}</strong> ${escapeHtml(t('yrCosts'))}</span>
            <span><strong>${escapeHtml(finSigned(stats.money.profit))}</strong> ${escapeHtml(t('yrProfit'))}</span>
        </div>` : `<p class="yr-sub">${escapeHtml(t('yrNoFinance'))}</p>`}
    </div>`);

    if (stats.animals) {
        const a = stats.animals, delta = a.now - a.start;
        slides.push(`<div class="yr-slide">
            <span class="yr-kicker"><i class="fa-solid fa-paw" aria-hidden="true"></i> ${escapeHtml(t('yrAnimalsTitle'))}</span>
            <span class="yr-big">${yrNum(a.now)}</span>
            <p class="yr-text">${escapeHtml(t('yrAnimalsNow'))}</p>
            <div class="yr-facts">
                <span><strong>${delta > 0 ? '+' : delta < 0 ? '−' : ''}${yrNum(Math.abs(delta))}</strong> ${escapeHtml(t('yrAnimalsDelta'))}</span>
                <span><strong>${yrNum(a.most)}</strong> ${escapeHtml(t('yrAnimalsMost'))}</span>
            </div>
        </div>`);
    }

    const facts = [
        [stats.months, t('yrMonthsPlayed')],
        stats.fields ? [`${yrNum(stats.fields.harvested, 1)} ha`, t('yrHarvested')] : null,
        stats.fields && stats.fields.topCrops.length ? [translateCropName(stats.fields.topCrops[0].crop), t('yrTopCrop')] : null,
        [finSigned(change), t('yrBalance')],
        stats.money ? [finMoney(stats.money.income), t('yrIncome')] : null,
        stats.animals ? [yrNum(stats.animals.now), t('yrAnimalsNow')] : null
    ].filter(Boolean);
    slides.push(`<div class="yr-slide yr-slide--card">
        <div class="yr-card" id="yr-card">
            <div class="yr-card-head">
                <span class="yr-card-year">${year}</span>
                <span class="yr-card-farm">${name}</span>
            </div>
            <div class="yr-card-grid">${facts.map(([v, l]) => `<div class="yr-card-fact"><strong>${escapeHtml(String(v))}</strong><span>${escapeHtml(l)}</span></div>`).join('')}</div>
            <div class="yr-card-foot"><span>${escapeHtml(t('holidayGreetNewYear').replace('{year}', year + 1))}</span><span class="yr-card-brand">Farmer Planner</span></div>
        </div>
    </div>`);
    return slides;
}

function yearReviewRender() {
    const body = document.getElementById('yr-body');
    const dots = document.getElementById('yr-dots');
    if (!body || !dots) return;
    const n = yearReview.slides.length, at = yearReview.at;
    body.innerHTML = yearReview.slides[at] || '';
    dots.innerHTML = yearReview.slides.map((s, i) => `<span class="yr-dot${i === at ? ' is-active' : ''}"></span>`).join('');
    document.getElementById('yr-prev').disabled = at === 0;
    const next = document.getElementById('yr-next');
    next.hidden = at >= n - 1;
    const save = document.getElementById('yr-save');
    save.hidden = !(at === n - 1 && body.querySelector('#yr-card'));
    const slide = body.querySelector('.yr-slide');
    if (slide && !holidayReducedMotion()) slide.classList.add('is-entering');
}

function yearReviewGo(step) {
    const at = Math.max(0, Math.min(yearReview.slides.length - 1, yearReview.at + step));
    if (at === yearReview.at) return;
    yearReview.at = at;
    yearReviewRender();
}

function yearReviewLoad() {
    const farm = yearReviewFarm();
    const year = yearReview.year;
    const stats = farm ? yearReviewStats(loadMonthlyHistory(farm), loadFieldLog(farm), year) : null;
    yearReview.slides = yearReviewSlides(farm, stats, year);
    yearReview.at = 0;
    document.getElementById('yr-title').textContent = t('yrTitle').replace('{year}', year);
    yearReviewRender();
}

function openYearReview(farmId) {
    const modal = document.getElementById('year-review-modal');
    if (!modal) return;
    const farms = getAllFarms();
    if (!farms.length) return;
    yearReview.year = yearReviewYear(holidayNow());
    yearReview.farmId = farms.some(f => f.id === farmId) ? farmId : (typeof adventFarmId === 'function' ? adventFarmId() : farms[0].id);
    const select = document.getElementById('yr-farm');
    select.innerHTML = farms.map(f => `<option value="${escapeHtml(String(f.id))}">${escapeHtml(f.name)}</option>`).join('');
    select.value = String(yearReview.farmId);
    select.hidden = farms.length < 2;
    yearReviewLoad();
    openModal(modal);
    document.getElementById('yr-next').focus();
}

async function yearReviewSaveImage() {
    const card = document.getElementById('yr-card');
    const farm = yearReviewFarm();
    if (!card) return false;
    const r = card.getBoundingClientRect();
    const png = await ipcRenderer.invoke('capture-rect', { x: r.left, y: r.top, width: r.width, height: r.height });
    const safeName = ((farm && farm.name) || 'farm').replace(/[/\\?%*:|"<>]/g, '-');
    const result = await ipcRenderer.invoke('show-save-dialog', {
        title: t('yrSave'),
        defaultPath: `Farmer Planner - ${safeName} ${yearReview.year}.png`,
        filters: [{ name: 'PNG', extensions: ['png'] }]
    });
    if (result.canceled || !result.filePath) return false;
    try {
        fs.writeFileSync(result.filePath, Buffer.from(png));
        showAutoSyncToast(t('yrSaved'), 4000);
        return true;
    } catch (e) {
        await showNotice(t('yrSave'), t('yrSaveError'), true);
        return false;
    }
}

function yearReviewRenderButtons() {
    const active = yearReviewActive(holidayNow()) && getAllFarms().length > 0;
    const btn = document.getElementById('year-review-btn');
    if (btn) {
        btn.hidden = !active;
        const label = btn.querySelector('span');
        if (label) label.textContent = t('yrBtn').replace('{year}', yearReviewYear(holidayNow()));
    }
    const side = document.getElementById('year-review-side');
    if (side) {
        side.hidden = !active;
        const label = side.querySelector('.sidebar-item-label');
        const text = t('yrBtn').replace('{year}', yearReviewYear(holidayNow()));
        if (label) label.textContent = text;
        side.title = text;
    }
}

(function initYearReview() {
    const btn = document.getElementById('year-review-btn');
    if (btn) btn.addEventListener('click', () => openYearReview(null));
    const side = document.getElementById('year-review-side');
    if (side) side.addEventListener('click', () => openYearReview(currentFarmId));
    const modal = document.getElementById('year-review-modal');
    if (!modal) return;
    document.getElementById('yr-prev').addEventListener('click', () => yearReviewGo(-1));
    document.getElementById('yr-next').addEventListener('click', () => yearReviewGo(1));
    document.getElementById('yr-close').addEventListener('click', () => closeModal(modal));
    document.getElementById('yr-save').addEventListener('click', () => yearReviewSaveImage());
    document.getElementById('yr-farm').addEventListener('change', e => {
        yearReview.farmId = getAllFarms().map(f => f.id).find(id => String(id) === e.target.value);
        yearReviewLoad();
    });
    modal.addEventListener('click', e => { if (e.target === modal) closeModal(modal); });
    modal.addEventListener('keydown', e => {
        if (e.target && e.target.tagName === 'SELECT') return;
        if (e.key === 'ArrowRight') { e.preventDefault(); yearReviewGo(1); }
        else if (e.key === 'ArrowLeft') { e.preventDefault(); yearReviewGo(-1); }
        else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeModal(modal); }
    });
    HOLIDAY_EXTRAS.push(() => yearReviewRenderButtons());
})();
