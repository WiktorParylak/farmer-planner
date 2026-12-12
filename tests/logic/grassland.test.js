// Grassland: which crops are grassland, a field's season of cuts (made and
// planned), the old cut plan moved over, and what the rest of the app takes from it.

// A fruit type in the shape of the game's grass.xml; windrow and regrowth switchable.
function grassFruitXml(name, { windrow = 'grass_windrow', regrows = true, withered = false } = {}) {
    const p = (n, body) => `<period name="${n}" plantingAllowed="true">${body}</period>`;
    const grow = '<update startState="invisible" endState="greenSmall"/><update startState="greenSmall" endState="greenMiddle"/><update startState="greenMiddle" endState="harvestReady"/><update startState="cut" endState="greenSmall"/>';
    const spring = ['EARLY_SPRING', 'MID_SPRING', 'LATE_SPRING', 'EARLY_SUMMER', 'MID_SUMMER', 'LATE_SUMMER', 'EARLY_AUTUMN', 'MID_AUTUMN'].map(n => p(n, grow)).join('');
    return `<foliageType><foliageLayer>
        <foliageState name="invisible" isGrowing="true"/>
        <foliageState name="greenSmall" isGrowing="true" ${regrows ? 'regrowthStart="true"' : ''}/>
        <foliageState name="greenMiddle" isGrowing="true" isHarvestReady="true" yieldScale="0.5"/>
        <foliageState name="harvestReady" isGrowing="true" isHarvestReady="true"/>
        <foliageState name="cut" isCut="true"/>
        ${withered ? '<foliageState name="withered" isWithered="true"/>' : ''}
    </foliageLayer>
    <fruitType name="${name}"><harvest litersPerSqm="4.37"/>${windrow ? `<windrow fillType="${windrow}"/>` : ''}</fruitType>
    <growth><seasonal initialState="greenMiddle">${spring}
        <period name="LATE_AUTUMN"><update startState="harvestReady" endState="greenMiddle"/><update startState="cut" endState="greenSmall"/></period>
        <period name="EARLY_WINTER"/><period name="MID_WINTER"/>
        <period name="LATE_WINTER"><update startState="greenSmall" endState="greenMiddle"/><update startState="cut" endState="greenSmall"/></period>
    </seasonal></growth></foliageType>`;
}

// Grass as the base game has it: three cuts, three months to grow back.
const GRASS_INFO = {
    cutMonths: ['APRIL', 'JULY', 'OCTOBER'],
    regrowAfter: { APRIL: 'JULY', MAY: 'AUGUST', JUNE: 'SEPTEMBER', JULY: 'OCTOBER', AUGUST: 'NOVEMBER', OCTOBER: 'APRIL' }
};
const months = schedule => schedule.map(c => c.month + (c.done ? '*' : ''));

test('grassland: grows back and leaves a windrow that isn\'t straw', () => {
    assert.ok(grassCore.isGrasslandFruit(true, 'grass_windrow'));
    assert.ok(grassCore.isGrasslandFruit(true, 'alfalfa_windrow'));
    assert.ok(!grassCore.isGrasslandFruit(true, null), 'sugarcane / poplar: no windrow');
    assert.ok(!grassCore.isGrasslandFruit(true, 'straw'));
    assert.ok(!grassCore.isGrasslandFruit(false, 'grass_windrow'), 'cut once');
});

test('grassland: a map\'s meadow under its own name is grassland, with cut months from its growth table', () => {
    const lucerne = parseCropGrowthXml(grassFruitXml('lucerneMeadow', { windrow: 'alfalfa_windrow' }));
    assert.ok(lucerne && lucerne.agronomy.cutCrop);
    assert.strictEqual(lucerne.agronomy.windrow, 'ALFALFA_WINDROW');
    // Full grown at harvestReady (greenMiddle is only half the yield): three months a cycle.
    assert.deepStrictEqual(lucerne.agronomy.cutMonths, ['APRIL', 'JULY', 'OCTOBER']);
    assert.strictEqual(lucerne.agronomy.regrowAfter.APRIL, 'JULY');
    assert.strictEqual(lucerne.agronomy.regrowAfter.OCTOBER, 'APRIL', 'over the winter');
    const cane = parseCropGrowthXml(grassFruitXml('caneLike', { windrow: null }));
    assert.ok(cane && !cane.agronomy.cutCrop, 'grows back but no windrow');
});

