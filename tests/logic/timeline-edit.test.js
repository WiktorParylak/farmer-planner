// Editing the plan on the timeline: where a crop dropped on a season lands in the
// field's plan, the plan set by hand, and dragging, the edit window and the keyboard.
const tlRot = { id: 'tl', steps: [{ crop: 'Canola', seasons: 1 }, { crop: 'Wheat', seasons: 1 }, { crop: 'Barley', seasons: 1 }] };
const AUG = () => timelineMonthPos('AUGUST');

// A wheat field in August, not sown yet, sown in October and off in `harvest`.
function tlWheatField(extra) {
    return field({ crop: 'Wheat', sowingMonth: 'OCTOBER', ...extra });
}

function tlBars(farm, f, months = 36) {
    return timelinePlanBars(farm, f, months, AUG(), 'AUGUST', false);
}

function tlPlace(farm, f, crop, month, season, extra) {
    return timelinePlaceCrop(tlBars(farm, f), { crop, month, season, nowPos: AUG(), hasCycle: !!fieldRotationInfo(farm, f), planted: f.state === 'Planted', ...extra });
}

function withCalendar(over, fn) {
    const saved = {};
    Object.keys(over).forEach(c => { saved[c] = CROP_CALENDAR[c]; CROP_CALENDAR[c] = over[c]; });
    const restore = () => Object.keys(saved).forEach(c => { CROP_CALENDAR[c] = saved[c]; });
    let out;
    try { out = fn(); } catch (e) { restore(); throw e; }
    if (out && typeof out.then === 'function') return out.finally(restore);
    restore();
    return out;
}

const TL_CAL = { Wheat: { OCTOBER: 'SEPTEMBER' }, Barley: { OCTOBER: 'JULY' }, Canola: { AUGUST: 'JULY' }, Soybean: { APRIL: 'OCTOBER' } };

test('timeline edit: the plan set by hand reads and writes back, fallow fills a gap without a cycle', () => {
    const f = field();
    const farm = { currentSeason: 3 };
    writeFieldPlanEntries(f, [, { crop: 'Barley', sowingMonth: 'OCTOBER', manual: true, catchCrop: 'Oilseedradish', catchSowingMonth: 'AUGUST' }, , { crop: 'Canola', sowingMonth: 'AUGUST', manual: true }], false);
    assert.deepStrictEqual(f.nextCrop, { crop: 'Barley', sowingMonth: 'OCTOBER', manual: true, catchCrop: 'Oilseedradish', catchSowingMonth: 'AUGUST' });
    assert.deepStrictEqual(f.planAhead.map(e => [e.step, e.crop]), [[2, ''], [3, 'Canola']]);
    const plan = fieldPlanEntries(farm, f);
    assert.strictEqual(plan[3].crop, 'Canola');
    // A fallow year out: the crops after it come a season earlier.
    planClearStep(plan, 2, false, 'collapse');
    writeFieldPlanEntries(f, plan, false);
    assert.deepStrictEqual(f.planAhead, [{ step: 2, crop: 'Canola', sowingMonth: 'AUGUST', manual: true }]);
    // Fallow at the end means nothing.
    const p2 = fieldPlanEntries(farm, f);
    planClearStep(p2, 2, false, 'fallow');
    writeFieldPlanEntries(f, p2, false);
    assert.strictEqual(f.planAhead, undefined);
});

// Places the crop and puts it on the field; the place it got.
function tlPut(farm, f, crop, month, season, extra = {}) {
    const place = tlPlace(farm, f, crop, month, season, extra);
    assert.ok(place.ok, `${crop} in ${month} of season +${season}: ${place.reason}`);
    timelinePutOnField(farm, f, place, { crop, sowingMonth: month }, extra.moving == null ? null : extra.moving);
    return place;
}

// The field's main lane: [crop or 'fallow', sown at].
function tlLine(farm, f) {
    return tlBars(farm, f).filter(b => !b.lane).map(b => [b.fallow ? 'fallow' : b.crop, Math.floor(b.from)]);
}

