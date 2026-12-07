// Farmer Planner Link, format 3: the breeds as the game has them, the farm's
// barns and the birth log. Only the birth log is kept in the farm, summed into
// farm.offspringCalibration; the rest is for the planner's sums while the game runs.

const xmlRoot = text => new DOMParser().parseFromString(text, 'text/xml').documentElement;

const LIVE_DATA = `<farmerPlannerLink session="s1" rev="4">
    <animals priceMultiplier="1.8">
        <subType name="PIG_LANDRACE" type="PIG" supportsReproduction="true" reproductionMinAgeMonth="6" reproductionDurationMonth="4" malePart="BOAR_LANDRACE" inseminationCost="10" maxAge="180">
            <buyAge age="0"/><buyAge age="3"/>
            <price age="0" buy="200" sell="150" transport="10"/><price age="6" buy="600" sell="500" transport="12"/>
            <offspring n="8" p="40"/><offspring n="12" p="60"/>
        </subType>
        <subType name="BOAR_LANDRACE" type="PIG" supportsReproduction="false"/>
    </animals>
</farmerPlannerLink>`;

const LIVE_ANIMALS = `<farmerPlannerLink farmId="1" session="s1" rev="7">
    <barn id="barnA" filename="$data/pigBarn.xml" name="Pigs" numAnimals="62" maxNumAnimals="100" productivity="0.8" dailyUpkeep="100" automaticInsemination="true">
        <animal subType="PIG_LANDRACE" numAnimals="10" age="6" health="100" reproduction="0" monthsSinceLastBirth="0" hadABirth="true" isInseminated="false" sellPrice="450"/>
        <animal subType="PIG_LANDRACE" numAnimals="52" age="0" health="100" sellPrice="135"/>
    </barn>
    <births>
        <birth barn="barnA" subType="PIG_LANDRACE" mothers="10" young="100" period="5" capped="false"/>
        <birth barn="barnA" subType="PIG_LANDRACE" mothers="10" young="0" period="6" capped="true"/>
    </births>
</farmerPlannerLink>`;

test('link animals: data.xml gives the breeds, animals.xml the barns and the births', () => {
    const defs = parseLiveData(xmlRoot(LIVE_DATA)).animals;
    assert.strictEqual(defs.priceMultiplier, 1.8);
    const pig = defs.subTypes.PIG_LANDRACE;
    assert.deepStrictEqual(pig.buyAges, [0, 3]);
    assert.deepStrictEqual(pig.prices.sellPrice, [{ ageMonth: 0, value: 150 }, { ageMonth: 6, value: 500 }]);
    assert.deepStrictEqual(pig.offspring, [{ n: 8, p: 40 }, { n: 12, p: 60 }]);
    assert.strictEqual(pig.malePart, 'BOAR_LANDRACE');
    assert.strictEqual(defs.subTypes.BOAR_LANDRACE.prices, null, 'no prices: none made up');
    const a = parseLiveAnimals(xmlRoot(LIVE_ANIMALS));
    assert.strictEqual(a.rev, 7);
    assert.strictEqual(a.barns[0].productivity, 0.8);
    assert.strictEqual(a.barns[0].automaticInsemination, true);
    assert.strictEqual(a.barns[0].clusters[0].hadABirth, true);
    assert.strictEqual(a.barns[0].clusters[1].hadABirth, null, 'missing is not false');
    assert.strictEqual(a.births.length, 2);
    assert.strictEqual(LIVE_LINK_FORMAT, 3, 'the same as FORMAT_VERSION in the mod');
});

