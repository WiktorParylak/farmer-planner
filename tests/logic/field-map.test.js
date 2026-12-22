// The plan on the game map: the map mod's picture and field outlines, the
// save's Precision Farming layers, and the view (layers, legend, a click opens
// the field).
const fmT = require('./field-map-core');

// GRLE as the game writes it: a byte, a repeat starts a run (0xFF bytes + one).
function fmGrle(side, data) {
    const out = Buffer.alloc(21).fill(0);
    out.writeUInt16LE(side / 256, 6);
    out.writeUInt16LE(side / 256, 10);
    const bytes = [];
    for (let i = 0; i < data.length;) {
        let j = i + 1;
        while (j < data.length && data[j] === data[i]) j++;
        bytes.push(data[i]);
        if (j - i >= 2) {
            bytes.push(data[i]);
            let c = j - i - 2;
            while (c >= 255) { bytes.push(255); c -= 255; }
            bytes.push(c);
        }
        i = j;
    }
    return Buffer.concat([out, Buffer.from(bytes)]);
}

// 8×8 32-bit DDS, all one colour.
function fmDds(rgb) {
    const b = Buffer.alloc(128 + 8 * 8 * 4);
    b.write('DDS ', 0, 'latin1');
    b.writeUInt32LE(124, 4); b.writeUInt32LE(8, 12); b.writeUInt32LE(8, 16);
    b.writeUInt32LE(0x41, 80); b.writeUInt32LE(32, 88);
    b.writeUInt32LE(0x00ff0000, 92); b.writeUInt32LE(0x0000ff00, 96); b.writeUInt32LE(0x000000ff, 100); b.writeUInt32LE(0xff000000, 104);
    for (let i = 0; i < 64; i++) { b[128 + i * 4] = rgb[2]; b[129 + i * 4] = rgb[1]; b[130 + i * 4] = rgb[0]; b[131 + i * 4] = 255; }
    return b;
}

// A 512 m map mod with two fields: 1 top left on farmland 1 (owned), 2 bottom
// right on farmland 2. PF: field 1 loam, sampled, pH 6.0, harvested at 100 %;
// field 2 loamy sand, not sampled, pH 5.5, no yield.
function fmMapSave(mapId = 'FS25_TestMap.TestMap') {
    const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'fp-fieldmap-'));
    const game = path.join(tmp, 'FarmingSimulator2025'), map = path.join(game, 'mods', 'FS25_TestMap');
    const put = (rel, data) => { fs.mkdirSync(path.dirname(path.join(map, rel)), { recursive: true }); fs.writeFileSync(path.join(map, rel), data); };
    put('modDesc.xml', '<modDesc><maps><map id="TestMap" configFilename="map/map.xml"/></maps></modDesc>');
    put('map/map.xml', '<map width="512" height="512" imageFilename="map/overview.png"><filename>map/map.i3d</filename></map>');
    const pts = (x0, z0, x1, z1) => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]].map(([x, z], i) => `<TransformGroup name="p${i}" translation="${x} 0 ${z}"/>`).join('');
    put('map/map.i3d', '<i3D><Files><File fileId="5" filename="data/infoLayer_farmlands.png"/></Files>'
        + '<Scene><TransformGroup name="gameplay"><TransformGroup name="fields">'
        + `<TransformGroup name="field01" translation="0 0 0"><TransformGroup name="polygonPoints">${pts(-200, -200, -60, -60)}</TransformGroup></TransformGroup>`
        + `<TransformGroup name="field02" translation="0 0 0"><TransformGroup name="polygonPoints">${pts(60, 60, 200, 200)}</TransformGroup></TransformGroup>`
        + '</TransformGroup></TransformGroup></Scene><InfoLayer name="farmlands" fileId="5" numChannels="8"/></i3D>');
    const side = 256, rgba = new Uint8Array(side * side * 4);
    for (let i = 0; i < side * side; i++) { rgba[i * 4] = (i % side) < side / 2 ? 1 : 2; rgba[i * 4 + 3] = 255; }
    put('map/data/infoLayer_farmlands.png', require('./tramlines-core').encodePngRgba(rgba, side, side));
    put('map/overview.dds', fmDds([200, 30, 30]));

    const saveDir = path.join(game, 'savegame1');
    fs.mkdirSync(saveDir, { recursive: true });
    const save = path.join(saveDir, 'careerSavegame.xml');
    fs.writeFileSync(save, `<careerSavegame><settings><mapId>${mapId}</mapId><mapTitle>Test Map</mapTitle></settings></careerSavegame>`);
    fs.writeFileSync(path.join(saveDir, 'farmland.xml'), '<farmlands><farmland id="1" farmId="1"/><farmland id="2" farmId="0"/></farmlands>');
    const soil = new Uint8Array(side * side), ph = new Uint8Array(side * side).fill(13), n = new Uint8Array(side * side).fill(21), yld = new Uint8Array(side * side);
    for (let y = 0; y < side; y++) {
        for (let x = 0; x < side; x++) {
            const i = y * side + x;
            if (x < side / 2 && y < side / 2) { soil[i] = 2 | 4; yld[i] = 21; }
            else if (x >= side / 2 && y >= side / 2) { soil[i] = 0; ph[i] = 9; }
            else soil[i] = 1;
        }
    }
    [['soilMap', soil], ['phMap', ph], ['nitrogenMap', n], ['yieldMap', yld]].forEach(([name, data]) => {
        fs.writeFileSync(path.join(saveDir, `precisionFarming_${name}.grle`), fmGrle(side, data));
    });
    return { tmp, save, cacheDir: path.join(tmp, 'cache') };
}