test('timeline edit: a crop goes in where there is room, with fallow years to reach its season', () => withCalendar(TL_CAL, () => {
    const farm = { currentSeason: 2, month: 'AUGUST', fields: [] };
    const f = tlWheatField();
    // Wheat October to September: barley in October of the next season fits.
    assert.deepStrictEqual(tlPlace(farm, f, 'Barley', 'OCTOBER', 1).step, 1);
    const early = tlPlace(farm, f, 'Canola', 'AUGUST', 1);
    assert.deepStrictEqual([early.ok, early.reason, early.reasonCrop], [false, 'timelineNoRoom', 'Wheat']);
    assert.strictEqual(tlPlace(farm, f, 'Barley', 'MAY', 1).reason, 'timelineBadMonth');
    // In this season: the crop on the field is replaced, unless it's sown or its month is gone.
    assert.strictEqual(tlPlace(farm, f, 'Barley', 'OCTOBER', 0).replaces, 'Wheat');
    assert.strictEqual(tlPlace(farm, tlWheatField({ state: 'Planted' }), 'Canola', 'AUGUST', 0).reason, 'timelinePlanted');
    assert.strictEqual(tlPlace(farm, f, 'Canola', 'JULY', 0, {}).reason, 'timelineBadMonth');
    withCalendar({ Canola: { JULY: 'JUNE' } }, () => assert.strictEqual(tlPlace(farm, f, 'Canola', 'JULY', 0).reason, 'timelineMonthPast'));

    // Two seasons on: a fallow year, then barley.
    const place = tlPut(farm, f, 'Barley', 'OCTOBER', 2);
    assert.deepStrictEqual([place.step, place.fallows], [2, 1]);
    assert.deepStrictEqual([f.nextCrop.crop, f.planAhead[0].crop, f.planAhead[0].step, f.planAhead[0].manual], ['', 'Barley', 2, true]);
    const bars = tlBars(farm, f);
    const fallow = bars.find(b => b.fallow);
    assert.ok(fallow && fallow.step === 1, 'the fallow year has its own bar');
    assert.strictEqual(fallow.to, 24, 'it takes the field to the end of its season');
    const barley = bars.find(b => b.crop === 'Barley');
    assert.strictEqual(barley.from, 27, 'barley in October two seasons on');
    assert.ok(barley.source.manual);
    // Then one between them: the fallow year goes, barley stays where it was.
    withCalendar({ Soybean: { NOVEMBER: 'JULY' } }, () => {
        tlPut(farm, f, 'Soybean', 'NOVEMBER', 1);
        assert.deepStrictEqual(tlLine(farm, f), [['Wheat', 3], ['Soybean', 16], ['Barley', 27]]);
    });
}));

test('timeline edit: a crop that fits after another in the same season goes in as a second crop', () => withCalendar({ ...TL_CAL, Buckwheat: { JULY: 'SEPTEMBER' } }, () => {
    const farm = { currentSeason: 2, month: 'AUGUST', fields: [] };
    // Barley off in July, buckwheat in July off in September: wheat in October fits after it.
    const f = field({ crop: 'Barley', sowingMonth: 'OCTOBER', state: 'Planted', nextCrop: { crop: 'Buckwheat', sowingMonth: 'JULY', manual: true } });
    // Canola in August would be on the field with the buckwheat: it takes its place.
    assert.strictEqual(tlPlace(farm, f, 'Canola', 'AUGUST', 1).replaces, 'Buckwheat');
    assert.strictEqual(tlPut(farm, f, 'Wheat', 'OCTOBER', 1).replaces, '');
    assert.deepStrictEqual([f.nextCrop.crop, f.planAhead.map(e => [e.step, e.crop])], ['Buckwheat', [[2, 'Wheat']]]);
    // Now it would be on the field with both: no room.
    assert.strictEqual(tlPlace(farm, f, 'Canola', 'AUGUST', 1).reason, 'timelineNoRoom');
}));

test('timeline edit: a crop this season ahead of one whose month has gone becomes this season\'s crop', () => withCalendar({ Potato: { APRIL: 'AUGUST' }, Barley: { SEPTEMBER: 'JULY', OCTOBER: 'JULY' } }, () => {
    const farm = { currentSeason: 2, month: 'OCTOBER', fields: [] };
    // Barley planned for September, now October: on the timeline it waits for next September.
    const f = field({ number: '2', crop: 'Barley', sowingMonth: 'SEPTEMBER' });
    const now = timelineMonthPos('OCTOBER');
    const bars = timelinePlanBars(farm, f, 36, now, 'OCTOBER', false);
    assert.strictEqual(bars[0].from, 14);
    const place = timelinePlaceCrop(bars, { crop: 'Potato', month: 'APRIL', season: 0, nowPos: now, hasCycle: false, planted: false });
    assert.deepStrictEqual([place.ok, place.step, place.pushes], [true, 0, 'Barley']);
    timelinePutOnField(farm, f, place, { crop: 'Potato', sowingMonth: 'APRIL' }, null);
    assert.deepStrictEqual([f.crop, f.sowingMonth, f.nextCrop], ['Potato', 'APRIL', { crop: 'Barley', sowingMonth: 'SEPTEMBER', manual: true }]);
    const after = timelinePlanBars(farm, f, 36, now, 'OCTOBER', false).filter(b => !b.lane);
    assert.deepStrictEqual(after.map(b => [b.crop, b.from]), [['Potato', 9], ['Barley', 14]]);
}));

