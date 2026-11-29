// Grassland: which crops the crop files make grassland, and when they can be cut.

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

test('grassland: the crop files decide, the old names only for crops not read', async () => {
    await freshFarm();
    const key = cropOrderKey('Clovermeadow');
    const saved = CROP_AGRONOMY[key];
    try {
        assert.ok(isCutCrop('Grass') && isPerennialCrop('Grass'), 'base game grass from default-agronomy.json');
        assert.deepStrictEqual(cropCutMonths('Grass'), ['APRIL', 'JULY', 'OCTOBER']);
        assert.ok(!isCutCrop('Clovermeadow'), 'unknown name, file not read');
        CROP_AGRONOMY[key] = parseCropGrowthXml(grassFruitXml('lucerneMeadow')).agronomy;
        assert.ok(isCutCrop('Clovermeadow') && isPerennialCrop('Clovermeadow'));
        assert.deepStrictEqual(feedCropUses('Clovermeadow'), { feed: 'ROUGHAGE' });
        assert.strictEqual(cutsPerYear('Clovermeadow', { grassCuts: 5 }), 3, 'cuts from the file, not the setting');
        CROP_AGRONOMY[key] = parseCropGrowthXml(grassFruitXml('lucerneMeadow', { withered: true })).agronomy;
        assert.ok(isCutCrop('Clovermeadow') && !isPerennialCrop('Clovermeadow'), 'dies off: sown again each year');
        assert.ok(isCutCrop('Alfalfa'), 'a crop not read keeps the old list');
        assert.ok(!isCutCrop('Sugarcane') && !isCutCrop('Wheat'));
    } finally {
        if (saved) CROP_AGRONOMY[key] = saved; else delete CROP_AGRONOMY[key];
    }
});

test('grassland: a field without cuts gets the crop\'s plan; a touched one is left alone', async () => {
    const farm = await freshFarm();
    const field = farm.fields.find(f => !isCutCrop(f.crop)) || farm.fields[0];
    field.crop = 'Grass';
    field.cuts = [];
    delete field.cutsTouched;
    assert.ok(fillAutoCutPlans(farm));
    assert.deepStrictEqual(field.cuts.map(c => c.month), ['APRIL', 'JULY', 'OCTOBER']);
    assert.ok(field.cuts.every(c => c.auto && CUT_USES.includes(c.use) && !c.harvested));
    assert.ok(!fillAutoCutPlans(farm), 'a plan once is enough');
    // Another grassland on the field: an untouched plan is made again for it.
    field.crop = 'Meadow';
    assert.ok(fillAutoCutPlans(farm));
    assert.strictEqual(field.cutsCrop, 'Meadow');
    // The player's own plan stays, even emptied.
    field.cuts = [];
    field.cutsTouched = true;
    assert.ok(!fillAutoCutPlans(farm));
    assert.deepStrictEqual(field.cuts, []);
});

test('grassland: a new season plans the same uses again; planning again keeps the cuts made', async () => {
    const farm = await freshFarm();
    const field = farm.fields[0];
    field.crop = 'Grass';
    field.cuts = [
        { month: 'MAY', use: 'silage', harvested: true, fertilized: true },
        { month: 'AUGUST', use: 'hay', harvested: false }
    ];
    const next = nextSeasonCuts(farm, field);
    assert.deepStrictEqual(next.map(c => [c.month, c.use]), [['APRIL', 'silage'], ['JULY', 'hay'], ['OCTOBER', 'hay']]);
    assert.ok(next.every(c => !c.harvested && !c.fertilized));
    field.cutsTouched = true;
    assert.ok(replanCuts(farm, field));
    assert.ok(!field.cutsTouched);
    assert.deepStrictEqual(field.cuts.map(c => [c.month, !!c.harvested]), [['APRIL', false], ['MAY', true], ['JULY', false], ['OCTOBER', false]]);
    // New Season keeps grassland with that fresh plan.
    clearFieldForNewSeason(field, 0, 1, getSupplyRates());
    assert.strictEqual(field.crop, 'Grass');
    assert.deepStrictEqual(field.cuts.map(c => c.month), ['APRIL', 'JULY', 'OCTOBER']);
    assert.ok(field.cuts.every(c => c.auto && !c.harvested));
});