test('grassland: the farm\'s own say, then the game\'s list, then the crop files, then the names', async () => {
    await freshFarm();
    const key = cropOrderKey('Clovermeadow');
    const saved = { agro: CROP_AGRONOMY[key], live: LIVE_CROP_STATES, own: GRASSLAND_OVERRIDES };
    try {
        assert.ok(isCutCrop('Grass') && isPerennialCrop('Grass'), 'base game grass from default-agronomy.json');
        assert.deepStrictEqual(cropCutMonths('Grass'), ['APRIL', 'JULY', 'OCTOBER']);
        assert.strictEqual(grasslandInfo('Grass').source, 'file');
        assert.ok(!isCutCrop('Clovermeadow'), 'unknown name, nothing read');
        assert.ok(isCutCrop('Alfalfa') || grasslandInfo('Alfalfa').source !== 'name', 'a crop not read keeps the old list');
        assert.ok(!isCutCrop('Sugarcane') && !isCutCrop('Wheat'));
        // The crop file.
        CROP_AGRONOMY[key] = parseCropGrowthXml(grassFruitXml('lucerneMeadow')).agronomy;
        assert.ok(isCutCrop('Clovermeadow') && isPerennialCrop('Clovermeadow'));
        assert.deepStrictEqual(feedCropUses('Clovermeadow'), { feed: 'ROUGHAGE' });
        CROP_AGRONOMY[key] = parseCropGrowthXml(grassFruitXml('lucerneMeadow', { withered: true })).agronomy;
        assert.ok(isCutCrop('Clovermeadow') && !isPerennialCrop('Clovermeadow'), 'dies off: sown again each season');
        // The running game's list wins over the file.
        LIVE_CROP_STATES = { ...saved.live, [key]: { regrows: true, windrow: 'STRAW' } };
        assert.ok(!isCutCrop('Clovermeadow'), 'the game says it leaves straw');
        // The farm's own setting wins over both.
        GRASSLAND_OVERRIDES = { [key]: true };
        assert.ok(isCutCrop('Clovermeadow'));
        assert.strictEqual(grasslandInfo('Clovermeadow').source, 'farm');
        assert.ok(!grasslandInfo('Clovermeadow', true).grass, 'without the farm\'s say: the game\'s');
        GRASSLAND_OVERRIDES = { [cropOrderKey('Grass')]: false };
        assert.ok(!isCutCrop('Grass') && !feedCropUses('Grass'), 'not grassland any more, not roughage either');
        // Grassland the game knows but no file tells when: the base game's grass months.
        GRASSLAND_OVERRIDES = {};
        delete CROP_AGRONOMY[key];
        LIVE_CROP_STATES = { ...saved.live, [key]: { regrows: true, windrow: 'GRASS_WINDROW' } };
        assert.deepStrictEqual(cropCutMonths('Clovermeadow'), cropCutMonths('Grass'));
    } finally {
        if (saved.agro) CROP_AGRONOMY[key] = saved.agro; else delete CROP_AGRONOMY[key];
        LIVE_CROP_STATES = saved.live;
        GRASSLAND_OVERRIDES = saved.own;
    }
});

