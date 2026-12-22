// Advent calendar, 6–24 December, part of the holiday look (holiday.js): a gift
// on the start screen with a door a day, each with a tip about the app or about
// FS25 and a "Show me" that opens the place it talks about. Doors of days to
// come stay shut; the ones opened are remembered per year (setting adventYYYY,
// a JSON list of days). Loaded after holiday.js.

const ADVENT_DAYS = [
    { day: 6, icon: 'fa-gift', show: 'whatsnew' },
    { day: 7, icon: 'fa-arrows-spin', show: 'rotation' },
    { day: 8, icon: 'fa-seedling', show: 'rotation', tip: true },
    { day: 9, icon: 'fa-wand-magic-sparkles', show: 'generator' },
    { day: 10, icon: 'fa-mountain', show: 'supplies-lime' },
    { day: 11, icon: 'fa-cart-shopping', show: 'supplies' },
    { day: 12, icon: 'fa-layer-group', show: 'supplies-seed', tip: true },
    { day: 13, icon: 'fa-cow', show: 'breeding' },
    { day: 14, icon: 'fa-tower-broadcast', show: 'link' },
    { day: 15, icon: 'fa-wheat-awn', show: 'livestock', tip: true },
    { day: 16, icon: 'fa-chart-line', show: 'yieldforecast' },
    { day: 17, icon: 'fa-road', show: 'tramlines' },
    { day: 18, icon: 'fa-droplet', show: 'yieldforecast', tip: true },
    { day: 19, icon: 'fa-puzzle-piece', show: 'modmanager' },
    { day: 20, icon: 'fa-book', show: 'seasonsummary' },
    { day: 21, icon: 'fa-up-right-and-down-left-from-center', show: 'mapscale' },
    { day: 22, icon: 'fa-recycle', show: 'supplies-fert', tip: true },
    { day: 23, icon: 'fa-floppy-disk', show: 'backup' },
    { day: 24, icon: 'fa-tree', show: null, letter: true }
];
// Where the doors sit: shuffled, like on a real calendar. 24 is the big one.
const ADVENT_ORDER = [12, 6, 19, 9, 23, 15, 7, 21, 10, 17, 24, 13, 8, 20, 16, 11, 22, 14, 18];
// What needs a farm (the farm edited last is opened); the rest works from the start screen.
const ADVENT_FARM_TARGETS = ['rotation', 'generator', 'supplies', 'supplies-lime', 'supplies-seed', 'supplies-fert',
    'breeding', 'link', 'livestock', 'yieldforecast', 'seasonsummary'];

function adventKey(year) { return 'advent' + year; }

function adventOpenedDays(year) {
    try {
        const list = JSON.parse(getSetting(adventKey(year)) || '[]');
        return Array.isArray(list) ? list.filter(d => Number.isInteger(d)) : [];
    } catch (e) {
        return [];
    }
}

function adventMarkOpened(year, day) {
    const list = adventOpenedDays(year);
    if (!list.includes(day)) setSetting(adventKey(year), JSON.stringify(list.concat(day).sort((a, b) => a - b)));
}

// A door opens on its day and stays open after it (only in December).
function adventUnlocked(day, date) {
    return date.getMonth() === 11 && date.getDate() >= day;
}

// The calendar is up from 6 to 26 December (time to catch up on missed doors).
function adventActive(date) {
    return holidayIsOn() && date.getMonth() === 11 && date.getDate() >= 6 && date.getDate() <= 26;
}

// Doors that could be opened and haven't been.
function adventWaiting(date) {
    const opened = adventOpenedDays(date.getFullYear());
    return ADVENT_DAYS.filter(d => adventUnlocked(d.day, date) && !opened.includes(d.day)).length;
}

function adventDateText(day, year) {
    const locale = { pl: 'pl-PL', de: 'de-DE' }[currentLang] || 'en-GB';
    return new Date(year, 11, day).toLocaleDateString(locale, { day: 'numeric', month: 'long' });
}

