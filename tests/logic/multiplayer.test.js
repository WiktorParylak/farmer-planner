// Multiplayer: the host's save and the farm's plan carried to the other players
// through a shared folder; a rented server's save fetched over FTP.

const MP_ROOT = () => path.join(appDataDir, '..', 'mp-test');

function mpFreshDir(name) {
    const dir = path.join(MP_ROOT(), name);
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    return dir;
}

// A save folder the way the game leaves it (only the files that matter here).
function mpFakeSave(dir, { day = 10, farms = [['1', 'Green Valley']] } = {}) {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'careerSavegame.xml'), `<careerSavegame><settings><savegameName>Green Valley</savegameName><mapTitle>Riverbend</mapTitle></settings><statistics><money>1000</money></statistics><day>${day}</day></careerSavegame>`);
    fs.writeFileSync(path.join(dir, 'farms.xml'), `<farms>${farms.map(([id, name]) => `<farm farmId="${id}" name="${name}" money="1000"/>`).join('')}</farms>`);
    fs.writeFileSync(path.join(dir, 'fields.xml'), '<fields/>');
    fs.writeFileSync(path.join(dir, 'precisionFarming_soilMap.grle'), Buffer.alloc(4096, 7));
}

// A farm of the planner, straight on disk: { id, ...data }.
function mpFakeFarm(id, data) {
    const dir = path.join(appDataDir, id);
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(path.join(dir, 'seasons'), { recursive: true });
    const farm = { id, folderName: id, name: 'Shared farm', lastEdited: new Date().toISOString(), currentSeason: 1, yearNumber: 1, fieldSizes: {}, fields: [], ...data };
    fs.writeFileSync(path.join(dir, 'data.json'), JSON.stringify(farm, null, 2));
    fs.writeFileSync(path.join(dir, 'seasons', 'season_1.json'), JSON.stringify({ season: 1, fields: [] }));
    return farm;
}

function mpFarm(id) {
    return getAllFarms().find(f => f.id === id);
}

function mpEdit(id, change) {
    const farm = mpFarm(id);
    change(farm);
    saveFarmData(farm);
}

function mpCleanup(...ids) {
    ids.forEach(id => fs.rmSync(path.join(appDataDir, id), { recursive: true, force: true }));
    fs.rmSync(MP_ROOT(), { recursive: true, force: true });
}

test('multiplayer: the host copies the save with a manifest, a half-synced copy waits', async () => {
    const save = path.join(mpFreshDir('host'), 'savegame3');
    mpFakeSave(save);
    const share = mpFreshDir('share');
    mpCore.createShare(share, { mapTitle: 'Riverbend', saveName: 'Green Valley', by: 'Anna' });
    try {
        const first = mpCore.copySaveToShare(save, share, { by: 'Anna' });
        assert.deepStrictEqual(first.copied.sort(), ['careerSavegame.xml', 'farms.xml', 'fields.xml', 'precisionFarming_soilMap.grle']);
        assert.ok(mpCore.checkSharedSave(share).ok);
        assert.strictEqual(mpCore.readShare(share).mapTitle, 'Riverbend');

        const again = mpCore.copySaveToShare(save, share, { by: 'Anna' });
        assert.deepStrictEqual(again.copied, [], 'nothing new, nothing copied');

        // The next save: the cloud brought the manifest, but not yet the new career file.
        const oldCareer = fs.readFileSync(path.join(share, 'save', 'careerSavegame.xml'));
        mpFakeSave(save, { day: 11 });
        mpCore.copySaveToShare(save, share, { by: 'Anna' });
        fs.writeFileSync(path.join(share, 'save', 'careerSavegame.xml'), oldCareer);
        const half = mpCore.checkSharedSave(share);
        assert.strictEqual(half.ok, false);
        assert.strictEqual(half.reason, 'incomplete');
        assert.strictEqual(half.file, 'careerSavegame.xml');

        // A manifest someone tampered with can't make the app touch files outside the share.
        const outside = path.join(MP_ROOT(), 'outside.txt');
        fs.writeFileSync(outside, 'keep');
        const bad = JSON.parse(fs.readFileSync(path.join(share, 'save', 'manifest.json'), 'utf-8'));
        bad.files['../../outside.txt'] = { size: 4, sha1: 'x' };
        fs.writeFileSync(path.join(share, 'save', 'manifest.json'), JSON.stringify(bad));
        mpCore.copySaveToShare(save, share, { by: 'Anna' });
        assert.strictEqual(fs.readFileSync(outside, 'utf-8'), 'keep');

        fs.rmSync(path.join(share, 'save', 'manifest.json'));
        assert.strictEqual(mpCore.checkSharedSave(share).reason, 'nomanifest');
    } finally {
        mpCleanup();
    }
});

