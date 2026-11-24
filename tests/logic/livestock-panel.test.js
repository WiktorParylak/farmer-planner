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
