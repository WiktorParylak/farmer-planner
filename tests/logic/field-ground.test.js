// Fields as the save's worked soil shows them: area without Precision Farming,
// and which fields the player joined by working the strip between them.
const fgT = require('./field-ground-core');

// A 100 m map on a 100² ground grid (1 m px, 0.0001 ha) and a 50² farmland grid.
// rects: [x0, y0, x1, y1] of worked soil (end exclusive); lands: [x0, y0, x1, y1, id].
function grid(rects, lands, dim = 100) {
    const values = new Uint32Array(dim * dim);
    rects.forEach(([x0, y0, x1, y1]) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) values[y * dim + x] = 3; });
    const w = 50, data = new Uint16Array(w * w);
    lands.forEach(([x0, y0, x1, y1, id]) => { for (let y = y0 / 2; y < y1 / 2; y++) for (let x = x0 / 2; x < x1 / 2; x++) data[y * w + x] = id; });
    return { ground: { dim, values }, farmlands: { w, h: w, data } };
}
const LANDS = [[0, 0, 50, 100, 1], [50, 0, 100, 100, 2]];
const near = (a, b) => Math.abs(a - b) < 1e-9;

test('field ground: fields apart, each its own worked area', () => {
    // Field 1: 40×40 m; field 2: 40×30 m, 10 m of grass between.
    const { ground, farmlands } = grid([[5, 5, 45, 45], [55, 5, 95, 35]], LANDS);
    const r = fgT.groundFieldAreas(ground, farmlands, 100, ['1', '2']);
    assert.deepStrictEqual(r.groups, []);
    assert.ok(near(r.fields['1'].ha, 0.16) && near(r.fields['1'].groupHa, 0.16));
    assert.ok(near(r.fields['2'].ha, 0.12));
});

test('field ground: the strip between them worked — joined, the strip counted', () => {
    const { ground, farmlands } = grid([[5, 5, 45, 45], [55, 5, 95, 45], [45, 5, 55, 45]], LANDS);
    const r = fgT.groundFieldAreas(ground, farmlands, 100, ['1', '2']);
    assert.deepStrictEqual(r.groups, [['1', '2']]);
    assert.ok(near(r.fields['1'].groupHa, 0.36), 'both fields and the 10 m strip');
    assert.ok(near(r.fields['1'].ha + r.fields['2'].ha, 0.36));
});

test('field ground: a pass along the edge or a headland over the line doesn\'t join', () => {
    // A 2 m wide track between them: narrower than a joining strip.
    let { ground, farmlands } = grid([[5, 5, 45, 45], [55, 5, 95, 45], [45, 20, 55, 22]], LANDS);
    let r = fgT.groundFieldAreas(ground, farmlands, 100, ['1', '2']);
    assert.deepStrictEqual(r.groups, []);
    // Field 1 worked 3 m into farmland 2 (no field 2 there): its own, whole.
    ({ ground, farmlands } = grid([[5, 5, 53, 45]], LANDS));
    r = fgT.groundFieldAreas(ground, farmlands, 100, ['1', '2']);
    assert.deepStrictEqual(r.groups, []);
    assert.ok(near(r.fields['1'].ha, 0.192), 'the bit over the line is field 1\'s');
    assert.strictEqual(r.fields['2'], undefined);
});

test('field ground: only the fields asked about; soil on others\' land is left out', () => {
    const { ground, farmlands } = grid([[5, 5, 45, 45], [55, 5, 95, 45], [45, 5, 55, 45]], LANDS);
    const r = fgT.groundFieldAreas(ground, farmlands, 100, ['1']);
    assert.deepStrictEqual(r.groups, []);
    assert.ok(r.fields['1'] && !r.fields['2']);
});

test('field ground: a big ground map is looked at in blocks without losing area', () => {
    const { ground, farmlands } = grid([[5, 5, 45, 45], [55, 5, 95, 35]], LANDS);
    const r = fgT.groundFieldAreas(ground, farmlands, 100, ['1', '2'], { maxDim: 25 });
    assert.ok(near(r.fields['1'].ha, 0.16) && near(r.fields['2'].ha, 0.12));
    assert.deepStrictEqual(r.groups, []);
});

test('field ground: joined fields are numbered like the plan writes them', () => {
    assert.strictEqual(fgT.joinedFieldNumber(['70', '69', '71']), '69-70-71');
    assert.strictEqual(fgT.joinedFieldNumber(['9', '10']), '9-10');
});