test('multiplayer: a copy of a save uses this computer\'s game folder and has no live data', async () => {
    const share = mpFreshDir('share');
    const savePath = mpCore.sharedSavePath(share);
    assert.strictEqual(gameDirForSave(savePath), LOCAL_GAME_DIR, 'mods come from the player\'s own game folder');
    assert.strictEqual(liveLinkDir({ saveGamePath: savePath }), null);
    // A save in a game folder keeps its own.
    const gameDir = mpFreshDir('game');
    fs.writeFileSync(path.join(gameDir, 'gameSettings.xml'), '<gameSettings/>');
    const real = path.join(gameDir, 'savegame2', 'careerSavegame.xml');
    assert.strictEqual(gameDirForSave(real), gameDir);
    assert.ok(liveLinkDir({ saveGamePath: real }).endsWith(path.join('modSettings', 'FS25_FarmerPlannerLink', 'savegame2')));
    mpCleanup();
});

test('multiplayer: merging keeps both sides\' changes and finds real conflicts', async () => {
    const base = { name: 'Farm', fields: [{ id: 1, crop: 'Wheat' }, { id: 2, crop: 'Barley' }], note: 'a' };
    const mine = { name: 'Farm', fields: [{ id: 1, crop: 'Canola' }, { id: 2, crop: 'Barley' }], note: 'a' };
    const theirs = { name: 'Farm', fields: [{ id: 1, crop: 'Wheat' }, { id: 2, crop: 'Oat' }, { id: 3, crop: 'Corn' }], note: 'b' };
    const m = mpCore.merge3(base, mine, theirs);
    assert.deepStrictEqual(m.conflicts, []);
    assert.deepStrictEqual(m.value.fields.map(f => f.crop), ['Canola', 'Oat', 'Corn']);
    assert.strictEqual(m.value.note, 'b');

    const clash = mpCore.merge3(base, { ...base, note: 'mine' }, { ...base, note: 'theirs' });
    assert.deepStrictEqual(clash.conflicts, ['note']);
    assert.strictEqual(clash.value.note, 'mine', 'mine stays until the player decides');

    const removed = mpCore.mergePlans({ 'seasons/season_2.json': { a: 1 } }, {}, { 'seasons/season_2.json': { a: 1 } });
    assert.deepStrictEqual(Object.keys(removed.files), [], 'a season one side deleted goes');

    assert.strictEqual(mpCore.syncAction(null, 'x', null), 'push');
    assert.strictEqual(mpCore.syncAction('a', 'a', 'b'), 'pull');
    assert.strictEqual(mpCore.syncAction('a', 'b', 'a'), 'push');
    assert.strictEqual(mpCore.syncAction('a', 'b', 'c'), 'merge');
    assert.strictEqual(mpCore.syncAction('a', 'c', 'c'), 'same');
});

