// Straw in barns: which buildings have it at all, and what Manure For All adds.
const strawCow = { subType: 'COW_HOLSTEIN', numAnimals: 10, age: 24, health: 100 };

test('mods: a mod that is only recognised has no switch in the settings', () => {
    renderAnimalModsInfo({});
    const row = name => [...document.querySelectorAll('#animal-mods-info .animal-mod-row')].find(r => r.textContent.includes(name));
    assert.ok(row('Automatic Milk Distribution') && !row('Automatic Milk Distribution').querySelector('.supported-mod-toggle'));
    assert.ok(row('Manure For All').querySelector('.supported-mod-toggle'));
});

test('straw: a building uses straw with a section or the fill type', () => {
    assert.strictEqual(placeableUsesStraw('<husbandry><straw capacity="100"/></husbandry>'), true);
    assert.strictEqual(placeableUsesStraw('<storage fillTypes="MILK STRAW"/>'), true);
    assert.strictEqual(placeableUsesStraw('<storage fillTypes="LIQUIDMANURE MILK"/>'), false);
    assert.strictEqual(placeableUsesStraw('<husbandry/>'), false);
});

test('straw: the small base barns have none, other base buildings are not guessed', () => {
    assert.strictEqual(barnUsesNoStraw('data/placeables/brandless/animalHusbandries/cowBarnSmall/cowBarnSmall.xml', 'x'), true);
    assert.strictEqual(barnUsesNoStraw('data/placeables/brandless/animalHusbandries/cowBarnBig/cowBarnBig.xml', 'x'), false);
});

test('manure for all: animals without straw or manure get them from their food', () => {
    const needs = copy(DEFAULT_ANIMALS);
    needs.LLAMA = { food: [{ ageMonth: 0, value: 100 }] };
    const cow = JSON.stringify([needs.COW_HOLSTEIN.straw, needs.COW_HOLSTEIN.production.MANURE]);
    applyManureForAll(needs);
    assert.deepStrictEqual(needs.CHICKEN.straw, [{ ageMonth: 0, value: 5 }]);
    assert.deepStrictEqual(needs.CHICKEN.production.MANURE, [{ ageMonth: 0, value: 10 }]);
    assert.ok(needs.CHICKEN.production.EGG, 'what it already produced stays');
    const goatFood = needs.GOAT.food[needs.GOAT.food.length - 1].value;
    assert.strictEqual(needs.GOAT.straw[needs.GOAT.straw.length - 1].value, goatFood * 0.4);
    assert.strictEqual(needs.GOAT.production.MANURE[needs.GOAT.production.MANURE.length - 1].value, goatFood * 0.35);
    assert.deepStrictEqual([needs.LLAMA.straw[0].value, needs.LLAMA.production.MANURE[0].value], [25, 50]);
    assert.strictEqual(JSON.stringify([needs.COW_HOLSTEIN.straw, needs.COW_HOLSTEIN.production.MANURE]), cow, 'existing curves stay');
});

test('manure for all: chickens now need straw, in the barn and in the feed planner', async () => {
    const farm = await freshFarm();
    const saved = ANIMAL_NEEDS_DATA;
    const hens = { id: 'hens', clusters: [{ subType: 'CHICKEN', numAnimals: 10, age: 12, health: 100 }], food: [], production: [] };
    const planned = () => buildFeedDemand({ ...farm, animalBuildings: [hens], breedingPlans: [] }, getFeedPlan(farm)).byCategory.STRAW || 0;
    try {
        ANIMAL_NEEDS_DATA = copy(DEFAULT_ANIMALS);
        assert.strictEqual(planned(), 0);
        assert.ok(!barnCareInfo(hens, false).issues.some(i => i.key === 'straw'));
        applyManureForAll(ANIMAL_NEEDS_DATA);
        assert.ok(planned() > 0);
        assert.ok(barnCareInfo(hens, true).issues.some(i => i.key === 'straw'));
    } finally {
        ANIMAL_NEEDS_DATA = saved;
    }
});

