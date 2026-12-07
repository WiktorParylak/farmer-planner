// AFC editor (developer tool): changes curves of AFC's animals.xml inside
// the mod's zip, touching nothing else.

const AFC_ED_XML = [
    '<?xml version=\'1.0\' encoding=\'utf-8\'?>',
    '<animals>',
    '    <!-- <animal type="FAKE"><subType subType="NOT_A_BREED"/></animal> -->',
    '    <animal type="COW">',
    '        <subType subType="COW_HOLSTEIN">',
    '            <input>',
    '                <food>',
    '                    <key ageMonth="0" value="10" />',
    '                    <key ageMonth="12" value="50.5" />',
    '                </food>',
    '                <water>',
    '                    <key ageMonth="0" value="20"/>',
    '                </water>',
    '            </input>',
    '            <output>',
    '                <milk fillType="MILK">',
    '                    <key ageMonth="24" value="300" />',
    '                </milk>',
    '            </output>',
    '            <sellPrice><key ageMonth="0" value="1000" /></sellPrice>',
    '        </subType>',
    '    </animal>',
    '</animals>',
    ''
].join('\r\n');

async function afcEdTestZip() {
    const src = path.join(tlGameDir(), 'afc-ed-src');
    fs.rmSync(src, { recursive: true, force: true });
    fs.mkdirSync(path.join(src, 'xmls'), { recursive: true });
    fs.mkdirSync(path.join(src, 'scripts'), { recursive: true });
    fs.writeFileSync(path.join(src, 'modDesc.xml'), '<modDesc><version>1.2.0.1</version></modDesc>');
    fs.writeFileSync(path.join(src, 'xmls', 'animals.xml'), AFC_ED_XML);
    fs.writeFileSync(path.join(src, 'scripts', 'AnimalFoodCalculator.lua'), '-- lua\n'.repeat(500));
    const mods = path.join(tlGameDir(), 'afc-ed-mods');
    fs.mkdirSync(mods, { recursive: true });
    const zip = path.join(mods, 'FS25_AnimalFoodCalculator.zip');
    fs.rmSync(zip, { force: true });
    await mmCore.writeFolderZip(src, ['modDesc.xml', 'scripts/AnimalFoodCalculator.lua', 'xmls/animals.xml'], zip, () => {});
    return zip;
}

test('AFC editor: reads the breeds\' curves and prices, not comments', () => {
    const breeds = afcCore.afcParseAnimals(AFC_ED_XML);
    assert.deepStrictEqual(breeds.map(b => b.subType), ['COW_HOLSTEIN']);
    assert.deepStrictEqual(breeds[0].curves.map(c => c.id), ['COW_HOLSTEIN|input|food|', 'COW_HOLSTEIN|input|water|', 'COW_HOLSTEIN|output|milk|MILK', 'COW_HOLSTEIN|price|sellPrice|']);
    assert.deepStrictEqual(breeds[0].curves[3].keys, [{ ageMonth: 0, value: 1000 }]);
    assert.deepStrictEqual(afcCore.afcBreedCurves(breeds[0]).prices, { sellPrice: [{ ageMonth: 0, value: 1000 }] });
    assert.ok(!('SELLPRICE' in afcCore.afcBreedCurves(breeds[0]).production), 'a price is no output');
    assert.deepStrictEqual(breeds[0].curves[0].keys, [{ ageMonth: 0, value: 10 }, { ageMonth: 12, value: 50.5 }]);
});

test('AFC editor: a changed curve rewrites only its own keys, in the file\'s layout', () => {
    const r = afcCore.afcApplyEdits(AFC_ED_XML, {
        'COW_HOLSTEIN|input|food|': [{ ageMonth: 12, value: 60 }, { ageMonth: 0, value: 10 }, { ageMonth: 6, value: 30.123456 }],
        'COW_HOLSTEIN|input|water|': [{ ageMonth: 0, value: 20 }],
        'COW_NOPE|input|food|': [{ ageMonth: 0, value: 1 }]
    });
    assert.deepStrictEqual(r.changed, ['COW_HOLSTEIN|input|food|']);
    assert.deepStrictEqual(r.skipped, ['COW_NOPE|input|food|']);
    const want = AFC_ED_XML.replace(
        '                    <key ageMonth="12" value="50.5" />\r\n',
        '                    <key ageMonth="6" value="30.1235" />\r\n                    <key ageMonth="12" value="60" />\r\n');
    assert.strictEqual(r.xml, want);
    // Without a change, the file is the same, byte for byte.
    assert.strictEqual(afcCore.afcApplyEdits(AFC_ED_XML, {}).xml, AFC_ED_XML);
});