test('field map: the game\'s scales and values', () => {
    const scales = fmT.parsePfScales('<pHMap><pHValues><pHValue value="1" color="1 0 0"/><pHValue value="31" color="0 0 1"/></pHValues>'
        + '<levelDifferenceColor levelDifference="0" color="0 1 0"/><levelDifferenceColor levelDifference="7" color="1 0 0"/></pHMap>');
    assert.deepStrictEqual(scales.ph, [[1, '1 0 0'], [31, '0 0 1']]);
    assert.strictEqual(scales.lime.length, 2, 'lime from the pH map\'s level colours');
    assert.ok(scales.nitrogen.length > 5 && scales.yield.length > 5, 'missing blocks from the copy of PF');
    const lut = fmT.scaleLut(scales.ph);
    assert.deepStrictEqual(lut[1], [255, 0, 0]);
    assert.deepStrictEqual(lut[31], [0, 0, 255]);
    assert.ok(lut[16][0] > 0 && lut[16][2] > 0, 'blended between the stops');
    assert.strictEqual(fmT.linearToSrgb(0.5), 188, 'the game\'s linear colours shown as sRGB');
    assert.strictEqual(fmT.FIELD_MAP_VALUE.ph(1), 4.5);
    assert.strictEqual(fmT.FIELD_MAP_VALUE.ph(0), null);
    assert.strictEqual(fmT.FIELD_MAP_VALUE.nitrogen(21), 100);
    assert.strictEqual(fmT.FIELD_MAP_VALUE.yield(21), 100);
    assert.strictEqual(fmT.limeShortfall(13, 0), 0, 'pH 6.0 is loamy sand\'s optimum');
    assert.strictEqual(fmT.limeShortfall(13, 3), 1, 'silty clay wants 7.0');
});