test('grassland: the season\'s cuts roll on from the last one made', () => {
    const at = (grass, now = null) => grassCore.grassScheduleFrom(GRASS_INFO, { start: 'MARCH', use: 'hay', ...grass }, now);
    assert.deepStrictEqual(months(at({})), ['APRIL', 'JULY', 'OCTOBER'], 'nothing made: when it is fully grown');
    // A cut made late moves the rest along.
    assert.deepStrictEqual(months(at({ cuts: [{ month: 'MAY', from: 'game' }] })), ['MAY*', 'AUGUST', 'NOVEMBER']);
    assert.deepStrictEqual(months(at({ cuts: [{ month: 'APRIL' }, { month: 'JULY' }] })), ['APRIL*', 'JULY*', 'OCTOBER']);
    // Nothing past the season's end; the season counts from its start.
    assert.deepStrictEqual(months(grassCore.grassScheduleFrom(GRASS_INFO, { start: 'AUGUST' }, null)), ['OCTOBER', 'APRIL', 'JULY']);
    // Cuts planned in months gone by are dropped; this month's stays.
    assert.deepStrictEqual(months(at({}, 'AUGUST')), ['OCTOBER']);
    assert.deepStrictEqual(months(at({}, 'JULY')), ['JULY', 'OCTOBER']);
    // Uses: the field's, a single cut's own, a cut made keeps what it went to.
    const s = at({ use: 'hay', useByCut: { 2: 'silage' }, cuts: [{ month: 'APRIL', use: 'grass' }] });
    assert.deepStrictEqual(s.map(c => c.use), ['grass', 'silage', 'hay']);
    assert.deepStrictEqual(s.map(c => c.n), [1, 2, 3]);
    // The work done for the next cut belongs to it.
    const p = at({ prep: { fert: true }, cuts: [{ month: 'APRIL', prep: { roll: true } }] });
    assert.deepStrictEqual([p[0].prep, p[1].prep, p[2].prep], [{ roll: true }, { fert: true }, {}]);
});

test('grassland: cuts to come can be removed and planned in months of your own', () => {
    const grass = { start: 'MARCH', use: 'hay', cuts: [] };
    const at = (now = null) => months(grassCore.grassScheduleFrom(GRASS_INFO, grass, now));
    // Remove July, add June and September.
    grassCore.grassSetPlanned(GRASS_INFO, grass, 'JULY', false);
    assert.deepStrictEqual(at(), ['APRIL', 'OCTOBER']);
    grassCore.grassSetPlanned(GRASS_INFO, grass, 'JUNE', true);
    grassCore.grassSetPlanned(GRASS_INFO, grass, 'september', true);
    assert.deepStrictEqual(at(), ['APRIL', 'JUNE', 'SEPTEMBER', 'OCTOBER']);
    assert.deepStrictEqual([grass.skip, grass.extra], [['JULY'], ['JUNE', 'SEPTEMBER']]);
    // Adding a removed one back only undoes the removal; removing an added one forgets it.
    grassCore.grassSetPlanned(GRASS_INFO, grass, 'JULY', true);
    grassCore.grassSetPlanned(GRASS_INFO, grass, 'JUNE', false);
    assert.deepStrictEqual([grass.skip, grass.extra], [[], ['SEPTEMBER']]);
    assert.deepStrictEqual(at(), ['APRIL', 'JULY', 'SEPTEMBER', 'OCTOBER']);
    // Months gone by and months up to the last cut made drop out; numbers follow the order.
    assert.deepStrictEqual(at('AUGUST'), ['SEPTEMBER', 'OCTOBER']);
    grass.cuts = [{ month: 'SEPTEMBER' }];
    const s = grassCore.grassScheduleFrom(GRASS_INFO, grass, null);
    assert.deepStrictEqual(months(s), ['SEPTEMBER*', 'OCTOBER']);
    assert.deepStrictEqual(s.map(c => c.n), [1, 2]);
});

test('grassland: the window removes a cut to come and plans one in another month', async () => {
    const farm = await freshFarm();
    const idx = farm.fields.findIndex(f => f.number === '6');
    openGrassModal(idx);
    const body = document.getElementById('grass-body');
    const planned = () => grassFieldSchedule(getCurrentFarm(), getCurrentFarm().fields[idx]).filter(c => !c.done).map(c => c.month);
    const before = planned();
    assert.ok(before.length > 0, 'cuts to come on field 6');
    body.querySelector(`.grass-remove[data-month="${before[before.length - 1]}"]`).click();
    await wait(40);
    assert.deepStrictEqual(planned(), before.slice(0, -1));
    assert.ok(body.querySelector('.grass-reset'), 'a way back to the worked-out cuts');
    // Plan the removed one again from the month list.
    const sel = body.querySelector('.grass-add-month');
    sel.value = before[before.length - 1];
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    const add = body.querySelector('.grass-add-btn[data-kind="planned"]');
    assert.ok(!add.disabled);
    add.click();
    await wait(40);
    assert.deepStrictEqual(planned(), before);
    assert.deepStrictEqual(getCurrentFarm().fields[idx].grass.skip, []);
    document.getElementById('grass-close').click();
});

