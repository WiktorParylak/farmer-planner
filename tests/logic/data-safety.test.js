// Farm files: written whole, a damaged one is never written over, the player is told.
const farmJson = farm => path.join(appDataDir, farm.folderName, 'data.json');

test('data safety: a damaged data.json loads the last good copy and keeps the damaged one', async () => {
    const farm = await freshFarm();
    farm.mapName = 'First';
    saveFarmData(farm);
    farm.mapName = 'Second';
    saveFarmData(farm);
    const file = farmJson(farm);
    assert.ok(fs.existsSync(file + '.bak'), 'the version before the save is kept');
    assert.ok(!fs.existsSync(file + '.tmp'), 'no temp file left behind');
    fs.writeFileSync(file, '{"id": "' + farm.id + '", "fields": [');   // cut off mid-write
    const back = getAllFarms().find(f => f.id === farm.id);
    assert.ok(back, 'the farm is still on the list');
    assert.strictEqual(back.mapName, 'First', 'from the last good copy');
    const kept = fs.readdirSync(path.dirname(file)).filter(n => /^data\.broken-\d+\.json$/.test(n));
    assert.strictEqual(kept.length, 1, 'the damaged file is kept');
    const text = await answerDialog();
    assert.ok(text.includes(farm.name) && text.includes(kept[0]), text);
});

test('data safety: a damaged farm without a copy is left alone and reported', async () => {
    const farm = await freshFarm();
    const file = farmJson(farm);
    fs.rmSync(file + '.bak', { force: true });
    fs.writeFileSync(file, '');
    assert.ok(!getAllFarms().some(f => f.id === farm.id), 'not on the list');
    assert.ok(fs.readdirSync(path.dirname(file)).some(n => /^data\.broken-\d+\.json$/.test(n)), 'nothing deleted');
    const text = await answerDialog();
    assert.ok(text.includes(farm.folderName), text);
    currentFarmId = null;
});

test('data safety: damaged notes are kept aside instead of being written over', async () => {
    const farm = await freshFarm();
    const file = notesPath(farm);
    fs.writeFileSync(file, '[{"id": "n1", "text": "Buy se');
    assert.deepStrictEqual(loadNotes(farm), []);
    saveNotes(farm, [{ id: 'n2', text: 'New note', months: [], fields: [] }]);
    const kept = fs.readdirSync(path.dirname(file)).filter(n => /^notes\.broken-\d+\.json$/.test(n));
    assert.strictEqual(kept.length, 1);
    assert.ok(fs.readFileSync(path.join(path.dirname(file), kept[0]), 'utf-8').includes('Buy se'), 'the old notes are still there');
    const text = await answerDialog();
    assert.ok(text.includes(kept[0]), text);
});

test('backup: a farm\'s multiplayer ties stay out of a backup and an import', async () => {
    const farm = await freshFarm();
    const tied = { ...farm, shareDir: 'C:\share', mpMemberId: 'abc', mpOwnSavePath: 'C:\own\careerSavegame.xml', ftp: { host: 'x' }, room: { room: 'K7M' }, saveSource: 'shared', saveGamePath: 'C:\share\save\careerSavegame.xml' };
    const out = farmForBackup(tied);
    ['shareDir', 'mpMemberId', 'mpOwnSavePath', 'ftp', 'room', 'saveSource', 'saveGamePath'].forEach(k => assert.ok(!(k in out), k));
    assert.strictEqual(out.name, farm.name);
    const local = farmForBackup({ ...farm, saveSource: 'local', saveGamePath: 'C:\game\careerSavegame.xml' });
    assert.strictEqual(local.saveGamePath, 'C:\game\careerSavegame.xml', 'a save of this computer stays');
});

test('backup: a file that is not a farm is refused', () => {
    assert.ok(backupFarmLooksRight({ name: 'A', fields: [] }));
    assert.ok(!backupFarmLooksRight({ name: 'A', fields: 'oops' }));
    assert.ok(!backupFarmLooksRight({ name: 'A', fields: [null] }));
    assert.ok(!backupFarmLooksRight([]));
    assert.ok(!backupFarmLooksRight({ name: 5 }));
});
