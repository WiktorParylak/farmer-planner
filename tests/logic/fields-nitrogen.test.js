// The fields table: nitrogen under the pH, what's in the soil / the crop's target.

test('fields table: nitrogen in the soil over the crop\'s target under the pH', async () => {
    await freshFarm();
    const was = PF_FIELD_DATA;
    try {
        PF_FIELD_DATA = { farmId: currentFarmId, fields: { 1: { ha: 5.2, counts: [0, 1, 0, 0], ph: null, nitrogen: { avg: 40.4, coverage: 1 } } } };
        renderSeasonView();
        const farm = getCurrentFarm(), idx = farm.fields.findIndex(f => String(f.number) === '1');
        const field = farm.fields[idx];
        const d = computeFieldFertPlan(fertPlanKey(field, idx), fertPlanSoilKey(field, idx), field.crop, parseFloat(field.area), getSupplyRates());
        const row = document.querySelector(`#fields-body .field-open[data-idx="${idx}"]`).closest('tr');
        const n = row.querySelector('.fields-n');
        assert.ok(n, 'a nitrogen line');
        assert.strictEqual(n.textContent, t('fieldsN').replace('{n}', '40').replace('{opt}', Math.round(d.targetRate).toLocaleString(FIN_LOCALE())));
        assert.ok(n.previousElementSibling.classList.contains('fields-ph'), 'right under the pH');
        assert.ok(/\d/.test(n.title), 'the tooltip says what the numbers are');
        // Nothing known about a field's nitrogen: no line.
        const other = farm.fields.findIndex(f => String(f.number) === '2');
        const row2 = document.querySelector(`#fields-body .field-open[data-idx="${other}"]`).closest('tr');
        assert.strictEqual(row2.querySelector('.fields-n'), null);
    } finally {
        PF_FIELD_DATA = was;
        renderSeasonView();
    }
});
