// Livestock: one sidebar item for the barns, the feed planner and the breed
// norms, as tabs of one panel that keep the barn you picked.

test('livestock: one sidebar item, the old three are gone', async () => {
    await freshFarm();
    for (const old of ['animals', 'feedplan', 'breednorms']) {
        assert.ok(!document.querySelector(`#planner-sidebar .sidebar-item[data-view="${old}"]`), old);
    }
    document.querySelector('#planner-sidebar .sidebar-item[data-view="livestock"]').click();
    assert.strictEqual(currentPlannerView, 'animals');
    assert.ok(!document.getElementById('livestock-tabs').hidden, 'the tabs show');
    assert.strictEqual(document.getElementById('hub-panel-title').textContent, t('livestockTitle'));
    assert.ok(document.querySelector('#planner-sidebar .sidebar-item[data-view="livestock"]').classList.contains('is-active'));
    showPlannerView('finance');
    assert.ok(document.getElementById('livestock-tabs').hidden, 'no tabs on other panels');
});

test('livestock: a tab opens its part, the sidebar item comes back to the last one', async () => {
    await freshFarm();
    showPlannerView('livestock');
    const tab = id => document.querySelector(`#livestock-tabs .livestock-tab[data-tab="${id}"]`);
    tab('feed').click();
    assert.strictEqual(currentPlannerView, 'feedplan');
    assert.strictEqual(tab('feed').getAttribute('aria-selected'), 'true');
    tab('breeds').click();
    assert.strictEqual(currentPlannerView, 'breednorms');
    showPlannerView('plan');
    document.querySelector('#planner-sidebar .sidebar-item[data-view="livestock"]').click();
    assert.strictEqual(currentPlannerView, 'breednorms', 'back where you were');
    tab('overview').click();
    assert.ok(document.querySelector('#hub-panel-body .barn-tile-grid'));
});

test('livestock: the barn picked stays picked in the feed tab and back', async () => {
    const farm = await freshFarm();
    const barns = farm.animalBuildings.filter(b => (b.clusters || []).some(c => animalTypeOf(c.subType)));
    assert.ok(barns.length >= 2, 'the test farm has two barns with animals');
    showPlannerView('livestock');
    openAnimalBuilding(barns[1].id);
    assert.strictEqual(document.querySelector('#livestock-tabs .livestock-tab[aria-selected="true"]').dataset.tab, 'barn');
    document.querySelector('#hub-panel-body .barn-feed-link').click();
    assert.strictEqual(currentPlannerView, 'feedplan');
    assert.strictEqual(feedSelectedBuilding, barns[1].id);
    document.querySelector('#livestock-tabs .livestock-tab[data-tab="barn"]').click();
    assert.strictEqual(animalSelectedBuilding, barns[1].id);
    const norms = document.querySelector('#hub-panel-body .herd-norms-btn');
    assert.ok(norms, 'a herd links to its breed norms');
    norms.click();
    assert.strictEqual(currentPlannerView, 'breednorms');
    assert.strictEqual(breedNormsState.subType, norms.dataset.subtype);
});

test('livestock: the barn view switches to another barn in place', async () => {
    const farm = await freshFarm();
    const barns = farm.animalBuildings.filter(b => (b.clusters || []).length);
    assert.ok(barns.length >= 2);
    showPlannerView('livestock');
    openAnimalBuilding(barns[0].id);
    const switches = [...document.querySelectorAll('#hub-panel-body .barn-switch')];
    assert.strictEqual(switches.length, farm.animalBuildings.length, 'one button per barn');
    assert.strictEqual(document.querySelector('#hub-panel-body .barn-switch[aria-current="true"]').dataset.building, String(barns[0].id));
    switches.find(b => b.dataset.building === String(barns[1].id)).click();
    assert.strictEqual(animalSelectedBuilding, barns[1].id);
    assert.strictEqual(document.querySelector('#livestock-tabs .livestock-tab[aria-selected="true"]').dataset.tab, 'barn');
    assert.strictEqual(document.querySelector('#hub-panel-body .barn-switch[aria-current="true"]').dataset.building, String(barns[1].id));
    assert.ok(!document.querySelector('#hub-panel-body .barn-back-btn'), 'no back button any more');
});

test('livestock: a barn starts with how long its supplies last, then the herd, ration and daily balance', async () => {
    const farm = await freshFarm();
    const barn = farm.animalBuildings.find(b => (b.clusters || []).some(c => animalTypeOf(c.subType) === 'COW'));
    showPlannerView('livestock');
    openAnimalBuilding(barn.id);
    const card = document.querySelector('#hub-panel-body .barn-detail');
    const order = [...card.querySelectorAll(':scope > section')].map(s => [...s.classList].find(c => c !== 'barn-section' && c.endsWith('-section')));
    assert.deepStrictEqual(order, ['barn-supplies-section', 'barn-herd-section', 'barn-ration-section', 'barn-balance-section']);
    assert.ok(card.querySelector('.barn-supply--feed .feed-days-value'), 'days of feed, big');
    assert.ok(card.querySelector('.barn-supply--straw .barn-straw-check'), 'straw tile has its switch');
    const rows = [...card.querySelectorAll('.barn-balance tbody tr')].map(r => r.querySelector('th').textContent.trim());
    assert.ok(rows.includes(formatFillType('FOOD')) && rows.includes(formatFillType('LIQUIDMANURE')), rows.join(', '));
    assert.ok(!card.querySelector('.barn-panel'), 'the old panels are gone');
});

