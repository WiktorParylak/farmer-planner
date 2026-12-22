// Feed mixers as a ration: which recipe the plan follows, and picking another one.
const pigShares = plan => Object.fromEntries(resolveRation('PIG', plan, 'dev-pigbarn').ingredients.map(i => [i.category, Math.round(i.pct)]));

test('feed mixer: the plan follows the recipe on in the game, then the one picked', async () => {
    const farm = await freshFarm();
    const mixer = farm.feedMixers.find(m => m.id === 'dev-pigmixer');
    const plan = getFeedPlan(farm);
    setBarnRation(plan, 'dev-pigbarn', 'PIG', 'mixer:dev-pigmixer');
    assert.strictEqual(resolveRation('PIG', plan, 'dev-pigbarn').mixer.recipe.id, 'pigfoodB', 'the recipe switched on in the game');

    setMixerRecipe(plan, mixer, 'PIGFOOD', 'pigfoodA');
    const picked = resolveRation('PIG', plan, 'dev-pigbarn');
    assert.strictEqual(picked.mixer.recipe.id, 'pigfoodA');
    assert.strictEqual(picked.mixer.picked, true);
    assert.ok(pigShares(plan).GRAIN > 0, 'maize and wheat are grain');

    // A recipe without an id is picked by its place in the mixer.
    setMixerRecipe(plan, mixer, 'PIGFOOD', '#2');
    assert.strictEqual(resolveRation('PIG', plan, 'dev-pigbarn').mixer.recipeKey, '#2');

    // Picking the game's recipe again clears the pick.
    setMixerRecipe(plan, mixer, 'PIGFOOD', 'pigfoodB');
    assert.deepStrictEqual(plan.mixerRecipes, {});
});

test('feed mixer: a picked recipe the mixer no longer has falls back to the game', async () => {
    const farm = await freshFarm();
    const plan = getFeedPlan(farm);
    setBarnRation(plan, 'dev-pigbarn', 'PIG', 'mixer:dev-pigmixer');
    plan.mixerRecipes = { 'dev-pigmixer': 'gone' };
    assert.strictEqual(resolveRation('PIG', plan, 'dev-pigbarn').mixer.recipe.id, 'pigfoodB');
    farm.feedMixers[0].recipes.forEach(r => { r.enabled = false; });
    saveFarmData(farm);
    assert.strictEqual(resolveRation('PIG', plan, 'dev-pigbarn').mixer.recipe.id, 'pigfoodA', 'none on: the first one');
});

test('feed mixer: the recipe chips in the feed planner save the pick', async () => {
    const farm = await freshFarm();
    const plan = getFeedPlan(farm);
    setBarnRation(plan, 'dev-pigbarn', 'PIG', 'mixer:dev-pigmixer');
    saveFeedPlan(plan);
    showPlannerView('feedplan');
    feedSelectedBuilding = 'dev-pigbarn';
    rerenderFeedPlan();
    const chips = () => [...document.querySelectorAll('#hub-panel-body .feed-mixer-recipe-picks .feed-base-chip')];
    assert.strictEqual(chips().length, 3);
    assert.strictEqual(chips().find(c => c.getAttribute('aria-pressed') === 'true').dataset.recipe, 'pigfoodB');
    assert.strictEqual(document.querySelectorAll('#hub-panel-body .feed-mixer-recipe-picks .feed-base-chip-tag').length, 1, 'only the recipe on in the game is tagged');

    chips().find(c => c.dataset.recipe === 'pigfoodA').click();
    assert.strictEqual(getCurrentFarm().feedPlan.mixerRecipes['dev-pigmixer'], 'pigfoodA');
    assert.strictEqual(chips().find(c => c.getAttribute('aria-pressed') === 'true').dataset.recipe, 'pigfoodA');
    assert.ok(document.querySelector('#hub-panel-body .feed-mixer-ration-note').textContent.includes(t('feedRationMixerNotePicked').split('{recipe}')[0].split('{name}')[1]));
});

test('feed mixer: the barn needs the recipe\'s crops, not the trough\'s food groups', async () => {
    const farm = await freshFarm();
    const plan = getFeedPlan(farm);
    setBarnRation(plan, 'dev-pigbarn', 'PIG', 'mixer:dev-pigmixer');
    const ration = resolveRation('PIG', plan, 'dev-pigbarn');
    const recipeCrops = ration.mixer.recipe.inputs.map(i => i.fillType).filter(ft => FEED_FILLTYPE_CATEGORY[ft]);
    assert.deepStrictEqual(ration.ingredients.map(i => i.fillTypes[0]).sort(), [...new Set(recipeCrops)].sort());
    const barn = farm.animalBuildings.find(b => b.id === 'dev-pigbarn');
    // Straw bedding stays as it is: it isn't part of the feed.
    const keys = Object.keys(buildBarnFeedNeed(barn, plan, farm).byCategory).filter(k => k !== 'STRAW');
    assert.ok(keys.length && keys.every(k => isFeedPickKey(k)), keys.join());
    // Each one is named after its crop, and the balance has a row for it.
    const maize = keys.find(k => feedKeyFillTypes(k)[0] === 'MAIZE');
    if (maize) assert.strictEqual(feedCategoryLabel(maize), feedFillTypeName('MAIZE'));
    const balance = buildFeedBalance(buildFeedDemand(farm, plan), buildFeedSupply(farm, plan, getSupplyRates()), plan, 1,
        feedStockCategoriesFor(farm, plan), feedBarnStockCategoriesFor(farm, plan));
    keys.forEach(k => assert.ok(feedBalanceFor(k, balance), k));
});