test('straw: a barn without straw gets no warning, unless Manure For All gave it some', () => {
    const issue = (building, mod) => barnCareInfo(building, mod).issues.some(i => i.key === 'straw');
    const barn = extra => ({ clusters: [strawCow], food: [], production: [], ...extra });
    assert.strictEqual(issue(barn({ noStraw: true }), false), false);
    assert.strictEqual(barnCareInfo(barn({ noStraw: true }), false).straw.daily, 0);
    assert.strictEqual(issue(barn(), false), true);
    assert.strictEqual(issue(barn({ noStraw: true }), true), true);
});

test('straw: the player switches straw per barn, the default follows what was found', async () => {
    const farm = await freshFarm();
    const saved = ANIMAL_NEEDS_DATA;
    try {
        ANIMAL_NEEDS_DATA = copy(DEFAULT_ANIMALS);
        const barn = { id: 'b1', clusters: [strawCow], food: [], production: [] };
        const f = { ...farm, animalBuildings: [barn], breedingPlans: [] };
        const straw = () => buildBarnFeedNeed(barn, getFeedPlan(farm), f).bedding;   // the ration may have straw too
        const farmStraw = () => buildFeedDemand(f, getFeedPlan(farm)).bySpecies.COW.straw;
        assert.ok(straw() > 0 && farmStraw() > 0, 'a normal barn takes straw');
        setBarnStraw(f, barn, false);
        assert.deepStrictEqual(f.barnStraw, { b1: false });
        assert.strictEqual(straw(), 0);
        assert.strictEqual(farmStraw(), 0);
        assert.strictEqual(barnCareInfo(barn, false, f).straw.daily, 0);
        setBarnStraw(f, barn, true);
        assert.deepStrictEqual(f.barnStraw, {}, 'back to the default keeps nothing');
        barn.noStraw = true;
        assert.strictEqual(barnGetsStraw(f, barn, false), false, 'found without straw: none by default');
        assert.strictEqual(straw(), 0);
        setBarnStraw(f, barn, true);
        assert.strictEqual(barnGetsStraw(f, barn, false), true, 'the player knows better');
        assert.ok(straw() > 0);
    } finally {
        ANIMAL_NEEDS_DATA = saved;
    }
});

test('straw: a barn without straw gives no manure', async () => {
    const farm = await freshFarm();
    const saved = ANIMAL_NEEDS_DATA;
    try {
        ANIMAL_NEEDS_DATA = copy(DEFAULT_ANIMALS);
        const barn = { id: 'b1', clusters: [strawCow], food: [], production: [] };
        const f = { ...farm, animalBuildings: [barn] };
        const out = () => { const o = {}; addClusterOutput(f, barn, strawCow, getFeedPlan(farm), o); return o; };
        assert.ok(out().MANURE > 0);
        f.barnStraw = { b1: false };
        assert.ok(!out().MANURE, 'no manure');
        assert.ok(out().LIQUIDMANURE > 0, 'slurry stays');
    } finally {
        ANIMAL_NEEDS_DATA = saved;
    }
});

test('straw: the barn view has the switch and it is saved with the farm', async () => {
    const farm = await freshFarm();
    const barn = farm.animalBuildings.find(b => (b.clusters || []).some(c => animalTypeOf(c.subType) === 'COW'));
    assert.ok(barn, 'the test farm has cows');
    showPlannerView('livestock');
    openAnimalBuilding(barn.id);
    const box = document.querySelector('#hub-panel-body .barn-straw-check');
    assert.ok(box && box.checked);
    box.checked = false;
    box.dispatchEvent(new Event('change'));
    assert.strictEqual(getCurrentFarm().barnStraw[barn.id], false);
    assert.ok(document.querySelector('#hub-panel-body .barn-straw-reset'), 'it says it is your setting');
    document.querySelector('#hub-panel-body .barn-straw-reset').click();
    assert.ok(!(barn.id in getCurrentFarm().barnStraw));
    assert.ok(document.querySelector('#hub-panel-body .barn-straw-check').checked);
});
