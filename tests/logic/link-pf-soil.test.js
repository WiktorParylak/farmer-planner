// Farmer Planner Link: Precision Farming's soil read live from the game (soil
// shares, samples, pH and nitrogen of the sampled part) stands in for the save's
// in the planner's sums and shows in the field window, without touching the farm.

const LINK_PF_ROW = '<field id="7" fruitType="CANOLA" growthState="3" pfSoil="0.000,0.422,0.578,0.000" pfHa="1.533"'
    + ' pfSampled="0.500" pfPh="5.986" pfPhOptimal="6.394" pfPhCoverage="0.500" pfLime="1.250" pfN="151.4" pfNCoverage="0.500"/>';

test('link PF soil: a live row reads into the save reader\'s shape', () => {
    const soil = parseLivePfSoil(LINK_PF_ROW);
    assert.deepStrictEqual(soil.counts, [0, 0.422, 0.578, 0]);
    assert.strictEqual(soil.ha, 1.533);
    assert.strictEqual(soil.sampled, 0.5);
    assert.deepStrictEqual(soil.ph, { avg: 5.986, optimal: 6.394, limeL: 1.25 * LIME_L_PER_STATE, coverage: 0.5 });
    assert.deepStrictEqual(soil.nitrogen, { avg: 151.4, coverage: 0.5 });
    // Not sampled: soils only. No Precision Farming: nothing.
    const bare = parseLivePfSoil('<field id="8" pfSoil="1.000,0.000,0.000,0.000" pfHa="2" pfSampled="0"/>');
    assert.strictEqual(bare.ph, null);
    assert.strictEqual(bare.nitrogen, null);
    assert.strictEqual(parseLivePfSoil('<field id="9" fruitType="WHEAT" stoneShare="0.1"/>'), null);
    const parsed = parseLiveFields(new DOMParser().parseFromString('<r session="s"/>', 'text/xml').documentElement, LINK_PF_ROW);
    assert.strictEqual(parsed.pf['7'].nitrogen.avg, 151.4);
});

test('link PF soil: live fields stand in for the save in pfFieldData and show in the field window', () => {
    const was = { liveLinkPfSoil, modEnabled, getCurrentFarm, data: PF_FIELD_DATA, farmId: currentFarmId, lang: currentLang };
    const farm = { id: 'pflive', fields: [{ number: '7-8', crop: 'Canola', area: '3.5' }] };
    const live = { 7: parseLivePfSoil(LINK_PF_ROW), 8: parseLivePfSoil('<field id="8" pfSoil="1.000,0.000,0.000,0.000" pfHa="2" pfSampled="0"/>') };
    try {
        currentFarmId = farm.id;
        currentLang = 'en';
        getCurrentFarm = () => farm;
        modEnabled = id => id === 'precisionFarming';
        liveLinkPfSoil = () => live;
        PF_FIELD_DATA = { farmId: farm.id, fields: {
            7: { ha: 1.5, counts: [0, 1, 1, 0], ph: { avg: 7.5, optimal: 6.6, limeL: 0, coverage: 1 }, nitrogen: { avg: 20, coverage: 1 } },
            8: { ha: 2, counts: [1, 0, 0, 0], ph: { avg: 6.0, optimal: 6.0, limeL: 0, coverage: 1 }, nitrogen: { avg: 100, coverage: 1 } }
        } };
        // Field 7 is live; field 8 has no samples in the game, so the save stands.
        const pf = pfFieldData('7-8');
        assert.strictEqual(pf.live, true);
        const expectN = (151.4 * 1.533 + 100 * 2) / (1.533 + 2);
        assert.ok(Math.abs(pf.nitrogen.avg - expectN) < 1e-9, 'area-weighted: live 7, saved 8');
        assert.strictEqual(pf.ph.limeL, 1.25 * LIME_L_PER_STATE);
        assert.strictEqual(pfFieldData('8').live, false);
        // The field window: samples over both, soils, and the live values.
        const html = fieldLivePfHtml(farm, farm.fields[0], '7-8');
        const sampledPct = Math.round(0.5 * 1.533 / 3.533 * 100);
        assert.ok(html.includes(`Soil samples: ${sampledPct}% of the field`), html);
        assert.ok(html.includes('pH ') && html.includes('nitrogen '), html);
        assert.ok(html.includes(t('pfLivePartHint')), 'part of the field is sampled');
        // Not live: no section, and the save's values are back.
        liveLinkPfSoil = () => null;
        assert.strictEqual(fieldLivePfHtml(farm, farm.fields[0], '7-8'), '');
        assert.strictEqual(pfFieldData('7').nitrogen.avg, 20);
        assert.deepStrictEqual(Object.keys(farm.fields[0]).sort(), ['area', 'crop', 'number'], 'the farm\'s field untouched');
    } finally {
        liveLinkPfSoil = was.liveLinkPfSoil;
        modEnabled = was.modEnabled;
        getCurrentFarm = was.getCurrentFarm;
        PF_FIELD_DATA = was.data;
        currentFarmId = was.farmId;
        currentLang = was.lang;
    }
});
