// Holiday look, the start screen's scene (holiday.js draws the snow):
// - a tractor from the logo, hung with lights and pulling a Christmas tree,
//   drives along the bottom every few minutes; a click on the logo's tractor
//   sends it at once;
// - snow piles up slowly along the bottom of the window and on top of the
//   "My farms" card; a click on a drift scatters it.
// Only on the start screen, never with reduced motion. Loaded after holiday.js.

// ---- The tractor ---------------------------------------------------------------

const holidayTractor = { el: null, timer: null, driving: false };

// Built from Assets/Logo-color.svg (its third group is the tractor, wheels
// as sub-groups), so it stays the logo's tractor.
function holidayTractorSvg() {
    let tractor = '';
    try {
        const text = fs.readFileSync(path.join(__dirname, '..', '..', 'Assets', 'Logo-color.svg'), 'utf-8');
        const doc = new DOMParser().parseFromString(text, 'image/svg+xml').documentElement;
        const fills = {};
        for (const m of text.matchAll(/\.(cls-\d+)\s*\{\s*fill:\s*(#[0-9a-fA-F]{3,6})/g)) fills[m[1]] = m[2];
        const group = Array.from(doc.children).filter(n => n.nodeName === 'g')[2];
        if (!group) return null;
        // Each wheel group is the tyre and its fender: only the tyre turns.
        Array.from(group.children).forEach(ch => {
            const tyre = ch.nodeName === 'g' && ch.querySelector('path');
            if (tyre) tyre.setAttribute('class', ((tyre.getAttribute('class') || '') + ' holiday-run-wheel').trim());
        });
        // The logo styles paths by class; outside it they need the colour inline.
        group.querySelectorAll('[class]').forEach(n => {
            const cls = n.getAttribute('class').split(/\s+/).find(c => fills[c]);
            if (cls) n.setAttribute('fill', fills[cls]);
        });
        tractor = new XMLSerializer().serializeToString(group).replace(/ xmlns="[^"]*"/g, '');
    } catch (e) {
        return null;
    }
    // Lights: along the cab's back pillar and the bonnet.
    const lights = [[336, 10], [336, 17], [336, 24], [364, 20], [370, 20.5], [376, 21], [382, 22]]
        .map(([x, y], i) => `<circle class="holiday-run-light" cx="${x}" cy="${y}" r="1.7" style="--i:${i}"/>`).join('');
    // Trailer with a tree on it, behind the tractor (it drives to the right).
    const tree = '<g class="holiday-run-tree">'
        + '<rect x="276" y="22" width="6" height="8" fill="#6B4423"/>'
        + '<path d="M279,-14 L292,2 H285 L297,15 H289 L301,28 H257 L269,15 H261 L273,2 H266 Z" fill="#2F6B3F"/>'
        + '<path d="M279,-21 l1.6,3.4 3.7,.4 -2.8,2.5 .8,3.6 -3.3,-1.9 -3.3,1.9 .8,-3.6 -2.8,-2.5 3.7,-.4 Z" fill="#D9B14A"/>'
        + [[275, 2, 0], [284, 8, 1], [270, 17, 2], [288, 20, 3], [279, 13, 4], [264, 25, 5], [294, 26, 6]]
            .map(([x, y, i]) => `<circle class="holiday-run-light" cx="${x}" cy="${y}" r="1.8" style="--i:${i + 3}"/>`).join('')
        + '</g>';
    const trailer = '<path d="M312,33 L326,36" stroke="#3A2A1C" stroke-width="2.4"/>'
        + '<rect x="244" y="29" width="70" height="7" rx="1.5" fill="#8A1C23"/>'
        + '<g class="holiday-run-wheel"><circle cx="262" cy="42" r="7.5" fill="#F1E9D2"/><circle cx="262" cy="42" r="3.2" fill="#1C2A20"/></g>'
        + '<g class="holiday-run-wheel"><circle cx="296" cy="42" r="7.5" fill="#F1E9D2"/><circle cx="296" cy="42" r="3.2" fill="#1C2A20"/></g>';
    return `<svg viewBox="238 -28 154 80" aria-hidden="true" focusable="false"><g class="holiday-run-body">${trailer}${tree}${tractor}${lights}${HOLIDAY_HAT_SVG}</g></svg>`;
}

function holidayTractorDrive() {
    if (holidayTractor.driving || !holidayIsOn() || holidayReducedMotion() || !holidayOnStartScreen()) return false;
    if (!holidayTractor.el) {
        const svg = holidayTractorSvg();
        if (!svg) return false;
        holidayTractor.el = document.createElement('div');
        holidayTractor.el.className = 'holiday-run';
        holidayTractor.el.setAttribute('aria-hidden', 'true');
        holidayTractor.el.innerHTML = svg;
        document.body.appendChild(holidayTractor.el);
        holidayTractor.el.addEventListener('animationend', e => {
            if (e.target !== holidayTractor.el) return;
            holidayTractor.el.classList.remove('is-driving');
            holidayTractor.driving = false;
        });
    }
    holidayTractor.driving = true;
    holidayTractor.el.classList.remove('is-driving');
    void holidayTractor.el.offsetWidth;
    holidayTractor.el.classList.add('is-driving');
    return true;
}

// Every 3–5 minutes while the start screen is up and the window shown.
function holidayTractorSchedule(period) {
    clearTimeout(holidayTractor.timer);
    holidayTractor.timer = null;
    if (!period) {
        if (holidayTractor.el) holidayTractor.el.classList.remove('is-driving');
        holidayTractor.driving = false;
        return;
    }
    holidayTractor.timer = setTimeout(() => {
        if (!document.hidden) holidayTractorDrive();
        holidayTractorSchedule(HOLIDAY.applied);
    }, (180 + Math.random() * 120) * 1000);
}

// ---- Snow drifts -------------------------------------------------------------------
// Heights per 6 px column, in canvas pixels: along the bottom of the window and
// along the top edge of the "My farms" card. Each flake that lands adds a
// little, up to a limit; about an hour to a full drift.

const HOLIDAY_DRIFT_STEP = 6;
const holidayDrift = {
    ground: [], cap: [], card: null, cardAt: 0, bits: [],
    groundMax: 34, capMax: 16, groundBase: 4, capBase: 4
};

function holidayDriftCard() {
    const now = performance.now();
    if (now - holidayDrift.cardAt > 500) {
        holidayDrift.cardAt = now;
        const card = document.querySelector('#dashboard-view .white-card');
        const canvas = holidaySnow.canvas;
        if (card && canvas && card.offsetParent !== null) {
            const r = card.getBoundingClientRect(), c = canvas.getBoundingClientRect();
            // Inside the rounded corners only.
            const next = { left: r.left - c.left + 22, right: r.right - c.left - 22, top: r.top - c.top };
            const was = holidayDrift.card;
            if (!was || Math.abs(was.left - next.left) > 1 || Math.abs(was.right - next.right) > 1) holidayDrift.cap = [];
            holidayDrift.card = next;
        } else {
            holidayDrift.card = null;
        }
    }
    return holidayDrift.card;
}

function holidayDriftColumns(list, count, base) {
    while (list.length < count) list.push(base + Math.random() * 3);
    if (list.length > count) list.length = count;
    return list;
}

function holidayDriftAdd(list, i, max) {
    const add = (k, v) => { if (k >= 0 && k < list.length) list[k] = Math.min(max, list[k] + v); };
    add(i, 0.5);
    add(i - 1, 0.25);
    add(i + 1, 0.25);
}

// Called by the snow for each flake; true when it landed on a drift.
function holidayDriftCatch(x, y) {
    const s = holidaySnow, d = holidayDrift;
    const ground = holidayDriftColumns(d.ground, Math.ceil(s.w / HOLIDAY_DRIFT_STEP) + 1, d.groundBase);
    const gi = Math.floor(x / HOLIDAY_DRIFT_STEP);
    if (gi >= 0 && gi < ground.length && y >= s.h - ground[gi]) {
        holidayDriftAdd(ground, gi, d.groundMax);
        return true;
    }
    const card = holidayDriftCard();
    if (card && x > card.left && x < card.right) {
        const cap = holidayDriftColumns(d.cap, Math.ceil((card.right - card.left) / HOLIDAY_DRIFT_STEP) + 1, d.capBase);
        const ci = Math.floor((x - card.left) / HOLIDAY_DRIFT_STEP);
        const top = card.top - cap[ci];
        if (y >= top && y <= card.top + 6) {
            holidayDriftAdd(cap, ci, d.capMax);
            return true;
        }
    }
    return false;
}

// A smooth white heap through the column heights, from a baseline up.
function holidayDriftPath(ctx, x0, baseY, heights) {
    ctx.beginPath();
    ctx.moveTo(x0, baseY);
    let px = x0, py = baseY - heights[0];
    ctx.lineTo(px, py);
    for (let i = 1; i < heights.length; i++) {
        const x = x0 + i * HOLIDAY_DRIFT_STEP, y = baseY - heights[i];
        ctx.quadraticCurveTo(px, py, (px + x) / 2, (py + y) / 2);
        px = x; py = y;
    }
    ctx.lineTo(px, py);
    ctx.lineTo(px, baseY);
    ctx.closePath();
}

function holidayDriftDraw(ctx) {
    const s = holidaySnow, d = holidayDrift;
    ctx.save();
    ctx.fillStyle = '#FBF7EC';
    ctx.shadowColor = 'rgba(10, 20, 16, 0.35)';
    ctx.shadowBlur = 6;
    ctx.shadowOffsetY = -1;
    if (d.ground.length) {
        holidayDriftPath(ctx, 0, s.h + 1, d.ground);
        ctx.fill();
    }
    const card = holidayDriftCard();
    if (card && d.cap.length) {
        holidayDriftPath(ctx, card.left, card.top + 3, d.cap);
        ctx.fill();
    }
    ctx.restore();
    // Scattered snow: flies up and falls back.
    if (d.bits.length) {
        ctx.fillStyle = '#FFFFFF';
        d.bits = d.bits.filter(b => {
            b.vy += 0.5;
            b.x += b.vx;
            b.y += b.vy;
            b.life--;
            ctx.globalAlpha = Math.max(0, Math.min(1, b.life / 30));
            ctx.beginPath();
            ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
            ctx.fill();
            return b.life > 0 && b.y < s.h + 10;
        });
        ctx.globalAlpha = 1;
    }
}

// Knocks the drift around a click down to its base, as a puff of snow.
function holidayDriftScatter(list, i0, x0, baseY, base) {
    let scattered = false;
    for (let i = Math.max(0, i0 - 10); i < Math.min(list.length, i0 + 11); i++) {
        const extra = list[i] - base;
        if (extra <= 1) continue;
        scattered = true;
        const x = x0 + i * HOLIDAY_DRIFT_STEP;
        for (let k = 0; k < Math.min(4, Math.ceil(extra / 3)); k++) {
            holidayDrift.bits.push({ x: x + Math.random() * HOLIDAY_DRIFT_STEP, y: baseY - Math.random() * list[i],
                vx: (Math.random() - 0.5) * 3, vy: -3 - Math.random() * 5, r: 1.2 + Math.random() * 1.8, life: 45 + Math.random() * 25 });
        }
        list[i] = base + Math.random() * 2;
    }
    return scattered;
}

function holidayDriftClick(e) {
    if (!holidaySnow.raf || !holidaySnow.start || !holidaySnow.canvas) return;
    const c = holidaySnow.canvas.getBoundingClientRect();
    const x = e.clientX - c.left, y = e.clientY - c.top;
    const d = holidayDrift;
    const gi = Math.floor(x / HOLIDAY_DRIFT_STEP);
    if (gi >= 0 && gi < d.ground.length && y >= holidaySnow.h - d.ground[gi] - 4) {
        holidayDriftScatter(d.ground, gi, 0, holidaySnow.h, d.groundBase);
        return;
    }
    const card = holidayDriftCard();
    if (card && x > card.left && x < card.right && d.cap.length) {
        const ci = Math.floor((x - card.left) / HOLIDAY_DRIFT_STEP);
        if (ci < d.cap.length && y >= card.top - d.cap[ci] - 4 && y <= card.top + 2) holidayDriftScatter(d.cap, ci, card.left, card.top, d.capBase);
    }
}

(function initHolidayScene() {
    document.addEventListener('mousedown', holidayDriftClick, true);
    HOLIDAY_EXTRAS.push(period => {
        // Scheduled once per change of period; kept running otherwise.
        if (!!period !== !!holidayTractor.timer) holidayTractorSchedule(period);
    });
})();