test('link animals: the birth log sums into the farm once, without full barns', async () => {
    const farm = await freshFarm();
    const saved = ANIMAL_MODS;
    try {
        ANIMAL_MODS = null;
        delete farm.offspringCalibration;
        const a = parseLiveAnimals(xmlRoot(LIVE_ANIMALS));
        assert.strictEqual(applyLiveBirths(farm, a, 's1'), true);
        let m = farm.offspringCalibration.PIG_LANDRACE;
        assert.deepStrictEqual([m.mothers, m.young, m.births, m.mods, m.source], [10, 100, 1, 'base', 'link'], 'the capped one left out');
        assert.strictEqual(applyLiveBirths(farm, a, 's1'), false, 'the same file read again');
        assert.strictEqual(farm.offspringCalibration.PIG_LANDRACE.births, 1);
        assert.strictEqual(applyLiveBirths(farm, a, 's-reloaded'), false, 'the same births after loading the save again');
        // Another game session: new events (a new period; the same one is the same birth).
        applyLiveBirths(farm, { births: [{ barn: 'barnA', subType: 'PIG_LANDRACE', mothers: 10, young: 90, period: 7 }] }, 's2');
        applyLiveBirths(farm, { births: [{ barn: 'barnA', subType: 'PIG_LANDRACE', mothers: 10, young: 110, period: 9 }] }, 's2');
        m = farm.offspringCalibration.PIG_LANDRACE;
        assert.deepStrictEqual([m.mothers, m.young, m.births], [30, 300, 3]);
        // Three births and 30 mothers: the planner takes 10 a mother.
        assert.strictEqual(breedingRules(farm, 'PIG_LANDRACE').perMother, 10);
        assert.ok(breedingRules(farm, 'PIG_LANDRACE').measured);
        // Measured again with EAS on: starts over, the old one kept aside.
        ANIMAL_MODS = { eas: { lactation: {}, breeding: {} }, animalPackageXml: [] };
        const key = animalModsKey(farm);
        if (key !== 'base') {
            applyLiveBirths(farm, { births: [{ barn: 'barnA', subType: 'PIG_LANDRACE', mothers: 4, young: 40, period: 12 }] }, 's3');
            m = farm.offspringCalibration.PIG_LANDRACE;
            assert.deepStrictEqual([m.births, m.mods, m.previous.births], [1, key, 3]);
        }
    } finally { ANIMAL_MODS = saved; }
});

test('link animals: the planner takes the game\'s prices, dealer ages and litters while it runs', async () => {
    const farm = await freshFarm();
    const savedLive = liveAnimals, savedMods = ANIMAL_MODS;
    const defs = parseLiveData(xmlRoot(LIVE_DATA)).animals;
    const barns = parseLiveAnimals(xmlRoot(LIVE_ANIMALS)).barns;
    try {
        liveAnimals = () => ({ defs, barns });
        // The game pays 450 for a 6-month pig whose curve says 500, 135 for 150 at 0: 90 %.
        assert.ok(Math.abs(liveAnimalPriceFactor({ defs, barns }, 'PIG_LANDRACE') - 0.9) < 1e-9);
        const pig = parseEasSubTypeBody(`<reproduction><key numOfAnimals="10" probability="100"/></reproduction>`);
        ANIMAL_MODS = { eas: { lactation: {}, breeding: { PIG: { inseminationCost: 10, maxAge: 180, subTypes: { default: pig } } } }, animalPackageXml: [] };
        const ctx = breedPlanContext(farm, 'PIG_LANDRACE', 'barn:dev-pigbarn');
        assert.ok(ctx.live);
        assert.deepStrictEqual(ctx.buyAges, [0, 3]);
        assert.ok(Math.abs(interpolateNeedCurve(ctx.animalPrices.sellPrice, 6) - 450) < 1e-9, 'the curve at the game\'s factor');
        assert.strictEqual(interpolateNeedCurve(ctx.animalPrices.buyPrice, 6), 600, 'the dealer\'s price isn\'t the herd\'s');
        if (ctx.rules.source === 'eas' && !ctx.rules.measured) {
            assert.ok(Math.abs(ctx.rules.perMother - 10.4) < 1e-9, 'the litters the game draws from');
        }
        // Without the game: the files again.
        liveAnimals = () => null;
        const off = breedPlanContext(farm, 'PIG_LANDRACE', 'barn:dev-pigbarn');
        assert.ok(!off.live);
        assert.deepStrictEqual(off.buyAges, ANIMAL_NEEDS_DATA.PIG_LANDRACE.buyAges);
    } finally { liveAnimals = savedLive; ANIMAL_MODS = savedMods; }
});

test('link animals: the measurement shows in the settings and can be cleared', async () => {
    const farm = await freshFarm();
    farm.offspringCalibration = { _seen: ['x'], SHEEP_LANDRACE: { mothers: 4, young: 6, births: 2, mods: animalModsKey(farm) } };
    assert.deepStrictEqual(offspringMeasuredBreeds(farm), ['SHEEP_LANDRACE']);
    const html = liveOffspringSettingsHtml(farm);
    assert.ok(html.includes('clearOffspring'));
    assert.ok(html.includes(t('liveOffspringTooFew')), 'two births are not enough yet');
    delete farm.offspringCalibration;
    assert.strictEqual(liveOffspringSettingsHtml(farm), '');
});