test('timeline edit: moving a planned crop a season on leaves a fallow year, back again takes it out', () => withCalendar(TL_CAL, () => {
    const farm = { currentSeason: 2, month: 'AUGUST', fields: [] };
    const f = tlWheatField({ nextCrop: { crop: 'Barley', sowingMonth: 'OCTOBER', manual: true } });
    assert.strictEqual(tlPut(farm, f, 'Barley', 'OCTOBER', 2, { moving: 1 }).step, 2);
    assert.deepStrictEqual([f.nextCrop.crop, f.planAhead.map(e => e.crop)], ['', ['Barley']]);
    // Back a season: no fallow year left.
    tlPut(farm, f, 'Barley', 'OCTOBER', 1, { moving: 2 });
    assert.strictEqual(f.nextCrop.crop, 'Barley');
    assert.strictEqual(f.planAhead, undefined, 'the fallow year goes');
    // This season's crop, not sown yet, can go on to a later season: the field stands empty this season.
    const onto = tlPlace(farm, f, 'Wheat', 'OCTOBER', 1, { moving: 0 });
    assert.deepStrictEqual([onto.ok, onto.replaces, onto.empties], [true, 'Barley', true]);
    tlPut(farm, f, 'Wheat', 'OCTOBER', 2, { moving: 0 });
    assert.deepStrictEqual([f.crop, f.sowingMonth], ['', '']);
    assert.deepStrictEqual(tlLine(farm, f), [['fallow', 1], ['Barley', 15], ['Wheat', 27]]);
    // Not once it's sown.
    assert.strictEqual(tlPlace(farm, tlWheatField({ state: 'Planted' }), 'Wheat', 'OCTOBER', 1, { moving: 0 }).reason, 'timelinePlanted');
}));

test('timeline edit: a field taken off its cycle keeps the cycle\'s crops as set by hand', async () => {
    const farm = await tlScreenFarm();
    try {
        await withCalendar(TL_CAL, async () => {
            const f = farm.fields[0];
            farm.rotations = [tlRot];
            Object.assign(f, { crop: 'Canola', sowingMonth: 'AUGUST', rotation: { id: 'tl', step: 0 } });
            delete f.nextCrop;
            saveFarmData(farm);
            renderSeasonView();
            // In a cycle this season's crop stays.
            const ctx = timelineFieldCtx(getCurrentFarm(), 0);
            assert.strictEqual(timelinePlaceFor(ctx, 'Canola', 'AUGUST', 1, 0).reason, 'timelineCurrentStays');
            const before = tlBars(getCurrentFarm(), getCurrentFarm().fields[0]).filter(b => b.step > 0 && !b.lane).map(b => [b.crop, b.from]);
            tlBarEl(0, 1).click();
            assert.ok(document.querySelector('#timeline-pop .timeline-pop-cycle'), 'the window says the field is in a cycle');
            document.querySelector('#timeline-pop .timeline-pop-unpin').click();
            await wait(30);
            const after = getCurrentFarm().fields[0];
            assert.strictEqual(after.rotation, undefined);
            assert.strictEqual(after.nextCrop.manual, true);
            assert.deepStrictEqual(tlBars(getCurrentFarm(), after).filter(b => b.step > 0 && !b.lane).map(b => [b.crop, b.from]), before, 'the plan looks the same');
            assert.ok(document.getElementById('timeline-pop') && !document.querySelector('#timeline-pop .timeline-pop-cycle'), 'the window stays open, now without the cycle');
        });
    } finally { tlLeaveTimeline(); }
});

test('timeline edit: on a field with a cycle a crop takes the cycle\'s place in its season only', () => withCalendar(TL_CAL, () => {
    const farm = { currentSeason: 2, month: 'AUGUST', rotations: [tlRot], fields: [] };
    const f = field({ crop: 'Canola', sowingMonth: 'AUGUST', rotation: { id: 'tl', step: 0 } });
    const place = tlPlace(farm, f, 'Barley', 'OCTOBER', 1);
    assert.deepStrictEqual(place, { ok: true, step: 1, replaces: 'Wheat' });
    const plan = fieldPlanEntries(farm, f);
    planPutCrop(plan, place, { crop: 'Barley', sowingMonth: 'OCTOBER' }, null, true);
    writeFieldPlanEntries(f, plan, true);
    assert.deepStrictEqual(f.nextCrop, { crop: 'Barley', sowingMonth: 'OCTOBER', manual: true });
    assert.strictEqual(f.planAhead, undefined, 'the seasons after it stay with the cycle');
    const line = rotationTimeline(farm, f, {}, 0, 2).filter(e => e.projected);
    assert.deepStrictEqual(line.map(e => [e.crops[0], !!e.manual]), [['Barley', true], ['Barley', false]]);
    // Picking a cycle again drops the generator's plan, not the one set by hand.
    f.planAhead = [{ step: 2, crop: 'Soybean', sowingMonth: 'APRIL' }];
    dropGeneratedEntries(f);
    assert.strictEqual(f.nextCrop.crop, 'Barley');
    assert.strictEqual(f.planAhead, undefined);
    // Back to the cycle.
    const p2 = fieldPlanEntries(farm, f);
    planClearStep(p2, 1, true, 'cycle');
    writeFieldPlanEntries(f, p2, true);
    assert.strictEqual(f.nextCrop, undefined);
}));

