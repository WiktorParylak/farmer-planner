// FS25_RealisticCropRotation: the app reads the mod's two save files and its
// crop table, warns when a crop comes back too soon, shows the field's diseases
// and counts a standing legume's nitrogen in the fertilization plan.

const RCR_CONFIG_XML = `<?xml version="1.0" encoding="utf-8"?>
<realisticCropRotationCrops>
    <diseaseGroups>
        <diseaseGroup name="TAKEALL" plannerInterval="2" rotationRelevant="true" treatment="NONE" destroySeverity="0.30" />
        <diseaseGroup name="RUST" plannerInterval="0" rotationRelevant="false" treatment="FUNGICIDE" destroySeverity="0.25" />
        <diseaseGroup name="BCN" plannerInterval="3" rotationRelevant="true" treatment="NEMATICIDE" destroySeverity="0.30" />
        <diseaseGroup name="CLUBROOT" plannerInterval="6" rotationRelevant="true" treatment="NONE" destroySeverity="0.30" />
    </diseaseGroups>
    <crop name="WHEAT" family="CEREAL" disease="TAKEALL RUST" />
    <crop name="BARLEY" family="CEREAL" disease="TAKEALL RUST" />
    <crop name="CANOLA" family="OILSEED" disease="BCN CLUBROOT" />
    <crop name="MUSTARD" family="OILSEED" disease="BCN CLUBROOT" />
    <crop name="SUGARBEET" family="ROOT" disease="BCN" />
    <crop name="PEA" family="LEGUME" n1="8" n2="2" />
    <crop name="SOYBEAN" family="LEGUME" n1="8" n2="2" />
    <crop name="OILSEEDRADISH" family="COVER" cover="true" />
</realisticCropRotationCrops>`;

function rcrFakeGame(withMod = true, withFiles = true) {
    const game = path.join(tlGameDir(), 'rcr-test-' + Math.random().toString(36).slice(2));
    const save = path.join(game, 'savegame1');
    fs.mkdirSync(path.join(game, 'mods', 'FS25_RealisticCropRotation'), { recursive: true });
    fs.mkdirSync(save, { recursive: true });
    fs.writeFileSync(path.join(game, 'mods', 'FS25_RealisticCropRotation', 'cropConfig.xml'), RCR_CONFIG_XML);
    fs.writeFileSync(path.join(save, 'careerSavegame.xml'), '<careerSavegame><settings><mapId>MapUS</mapId></settings>'
        + (withMod ? '<mod modName="FS25_RealisticCropRotation" title="Realistic Crop Rotation" version="1.1.0.1"/>' : '') + '</careerSavegame>');
    if (withFiles) {
        fs.writeFileSync(path.join(save, 'realisticCropRotation.xml'), `<?xml version="1.0" encoding="utf-8"?>
<realisticCropRotation version="2">
    <farmland id="8" lastKnownActiveCrop="PEA" lastKnownGrowthState="5">
        <entry crop="WHEAT"/>
        <entry crop="__FALLOW"/>
        <entry crop="CANOLA"/>
    </farmland>
    <farmland id="9" lastKnownActiveCrop="WHEAT"/>
</realisticCropRotation>`);
        fs.writeFileSync(path.join(save, 'realisticCropRotationDisease.xml'), `<?xml version="1.0" encoding="utf-8"?>
<realisticCropRotationDisease lastReservoirYear="3">
    <farmland id="8" crop="PEA" growth="5">
        <group name="RUST" severity="0.400000" seed="12" reminderSent="false"/>
        <group name="TAKEALL" severity="0.100000" seed="13" reminderSent="false"/>
        <reservoir name="BCN" load="0.350000"/>
    </farmland>
</realisticCropRotationDisease>`);
    }
    return path.join(save, 'careerSavegame.xml');
}

