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

// A save in the game's own folder (where the new farm window and the farm
// settings look), its file dated `ahead` ms from now.
function gameFolderSave(slot, name, ahead) {
    const dir = path.join(LOCAL_GAME_DIR, 'savegame' + slot);
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'careerSavegame.xml');
    fs.writeFileSync(file, saveXml(name, 'Elmcreek'));
    const when = new Date(Date.now() + ahead);
    fs.utimesSync(file, when, when);
    return file;
}

test('onboarding: a new farm starts linked to the newest save no farm uses, and keeps what was typed', async () => {
    const farm = await freshFarm();
    const used = gameFolderSave(48, 'Taken', 120000);
    const free = gameFolderSave(47, 'Newest free', 60000);
    farm.saveGamePath = used;
    saveFarmData(farm, { undo: false });
    const name = document.getElementById('new-farm-name');
    const map = document.getElementById('new-farm-map');
    try {
        document.querySelector('.add-farm-btn').click();
        assert.strictEqual(newFarmSavePath, free, 'the newest save no farm uses is picked');
        assert.strictEqual(name.value, 'Newest free');
        assert.strictEqual(map.value, 'Elmcreek');
        const choices = () => [...document.querySelectorAll('#new-farm-saves .save-choice')];
        assert.ok(choices().find(b => b.dataset.path === free).classList.contains('is-selected'));
        const none = choices()[choices().length - 1];
        assert.strictEqual(none.dataset.path, '', 'planning without a save is the last choice');

        none.click();
        assert.strictEqual(newFarmSavePath, '');
        assert.strictEqual(name.value, '', 'the name the save filled in goes with it');
        assert.strictEqual(map.value, '');

        name.value = 'My own name';
        choices().find(b => b.dataset.path === free).click();
        assert.strictEqual(name.value, 'My own name', 'a typed name stays');
        assert.strictEqual(map.value, 'Elmcreek');
    } finally {
        document.getElementById('cancel-btn').click();
        const now = getCurrentFarm();
        delete now.saveGamePath;
        saveFarmData(now, { undo: false });
        [47, 48].forEach(n => fs.rmSync(path.join(LOCAL_GAME_DIR, 'savegame' + n), { recursive: true, force: true }));
    }
    assert.strictEqual(name.value, '', 'Cancel empties the window');
});

test('onboarding: farm settings list the game\'s saves and mark the linked one', async () => {
    const farm = await freshFarm();
    const file = gameFolderSave(49, 'Listed', 0);
    try {
        document.getElementById('settings-btn').click();
        const tile = [...document.querySelectorAll('#settings-save-choices .save-choice')].find(b => b.dataset.path === file);
        assert.ok(tile, 'the save is on the list');
        assert.ok(!tile.classList.contains('is-selected'), 'a farm without a save marks none');
        const input = document.getElementById('game-save-path');
        input.value = file;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        assert.ok(tile.classList.contains('is-selected'), 'its path in the box marks it');
        assert.strictEqual(tile.getAttribute('aria-pressed'), 'true');
        input.value = farm.saveGamePath || '';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        assert.ok(!tile.classList.contains('is-selected'));
    } finally {
        closeModal(document.getElementById('settings-modal'));
        fs.rmSync(path.join(LOCAL_GAME_DIR, 'savegame49'), { recursive: true, force: true });
    }
});

test('onboarding: a farm without a save offers to link one in the header and in empty panels', async () => {
    const id = 'onboarding-' + Date.now();
    fs.mkdirSync(path.join(appDataDir, id), { recursive: true });
    saveFarmData({ id, name: 'Nothing linked', mapName: '', folderName: id, lastEdited: new Date().toISOString(), balance: 0, currentSeason: 1, yearNumber: 1, fields: [], fieldSizes: {} });
    try {
        openPlanner(id);
        await wait(1100);
        assert.ok(document.querySelector('#planner-save-status [data-empty-action="settings"]'), 'the header links a save');
        for (const view of SAVE_FED_VIEWS) {
            showPlannerView(view);
            assert.ok(document.querySelector('#hub-panel-body > .save-cta [data-empty-action="settings"]'), view + ' links a save');
        }
        showPlannerView('plan');

        const farm = getCurrentFarm();
        farm.saveGamePath = writeSave('FarmingSimulator2025/savegame6', saveXml('Linked', 'Elmcreek'));
        saveFarmData(farm, { undo: false });
        refreshPlannerHeader(getCurrentFarm());
        const status = document.getElementById('planner-save-status');
        assert.ok(!status.querySelector('button'), 'with a save: no link');
        assert.ok(status.textContent.startsWith(t('headerSaveTime').split('{time}')[0]), 'with a save: when the game wrote it');
    } finally {
        await freshFarm();
        fs.rmSync(path.join(appDataDir, id), { recursive: true, force: true });
        renderFarmList(getAllFarms());
    }
});

test('onboarding: a click anywhere on a field\'s row opens the field', async () => {
    await freshFarm();
    renderSeasonView();
    const open = document.querySelector('#fields-body tr .field-open');
    assert.ok(open, 'the plan has a field');
    const cell = [...open.closest('tr').cells].find(td => !td.querySelector('button, input, select, a, label') && td.textContent.trim());
    assert.ok(cell, 'a plain cell to click');
    cell.click();
    const modal = document.getElementById('field-modal');
    assert.notStrictEqual(getComputedStyle(modal).display, 'none', 'the field window is open');
    document.getElementById('field-modal-close').click();
    await wait(60);
});

test('onboarding: the first start offers the tour or starting alone', async () => {
    const was = getSetting(CONFIG_KEY_TUTORIAL_DONE);
    try {
        setSetting(CONFIG_KEY_TUTORIAL_DONE, '0');
        const alone = showFirstStartWelcome();
        await waitFor(dialogOpen, 'the welcome');
        assert.strictEqual(document.getElementById('app-dialog-title').textContent, t('welcomeTitle'));
        assert.strictEqual(document.querySelectorAll('#app-dialog-html .welcome-steps li').length, 3);
        document.getElementById('app-dialog-cancel').click();
        assert.strictEqual(await alone, false);
        assert.strictEqual(getSetting(CONFIG_KEY_TUTORIAL_DONE), '1', 'starting alone counts the tutorial as seen');

        setSetting(CONFIG_KEY_TUTORIAL_DONE, '0');
        const tour = showFirstStartWelcome();
        await waitFor(dialogOpen, 'the welcome');
        document.getElementById('app-dialog-confirm').click();
        assert.strictEqual(await tour, true);
        assert.strictEqual(getSetting(CONFIG_KEY_TUTORIAL_DONE), '0', 'the tour marks it when it ends');
    } finally {
        setSetting(CONFIG_KEY_TUTORIAL_DONE, was || '1');
    }
});