function adventFarmId() {
    const farms = getAllFarms();
    if (!farms.length) return null;
    const stamp = f => new Date(f.lastEdited || 0).getTime() || 0;
    return farms.slice().sort((a, b) => stamp(b) - stamp(a))[0].id;
}

function adventCanShow(target) {
    if (!target) return false;
    if (ADVENT_FARM_TARGETS.includes(target) || target === 'backup') return adventFarmId() != null;
    return true;
}

function adventShow(target) {
    closeModal(document.getElementById('advent-modal'));
    const click = id => { const b = document.getElementById(id); if (b) b.click(); };
    const tools = { whatsnew: 'whats-new-btn', tramlines: 'tramlines-btn', mapscale: 'mapscale-btn', modmanager: 'modmanager-btn' };
    if (tools[target]) { click(tools[target]); return; }
    if (target === 'backup') {
        // The export arrow of the farm on the start screen, pulsing.
        const btn = document.querySelector(`.farm-item[data-farm-id="${adventFarmId()}"] .export-btn-circle`);
        if (btn) {
            btn.classList.remove('holiday-pulse');
            void btn.offsetWidth;
            btn.classList.add('holiday-pulse');
            btn.focus();
        }
        return;
    }
    const id = adventFarmId();
    if (!ADVENT_FARM_TARGETS.includes(target) || id == null) return;
    window.openPlanner(id);
    setTimeout(() => {
        if (target === 'generator') {
            rotationTab = 'generator';
            showPlannerView('rotation');
        } else if (target.startsWith('supplies')) {
            const tab = target.split('-')[1];
            if (tab) setSetting('suppliesTab', tab);
            showPlannerView('supplies');
        } else if (target === 'breeding') {
            showPlannerView('breednorms');
        } else if (target === 'link') {
            click('settings-btn');
            setTimeout(() => {
                const tab = document.querySelector('#settings-modal .settings-tab[data-tab="mods"]');
                if (tab) tab.click();
            }, 60);
        } else {
            showPlannerView(target);
        }
    }, 60);
}

function adventRenderGrid() {
    const grid = document.getElementById('advent-grid');
    const doorView = document.getElementById('advent-door');
    if (!grid || !doorView) return;
    const now = holidayNow(), year = now.getFullYear();
    const opened = adventOpenedDays(year);
    grid.hidden = false;
    doorView.hidden = true;
    grid.innerHTML = ADVENT_ORDER.map(day => {
        const d = ADVENT_DAYS.find(x => x.day === day);
        const unlocked = adventUnlocked(day, now), isOpen = opened.includes(day);
        const today = now.getMonth() === 11 && now.getDate() === day;
        const cls = ['advent-door', day === 24 ? 'advent-door--big' : '', unlocked ? '' : 'is-locked', isOpen ? 'is-open' : '', today ? 'is-today' : ''].filter(Boolean).join(' ');
        const label = unlocked
            ? adventDateText(day, year) + (isOpen ? ' · ' + t('advent' + day + 'Title') : '')
            : t('adventLocked').replace('{date}', adventDateText(day, year));
        const face = isOpen
            ? `<i class="fa-solid ${d.icon}" aria-hidden="true"></i><span class="advent-door-num">${day}</span>`
            : `<span class="advent-door-num">${day}</span>${unlocked ? '' : '<i class="fa-solid fa-lock advent-door-lock" aria-hidden="true"></i>'}`;
        return `<button type="button" class="${cls}" data-day="${day}" title="${escapeHtml(label)}" aria-label="${escapeHtml(label)}"${unlocked ? '' : ' aria-disabled="true"'}>${face}</button>`;
    }).join('');
}

