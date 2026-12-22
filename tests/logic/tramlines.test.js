// Tramline editor: what shows where the brush is.

test('tramlines: a brush too big for a cursor is drawn as a ring over the map', () => {
    const ring = document.getElementById('tl-brush-ring');
    const before = tlMouse;
    try {
        tlMouse = [100, 80];
        tlUpdateBrushRing(TL_CURSOR_MAX + 80, true);
        assert.strictEqual(ring.hidden, false);
        assert.deepStrictEqual([ring.style.width, ring.style.left, ring.style.top], [`${TL_CURSOR_MAX + 80}px`, '100px', '80px']);
        assert.ok(ring.classList.contains('is-erase'));
        tlUpdateBrushRing(40, false);
        assert.strictEqual(ring.hidden, true, 'a small brush is the cursor itself');
        tlMouse = null;
        tlUpdateBrushRing(TL_CURSOR_MAX + 80, false);
        assert.strictEqual(ring.hidden, true, 'no ring with the mouse off the map');
    } finally {
        tlMouse = before;
        tlUpdateBrushRing(0, false);
    }
});

// Outlines of the fields from the soil: a grid of labels, one string per row.
const tlGrid = rows => {
    const dim = rows.length, labels = new Uint16Array(dim * dim);
    rows.forEach((r, y) => [...r].forEach((c, x) => { labels[y * dim + x] = +c; }));
    return [labels, dim];
};
const tlOutlines = (rows, cell = 1) => tlCore.traceLabelOutlines(...tlGrid(rows), cell);

test('tramlines: a rectangle field has a four-point outline, in map pixels', () => {
    assert.deepStrictEqual(tlOutlines(['0000', '0110', '0110', '0000'], 2).get(1), [[[2, 2], [6, 2], [6, 6], [2, 6]]]);
});

test('tramlines: an L-shaped field keeps its inner corner', () => {
    const rows = ['11111100', '11111100', '11111100', '11100000', '11100000', '11100000', '00000000', '00000000'];
    assert.deepStrictEqual(tlOutlines(rows).get(1), [[[0, 0], [6, 0], [6, 3], [3, 3], [3, 6], [0, 6]]]);
});

test('tramlines: a field with a hole has two rings, neighbours have their own', () => {
    const holed = tlOutlines(['1111', '1001', '1001', '1111']).get(1);
    assert.strictEqual(holed.length, 2);
    const two = tlOutlines(['1122', '1122', '0000', '0000']);
    assert.deepStrictEqual([two.get(1), two.get(2)], [[[[0, 0], [2, 0], [2, 2], [0, 2]]], [[[2, 0], [4, 0], [4, 2], [2, 2]]]]);
});

test('tramlines: a slanted staircase edge becomes a straight line', () => {
    const rows = [];
    for (let y = 0; y < 40; y++) rows.push(Array.from({ length: 40 }, (_, x) => (x > y / 2 ? '1' : '0')).join(''));
    const rings = tlOutlines(rows).get(1);
    assert.strictEqual(rings.length, 1);
    assert.ok(rings[0].length <= 5, `${rings[0].length} points`);
});

test('tramlines: fields are picked by their outline, there is no "Fields from the map" any more', () => {
    const html = tlCutHtml({ dir: 'x', name: 'x', title: 'x' });
    assert.ok(!html.includes('tl-detect-map'));
    assert.ok(html.includes('tl-detect-ground'));
});

