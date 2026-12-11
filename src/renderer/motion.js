// Small motion helpers shared by the views: lists coming in one after another,
// a sliding marker under the active tab, numbers counting to a new value and
// short success / error cues. Everything is instant with reduced motion
// (Windows' "Animation effects" off) and in the test runs (data-motion="off"
// on <html>, set in renderer.js), so tests and screenshots see final states.
// Loaded before renderer.js: only constants and functions at the top level.

const MOTION_STAGGER_MAX = 12;
const MOTION_COUNT_MS = 420;

function motionOff() {
    return document.documentElement.dataset.motion === 'off'
        || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

// Restarts a CSS animation class on an element.
function motionReplay(el, cls) {
    if (!el) return;
    el.classList.remove(cls);
    void el.offsetWidth;
    el.classList.add(cls);
}

// The same for many elements with one layout pass (long lists, chart parts).
// Each loses the class once its animation ends; `then` runs after that.
function motionReplayAll(els, cls, then) {
    if (!els.length) return;
    els.forEach(el => el.classList.remove(cls));
    void document.body.offsetWidth;
    els.forEach(el => {
        el.classList.add(cls);
        motionClearOnEnd(el, cls, then && (() => then(el)));
    });
}

// Sets the stagger index (--i) and replays `cls` on a list of elements.
function motionStaggerAll(els, cls) {
    els.forEach((el, i) => el.style.setProperty('--i', Math.min(i, MOTION_STAGGER_MAX)));
    motionReplayAll(els, cls, el => el.style.removeProperty('--i'));
}

// Replays the view-in motion on a view that just came up.
function playViewEnter(el) {
    motionReplay(el, 'view-enter');
}

// The items of a list rise in one after another: the first MOTION_STAGGER_MAX
// get a growing delay (--i), the rest come in together with the last of them.
function motionStagger(container, selector) {
    if (!container || motionOff()) return;
    motionStaggerAll([...(selector ? container.querySelectorAll(selector) : container.children)], 'stagger-in');
}

// A number goes from the value it showed last to `to`. `format` turns a number
// into the text shown. The first time (nothing shown yet), with reduced motion
// or when the value didn't change, the final text is written at once.
function motionCountUp(el, to, format) {
    if (!el) return;
    const fmt = format || (v => String(Math.round(v)));
    const from = el._fpValue;
    el._fpValue = to;
    if (el._fpRaf) { cancelAnimationFrame(el._fpRaf); el._fpRaf = null; }
    if (typeof from !== 'number' || !isFinite(from) || !isFinite(to) || from === to || motionOff()) {
        el.textContent = fmt(to);
        return;
    }
    const start = performance.now();
    const step = now => {
        const p = Math.min(1, (now - start) / MOTION_COUNT_MS);
        const k = 1 - Math.pow(1 - p, 3);
        el.textContent = p < 1 ? fmt(from + (to - from) * k) : fmt(to);
        el._fpRaf = p < 1 ? requestAnimationFrame(step) : null;
    };
    el.textContent = fmt(from);
    el._fpRaf = requestAnimationFrame(step);
}

// Tab rows get a pill under the active tab that slides to the tab picked.
// Most rows are rebuilt with their panel, so where the pill was is kept per
// row (its classes and label), and a row that wasn't on screen at the last
// look starts with the pill in place instead of sliding in from an old tab.
const MOTION_TAB_ROWS = '.view-tabs, .settings-tabs, .livestock-tabs';
const MOTION_TAB_ACTIVE = ':scope > .is-active, :scope > [aria-selected="true"]';
let motionTabPrev = new Map();

function motionTabKey(row, i) {
    return row.className.replace(/\s*has-seg-thumb/, '') + '|' + (row.getAttribute('aria-label') || '') + '|' + i;
}

function motionSegment(row, activeEl, prev, thumbClass, rowClass) {
    const cls = thumbClass || 'seg-thumb';
    let thumb = row.querySelector(':scope > .' + cls);
    if (!thumb) {
        thumb = document.createElement('span');
        thumb.className = cls;
        thumb.setAttribute('aria-hidden', 'true');
        row.append(thumb);
    }
    row.classList.add(rowClass || 'has-seg-thumb');
    const to = { x: activeEl.offsetLeft, y: activeEl.offsetTop, w: activeEl.offsetWidth, h: activeEl.offsetHeight };
    const same = r => r && r.x === to.x && r.y === to.y && r.w === to.w && r.h === to.h;
    const place = r => {
        thumb.style.transform = `translate(${r.x}px, ${r.y}px)`;
        thumb.style.width = r.w + 'px';
        thumb.style.height = r.h + 'px';
    };
    if (thumb._at && same(thumb._at)) return to;
    const from = thumb._at || prev;
    thumb._at = to;
    thumb.classList.remove('is-moving');
    if (!from || same(from) || motionOff()) { place(to); return to; }
    place(from);
    void thumb.offsetWidth;
    thumb.classList.add('is-moving');
    place(to);
    return to;
}

function motionTabsScan() {
    const next = new Map();
    const counts = {};
    document.querySelectorAll(MOTION_TAB_ROWS).forEach(row => {
        if (!row.offsetParent) return;
        const base = motionTabKey(row, 0);
        counts[base] = (counts[base] || 0) + 1;
        const key = motionTabKey(row, counts[base]);
        const active = row.querySelector(MOTION_TAB_ACTIVE);
        if (!active || !active.offsetWidth) {
            const thumb = row.querySelector(':scope > .seg-thumb');
            if (thumb) { thumb.remove(); row.classList.remove('has-seg-thumb'); }
            return;
        }
        next.set(key, motionSegment(row, active, motionTabPrev.get(key)));
    });
    motionTabPrev = next;
}

// The sidebar's pill behind the open item; none when no item there is open.
function motionSidebarPill() {
    const nav = document.querySelector('#planner-sidebar .sidebar-nav');
    if (!nav || !nav.offsetParent) return;
    const active = nav.querySelector(':scope > .sidebar-item.is-active');
    const pill = nav.querySelector(':scope > .sidebar-pill');
    if (!active || !active.offsetWidth) {
        if (pill) pill.remove();
        nav.classList.remove('has-pill');
        return;
    }
    motionSegment(nav, active, null, 'sidebar-pill', 'has-pill');
}

// One look per frame after anything in the page changed, and on resize.
let motionTabsQueued = false;
function motionTabsQueue() {
    if (motionTabsQueued) return;
    motionTabsQueued = true;
    requestAnimationFrame(() => { motionTabsQueued = false; motionTabsScan(); motionSidebarPill(); });
}

function motionTabsWatch() {
    new MutationObserver(records => {
        // The pill itself moving doesn't count.
        if (records.every(r => r.target.classList && (r.target.classList.contains('seg-thumb') || r.target.classList.contains('sidebar-pill')))) return;
        motionTabsQueue();
    }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'aria-selected', 'hidden', 'style'] });
    window.addEventListener('resize', () => { motionTabPrev = new Map(); document.querySelectorAll('.seg-thumb, .sidebar-pill').forEach(x => { x._at = null; }); motionTabsQueue(); });
    motionTabsQueue();
}

