// Crop generator: its own sidebar view, a wizard in four steps, and its
// settings in farm.cropGenerator (v: 2).

test('crop generator: its own sidebar item, gone from the rotation view', async () => {
    await freshFarm();
    const item = document.querySelector('#planner-sidebar .sidebar-item[data-view="cropgenerator"]');
    assert.ok(item, 'in the sidebar');
    item.click();
    assert.strictEqual(currentPlannerView, 'cropgenerator');
    assert.ok(item.classList.contains('is-active'));
    assert.strictEqual(document.getElementById('hub-panel-title').textContent, t('cgTitle'));
    assert.strictEqual(document.querySelectorAll('.cg-step').length, 4);
    showPlannerView('rotation');
    assert.ok(!document.querySelector('.rotation-tab[data-rtab="generator"]'), 'no generator tab in the rotation view');
});

test('crop generator: the steps move on and back, and the step is kept', async () => {
    await freshFarm();
    showPlannerView('cropgenerator');
    const current = () => [...document.querySelectorAll('.cg-step')].findIndex(b => b.classList.contains('is-current'));
    assert.strictEqual(current(), 0);
    assert.ok(!document.querySelector('.cg-back'), 'no Back on the first step');
    document.querySelector('.cg-next').click();
    assert.strictEqual(current(), 1);
    assert.ok(document.querySelectorAll('.cg-step')[0].classList.contains('is-done'));
    assert.strictEqual(document.querySelector('.cg-step.is-current').getAttribute('aria-current'), 'step');
    document.querySelectorAll('.cg-step')[3].click();
    assert.strictEqual(current(), 3);
    assert.ok(document.querySelector('.cg-next[data-cg-apply]'), 'the last step applies');
    document.querySelector('.cg-back').click();
    assert.strictEqual(current(), 2);
    showPlannerView('plan');
    showPlannerView('cropgenerator');
    assert.strictEqual(current(), 2, 'opens where it was left');
    assert.strictEqual(getCurrentFarm().cropGenerator.step, 2);
});

test('crop generator: the old generator\'s settings give way to the new defaults', () => {
    const farm = { fields: [], cropGenerator: { profile: 'animals', limitPct: 60, locks: { '1#0': true }, undo: { fields: [] } } };
    const s = getCropGenSettings(farm);
    assert.strictEqual(s.v, CG_VERSION);
    assert.deepStrictEqual(s.priority, CG_GROUPS);
    assert.ok(!('profile' in s) && !('undo' in s) && !Object.keys(s.locks).length, 'nothing of the old ones is left');
    // A broken value gets its default, the rest stays.
    s.priority = ['sale'];
    s.rules.maxSharePct = 0;
    s.seasons = 9;
    s.limitHa = 120;
    const again = getCropGenSettings(farm);
    assert.deepStrictEqual(again.priority, CG_GROUPS);
    assert.strictEqual(again.rules.maxSharePct, 40);
    assert.strictEqual(again.seasons, 3);
    assert.strictEqual(again.limitHa, 120);
});

test('crop generator: "Plan it in the generator" opens it on its goals', async () => {
    await freshFarm();
    openCropGenerator('goals');
    assert.strictEqual(currentPlannerView, 'cropgenerator');
    assert.strictEqual(document.querySelector('.cg-step.is-current').dataset.cgStep, '1');
});

// ---------- step 1: settings ----------

const cgOpen = async step => { openCropGenerator(step); await wait(40); };
const cgField = (fields, number) => fields.find(x => x.number === number);

