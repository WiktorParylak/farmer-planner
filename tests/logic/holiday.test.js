// Holiday look (holiday.js): on by itself from 6 December to 15 January.

// Back to the test default: off, today, nothing previewed.
function holidayReset() {
    HOLIDAY.preview = false;
    HOLIDAY.offset = 0;
    setSetting('holidayTheme', '0');
    setSetting('holidaySnow', '1');
    applyLanguage('en');
    applyHoliday();
}

test('holiday: the period runs from 6 December to 15 January', () => {
    const at = (y, m, d) => holidayPeriod(new Date(y, m - 1, d, 12));
    assert.strictEqual(at(2026, 12, 5), null);
    assert.strictEqual(at(2026, 12, 6), 'christmas');
    assert.strictEqual(at(2026, 12, 26), 'christmas');
    assert.strictEqual(at(2026, 12, 27), 'newyear');
    assert.strictEqual(at(2026, 12, 31), 'newyear');
    assert.strictEqual(at(2027, 1, 1), 'newyear');
    assert.strictEqual(at(2027, 1, 15), 'newyear');
    assert.strictEqual(at(2027, 1, 16), null);
    assert.strictEqual(at(2027, 7, 1), null);
    assert.strictEqual(holidayPeriod(new Date(2026, 11, 5, 23, 59)), null, 'midnight local time');
    assert.strictEqual(holidayPeriod(new Date(2026, 11, 6, 0, 0)), 'christmas');
});

test('holiday: the New Year greeting wishes the coming year in December', () => {
    applyLanguage('en');
    assert.strictEqual(holidayGreeting('newyear', new Date(2026, 11, 28)), 'Happy New Year 2027!');
    assert.strictEqual(holidayGreeting('newyear', new Date(2027, 0, 3)), 'Happy New Year 2027!');
    assert.strictEqual(holidayGreeting('christmas', new Date(2026, 11, 10)), 'Merry Christmas!');
    applyLanguage('pl');
    assert.strictEqual(holidayGreeting('christmas', new Date(2026, 11, 10)), 'Wesołych Świąt!');
    applyLanguage('de');
    assert.strictEqual(holidayGreeting('newyear', new Date(2026, 11, 28)), 'Frohes neues Jahr 2027!');
    applyLanguage('en');
});

test('holiday: follows the date and the setting, and the preview overrides both', () => {
    try {
        setSetting('holidayTheme', '1');
        holidaySetPreview(false);
        HOLIDAY.offset = new Date(2026, 6, 1, 12).getTime() - Date.now();   // July: no holiday
        applyHoliday();
        assert.strictEqual(document.documentElement.dataset.holiday, undefined);

        HOLIDAY.offset = new Date(2026, 11, 10, 12).getTime() - Date.now();
        applyHoliday();
        assert.strictEqual(document.documentElement.dataset.holiday, 'christmas');
        assert.ok(document.querySelector('#dashboard-view .holiday-hat'), 'the hat on the logo');
        assert.strictEqual(document.querySelector('.holiday-greeting').textContent, 'Merry Christmas!');
        assert.ok(document.querySelectorAll('.titlebar .holiday-bulb').length > 50, 'lights on the titlebar');

        HOLIDAY.offset = new Date(2026, 11, 29, 12).getTime() - Date.now();
        applyHoliday();
        assert.strictEqual(document.documentElement.dataset.holiday, 'newyear');
        assert.strictEqual(document.querySelector('.holiday-greeting').textContent, 'Happy New Year 2027!');

        setSetting('holidayTheme', '0');
        applyHoliday();
        assert.strictEqual(document.documentElement.dataset.holiday, undefined, 'the setting turns it off');

        holidaySetPreview(true, new Date(2026, 6, 1, 12).toISOString());
        assert.strictEqual(document.documentElement.dataset.holiday, 'christmas', 'the preview, whatever the date and setting');
        holidaySetPreview(true, holidayDevDate('12-31T23:58'));
        assert.strictEqual(holidayNow().getMonth(), 11);
        assert.strictEqual(holidayNow().getHours(), 23);
        assert.strictEqual(document.documentElement.dataset.holiday, 'newyear');
    } finally {
        holidayReset();
    }
    assert.strictEqual(document.documentElement.dataset.holiday, undefined);
});

test('holiday: the colours change, the warning red does not', () => {
    try {
        const css = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
        const rustBefore = css('--color-rust'), accentBefore = css('--color-accent');
        holidaySetPreview(true);
        assert.notStrictEqual(css('--color-accent'), accentBefore);
        assert.strictEqual(css('--color-accent').toUpperCase(), '#B3262E');
        assert.strictEqual(css('--color-rust'), rustBefore);
    } finally {
        holidayReset();
    }
});

test('holiday: the snow setting and the start-up animation setting are separate', () => {
    try {
        holidaySetPreview(true);
        setSetting('holidaySnow', '0');
        assert.strictEqual(holidaySnowWanted(), false);
        setSetting('holidaySnow', '1');
        assert.strictEqual(holidaySnowWanted(), !holidayReducedMotion() && !document.hidden);
    } finally {
        holidayReset();
    }
});