test('multiplayer: two players share one plan, changes go both ways', async () => {
    const share = mpFreshDir('share');
    mpCore.createShare(share, { mapTitle: 'Riverbend' });
    const A = '7100000000001', B = '7100000000002';
    try {
        mpFakeFarm(A, { shareDir: share, saveGamePath: 'C:\\host\\savegame1\\careerSavegame.xml', ftp: { host: 'x', pass: 'secret' }, fields: [{ id: 1, number: '1', crop: 'Wheat' }, { id: 2, number: '2', crop: 'Barley' }] });
        mpFakeFarm(B, { shareDir: share, saveSource: 'shared', saveGamePath: mpCore.sharedSavePath(share) });

        assert.strictEqual(await mpSyncPlan(mpFarm(A), { ask: false }), 'push');
        const sharedData = JSON.parse(fs.readFileSync(path.join(share, 'plans', '1', 'files', 'data.json'), 'utf-8'));
        assert.strictEqual(sharedData.saveGamePath, undefined, 'where the save is stays on each computer');
        assert.strictEqual(sharedData.ftp, undefined, 'the FTP login is never shared');

        // B joins: its empty plan would differ, so without being told it asks first.
        assert.strictEqual(await mpSyncPlan(mpFarm(B), { ask: false }), 'first');
        const st = mpReadState(mpFarm(B));
        st.pendingJoin = 'pull';
        mpWriteState(mpFarm(B), st);
        assert.strictEqual(await mpSyncPlan(mpFarm(B), { ask: false }), 'pull');
        assert.deepStrictEqual(mpFarm(B).fields.map(f => f.crop), ['Wheat', 'Barley']);
        assert.strictEqual(mpFarm(B).saveGamePath, mpCore.sharedSavePath(share), 'B keeps its own save path');
        assert.strictEqual(mpFarm(B).ftp, undefined);
        assert.strictEqual(await mpSyncPlan(mpFarm(B), { ask: false }), 'same');

        // A changes field 1 -> B gets it.
        mpEdit(A, f => { f.fields[0].crop = 'Canola'; });
        assert.strictEqual(await mpSyncPlan(mpFarm(A), { ask: false }), 'push');
        assert.strictEqual(await mpSyncPlan(mpFarm(B), { ask: false }), 'pull');
        assert.strictEqual(mpFarm(B).fields[0].crop, 'Canola');

        // Both change different fields at once -> merged on both sides.
        mpEdit(A, f => { f.fields[0].crop = 'Sunflower'; });
        mpEdit(B, f => { f.fields[1].crop = 'Oat'; });
        assert.strictEqual(await mpSyncPlan(mpFarm(A), { ask: false }), 'push');
        assert.strictEqual(await mpSyncPlan(mpFarm(B), { ask: false }), 'merge');
        assert.strictEqual(await mpSyncPlan(mpFarm(A), { ask: false }), 'pull');
        [A, B].forEach(id => assert.deepStrictEqual(mpFarm(id).fields.map(f => f.crop), ['Sunflower', 'Oat'], id));

        // A new season file goes over too.
        fs.writeFileSync(path.join(appDataDir, A, 'seasons', 'season_2.json'), JSON.stringify({ season: 2, fields: [] }));
        assert.strictEqual(await mpSyncPlan(mpFarm(A), { ask: false }), 'push');
        assert.strictEqual(await mpSyncPlan(mpFarm(B), { ask: false }), 'pull');
        assert.ok(fs.existsSync(path.join(appDataDir, B, 'seasons', 'season_2.json')));

        // The same field changed on both sides: a conflict, nothing decided without the player.
        mpEdit(A, f => { f.fields[0].crop = 'Corn'; });
        mpEdit(B, f => { f.fields[0].crop = 'Soybean'; });
        assert.strictEqual(await mpSyncPlan(mpFarm(A), { ask: false }), 'push');
        assert.strictEqual(await mpSyncPlan(mpFarm(B), { ask: false }), 'conflict');
        assert.strictEqual(mpFarm(B).fields[0].crop, 'Soybean');

        // The player answers: take theirs. The losing side is kept in conflicts/.
        const done = mpSyncPlan(mpFarm(B));
        await waitFor(dialogOpen, 'the conflict dialog');
        assert.ok(document.getElementById('app-dialog-html').textContent.includes('1'), 'names the field');
        document.getElementById('app-dialog-extra').click();
        assert.strictEqual(await done, 'conflict');
        assert.strictEqual(mpFarm(B).fields[0].crop, 'Corn');
        assert.strictEqual(fs.readdirSync(path.join(share, 'plans', '1', 'conflicts')).length, 1);
        assert.strictEqual(await mpSyncPlan(mpFarm(A), { ask: false }), 'same');
        assert.ok(fs.readdirSync(path.join(share, 'plans', '1', 'history')).length >= 5, 'earlier versions kept');
    } finally {
        mpCleanup(A, B);
    }
});