test('grassland: the field log ticks the cut plan — mowing, fertilizer, lime, rolling; unplanned mowing adds a cut', async () => {
    const farm = await freshFarm();
    const field = farm.fields[0];
    field.number = '7+8';
    field.crop = 'Grass';
    field.cuts = [
        { month: 'APRIL', use: 'silage', harvested: false },
        { month: 'JULY', use: 'hay', harvested: false }
    ];
    const stamp = { y: 3, m: 'MAY' };
    const ev = (id, type, crop) => ({ ...stamp, id, type, crop: crop || null });
    const log = { events: [] };
    const run = found => { found.forEach(f => log.events.push(ev(f.id, f.type, f.crop))); return tickCutsFromLog(farm, log, found, stamp); };
    // Only one of the two game fields mown: not yet.
    assert.deepStrictEqual(run([{ id: '7', type: 'mow', crop: 'Grass' }]), []);
    // Both: the earliest open cut (none planned in May).
    assert.strictEqual(run([{ id: '8', type: 'mow', crop: 'Grass' }]).length, 1);
    assert.ok(field.cuts[0].harvested && field.cuts[0].game.harvested);
    // Fertilizer after it goes to the next cut, and the field gets limed / rolled.
    run([{ id: '7', type: 'manure' }, { id: '8', type: 'fertilize' }, { id: '7', type: 'lime' }, { id: '8', type: 'lime' }, { id: '7', type: 'roll' }, { id: '8', type: 'roll' }]);
    assert.ok(field.cuts[1].fertilized && field.cuts[1].game.fertilized);
    assert.ok(field.cuts[1].limed && field.rolling && field.cuts[1].rolled);
    assert.ok(!field.cuts[0].fertilized, 'the cut made stays as it was');
    // Mowing with every cut done: a new cut, made this month.
    field.cuts[1].harvested = true;
    log.events = [];
    run([{ id: '7', type: 'mow', crop: 'Grass' }, { id: '8', type: 'mow', crop: 'Grass' }]);
    assert.strictEqual(field.cuts.length, 3);
    assert.deepStrictEqual([field.cuts[2].month, field.cuts[2].use, field.cuts[2].harvested], ['MAY', 'hay', true]);
    // Another crop's events don't touch grassland.
    log.events = [];
    assert.deepStrictEqual(run([{ id: '7', type: 'mow', crop: 'Wheat' }, { id: '8', type: 'mow', crop: 'Wheat' }]), []);
});

test('grassland: fertilizer counts once per cut still to fertilize; Today asks for it after a cut', async () => {
    const farm = await freshFarm();
    const field = farm.fields[0];
    field.crop = 'Grass';
    field.cuts = [
        { month: 'APRIL', use: 'hay', harvested: true, fertilized: true },
        { month: 'JULY', use: 'hay', harvested: false, fertilized: false },
        { month: 'OCTOBER', use: 'hay', harvested: false, fertilized: false }
    ];
    assert.strictEqual(cutsToFertilize(field), 2);
    assert.strictEqual(cutsToFertilize({ crop: 'Grass', cuts: [] }), 3, 'no plan: the crop\'s cuts a year');
    const rates = { ...getSupplyRates(), assumeAllFertilized: true };
    const rowOf = () => buildSuppliesFertRows(farm, rates).rows.find(r => r.planKey === fertPlanKey(field, 0));
    const two = rowOf();
    assert.strictEqual(two && two.times, 2);
    field.cuts[1].fertilized = true;
    const one = rowOf();
    if (two.hasPlan) assert.ok(Math.abs(one.mineralAbs * 2 - two.mineralAbs) < 1e-6, 'half the fertilizer');
    field.cuts[2].fertilized = true;
    assert.ok(!rowOf(), 'every cut fertilized: nothing to buy');
    // Today: the cut in April is done, the next not fertilized → in May "fertilize after the cut".
    field.cuts[1].fertilized = false;
    const need = cutChecksNeeded(farm, field, 0, 1);
    const work = todayCutWork(farm, field, 0, 'MAY');
    assert.strictEqual(work.work === t('cutFertilizeNow'), !!need.fertilized);
    assert.deepStrictEqual(todayCutWork(farm, field, 0, 'SEPTEMBER'), {}, 'long after the cut: no reminder');
});