test('AFC editor: saving into the zip keeps the other files and a backup', async () => {
    const zip = await afcEdTestZip();
    const backups = path.join(tlGameDir(), 'afc-ed-backups');
    fs.rmSync(backups, { recursive: true, force: true });
    const before = afcCore.afcReadZip(zip);
    assert.strictEqual(before.version, '1.2.0.1');
    const r = afcCore.afcApplyEdits(before.xml, { 'COW_HOLSTEIN|output|milk|MILK': [{ ageMonth: 24, value: 450 }] });
    const backup = await afcCore.afcSaveZip(zip, r.xml, backups);
    assert.ok(fs.existsSync(backup));
    assert.strictEqual(afcCore.afcReadZip(backup).xml, AFC_ED_XML, 'the backup is the old zip');
    const after = afcCore.afcReadZip(zip);
    assert.strictEqual(after.xml, r.xml);
    const lua = modFiles.readModFile(path.dirname(zip), '$moddir$FS25_AnimalFoodCalculator/scripts/AnimalFoodCalculator.lua');
    assert.strictEqual(lua.toString(), '-- lua\n'.repeat(500));
    assert.ok(!fs.existsSync(zip + '.fp-new') && !fs.existsSync(zip + '.fp-edit'), 'nothing left behind');

    // A restore puts the old zip back; five backups at most, and the first
    // copy of the version, which rotation never deletes.
    await afcCore.afcRestoreZip(zip, backup, backups);
    assert.strictEqual(afcCore.afcReadZip(zip).xml, AFC_ED_XML);
    for (let i = 0; i < 6; i++) await afcCore.afcSaveZip(zip, r.xml, backups);
    const list = afcCore.afcBackupList(backups);
    assert.strictEqual(list.filter(f => !afcCore.afcIsOriginal(f)).length, 5);
    const originals = list.filter(f => afcCore.afcIsOriginal(f));
    assert.deepStrictEqual(originals.map(f => path.basename(f)), ['FS25_AnimalFoodCalculator_original_1.2.0.1.zip']);
    assert.strictEqual(afcCore.afcReadZip(originals[0]).xml, AFC_ED_XML, 'the mod as it was before the first change');
});

test('AFC editor: restoring the oldest of the kept backups works and keeps it', async () => {
    const zip = await afcEdTestZip();
    const backups = path.join(tlGameDir(), 'afc-ed-backups3');
    fs.rmSync(backups, { recursive: true, force: true });
    const r = afcCore.afcApplyEdits(afcCore.afcReadZip(zip).xml, { 'COW_HOLSTEIN|output|milk|MILK': [{ ageMonth: 24, value: 450 }] });
    for (let i = 0; i < 5; i++) await afcCore.afcSaveZip(zip, r.xml, backups);
    const rotating = afcCore.afcBackupList(backups).filter(f => !afcCore.afcIsOriginal(f));
    assert.strictEqual(rotating.length, 5);
    const oldest = rotating[rotating.length - 1];
    const want = afcCore.afcReadZip(oldest).xml;
    await afcCore.afcRestoreZip(zip, oldest, backups);
    assert.strictEqual(afcCore.afcReadZip(zip).xml, want);
    assert.ok(fs.existsSync(oldest), 'the restored backup is still there');
    assert.ok(!fs.existsSync(zip + '.fp-new'));
});

test('AFC editor: a broken backup is not restored, and leftovers of a stopped save go', async () => {
    const zip = await afcEdTestZip();
    const backups = path.join(tlGameDir(), 'afc-ed-backups2');
    fs.rmSync(backups, { recursive: true, force: true });
    fs.mkdirSync(backups, { recursive: true });
    // A copy with one byte of the data changed: its CRC no longer matches.
    const bad = path.join(backups, 'FS25_AnimalFoodCalculator_bad.zip');
    const data = fs.readFileSync(zip);
    data[60] = data[60] ^ 0xff;    // inside the first file's data
    fs.writeFileSync(bad, data);
    const before = fs.readFileSync(zip);
    await assert.rejects(() => afcCore.afcRestoreZip(zip, bad, backups));
    assert.ok(fs.readFileSync(zip).equals(before), 'the zip is untouched');
    assert.ok(!fs.existsSync(zip + '.fp-new'));
    // Leftovers of a save that stopped half-way.
    fs.mkdirSync(zip + '.fp-edit', { recursive: true });
    fs.writeFileSync(zip + '.fp-new', 'x');
    assert.strictEqual(afcCore.afcCleanLeftovers(zip).length, 2);
    assert.ok(!fs.existsSync(zip + '.fp-edit') && !fs.existsSync(zip + '.fp-new'));
});

