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

        holidaySetPreview(true, new Date(2026, 11, 24, 12).toISOString());
        adventRenderDoor(24);
        assert.strictEqual(document.querySelectorAll('.advent-door-card.is-letter .advent-door-body').length, 3, 'the Christmas letter, a paragraph each');
        assert.strictEqual(document.querySelector('.advent-door-sign').textContent, t('advent24Sign'));
        for (const lang of ['en', 'pl', 'de']) assert.ok(TRANSLATIONS[lang].advent24Sign, lang + ' signature');
        document.querySelector('[data-advent="back"]').click();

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
    // Only the tractor's tyres turn: each wheel group's fender stays with the tractor.
    const turning = [...new DOMParser().parseFromString(`<svg xmlns="http://www.w3.org/2000/svg">${svg}</svg>`, 'image/svg+xml')
        .querySelectorAll('.holiday-run-wheel.cls-1, .cls-1 .holiday-run-wheel, .holiday-run-wheel .cls-1')];
    assert.strictEqual(turning.length, 2, 'two turning tyres on the tractor');
    turning.forEach(w => assert.ok(w.matches('path.holiday-run-wheel'), 'a tyre, not the group with its fender'));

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

test('year review: counts the calendar year from the months and the field log', () => {
    assert.strictEqual(yearReviewYear(new Date(2026, 11, 28)), 2026);
    assert.strictEqual(yearReviewYear(new Date(2027, 0, 10)), 2026);
    const row = (period, at, extra = {}) => ({ period, month: 'MARCH', gameYear: 1, gameDay: period * 3 + 1, recordedAt: at, balance: 1000 * period, animals: 0, ...extra });
    const rows = [
        row(1, '2025-12-30T10:00:00Z', { balance: 500 }),
        row(2, '2026-01-05T10:00:00Z', { animals: 10, financeDays: { 7: { harvestIncome: 3000, purchaseSeeds: -500 } } }),
        row(3, '2026-06-01T10:00:00Z', { animals: 25 }),
        row(4, '2026-12-20T10:00:00Z', { animals: 20, balance: 9000 }),
        row(5, '2027-01-02T10:00:00Z', { balance: 99999 })
    ];
    const log = { events: [
        { day: 2, id: '1', type: 'harvest', crop: 'WHEAT', ha: 9 },          // 2025: before
        { day: 6, id: '1', type: 'harvest', crop: 'WHEAT', ha: 5 },
        { day: 8, id: '2', type: 'harvest', crop: 'BARLEY', ha: 2 },
        { day: 9, id: '2', type: 'sow', crop: 'CANOLA', ha: 2 },
        { day: 12, id: '3', type: 'harvest', crop: 'BARLEY', ha: 4 },
        { day: 14, id: '3', type: 'harvest', crop: 'WHEAT', ha: 1 }          // 2027: after
    ] };
    const s = yearReviewStats(rows, log, 2026);
    assert.strictEqual(s.months, 3);
    assert.strictEqual(s.balanceStart, 500, 'the last month before the year');
    assert.strictEqual(s.balanceEnd, 9000);
    assert.strictEqual(s.money.income, 3000);
    assert.strictEqual(s.money.cost, 500);
    assert.strictEqual(s.fields.harvested, 11);
    assert.deepStrictEqual(s.fields.topCrops.map(c => c.crop), ['BARLEY', 'WHEAT']);
    assert.strictEqual(s.fields.sown, 2);
    assert.strictEqual(s.fields.worked, 3);
    assert.deepStrictEqual(s.animals, { now: 20, start: 0, most: 25 });
    assert.strictEqual(yearReviewStats(rows, null, 2020), null, 'no months that year');
    assert.strictEqual(yearReviewStats(rows, null, 2026).fields, null, 'no field log');
});

test('year review: opens on the test farm from 27 December and draws every card', async () => {
    const farm = await freshFarm();
    try {
        holidaySetPreview(true, new Date(2026, 11, 20, 12).toISOString());
        assert.strictEqual(document.getElementById('year-review-btn').hidden, true, 'not before 27 December');
        holidaySetPreview(true, new Date(2026, 11, 28, 12).toISOString());
        assert.strictEqual(document.getElementById('year-review-btn').hidden, false);
        assert.strictEqual(document.getElementById('year-review-side').hidden, false, 'in the sidebar of the farm too');
        openYearReview(farm.id);
        assert.ok(yearReview.slides.length >= 4, 'months, fields, money, animals, the card');
        for (let i = 0; i < yearReview.slides.length; i++) {
            const text = document.getElementById('yr-body').textContent;
            assert.ok(!/undefined|NaN|\{[a-z]+\}/i.test(text), text);
            if (i < yearReview.slides.length - 1) document.getElementById('yr-next').click();
        }
        assert.ok(document.getElementById('yr-card'), 'the card to save');
        assert.strictEqual(document.getElementById('yr-save').hidden, false);
        assert.strictEqual(document.getElementById('yr-next').hidden, true);
    } finally {
        closeModal(document.getElementById('year-review-modal'));
        holidayReset();
    }
    assert.strictEqual(document.getElementById('year-review-btn').hidden, true);
});

test('new year: a countdown from 23:55, fireworks at the first start on 1 January, once', async () => {
    assert.strictEqual(fireworksCountdown(new Date(2026, 11, 31, 23, 54, 0)), null);
    assert.strictEqual(fireworksCountdown(new Date(2026, 11, 31, 23, 55, 0)), 300);
    assert.strictEqual(fireworksCountdown(new Date(2026, 11, 31, 23, 59, 58)), 2);
    assert.strictEqual(fireworksCountdown(new Date(2027, 0, 1, 0, 0, 1)), null);
    assert.strictEqual(fireworksDueAtStart(new Date(2027, 0, 1, 10), null), true);
    assert.strictEqual(fireworksDueAtStart(new Date(2027, 0, 1, 10), '2027'), false, 'already shown');
    assert.strictEqual(fireworksDueAtStart(new Date(2027, 0, 1, 21), null), false, 'too late in the day');
    assert.strictEqual(fireworksDueAtStart(new Date(2027, 0, 2, 10), null), false);
    try {
        setSetting('fireworksShown', '');
        fireworks.sessionYear = null;
        holidaySetPreview(true, holidayDevDate('12-31T23:58'));
        fireworksTick();
        assert.strictEqual(document.getElementById('fireworks-countdown').hidden, false);
        assert.ok(/\d:\d\d/.test(document.getElementById('fireworks-countdown').textContent));
        HOLIDAY.offset += 3 * 60 * 1000;   // past midnight
        fireworksTick();
        assert.strictEqual(document.getElementById('fireworks-countdown').hidden, true);
        assert.ok(fireworks.banner && fireworks.banner.textContent.includes(String(holidayNow().getFullYear())), 'the greeting');
        assert.strictEqual(fireworks.sessionYear, holidayNow().getFullYear());
        assert.strictEqual(getSetting('fireworksShown'), '', 'a preview leaves the real one');
        fireworksStop();
        holidaySetPreview(false);
        assert.strictEqual(document.getElementById('fireworks-countdown').hidden, true);
    } finally {
        fireworksStop();
        fireworks.sessionYear = null;
        holidayReset();
    }
});