// Two players synced, the same field changed on both sides.
async function mpTwoInConflict(share, A, B) {
    mpFakeFarm(A, { shareDir: share, fields: [{ id: 1, crop: 'Wheat' }, { id: 2, crop: 'Barley' }] });
    mpFakeFarm(B, { shareDir: share, saveSource: 'shared', saveGamePath: mpCore.sharedSavePath(share) });
    await mpSyncPlan(mpFarm(A), { ask: false });
    mpWriteState(mpFarm(B), { ...mpReadState(mpFarm(B)), pendingJoin: 'pull' });
    assert.strictEqual(await mpSyncPlan(mpFarm(B), { ask: false }), 'pull');
    mpEdit(A, f => { f.fields[0].crop = 'Corn'; });
    mpEdit(B, f => { f.fields[0].crop = 'Soybean'; });
    assert.strictEqual(await mpSyncPlan(mpFarm(A), { ask: false }), 'push');
}

test('multiplayer: a conflict put off with "Later" is not asked again on every tick', async () => {
    const share = mpFreshDir('share');
    const A = '7100000000011', B = '7100000000012';
    try {
        await mpTwoInConflict(share, A, B);
        const first = mpSyncPlan(mpFarm(B));
        await waitFor(dialogOpen, 'the conflict dialog');
        document.getElementById('app-dialog-cancel').click();
        assert.strictEqual(await first, 'conflict');
        await waitFor(() => !dialogOpen(), 'the dialog closed');

        // The next ticks keep quiet, the badge says what waits.
        assert.strictEqual(await mpSyncPlan(mpFarm(B)), 'conflict');
        assert.ok(!dialogOpen(), 'no window on the next tick');
        assert.strictEqual(mpStatus[B].conflict, true);
        assert.strictEqual(mpFarm(B).fields[0].crop, 'Soybean', 'nothing decided');

        // Clicking the badge asks again.
        const again = mpResolveNow(mpFarm(B));
        await waitFor(dialogOpen, 'the conflict dialog again');
        document.getElementById('app-dialog-confirm').click();
        assert.strictEqual(await again, 'conflict');
        assert.strictEqual(mpFarm(B).fields[0].crop, 'Soybean', 'mine kept');
        assert.strictEqual(mpStatus[B].conflict, false);
        assert.strictEqual(await mpSyncPlan(mpFarm(A), { ask: false }), 'pull');
        assert.strictEqual(mpFarm(A).fields[0].crop, 'Soybean');
    } finally {
        mpCleanup(A, B);
    }
});

test('multiplayer: a conflict is not settled while the plan is being edited', async () => {
    const share = mpFreshDir('share');
    const A = '7100000000017', B = '7100000000018';
    try {
        await waitFor(() => !dialogOpen(), 'the last test\'s window closed');
        await mpTwoInConflict(share, A, B);
        assert.strictEqual(await mpSyncPlan(mpFarm(B), { ask: false }), 'conflict');
        const revBefore = mpCore.readRev(share, '1').rev;
        isEditMode = true;
        try {
            assert.strictEqual(await mpResolveNow(mpFarm(B)), null);
        } finally {
            isEditMode = false;
        }
        assert.ok(!dialogOpen(), 'no window while editing');
        assert.strictEqual(mpCore.readRev(share, '1').rev, revBefore, 'nothing sent');
        assert.strictEqual(mpFarm(B).fields[0].crop, 'Soybean');
    } finally {
        mpCleanup(A, B);
    }
});

