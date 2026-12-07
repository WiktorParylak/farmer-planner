// New Year, part of the holiday look (holiday.js): from 23:55 on 31 December a
// countdown at the top of the window, at midnight fireworks with the greeting;
// on the first start on 1 January (before 20:00) the fireworks once more, if
// the app wasn't open at midnight. Shown once a year (setting fireworksShown =
// the year). A click or a key ends them; with reduced motion only the greeting.
// Loaded after holiday.js.

const fireworks = { canvas: null, ctx: null, raf: 0, rockets: [], sparks: [], until: 0, nextLaunch: 0, lastLeft: null, sessionYear: null, banner: null };
const FIREWORKS_COLORS = ['#FF5A5F', '#D9B14A', '#FFE7A3', '#7CD992', '#6EC1F0', '#FFFFFF'];
const FIREWORKS_MS = 6500;

// Seconds left to midnight from 23:55 on 31 December, else null.
function fireworksCountdown(date) {
    if (date.getMonth() !== 11 || date.getDate() !== 31) return null;
    const midnight = new Date(date.getFullYear() + 1, 0, 1, 0, 0, 0).getTime();
    const left = Math.ceil((midnight - date.getTime()) / 1000);
    return left > 0 && left <= 5 * 60 ? left : null;
}

// The first start on 1 January, before 20:00, when not shown yet this year.
function fireworksDueAtStart(date, shownYear) {
    return date.getMonth() === 0 && date.getDate() === 1 && date.getHours() < 20 && String(shownYear) !== String(date.getFullYear());
}

function fireworksMarkShown(year) {
    fireworks.sessionYear = year;
    // A developer preview doesn't use up the real one.
    if (!HOLIDAY.preview) setSetting('fireworksShown', String(year));
}

function fireworksLaunch(w, h) {
    fireworks.rockets.push({
        x: w * (0.15 + Math.random() * 0.7), y: h + 10,
        vx: (Math.random() - 0.5) * 1.6, vy: -(9 + Math.random() * 4),
        burstAt: h * (0.18 + Math.random() * 0.3),
        color: FIREWORKS_COLORS[Math.floor(Math.random() * FIREWORKS_COLORS.length)]
    });
}

function fireworksBurst(r) {
    const n = 60 + Math.floor(Math.random() * 40);
    const second = Math.random() < 0.4 ? FIREWORKS_COLORS[Math.floor(Math.random() * FIREWORKS_COLORS.length)] : r.color;
    for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2, speed = 2 + Math.random() * 3.5;
        fireworks.sparks.push({ x: r.x, y: r.y, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed, life: 55 + Math.random() * 30, color: i % 2 ? second : r.color });
    }
}

function fireworksFrame(ts) {
    const f = fireworks, c = f.canvas, ctx = f.ctx;
    const w = c.clientWidth, h = c.clientHeight;
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    // Trails: fade what was drawn instead of clearing it.
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = 'rgba(0, 0, 0, 0.22)';
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'lighter';
    if (ts < f.until && ts >= f.nextLaunch) {
        fireworksLaunch(w, h);
        if (Math.random() < 0.35) fireworksLaunch(w, h);
        f.nextLaunch = ts + 280 + Math.random() * 380;
    }
    f.rockets = f.rockets.filter(r => {
        r.x += r.vx; r.y += r.vy; r.vy += 0.12;
        ctx.fillStyle = r.color;
        ctx.beginPath(); ctx.arc(r.x, r.y, 2.2, 0, Math.PI * 2); ctx.fill();
        if (r.y <= r.burstAt || r.vy >= 0) { fireworksBurst(r); return false; }
        return true;
    });
    f.sparks = f.sparks.filter(s => {
        s.x += s.vx; s.y += s.vy; s.vx *= 0.97; s.vy = s.vy * 0.97 + 0.06; s.life--;
        ctx.globalAlpha = Math.max(0, Math.min(1, s.life / 40));
        ctx.fillStyle = s.color;
        ctx.beginPath(); ctx.arc(s.x, s.y, 1.8, 0, Math.PI * 2); ctx.fill();
        return s.life > 0;
    });
    ctx.globalAlpha = 1;
    if (ts < f.until || f.rockets.length || f.sparks.length) f.raf = requestAnimationFrame(fireworksFrame);
    else fireworksStop();
}