// The editor's Save: says it saved, and says why when it couldn't.
test('tramlines: the editor confirms a save and explains a failed one', async () => {
    const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'fp-tledit-'));
    const keep = { editor: tl.editor, entries: tl.entries, save: tlCurrentSave, refresh: tlRefreshLibrary, notice: showNotice, zoom: tlZoomTo };
    const notices = [];
    try {
        const file = path.join(tmp, 'set.json');
        const entry = { name: 'set', file, mapSize: 4096, x: 100, y: 100, w: 4, h: 4 };
        const editor = (f) => {
            const rgba = new Uint8ClampedArray(8 * 8 * 4);
            rgba[(3 * 8 + 3) * 4 + 3] = 255;
            return { name: 'set', entry: { ...entry, file: f }, x: 96, y: 96, w: 8, h: 8, rgba, undo: [], mode: 'paint', dirty: true, canvas: null };
        };
        tlCurrentSave = () => ({ dir: tmp, name: 'savegame1', title: 'Test' });
        tlRefreshLibrary = () => { tl.entries = [{ ...entry }]; };
        tlZoomTo = () => {};
        showNotice = async (title, body) => { notices.push(body); };
        tl.editor = editor(file);
        assert.strictEqual(await tlEditorSave(), true);
        assert.ok(fs.existsSync(file) && fs.existsSync(path.join(tmp, 'set.png')), 'both files written');
        assert.ok(!fs.existsSync(file + '.tmp'), 'no temporary file left');
        assert.strictEqual(JSON.parse(fs.readFileSync(file, 'utf-8')).px, 1);
        assert.ok(tl.editor.savedNote && !tl.editor.dirty);
        assert.ok(tlEditorHtml(tlCurrentSave()).includes('tl-saved'), 'the panel says it saved');
        assert.strictEqual(notices.length, 0);
        // A folder that isn't there: a notice with the reason, nothing claimed saved.
        // The app logs the failure: expected here, so it stays out of the run's console.
        tl.editor = editor(path.join(tmp, 'gone', 'set.json'));
        const logged = [];
        const consoleError = console.error;
        console.error = (...args) => { logged.push(args.join(' ')); };
        try {
            assert.strictEqual(await tlEditorSave(), false);
        } finally {
            console.error = consoleError;
        }
        assert.ok(logged.some(l => /save failed/.test(l)), 'the failure is logged');
        assert.strictEqual(notices.length, 1);
        assert.ok(/ENOENT/.test(notices[0]));
        assert.ok(tl.editor.dirty && !tl.editor.savedNote, 'still unsaved');
    } finally {
        tl.editor = keep.editor; tl.entries = keep.entries;
        tlCurrentSave = keep.save; tlRefreshLibrary = keep.refresh; showNotice = keep.notice; tlZoomTo = keep.zoom;
        fs.rmSync(tmp, { recursive: true, force: true });
    }
});

// The editor's area selection: move, copy and paste, also past the set's edge.
test('tramlines: the editor moves, copies and pastes a selected area', async () => {
    const keep = { editor: tl.editor, clip: tlClip, notice: showNotice };
    const notices = [];
    const at = (ed, x, y) => ed.rgba[(y * ed.w + x) * 4 + 3];
    const make = () => {
        const rgba = new Uint8ClampedArray(8 * 8 * 4);
        rgba.set([7, 0, 0, 255], (3 * 8 + 3) * 4);
        return { name: 'set', entry: { name: 'set', mapSize: 4096, x: 100, y: 100, w: 4, h: 4 }, x: 96, y: 96, w: 8, h: 8, rgba, undo: [], mode: 'paint', dirty: false, canvas: null };
    };
    try {
        showNotice = async (title, body) => { notices.push(body); };
        const ed = tl.editor = make();
        tlEditorMode('select');
        ed.sel = tlEditorRect(4, 4, 2, 2);
        assert.deepStrictEqual(ed.sel, { x0: 2, y0: 2, x1: 5, y1: 5 }, 'either corner first, whole pixels');
        assert.ok(tlSelectHtml(ed).includes('data-op="copy"'));

        // Move: lifted, carried two pixels right, placed — one undo step brings it back.
        tlEditorLift();
        assert.strictEqual(at(ed, 3, 3), 0, 'its old place is cleared while it floats');
        ed.float.x += 2;
        assert.ok(tlEditorDrop());
        assert.deepStrictEqual([at(ed, 3, 3), at(ed, 5, 3), ed.rgba[(3 * 8 + 5) * 4]], [0, 255, 7], 'moved with its value');
        assert.deepStrictEqual(ed.sel, { x0: 4, y0: 2, x1: 7, y1: 5 }, 'the selection follows it');
        tlEditorUndo();
        assert.deepStrictEqual([at(ed, 3, 3), at(ed, 5, 3)], [255, 0]);

        // Esc puts a lifted area back where it was, unsaved state as before.
        ed.dirty = false;
        ed.sel = tlEditorRect(2, 2, 4, 4);
        tlEditorLift();
        ed.float.x += 3;
        assert.ok(tlEditorKey({ key: 'Escape', ctrlKey: false, metaKey: false, altKey: false }));
        assert.deepStrictEqual([at(ed, 3, 3), ed.dirty, !!ed.float], [255, false, false]);

        // Copy, then paste past the set's left edge: the set grows, the map stays put.
        assert.ok(tlEditorCopy());
        assert.deepStrictEqual([tlClip.w, tlClip.h], [3, 3]);
        assert.ok(tlEditorPaste());
        assert.ok(ed.float && ed.dirty);
        ed.float.x = -10; ed.float.y = 2;
        tlEditorDrop();
        assert.deepStrictEqual([ed.x, ed.w], [86, 18]);
        assert.strictEqual(at(ed, 1, 3), 255, 'the pasted pixel, at map x 87');
        assert.strictEqual(at(ed, 13, 3), 255, 'the old one kept its place on the map (x 99)');
        tlEditorUndo();
        assert.deepStrictEqual([at(ed, 1, 3), at(ed, 13, 3)], [0, 255], 'undo still knows its pixels after the growth');

        // Cut and Delete; Ctrl+A picks what's drawn.
        assert.ok(tlEditorSelectAll());
        assert.deepStrictEqual(ed.sel, { x0: 13, y0: 3, x1: 14, y1: 4 });
        assert.ok(tlEditorCut());
        assert.strictEqual(at(ed, 13, 3), 0);
        assert.deepStrictEqual([tlClip.w, tlClip.h], [1, 1]);

        // Into tramlines of another map size: refused, with the reason.
        tl.editor = make();
        tl.editor.entry.mapSize = 2048;
        assert.strictEqual(tlEditorPaste(), false);
        assert.strictEqual(notices.length, 1);
        assert.strictEqual(tl.editor.float, undefined);
    } finally {
        tl.editor = keep.editor; tlClip = keep.clip; showNotice = keep.notice;
    }
});