test('advent: a door opens on its day, the opened ones are remembered per year', async () => {
    try {
        const dec = d => new Date(2026, 11, d, 12);
        assert.strictEqual(adventUnlocked(10, dec(9)), false);
        assert.strictEqual(adventUnlocked(10, dec(10)), true);
        assert.strictEqual(adventUnlocked(6, new Date(2027, 0, 2)), false, 'only in December');
        assert.strictEqual(ADVENT_DAYS.length, 19);
        assert.deepStrictEqual(ADVENT_ORDER.slice().sort((a, b) => a - b), ADVENT_DAYS.map(d => d.day));
        ['en', 'pl', 'de'].forEach(lang => ADVENT_DAYS.forEach(d => {
            assert.ok(TRANSLATIONS[lang]['advent' + d.day + 'Title'] && TRANSLATIONS[lang]['advent' + d.day + 'Body'], lang + ' ' + d.day);
        }));

        setSetting('advent2026', '[]');
        holidaySetPreview(true, new Date(2026, 11, 8, 12).toISOString());
        const btn = document.getElementById('advent-btn');
        assert.strictEqual(btn.hidden, false, 'the gift on the start screen');
        assert.strictEqual(document.getElementById('advent-badge').textContent, '3', '6, 7 and 8 are waiting');

        openAdventCalendar();
        const doors = document.querySelectorAll('#advent-grid .advent-door');
        assert.strictEqual(doors.length, 19);
        assert.strictEqual(document.querySelectorAll('#advent-grid .advent-door.is-locked').length, 16);
        assert.ok(document.querySelector('#advent-grid .advent-door[data-day="8"]').classList.contains('is-today'));
        assert.strictEqual(adventOpenDoor(9), false, 'tomorrow stays shut');
        document.querySelector('#advent-grid .advent-door[data-day="7"]').click();
        await waitFor(() => !document.getElementById('advent-door').hidden, 'the door');
        assert.strictEqual(document.querySelector('.advent-door-title').textContent, t('advent7Title'));
        assert.ok(document.querySelector('[data-advent="show"]'), 'Show me, with a farm there');
        assert.deepStrictEqual(adventOpenedDays(2026), [7]);
        assert.strictEqual(document.getElementById('advent-badge').textContent, '2');
        document.querySelector('[data-advent="back"]').click();
        assert.ok(document.querySelector('#advent-grid .advent-door[data-day="7"]').classList.contains('is-open'));
        assert.deepStrictEqual(adventOpenedDays(2027), [], 'another year starts closed');

        holidaySetPreview(true, new Date(2026, 11, 27, 12).toISOString());
        assert.strictEqual(btn.hidden, true, 'gone after Christmas');
    } finally {
        closeModal(document.getElementById('advent-modal'));
        setSetting('advent2026', '[]');
        holidayReset();
    }
    assert.strictEqual(document.getElementById('advent-btn').hidden, true);
});

test('holiday scene: the tractor is the logo\'s with a tree, snow piles up and scatters', () => {
    const svg = holidayTractorSvg();
    assert.ok(svg && svg.includes('holiday-run-tree') && svg.includes('holiday-run-wheel'), 'tractor, wheels, tree');
    assert.ok(/fill="#c97a2b"/i.test(svg), 'the logo\'s colours, inline');

    const s = holidaySnow, d = holidayDrift;
    const saved = { w: s.w, h: s.h, ground: d.ground, cap: d.cap, card: d.card, cardAt: d.cardAt };
    try {
        s.w = 600; s.h = 400;
        d.ground = []; d.cap = []; d.card = null; d.cardAt = performance.now() + 1e9;   // no card
        assert.strictEqual(holidayDriftCatch(300, 100), false, 'still in the air');
        assert.strictEqual(holidayDriftCatch(300, 399), true, 'landed on the ground');
        const i = Math.floor(300 / HOLIDAY_DRIFT_STEP), before = d.ground[i];
        for (let k = 0; k < 500; k++) holidayDriftCatch(300, 399);
        assert.ok(d.ground[i] > before, 'it grows');
        assert.strictEqual(d.ground[i], d.groundMax, 'up to a limit');
        assert.ok(holidayDriftScatter(d.ground, i, 0, s.h, d.groundBase), 'a click scatters it');
        assert.ok(d.ground[i] < d.groundBase + 3);
        assert.ok(d.bits.length > 0, 'a puff of snow');

        d.card = { left: 100, right: 300, top: 200 };
        assert.strictEqual(holidayDriftCatch(150, 197), true, 'landed on the card');
        assert.ok(d.cap.length > 0);
        assert.strictEqual(holidayDriftCatch(350, 197), false, 'beside the card');
    } finally {
        Object.assign(s, { w: saved.w, h: saved.h });
        Object.assign(d, { ground: saved.ground, cap: saved.cap, card: saved.card, cardAt: saved.cardAt, bits: [] });
    }
});
