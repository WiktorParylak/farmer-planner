// Multiplayer plan sync: edge cases of two pushes at once (the cloud keeps a mix of
// both), a share left broken, a player away for a long time, a first sync put off.

const MX_ROOT = () => path.join(appDataDir, '..', 'mp-edge-test');

function mxFreshDir(name) {
    const dir = path.join(MX_ROOT(), name);
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    return dir;
}

function mxFakeFarm(id, data) {
    const dir = path.join(appDataDir, id);
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(path.join(dir, 'seasons'), { recursive: true });
    const farm = { id, folderName: id, name: 'Shared farm', lastEdited: new Date().toISOString(), currentSeason: 1, yearNumber: 1, fieldSizes: {}, fields: [], ...data };
    fs.writeFileSync(path.join(dir, 'data.json'), JSON.stringify(farm, null, 2));
    fs.writeFileSync(path.join(dir, 'seasons', 'season_1.json'), JSON.stringify({ season: 1, fields: [] }));
    return farm;
}

const mxFarm = id => getAllFarms().find(f => f.id === id);
const mxCrops = id => mxFarm(id).fields.map(f => f.crop);

function mxEdit(id, change) {
    const farm = mxFarm(id);
    change(farm);
    saveFarmData(farm);
}

function mxSeason(id, value) {
    fs.writeFileSync(path.join(appDataDir, id, 'seasons', 'season_1.json'), JSON.stringify(value));
}

function mxCleanup(...ids) {
    ids.forEach(id => fs.rmSync(path.join(appDataDir, id), { recursive: true, force: true }));
    fs.rmSync(MX_ROOT(), { recursive: true, force: true });
}

const mxSync = (id, opts = {}) => mpSyncPlan(mxFarm(id), { ask: false, ...opts });

// A host and players who joined it, all on the host's plan.
async function mxJoined(share, host, players, fields) {
    mxFakeFarm(host, { shareDir: share, fields });
    assert.strictEqual(await mxSync(host), 'push');
    for (const p of players) {
        mxFakeFarm(p, { shareDir: share, saveSource: 'shared', saveGamePath: mpCore.sharedSavePath(share) });
        mpWriteState(mxFarm(p), { ...mpReadState(mxFarm(p)), pendingJoin: 'pull' });
        assert.strictEqual(await mxSync(p), 'pull', p);
    }
    assert.strictEqual(await mxSync(host), 'same');
}

function mxSnap(plans, name) {
    const dir = path.join(MX_ROOT(), 'snap-' + name);
    fs.rmSync(dir, { recursive: true, force: true });
    fs.cpSync(plans, dir, { recursive: true });
    return dir;
}

function mxRestore(plans, from) {
    fs.rmSync(plans, { recursive: true, force: true });
    fs.cpSync(from, plans, { recursive: true });
}

// Two pushes from the same revision: the second one is what the share holds
// afterwards; the first one's folder is returned for picking files from it.
// History files have the hash in their name, so the cloud keeps both sides'.
async function mxRace(plans, first, second) {
    const before = mxSnap(plans, 'before');
    await first();
    const firstDir = mxSnap(plans, 'first');
    mxRestore(plans, before);
    await second();
    fs.readdirSync(path.join(firstDir, 'history')).forEach(f => {
        const to = path.join(plans, 'history', f);
        if (!fs.existsSync(to)) fs.copyFileSync(path.join(firstDir, 'history', f), to);
    });
    return firstDir;
}

const mxRev = plans => JSON.parse(fs.readFileSync(path.join(plans, 'rev.json'), 'utf-8'));

test('multiplayer edge: the cloud keeps A\'s rev.json but B\'s data.json', async () => {
    const share = mxFreshDir('share');
    const plans = path.join(share, 'plans', '1');
    const A = '7200000000001', B = '7200000000002';
    try {
        await mxJoined(share, A, [B], [{ id: 1, crop: 'Wheat' }, { id: 2, crop: 'Barley' }]);
        mxEdit(A, f => { f.fields[0].crop = 'Canola'; });
        mxEdit(B, f => { f.fields[1].crop = 'Oat'; });
        const aDir = await mxRace(plans,
            async () => assert.strictEqual(await mxSync(A), 'push'),
            async () => assert.strictEqual(await mxSync(B), 'push'));
        fs.copyFileSync(path.join(aDir, 'rev.json'), path.join(plans, 'rev.json'));

        // B's push was lost: B reads A's version from history and merges its own back in.
        assert.strictEqual(await mxSync(B), 'merge');
        assert.ok(mpCore.readSharedPlan(share, '1', { strict: true }).ok, 'files/ whole again');
        assert.strictEqual(await mxSync(A), 'pull');
        [A, B].forEach(id => assert.deepStrictEqual(mxCrops(id), ['Canola', 'Oat'], id));
        assert.strictEqual(await mxSync(A), 'same');
        assert.strictEqual(await mxSync(B), 'same');
    } finally {
        mxCleanup(A, B);
    }
});

