// Holiday look, 6 December – 15 January (the computer's local date): festive
// colours (red instead of amber, a deeper pine green), falling snow, a Santa hat
// on the logo's tractor, lights along the titlebar and a greeting under the
// logo. Switched by the date on its own; Settings → "Holiday look" turns it off,
// "Falling snow" turns off just the snow. Only looks: nothing here touches a
// farm. Loaded after renderer.js (uses getSetting, t, the start screen).
// splash.js keeps its own copy of the date check (holidayPeriod) — keep the two alike.

const HOLIDAY = {
    preview: false,   // Settings → Developer: on whatever the date
    offset: 0,        // ms added to the clock (developer preview of a date)
    applied: null,    // period last drawn
    timer: null
};

// 'christmas' (6–26 Dec), 'newyear' (27 Dec – 15 Jan) or null.
function holidayPeriod(date) {
    const m = date.getMonth(), d = date.getDate();
    if (m === 11 && d >= 6) return d <= 26 ? 'christmas' : 'newyear';
    if (m === 0 && d <= 15) return 'newyear';
    return null;
}

function holidayNow() {
    return new Date(Date.now() + HOLIDAY.offset);
}

function holidayCurrentPeriod() {
    return holidayPeriod(holidayNow()) || (HOLIDAY.preview ? 'christmas' : null);
}

function holidayIsOn() {
    if (!holidayCurrentPeriod()) return false;
    return HOLIDAY.preview || getSetting('holidayTheme') !== '0';
}

function holidayReducedMotion() {
    return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
}

// The year a New Year greeting wishes: the coming one in late December.
function holidayNewYear(date) {
    return date.getMonth() === 11 ? date.getFullYear() + 1 : date.getFullYear();
}

function holidayGreeting(period, date) {
    if (period === 'christmas') return t('holidayGreetChristmas');
    if (period === 'newyear') return t('holidayGreetNewYear').replace('{year}', holidayNewYear(date));
    return '';
}

// Santa hat in Logo.svg's coordinates: it sits on the tractor's cab roof
// (x 335–361, y ≈ 4) and flops back, the way the tractor drives.
const HOLIDAY_HAT_SVG = '<g class="holiday-hat-shape">'
    + '<path d="M338.5,2 Q341,-9 351,-12.5 Q356.5,-7 359.5,2 Z" fill="#C42630"/>'
    + '<path d="M351.5,-12.5 Q341,-15.5 333.5,-7.5 Q343,-10.5 353.5,-9.5 Z" fill="#C42630"/>'
    + '<rect x="336" y="-0.5" width="25.5" height="6.5" rx="3.2" fill="#FBF7EC"/>'
    + '<circle cx="333" cy="-6.8" r="3.4" fill="#FBF7EC"/></g>';

// ---- Decorations ------------------------------------------------------------

function holidayDecorate(period) {
    const wrapper = document.querySelector('#dashboard-view .logo-wrapper');
    if (wrapper && !wrapper.querySelector('.holiday-hat')) {
        // Same box as the logo image (same viewBox, full width), so the hat
        // lands on the tractor at any logo size.
        wrapper.insertAdjacentHTML('afterbegin',
            `<svg class="holiday-hat" viewBox="0 0 398.97 97.49" aria-hidden="true" focusable="false">${HOLIDAY_HAT_SVG}<rect class="holiday-logo-tractor" x="318" y="-16" width="72" height="68" fill="transparent"/></svg>`);
        wrapper.insertAdjacentHTML('beforeend', '<p class="holiday-greeting" aria-live="off"></p>');
        const tractor = wrapper.querySelector('.holiday-logo-tractor');
        if (tractor) tractor.addEventListener('click', () => { if (typeof holidayTractorDrive === 'function') holidayTractorDrive(); });
    }
    const greeting = wrapper && wrapper.querySelector('.holiday-greeting');
    if (greeting) greeting.textContent = holidayGreeting(period, holidayNow());

    const titlebar = document.querySelector('.titlebar');
    if (titlebar && !titlebar.querySelector('.holiday-garland')) {
        // A bulb every 36 px, enough for a 5K wide window; the rest is clipped.
        let bulbs = '';
        for (let i = 0; i < 150; i++) bulbs += `<span class="holiday-bulb" style="--i:${i}"></span>`;
        titlebar.insertAdjacentHTML('beforeend', `<div class="holiday-garland" aria-hidden="true">${bulbs}</div>`);
    }
}

// ---- Falling snow -------------------------------------------------------------
// One canvas over the whole window below the titlebar, under the dialogs, that
// lets every click through. Thick on the start screen, sparse and faint over a
// farm so it never hides a figure. ~30 frames a second, stopped while the
// window is hidden, never with reduced motion.

const holidaySnow = {
    canvas: null, ctx: null, flakes: [], raf: 0, last: 0,
    w: 0, h: 0, dpr: 1, start: true, checkedAt: 0
};

function holidaySnowWanted() {
    return holidayIsOn() && getSetting('holidaySnow') !== '0' && !holidayReducedMotion() && !document.hidden;
}