test('crop rotation mod: reads the crop table, history and diseases of the save', () => {
    const r = readRealisticCropRotation(rcrFakeGame());
    assert.ok(r, 'the mod is in the save');
    assert.deepStrictEqual(r.config.groups.BCN, { interval: 3, relevant: true, treatment: 'NEMATICIDE', destroySeverity: 0.3 });
    assert.deepStrictEqual(r.config.crops.PEA, { family: 'LEGUME', diseases: [], n1: 8, n2: 2, cover: false });
    assert.strictEqual(r.config.crops.OILSEEDRADISH.cover, true);
    assert.deepStrictEqual(r.fields['8'], { history: ['WHEAT', '__FALLOW', 'CANOLA'], active: 'PEA', growth: 5 });
    assert.deepStrictEqual(r.fields['9'], { history: [], active: 'WHEAT', growth: null });
    assert.deepStrictEqual(r.disease['8'].reservoir, [{ name: 'BCN', load: 0.35 }]);
    // Only the outbreak the game shows (rust over its 0.25); take-all is still hidden.
    assert.deepStrictEqual(rcrVisibleDisease(r.config, r.disease['8']).infections, [{ name: 'RUST', severity: 0.4 }]);
});

test('crop rotation mod: nothing without the mod, empty data before the game saved with it', () => {
    assert.strictEqual(readRealisticCropRotation(rcrFakeGame(false)), null);
    const r = readRealisticCropRotation(rcrFakeGame(true, false));
    assert.deepStrictEqual(r.fields, {});
    assert.deepStrictEqual(r.disease, {});
    assert.ok(r.config.crops.WHEAT, 'the crop table is still read from the mod');
});

test('crop rotation mod: a crop comes back too soon by family or a soil disease', () => {
    const { config } = readRealisticCropRotation(rcrFakeGame());
    const first = (before, crop) => rcrReturnConflicts(config, before, crop)[0];
    assert.deepStrictEqual(first(['BARLEY'], 'WHEAT'), { kind: 'family', crop: 'BARLEY', years: 1, interval: 2, family: 'CEREAL' });
    assert.strictEqual(first(['PEA', 'BARLEY'], 'WHEAT'), undefined, 'two years later is fine for cereals');
    // Beet cyst nematode from canola two years back, a fallow year counted.
    assert.deepStrictEqual(first(['__FALLOW', 'CANOLA'], 'SUGARBEET'), { kind: 'disease', crop: 'CANOLA', years: 2, interval: 3, group: 'BCN' });
    assert.strictEqual(first(['__FALLOW', '__FALLOW', 'CANOLA'], 'SUGARBEET'), undefined);
    // Clubroot (6 years) outweighs the oilseed family (3 years).
    assert.strictEqual(first(['WHEAT', 'WHEAT', 'MUSTARD'], 'CANOLA').group, 'CLUBROOT');
    assert.deepStrictEqual(rcrReturnConflicts(config, ['CANOLA'], 'OILSEEDRADISH'), [], 'cover crops are left out');
    assert.strictEqual(first(['OILSEEDRADISH', 'BARLEY'], 'WHEAT').years, 1, 'a catch crop in between is not a year');
    // What stands on the field comes first unless it is the crop itself.
    assert.deepStrictEqual(rcrCropsBefore({ history: ['WHEAT'], active: 'PEA' }, 'BARLEY'), ['PEA', 'WHEAT']);
    assert.deepStrictEqual(rcrCropsBefore({ history: ['WHEAT'], active: 'PEA' }, 'PEA'), ['WHEAT']);
});