test('AFC editor: a curve edited in the view counts as a change until it\'s back', async () => {
    const zip = await afcEdTestZip();
    setSetting('afcEditorZip', zip);
    assert.strictEqual(document.getElementById('afced-open-btn').hidden, !IS_DEV_BUILD);
    afcEdOpen();
    try {
        assert.ok(!document.getElementById('afced-view').hidden);
        assert.ok(document.querySelector('#afced-side .afced-breed[data-sub="COW_HOLSTEIN"]'));
        const card = document.querySelector('#afced-main [data-curve="COW_HOLSTEIN|input|food|"]');
        card.querySelector('.afced-mult-x').value = '2';
        card.querySelector('[data-act="mult"]').click();
        assert.deepStrictEqual(afcEdChangedIds(), ['COW_HOLSTEIN|input|food|']);
        assert.deepStrictEqual(afcEdKeys(afcEdCurve('COW_HOLSTEIN|input|food|')).map(k => k.value), [20, 101]);
        document.querySelector('#afced-main [data-curve="COW_HOLSTEIN|input|food|"] [data-act="reset"]').click();
        assert.deepStrictEqual(afcEdChangedIds(), []);
    } finally {
        afcEd.edits = {};
        await afcEdClose();
        setSetting('afcEditorZip', null);
    }
    assert.ok(document.getElementById('afced-view').hidden);
});

test('AFC editor: a herd\'s month and year, revenue, feed cost and profit', () => {
    const curves = {
        COW_X: { food: [{ ageMonth: 0, value: 100 }, { ageMonth: 12, value: 220 }], water: [{ ageMonth: 0, value: 50 }], straw: [{ ageMonth: 0, value: 10 }],
            production: { MILK: [{ ageMonth: 0, value: 0 }, { ageMonth: 12, value: 1200 }], MANURE: [{ ageMonth: 0, value: 30 }] } }
    };
    const prices = { MILK: 1000, MANURE: 100, STRAW: 50, DRYGRASS_WINDROW: 200 };
    const groups = [
        { id: 'a', subType: 'COW_X', numAnimals: 2, age: 0, efficiency: 0.5, ingredients: [{ category: 'HAY', pct: 50 }, { category: 'GRAIN', pct: 50 }] },
        { id: 'b', subType: 'NOT_IN_MOD', numAnimals: 4, age: 0, efficiency: 1, ingredients: [] }
    ];
    const r = afcCore.afcHerdEconomics(groups, st => curves[st] || null, prices, 3);
    // Month: age 0, two animals, × scale 3; milk × the ration's 50 %, manure not.
    assert.strictEqual(r.month.food, 600);
    assert.strictEqual(r.month.water, 300);
    assert.strictEqual(r.month.out.MANURE, 180);
    assert.ok(!r.month.out.MILK, 'no milk at age 0');
    assert.strictEqual(r.month.revenue, 18);
    // Half the feed is hay (200 per 1000 l), wheat has no price; straw 60 l at 50.
    assert.strictEqual(r.month.feedCost, 300 * 200 / 1000 + 60 * 50 / 1000);
    assert.strictEqual(r.month.profit, r.month.revenue - r.month.feedCost);
    // Year: the herd ages 0..11, food 100 + 10/month.
    assert.strictEqual(r.year.food, (100 * 12 + 10 * 66) * 2 * 3);
    assert.strictEqual(r.year.out.MILK, 100 * 66 * 2 * 3 * 0.5);
    assert.deepStrictEqual(r.skipped, ['NOT_IN_MOD']);
    assert.ok(r.unpriced.includes('WHEAT'));
    assert.deepStrictEqual(r.groups.map(g => g.id), ['a']);
});

