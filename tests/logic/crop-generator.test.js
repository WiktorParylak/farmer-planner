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