test('multiplayer edge: a race on a season file is repaired and merged', async () => {
    const share = mxFreshDir('share');
    const plans = path.join(share, 'plans', '1');
    const A = '7200000000003', B = '7200000000004';
    try {
        await mxJoined(share, A, [B], [{ id: 1, crop: 'Wheat' }, { id: 2, crop: 'Barley' }]);
        mxSeason(A, { season: 1, fields: [{ id: 1, note: 'plough' }] });
        mxEdit(B, f => { f.fields[1].crop = 'Oat'; });
        const aDir = await mxRace(plans,
            async () => assert.strictEqual(await mxSync(A), 'push'),
            async () => assert.strictEqual(await mxSync(B), 'push'));
        // The cloud keeps B's rev.json, history and data.json, but A's season file.
        fs.copyFileSync(path.join(aDir, 'files', 'seasons', 'season_1.json'), path.join(plans, 'files', 'seasons', 'season_1.json'));

        assert.strictEqual(await mxSync(A), 'merge', 'B\'s version read from history');
        assert.ok(mpCore.readSharedPlan(share, '1', { strict: true }).ok, 'files/ whole again');
        assert.strictEqual(await mxSync(B), 'pull');
        [A, B].forEach(id => {
            assert.deepStrictEqual(mxCrops(id), ['Wheat', 'Oat'], id);
            const season = JSON.parse(fs.readFileSync(path.join(appDataDir, id, 'seasons', 'season_1.json'), 'utf-8'));
            assert.deepStrictEqual(season.fields, [{ id: 1, note: 'plough' }], id);
        });
        assert.strictEqual(await mxSync(A), 'same');
        assert.strictEqual(await mxSync(B), 'same');
    } finally {
        mxCleanup(A, B);
    }
});

test('multiplayer edge: a push confirmed on the next tick and replaced by the cloud later is not lost', async () => {
    const share = mxFreshDir('share');
    const plans = path.join(share, 'plans', '1');
    const A = '7200000000005', B = '7200000000006';
    try {
        await mxJoined(share, A, [B], [{ id: 1, crop: 'Wheat' }, { id: 2, crop: 'Barley' }]);
        mxEdit(A, f => { f.fields[0].crop = 'Canola'; });
        mxEdit(B, f => { f.fields[1].crop = 'Oat'; });
        // A sees its own rev.json on the next tick (the cloud has not synced yet);
        // only afterwards does B's version of revision 2 replace it everywhere.
        await mxRace(plans,
            async () => {
                assert.strictEqual(await mxSync(A), 'push');
                assert.strictEqual(await mxSync(A), 'same');
            },
            async () => assert.strictEqual(await mxSync(B), 'push'));

        const steps = [];
        for (let i = 0; i < 4; i++) steps.push(await mxSync(A), await mxSync(B));
        [A, B].forEach(id => assert.deepStrictEqual(mxCrops(id), ['Canola', 'Oat'], id + ' after ' + steps.join(',')));
    } finally {
        mxCleanup(A, B);
    }
});

