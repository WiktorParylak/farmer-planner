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
    const key = cropOrderKey('Lucernemeadow');
    const saved = CROP_AGRONOMY[key];
    try {
        assert.ok(isCutCrop('Grass') && isPerennialCrop('Grass'), 'base game grass from default-agronomy.json');
        assert.deepStrictEqual(cropCutMonths('Grass'), ['APRIL', 'JULY', 'OCTOBER']);
        assert.ok(!isCutCrop('Lucernemeadow'), 'unknown name, file not read');
        CROP_AGRONOMY[key] = parseCropGrowthXml(grassFruitXml('lucerneMeadow')).agronomy;
        assert.ok(isCutCrop('Lucernemeadow') && isPerennialCrop('Lucernemeadow'));
        assert.deepStrictEqual(feedCropUses('Lucernemeadow'), { feed: 'ROUGHAGE' });
        assert.strictEqual(cutsPerYear('Lucernemeadow', { grassCuts: 5 }), 3, 'cuts from the file, not the setting');
        CROP_AGRONOMY[key] = parseCropGrowthXml(grassFruitXml('lucerneMeadow', { withered: true })).agronomy;
        assert.ok(isCutCrop('Lucernemeadow') && !isPerennialCrop('Lucernemeadow'), 'dies off: sown again each year');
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