test('multiplayer: a conflict put off is asked again when the other player sends something new', async () => {
    const share = mpFreshDir('share');
    const A = '7100000000013', B = '7100000000014';
    try {
        await mpTwoInConflict(share, A, B);
        const first = mpSyncPlan(mpFarm(B));
        await waitFor(dialogOpen, 'the conflict dialog');
        document.getElementById('app-dialog-cancel').click();
        assert.strictEqual(await first, 'conflict');
        await waitFor(() => !dialogOpen(), 'the dialog closed');

        mpEdit(A, f => { f.fields[0].crop = 'Potato'; });
        assert.strictEqual(await mpSyncPlan(mpFarm(A), { ask: false }), 'push');
        const again = mpSyncPlan(mpFarm(B));
        await waitFor(dialogOpen, 'the conflict dialog for the new version');
        document.getElementById('app-dialog-extra').click();
        assert.strictEqual(await again, 'conflict');
        assert.strictEqual(mpFarm(B).fields[0].crop, 'Potato');
    } finally {
        mpCleanup(A, B);
    }
});

test('multiplayer: two players sending at the same moment lose nothing and don\'t get stuck', async () => {
    const share = mpFreshDir('share');
    const A = '7100000000015', B = '7100000000016';
    const plans = path.join(share, 'plans', '1');
    try {
        mpFakeFarm(A, { shareDir: share, fields: [{ id: 1, crop: 'Wheat' }, { id: 2, crop: 'Barley' }] });
        mpFakeFarm(B, { shareDir: share, saveSource: 'shared', saveGamePath: mpCore.sharedSavePath(share) });
        await mpSyncPlan(mpFarm(A), { ask: false });
        mpWriteState(mpFarm(B), { ...mpReadState(mpFarm(B)), pendingJoin: 'pull' });
        assert.strictEqual(await mpSyncPlan(mpFarm(B), { ask: false }), 'pull');
        assert.strictEqual(await mpSyncPlan(mpFarm(A), { ask: false }), 'same');

        // Both change a different field and push within the same few seconds. The
        // cloud keeps B's rev.json, A's data.json and both history files.
        mpEdit(A, f => { f.fields[0].crop = 'Canola'; });
        mpEdit(B, f => { f.fields[1].crop = 'Oat'; });
        const before = path.join(MP_ROOT(), 'plans-before');
        fs.cpSync(plans, before, { recursive: true });
        assert.strictEqual(await mpSyncPlan(mpFarm(A), { ask: false }), 'push');
        const aPlans = path.join(MP_ROOT(), 'plans-a');
        fs.cpSync(plans, aPlans, { recursive: true });
        fs.rmSync(plans, { recursive: true, force: true });
        fs.cpSync(before, plans, { recursive: true });
        assert.strictEqual(await mpSyncPlan(mpFarm(B), { ask: false }), 'push');
        fs.copyFileSync(path.join(aPlans, 'files', 'data.json'), path.join(plans, 'files', 'data.json'));
        fs.cpSync(path.join(aPlans, 'history'), path.join(plans, 'history'), { recursive: true, force: false });
        assert.ok(!mpCore.readSharedPlan(share, '1', { strict: true }).ok, 'files/ is a mix');

        // A's push was lost in the share: A reads B's version from history and
        // merges its own change in instead of dropping it (or waiting).
        assert.strictEqual(await mpSyncPlan(mpFarm(A), { ask: false }), 'merge');
        assert.ok(mpCore.readSharedPlan(share, '1', { strict: true }).ok, 'files/ whole again');
        assert.strictEqual(await mpSyncPlan(mpFarm(B), { ask: false }), 'pull');
        [A, B].forEach(id => assert.deepStrictEqual(mpFarm(id).fields.map(f => f.crop), ['Canola', 'Oat'], id));
        assert.strictEqual(await mpSyncPlan(mpFarm(A), { ask: false }), 'same');
        assert.strictEqual(await mpSyncPlan(mpFarm(B), { ask: false }), 'same');
    } finally {
        mpCleanup(A, B);
    }
});

