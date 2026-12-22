// One formula for what animals eat and give: curves per head and in-game
// month, AFC's scale and EAS lactation applied once, a day = a month / days.

test('animal model: a day is the month divided by the save\'s days per month', async () => {
    const farm = await freshFarm();
    const c = { subType: 'COW_HOLSTEIN', numAnimals: 10, age: 30, health: 100 };
    const month = clusterMonthNeed(farm, c, 'food');
    assert.ok(Math.abs(month - interpolateNeedCurve(ANIMAL_NEEDS_DATA.COW_HOLSTEIN.food, 30) * feedConsumptionScale(farm) * 10) < 1e-9);
    const days = { ...farm, daysPerPeriod: 3 };
    assert.ok(Math.abs(clusterDayNeed(days, c, 'food') - clusterMonthNeed(days, c, 'food') / 3) < 1e-9);
});

test('animal model: the barn, the feed planner and Today agree on a barn\'s food', async () => {
    const farm = await freshFarm();
    const b = (farm.animalBuildings || []).find(x => (x.clusters || []).some(c => ANIMAL_NEEDS_DATA[c.subType] && animalTypeOf(c.subType)));
    assert.ok(b, 'the test farm has a barn with known animals');
    const known = b.clusters.filter(c => ANIMAL_NEEDS_DATA[c.subType] && animalTypeOf(c.subType));
    const perDay = known.reduce((s, c) => s + clusterDayNeed(farm, c, 'food'), 0);
    // The herd itself; the young born over the year are feed-young.test.js's.
    const need = buildBarnFeedNeed({ ...b, clusters: known }, { ...getFeedPlan(farm), countYoung: false }, farm);
    assert.ok(Math.abs(need.foodNow / feedDaysPerPeriod(farm) - perDay) < 1e-6, `${need.foodNow} vs ${perDay}`);
    const year = known.reduce((s, c) => s + clusterYearNeed(farm, c, 'food'), 0);
    assert.ok(Math.abs(need.food - year) < 1e-6);
});

test('animal model: output follows the ration\'s weight for milk, not for manure', async () => {
    const farm = await freshFarm();
    const s = { subType: 'COW_HOLSTEIN', age: 30 };
    const half = { efficiency: 50 };
    const milk = animalMonthOutput(farm, s, 'MILK', null);
    assert.ok(milk > 0);
    assert.ok(Math.abs(animalMonthOutput(farm, s, 'MILK', half) - milk / 2) < 1e-9);
    assert.strictEqual(animalMonthOutput(farm, s, 'MANURE', half), animalMonthOutput(farm, s, 'MANURE', null));
});

test('animal model: a breed file gives its prices and the ages the dealer sells', () => {
    const xml = `<animals><animal type="COW"><subType subType="COW_TEST">
        <input><food><key ageMonth="0" value="10"/><key ageMonth="12" value="100"/></food></input>
        <buyPrice><key ageMonth="0" value="200"/><key ageMonth="24" value="1500"/></buyPrice>
        <sellPrice><key ageMonth="0" value="150"/></sellPrice>
        <visuals><visual minAge="0" canBeBought="true"/><visual minAge="6"/><visual minAge="12" canBeBought="false"/><visual minAge="18" canBeBought="true"/></visuals>
    </subType></animal></animals>`;
    const def = parseAnimalNeedsXml(xml).COW_TEST;
    assert.deepStrictEqual(def.prices.buyPrice, [{ ageMonth: 0, value: 200 }, { ageMonth: 24, value: 1500 }]);
    assert.strictEqual(def.prices.sellPrice.length, 1);
    assert.deepStrictEqual(def.buyAges, [0, 6, 18]);
    assert.deepStrictEqual(DEFAULT_ANIMALS.COW_HOLSTEIN.buyAges, [0, 6, 18], 'the base game data has them too');
});

test('animal model: a barn\'s price, upkeep and places come with the game data', () => {
    const barn = barnPlaceableInfo('$data/placeables/brandless/animalHusbandries/cowBarn/cowBarn.xml', null);
    assert.deepStrictEqual([barn.animalType, barn.maxNumAnimals, barn.price, barn.dailyUpkeep], ['COW', 35, 85000, 200]);
    assert.ok(baseBarnsFor('PIG').length >= 2, 'a list to pick a new barn from');
    const mod = readBarnPlaceableXml('<placeable><storeData><price>5000</price><dailyUpkeep>12</dailyUpkeep></storeData><husbandry><animals type="sheep" maxNumAnimals="40"/></husbandry></placeable>');
    assert.deepStrictEqual(mod, { price: 5000, dailyUpkeep: 12, animalType: 'SHEEP', maxNumAnimals: 40 });
    assert.strictEqual(readBarnPlaceableXml('<placeable><storeData><price>1</price></storeData></placeable>'), null);
});