test('crop generator: fields that grow, are planned by hand or go back with their lease are not for it', async () => {
    const farm = await freshFarm();
    const s = getCropGenSettings(farm);
    s.period = 'this';
    let fields = cgFields(farm, s);
    assert.strictEqual(cgField(fields, '3-4').state, 'growing', 'canola is sown');
    assert.strictEqual(cgField(fields, '1').state, 'on');
    s.period = 'next';
    farm.fields[0].nextCrop = { crop: 'Barley', sowingMonth: 'SEPTEMBER', manual: true };
    fields = cgFields(farm, s);
    assert.strictEqual(cgField(fields, '1').state, 'hand', 'planned by hand on the timeline');
    assert.strictEqual(cgField(fields, '3-4').state, 'on', 'next season it is free again');
    // Field 7: leased since season 1 for 3 seasons, then back; field 8 is bought.
    assert.strictEqual(cgField(fields, '7').state, 'leaseEnd');
    assert.strictEqual(cgField(fields, '7').leaseUntil, 3);
    assert.strictEqual(cgField(fields, '8').state, 'on');
    assert.strictEqual(cgField(fields, '8').leaseUntil, null, 'bought at the end: no end');
    s.period = 'this';
    assert.strictEqual(cgField(cgFields(farm, s), '7').state, 'on', 'this season it is still leased');
    // A field shared by two crops is two rows, told apart.
    const five = fields.filter(x => x.number === '5');
    assert.deepStrictEqual(five.map(x => x.label), ['5', '5 (2)']);
});

test('crop generator: a field left out stays out, and the land limit follows the picked fields', async () => {
    await freshFarm();
    await cgOpen('settings');
    const chip = () => document.querySelector('.cg-field-chip[data-cg-field="1#0"]');
    assert.strictEqual(chip().getAttribute('aria-pressed'), 'true');
    chip().click();
    await wait(40);
    assert.strictEqual(chip().getAttribute('aria-pressed'), 'false');
    assert.ok(getCurrentFarm().cropGenerator.offFields['1#0'], 'saved with the farm');
    showPlannerView('plan');
    await cgOpen();
    assert.strictEqual(chip().getAttribute('aria-pressed'), 'false', 'still out when opened again');
    const farm = getCurrentFarm();
    const s = getCropGenSettings(farm);
    const land = cgLand(farm, s);
    assert.ok(Math.abs(land.farmHa - land.pickedHa - 5.2 - cgFields(farm, s).filter(x => x.state !== 'on' && x.number !== '1').reduce((n, x) => n + x.area, 0)) < 0.01);
    assert.strictEqual(land.limitHa, land.pickedHa, 'no limit: all the picked land');
    await setInput('[data-cg-limit-num]', '10');
    assert.strictEqual(getCurrentFarm().cropGenerator.limitHa, 10);
    assert.strictEqual(cgLand(getCurrentFarm(), getCurrentFarm().cropGenerator).limitHa, 10);
    await setInput('[data-cg-limit-num]', String(land.pickedHa + 50));
    assert.strictEqual(getCurrentFarm().cropGenerator.limitHa, null, 'all of it is no limit');
});

test('crop generator: priorities move with the arrows, and a group the farm lacks sits out', async () => {
    const farm = await freshFarm();
    farm.productions = (farm.productions || []).filter(p => p.kind !== 'biogas');
    saveFarmData(farm);
    await cgOpen('settings');
    const info = cgGroupInfo(getCurrentFarm());
    assert.ok(info.animals.available && info.production.available);
    assert.ok(!info.biogas.available, 'no biogas plant');
    assert.ok(document.querySelector('.cg-prio-item[data-cg-group="biogas"]').classList.contains('is-off'));
    assert.ok(document.querySelector('[data-cg-prio="animals"][data-cg-by="-1"]').disabled, 'the first cannot go up');
    document.querySelector('[data-cg-prio="sale"][data-cg-by="-1"]').click();
    await wait(40);
    const order = getCurrentFarm().cropGenerator.priority;
    assert.ok(order.indexOf('sale') < order.indexOf('rotation'), 'sale went up');
});

test('crop generator: crops can be left out, and a crop can get a most-land limit', async () => {
    await freshFarm();
    await cgOpen('settings');
    document.querySelector('.cg-chip[data-cg-crop="Barley"]').click();
    await wait(40);
    assert.ok(getCurrentFarm().cropGenerator.excluded.includes('Barley'));
    assert.ok(!genCropPool(getCurrentFarm().cropGenerator).includes('Barley'));
    document.querySelector('[data-cg-crops="all"]').click();
    await wait(40);
    assert.deepStrictEqual(getCurrentFarm().cropGenerator.excluded, []);
    const pick = document.querySelector('[data-cg-limit-pick]');
    pick.value = 'Maize';
    document.querySelector('[data-cg-limit-add]').click();
    await wait(40);
    await setInput('[data-cg-limit-crop="Maize"]', '0.5');
    assert.strictEqual(getCurrentFarm().cropGenerator.cropLimits.Maize, 0.5);
    assert.ok(document.querySelector('.cg-chip[data-cg-crop="Maize"]').textContent.includes('0'), 'the chip shows its limit');
    document.querySelector('[data-cg-limit-remove="Maize"]').click();
    await wait(40);
    assert.ok(!('Maize' in getCurrentFarm().cropGenerator.cropLimits));
});