test('livestock: a built-in ration\'s grain can be one crop, picked in the feed tab', async () => {
    const farm = await freshFarm();
    // The coop on the built-in grain ration (the test farm gives it a custom feed).
    let plan = getFeedPlan(farm);
    setBarnRation(plan, 'dev-chickencoop', 'CHICKEN', 'grain');
    saveFeedPlan(plan);
    showPlannerView('livestock');
    openAnimalBuilding('dev-chickencoop');
    document.querySelector('#hub-panel-body .barn-feed-link').click();
    const box = document.querySelector('#hub-panel-body .feed-base-picks[data-type="CHICKEN"][data-cat="GRAIN"]');
    assert.ok(box, 'the grain ration offers its crops');
    assert.strictEqual(box.querySelector('.feed-base-chip[data-ft=""]').getAttribute('aria-pressed'), 'true', 'any grain to start with');
    const wheat = box.querySelector('.feed-base-chip[data-ft="WHEAT"]');
    assert.ok(wheat && wheat.getAttribute('aria-pressed') === 'false' && box.querySelector('.feed-base-chip[data-ft="BARLEY"]'), 'grains to pick from');
    wheat.click();
    const after = document.querySelector('#hub-panel-body .feed-base-picks[data-cat="GRAIN"]');
    assert.strictEqual(after.querySelector('.feed-base-chip[data-ft="WHEAT"]').getAttribute('aria-pressed'), 'true');
    assert.strictEqual(after.querySelector('.feed-base-chip[data-ft=""]').getAttribute('aria-pressed'), 'false');
    plan = getFeedPlan(getCurrentFarm());
    assert.deepStrictEqual(plan.basePicks, { CHICKEN: { GRAIN: ['WHEAT'] } }, 'saved with the farm');
    const ration = resolveRation('CHICKEN', plan, 'dev-chickencoop');
    assert.deepStrictEqual(ration.ingredients.map(feedIngredientKey), ['GRAIN|WHEAT']);
    const need = buildFeedDemand(getCurrentFarm(), plan).byCategory;
    assert.ok(need['GRAIN|WHEAT'] > 0, 'the need is wheat');
    assert.ok(feedPickRoutes(getCurrentFarm(), plan).WHEAT['GRAIN|WHEAT'] > 0, 'wheat in store covers it');
    // Unticked: back to any grain.
    setFeedBasePicks(plan, 'CHICKEN', 'GRAIN', []);
    assert.deepStrictEqual(plan.basePicks, {});
    assert.deepStrictEqual(resolveRation('CHICKEN', plan, 'dev-chickencoop').ingredients.map(feedIngredientKey), ['GRAIN']);
});

test('livestock: the trough shows the feed by name, TMR as TMR', async () => {
    const farm = await freshFarm();
    farm.animalBuildings.find(b => b.id === 'dev-cowbarn').food = [{ fillType: 'FORAGE', level: 20000 }, { fillType: 'WHEAT', level: 500 }];
    saveFarmData(farm);
    showPlannerView('livestock');
    openAnimalBuilding('dev-cowbarn');
    const sub = document.querySelector('#hub-panel-body .barn-supply--feed .barn-supply-sub').textContent;
    assert.strictEqual(sub, t('feedProduct_FORAGE') + ' + ' + feedFillTypeName('WHEAT'));
    assert.notStrictEqual(feedFillTypeName('WHEAT'), 'WHEAT');
});

test('livestock: the barn balance switches between a day and a year', async () => {
    const farm = await freshFarm();
    farm.daysPerPeriod = 2;
    saveFarmData(farm);
    const barn = farm.animalBuildings.find(b => (b.clusters || []).some(c => animalTypeOf(c.subType)));
    setSetting('barnBalancePeriod', 'day');
    showPlannerView('livestock');
    openAnimalBuilding(barn.id);
    const section = () => document.querySelector('#hub-panel-body .barn-balance-section');
    const firstUse = () => Number(section().querySelector('.barn-balance tbody td').textContent.replace(/\D/g, ''));
    const btn = p => section().querySelector(`.barn-balance-period[data-period="${p}"]`);
    assert.strictEqual(btn('day').getAttribute('aria-pressed'), 'true');
    assert.strictEqual(barnBalanceFactor(farm, 'year'), 24, '2 days a month × 12 months');
    const day = firstUse();
    assert.ok(day > 0, 'the barn eats something');
    btn('year').click();
    assert.strictEqual(getSetting('barnBalancePeriod'), 'year');
    assert.strictEqual(btn('year').getAttribute('aria-pressed'), 'true');
    assert.ok(section().textContent.includes(t('barnBalanceYear')));
    assert.ok(section().querySelector('.barn-balance-note'), 'the year says it keeps today\'s herd');
    assert.ok(Math.abs(firstUse() / day - 24) < 0.01, `a year is 24 days: ${firstUse()} / ${day}`);
    btn('day').click();
    assert.strictEqual(firstUse(), day);
    setSetting('barnBalancePeriod', 'day');
});