test('crop rotation mod: a legume leaves nitrogen for the next crop', () => {
    const { config } = readRealisticCropRotation(rcrFakeGame());
    // Peas standing: n1 8 steps, nothing in the soil yet.
    assert.deepStrictEqual(rcrResidueNitrogen(config, { history: ['WHEAT'], active: 'PEA' }, 'BARLEY'), { kg: 40, crop: 'PEA', pending: true });
    // Soybean after peas, already tilled in: n1 of soybean + n2 of peas past a fallow year.
    assert.deepStrictEqual(rcrResidueNitrogen(config, { history: ['SOYBEAN', '__FALLOW', 'PEA'], active: null }, 'WHEAT'), { kg: 50, crop: 'SOYBEAN', pending: false });
    assert.strictEqual(rcrResidueNitrogen(config, { history: ['WHEAT', 'PEA'], active: null }, 'BARLEY').kg, 0);
});

test('crop rotation mod: warnings, field window and fertilization plan on the test farm', async () => {
    const farm = await freshFarm();
    assert.ok(RCR_DATA && RCR_DATA.fields['1'], 'the test farm carries a sample');
    const fieldOf = n => farm.fields.find(f => f.number === n);
    const history = loadSeasonHistory(farm, farm.currentSeason || 1);

    const w1 = fieldRotationScore(farm, fieldOf('1'), history).warnings.filter(w => /Realistic Crop Rotation/.test(w.text));
    assert.strictEqual(w1.length, 1);
    assert.strictEqual(w1[0].level, 'red', 'wheat right after barley');
    const w8 = rcrRotationWarnings(fieldOf('8'), 'Sugarbeet');
    assert.strictEqual(w8.length, 1);
    assert.strictEqual(w8[0].level, 'yellow', 'canola two years back');
    assert.ok(w8[0].text.includes(t('rcrDisease_BCN')));
    assert.ok(document.querySelector('#fields-body .badge--rotation-warn'), 'the plan marks the field');

    // Field 2 grows barley after peas still standing: 40 kg N/ha less to buy.
    const idx = farm.fields.indexOf(fieldOf('2'));
    const f2 = farm.fields[idx];
    const rates = getSupplyRates();
    const plan = () => computeFieldFertPlan(fertPlanKey(f2, idx), fertPlanSoilKey(f2, idx), f2.crop, parseFloat(f2.area), rates);
    const withPeas = plan();
    assert.strictEqual(withPeas.legumeRate, 40);
    assert.strictEqual(withPeas.legumeCrop, 'PEA');
    const saved = RCR_DATA;
    try {
        RCR_DATA = null;
        const without = plan();
        assert.strictEqual(without.legumeRate, 0);
        assert.strictEqual(without.mineralRate, Math.min(without.targetRate - without.existingRate - without.orgRate, withPeas.mineralRate + 40));
    } finally { RCR_DATA = saved; }

    // Field window: the game's history and the outbreak on field 3 of 3-4.
    openFieldModal(farm.fields.indexOf(fieldOf('3-4')));
    await wait(100);
    const body = document.getElementById('field-modal-body').textContent;
    assert.ok(body.includes(t('rcrTitle')));
    assert.ok(body.includes(t('rcrDisease_SCLEROTINIA')));
    assert.ok(body.includes(t('rcrFieldHead').replace('{id}', '4')), 'a combined row lists each field');
    document.getElementById('field-modal').style.display = 'none';
});

test('crop rotation mod: the field window and the In the game tab read the history the same way', async () => {
    const farm = await freshFarm();
    const field = farm.fields.find(f => f.number === '2');
    const rot = rcrFieldData(field)[0].rot;
    const names = root => Array.from(root.querySelectorAll('.rcr-crops .rotation-cell')).map(c => c.textContent);
    const expected = [...rot.history].reverse().concat(rot.active ? [rot.active] : []).map(rcrCropName);

    openFieldModal(farm.fields.indexOf(field));
    await wait(100);
    const modal = document.getElementById('field-modal-body');
    assert.deepStrictEqual(names(modal), expected, 'oldest first, the standing crop last');
    const last = modal.querySelector('.rcr-crops .rotation-cell:last-child');
    assert.ok(last.classList.contains('is-current') && last.title === t('rcrLegendStanding'));
    assert.ok(!modal.querySelector('.rcr-crops .details-category-value'), 'chips, not the big mono value');
    document.getElementById('field-modal').style.display = 'none';

    const tab = document.createElement('div');
    tab.innerHTML = rcrChainHtml(rot);
    assert.deepStrictEqual(Array.from(tab.querySelectorAll('.rotation-cell')).map(c => c.textContent), expected);
    // Each arrow follows its crop, so a wrapped line never starts with one.
    tab.querySelectorAll('.rcr-step').forEach(s => assert.ok(s.lastElementChild.classList.contains('rcr-arrow')));
    assert.ok(!tab.lastElementChild.classList.contains('rcr-step'), 'no arrow after the last crop');
});