test('crop generator: number boxes show "100" whole', async () => {
    await freshFarm();
    await cgOpen('settings');
    await setInput('[data-cg-rule-num="maxSharePct"]', '100');
    const box = document.querySelector('[data-cg-rule-num="maxSharePct"]');
    assert.strictEqual(box.value, '100');
    assert.ok(box.scrollWidth <= box.clientWidth + 1, `fits: ${box.scrollWidth} <= ${box.clientWidth}`);
});

// ---------- step 2: goals ----------

test('crop generator: the goals are the farm\'s needs, by priority, and can be changed', async () => {
    const farm = await freshFarm();
    const s = getCropGenSettings(farm);
    const needs = cgFarmNeeds(farm, s);
    const feed = needs.filter(r => r.group === 'animals');
    assert.ok(feed.length, 'the animals need feed');
    assert.ok(feed.every(r => r.need > 0 && r.short === Math.max(0, r.need - r.stock)));
    const grown = feed.find(r => r.refCrop && r.short > 0);
    assert.ok(grown && grown.refHa > 0, 'a shortfall is counted in hectares of a crop');
    // More reserve, more need.
    s.rules.reservePct = 30;
    const more = cgFarmNeeds(farm, s).find(r => r.id === grown.id);
    assert.ok(more.need > grown.need);
    s.rules.reservePct = 10;
    saveFarmData(farm);

    await cgOpen('goals');
    document.querySelector(`.cg-check[data-cg-goal="${grown.id}"]`).click();
    await wait(40);
    assert.ok(getCurrentFarm().cropGenerator.goals.off[grown.id], 'left out');
    assert.ok(document.querySelector(`.cg-check[data-cg-goal="${grown.id}"]`).closest('tr').classList.contains('is-off'));
    document.querySelector(`.cg-check[data-cg-goal="${grown.id}"]`).click();
    await wait(40);
    await setInput(`[data-cg-goal-amount="${grown.id}"]`, '123456');
    const row = cgFarmNeeds(getCurrentFarm(), getCurrentFarm().cropGenerator).find(r => r.id === grown.id);
    assert.deepStrictEqual([row.need, row.edited], [123456, true]);
    document.querySelector(`[data-cg-goal-reset="${grown.id}"]`).click();
    await wait(40);
    assert.ok(!(grown.id in getCurrentFarm().cropGenerator.goals.amounts), 'back to the counted amount');
});

test('crop generator: a goal of your own, and a production it cannot read', async () => {
    await freshFarm();
    await cgOpen('goals');
    assert.ok(document.querySelector('.cg-warn').textContent.includes('FS25_GrainMill'), 'the unreadable production is named');
    document.querySelector('[data-cg-custom="crop"]').value = 'Canola';
    document.querySelector('[data-cg-custom="amount"]').value = '12';
    document.querySelector('[data-cg-custom="unit"]').value = 'ha';
    document.querySelector('[data-cg-custom-add]').click();
    await wait(40);
    const goals = getCurrentFarm().cropGenerator.goals.custom;
    assert.strictEqual(goals.length, 1);
    assert.deepStrictEqual([goals[0].crop, goals[0].amount, goals[0].unit, goals[0].group], ['Canola', 12, 'ha', 'sale']);
    const before = cgActiveGoalCount(getCurrentFarm(), getCurrentFarm().cropGenerator);
    document.querySelector(`[data-cg-custom-remove="${goals[0].id}"]`).click();
    await wait(40);
    assert.strictEqual(getCurrentFarm().cropGenerator.goals.custom.length, 0);
    assert.strictEqual(cgActiveGoalCount(getCurrentFarm(), getCurrentFarm().cropGenerator), before - 1);
    // Without an amount nothing is added.
    document.querySelector('[data-cg-custom-add]').click();
    await wait(40);
    assert.strictEqual(getCurrentFarm().cropGenerator.goals.custom.length, 0);
});