test('grassland: a season of cuts in litres by what each goes to', () => {
    const y = grassCore.grassYield([{ use: 'silage' }, { use: 'hay' }, { use: 'hay' }, { use: 'sale' }], 1000);
    assert.deepStrictEqual(y, { GRASS: 0, HAY: 2000, SILAGE: 1000, sale: 1000, total: 4000 });
    assert.strictEqual(grassCore.grassYield([{ use: 'hay' }], 0).total, 0);
});

test('grassland: the old cut plan moves over — cuts made, uses, the work for the next cut', () => {
    const field = {
        number: '6', crop: 'Grass', cutsCrop: 'Grass', cutsTouched: true,
        cuts: [
            { month: 'MAY', use: 'silage', harvested: true, fertilized: true, rolled: true, game: { harvested: true } },
            { month: 'JULY', use: 'hay', harvested: true },
            { month: 'OCTOBER', use: 'hay', auto: true, harvested: false, fertilized: true },
            { month: 'NOVEMBER', use: 'grass', harvested: false }
        ]
    };
    grassCore.migrateFieldCuts(field, { sownSeason: 2 });
    assert.ok(!('cuts' in field) && !('cutsCrop' in field) && !('cutsTouched' in field));
    const g = field.grass;
    assert.deepStrictEqual([g.crop, g.sownSeason, g.start, g.use, g.plough], ['Grass', 2, 'MAY', 'hay', false]);
    assert.deepStrictEqual(g.useByCut, { 1: 'silage', 4: 'grass' });
    assert.deepStrictEqual(g.cuts, [
        { month: 'MAY', use: 'silage', from: 'game', prep: { fert: true, lime: false, roll: true } },
        { month: 'JULY', use: 'hay', from: 'user', prep: { fert: false, lime: false, roll: false } }
    ]);
    assert.deepStrictEqual(g.prep, { fert: true, lime: false, roll: false });
    // A field without cuts just loses the old keys.
    const wheat = { crop: 'Wheat', cuts: [] };
    grassCore.migrateFieldCuts(wheat);
    assert.deepStrictEqual(wheat, { crop: 'Wheat' });
});

test('grassland: an old farm is moved over once; an archived season in memory', () => {
    const farm = {
        currentSeason: 3, feedPlan: { grassCuts: 4, chaffYield: 1 },
        fields: [
            { number: '6', crop: 'Grass', cuts: [{ month: 'APRIL', use: 'hay', harvested: true }] },
            { number: '7', crop: 'Wheat', cuts: [], cutsTouched: true }
        ]
    };
    assert.ok(migrateFarmGrass(farm));
    assert.strictEqual(farm.grassSchema, 1);
    assert.deepStrictEqual(farm.feedPlan, { chaffYield: 1 });
    assert.strictEqual(farm.fields[0].grass.sownSeason, 3, 'no archive: sown this season');
    assert.deepStrictEqual(farm.fields[1], { number: '7', crop: 'Wheat' });
    assert.ok(!migrateFarmGrass(farm), 'once');
    const archived = migrateSeasonFieldsGrass([{ number: '6', crop: 'Grass', cuts: [{ month: 'JULY', use: 'silage', harvested: true }] }]);
    assert.deepStrictEqual(archived[0].grass.cuts.map(c => c.month), ['JULY']);
});

test('grassland: a field keeps its grassland once it shows; another crop drops it', async () => {
    const farm = await freshFarm();
    const field = farm.fields.find(f => !isCutCrop(f.crop) && f.crop);
    field.crop = 'Grass';
    delete field.grass;
    assert.ok(ensureGrassFields(farm));
    assert.ok(GRASS_USES.includes(field.grass.use));
    assert.strictEqual(field.grass.sownSeason, farm.currentSeason, 'sown this season');
    assert.strictEqual(field.grass.crop, 'Grass');
    assert.ok(!ensureGrassFields(farm), 'once is enough');
    // The use the player picked stays.
    field.grass.use = 'sale';
    assert.ok(!ensureGrassFields(farm));
    assert.strictEqual(field.grass.use, 'sale');
    field.crop = 'Wheat';
    assert.ok(ensureGrassFields(farm));
    assert.strictEqual(field.grass, undefined);
});