test('timeline edit: a crop set by hand keeps its month and catch crop when the field moves on', () => withCalendar({ ...TL_CAL, Oilseedradish: { AUGUST: 'OCTOBER', SEPTEMBER: 'NOVEMBER' } }, () => {
    const farm = { currentSeason: 2, month: 'AUGUST', fields: [] };
    const f = tlWheatField({ nextCrop: { crop: 'Barley', sowingMonth: 'OCTOBER', manual: true, catchCrop: 'Oilseedradish', catchSowingMonth: 'SEPTEMBER' },
        planAhead: [{ step: 2, crop: 'Canola', sowingMonth: 'AUGUST', manual: true }] });
    assert.strictEqual(advanceFieldPlan(farm, f, false, 'SEPTEMBER'), true);
    assert.deepStrictEqual([f.crop, f.sowingMonth, f.catchCrop, f.catchSowingMonth], ['Barley', 'OCTOBER', 'Oilseedradish', 'SEPTEMBER']);
    assert.deepStrictEqual(f.nextCrop, { crop: 'Canola', sowingMonth: 'AUGUST', manual: true });
    assert.strictEqual(f.planAhead, undefined);
}));

test('timeline edit: undoing the crop generator keeps the crops set by hand since', async () => {
    const farm = await freshFarm();
    const f = farm.fields[0];
    delete f.rotation;
    farm.cropGenerator = { ...(farm.cropGenerator || {}), undo: { at: Date.now(), fields: [{ idx: 0, number: f.number, before: { nextCrop: null, planAhead: null } }] } };
    f.nextCrop = { crop: 'Barley', sowingMonth: 'OCTOBER', reason: 'x' };
    f.planAhead = [{ step: 2, crop: 'Canola', sowingMonth: 'AUGUST', manual: true }];
    saveFarmData(farm);
    const done = undoCropGenerator(farm);
    await answerDialog('confirm');
    await done;
    const after = getCurrentFarm().fields[0];
    assert.strictEqual(after.planAhead && after.planAhead[0].crop, 'Canola', 'the crop set by hand stays');
    assert.strictEqual(after.nextCrop && after.nextCrop.crop, '', 'the generator\'s crop before it is gone, a fallow year holds its place');
});

test('timeline edit: the rotation view puts each planned crop in the season it is sown in', () => withCalendar({ ...TL_CAL, Buckwheat: { JULY: 'SEPTEMBER' } }, () => {
    const farm = { currentSeason: 2, month: 'AUGUST', fields: [] };
    // Barley off in July, buckwheat after it, wheat in October of the same season, a fallow year, canola.
    const f = field({ crop: 'Barley', sowingMonth: 'OCTOBER', nextCrop: { crop: 'Buckwheat', sowingMonth: 'JULY', manual: true },
        planAhead: [{ step: 2, crop: 'Wheat', sowingMonth: 'OCTOBER', manual: true }, { step: 3, crop: '', sowingMonth: '', manual: true }, { step: 4, crop: 'Canola', sowingMonth: 'AUGUST', manual: true }] });
    assert.deepStrictEqual(fieldPlanSeasons(farm, f, 4), [2, 3, 3, 4, 5]);
    const line = rotationTimeline(farm, f, {}, 0, 3).filter(e => e.projected).map(e => [e.season, e.crops[0] || '']);
    assert.deepStrictEqual(line, [[3, 'Buckwheat'], [3, 'Wheat'], [4, ''], [5, 'Canola']]);
    // The same seasons as on the timeline.
    const onAxis = tlBars(farm, f, 60).filter(b => b.source && !b.lane).map(b => [b.source.season, b.fallow ? '' : b.crop]);
    assert.deepStrictEqual(onAxis, line);
    // Only as far as asked: two seasons on stop before the canola.
    assert.deepStrictEqual(rotationTimeline(farm, f, {}, 0, 2).filter(e => e.projected).map(e => e.season), [3, 3, 4]);
}));