test('multiplayer edge: three players, two of them push at once, the third changes a field too', async () => {
    const share = mxFreshDir('share');
    const plans = path.join(share, 'plans', '1');
    const A = '7200000000007', B = '7200000000008', C = '7200000000009';
    try {
        await mxJoined(share, A, [B, C], [{ id: 1, crop: 'Wheat' }, { id: 2, crop: 'Barley' }, { id: 3, crop: 'Corn' }]);
        mxEdit(A, f => { f.fields[0].crop = 'Canola'; });
        mxEdit(B, f => { f.fields[1].crop = 'Oat'; });
        mxEdit(C, f => { f.fields[2].crop = 'Rye'; });
        const aDir = await mxRace(plans,
            async () => assert.strictEqual(await mxSync(A), 'push'),
            async () => assert.strictEqual(await mxSync(B), 'push'));
        fs.copyFileSync(path.join(aDir, 'files', 'data.json'), path.join(plans, 'files', 'data.json'));

        const steps = [];
        for (let i = 0; i < 4; i++) steps.push(await mxSync(C), await mxSync(A), await mxSync(B));
        [A, B, C].forEach(id => assert.deepStrictEqual(mxCrops(id), ['Canola', 'Oat', 'Rye'], id + ' after ' + steps.join(',')));
        assert.deepStrictEqual([await mxSync(A), await mxSync(B), await mxSync(C)], ['same', 'same', 'same']);
    } finally {
        mxCleanup(A, B, C);
    }
});

// A pushes and closes the app before its next tick; B takes the change, then
// changes the same field again and keeps working.
async function mxGap(share, A, B, extraPushes) {
    await mxJoined(share, A, [B], [{ id: 1, crop: 'Wheat' }, { id: 2, crop: 'Barley' }]);
    mxEdit(A, f => { f.fields[0].crop = 'Canola'; });
    assert.strictEqual(await mxSync(A), 'push');
    assert.strictEqual(await mxSync(B), 'pull');
    mxEdit(B, f => { f.fields[0].crop = 'Corn'; });
    assert.strictEqual(await mxSync(B), 'push');
    for (let i = 0; i < extraPushes; i++) {
        mxEdit(B, f => { f.note = 'note ' + i; });
        assert.strictEqual(await mxSync(B), 'push');
    }
}

test('multiplayer edge: a push not yet confirmed, a few revisions later, is followed through history', async () => {
    const share = mxFreshDir('share');
    const A = '7200000000010', B = '7200000000011';
    try {
        await mxGap(share, A, B, 3);
        assert.strictEqual(await mxSync(A), 'pull');
        assert.deepStrictEqual(mxCrops(A), ['Corn', 'Barley']);
    } finally {
        mxCleanup(A, B);
    }
});

test('multiplayer edge: a push not yet confirmed, more than 20 revisions later, is not a conflict', async () => {
    const share = mxFreshDir('share');
    const A = '7200000000012', B = '7200000000013';
    try {
        await mxGap(share, A, B, 22);
        assert.strictEqual(await mxSync(A), 'pull', 'B changed field 1 after taking A\'s change');
        assert.deepStrictEqual(mxCrops(A), ['Corn', 'Barley']);
    } finally {
        mxCleanup(A, B);
    }
});

test('multiplayer edge: a share and a sync state left by the previous version keep working', async () => {
    const share = mxFreshDir('share');
    const plans = path.join(share, 'plans', '1');
    const A = '7200000000014', B = '7200000000015';
    try {
        await mxJoined(share, A, [B], [{ id: 1, crop: 'Wheat' }, { id: 2, crop: 'Barley' }]);
        // An earlier build wrote no prev/ancestors in rev.json and kept { base, baseFiles }
        // in share-state.json.
        const rev = mxRev(plans);
        delete rev.prev;
        delete rev.ancestors;
        fs.writeFileSync(path.join(plans, 'rev.json'), JSON.stringify(rev));
        const shared = mpCore.readSharedPlan(share, '1').files;
        [A, B].forEach(id => {
            const key = mpReadState(mxFarm(id)).key;
            fs.writeFileSync(path.join(appDataDir, id, 'share-state.json'), JSON.stringify({ key, base: rev.hash, baseFiles: shared }));
        });
        mxEdit(A, f => { f.fields[0].crop = 'Canola'; });
        assert.strictEqual(await mxSync(A), 'push');
        assert.strictEqual(mxRev(plans).prev, rev.hash);
        assert.deepStrictEqual(mxRev(plans).ancestors, [rev.hash]);
        assert.strictEqual(await mxSync(B), 'pull');
        mxEdit(B, f => { f.fields[1].crop = 'Oat'; });
        assert.strictEqual(await mxSync(B), 'push');
        assert.strictEqual(await mxSync(A), 'pull');
        assert.deepStrictEqual(mxCrops(A), ['Canola', 'Oat']);
    } finally {
        mxCleanup(A, B);
    }
});