test('grassland: the field log records cuts made and the work for the next one', async () => {
    const farm = await freshFarm();
    const field = farm.fields[0];
    field.number = '7+8';
    field.crop = 'Grass';
    field.grass = { crop: 'Grass', sownSeason: 1, start: 'MARCH', use: 'silage', useByCut: { 2: 'hay' }, plough: false, cuts: [], prep: {} };
    const stamp = { y: 3, m: 'MAY' };
    const ev = (id, type, crop) => ({ ...stamp, id, type, crop: crop || null });
    const log = { events: [] };
    const run = found => { found.forEach(f => log.events.push(ev(f.id, f.type, f.crop))); return grassApplyGameEvents(farm, log, found, stamp); };
    // Fertilizer before the first cut is work for it.
    run([{ id: '7', type: 'manure' }, { id: '8', type: 'fertilize' }]);
    assert.deepStrictEqual(field.grass.prep, { fert: true });
    // Only one of the two game fields mown: not yet.
    assert.deepStrictEqual(run([{ id: '7', type: 'mow', crop: 'Grass' }]), []);
    assert.strictEqual(run([{ id: '8', type: 'mow', crop: 'Grass' }]).length, 1);
    assert.deepStrictEqual(field.grass.cuts, [{ month: 'MAY', use: 'silage', from: 'game', prep: { fert: true } }]);
    assert.deepStrictEqual(field.grass.prep, {}, 'the next cut starts with nothing done');
    // The same cut seen again isn't a second one.
    assert.deepStrictEqual(run([{ id: '7', type: 'mow', crop: 'Grass' }, { id: '8', type: 'mow', crop: 'Grass' }]), []);
    // Lime and rolling go to the next cut and to the field.
    run([{ id: '7', type: 'lime' }, { id: '8', type: 'lime' }, { id: '7', type: 'roll' }, { id: '8', type: 'roll' }]);
    assert.ok(field.grass.prep.lime && field.grass.prep.roll && field.rolling);
    // The next cut made takes cut 2's own use.
    log.events = [];
    const later = { y: 3, m: 'AUGUST' };
    const found = [{ id: '7', type: 'mow', crop: 'Grass' }, { id: '8', type: 'mow', crop: 'Grass' }];
    found.forEach(f => log.events.push({ ...later, id: f.id, type: f.type, crop: f.crop }));
    grassApplyGameEvents(farm, log, found, later);
    assert.deepStrictEqual(field.grass.cuts.map(c => [c.month, c.use]), [['MAY', 'silage'], ['AUGUST', 'hay']]);
    // A cut ticked by hand in a month the game then shows: the same cut, now from the game.
    grassRecordCut(farm, field, 'OCTOBER', 'user');
    const oct = { y: 3, m: 'OCTOBER' };
    found.forEach(f => log.events.push({ ...oct, id: f.id, type: f.type, crop: f.crop }));
    grassApplyGameEvents(farm, log, found, oct);
    assert.deepStrictEqual(field.grass.cuts.map(c => [c.month, c.from]), [['MAY', 'game'], ['AUGUST', 'game'], ['OCTOBER', 'game']]);
    // Another crop's events don't touch grassland.
    log.events = [];
    assert.deepStrictEqual(run([{ id: '7', type: 'mow', crop: 'Wheat' }, { id: '8', type: 'mow', crop: 'Wheat' }]), []);
});