// The field window's Paste tramlines: the Paste tab on the farm's save, zoomed to the field.
test('tramlines: Paste tramlines from the field window ticks the sets lying on the field', async () => {
    const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'fp-tlfield-'));
    const keep = { open: tlOpen, zoom: tlZoomTo, notice: showNotice, saveDir: tl.saveDir, loaded: tl.loaded, entries: tl.entries, tab: tl.tab, sel: new Set(tl.pasteSel) };
    const notices = [], zooms = [];
    try {
        showNotice = async (title, body) => { notices.push(body); };
        assert.strictEqual(await tlOpenForField(path.join(tmp, 'none'), null, 0), false);
        assert.deepStrictEqual(notices, [t('tlFieldNoSave')], 'no save with a crop map: says so');

        fs.writeFileSync(path.join(tmp, 'densityMap_fruits.gdm'), '');
        tlOpen = async () => {
            tl.loaded = { saveDir: tl.saveDir, dim: 4096 };
            tl.entries = [
                { name: 'on the field', mapSize: 4096, x: 2100, y: 2100, w: 50, h: 50 },
                { name: 'elsewhere', mapSize: 4096, x: 100, y: 100, w: 50, h: 50 },
                { name: 'other map', mapSize: 8192, x: 2100, y: 2100, w: 50, h: 50 }
            ];
        };
        tlZoomTo = r => { zooms.push(r); };
        // World 2048 m across, the field at 50..100 m east and south of the middle: pixels 2148..2248.
        assert.strictEqual(await tlOpenForField(tmp, { x0: 50, z0: 50, x1: 100, z1: 100 }, 2048), true);
        assert.strictEqual(tl.tab, 'paste');
        assert.strictEqual(tl.saveDir, tmp);
        assert.deepStrictEqual([...tl.pasteSel], ['on the field']);
        assert.deepStrictEqual(zooms, [[2148, 2148, 2248, 2248]]);
    } finally {
        tlOpen = keep.open; tlZoomTo = keep.zoom; showNotice = keep.notice;
        tl.saveDir = keep.saveDir; tl.loaded = keep.loaded; tl.entries = keep.entries; tl.tab = keep.tab; tl.pasteSel = keep.sel;
        fs.rmSync(tmp, { recursive: true, force: true });
    }
});
