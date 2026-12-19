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