test('crop rotation mod: the test farm shows every case on its fields', async () => {
    const farm = await freshFarm();
    const levels = {};
    farm.fields.forEach(f => {
        assert.ok(rcrFieldData(f).every(d => d.rot), 'field ' + f.number + ' has history from the mod');
        const w = rcrRotationWarnings(f, f.crop);
        if (w.length) levels[f.number + ':' + f.crop] = w.map(x => x.level).join(',');
    });
    assert.deepStrictEqual(levels, {
        '1:Wheat': 'red', '3-4:Canola': 'yellow', '5:Soybean': 'red', '7:Potato': 'red', '8:Sugarbeet': 'yellow',
        '9:Rice': 'red', '10-11-12:Maize': 'red', '13:Sunflower': 'red', '14:Oat': 'red'
    });
    const maize = farm.fields.find(f => f.number === '5' && f.crop === 'Maize');
    assert.strictEqual(rcrFieldNitrogen(maize, 'Maize').kg, 40, 'peas tilled in before the maize');
    assert.strictEqual(rcrFieldNitrogen(maize, 'Maize').pendingKg, 0);
    assert.strictEqual(rcrFieldNitrogen({ number: '15' }, 'Wheat').kg, 50, 'clover before the wheat');
});

test('crop rotation mod: the In the game tab lists every field, only with the mod', async () => {
    const farm = await freshFarm();
    openRotationView('game');
    await wait(150);
    const body = document.getElementById('hub-panel-body');
    assert.ok(body.querySelector('.rotation-tab[data-rtab="game"].is-active'), 'the tab is open');
    const rows = body.querySelectorAll('.rcr-grid tbody tr');
    assert.strictEqual(rows.length, farm.fields.filter(f => (f.number || '').toString().trim()).length);
    assert.strictEqual(body.querySelectorAll('.rcr-grid .rotation-dot.is-red').length, 7);
    assert.ok(body.querySelector('.rcr-stat.is-red').textContent.includes('7'));
    assert.ok(body.querySelectorAll('.rcr-chip.is-soil').length >= 7);
    const saved = RCR_DATA;
    try {
        RCR_DATA = null;
        renderRotationModal();
        await wait(100);
        assert.strictEqual(body.querySelector('.rotation-tab[data-rtab="game"]'), null, 'no tab without the mod');
        assert.ok(body.querySelector('.rotation-tab[data-rtab="plan"].is-active'));
    } finally { RCR_DATA = saved; }
});

test('crop rotation mod: only game tokens are read from the save files', () => {
    const { parseRcrHistory, parseRcrDisease } = require('./crop-rotation-mod');
    const r = parseRcrHistory('<realisticCropRotation><farmland id="5" lastKnownActiveCrop="&lt;img src=x&gt;"><entry crop="WHEAT"/><entry crop="&lt;b&gt;x"/></farmland></realisticCropRotation>');
    assert.deepStrictEqual(r['5'], { history: ['WHEAT'], active: null, growth: null });
    const d = parseRcrDisease('<x><farmland id="5"><group name="RUST" severity="0.5"/><group name="a b" severity="0.5"/></farmland></x>');
    assert.deepStrictEqual(d['5'].infections, [{ name: 'RUST', severity: 0.5 }]);
});