test('field map: a map mod\'s fields, picture and the save\'s PF layers', () => {
    const { tmp, save, cacheDir } = fmMapSave();
    try {
        const m = fmT.readFieldMap(save, '1', cacheDir);
        assert.ok(m.ok, m.reason + ' ' + (m.error || ''));
        assert.strictEqual(m.mapSize, 512);
        assert.deepStrictEqual(m.fields.map(f => f.id), ['1', '2'], 'ids from the farmlands under the outlines');
        assert.strictEqual(m.shapes, 'outlines', 'no ground map in this save: the map outlines');
        assert.ok(Math.abs(m.info['1'].area - 140 * 140) < 1200, 'field 1 is 140 m across: ' + m.info['1'].area);
        assert.deepStrictEqual(m.owned, ['1']);
        assert.deepStrictEqual(Object.keys(m.layers).sort(), ['nitrogen', 'ph', 'soil', 'yield']);

        const grid = fmT.idGridAt(m, 256);
        const ph = fmT.fieldLayerStats('ph', m, grid), lime = fmT.fieldLayerStats('lime', m, grid), yld = fmT.fieldLayerStats('yield', m, grid);
        assert.strictEqual(ph['1'].avg, 6);
        assert.strictEqual(ph['2'].avg, 5.5);
        assert.strictEqual(ph['1'].sampled, 1);
        assert.strictEqual(ph['2'].sampled, 0);
        assert.strictEqual(lime['1'].avg, 0.75, 'loam wants 6.75');
        assert.strictEqual(lime['2'].avg, 0.5, 'loamy sand wants 6.0');
        assert.strictEqual(yld['1'].avg, 100);
        assert.strictEqual(yld['2'].avg, null, 'not harvested');
        assert.deepStrictEqual(fmT.fieldLayerStats('soil', m, grid)['2'].shares, [1, 0, 0, 0]);

        // In colour: the fields only, unsampled soil faint.
        const rgba = fmT.buildLayerRgba('ph', m, grid);
        const at = (wx, wz) => rgba.data[((Math.floor((wz + 256) / 2)) * 256 + Math.floor((wx + 256) / 2)) * 4 + 3];
        assert.strictEqual(at(-130, -130), 225);
        assert.strictEqual(at(130, 130), 95);
        assert.strictEqual(at(0, 0), 0, 'nothing between the fields');

        // The PDA picture: made once from the .dds next to the named .png, then from the cache.
        assert.ok(m.overview && !m.overview.ready);
        const built = fmT.buildOverview(m.overview.job);
        const png = require('./tramlines-core').decodePng(fs.readFileSync(built.png));
        assert.strictEqual(png.w, 8);
        assert.deepStrictEqual([...png.rgba.slice(0, 3)], [200, 30, 30]);
        assert.ok(fmT.readFieldMap(save, '1', cacheDir).overview.ready, 'the picture is in the cache now');
    } finally {
        fs.rmSync(tmp, { recursive: true, force: true });
    }
});

test('field map: fields drawn from the worked ground, like the PDA', () => {
    // A 16 m map on an 8² ground grid (2 m px), fields on a 4² grid: farmland 1
    // left, 2 right. Worked: an L on farmland 1, a block on 2, a pass on 3 (not kept).
    const dim = 8, values = new Uint16Array(dim * dim);
    const work = (x0, y0, x1, y1) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) values[y * dim + x] = 1; };
    work(0, 0, 2, 8); work(2, 6, 4, 8); work(4, 0, 8, 4);
    const farmlands = { w: 4, h: 4, data: new Uint16Array([1, 1, 2, 2, 1, 1, 2, 2, 1, 1, 2, 2, 1, 1, 3, 3]) };
    values[7 * dim + 7] = 1;
    const labels = fmT.groundFieldLabels({ dim, values }, farmlands, 4, new Set([1, 2]));
    assert.deepStrictEqual([...labels], [1, 0, 2, 2, 1, 0, 2, 2, 1, 0, 0, 0, 1, 1, 0, 0]);
    const fields = fmT.fieldsFromLabels(labels, 4, 16, 1);
    assert.deepStrictEqual(fields.map(f => f.id), ['1', '2']);
    assert.ok(Math.abs(fmT.ringArea(fields[0].rings[0]) - 5 * 16) <= 16, 'the L: five 4 m cells, edges smoothed by a cell at most');
    const info = fmT.fieldGridInfo({ side: 4, data: labels }, 16);
    assert.strictEqual(info['1'].area, 80);
    assert.deepStrictEqual([info['2'].x0, info['2'].z0, info['2'].x1, info['2'].z1], [0, -8, 8, 0]);
    assert.ok(labels[Math.floor((info['1'].z + 8) / 4) * 4 + Math.floor((info['1'].x + 8) / 4)] === 1, 'its number sits inside the L');
});