test('timeline edit: a break crop counts its break in seasons, not in crops', () => {
    // Canola, then two crops in one season, then canola: only two seasons apart.
    const seq = [{ season: 1, crops: ['Canola'] }, { season: 2, crops: ['Buckwheat'] }, { season: 2, crops: ['Wheat'] }, { season: 3, crops: ['Canola'] }];
    const min = ROTATION_BREAK_CROPS.Canola || ROTATION_BREAK_CROPS[Object.keys(ROTATION_BREAK_CROPS).find(k => cropOrderKey(k) === cropOrderKey('Canola'))];
    const warned = rotationSequenceWarnings(seq, 0, 99).some(w => w.text.includes(translateCropName('Canola')) && w.level === 'red');
    assert.strictEqual(warned, min > 2, 'canola two seasons apart is too soon when its break is longer');
});

test('timeline edit: a crop set by hand stays in its season when the crops before it change', () => withCalendar({ ...TL_CAL, Soybean: { APRIL: 'NOVEMBER' } }, () => {
    const farm = { currentSeason: 2, month: 'AUGUST', fields: [] };
    // Soybean off in November: barley in October of season 4.
    const f = field({ crop: 'Soybean', sowingMonth: 'APRIL', nextCrop: { crop: 'Barley', sowingMonth: 'OCTOBER', manual: true } });
    farm.fields.push(f);
    stampPlanSeasons(farm, f);
    assert.strictEqual(f.nextCrop.planSeason, 4);
    // Wheat instead, off in September: barley would come a season earlier, a fallow year keeps it in season 4.
    Object.assign(f, { crop: 'Wheat', sowingMonth: 'OCTOBER' });
    assert.strictEqual(realignFieldPlan(farm, f), true);
    assert.deepStrictEqual([f.nextCrop.crop, f.planAhead.map(e => [e.step, e.crop, e.planSeason])], ['', [[2, 'Barley', 4]]]);
    assert.deepStrictEqual(tlLine(farm, f), [['Wheat', 3], ['fallow', 14], ['Barley', 27]]);
    // Soybean again, off in November: the fallow year still ends with season 3, barley stays in season 4.
    Object.assign(f, { crop: 'Soybean', sowingMonth: 'APRIL' });
    assert.strictEqual(realignFieldPlan(farm, f), false);
    assert.deepStrictEqual(fieldPlanSeasons(farm, f, 2), [2, 3, 4]);
    // Set for season 3 behind wheat with a fallow year before it: the fallow year goes.
    Object.assign(f, { crop: 'Wheat', sowingMonth: 'OCTOBER' });
    f.planAhead[0].planSeason = 3;
    assert.strictEqual(realignFieldPlan(farm, f), true);
    assert.deepStrictEqual([f.nextCrop.crop, f.planAhead], ['Barley', undefined]);
    Object.assign(f, { crop: 'Soybean', sowingMonth: 'APRIL' });
    // Set for season 3 behind a soybean: it can't get there, the timeline marks it.
    f.nextCrop = { crop: 'Barley', sowingMonth: 'OCTOBER', manual: true, planSeason: 3 };
    delete f.planAhead;
    assert.strictEqual(realignFieldPlan(farm, f), false);
    const barley = tlBars(farm, f).find(b => b.crop === 'Barley');
    assert.deepStrictEqual([barley.source.season, barley.source.planSeason], [4, 3]);
    assert.ok(timelineTrackHtml([barley], f, 0, 'AUGUST', false, 36).includes('is-drifted'));
}));

test('timeline edit: the crop generator leaves a field planned by hand alone, season by season', async () => withCalendar({ ...TL_CAL, Buckwheat: { JULY: 'SEPTEMBER' } }, async () => {
    const farm = await freshFarm();
    farm.month = 'AUGUST';
    const f = farm.fields[0];
    delete f.rotation;
    Object.assign(f, { crop: 'Barley', sowingMonth: 'OCTOBER', state: 'To Plant' });
    // Two crops next season, then a fallow year, then canola.
    f.nextCrop = { crop: 'Buckwheat', sowingMonth: 'JULY', manual: true };
    f.planAhead = [{ step: 2, crop: 'Wheat', sowingMonth: 'OCTOBER', manual: true }, { step: 3, crop: '', sowingMonth: '', manual: true }, { step: 4, crop: 'Canola', sowingMonth: 'AUGUST', manual: true }];
    const row = (k, chosen) => buildCropGeneratorPlan(farm, { k, chosen: chosen || {} }).proposals.find(p => p.idx === 0);
    const next = row(1);
    assert.deepStrictEqual([next.status, next.to, next.changed], ['handPlan', 'Wheat', false], 'the last crop of the season');
    assert.deepStrictEqual([row(2).status, row(2).to, row(2).changed], ['handPlan', '', false], 'the fallow year');
    assert.deepStrictEqual([row(3).to, row(3).changed], ['Canola', false]);
    assert.strictEqual(t('genFor_handPlan') !== 'genFor_handPlan', true);
}));