// A save with three owned fields; the ground reading (a second on a real map)
// is put in its cache: fields 2 and 3 joined.
function groundSave() {
    const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'fp-ground-'));
    const files = {
        'careerSavegame.xml': '<careerSavegame><settings><mapId>MapUS</mapId></settings></careerSavegame>',
        'farmland.xml': '<farmlands>' + [1, 2, 3].map(id => `<farmland id="${id}" farmId="1"/>`).join('') + '</farmlands>',
        'fields.xml': '<fields>' + [1, 2, 3, 4].map(id => `<field id="${id}" plannedFruit="FALLOW" fruitType="UNKNOWN" growthState="0"/>`).join('') + '</fields>',
        'densityMap_ground.gdm': 'x'
    };
    Object.entries(files).forEach(([n, text]) => fs.writeFileSync(path.join(dir, n), text));
    const st = fs.statSync(path.join(dir, 'densityMap_ground.gdm'));
    SAVE_GROUND_CACHE = {
        stamp: [path.join(dir, 'densityMap_ground.gdm'), st.mtimeMs, st.size, '1,2,3'].join('|'),
        result: { ok: true, groups: [['2', '3']], fields: { 1: { ha: 1.5, groupHa: 1.5 }, 2: { ha: 1, groupHa: 2.25 }, 3: { ha: 1.2, groupHa: 2.25 } } }
    };
    return path.join(dir, 'careerSavegame.xml');
}

test('field ground: fields from game without Precision Farming get the soil\'s area; joined ones come as one row', async () => {
    const farm = await freshFarm();
    farm.fields = [];
    farm.saveGamePath = groundSave();
    farm.gameFarmConfirmed = true;
    saveFarmData(farm);
    const done = loadFieldsFromGame();
    await FT.waitFor(FT.dialogOpen, 'the summary');
    assert.ok(document.getElementById('app-dialog-body').textContent.includes(t('loadFieldsJoined').replace('{list}', '2-3')));
    assert.ok(document.getElementById('app-dialog-body').textContent.includes(t('loadFieldsGroundArea')));
    await FT.answerDialog('confirm');
    await done;
    const rows = getCurrentFarm().fields.map(f => [f.number, f.area, f.areaSource]);
    assert.deepStrictEqual(rows.sort(), [['1', '1.50', 'game'], ['2-3', '2.25', 'game']]);
    SAVE_GROUND_CACHE = null;
});

test('field ground: fields joined in the game but apart in the plan — joined on a yes, else not asked again', async () => {
    const farm = await freshFarm();
    farm.saveGamePath = groundSave();
    farm.gameFarmConfirmed = true;
    farm.fields = [
        { id: 'a', number: '2', area: '1.00', crop: 'Wheat', state: 'To Plant' },
        { id: 'b', number: '3', area: '1.20', crop: 'Barley', state: 'To Plant' },
        { id: 'c', number: '1', area: '1.50', crop: 'Canola', state: 'To Plant' }
    ];
    saveFarmData(farm);
    // No: kept apart, and not asked the next time.
    let done = loadFieldsFromGame();
    await FT.answerDialog('confirm');   // the summary
    await FT.waitFor(FT.dialogOpen, 'the join question');
    assert.ok(document.getElementById('app-dialog-body').textContent.includes('2 + 3 · 2.25 ha'));
    await FT.answerDialog('cancel');
    await done;
    await FT.wait(50);
    assert.deepStrictEqual(getCurrentFarm().joinedFieldsKept, ['2-3']);
    assert.strictEqual(getCurrentFarm().fields.length, 3);
    done = loadFieldsFromGame();
    await FT.answerDialog('confirm');
    await done;
    await FT.wait(100);
    assert.strictEqual(FT.dialogOpen(), false, 'not asked again: ' + document.getElementById('app-dialog-title').textContent);
    // Yes: one row with the plan of the bigger field and the area of both.
    const again = getCurrentFarm();
    delete again.joinedFieldsKept;
    saveFarmData(again);
    done = loadFieldsFromGame();
    await FT.answerDialog('confirm');
    await FT.waitFor(FT.dialogOpen, 'the join question');
    await FT.answerDialog('confirm');
    await done;
    await FT.wait(50);
    const rows = getCurrentFarm().fields.map(f => [f.number, f.area, f.crop]).sort();
    assert.deepStrictEqual(rows, [['1', '1.50', 'Canola'], ['2-3', '2.25', 'Barley']]);
    SAVE_GROUND_CACHE = null;
});

test('field ground: a field split between crops, or already joined differently, isn\'t offered for joining', () => {
    const farm = { fields: [{ number: '2', area: '0.5' }, { number: '2', area: '0.5' }, { number: '3', area: '1' }] };
    assert.deepStrictEqual(fieldsToJoin(farm, [['2', '3']], () => 2), []);
    farm.fields = [{ number: '1-2', area: '2' }, { number: '3', area: '1' }];
    assert.deepStrictEqual(fieldsToJoin(farm, [['2', '3']], () => 2), []);
    farm.fields = [{ number: '2', area: '1' }, { number: '3', area: '1' }];
    assert.strictEqual(fieldsToJoin(farm, [['2', '3']], () => 2).length, 1);
});
