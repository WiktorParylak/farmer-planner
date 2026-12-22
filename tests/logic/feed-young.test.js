// Feed planner: the young born over the year eat too, and the harvest of
// fields set to sale shows on the ingredient tile.
const cowBarn = (clusters, maxNumAnimals) => ({ id: 'young-test', clusters, placeable: { maxNumAnimals } });
const cow = extra => ({ subType: 'COW_HOLSTEIN', numAnimals: 10, age: 40, health: 100, reproduction: 0, monthsSinceLastBirth: 0, hadABirth: true, ...extra });

test('feed young: a pregnant herd adds its calves to the year, within the free places', async () => {
    const farm = await freshFarm();
    const plan = getFeedPlan(farm);
    const duration = parseFloat(getReproductionDef('COW_HOLSTEIN').durationMonth);
    // Half way through: calves in the year; an EAS cow not inseminated: none.
    const carrying = cow({ reproduction: 50, isInseminated: true });
    const months = clusterBirthMonths(carrying);
    assert.strictEqual(months.length, 1, 'inseminated (EAS): one birth, then it waits');
    assert.strictEqual(months[0], Math.ceil(duration / 2));
    assert.deepStrictEqual(clusterBirthMonths(cow({ isInseminated: false })), []);
    // The base game saves no insemination: a cow old enough keeps calving.
    assert.ok(clusterBirthMonths(cow({ reproduction: 50 })).length >= 1);

    const young = barnYoungYearNeed(farm, cowBarn([carrying], 100), plan).get(carrying);
    assert.strictEqual(young.heads, 10 * breedingRules(farm, 'COW_HOLSTEIN').perMother);
    assert.ok(young.food > 0, 'the calves eat');

    // The game's barn takes them only into free places.
    const full = cowBarn([carrying], 13);
    if (breedingRules(farm, 'COW_HOLSTEIN').capByPlaces) assert.strictEqual(barnYoungYearNeed(farm, full, plan).get(carrying).heads, 3);

    // Sold young eat for fewer months; switched off, none.
    const sold = barnYoungYearNeed(farm, cowBarn([carrying], 100), { ...plan, youngSellAge: 1 }).get(carrying);
    assert.ok(sold.food < young.food);
    assert.strictEqual(barnYoungYearNeed(farm, cowBarn([carrying], 100), { ...plan, countYoung: false }).size, 0);

    // The barn's yearly need counts them, and says so.
    const need = buildBarnFeedNeed(cowBarn([carrying], 100), plan, farm);
    const without = buildBarnFeedNeed(cowBarn([carrying], 100), { ...plan, countYoung: false }, farm);
    assert.ok(Math.abs(need.food - without.food - young.food) < 1e-6);
    assert.strictEqual(need.youngHeads, young.heads);
});

test('feed young: the switch in the feed settings turns them off', async () => {
    await freshFarm();
    showPlannerView('feedplan');
    const check = document.querySelector('#hub-panel-body .feed-young-check');
    assert.ok(check && check.checked, 'on by default');
    check.checked = false;
    check.dispatchEvent(new Event('change'));
    assert.strictEqual(getFeedPlan(getCurrentFarm()).countYoung, false);
    assert.ok(document.querySelector('#hub-panel-body .feed-param[data-param="youngSellAge"]').disabled);
});

test('feed young: fields set to sale show what they would give as feed', async () => {
    const farm = await freshFarm();
    const plan = getFeedPlan(farm);
    const rates = getSupplyRates();
    const supply = buildFeedSupply(farm, plan, rates);
    const grainRow = supply.rows.find(r => r.use === 'sale' && r.uses.includes('feed'));
    assert.ok(grainRow, 'the test farm has a feed crop set to sale');
    assert.ok(Object.values(supply.saleByCategory).some(v => v > 0));
    // Setting it to feed moves it from "sale" to the harvest.
    plan.fieldUse[grainRow.key] = 'feed';
    const after = buildFeedSupply(farm, plan, rates);
    const cat = Object.keys(after.byCategory).find(c => (after.byCategory[c] || 0) > (supply.byCategory[c] || 0));
    assert.ok(cat, 'its category gets the harvest');
    assert.ok((after.saleByCategory[cat] || 0) < supply.saleByCategory[cat]);

    const row = { need: 1000, stock: 0, have: 0, sale: 5000, barn: 0, perHa: 1000 };
    const html = renderFeedIngredientTile(['GRAIN'], 1000, row, n => String(Math.round(n)));
    assert.ok(html.includes(t('feedFromFieldsSale').replace('{l}', '5000')));
    assert.ok(html.includes('feed-to-fields'));
});
