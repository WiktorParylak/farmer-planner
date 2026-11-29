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