test('grassland: fertilizer counts once per cut still to come; Today asks for it after a cut', async () => {
    const farm = await freshFarm();
    farm.month = 'MAY';
    const field = farm.fields[0];
    field.crop = 'Grass';
    field.grass = { crop: 'Grass', sownSeason: 1, start: 'MARCH', use: 'hay', useByCut: {}, plough: false, cuts: [{ month: 'APRIL', use: 'hay', from: 'game', prep: {} }], prep: {} };
    assert.deepStrictEqual(months(grassFieldSchedule(farm, field)), ['APRIL*', 'JULY', 'OCTOBER']);
    assert.strictEqual(cutsToFertilize(farm, field), 2);
    const rates = { ...getSupplyRates(), assumeAllFertilized: true };
    const rowOf = () => buildSuppliesFertRows(farm, rates).rows.find(r => r.planKey === fertPlanKey(field, 0));
    assert.strictEqual(rowOf().times, 2);
    field.grass.prep = { fert: true };
    assert.strictEqual(cutsToFertilize(farm, field), 1, 'the next cut is fertilized already');
    field.grass.prep = {};
    // Today: the cut in April is made, the next not fertilized → in May "fertilize after the cut".
    const need = grassPrepNeeded(farm, field, 0);
    const work = todayCutWork(farm, field, 0, 'MAY', grassFieldSchedule(farm, field));
    assert.strictEqual(work.work === t('grassFertilizeNow'), !!need.fert);
    assert.deepStrictEqual(todayCutWork(farm, field, 0, 'SEPTEMBER', grassFieldSchedule(farm, field, 'SEPTEMBER')), {}, 'long after the cut: no reminder');
    // Mow now in the cut's month.
    assert.ok(grassCutDue(farm, field, 'JULY', grassFieldSchedule(farm, field, 'JULY')));
    assert.ok(!grassCutDue(farm, field, 'JUNE', grassFieldSchedule(farm, field, 'JUNE')));
});

test('grassland: the feed planner takes each cut as what it goes to', async () => {
    const farm = await freshFarm();
    const idx = farm.fields.findIndex(f => f.number === '6');
    const plan = getFeedPlan(farm), rates = getSupplyRates();
    const row = buildFeedSupply(farm, plan, rates).rows.find(r => r.idx === idx);
    assert.ok(row && row.use === 'cuts');
    // May for silage, July for hay, October planned for hay.
    assert.strictEqual(row.cuts, 3);
    assert.ok(row.byCategory.SILAGE > 0);
    assert.ok(Math.abs(row.byCategory.HAY - 2 * row.byCategory.SILAGE) < 1e-6);
    // The whole field for sale: nothing for the animals.
    farm.fields[idx].grass.use = 'sale';
    farm.fields[idx].grass.useByCut = {};
    farm.fields[idx].grass.cuts.forEach(c => { c.use = 'sale'; });
    const sold = buildFeedSupply(farm, plan, rates).rows.find(r => r.idx === idx);
    assert.strictEqual(sold.litres, 0);
});

test('grassland: the test farm\'s map meadow counts as grassland with its own two cuts', async () => {
    const farm = await freshFarm();
    const field = farm.fields.find(f => f.crop === 'Lucernemeadow');
    assert.ok(field, 'the map meadow is on the test farm');
    assert.ok(isCutCrop('Lucernemeadow') && AVAILABLE_CROPS.includes('Lucernemeadow'));
    assert.deepStrictEqual(cropCutMonths('Lucernemeadow'), ['MAY', 'AUGUST']);
    assert.deepStrictEqual(months(grassFieldSchedule(farm, field, null)), ['MAY', 'AUGUST']);
    assert.ok(field.grass.plough, 'marked to plough up');
});

test('grassland: the season summary counts the season\'s cuts per game field', () => {
    const g = cuts => ({ crop: 'Grass', start: 'MARCH', use: 'hay', cuts });
    const farm = { month: 'MARCH', fields: [
        { number: '6', crop: 'Grass', grass: g([]) },
        { number: '7+8', crop: 'Grass', grass: g([{ month: 'MAY' }, { month: 'AUGUST' }]) },
        { number: '9', crop: 'Wheat' }
    ] };
    // Field 6: April, July, October; 7+8: May, August, November — on two game fields.
    assert.deepStrictEqual(seasonSummaryPlannedCuts(farm), { Grass: 9 });
});