test('AFC editor: the herd panel compares the mod with the edits, for a breed and the whole farm', async () => {
    const farm = await freshFarm();
    const zip = await FT.fakeAfcZip();
    setSetting('afcEditorFarm', farm.id);
    afcEdOpen();
    try {
        afcEd.sel = 'COW_HOLSTEIN';
        afcEdHerdDefaults();
        afcEdRender();
        const main = document.getElementById('afced-main');
        assert.strictEqual(String(afcEd.farmId), String(farm.id));
        assert.ok(main.querySelector('.afced-herd-table'), 'the comparison table is there');
        const milk = 'COW_HOLSTEIN|output|pallets|MILK';
        const points = () => main.querySelector(`.afced-points[data-points="${milk}"]`);
        assert.ok(points() && !points().open, 'point tables start closed');
        const before = afcEdHerdResult();
        assert.ok(before.mod.year.revenue > 0, 'milk earns money at the dev market');
        assert.strictEqual(before.mod.year.profit, before.now.year.profit);
        const card = main.querySelector(`[data-curve="${milk}"]`);
        card.querySelector('.afced-mult-x').value = '2';
        card.querySelector('[data-act="mult"]').click();
        assert.ok(points().open, 'an edited curve shows its points');
        const after = afcEdHerdResult();
        assert.ok(after.now.year.out.MILK > before.mod.year.out.MILK * 1.9, 'twice the milk');
        assert.ok(after.now.year.profit > after.mod.year.profit, 'more profit after the edit');
        assert.ok(main.querySelector('.afced-diff.is-up'), 'the difference is shown');
        // The whole farm: every barn, per building in its own table.
        main.querySelector('[data-herd="scope"][data-val="farm"]').click();
        const all = afcEdHerdResult();
        assert.strictEqual(all.barns.length, farm.animalBuildings.length);
        assert.strictEqual(all.groups.length, farm.animalBuildings.reduce((s, b) => s + (b.clusters || []).length, 0));
        assert.ok(all.mod.year.food > before.mod.year.food);
        assert.ok(main.querySelector('.afced-barns'), 'per building breakdown');
        // A closed group stays closed after a render.
        const box = main.querySelector('.afced-group-box[data-group="input"]');
        box.open = false;
        await wait(20);
        afcEdRenderMain();
        assert.ok(!main.querySelector('.afced-group-box[data-group="input"]').open);
    } finally {
        afcEd.edits = {};
        afcEd.scope = 'breed';
        afcEd.closedGroups.clear();
        afcEd.open.clear();
        await afcEdClose();
        setSetting('afcEditorZip', null);
        setSetting('afcEditorFarm', null);
        fs.rmSync(zip, { force: true });   // the mod manager's test counts the mods folder
    }
});

test('AFC editor: EAS lactation factors scale food and milk month by month', () => {
    const cv = { food: [{ ageMonth: 0, value: 100 }], production: { MILK: [{ ageMonth: 0, value: 1000 }], MANURE: [{ ageMonth: 0, value: 10 }] } };
    const months = Array.from({ length: 12 }, (_, m) => ({ food: m < 6 ? 1.5 : 1, milk: m < 6 ? 1 : 0 }));
    const g = { id: 'a', subType: 'X', numAnimals: 1, age: 30, efficiency: 1, ingredients: [] };
    const plain = afcCore.afcHerdEconomics([g], () => cv, {}, 1);
    const eas = afcCore.afcHerdEconomics([{ ...g, months }], () => cv, {}, 1);
    assert.strictEqual(plain.year.out.MILK, 12000);
    assert.strictEqual(eas.year.out.MILK, 6000, 'dry for half the year');
    assert.strictEqual(eas.year.food, 100 * 1.5 * 6 + 100 * 6);
    assert.strictEqual(eas.year.out.MANURE, plain.year.out.MANURE, 'manure untouched');
});

test('AFC editor: the EAS switch only works on a farm with EAS and changes the milk', async () => {
    const farm = await freshFarm();
    const zip = await FT.fakeAfcZip();
    setSetting('afcEditorFarm', farm.id);
    afcEdOpen();
    try {
        afcEd.sel = 'COW_HOLSTEIN';
        afcEdHerdDefaults();
        afcEdRender();
        const main = document.getElementById('afced-main');
        assert.ok(main.querySelector('.afced-eas-in').disabled, 'the test farm has no EAS');
        const lactation = {};
        for (let m = 0; m <= 14; m++) lactation[m] = { food: 1.2, milk: m < 10 ? 1 : 0 };
        afcEd.farmCtx.eas = { lactation: { COW: lactation } };
        afcEdRenderMain();
        const box = main.querySelector('.afced-eas-in');
        assert.ok(!box.disabled && box.checked);
        const on = afcEdHerdResult().mod.year;
        box.checked = false;
        box.dispatchEvent(new Event('change', { bubbles: true }));
        assert.strictEqual(afcEd.eas, false);
        const off = afcEdHerdResult().mod.year;
        assert.ok(on.food > off.food, 'lactation feeds more');
        assert.notStrictEqual(Math.round(on.out.MILK), Math.round(off.out.MILK));
    } finally {
        afcEd.eas = true;
        afcEd.edits = {};
        await afcEdClose();
        setSetting('afcEditorZip', null);
        setSetting('afcEditorFarm', null);
        fs.rmSync(zip, { force: true });
    }
});