test('field map: the dark frame of the picture is found, like the game cuts it', () => {
    // 200² grey land, a 10 px fade on the left and top, 4 px on the right, none at the bottom.
    const n = 200, px = new Uint8ClampedArray(n * n * 4);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
        const k = Math.min(1, x / 10, y / 10, (n - 1 - x) / 4), o = (y * n + x) * 4;
        px[o] = px[o + 1] = px[o + 2] = Math.round(120 * k); px[o + 3] = 255;
    }
    const f = fmT.overviewFrame(px, n, n);
    assert.ok(f.l >= 0.04 && f.l <= 0.05, 'left ' + f.l);
    assert.ok(f.t >= 0.04 && f.t <= 0.05, 'top ' + f.t);
    assert.ok(f.r >= 0.015 && f.r <= 0.02, 'right ' + f.r);
    assert.strictEqual(f.b, 0, 'no fade at the bottom');
    // Darker land at the edge (a meadow by brighter fields) is no frame.
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const o = (y * n + x) * 4; px[o] = px[o + 1] = px[o + 2] = x < 40 ? 100 : 150; }
    assert.deepStrictEqual(fmT.overviewFrame(px, n, n), { l: 0, r: 0, t: 0, b: 0 });
});

test('field map: the crop numbers of the save get their names from the fields', () => {
    // Two fields of maize (number 11), one of canola (9) with a strip of 11; an unknown field.
    const ids = new Uint16Array([1, 1, 1, 2, 2, 3, 3, 3, 4, 4]);
    const fruits = new Uint8Array([11, 11, 0, 11, 11, 9, 9, 11, 5, 5]);
    const xml = '<fields><field id="1" fruitType="MAIZE"/><field id="2" fruitType="MAIZE"/><field id="3" plannedFruit="X" fruitType="CANOLA"/><field id="4" fruitType="UNKNOWN"/></fields>';
    assert.deepStrictEqual(fmT.fruitNamesFromFields(fruits, ids, xml), { 11: 'MAIZE', 9: 'CANOLA' });
});

test('field map: DLC maps say why there\'s no map', () => {
    const { tmp, save, cacheDir } = fmMapSave('pdlc_highlandsFishingPack.HighlandsMap');
    try {
        const m = fmT.readFieldMap(save, '1', cacheDir);
        assert.strictEqual(m.ok, false);
        assert.strictEqual(fieldMapEmptyText(m), t('fieldMapDlc'));
    } finally {
        fs.rmSync(tmp, { recursive: true, force: true });
    }
});

test('field map: the reading runs in its own process', async () => {
    const { tmp, save, cacheDir } = fmMapSave();
    try {
        const m = await fieldMapCall('read', { save, farmId: '1', cacheDir, locator: fieldMapLocatorState() });
        assert.ok(m.ok, m.reason);
        assert.strictEqual(m.fields.length, 2);
        assert.ok(m.layers.ph.data.length === 256 * 256);
        const built = await fieldMapCall('overview', { job: m.overview.job });
        assert.ok(fs.existsSync(built.png));
    } finally {
        if (fmap.worker) fmap.worker.kill();
        fs.rmSync(tmp, { recursive: true, force: true });
    }
});