// Short cue on an element: a soft pop after something was saved or added,
// a small shake when an action or a value was refused.
function motionSuccess(el) {
    if (!el || motionOff()) return;
    motionReplay(el, 'fp-pop');
}

function motionShake(el) {
    if (!el || motionOff()) return;
    motionReplay(el, 'fp-shake');
}

// A view that just came up: its cards rise in one after another and its charts
// draw (lines from the left, bars from their base). Called when the view
// changes, never on the refreshes while it stays open.
const MOTION_VIEW_CARDS = ['.barn-tile', '.fin-kpi', '.fin-card', '.cg-card', '.supply-card', '.note-card',
    '.herd-card', '.pen-card', '.feed-barn-tile', '.feed-ration-tile', '.rotation-cycle-item', '.field-log-item'].join(', ');

function motionViewContent(root) {
    if (!root || motionOff()) return;
    const cards = [...root.querySelectorAll(MOTION_VIEW_CARDS)]
        .filter(el => !el.parentElement.closest(MOTION_VIEW_CARDS) && el.offsetParent);
    motionStaggerAll(cards, 'stagger-in');
    const lines = [...root.querySelectorAll('.fin-line:not(.is-dashed)')];
    lines.forEach(el => el.setAttribute('pathLength', '1'));
    motionReplayAll(lines, 'draw-in', el => el.removeAttribute('pathLength'));
    motionReplayAll([...root.querySelectorAll('.fin-area, .fin-dot, .fin-endlabel, .fin-line.is-dashed')], 'fade-late');
    motionReplayAll([...root.querySelectorAll('.pen-bar-fill, .cg-bar-fill, .feed-ing-bar-fill, .mixer-mix-fill')], 'bar-in');
    motionStaggerAll([...root.querySelectorAll('.fin-bar')], 'grow-in');
    // Numbers marked data-count go up from zero (formats: MOTION_COUNT_FORMATS in renderer.js).
    root.querySelectorAll('[data-count]').forEach(el => {
        const to = Number(el.dataset.count);
        const fmt = MOTION_COUNT_FORMATS[el.dataset.countFmt];
        if (!fmt || !isFinite(to) || !to) return;
        el._fpValue = 0;
        motionCountUp(el, to, fmt);
    });
}

function motionClearOnEnd(el, cls, then) {
    el.addEventListener('animationend', function onEnd(e) {
        if (e.target !== el) return;
        el.removeEventListener('animationend', onEnd);
        el.classList.remove(cls);
        if (then) then();
    });
}

// Grey placeholder rows for a list that is still being read.
function motionSkeletonHtml(rows) {
    const widths = [92, 76, 84, 64, 88, 70, 80, 58];
    let html = '<div class="skeleton-list" aria-hidden="true">';
    for (let i = 0; i < (rows || 5); i++) html += `<span class="skeleton" style="width:${widths[i % widths.length]}%"></span>`;
    return html + '</div>';
}