// ---------- on screen ----------

// The test farm on the timeline, field 1 (index 0) as wheat in October with barley after it.
async function tlScreenFarm() {
    const farm = await freshFarm();
    farm.month = 'AUGUST';
    const f = farm.fields[0];
    delete f.rotation;
    Object.assign(f, { crop: 'Wheat', sowingMonth: 'OCTOBER', state: 'To Plant', catchCrop: '', catchSowingMonth: '' });
    delete f.planAhead;
    f.nextCrop = { crop: 'Barley', sowingMonth: 'OCTOBER', manual: true };
    saveFarmData(farm);
    clearFarmUndo();
    setSetting('fieldsView', 'timeline');
    setSetting('timelineAhead', '2');
    fieldsViewMode = null;
    renderSeasonView();
    return getCurrentFarm();
}

function tlLeaveTimeline() {
    timelineEndDrag(false);
    timelineDragHint('');
    closeTimelinePop(false);
    setSetting('fieldsView', 'table');
    fieldsViewMode = null;
    renderSeasonView();
}

function tlBarEl(idx, step) {
    return document.querySelector(`#fields-timeline .timeline-bar.is-editable[data-idx="${idx}"][data-step="${step}"][data-lane="0"]`);
}

test('timeline edit: a crop dragged a season on lands there with a fallow year before it', async () => {
    await tlScreenFarm();
    try {
        const bar = tlBarEl(0, 1);
        assert.ok(bar, 'barley can be dragged');
        const track = bar.closest('.timeline-track');
        const r = track.getBoundingClientRect(), br = bar.getBoundingClientRect();
        const months = 36, perMonth = r.width / months;
        const y = br.top + br.height / 2, x0 = br.left + 4;
        const ev = (type, x) => new PointerEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, pointerId: 7, pointerType: 'mouse' });
        bar.dispatchEvent(ev('pointerdown', x0));
        bar.dispatchEvent(ev('pointermove', x0 + 6));
        bar.dispatchEvent(ev('pointermove', x0 + 12 * perMonth));
        assert.ok(document.querySelector('#fields-timeline .timeline-bar.is-ghost'), 'a ghost shows where it goes');
        // Its row lights up where it can go: after the wheat it goes in, before it it takes the wheat's place.
        const zone = sel => [...track.querySelectorAll(sel)].map(z => Math.round(parseFloat(z.style.left) / 100 * months));
        const zones = zone('.timeline-drop-zone'), replacing = zone('.timeline-drop-zone.is-replace');
        assert.ok(zones.includes(15) && zones.includes(27), 'October later on: ' + zones);
        assert.ok(zones.filter(p => p < 12).every(p => replacing.includes(p)), 'this season only in the place of the wheat: ' + zones + ' / ' + replacing);
        assert.ok(!replacing.some(p => p >= 12), 'later on nothing is replaced: ' + replacing);
        assert.ok(document.querySelector('#fields-timeline .timeline-drag-hint').textContent.length > 0, 'the hint says where it lands');
        const tip = document.getElementById('timeline-drag-tip');
        assert.ok(tip && tip.textContent.length > 0, 'and a tip by the bar says it too');
        assert.ok(Math.abs(tip.getBoundingClientRect().bottom - document.querySelector('#fields-timeline .timeline-bar.is-ghost').getBoundingClientRect().top) < 20, 'right over it');
        bar.dispatchEvent(ev('pointerup', x0 + 12 * perMonth));
        await wait(30);
        const f = getCurrentFarm().fields[0];
        assert.strictEqual(f.nextCrop.crop, '', 'a fallow year next season');
        assert.deepStrictEqual([f.planAhead[0].step, f.planAhead[0].crop, f.planAhead[0].manual], [2, 'Barley', true]);
        assert.ok(document.querySelector('#fields-timeline .timeline-bar.is-fallow'), 'the fallow year shows');
        assert.ok(!document.querySelector('#fields-timeline .timeline-bar.is-ghost'));
        assert.ok(!document.querySelector('#fields-timeline .timeline-drop-zone'), 'the lit months go once it is dropped');
        assert.ok(!document.getElementById('timeline-drag-tip'), 'and the tip');
    } finally { tlLeaveTimeline(); }
});