function adventRenderDoor(day) {
    const grid = document.getElementById('advent-grid');
    const doorView = document.getElementById('advent-door');
    const d = ADVENT_DAYS.find(x => x.day === day);
    if (!grid || !doorView || !d) return;
    const year = holidayNow().getFullYear();
    const canShow = adventCanShow(d.show);
    grid.hidden = true;
    doorView.hidden = false;
    doorView.innerHTML = `<div class="advent-door-card${day === 24 ? ' is-eve' : ''}${d.letter ? ' is-letter' : ''}">
            <span class="advent-door-icon"><i class="fa-solid ${d.icon}" aria-hidden="true"></i></span>
            <span class="advent-door-date">${escapeHtml(adventDateText(day, year))}${d.tip ? ' · ' + escapeHtml(t('adventTipFs25')) : ''}</span>
            <h4 class="advent-door-title">${escapeHtml(t('advent' + day + 'Title'))}</h4>
            ${t('advent' + day + 'Body').split('\n\n').map(p => `<p class="advent-door-body">${escapeHtml(p)}</p>`).join('')}
            ${d.letter ? `<p class="advent-door-sign">${escapeHtml(t('advent' + day + 'Sign'))}</p>` : ''}
        </div>
        <div class="advent-door-actions">
            <button type="button" class="replay-tutorial-btn" data-advent="back"><i class="fa-solid fa-arrow-left" aria-hidden="true"></i> ${escapeHtml(t('adventBack'))}</button>
            ${canShow ? `<button type="button" class="replay-tutorial-btn advent-show-btn" data-advent="show">${escapeHtml(t('adventShowMe'))} <i class="fa-solid fa-arrow-right" aria-hidden="true"></i></button>` : ''}
        </div>`;
    const back = doorView.querySelector('[data-advent="back"]');
    back.addEventListener('click', () => adventRenderGrid());
    const show = doorView.querySelector('[data-advent="show"]');
    if (show) show.addEventListener('click', () => adventShow(d.show));
    back.focus();
}

function adventOpenDoor(day) {
    const now = holidayNow();
    if (!adventUnlocked(day, now)) return false;
    const year = now.getFullYear();
    const first = !adventOpenedDays(year).includes(day);
    adventMarkOpened(year, day);
    adventRenderButton();
    const door = document.querySelector(`#advent-grid .advent-door[data-day="${day}"]`);
    if (first && door && !holidayReducedMotion()) {
        door.classList.add('is-opening');
        setTimeout(() => adventRenderDoor(day), 420);
    } else {
        adventRenderDoor(day);
    }
    return true;
}

function openAdventCalendar() {
    const modal = document.getElementById('advent-modal');
    if (!modal) return;
    adventRenderGrid();
    openModal(modal);
    const first = modal.querySelector('.advent-door.is-today') || modal.querySelector('.advent-door:not(.is-locked)');
    if (first) first.focus();
}

function adventRenderButton() {
    const btn = document.getElementById('advent-btn');
    if (!btn) return;
    const now = holidayNow();
    btn.hidden = !adventActive(now);
    const waiting = btn.hidden ? 0 : adventWaiting(now);
    const badge = document.getElementById('advent-badge');
    if (badge) {
        badge.hidden = !waiting;
        badge.textContent = waiting ? String(waiting) : '';
    }
}

(function initAdvent() {
    const btn = document.getElementById('advent-btn');
    if (btn) btn.addEventListener('click', openAdventCalendar);
    const grid = document.getElementById('advent-grid');
    if (grid) grid.addEventListener('click', e => {
        const door = e.target.closest('.advent-door');
        if (door && !door.classList.contains('is-locked')) adventOpenDoor(parseInt(door.dataset.day, 10));
    });
    const modal = document.getElementById('advent-modal');
    const close = document.getElementById('advent-close');
    if (close) close.addEventListener('click', () => closeModal(modal));
    if (modal) {
        modal.addEventListener('click', e => { if (e.target === modal) closeModal(modal); });
        modal.addEventListener('keydown', e => {
            if (e.key !== 'Escape') return;
            e.preventDefault();
            e.stopPropagation();
            const doorView = document.getElementById('advent-door');
            if (doorView && !doorView.hidden) adventRenderGrid();
            else closeModal(modal);
        });
    }
    HOLIDAY_EXTRAS.push(() => adventRenderButton());
})();