test('field map: the view shows the test farm, switches layers and opens a field', async () => {
    await freshFarm();
    setSetting('fieldMapLayer', 'crop');
    showPlannerView('map');
    try {
        const box = document.getElementById('fields-map');
        assert.ok(!box.hidden && document.getElementById('fields-table-wrap').hidden);
        // Its own item in the sidebar, right above Settings; the plan's switch has no map.
        const item = document.querySelector('#planner-sidebar .sidebar-item[data-view="map"]');
        assert.ok(item.classList.contains('is-active') && !document.querySelector('#planner-sidebar .sidebar-item[data-view="plan"]').classList.contains('is-active'));
        assert.strictEqual(item.nextElementSibling.id, 'settings-btn');
        assert.ok(document.getElementById('fields-view-switch').hidden && !document.querySelector('#fields-view-switch [data-view="map"]'));
        await waitFor(() => fmap.data && fmap.data.ok && fmap.view, 'the map');
        assert.strictEqual(box.querySelectorAll('.fields-map-layer').length, 7);
        const legend = () => box.querySelector('.fields-map-legend');
        assert.ok(legend().querySelectorAll('.fields-map-key').length >= 5, 'a key per crop growing on the farm');
        assert.ok(fieldMapIsRaster('crop') && fieldMapRaster('crop'), 'the crops pixel by pixel');

        box.querySelector('.fields-map-layer[data-layer="ph"]').click();
        assert.strictEqual(getSetting('fieldMapLayer'), 'ph');
        assert.strictEqual(box.querySelector('.fields-map-layer[data-layer="ph"]').getAttribute('aria-pressed'), 'true');
        assert.ok(legend().querySelector('.fields-map-bar-gradient'), 'a colour bar');
        assert.ok(fieldMapRaster('ph'), 'the layer in colour');

        // Field 1 opens from the map.
        const canvas = fieldMapCanvas(), r = canvas.getBoundingClientRect();
        const [px, py] = fieldMapToScreen(fmap.data.info['1'].x, fmap.data.info['1'].z);
        const ev = type => new PointerEvent(type, { bubbles: true, clientX: r.left + px, clientY: r.top + py, button: 0, pointerId: 7 });
        canvas.dispatchEvent(ev('pointermove'));
        assert.ok(/pH/.test(box.querySelector('.fields-map-tip').textContent), 'the tooltip has the pH here');
        canvas.dispatchEvent(ev('pointerdown'));
        canvas.dispatchEvent(ev('pointerup'));
        assert.strictEqual(document.getElementById('field-modal').style.display, 'flex');
        assert.strictEqual(String(getCurrentFarm().fields[fieldModalIdx].number), '1');

        // The view starts on the main group of fields, not one far off.
        const saved = { data: fmap.data, plan: fmap.plan, view: fmap.view };
        const sq = (id, x, z, a) => ({ id, rings: [[[x, z], [x + a, z], [x + a, z + a], [x, z + a]]] });
        const fields = [sq('1', -950, -950, 60), sq('2', 300, 300, 200), sq('3', 520, 300, 200), sq('4', 300, 520, 200)];
        fmap.data = { ok: true, mapSize: 2048, owned: [], fields, info: fmT.fieldGridInfo({ side: 1024, data: fmT.idGridFromFields(fields, 2048, 1024) }, 2048) };
        fmap.plan = { 1: [], 2: [], 3: [], 4: [] };
        fieldMapFitView();
        const view = fmap.view;
        Object.assign(fmap, saved);
        assert.ok(view.cx > 300 && view.cx < 720 && view.cz > 300 && view.cz < 720, JSON.stringify(view));
        assert.ok(view.zoom > 2, 'zoomed in on the group');
    } finally {
        document.querySelectorAll('.modal').forEach(m => { m.style.display = 'none'; });
        setSetting('fieldMapLayer', 'crop');
        showPlannerView('plan');
    }
});

