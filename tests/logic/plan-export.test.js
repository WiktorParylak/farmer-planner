// The plan as a CSV file, and taking a new season back from the plan itself.
const parseCsvLine = (line, sep) => {
    const out = [];
    let cur = '', quoted = false;
    for (let i = 0; i < line.length; i++) {
        const c = line[i];
        if (quoted) {
            if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; }
            else if (c === '"') quoted = false;
            else cur += c;
        } else if (c === '"') quoted = true;
        else if (c === sep) { out.push(cur); cur = ''; }
        else cur += c;
    }
    out.push(cur);
    return out;
};

test('csv: the plan has one row per field, in the language\'s own format', async () => {
    const farm = await freshFarm();
    const was = currentLang;
    try {
        currentLang = 'en';
        const en = fieldsCsv(farm, farm.currentSeason);
        assert.ok(en.startsWith('﻿'), 'a BOM keeps the letters right in Excel');
        const enLines = en.slice(1).split('\r\n').filter(Boolean);
        assert.strictEqual(enLines.length, farm.fields.length + 1, 'a header and a row per field');
        const head = parseCsvLine(enLines[0], ',');
        assert.strictEqual(head[0], t('thFieldNo'));
        assert.strictEqual(head[2], t('thFieldHa'));
        const first = farm.fields.find(f => f.crop && f.sowingMonth && parseFloat(f.area));
        const row = enLines.slice(1).map(l => parseCsvLine(l, ',')).find(r => r[0] === String(first.number).trim() && r[3] === translateCropName(first.crop));
        assert.ok(row, 'the field is in the file');
        assert.strictEqual(row[2], parseFloat(first.area).toFixed(2), 'English: a decimal point');

        currentLang = 'pl';
        const pl = fieldsCsv(farm, farm.currentSeason).slice(1).split('\r\n').filter(Boolean);
        assert.strictEqual(parseCsvLine(pl[0], ';')[0], t('thFieldNo'));
        const plRow = pl.slice(1).map(l => parseCsvLine(l, ';')).find(r => r[0] === String(first.number).trim() && r[3] === translateCropName(first.crop));
        assert.strictEqual(plRow[2], parseFloat(first.area).toFixed(2).replace('.', ','), 'Polish: ; and a decimal comma');
        assert.strictEqual(plRow[4], translateMonth(first.sowingMonth));
    } finally {
        currentLang = was;
    }
});

test('csv: a field name that looks like a formula or has a separator stays text', async () => {
    const farm = await freshFarm();
    const was = currentLang;
    const number = String(farm.fields[0].number).trim();
    try {
        currentLang = 'en';
        setFieldName(farm, number, '=HYPERLINK("x"), "big"');
        const line = fieldsCsv(farm, farm.currentSeason).slice(1).split('\r\n').find(l => l.startsWith(number + ','));
        assert.ok(line, 'the field row');
        const cells = parseCsvLine(line, ',');
        assert.strictEqual(cells[1], '\'=HYPERLINK("x"), "big"', 'a leading \' and quotes around it');
    } finally {
        setFieldName(farm, number, '');
        currentLang = was;
    }
});

test('csv: the footer button shows with fields and writes the viewed season', async () => {
    const farm = await freshFarm();
    renderSeasonView();
    const btn = document.getElementById('export-csv-btn');
    assert.ok(btn && !btn.hidden, 'the plan offers the export');
    const file = path.join(appDataDir, 'test-export', 'plan.csv');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const realInvoke = ipcRenderer.invoke;
    ipcRenderer.invoke = async (channel, ...args) => channel === 'show-save-dialog' ? { canceled: false, filePath: file } : realInvoke.call(ipcRenderer, channel, ...args);
    try {
        await exportFieldsCsv();
        assert.strictEqual(fs.readFileSync(file, 'utf-8'), fieldsCsv(farm, farm.currentSeason));
    } finally {
        ipcRenderer.invoke = realInvoke;
        fs.rmSync(path.dirname(file), { recursive: true, force: true });
    }
});

test('undo season: the window after a new season and the arrow next to New season take it back', async () => {
    const farm = await freshFarm();
    const season = farm.currentSeason;
    const before = JSON.parse(JSON.stringify(farm.fields));
    const head = document.getElementById('undo-season-header-btn');
    assert.ok(head.hidden, 'nothing to take back yet');

    // Undo straight from the window that says the season started.
    let done = runNewSeason();
    await answerDialog('confirm');
    await waitFor(dialogOpen, 'the season-started window');
    assert.ok(!document.getElementById('app-dialog-extra').hidden, 'it offers Undo');
    document.getElementById('app-dialog-extra').click();
    await answerDialog('confirm');
    await answerDialog('confirm');
    await done;
    assert.strictEqual(getCurrentFarm().currentSeason, season, 'back in the season before');
    assert.deepStrictEqual(JSON.parse(JSON.stringify(getCurrentFarm().fields)), before);
    assert.ok(head.hidden);

    // Later: the arrow next to New season.
    done = runNewSeason();
    await answerDialog('confirm');
    await answerDialog('confirm');
    await done;
    assert.strictEqual(getCurrentFarm().currentSeason, season + 1);
    assert.ok(!head.hidden, 'the arrow shows after a new season');
    assert.ok(head.getAttribute('aria-label').includes(String(season)), 'it names the season it goes back to');

    viewedSeason = season;
    renderSeasonView();
    assert.ok(head.hidden, 'not while an older season is viewed');
    viewedSeason = season + 1;
    renderSeasonView();
    assert.ok(!head.hidden);

    head.click();
    await answerDialog('confirm');
    await answerDialog('confirm');
    await waitFor(() => getCurrentFarm().currentSeason === season, 'the season taken back');
    assert.strictEqual(getCurrentFarm().currentSeason, season);
    assert.ok(head.hidden, 'gone once taken back');
});