test('breeding rules: the base game gives one young a mother, into free places only', async () => {
    const farm = await freshFarm();
    const saved = ANIMAL_MODS;
    try {
        ANIMAL_MODS = null;
        const r = breedingRules(farm, 'PIG_LANDRACE');
        assert.deepStrictEqual([r.source, r.perMother, r.capByPlaces, r.minHealth, r.needsInsemination], ['base', 1, true, 75, false]);
    } finally { ANIMAL_MODS = saved; }
});

test('breeding rules: EAS draws the young from its table, needs insemination, has no cap', async () => {
    const farm = await freshFarm();
    const saved = ANIMAL_MODS;
    const pig = parseEasSubTypeBody(`<reproduction><key numOfAnimals="8" probability="20"/><key numOfAnimals="9" probability="20"/><key numOfAnimals="10" probability="20"/><key numOfAnimals="11" probability="20"/><key numOfAnimals="12" probability="20"/></reproduction>
        <inseminationProbabilities tooOldAge="48" steps="4"><key monthSinceLastBirth="0" probability="0"/><key monthSinceLastBirth="1" probability="40"/><key monthSinceLastBirth="2" probability="80"/></inseminationProbabilities>`);
    try {
        ANIMAL_MODS = { eas: { lactation: {}, breeding: { PIG: { inseminationCost: 10, maxAge: 180, maxAgeDiePercentage: 5, subTypes: { default: pig, PIG_LANDRACE: { malePart: 'BOAR_LANDRACE' } } } } }, animalPackageXml: [] };
        const r = breedingRules(farm, 'PIG_LANDRACE');
        assert.deepStrictEqual([r.source, r.perMother, r.maleShare, r.capByPlaces, r.minHealth, r.inseminationCost], ['eas', 10, 0.5, false, 0, 10]);
        assert.strictEqual(inseminationChance(r, { hadABirth: false, age: 10 }), 100, 'before the first birth');
        assert.strictEqual(inseminationChance(r, { hadABirth: true, monthsSinceLastBirth: 1, age: 10 }), 40);
        assert.strictEqual(inseminationChance(r, { hadABirth: true, monthsSinceLastBirth: 5, age: 10 }), 80, 'later months keep the last key');
        assert.strictEqual(inseminationChance(r, { hadABirth: true, monthsSinceLastBirth: 5, age: 56 }), 78, 'old sows a step less per 4 months');
        // A breed's own table in its animals.xml wins over the mod's.
        const own = ANIMAL_NEEDS_DATA.PIG_LANDRACE;
        ANIMAL_NEEDS_DATA.PIG_LANDRACE = { ...own, eas: { offspring: [{ n: 4, p: 50 }, { n: 6, p: 50 }] } };
        try { assert.strictEqual(breedingRules(farm, 'PIG_LANDRACE').perMother, 5); }
        finally { ANIMAL_NEEDS_DATA.PIG_LANDRACE = own; }
    } finally { ANIMAL_MODS = saved; }
});

test('breeding rules: a measurement from the farm wins, once there are enough births', async () => {
    const farm = await freshFarm();
    const saved = ANIMAL_MODS;
    try {
        ANIMAL_MODS = null;
        const few = { ...farm, offspringCalibration: { SHEEP_LANDRACE: { mothers: 20, young: 30, births: 2, mods: 'base' } } };
        assert.strictEqual(breedingRules(few, 'SHEEP_LANDRACE').perMother, 1);
        const enough = { ...farm, offspringCalibration: { SHEEP_LANDRACE: { mothers: 20, young: 30, births: 3, mods: 'base' } } };
        assert.strictEqual(breedingRules(enough, 'SHEEP_LANDRACE').perMother, 1.5);
        const otherMods = { ...farm, offspringCalibration: { SHEEP_LANDRACE: { mothers: 20, young: 30, births: 3, mods: 'eas' } } };
        assert.strictEqual(breedingRules(otherMods, 'SHEEP_LANDRACE').perMother, 1, 'measured with other mods');
    } finally { ANIMAL_MODS = saved; }
});