function holidayOnStartScreen() {
    const dash = document.getElementById('dashboard-view');
    return !!dash && dash.style.display !== 'none' && dash.offsetParent !== null;
}

function holidaySnowResize() {
    const c = holidaySnow.canvas;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    const w = c.clientWidth, h = c.clientHeight;
    holidaySnow.w = w; holidaySnow.h = h; holidaySnow.dpr = dpr;
    c.width = Math.max(1, Math.round(w * dpr));
    c.height = Math.max(1, Math.round(h * dpr));
    holidaySnow.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function holidaySnowTarget() {
    // Per 100 000 px² of window: a 1600 × 860 window gets ~110 on the start screen.
    const area = holidaySnow.w * holidaySnow.h / 100000;
    return Math.round(area * (holidaySnow.start ? 12 : 3.5));
}

function holidayNewFlake(anywhere) {
    const s = holidaySnow, start = s.start;
    const depth = Math.random();   // 0 far … 1 near
    return {
        x: Math.random() * s.w,
        y: anywhere ? Math.random() * s.h : -6 - Math.random() * 40,
        r: start ? 1.2 + depth * 2.8 : 0.9 + depth * 1.5,
        vy: 18 + depth * 38,
        drift: 6 + Math.random() * 14,
        phase: Math.random() * Math.PI * 2,
        a: start ? 0.55 + depth * 0.4 : 0.28 + depth * 0.3
    };
}

function holidaySnowFrame(ts) {
    const s = holidaySnow;
    s.raf = requestAnimationFrame(holidaySnowFrame);
    if (ts - s.last < 32) return;
    const dt = s.last ? Math.min(0.1, (ts - s.last) / 1000) : 0.033;
    s.last = ts;
    if (ts - s.checkedAt > 500) {
        s.checkedAt = ts;
        s.start = holidayOnStartScreen();
        if (s.canvas.clientWidth !== s.w || s.canvas.clientHeight !== s.h) holidaySnowResize();
    }
    const target = holidaySnowTarget();
    // More wanted (back on the start screen): new ones come in from the top.
    while (s.flakes.length < target) s.flakes.push(holidayNewFlake(false));
    const ctx = s.ctx;
    ctx.clearRect(0, 0, s.w, s.h);
    const t = ts / 1000;
    const keep = [];
    for (const f of s.flakes) {
        f.y += f.vy * dt;
        const x = f.x + Math.sin(t * 0.8 + f.phase) * f.drift;
        let landed = false;
        if (typeof holidayDriftCatch === 'function' && s.start) landed = holidayDriftCatch(x, f.y, f.r);
        if (landed || f.y > s.h + 6) {
            // Fewer wanted (moved into a farm): let it go instead of respawning.
            if (s.flakes.length > target && Math.random() < 0.5) continue;
            Object.assign(f, holidayNewFlake(false));
        }
        keep.push(f);
        ctx.globalAlpha = f.a;
        ctx.beginPath();
        ctx.arc(x, f.y, f.r, 0, Math.PI * 2);
        ctx.fillStyle = '#FFFFFF';
        ctx.fill();
        if (!s.start) {
            // A faint rim, so a flake still shows over the parchment cards.
            ctx.lineWidth = 0.6;
            ctx.strokeStyle = 'rgba(40, 62, 80, 0.35)';
            ctx.stroke();
        }
    }
    ctx.globalAlpha = 1;
    s.flakes = keep;
    if (typeof holidayDriftDraw === 'function' && s.start) holidayDriftDraw(ctx);
}

function holidaySnowStart() {
    const s = holidaySnow;
    if (!s.canvas) {
        s.canvas = document.createElement('canvas');
        s.canvas.id = 'holiday-snow';
        s.canvas.className = 'holiday-snow';
        s.canvas.setAttribute('aria-hidden', 'true');
        document.body.appendChild(s.canvas);
        s.ctx = s.canvas.getContext('2d');
    }
    s.canvas.hidden = false;
    holidaySnowResize();
    if (s.raf) return;
    s.start = holidayOnStartScreen();
    s.flakes = [];
    const target = holidaySnowTarget();
    for (let i = 0; i < target; i++) s.flakes.push(holidayNewFlake(true));
    s.last = 0;
    s.raf = requestAnimationFrame(holidaySnowFrame);
}

function holidaySnowStop() {
    const s = holidaySnow;
    if (s.raf) cancelAnimationFrame(s.raf);
    s.raf = 0;
    if (s.canvas) {
        s.ctx.clearRect(0, 0, s.w, s.h);
        s.canvas.hidden = true;
    }
}

function holidaySnowUpdate() {
    if (holidaySnowWanted()) holidaySnowStart();
    else holidaySnowStop();
}

// ---- Switching ----------------------------------------------------------------

// fromTimer: the minute tick, which runs the extras only when the period or
// the day changed (the year review reads every farm to draw its buttons).
function applyHoliday(fromTimer) {
    const period = holidayIsOn() ? holidayCurrentPeriod() : null;
    const root = document.documentElement;
    if (period) {
        root.dataset.holiday = period;
        holidayDecorate(period);
    } else {
        delete root.dataset.holiday;
    }
    const changed = HOLIDAY.applied !== period;
    HOLIDAY.applied = period;
    holidaySnowUpdate();
    const day = holidayNow().toDateString();
    if (fromTimer !== true || changed || HOLIDAY.extrasDay !== day) {
        HOLIDAY.extrasDay = day;
        holidayExtrasUpdate(period);
    }
    if (changed && typeof updateDiscordPresence === 'function') updateDiscordPresence();
    // The plan's timeline has a tree over December while it's on.
    if (changed && currentFarmId && plannerView && plannerView.style.display !== 'none' && !isEditMode) renderSeasonView();
}

// Hooks for the parts added on top (calendar, tractor, year review, New Year).
const HOLIDAY_EXTRAS = [];
function holidayExtrasUpdate(period) {
    HOLIDAY_EXTRAS.forEach(fn => {
        try { fn(period); } catch (e) { console.error('Holiday extra failed', e); }
    });
}

// Developer preview: on whatever the date, optionally at a chosen moment.
function holidaySetPreview(on, isoDate) {
    HOLIDAY.preview = !!on;
    // Without a date, outside the period: 15 December, so the calendar has doors open.
    if (on && !isoDate && !holidayPeriod(new Date())) isoDate = holidayDevDate('12-15');
    HOLIDAY.offset = on && isoDate ? new Date(isoDate).getTime() - Date.now() : 0;
    applyHoliday();
}

(function initHoliday() {
    const toggle = document.getElementById('holiday-toggle');
    const snowToggle = document.getElementById('holiday-snow-toggle');
    const sync = () => {
        if (toggle) toggle.checked = getSetting('holidayTheme') !== '0';
        if (snowToggle) {
            snowToggle.checked = getSetting('holidaySnow') !== '0';
            snowToggle.disabled = getSetting('holidayTheme') === '0';
        }
    };
    if (toggle) toggle.addEventListener('change', () => { setSetting('holidayTheme', toggle.checked ? '1' : '0'); sync(); applyHoliday(); });
    if (snowToggle) snowToggle.addEventListener('change', () => { setSetting('holidaySnow', snowToggle.checked ? '1' : '0'); applyHoliday(); });
    const settingsBtn = document.getElementById('app-settings-btn');
    if (settingsBtn) settingsBtn.addEventListener('click', sync);

    const devBtn = document.getElementById('holiday-dev-btn');
    const devDate = document.getElementById('holiday-dev-date');
    const devLabel = () => {
        if (!devBtn) return;
        devBtn.dataset.i18n = HOLIDAY.preview ? 'holidayDevPreviewOff' : 'holidayDevPreview';
        devBtn.textContent = t(devBtn.dataset.i18n);
    };
    if (devBtn) devBtn.addEventListener('click', () => {
        holidaySetPreview(!HOLIDAY.preview, devDate && devDate.value ? holidayDevDate(devDate.value) : null);
        devLabel();
    });
    if (devDate) devDate.addEventListener('change', () => {
        if (!devDate.value && !HOLIDAY.preview) return;
        holidaySetPreview(true, devDate.value ? holidayDevDate(devDate.value) : null);
        devLabel();
    });

    document.addEventListener('visibilitychange', () => holidaySnowUpdate());
    if (window.matchMedia) {
        const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
        if (mq.addEventListener) mq.addEventListener('change', () => holidaySnowUpdate());
    }
    // Language: the greeting and the extras' texts follow it.
    document.querySelectorAll('.lang-btn').forEach(btn => btn.addEventListener('click', () => {
        HOLIDAY.applied = undefined;
        applyHoliday();
    }));
    // Crossing into or out of the period (or Christmas into New Year) while open.
    HOLIDAY.timer = setInterval(() => applyHoliday(true), 60 * 1000);
    document.addEventListener('DOMContentLoaded', () => {
        // Run from the code only: FP_HOLIDAY=12-15 (or 12-31T23:58, 01-01, or 1 for
        // today) starts with the developer preview on, at that date.
        const dev = IS_DEV_BUILD && process.env.FP_HOLIDAY;
        if (dev) {
            holidaySetPreview(true, dev === '1' ? null : holidayDevDate(dev));
            devLabel();
        } else {
            applyHoliday();
        }
    });
})();

// "12-06" → that day this season (December of this year, January of the next),
// "12-31T23:58" with a time.
function holidayDevDate(value) {
    const now = new Date();
    const [md, time] = value.split('T');
    const [m, d] = md.split('-').map(Number);
    let year = now.getFullYear();
    if (now.getMonth() === 0 && m === 12) year--;          // in January, December was last year
    else if (now.getMonth() !== 0 && m === 1) year++;      // otherwise January is the next one
    const [hh, mm] = (time || '12:00').split(':').map(Number);
    return new Date(year, m - 1, d, hh, mm, 0).toISOString();
}