test('AFC editor: EAS lactation factors change food and milk, and the switch turns them off', async () => {
    const curves = { COW_X: { food: [{ ageMonth: 0, value: 100 }], production: { MILK: [{ ageMonth: 0, value: 1000 }], MANURE: [{ ageMonth: 0, value: 10 }] } } };
    const months = Array.from({ length: 12 }, (_, m) => ({ food: m < 6 ? 1.5 : 1, milk: m < 6 ? 1 : 0 }));
    const r = afcCore.afcHerdEconomics([{ id: 'a', subType: 'COW_X', numAnimals: 1, age: 30, months }], st => curves[st], {}, 1);
    assert.strictEqual(r.year.food, 100 * 1.5 * 6 + 100 * 6);
    assert.strictEqual(r.year.out.MILK, 1000 * 6);
    assert.strictEqual(r.year.out.MANURE, 120, 'manure has no lactation');

    const farm = await freshFarm();
    const zip = await FT.fakeAfcZip();
    setSetting('afcEditorFarm', farm.id);
    afcEdOpen();
    try {
        afcEd.sel = 'COW_HOLSTEIN';
        afcEd.age = 36;
        const main = document.getElementById('afced-main');
        afcEdRenderMain();
        assert.ok(main.querySelector('.afced-eas-in').disabled, 'no EAS on the test farm');
        const plain = afcEdHerdResult().mod.year;
        const dry = {};
        for (let m = 0; m <= 24; m++) dry[m] = { food: 1.2, milk: 0.5 };
        afcEd.farmCtx.eas = { lactation: { COW: dry } };
        afcEdRenderMain();
        assert.ok(main.querySelector('.afced-eas-in').checked);
        const withEas = afcEdHerdResult().mod.year;
        assert.ok(Math.abs(withEas.food - plain.food * 1.2) < 1e-6, 'food × EAS');
        // Milk × 0.5, and none in the dry months late in pregnancy (EAS: reproduction ≥ 80 %).
        assert.ok(withEas.out.MILK > 0 && withEas.out.MILK < plain.out.MILK * 0.5 + 1e-6, 'milk × EAS');
        const month = afcEdHerdResult().mod.month;
        assert.ok(Math.abs(month.out.MILK - afcEd.count * afcCore.afcCurveAt(afcEdCurve('COW_HOLSTEIN|output|pallets|MILK').keys, 36) * 0.5 * afcEdHerdGroups().groups[0].efficiency) < 1e-6, 'this month: × 0.5');
        const box = main.querySelector('.afced-eas-in');
        box.checked = false;
        box.dispatchEvent(new Event('change', { bubbles: true }));
        assert.strictEqual(afcEdHerdResult().mod.year.food, plain.food);
    } finally {
        afcEd.eas = true;
        await afcEdClose();
        setSetting('afcEditorZip', null);
        setSetting('afcEditorFarm', null);
        fs.rmSync(zip, { force: true });
    }
});

test('AFC editor: a sell price edit changes only that line, and the herd\'s sale value', () => {
    const r = afcCore.afcApplyEdits(AFC_ED_XML, { 'COW_HOLSTEIN|price|sellPrice|': [{ ageMonth: 0, value: 1000 }, { ageMonth: 24, value: 3000 }] });
    assert.deepStrictEqual(r.changed, ['COW_HOLSTEIN|price|sellPrice|']);
    const again = afcCore.afcParseAnimals(r.xml)[0];
    assert.deepStrictEqual(again.curves.find(c => c.tag === 'sellPrice').keys, [{ ageMonth: 0, value: 1000 }, { ageMonth: 24, value: 3000 }]);
    assert.strictEqual(r.xml.split('<sellPrice>')[0], AFC_ED_XML.split('<sellPrice>')[0], 'nothing before it changes');
    assert.strictEqual(r.xml.split('</sellPrice>')[1], AFC_ED_XML.split('</sellPrice>')[1], 'nothing after it changes');
    const herd = afcCore.afcHerdEconomics([{ id: 'a', subType: 'COW_HOLSTEIN', numAnimals: 3, age: 12 }], () => afcCore.afcBreedCurves(again), {}, 1);
    assert.strictEqual(herd.month.sellValue, 3 * (1000 + 2000 * 13 / 24));
    assert.strictEqual(herd.year.sellValue, 3 * 3000);
});