test('grassland: the meadow as the game has it (Farmer Planner Link\'s growth states), shown only', () => {
    const saved = LIVE_CROP_STATES;
    try {
        LIVE_CROP_STATES = { GRASS: { cutState: 5, regrows: true, firstRegrowthState: 2, minHarvest: 3, maxHarvest: 4, windrow: 'GRASS_WINDROW' } };
        const field = { number: '6', crop: 'Grass', grass: { crop: 'Grass', start: 'MARCH', use: 'hay', cuts: [{ month: 'MAY', from: 'game' }] } };
        const row = o => ({ 6: Object.assign({ id: '6', fruitType: 'GRASS', areaHa: 4, cutShare: null }, o) });
        assert.deepStrictEqual(meadowLiveState(field, row({ growthState: 3, cutShare: 0.4 })), { kind: 'mowing', pct: 40 });
        assert.deepStrictEqual(meadowLiveState(field, row({ growthState: 5 })), { kind: 'mown' });
        assert.deepStrictEqual(meadowLiveState(field, row({ growthState: 4 })), { kind: 'ready' });
        const growing = meadowLiveState(field, row({ growthState: 2 }));
        assert.strictEqual(growing.kind, 'regrowing');
        assert.strictEqual(growing.month, grasslandInfo('Grass').regrowAfter.MAY || null, 'ready again after the last cut');
        assert.strictEqual(meadowLiveState(field, row({ fruitType: 'WHEAT', growthState: 2 })), null, 'another crop in the game');
        LIVE_CROP_STATES = {};
        assert.strictEqual(meadowLiveState(field, row({ growthState: 5 })), null, 'without the link: nothing told');
        assert.strictEqual(field.grass.cuts.length, 1, 'nothing ticked or changed');
    } finally {
        LIVE_CROP_STATES = saved;
    }
});

test('grassland: the window marks a cut, takes it back and ploughs up', async () => {
    const farm = await freshFarm();
    const idx = farm.fields.findIndex(f => f.number === '6');
    openGrassModal(idx);
    const body = document.getElementById('grass-body');
    assert.ok(body.querySelector('.grass-plough'), 'perennial grass can be ploughed up');
    assert.strictEqual(body.querySelectorAll('.grass-cut').length, 3);
    body.querySelector('.grass-mark').click();
    await wait(40);
    let field = getCurrentFarm().fields[idx];
    assert.deepStrictEqual(field.grass.cuts.map(c => [c.month, c.from]), [['MAY', 'game'], ['JULY', 'user'], ['OCTOBER', 'user']]);
    document.querySelector('#grass-body .grass-undo[data-n="3"]').click();
    await wait(40);
    field = getCurrentFarm().fields[idx];
    assert.strictEqual(field.grass.cuts.length, 2);
    document.querySelector('#grass-body .grass-use[data-use="silage"]').click();
    await wait(40);
    document.querySelector('#grass-body .grass-plough').click();
    await wait(40);
    field = getCurrentFarm().fields[idx];
    assert.deepStrictEqual([field.grass.use, field.grass.plough], ['silage', true]);
    document.getElementById('grass-close').click();
});

test('grassland: the farm settings mark a crop as grassland and back, saved at once', async () => {
    await freshFarm();
    const saved = GRASSLAND_OVERRIDES;
    try {
        document.getElementById('settings-btn').click();
        await wait(60);
        showSettingsTab('planner');
        const chip = () => document.querySelector(`#grassland-crops .grassland-crop[data-crop="Wheat"]`);
        assert.strictEqual(chip().getAttribute('aria-pressed'), 'false');
        chip().click();
        assert.deepStrictEqual(getCurrentFarm().grasslandOverrides, { [cropOrderKey('Wheat')]: true });
        assert.ok(isCutCrop('Wheat'));
        assert.strictEqual(chip().getAttribute('aria-pressed'), 'true');
        chip().click();
        assert.deepStrictEqual(getCurrentFarm().grasslandOverrides, {}, 'back to what the game says: nothing kept');
        assert.ok(!isCutCrop('Wheat'));
    } finally {
        GRASSLAND_OVERRIDES = saved;
        document.getElementById('cancel-settings-btn').click();
    }
});