test('timeline edit: a drag to before the crop ahead comes off changes nothing', async () => {
    await tlScreenFarm();
    // The farm's map sets the calendar when it opens: changed after.
    await withCalendar({ Wheat: { OCTOBER: 'SEPTEMBER' }, Barley: { AUGUST: 'JULY', OCTOBER: 'JULY' } }, async () => {
    renderSeasonView();
    try {
        const before = JSON.stringify(getCurrentFarm().fields[0]);
        const bar = tlBarEl(0, 1);
        const track = bar.closest('.timeline-track');
        const r = track.getBoundingClientRect(), br = bar.getBoundingClientRect();
        const y = br.top + br.height / 2, x0 = br.left + 4;
        const ev = (type, x) => new PointerEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, pointerId: 8, pointerType: 'mouse' });
        // August, two months back: the wheat is still on the field then.
        const x = x0 - 2 * r.width / 36;
        bar.dispatchEvent(ev('pointerdown', x0));
        bar.dispatchEvent(ev('pointermove', x0 + 6));
        bar.dispatchEvent(ev('pointermove', x));
        const ghost = document.querySelector('#fields-timeline .timeline-bar.is-ghost');
        assert.ok(ghost && ghost.classList.contains('is-invalid'), 'the ghost shows it can\'t go there');
        assert.ok(document.querySelector('#fields-timeline .timeline-drag-hint').classList.contains('is-invalid'));
        bar.dispatchEvent(ev('pointerup', x));
        await wait(30);
        assert.strictEqual(JSON.stringify(getCurrentFarm().fields[0]), before);
    } finally { tlLeaveTimeline(); }
    });
});

test('timeline edit: the edit window adds a crop on several fields in one step', async () => {
    const farm = await tlScreenFarm();
    try {
        // Two more fields without a cycle and an empty plan after their crop.
        const others = [1, 2].map(i => {
            const f = farm.fields[i];
            delete f.rotation; delete f.nextCrop; delete f.planAhead;
            Object.assign(f, { crop: 'Wheat', sowingMonth: 'OCTOBER', state: 'To Plant' });
            return f.number;
        });
        saveFarmData(farm);
        clearFarmUndo();
        renderSeasonView();
        document.querySelector('#fields-timeline .timeline-add[data-idx="1"]').click();
        assert.ok(document.getElementById('timeline-pop'), 'the window opens');
        await setInput('#timeline-pop .timeline-pop-crop', 'Barley');
        await setInput('#timeline-pop .timeline-pop-month', 'OCTOBER');
        await setInput('#timeline-pop .timeline-pop-season', '1');
        const chip = document.querySelector('#timeline-pop .timeline-pop-chip[data-other="2"]');
        assert.ok(chip && !chip.disabled, 'field ' + others[1] + ' fits');
        chip.click();
        assert.strictEqual(document.querySelector('#timeline-pop .timeline-pop-chip[data-other="2"]').getAttribute('aria-pressed'), 'true');
        document.querySelector('#timeline-pop .timeline-pop-save').click();
        await wait(30);
        assert.ok(!document.getElementById('timeline-pop'), 'saving closes it');
        const after = getCurrentFarm();
        [1, 2].forEach(i => assert.deepStrictEqual([after.fields[i].nextCrop.crop, after.fields[i].nextCrop.manual], ['Barley', true], 'field ' + after.fields[i].number));
        // One undo step takes both back.
        undoLastFarmChange();
        await wait(30);
        [1, 2].forEach(i => assert.strictEqual(getCurrentFarm().fields[i].nextCrop, undefined));
    } finally { tlLeaveTimeline(); }
});

test('timeline edit: an arrow key moves a crop to its next sowing month', async () => {
    await tlScreenFarm();
    await withCalendar({ Barley: { SEPTEMBER: 'JULY', OCTOBER: 'JULY' } }, async () => {
        renderSeasonView();
        try {
            const bar = tlBarEl(0, 1);
            bar.focus();
            bar.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
            await wait(30);
            assert.strictEqual(getCurrentFarm().fields[0].nextCrop.sowingMonth, 'SEPTEMBER');
            assert.strictEqual(document.activeElement && document.activeElement.dataset.step, '1', 'the bar keeps the focus');
        } finally { tlLeaveTimeline(); }
    });
});