test('AFC editor: curves and whole breeds set to the base game', async () => {
    assert.ok(DEFAULT_ANIMALS.COW_HOLSTEIN.prices.sellPrice.length, 'base data has prices');
    // A jump (two points at one age) becomes a one-month ramp.
    assert.deepStrictEqual(afcEdBaseCopy([{ ageMonth: 0, value: 0 }, { ageMonth: 12, value: 0 }, { ageMonth: 12, value: 150 }]),
        [{ ageMonth: 0, value: 0 }, { ageMonth: 11, value: 0 }, { ageMonth: 12, value: 150 }]);
    const zip = await FT.fakeAfcZip();
    afcEdOpen();
    try {
        afcEd.sel = 'COW_HOLSTEIN';
        const main = document.getElementById('afced-main');
        const food = afcEdCurve('COW_HOLSTEIN|input|food|');
        afcEdSetKeys(food, food.keys.map(k => ({ ageMonth: k.ageMonth, value: k.value * 3 })));
        afcEdRender();
        main.querySelector('[data-curve="COW_HOLSTEIN|input|food|"] [data-act="base"]').click();
        assert.deepStrictEqual(afcEdChangedIds(), [], 'food back to the base game = as in the fake mod');
        afcEdSetKeys(food, [{ ageMonth: 0, value: 1 }]);
        afcEdRender();
        main.querySelector('.afced-title-row [data-act="breed-base"]').click();
        assert.ok(!afcEdChangedIds().includes('COW_HOLSTEIN|input|food|'), 'whole breed back to the base game');
        assert.ok(afcEdChangedIds().includes('COW_HOLSTEIN|output|pallets|MILK'), 'the milk jump became a ramp');
        afcEd.edits = {};
        afcEdRender();
        // Sell price ×2, and back with its own button.
        const sell = 'COW_HOLSTEIN|price|sellPrice|';
        const card = main.querySelector(`[data-curve="${sell}"]`);
        assert.ok(card, 'the sell price is editable');
        card.querySelector('.afced-mult-x').value = '2';
        card.querySelector('[data-act="mult"]').click();
        assert.deepStrictEqual(afcEdChangedIds(), [sell]);
        assert.ok(afcEdHerdResult().now.year.sellValue > afcEdHerdResult().mod.year.sellValue * 1.9);
        main.querySelector(`[data-curve="${sell}"] [data-act="base"]`).click();
        assert.deepStrictEqual(afcEdChangedIds(), []);
        assert.ok(afcEd.message && !afcEd.message.error);
    } finally {
        afcEd.edits = {};
        await afcEdClose();
        setSetting('afcEditorZip', null);
        fs.rmSync(zip, { force: true });
    }
});

test('AFC editor: values stay between 0 and 10 × the curve, and every change can be undone', async () => {
    const zip = await afcEdTestZip();
    setSetting('afcEditorZip', zip);
    afcEdOpen();
    try {
        const id = 'COW_HOLSTEIN|input|food|';
        const card = () => document.querySelector(`#afced-main [data-curve="${id}"]`);
        // × 1000: far over 10 × the mod's and the base game's top: refused.
        card().querySelector('.afced-mult-x').value = '1000';
        card().querySelector('[data-act="mult"]').click();
        assert.deepStrictEqual(afcEdChangedIds(), [], 'too much: nothing changed');
        assert.ok(afcEd.message && afcEd.message.error);
        assert.strictEqual(afcEd.undo.length, 0, 'a refused change leaves nothing to undo');
        // A value typed below 0: refused too.
        const input = card().querySelector('.afced-in[data-field="value"]');
        input.value = '-5';
        input.dispatchEvent(new Event('change', { bubbles: true }));
        assert.deepStrictEqual(afcEdChangedIds(), []);
        // Two changes, undone one by one.
        card().querySelector('.afced-mult-x').value = '2';
        card().querySelector('[data-act="mult"]').click();
        card().querySelector('[data-act="add"]').click();
        assert.strictEqual(afcEdKeys(afcEdCurve(id)).length, 3);
        document.querySelector('#afced-side [data-act="undo"]').click();
        await new Promise(r => setTimeout(r, 0));
        assert.deepStrictEqual(afcEdKeys(afcEdCurve(id)).map(k => k.value), [20, 101]);
        document.querySelector('#afced-side [data-act="undo"]').click();
        await new Promise(r => setTimeout(r, 0));
        assert.deepStrictEqual(afcEdChangedIds(), []);
        assert.ok(document.querySelector('#afced-side [data-act="undo"]').disabled);
    } finally {
        afcEd.edits = {};
        await afcEdClose();
        setSetting('afcEditorZip', null);
    }
});

test('AFC editor: saving warns when AFC doesn\'t follow its own file', () => {
    const saved = afcEd.farmCtx;
    try {
        afcEd.farmCtx = { afc: { enabled: true, referenceSource: 'effective' } };
        assert.ok(afcEdSourceWarning().length > 0);
        afcEd.farmCtx = { afc: { enabled: true, referenceSource: 'custom' } };
        assert.strictEqual(afcEdSourceWarning(), '');
        afcEd.farmCtx = null;
        assert.strictEqual(afcEdSourceWarning(), '');
    } finally { afcEd.farmCtx = saved; }
});

