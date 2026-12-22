// The plan's fields table: four columns, each cell a main line and a caption.
const planRows = () => [...document.querySelectorAll('#fields-body tr')].filter(r => r.querySelector('.field-open'));

test('plan table: four columns, sorted from the buttons in their headers', async () => {
    await freshFarm();
    const saved = fieldsSort;
    try {
        assert.strictEqual(document.querySelectorAll('#fields-table thead th').length, 4);
        assert.ok(planRows().every(r => r.children.length === 4), 'every row has four cells');
        document.querySelector('#fields-table thead [data-sort="ha"]').click();
        assert.strictEqual(fieldsSort.key, 'ha');
        assert.strictEqual(document.querySelector('#fields-table thead [data-sort="ha"]').closest('th').getAttribute('aria-sort'), 'descending');
        const areas = planRows().map(r => parseFloat(r.querySelector('.field-area').textContent));
        assert.deepStrictEqual(areas, [...areas].sort((a, b) => b - a), 'largest first');
        document.querySelector('#fields-table thead [data-sort="sow"]').click();
        assert.strictEqual(fieldsSort.key, 'sow');
        assert.strictEqual(document.querySelector('#fields-table thead [data-sort="ha"]').dataset.sortDir, '', 'only one arrow');
    } finally {
        fieldsSort = saved;
        renderSeasonView();
    }
});

test('plan table: the crop shows its sowing month and the harvest to expect', async () => {
    await freshFarm();
    const sown = t('fieldsSowShort').split('{m}')[0];
    assert.ok(planRows().some(r => r.querySelector('.crop-cell .cell-sub') && r.querySelector('.crop-cell .cell-sub').textContent.startsWith(sown)));
    const yieldEl = document.querySelector('#fields-body .fields-yield');
    assert.ok(yieldEl, 'a field with a known yield shows it');
    assert.match(yieldEl.textContent, /^≈ [\d\s ,.]+ l$/);
});

test('plan table: pH or lime level under the chips, rust when lime is due', async () => {
    await freshFarm();
    const ph = [...document.querySelectorAll('#fields-body .fields-ph')];
    assert.strictEqual(ph.length, planRows().length, 'one per field');
    assert.ok(ph.some(el => el.classList.contains('is-warn')), 'the test farm has a field short of lime');
    assert.ok(ph.some(el => el.textContent === t('fieldsLimeNone')), 'and one never limed');
});

test('plan table: meadows get a green accent, a crop ready to harvest an amber one', async () => {
    const farm = await freshFarm();
    const rowOf = number => planRows().find(r => r.querySelector('.field-number-chips').textContent.replace(/\s/g, '') === number);
    assert.ok(rowOf('6').classList.contains('field-meadow-row'), 'field 6 is grass');
    assert.ok(!document.querySelector('#fields-body tr.field-meadow-row .badge--to-plant'), 'no meadow is a field to sow');

    // Field 2 given a crop harvested this month: ready once sown, not before.
    const month = getFarmCurrentMonth(farm);
    const fields = JSON.parse(JSON.stringify(farm.fields));
    const f = fields.find(x => x.number === '2');
    const pick = Object.keys(CROP_CALENDAR).filter(c => !isCutCrop(c)).flatMap(crop => ALL_MONTHS.map(sow => ({ crop, sow })))
        .find(p => fieldInHarvestWindow({ crop: p.crop, sowingMonth: p.sow }, month));
    assert.ok(pick, 'some crop is harvested in ' + month);
    Object.assign(f, { crop: pick.crop, sowingMonth: pick.sow, state: 'Planted', catchCrop: '' });
    renderFieldsTable(fields);
    assert.ok(rowOf('2').classList.contains('field-harvest-row'));
    f.state = 'To Plant';
    renderFieldsTable(fields);
    assert.ok(!rowOf('2').classList.contains('field-harvest-row'), 'not sown, nothing to harvest');
    renderSeasonView();
});

test('plan table: the next job shows how much of the list is done, and a row opens its field', async () => {
    await freshFarm();
    const progress = document.querySelector('#fields-body .plan-next-cell .work-progress');
    assert.ok(progress, 'a field with more than one job');
    const [done, total] = progress.getAttribute('aria-label').split('/').map(Number);
    assert.strictEqual(progress.querySelectorAll('.work-progress-seg').length, total);
    assert.strictEqual(progress.querySelectorAll('.work-progress-seg.is-done').length, done);

    planRows()[0].querySelector('.crop-cell').click();
    assert.strictEqual(document.getElementById('field-modal').style.display, 'flex');
    document.getElementById('field-modal').style.display = 'none';
});