test('timeline edit: a click on an empty month offers the crops sown then, and the window names the fields', async () => {
    const farm = await tlScreenFarm();
    try {
        // Two fields with the same number tell apart by their hectares.
        const dup = farm.fields[2];
        dup.number = farm.fields[1].number;
        saveFarmData(farm);
        renderSeasonView();
        // The + is there without hovering.
        assert.ok(parseFloat(getComputedStyle(document.querySelector('#fields-timeline .timeline-add')).opacity) > 0.3);
        openTimelinePop(0, document.querySelector('#fields-timeline .timeline-add[data-idx="0"]'), { season: 1, month: 'OCTOBER' });
        const chips = [...document.querySelectorAll('#timeline-pop .sow-pick-chip')];
        assert.ok(chips.length && chips.every(c => cropSownIn(c.dataset.crop, 'OCTOBER')), 'only crops sown in October');
        assert.ok(document.querySelector('#timeline-pop .timeline-pop-actions-left'), 'removing sits apart');
        const pick = chips.find(c => c.dataset.crop !== 'Barley') || chips[0];
        pick.click();
        assert.strictEqual(document.querySelector('#timeline-pop .timeline-pop-crop').value, pick.dataset.crop);
        assert.strictEqual(document.querySelector('#timeline-pop .timeline-pop-month').value, 'OCTOBER');
        assert.ok(!document.querySelector('#timeline-pop .sow-pick-chip'), 'the chips go once a crop is picked');
        // A crop not sown in October: the window says so.
        const notOct = AVAILABLE_CROPS.find(c => !cropSownIn(c, 'OCTOBER') && SEASON_MONTHS.some(m => cropSownIn(c, m)));
        await setInput('#timeline-pop .timeline-pop-crop', notOct);
        const msg = document.querySelector('#timeline-pop .timeline-pop-msg').textContent;
        assert.ok(msg.startsWith(t('timelineMonthMoved').replace('{crop}', translateCropName(notOct)).replace('{month}', timelineMonthName('OCTOBER'))), msg);
        // Field chips: number, and hectares where the number is twice.
        await setInput('#timeline-pop .timeline-pop-crop', 'Barley');
        await setInput('#timeline-pop .timeline-pop-month', 'OCTOBER');
        const twin = document.querySelector('#timeline-pop .timeline-pop-chip[data-other="2"]');
        assert.ok(twin && twin.textContent.includes(`${(parseFloat(dup.area) || 0).toFixed(2)} ha`), twin && twin.textContent);
        assert.ok(twin.title.includes(t('thFieldNo')), 'the tip names the field');
    } finally { tlLeaveTimeline(); }
});

test('timeline edit: the how-to folds away, the edit window sits beside its bar and is modal', async () => {
    await tlScreenFarm();
    try {
        setSetting('timelineHelpHidden', 'false');
        renderSeasonView();
        const box = document.getElementById('fields-timeline');
        assert.ok(box.querySelector('.timeline-edit-hint'), 'the how-to shows at first');
        assert.ok(box.querySelector('.timeline-legend .timeline-swatch.is-manual .fa-hand'), 'set by hand: a hand, not only a shade');
        box.querySelector('#timeline-help-hide').click();
        assert.ok(!box.querySelector('.timeline-edit-hint'), 'gone after Got it');
        assert.ok(box.querySelector('#timeline-help-show'), 'a ? in the legend brings it back');
        box.querySelector('#timeline-help-show').click();
        assert.ok(box.querySelector('.timeline-edit-hint'));

        const bar = tlBarEl(0, 1);
        assert.ok(bar.getAttribute('aria-label').includes(bar.title.split(' · ')[0]), 'a screen reader gets the whole description');
        bar.click();
        await wait(50);
        const pop = document.getElementById('timeline-pop');
        assert.strictEqual(pop.getAttribute('aria-modal'), 'true');
        const p = pop.getBoundingClientRect(), b = bar.getBoundingClientRect();
        const covers = p.left < b.right && p.right > b.left && p.top < b.bottom && p.bottom > b.top;
        assert.ok(!covers, 'the window leaves its bar in view');
    } finally { setSetting('timelineHelpHidden', 'false'); tlLeaveTimeline(); }
});

test('whats new: Show leads from an entry to the place in the open farm', async () => {
    await freshFarm();
    const was = readChangelogSections;
    try {
        readChangelogSections = () => [{ version: APP_VERSION, lines: ['**New**', '- **Plan on the timeline**: crops on a timeline.', '- **Earlier seasons showed only what was harvested**: fixed.', '- **Gra wieloosobowa przez pokoje**: pokoje.'] }];
        setSetting('fieldsView', 'table');
        fieldsViewMode = null;
        const done = showWhatsNew(null);
        const body = document.getElementById('whats-new-body');
        const shows = body.querySelectorAll('.whats-new-show');
        assert.strictEqual(shows.length, 2, 'only entries that lead somewhere, in either changelog language');
        assert.ok(shows[0].textContent.includes(t('whatsNewShow')));
        shows[0].click();
        await done;
        await wait(120);
        assert.strictEqual(getFieldsViewMode(), 'timeline');
        assert.strictEqual(document.getElementById('fields-timeline').hidden, false);
    } finally {
        readChangelogSections = was;
        setSetting('fieldsView', 'table');
        fieldsViewMode = null;
        renderSeasonView();
    }
    assert.strictEqual(whatsNewShowTarget('Realistic Crop Rotation') === null, !RCR_DATA, 'the mod tab only with the mod');
});