test('AFC editor: the breeding planner opens it, with an explanation the first time', async () => {
    const farm = await freshFarm();
    const savedAvail = afcEdAvailable, savedConfirm = showConfirm;
    let asked = 0;
    try {
        assert.ok(!afcEdAvailable(farm) || farm.saveGamePath, 'only a save with AnimalFoodCalculator');
        assert.ok(!breedPlanAfcEditHtml(farm).includes('breed-plan-afc-edit') || afcEdAvailable(farm));
        afcEdAvailable = () => true;
        assert.ok(breedPlanAfcEditHtml(farm).includes('btn--accent breed-plan-afc-edit'), 'an amber button in the action row');
        assert.ok(!breedPlanSourcesHtml(breedPlanContext(farm, 'COW_HOLSTEIN', 'new')).includes('breed-plan-afc-edit'), 'not folded under the sources');
        setSetting('afcEditorIntroSeen', '0');
        showConfirm = async () => { asked++; return false; };
        await afcEdOpenFromPlanner(farm, 'COW_HOLSTEIN');
        assert.strictEqual(asked, 1);
        assert.ok(document.getElementById('afced-view').hidden, 'cancelled: no editor');
        showConfirm = async () => { asked++; return true; };
        await afcEdOpenFromPlanner(farm, 'COW_HOLSTEIN');
        assert.ok(!document.getElementById('afced-view').hidden);
        await afcEdClose();
        await afcEdOpenFromPlanner(farm, 'COW_HOLSTEIN');
        assert.strictEqual(asked, 2, 'the explanation only once');
        await afcEdClose();
    } finally {
        afcEdAvailable = savedAvail;
        showConfirm = savedConfirm;
        setSetting('afcEditorIntroSeen', '0');
        setSetting('afcEditorFarm', null);
    }
});

test('AFC editor: closing it goes back to the open farm, not the start screen over it', async () => {
    const farm = await freshFarm();
    const zip = await FT.fakeAfcZip();
    try {
        afcEdOpen({ farmId: farm.id, fromPlanner: true });
        assert.strictEqual(plannerView.style.display, 'none', 'the farm is hidden behind the editor');
        assert.strictEqual(dashboardView.style.display, 'none');
        afcEd.edits = {};
        await afcEdClose();
        assert.strictEqual(plannerView.style.display, 'flex', 'the farm is back');
        assert.strictEqual(dashboardView.style.display, 'none', 'the start screen stays hidden');

        // Opened from the start screen, it goes back there.
        const farmId = currentFarmId;
        plannerView.style.display = 'none';
        dashboardView.style.display = 'flex';
        currentFarmId = null;
        try {
            afcEdOpen({ farmId });
            afcEd.edits = {};
            await afcEdClose();
            assert.strictEqual(dashboardView.style.display, 'flex');
            assert.strictEqual(plannerView.style.display, 'none');
        } finally {
            currentFarmId = farmId;
            dashboardView.style.display = 'none';
            plannerView.style.display = 'flex';
        }
    } finally {
        afcEd.edits = {};
        if (!document.getElementById('afced-view').hidden) await afcEdClose();
        setSetting('afcEditorFarm', null);
        fs.rmSync(zip, { force: true });   // the mod manager's test counts the mods folder
    }
});

test('AFC editor: percent badges show the difference from the base game', async () => {
    await freshFarm();
    const text = (v, b) => { const d = document.createElement('div'); d.innerHTML = afcEdPctBadge(v, b); return d.textContent; };
    assert.strictEqual(afcEdPct(24914, 134190), -81);
    assert.strictEqual(text(24914, 134190), '−81 %');
    assert.strictEqual(text(112, 100), '+12 %');
    assert.strictEqual(text(100.2, 100), '0 %');
    assert.strictEqual(afcEdPct(-50, -100), 50, 'a smaller loss is a rise');
    assert.strictEqual(afcEdPctBadge(10, 0), '', 'no badge against a base of 0');
    assert.strictEqual(afcEdPctBadge(-5419, 57089), '', 'no badge across zero');
    assert.strictEqual(afcEdPctBadge(5, null), '');
    assert.ok(afcEdPctBadge(5, 10).includes('class="afced-pct"'));
});