test('grassland: a cut planned before the field grows back is flagged with the month it is ready', () => {
    const field = { crop: 'Grass', cuts: [{ month: 'APRIL' }, { month: 'MAY' }, { month: 'OCTOBER' }] };
    assert.strictEqual(cutTooEarly(field, 0), null, 'the first cut has nothing before it');
    assert.strictEqual(cutTooEarly(field, 1), CROP_AGRONOMY[cropOrderKey('Grass')].regrowAfter.APRIL);
    assert.strictEqual(cutTooEarly(field, 2), null);
    field.cuts[1].harvested = true;
    assert.strictEqual(cutTooEarly(field, 1), null, 'a cut made is past warning');
});

test('grassland: the test farm\'s map meadow counts as grassland and gets its own two cuts', async () => {
    const farm = await freshFarm();
    const field = farm.fields.find(f => f.crop === 'Lucernemeadow');
    assert.ok(field, 'the map meadow is on the test farm');
    assert.ok(isCutCrop('Lucernemeadow') && AVAILABLE_CROPS.includes('Lucernemeadow'));
    assert.deepStrictEqual(cropCutMonths('Lucernemeadow'), ['MAY', 'AUGUST']);
    fillAutoCutPlans(farm);
    assert.deepStrictEqual(field.cuts.map(c => c.month), ['MAY', 'AUGUST']);
    assert.ok(field.cuts.every(c => c.auto));
});

test('grassland: the season summary counts the planned cuts per game field', () => {
    const farm = { fields: [
        { number: '6', crop: 'Grass', cuts: [{}, {}, {}] },
        { number: '7+8', crop: 'Grass', cuts: [{}, {}] },
        { number: '9', crop: 'Wheat', cuts: [{}] }
    ] };
    assert.deepStrictEqual(seasonSummaryPlannedCuts(farm), { Grass: 7 });
});

test('grassland: the meadow as the game has it (Farmer Planner Link\'s growth states), shown only', () => {
    const saved = LIVE_CROP_STATES;
    try {
        LIVE_CROP_STATES = { GRASS: { cutState: 5, regrows: true, firstRegrowthState: 2, minHarvest: 3, maxHarvest: 4, windrow: 'GRASS_WINDROW' } };
        const field = { number: '6', crop: 'Grass', cuts: [{ month: 'MAY', harvested: true }] };
        const row = o => ({ 6: Object.assign({ id: '6', fruitType: 'GRASS', areaHa: 4, cutShare: null }, o) });
        assert.deepStrictEqual(meadowLiveState(field, row({ growthState: 3, cutShare: 0.4 })), { kind: 'mowing', pct: 40 });
        assert.deepStrictEqual(meadowLiveState(field, row({ growthState: 5 })), { kind: 'mown' });
        assert.deepStrictEqual(meadowLiveState(field, row({ growthState: 4 })), { kind: 'ready' });
        const growing = meadowLiveState(field, row({ growthState: 2 }));
        assert.strictEqual(growing.kind, 'regrowing');
        assert.strictEqual(growing.month, (cropFileRead('Grass').regrowAfter || {}).MAY || null, 'ready again from the crop file');
        assert.strictEqual(meadowLiveState(field, row({ fruitType: 'WHEAT', growthState: 2 })), null, 'another crop in the game');
        LIVE_CROP_STATES = {};
        assert.strictEqual(meadowLiveState(field, row({ growthState: 5 })), null, 'without the link: nothing told');
        assert.strictEqual(field.cuts[0].harvested, true, 'nothing ticked or changed');
        assert.strictEqual(field.cuts.length, 1);
    } finally {
        LIVE_CROP_STATES = saved;
    }
});