function fireworksBanner(text) {
    if (!fireworks.banner) {
        fireworks.banner = document.createElement('div');
        fireworks.banner.className = 'fireworks-banner';
        fireworks.banner.setAttribute('role', 'status');
        document.body.appendChild(fireworks.banner);
    }
    fireworks.banner.textContent = text;
    fireworks.banner.classList.remove('is-shown');
    void fireworks.banner.offsetWidth;
    fireworks.banner.classList.add('is-shown');
}

function fireworksStop() {
    const f = fireworks;
    if (f.raf) cancelAnimationFrame(f.raf);
    f.raf = 0;
    f.rockets = []; f.sparks = [];
    if (f.canvas) { f.ctx.clearRect(0, 0, f.canvas.width, f.canvas.height); f.canvas.hidden = true; }
    if (f.banner) f.banner.classList.remove('is-shown');
    document.removeEventListener('mousedown', fireworksStop, true);
    document.removeEventListener('keydown', fireworksStop, true);
}

function fireworksShow() {
    const now = holidayNow();
    fireworksMarkShown(now.getFullYear());
    fireworksBanner(t('holidayGreetNewYear').replace('{year}', now.getMonth() === 11 ? now.getFullYear() + 1 : now.getFullYear()));
    if (holidayReducedMotion()) {
        setTimeout(() => { if (fireworks.banner) fireworks.banner.classList.remove('is-shown'); }, 4000);
        return;
    }
    const f = fireworks;
    if (!f.canvas) {
        f.canvas = document.createElement('canvas');
        f.canvas.className = 'fireworks-canvas';
        f.canvas.setAttribute('aria-hidden', 'true');
        document.body.appendChild(f.canvas);
        f.ctx = f.canvas.getContext('2d');
    }
    f.canvas.hidden = false;
    const ts = performance.now();
    f.until = ts + FIREWORKS_MS;
    f.nextLaunch = ts;
    if (!f.raf) f.raf = requestAnimationFrame(fireworksFrame);
    // Any click or key ends it (and still does what it was meant to).
    setTimeout(() => {
        document.addEventListener('mousedown', fireworksStop, true);
        document.addEventListener('keydown', fireworksStop, true);
    }, 300);
}

function fireworksRenderCountdown(left) {
    let pill = document.getElementById('fireworks-countdown');
    if (left == null) { if (pill) pill.hidden = true; return; }
    if (!pill) {
        pill = document.createElement('div');
        pill.id = 'fireworks-countdown';
        pill.className = 'fireworks-countdown';
        document.body.appendChild(pill);
    }
    pill.hidden = false;
    const m = Math.floor(left / 60), s = left % 60;
    pill.textContent = t('fireworksCountdown').replace('{time}', `${m}:${String(s).padStart(2, '0')}`);
}

function fireworksTick() {
    const on = holidayIsOn();
    const now = holidayNow();
    const left = on ? fireworksCountdown(now) : null;
    fireworksRenderCountdown(left);
    // Midnight came while the app was open.
    if (on && fireworks.lastLeft != null && left == null && now.getMonth() === 0 && fireworks.sessionYear !== now.getFullYear()) fireworksShow();
    fireworks.lastLeft = left;
}

// A window or the tutorial is open (the language window at the first start):
// the fireworks wait for it instead of covering it.
function fireworksBlocked() {
    if (typeof tut !== 'undefined' && tut.active) return true;
    return [...document.querySelectorAll('.modal')].some(m => m.style.display === 'flex');
}

function fireworksCheckStart() {
    if (!holidayIsOn()) return;
    if (fireworksBlocked()) { setTimeout(fireworksCheckStart, 2000); return; }
    const now = holidayNow();
    if (fireworks.sessionYear === now.getFullYear()) return;
    if (fireworksDueAtStart(now, HOLIDAY.preview ? null : getSetting('fireworksShown'))) fireworksShow();
}

(function initFireworks() {
    setInterval(fireworksTick, 1000);
    // After the start-up animation.
    document.addEventListener('DOMContentLoaded', () => setTimeout(fireworksCheckStart, 3800));
    // The developer preview of 1 January.
    HOLIDAY_EXTRAS.push(() => { if (HOLIDAY.preview) fireworksCheckStart(); });
})();