test('AFC editor: several breeds at once — a whole species, picked breeds, one undo', async () => {
    const zip = await FT.fakeAfcZip();
    afcEdOpen();
    try {
        afcEd.sel = 'COW_HOLSTEIN';
        afcEdRender();
        const side = document.getElementById('afced-side');
        const cows = afcEd.breeds.filter(b => b.type === 'COW').map(b => b.subType);
        assert.ok(cows.length >= 3, 'the fake mod has several cows');
        // The species box picks every cow; dropping one leaves it half-checked.
        const typeBox = () => side.querySelector('.afced-pick-type[data-type="COW"]');
        typeBox().checked = true;
        typeBox().dispatchEvent(new Event('change', { bubbles: true }));
        assert.deepStrictEqual(new Set(afcEdTargets()), new Set(cows));
        const other = side.querySelector(`.afced-pick[data-sub="${cows.find(c => c !== 'COW_HOLSTEIN')}"]`);
        other.checked = false;
        other.dispatchEvent(new Event('change', { bubbles: true }));
        assert.strictEqual(afcEdTargets().length, cows.length - 1);
        assert.ok(typeBox().indeterminate && !typeBox().checked);
        assert.ok(side.querySelector('.afced-pick[data-sub="COW_HOLSTEIN"]').disabled, 'the breed shown is always in');
        assert.ok(document.querySelector('#afced-main .afced-batch'), 'the bar says which breeds change');
        // Three breeds: the multiplier changes the same curve of the three and nothing else.
        afcEd.picked = new Set(cows.filter(c => c !== 'COW_HOLSTEIN').slice(0, 2));
        afcEdRender();
        const three = afcEdTargets();
        const card = document.querySelector('#afced-main [data-curve="COW_HOLSTEIN|input|food|"]');
        card.querySelector('.afced-mult-x').value = '2';
        card.querySelector('[data-act="mult"]').click();
        assert.deepStrictEqual(afcEdChangedIds().sort(), three.map(st => st + '|input|food|').sort());
        three.forEach(st => {
            const c = afcEdCurve(st + '|input|food|');
            assert.deepStrictEqual(afcEdKeys(c).map(k => k.value), c.keys.map(k => Math.round(k.value * 2 * 10000) / 10000));
        });
        assert.strictEqual(afcEd.undo.length, 1, 'one undo step');
        document.querySelector('#afced-side [data-act="undo"]').click();
        assert.deepStrictEqual(afcEdChangedIds(), [], 'one undo puts all three back');
        // Clear drops the picked breeds.
        document.querySelector('#afced-side [data-act="clear-picked"]').click();
        assert.deepStrictEqual(afcEdTargets(), ['COW_HOLSTEIN']);
    } finally {
        afcEd.edits = {};
        await afcEdClose();
        setSetting('afcEditorZip', null);
        fs.rmSync(zip, { force: true });
    }
});

test('AFC editor: copy a curve and paste it on breeds that have it; the rest are skipped and named', async () => {
    const zip = await FT.fakeAfcZip();
    afcEdOpen();
    try {
        const milk = afcEd.breeds.filter(b => b.curves.some(c => c.id === b.subType + '|output|pallets|MILK')).map(b => b.subType);
        const noMilk = afcEd.breeds.find(b => !b.curves.some(c => c.id.endsWith('|output|pallets|MILK'))).subType;
        assert.ok(milk.length >= 2 && noMilk);
        const [from, to] = milk;
        afcEd.sel = from;
        afcEdRender();
        // Double the milk of the first cow, copy it.
        const card = () => document.querySelector(`#afced-main [data-curve="${from}|output|pallets|MILK"]`);
        card().querySelector('.afced-mult-x').value = '2';
        card().querySelector('[data-act="mult"]').click();
        card().querySelector('[data-act="copy"]').click();
        assert.ok(afcEd.clipboard && afcEd.clipboard.from === from);
        const copied = afcEdKeys(afcEdCurve(`${from}|output|pallets|MILK`));
        // Paste on another cow and on a breed without milk.
        afcEd.sel = to;
        afcEd.picked = new Set([noMilk]);
        afcEdRender();
        const paste = document.querySelector('#afced-main [data-act="paste"]');
        assert.ok(paste && paste.textContent.includes(formatAnimalName(from)), 'the button says what it pastes');
        const undo = afcEd.undo.length;
        paste.click();
        assert.deepStrictEqual(afcEdKeys(afcEdCurve(`${to}|output|pallets|MILK`)), afcCore.afcCleanKeys(copied));
        assert.ok(!afcEdChangedIds().some(id => id.startsWith(noMilk + '|')), 'nothing changed on the breed without milk');
        assert.ok(afcEd.message.text.includes(formatAnimalName(noMilk)) && afcEd.message.text.includes(t('afcEdSkipNoCurve')), afcEd.message.text);
        assert.strictEqual(afcEd.undo.length, undo + 1);
        // Pasting onto breeds that all lack it changes nothing and leaves no undo step.
        afcEd.sel = noMilk;
        afcEd.picked.clear();
        afcEdPaste();
        assert.strictEqual(afcEd.undo.length, undo + 1);
        assert.ok(afcEd.message.error);
    } finally {
        afcEd.edits = {};
        await afcEdClose();
        setSetting('afcEditorZip', null);
        fs.rmSync(zip, { force: true });
    }
});