// The race of multiplayer.test.js: the cloud keeps B's rev.json and history, but
// A's data.json. Returns B's own data.json.
async function mxBrokenByRace(share, plans, A, B) {
    await mxJoined(share, A, [B], [{ id: 1, crop: 'Wheat' }, { id: 2, crop: 'Barley' }]);
    mxEdit(A, f => { f.fields[0].crop = 'Canola'; });
    mxEdit(B, f => { f.fields[1].crop = 'Oat'; });
    const aDir = await mxRace(plans,
        async () => assert.strictEqual(await mxSync(A), 'push'),
        async () => assert.strictEqual(await mxSync(B), 'push'));
    const bData = fs.readFileSync(path.join(plans, 'files', 'data.json'));
    const aData = fs.readFileSync(path.join(aDir, 'files', 'data.json'));
    fs.writeFileSync(path.join(plans, 'files', 'data.json'), aData);
    return { aData, bData };
}

test('multiplayer edge: no repair when the share becomes whole again within the minute', async () => {
    const share = mxFreshDir('share');
    const plans = path.join(share, 'plans', '1');
    const A = '7200000000018', B = '7200000000019';
    try {
        const { bData } = await mxBrokenByRace(share, plans, A, B);
        const t0 = Date.now();
        assert.strictEqual(await mxSync(B, { now: t0 }), 'same');
        const revBefore = mxRev(plans).rev;
        // The cloud brings B's data.json after all.
        fs.writeFileSync(path.join(plans, 'files', 'data.json'), bData);
        assert.strictEqual(await mxSync(B, { now: t0 + 31000 }), 'same');
        assert.strictEqual(await mxSync(B, { now: t0 + 62000 }), 'same');
        assert.strictEqual(await mxSync(B, { now: t0 + 200000 }), 'same');
        assert.strictEqual(mxRev(plans).rev, revBefore, 'nothing written again');

        // Broken again later: the minute counts from then, not from the first time.
        fs.writeFileSync(path.join(plans, 'files', 'data.json'), JSON.stringify({ broken: true }));
        assert.strictEqual(await mxSync(B, { now: t0 + 240000 }), 'same');
        assert.strictEqual(await mxSync(B, { now: t0 + 275000 }), 'same');
        assert.strictEqual(await mxSync(B, { now: t0 + 310000 }), 'repair');

        assert.strictEqual(await mxSync(A), 'merge');
        assert.strictEqual(await mxSync(B), 'pull');
        [A, B].forEach(id => assert.deepStrictEqual(mxCrops(id), ['Canola', 'Oat'], id));
    } finally {
        mxCleanup(A, B);
    }
});

test('multiplayer edge: after a repair the ticks go quiet, and a share that stays broken is not rewritten on every tick', async () => {
    const share = mxFreshDir('share');
    const plans = path.join(share, 'plans', '1');
    const A = '7200000000020', B = '7200000000021';
    try {
        const { aData } = await mxBrokenByRace(share, plans, A, B);
        const t0 = Date.now();
        assert.strictEqual(await mxSync(B, { now: t0 }), 'same');
        assert.strictEqual(await mxSync(B, { now: t0 + 31000 }), 'same');
        assert.strictEqual(await mxSync(B, { now: t0 + 62000 }), 'repair');
        const revAfter = mxRev(plans).rev;
        const quiet = [];
        for (let s = 67000; s <= 400000; s += 5000) quiet.push(await mxSync(B, { now: t0 + s }));
        assert.ok(quiet.every(r => r === 'same'), quiet.join(','));
        assert.strictEqual(mxRev(plans).rev, revAfter, 'no more pushes');

        // The cloud keeps putting A's data.json back: a repair now and then, not every 5 s.
        const results = [];
        for (let s = 405000; s <= 405000 + 300000; s += 5000) {
            fs.writeFileSync(path.join(plans, 'files', 'data.json'), aData);
            results.push(await mxSync(B, { now: t0 + s }));
        }
        const repairs = results.filter(r => r === 'repair').length;
        assert.ok(repairs >= 1 && repairs <= 5, repairs + ' repairs in 5 minutes: ' + results.join(','));
    } finally {
        mxCleanup(A, B);
    }
});