test('multiplayer: separate farms of the game have separate plans', async () => {
    const share = mpFreshDir('share');
    const A = '7100000000003', B = '7100000000004';
    try {
        mpFakeFarm(A, { shareDir: share, gameFarmId: '1', fields: [{ id: 1, crop: 'Wheat' }] });
        mpFakeFarm(B, { shareDir: share, gameFarmId: '2', fields: [{ id: 1, crop: 'Potato' }] });
        assert.strictEqual(await mpSyncPlan(mpFarm(A), { ask: false }), 'push');
        assert.strictEqual(await mpSyncPlan(mpFarm(B), { ask: false }), 'push', 'farm 2 has no plan yet: its own goes up');
        assert.ok(fs.existsSync(path.join(share, 'plans', '1', 'rev.json')));
        assert.ok(fs.existsSync(path.join(share, 'plans', '2', 'rev.json')));
        assert.strictEqual(mpFarm(A).fields[0].crop, 'Wheat');
    } finally {
        mpCleanup(A, B);
    }
});

test('multiplayer: a multi-farm save waits for the player to pick a farm', async () => {
    const share = mpFreshDir('share');
    const save = path.join(mpFreshDir('host'), 'savegame1');
    mpFakeSave(save, { farms: [['1', 'Anna'], ['2', 'Bob']] });
    mpCore.copySaveToShare(save, share);
    const B = '7100000000005';
    try {
        mpFakeFarm(B, { shareDir: share, saveSource: 'shared', saveGamePath: mpCore.sharedSavePath(share) });
        assert.strictEqual(await mpSyncPlan(mpFarm(B), { ask: false }), 'needfarm');
        assert.ok(mpSaveReady(mpFarm(B)));
        fs.writeFileSync(path.join(share, 'save', 'fields.xml'), '<fields><half');
        assert.strictEqual(mpSaveReady(mpFarm(B)), false, 'a half-synced save is not read');
    } finally {
        mpCleanup(B);
    }
});

test('multiplayer: FTP only downloads, and only what changed', async () => {
    const server = mpFreshDir('server');
    mpFakeSave(path.join(server, 'profile', 'savegame1'));
    const calls = [];
    const was = mpFtpNet;
    // A server made of a folder: list and download, the only calls the app makes.
    mpFtpNet = {
        async connect(cfg) {
            calls.push('connect:' + cfg.user + ':' + cfg.password);
            if (cfg.password !== 'pw') throw new Error('530 Login incorrect');
            const local = p => path.join(server, ...p.split('/').filter(Boolean));
            return {
                list: async dir => { calls.push('list:' + dir); return fs.readdirSync(local(dir), { withFileTypes: true }).map(e => { const st = fs.statSync(path.join(local(dir), e.name)); return { name: e.name, size: st.size, isDirectory: e.isDirectory(), rawModifiedAt: String(st.mtimeMs) }; }); },
                download: async (remote, to) => { calls.push('get:' + remote); fs.copyFileSync(local(remote), to); },
                close: () => calls.push('close')
            };
        }
    };
    const dest = path.join(mpFreshDir('fetched'), 'savegame');
    try {
        const found = await mpFtpFindSaves(await mpFtpNet.connect({ user: 'u', password: 'pw' }), '/');
        assert.deepStrictEqual(found, ['/profile/savegame1'], 'finds the savegame folder');

        const cfg = { host: 'h', user: 'u', password: 'pw', dir: '/profile/savegame1' };
        const first = await mpFtpFetch(cfg, dest);
        assert.strictEqual(first.copied.length, 4);
        assert.strictEqual(fs.readFileSync(path.join(dest, 'farms.xml'), 'utf-8'), fs.readFileSync(path.join(server, 'profile', 'savegame1', 'farms.xml'), 'utf-8'));
        assert.deepStrictEqual((await mpFtpFetch(cfg, dest)).copied, [], 'nothing changed, nothing fetched');
        fs.writeFileSync(path.join(server, 'profile', 'savegame1', 'fields.xml'), '<fields><field id="1"/></fields>');
        assert.deepStrictEqual((await mpFtpFetch(cfg, dest)).copied, ['fields.xml']);
        assert.ok(calls.every(c => /^(connect|list|get|close)/.test(c)), 'nothing but connect, list and download');

        await assert.rejects(mpFtpFetch({ ...cfg, password: 'bad' }, dest), /Login incorrect/);
        await assert.rejects(mpFtpFetch({ ...cfg, dir: '/profile' }, dest), /careerSavegame/);
    } finally {
        mpFtpNet = was;
        mpCleanup();
    }
});

