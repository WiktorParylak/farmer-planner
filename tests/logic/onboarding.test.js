// First steps: picking a save, adding a farm, a farm with no fields yet.
const saveXml = (name, map) => `<?xml version="1.0" encoding="utf-8"?>\n<careerSavegame revision="2">\n<settings><savegameName>${name}</savegameName><mapTitle>${map}</mapTitle><saveDate>2026-12-01</saveDate></settings>\n<statistics><money>125000</money></statistics>\n</careerSavegame>\n`;

function writeSave(folder, text) {
    const dir = path.join(appDataDir, 'test-saves', folder);
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'careerSavegame.xml');
    fs.writeFileSync(file, text);
    return file;
}

test('onboarding: only a save of this game is taken as a save', async () => {
    const good = writeSave('FarmingSimulator2025/savegame1', saveXml('Riverbend', 'Riverbend Springs'));
    const check = checkCareerSavegame(good);
    assert.ok(check.ok);
    assert.strictEqual(check.name, 'Riverbend');
    assert.strictEqual(check.map, 'Riverbend Springs');
    assert.strictEqual(check.money, 125000);
    assert.strictEqual(checkCareerSavegame(path.join(appDataDir, 'test-saves', 'none.xml')).reason, 'missing');
    assert.strictEqual(checkCareerSavegame(writeSave('notes', '<notes/>')).reason, 'notSave');
    assert.strictEqual(checkCareerSavegame(writeSave('FarmingSimulator2022/savegame3', saveXml('Old', 'Elmcreek'))).reason, 'otherGame');
});

test('onboarding: a path that is not a save is not kept for the farm', async () => {
    const farm = await freshFarm();
    const before = farm.saveGamePath;
    const input = document.getElementById('game-save-path');
    input.value = writeSave('notes2', '<notes/>');
    checkSavePathInput();
    applyFarmSettings(input);
    assert.strictEqual(getCurrentFarm().saveGamePath, before, 'the farm keeps its save');
    assert.ok(document.getElementById('save-path-check').classList.contains('is-bad'));
});

test('onboarding: a farm with no fields shows what to do next', async () => {
    const farm = await freshFarm();
    farm.fields = [];
    delete farm.saveGamePath;
    saveFarmData(farm);
    renderSeasonView();
    const empty = document.querySelector('#fields-body .fields-empty-state');
    assert.ok(empty, 'the empty state is in the table');
    assert.ok(empty.querySelector('[data-empty-action="settings"]'), 'without a save: link one');
    assert.ok(empty.querySelector('[data-empty-action="edit"]'), 'or add fields by hand');

    const withSave = getCurrentFarm();
    withSave.saveGamePath = writeSave('FarmingSimulator2025/savegame4', saveXml('Empty', 'Elmcreek'));
    saveFarmData(withSave);
    renderSeasonView();
    assert.ok(document.querySelector('#fields-body [data-empty-action="load"]'), 'with a save: load its fields');
    delete withSave.saveGamePath;
    saveFarmData(withSave);
});

test('onboarding: a new farm needs a name that is not taken', async () => {
    const farm = await freshFarm();
    const count = getAllFarms().length;
    const name = document.getElementById('new-farm-name');
    const map = document.getElementById('new-farm-map');
    const error = document.getElementById('new-farm-name-error');
    name.value = '   ';
    map.value = '';
    document.getElementById('confirm-btn').click();
    assert.strictEqual(getAllFarms().length, count, 'no farm without a name');
    assert.ok(!error.hidden && error.textContent === t('newFarmNameMissing'));

    name.value = farm.name;
    map.value = farm.mapName || '';
    document.getElementById('confirm-btn').click();
    assert.strictEqual(getAllFarms().length, count, 'no second farm with the same name on the same map');
    assert.strictEqual(error.textContent, t('newFarmNameTaken'));
    name.dispatchEvent(new Event('input', { bubbles: true }));
    assert.ok(error.hidden, 'typing clears the message');
    name.value = '';
    map.value = '';
    openPlanner(farm.id);
});

test('onboarding: a damaged settings.json is kept aside', async () => {
    const { createSettings } = require('./settings');
    const dir = path.join(appDataDir, 'test-settings');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'settings.json'), '{"farmer_planner_lang": "pl", ');
    const settings = createSettings(dir, null);
    assert.strictEqual(settings.get('farmer_planner_lang'), null, 'starts from defaults');
    assert.ok(fs.readdirSync(dir).some(n => /^settings\.broken-\d+\.json$/.test(n)), 'the damaged file is kept');
});