test('field map: the picture can be lined up with the fields, kept per map, and reset', async () => {
    await freshFarm();
    setSetting('fieldMapPictures', '{}');
    showPlannerView('map');
    try {
        const box = document.getElementById('fields-map');
        await waitFor(() => fmap.data && fmap.data.ok && fmap.view && fmap.img, 'the map');
        const half = fmap.data.mapSize / 2;
        const btn = box.querySelector('[data-zoom="align"]');
        assert.ok(!btn.hidden && btn.getAttribute('aria-label'), 'the button has a name');
        btn.click();
        assert.ok(fmap.picEdit, 'aligning');
        assert.strictEqual(btn.getAttribute('aria-pressed'), 'true');
        assert.ok(!box.querySelector('.fields-map-crop').hidden, 'the bar');
        assert.ok(box.querySelector('.fields-map-legend').hidden, 'no legend while aligning');

        // Drag the picture 30 screen px right, through the pointer: the fields don't open.
        const canvas = fieldMapCanvas(), r = canvas.getBoundingClientRect(), rect = fieldMapAlignRect();
        const cx = (rect.x0 + rect.x1) / 2, cy = (rect.y0 + rect.y1) / 2;
        const ev = (type, x) => new PointerEvent(type, { bubbles: true, clientX: r.left + x, clientY: r.top + cy, button: 0, pointerId: 9 });
        canvas.dispatchEvent(ev('pointerdown', cx));
        canvas.dispatchEvent(ev('pointermove', cx + 30));
        canvas.dispatchEvent(ev('pointerup', cx + 30));
        const moved = 30 / fieldMapScale();
        // Where the game draws it: twice the map across, the map in its middle half.
        assert.ok(Math.abs(fmap.picEdit.x0 - (-2 * half + moved)) < 0.01 && fmap.picEdit.z0 === -2 * half, JSON.stringify(fmap.picEdit));
        assert.ok(document.getElementById('field-modal').style.display !== 'flex', 'no field opened');
        // Shift + arrow: 10 m down; then stretch the right edge 20 px.
        canvas.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', shiftKey: true, bubbles: true }));
        assert.strictEqual(fmap.picEdit.z0, -2 * half + 10);
        const re = fieldMapAlignRect(), before = { ...fmap.picEdit };
        const ev2 = (type, x) => new PointerEvent(type, { bubbles: true, clientX: r.left + x, clientY: r.top + (re.y0 + re.y1) / 2, button: 0, pointerId: 10 });
        canvas.dispatchEvent(ev2('pointerdown', re.x1));
        canvas.dispatchEvent(ev2('pointermove', re.x1 + 20));
        canvas.dispatchEvent(ev2('pointerup', re.x1 + 20));
        assert.ok(fmap.picEdit.x1 - fmap.picEdit.x0 > 4 * half + 1, 'wider');
        assert.ok(Math.abs((fmap.picEdit.x1 - fmap.picEdit.x0) - (fmap.picEdit.z1 - fmap.picEdit.z0)) < 0.001, 'and as much taller: the proportions stay');
        // The edges share the centre: the left edge moves out as far as the right one.
        const mid = q => [(q.x0 + q.x1) / 2, (q.z0 + q.z1) / 2];
        assert.ok(Math.abs(mid(fmap.picEdit)[0] - mid(before)[0]) < 0.01 && Math.abs(mid(fmap.picEdit)[1] - mid(before)[1]) < 0.01, 'the centre stays ' + JSON.stringify([before, fmap.picEdit]));
        assert.ok(Math.abs((fmap.picEdit.x1 - fmap.picEdit.x0) - (before.x1 - before.x0) - 2 * 20 / fieldMapScale()) < 0.01, 'both edges move 20 px');
        assert.ok(/m/.test(box.querySelector('.fields-map-crop-sides').textContent));

        // Zoom out past the whole map: the view goes below 1, with room around it.
        for (let i = 0; i < 6; i++) box.querySelector('[data-zoom="out"]').click();
        assert.ok(fmap.view.zoom < 1 && fmap.view.zoom >= FIELD_MAP_MIN_ZOOM, 'zoomed out further: ' + fmap.view.zoom);

        const placed = { ...fmap.picEdit };
        box.querySelector('[data-align="save"]').click();
        assert.strictEqual(fmap.picEdit, null);
        const saved = JSON.parse(getSetting('fieldMapPictures'))[fmap.data.modName];
        ['x0', 'z0', 'x1', 'z1'].forEach(k => assert.ok(Math.abs(saved[k] - placed[k]) < 0.01, k + ' ' + JSON.stringify(saved)));
        assert.deepStrictEqual(fieldMapPicRect(), saved, 'the picture is drawn there');

        // Cancel keeps it; Reset puts the picture back on the whole map.
        btn.click();
        fieldMapAlignNudge(100, 0);
        box.querySelector('[data-align="cancel"]').click();
        assert.deepStrictEqual(fieldMapPicRect(), saved);
        btn.click();
        box.querySelector('[data-align="reset"]').click();
        assert.ok(!(fmap.data.modName in JSON.parse(getSetting('fieldMapPictures'))));
        assert.deepStrictEqual(fieldMapPicRect(), { x0: -2 * half, z0: -2 * half, x1: 2 * half, z1: 2 * half });
    } finally {
        setSetting('fieldMapPictures', '{}');
        showPlannerView('plan');
        renderSeasonView();
    }
});