test('multiplayer: a farm backup leaves out the FTP login and the sync state', async () => {
    const A = '7100000000006';
    mpFakeFarm(A, { ftp: { host: 'h', user: 'u', pass: 'encrypted' } });
    fs.writeFileSync(path.join(appDataDir, A, 'share-state.json'), '{}');
    const out = path.join(mpFreshDir('backup'), 'farm.json');
    const realInvoke = ipcRenderer.invoke;
    ipcRenderer.invoke = async (ch, ...args) => ch === 'show-save-dialog' ? { canceled: false, filePath: out } : realInvoke.call(ipcRenderer, ch, ...args);
    try {
        await window.exportFarmBackup(A, true);
        const bundle = JSON.parse(fs.readFileSync(out, 'utf-8'));
        assert.strictEqual(bundle.files['data.json'].ftp, undefined);
        assert.strictEqual(bundle.farm.ftp, undefined);
        assert.strictEqual(bundle.files['share-state.json'], undefined);
        assert.ok(bundle.files['data.json'].name);
    } finally {
        ipcRenderer.invoke = realInvoke;
        mpCleanup(A);
    }
});

test('multiplayer: the settings tab and the guide explain it in every language', async () => {
    await freshFarm();
    const was = currentLang;
    try {
        for (const lang of APP_LANGUAGES) {
            currentLang = lang;
            mpRenderSettings(getCurrentFarm());
            const box = document.getElementById('mp-settings');
            assert.ok(box.querySelector('#mp-share-btn'), lang);
            assert.ok(box.querySelector('#mp-room-create-btn'), lang);
            assert.ok(box.querySelector('.mp-ftp'), lang);
            const done = mpShowGuide('server');
            await waitFor(dialogOpen, 'the guide');
            const html = document.getElementById('app-dialog-html');
            assert.strictEqual(html.querySelectorAll('.mp-guide-steps li').length, 16, lang);
            assert.strictEqual(html.querySelector('[data-mp-guide-panel="server"]').hidden, false);
            assert.strictEqual(html.querySelectorAll('[data-mp-guide]').length, 3, 'Room · Folder · Server');
            html.querySelector('[data-mp-guide="folder"]').click();
            assert.strictEqual(html.querySelector('[data-mp-guide-panel="folder"]').hidden, false);
            assert.strictEqual(html.querySelectorAll('[data-mp-guide-panel="folder"] .mp-guide-part').length, 2, 'host and players as steps inside');
            assert.ok(!/\bmp[A-Z]\w+/.test(html.textContent + box.textContent), 'no key shows in place of a text: ' + lang);
            document.getElementById('app-dialog-confirm').click();
            await done;
        }
    } finally {
        currentLang = was;
    }
});