test('multiplayer edge: the pusher goes away after the race; the others are not stuck forever', async () => {
    const share = mxFreshDir('share');
    const plans = path.join(share, 'plans', '1');
    const A = '7200000000022', B = '7200000000023';
    try {
        await mxBrokenByRace(share, plans, A, B);
        // B closed the app right after its push. A keeps ticking for ten minutes.
        const t0 = Date.now();
        const results = [];
        for (let s = 0; s <= 600000; s += 5000) results.push(await mxSync(A, { now: t0 + s }));
        assert.notStrictEqual(results[results.length - 1], 'wait', 'A waits on files only B could write: ' + [...new Set(results)].join(','));
    } finally {
        mxCleanup(A, B);
    }
});

test('multiplayer edge: a first sync put off, then the player edits the plan', async () => {
    const share = mxFreshDir('share');
    const plans = path.join(share, 'plans', '1');
    const A = '7200000000024', B = '7200000000025';
    try {
        mxFakeFarm(A, { shareDir: share, fields: [{ id: 1, crop: 'Wheat' }] });
        assert.strictEqual(await mxSync(A), 'push');
        mxFakeFarm(B, { shareDir: share, saveSource: 'shared', saveGamePath: mpCore.sharedSavePath(share), fields: [{ id: 1, crop: 'Potato' }] });

        const first = mpSyncPlan(mxFarm(B));
        await waitFor(dialogOpen, 'the first sync dialog');
        document.getElementById('app-dialog-cancel').click();
        assert.strictEqual(await first, 'first');
        await waitFor(() => !dialogOpen(), 'the dialog closed');
        assert.strictEqual(mpStatus[B].firstPending, true);

        mxEdit(B, f => { f.fields[0].crop = 'Sugarbeet'; });
        const revBefore = mxRev(plans).rev;
        assert.strictEqual(await mpSyncPlan(mxFarm(B)), 'first');
        assert.ok(!dialogOpen(), 'no window on the next tick');
        assert.strictEqual(mxRev(plans).rev, revBefore, 'nothing sent before the choice');
        assert.deepStrictEqual(mxCrops(B), ['Sugarbeet'], 'the edit stays');
        assert.strictEqual(mpStatus[B].firstPending, true);

        // The player decides: keep mine (with the edit).
        const again = mpResolveNow(mxFarm(B));
        await waitFor(dialogOpen, 'the first sync dialog again');
        document.getElementById('app-dialog-extra').click();
        assert.strictEqual(await again, 'push');
        assert.strictEqual(mpStatus[B].firstPending, false);
        assert.strictEqual(fs.readdirSync(path.join(plans, 'conflicts')).length, 1, 'A\'s plan kept aside');
        assert.strictEqual(await mxSync(A), 'pull');
        assert.deepStrictEqual(mxCrops(A), ['Sugarbeet']);
        assert.strictEqual(await mxSync(B), 'same');
        assert.strictEqual(await mxSync(A), 'same');
    } finally {
        mxCleanup(A, B);
    }
});

test('multiplayer edge: a first sync put off asks again when the host sends something new', async () => {
    const share = mxFreshDir('share');
    const A = '7200000000026', B = '7200000000027';
    try {
        mxFakeFarm(A, { shareDir: share, fields: [{ id: 1, crop: 'Wheat' }] });
        assert.strictEqual(await mxSync(A), 'push');
        mxFakeFarm(B, { shareDir: share, saveSource: 'shared', saveGamePath: mpCore.sharedSavePath(share), fields: [{ id: 1, crop: 'Potato' }] });
        const first = mpSyncPlan(mxFarm(B));
        await waitFor(dialogOpen, 'the first sync dialog');
        document.getElementById('app-dialog-cancel').click();
        assert.strictEqual(await first, 'first');
        await waitFor(() => !dialogOpen(), 'the dialog closed');

        mxEdit(A, f => { f.fields[0].crop = 'Canola'; });
        assert.strictEqual(await mxSync(A), 'push');
        const again = mpSyncPlan(mxFarm(B));
        await waitFor(dialogOpen, 'the first sync dialog for the new version');
        document.getElementById('app-dialog-confirm').click();
        assert.strictEqual(await again, 'pull');
        assert.deepStrictEqual(mxCrops(B), ['Canola']);
        assert.strictEqual(mpStatus[B].firstPending, false);
    } finally {
        mxCleanup(A, B);
    }
});