test('field map: the field window shows its field in the middle, locked on it', async () => {
    await freshFarm();
    const farm = getCurrentFarm();
    const idx = farm.fields.findIndex(f => String(f.number) === '1');
    try {
        openFieldModal(idx);
        const box = document.getElementById('field-modal-map');
        const scene = fmapScenes.field;
        await waitFor(() => fmap.data && fmap.data.ok && scene.view && box.querySelector('.fields-map-canvas').clientWidth > 0, 'the field map');
        assert.deepStrictEqual(scene.focus, ['1']);
        const b = fmap.data.info['1'];
        assert.ok(Math.abs(scene.view.cx - (b.x0 + b.x1) / 2) < 1 && Math.abs(scene.view.cz - (b.z0 + b.z1) / 2) < 1, 'centred on field 1');
        assert.ok(scene.view !== fmapScenes.plan.view, 'its own view');
        assert.ok(box.querySelectorAll('.fields-map-layer').length === 7, 'the same layers');
        assert.ok(box.querySelector('[data-zoom="align"]').hidden, 'lining up the picture stays in the Map view');
        assert.ok(box.querySelector('.fields-map-values .fields-map-value'), 'the field\'s numbers under the map');
        assert.ok(box.querySelector('.fields-map-actions .field-tl-paste'), 'Paste tramlines under the map');
        // Field 2 on this map: no tooltip, a click leaves the window on field 1.
        const canvas = box.querySelector('.fields-map-canvas'), r = canvas.getBoundingClientRect();
        const [px, py] = fieldMapInScene(scene, () => fieldMapToScreen(fmap.data.info['2'].x, fmap.data.info['2'].z));
        assert.ok(px > 0 && px < r.width && py > 0 && py < r.height, 'field 2 is in view');
        assert.strictEqual(fieldMapInScene(scene, () => fieldMapHitAt(px, py)), null, 'field 2 does not answer the mouse');
        const ev = type => new PointerEvent(type, { bubbles: true, clientX: r.left + px, clientY: r.top + py, button: 0, pointerId: 11 });
        canvas.dispatchEvent(ev('pointerdown'));
        canvas.dispatchEvent(ev('pointerup'));
        assert.strictEqual(String(farm.fields[fieldModalIdx].number), '1');
        // No zooming out past the field's view, no moving off the field.
        const fitZoom = scene.view.zoom;
        fieldMapInScene(scene, () => { fieldMapZoomAt(r.width / 2, r.height / 2, 0.2); });
        assert.strictEqual(scene.view.zoom, fitZoom, 'zoomed out no further');
        fieldMapInScene(scene, () => { fmap.view.cx += 5000; fmap.view.cz -= 5000; fieldMapClampView(); });
        assert.deepStrictEqual([scene.view.cx, scene.view.cz], [b.x1, b.z0], 'the middle stays on the field');
    } finally {
        document.getElementById('field-modal-close').click();
    }
});

test('field map: without a map the field window says why', async () => {
    await freshFarm();
    const was = { key: fmap.key, data: fmap.data };
    try {
        fieldMapSetData('nosave', { ok: false, reason: 'nolink' });
        const realEnsure = fieldMapEnsureData;
        fieldMapEnsureData = () => {};
        try { openFieldModal(0); } finally { fieldMapEnsureData = realEnsure; }
        const status = document.querySelector('#field-modal-map .fields-map-status');
        assert.ok(!status.hidden && status.textContent === t('fieldMapNoSave'), status.textContent);
    } finally {
        document.getElementById('field-modal-close').click();
        fieldMapSetData(was.key, was.data);
    }
});