test('multiplayer: the tab acts at once, says what is missing first, and the header says whose save it reads', async () => {
    const farm = await freshFarm();
    const id = farm.id;
    try {
        // No save linked: what's missing comes before the buttons, with the way to it.
        const bare = { ...farm, saveGamePath: '' };
        mpRenderSettings(bare);
        const box = document.getElementById('mp-settings');
        const need = box.querySelector('.mp-needs-save');
        assert.ok(need && need.compareDocumentPosition(box.querySelector('#mp-room-create-btn')) & Node.DOCUMENT_POSITION_FOLLOWING, 'the note is above the buttons');
        assert.ok(box.querySelector('#mp-room-create-btn').disabled);
        // Three ways as tiles, the room picked first; a tile shows only its details.
        mpWayPicked = null;
        mpRenderSettings({ ...farm, saveGamePath: 'C:/x/careerSavegame.xml', ftp: null });
        const tiles = box.querySelectorAll('.mp-way');
        assert.deepStrictEqual(Array.from(tiles, x => x.dataset.mpWay), ['room', 'folder', 'ftp']);
        assert.strictEqual(box.querySelector('.mp-way[aria-pressed="true"]').dataset.mpWay, 'room');
        const shown = () => Array.from(box.querySelectorAll('[data-mp-way-panel]')).filter(p => !p.hidden).map(p => p.dataset.mpWayPanel);
        assert.deepStrictEqual(shown(), ['room']);
        document.getElementById('mp-ftp-host').value = 'ftp.example.com';
        box.querySelector('.mp-way[data-mp-way="ftp"]').click();
        assert.deepStrictEqual(shown(), ['ftp']);
        assert.ok(!box.querySelector('details.mp-ftp'), 'under its tile the FTP form is open, not folded');
        box.querySelector('.mp-way[data-mp-way="folder"]').click();
        assert.deepStrictEqual(shown(), ['folder']);
        assert.ok(!box.querySelector('#mp-share-btn').disabled);
        box.querySelector('.mp-way[data-mp-way="ftp"]').click();
        assert.strictEqual(document.getElementById('mp-ftp-host').value, 'ftp.example.com', 'a switch keeps what was typed');
        mpWayPicked = null;
        // The Multiplayer tab has no Save & import, only Close.
        showSettingsTab('multiplayer');
        assert.strictEqual(document.getElementById('save-settings-btn').hidden, true);
        assert.strictEqual(document.getElementById('cancel-settings-btn').textContent, t('close'));
        showSettingsTab('save');
        assert.strictEqual(document.getElementById('save-settings-btn').hidden, false);
        assert.strictEqual(document.getElementById('cancel-settings-btn').textContent, t('cancel'));
        // A shared farm: leaving sits apart, in rust; the badge names whose save and its day.
        const shared = getCurrentFarm();
        shared.shareDir = require('path').join(require('os').tmpdir(), 'fp-mp-ui-' + Date.now());
        shared.saveSource = 'shared';
        mpRenderSettings(shared);
        const leave = box.querySelector('.mp-actions-end #mp-unshare-btn');
        assert.ok(leave && leave.classList.contains('reset-btn'));
        mpStatus[id] = { saveAt: Date.now() - 60000, saveBy: 'Anna', saveDay: 41 };
        saveFarmData(shared, { touch: false, undo: false });
        mpRenderBadge();
        const badge = document.getElementById('mp-badge').textContent;
        assert.ok(badge.includes(t('mpBadgeSaveOf').replace('{name}', 'Anna')) && badge.includes(t('mpSaveDay').replace('{n}', 41)), badge);
    } finally {
        delete mpStatus[id];
        const f = getCurrentFarm();
        delete f.shareDir; delete f.saveSource;
        saveFarmData(f, { touch: false, undo: false });
        mpRenderBadge();
    }
});
