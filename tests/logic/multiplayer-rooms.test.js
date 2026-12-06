// Multiplayer rooms on farmerplanner.pl: the server is the fake one in
// tests/fake-room-server.js (the same actions and checks as the site's api.php).

const { makeServer: rmMakeServer } = require(path.join(__dirname, '..', '..', 'tests', 'fake-room-server'));
const RM_ROOT = () => path.join(appDataDir, '..', 'rooms-test');

function rmSave(dir, { day = 10 } = {}) {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'careerSavegame.xml'), `<careerSavegame><settings><savegameName>Green Valley</savegameName><mapTitle>Riverbend</mapTitle></settings><statistics><money>1000</money></statistics><day>${day}</day></careerSavegame>`);
    fs.writeFileSync(path.join(dir, 'farms.xml'), '<farms><farm farmId="1" name="Green Valley" money="1000"/></farms>');
    fs.writeFileSync(path.join(dir, 'fields.xml'), '<fields/>');
    fs.writeFileSync(path.join(dir, 'environment.xml'), `<environment><currentDay>${day}</currentDay></environment>`);
}

function rmFarm(id, data) {
    const dir = path.join(appDataDir, id);
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(path.join(dir, 'seasons'), { recursive: true });
    const farm = { id, folderName: id, name: 'Room farm', lastEdited: new Date().toISOString(), currentSeason: 1, yearNumber: 1, fieldSizes: {}, fields: [], ...data };
    fs.writeFileSync(path.join(dir, 'data.json'), JSON.stringify(farm, null, 2));
    fs.writeFileSync(path.join(dir, 'seasons', 'season_1.json'), JSON.stringify({ season: 1, fields: [] }));
    return farm;
}

const rmGet = id => getAllFarms().find(f => f.id === id);

// Answers a dialog and waits until it has closed, so the next wait doesn't catch it.
async function rmAnswer(button = 'confirm') {
    const text = await answerDialog(button);
    await waitFor(() => !dialogOpen(), 'the dialog closed');
    return text;
}

function rmEdit(id, change) {
    const farm = rmGet(id);
    change(farm);
    saveFarmData(farm);
}

// Every blob on the server, as text: nothing of the farm may be readable there.
function rmServerText(srv) {
    let out = '';
    srv.rooms.forEach(room => {
        Object.values(room.blobs).forEach(b => { out += b.toString('latin1'); });
        out += JSON.stringify({ ...room, blobs: null });
    });
    return out;
}

// The host makes a room through its dialogs. -> { room, password }.
async function rmCreate(id, password = 'meadow-barn-42') {
    const done = mpRoomCreate(rmGet(id));
    await waitFor(() => dialogOpen() && document.getElementById('mp-room-pass'), 'the create room dialog');
    document.getElementById('mp-room-name').value = 'Coop on Riverbend';
    document.getElementById('mp-room-pass').value = password;
    document.getElementById('app-dialog-confirm').click();
    await waitFor(() => dialogOpen() && document.querySelector('.mp-room-invite'), 'the invite window', 15000);
    const codes = [...document.querySelectorAll('.mp-room-code')].map(e => e.textContent);
    document.getElementById('app-dialog-confirm').click();
    await done;
    await waitFor(() => !dialogOpen(), 'the invite window closed');
    return { room: codes[0], password: codes[1] };
}

// A player joins through the join window and the room card; the new farm is made
// the way the new farm window makes it.
async function rmJoin(id, invite) {
    const joining = mpRoomJoin(invite);
    await waitFor(() => dialogOpen() && document.getElementById('app-dialog-title').textContent === t('mpRoomCardTitle'), 'the room card', 15000);
    const card = document.getElementById('app-dialog-html').textContent;
    document.getElementById('app-dialog-confirm').click();
    assert.strictEqual(await joining, true);
    const farm = rmFarm(id, {});
    assert.strictEqual(mpApplyNewFarmShare(farm), true);
    saveFarmData(farm, { touch: false, undo: false });
    mpWriteState(rmGet(id), { ...mpReadState(rmGet(id)), pendingJoin: 'pull' });
    return card;
}

async function rmWithServer(run) {
    const was = mpRoomNet;
    const srv = rmMakeServer();
    mpRoomNet = srv;
    try { await run(srv); } finally {
        mpRoomNet = was;
        fs.rmSync(RM_ROOT(), { recursive: true, force: true });
        fs.rmSync(path.join(appDataDir, 'server-shares'), { recursive: true, force: true });
    }
}

test('rooms: a host creates a room, a player joins with number and password, the plan goes both ways', async () => {
    const A = '7200000000001', B = '7200000000002';
    await rmWithServer(async srv => {
        try {
            const save = path.join(RM_ROOT(), 'host', 'savegame1');
            rmSave(save);
            rmFarm(A, { saveGamePath: path.join(save, 'careerSavegame.xml'), fields: [{ id: 1, crop: 'Wheat' }, { id: 2, crop: 'Barley' }] });

            const invite = await rmCreate(A);
            assert.ok(/^[A-Z2-9]{3}-[A-Z2-9]{3}$/.test(invite.room), invite.room);
            assert.strictEqual(invite.password, 'meadow-barn-42');
            const host = rmGet(A);
            assert.strictEqual(host.room.host, true);
            assert.ok(host.shareDir.startsWith(path.join(appDataDir, 'server-shares')));
            const onDisk = fs.readFileSync(path.join(appDataDir, A, 'data.json'), 'utf-8');
            assert.ok(!onDisk.includes(mpRoomKeys[A].token) && !onDisk.includes('meadow-barn-42'), 'the token and the password are kept encrypted');

            // The host's tick: the save and the plan go up.
            assert.strictEqual(await mpSyncPlan(rmGet(A), { ask: false }), 'push');
            assert.strictEqual(await mpRoomSync(rmGet(A), { force: true }), 'ok');
            const text = rmServerText(srv);
            ['Wheat', 'Riverbend', 'Green Valley', 'Coop on Riverbend', 'meadow-barn-42'].forEach(s => assert.ok(!text.includes(s), 'the server can read ' + s));

            // A wrong password is turned away with words the player knows.
            const wrong = mpRoomJoin({ room: invite.room, password: 'not-the-password' });
            { const got = await rmAnswer(); assert.ok(got.includes(t('mpRoomErrPassword')), got); }
            assert.strictEqual(await wrong, false);

            const card = await rmJoin(B, invite);
            assert.ok(card.includes('Coop on Riverbend') && card.includes('Riverbend'), card);
            assert.strictEqual(rmGet(B).saveSource, 'shared');
            assert.ok(mpCore.checkSharedSave(rmGet(B).shareDir).ok, 'the save came down whole');
            assert.strictEqual(await mpSyncPlan(rmGet(B), { ask: false }), 'pull');
            assert.deepStrictEqual(rmGet(B).fields.map(f => f.crop), ['Wheat', 'Barley']);

            // B changes a field -> up -> A takes it.
            rmEdit(B, f => { f.fields[1].crop = 'Oat'; });
            assert.strictEqual(await mpSyncPlan(rmGet(B), { ask: false }), 'push');
            assert.strictEqual(await mpRoomSync(rmGet(B), { force: true }), 'ok');
            assert.strictEqual(await mpRoomSync(rmGet(A), { force: true }), 'ok');
            assert.strictEqual(await mpSyncPlan(rmGet(A), { ask: false }), 'pull');
            assert.strictEqual(rmGet(A).fields[1].crop, 'Oat');

            // Both change different fields at once: the second one up loses rev.json, then merges.
            rmEdit(A, f => { f.fields[0].crop = 'Canola'; });
            rmEdit(B, f => { f.fields[1].crop = 'Rye'; });
            await mpSyncPlan(rmGet(A), { ask: false });
            await mpSyncPlan(rmGet(B), { ask: false });
            await mpRoomSync(rmGet(A), { force: true });
            await mpRoomSync(rmGet(B), { force: true });
            assert.strictEqual(await mpSyncPlan(rmGet(B), { ask: false }), 'merge');
            await mpRoomSync(rmGet(B), { force: true });
            await mpRoomSync(rmGet(A), { force: true });
            assert.strictEqual(await mpSyncPlan(rmGet(A), { ask: false }), 'pull');
            [A, B].forEach(id => assert.deepStrictEqual(rmGet(id).fields.map(f => f.crop), ['Canola', 'Rye'], id));

            // Who is in the room.
            const members = mpRoomMembers[A];
            assert.strictEqual(members.length, 2);
            assert.ok(members.every(m => m.online));
            assert.strictEqual(members.find(m => m.host).me, true);
            assert.strictEqual(mpStatus[A].roomOnline, 2);
            const html = mpRoomSettingsHtml(rmGet(A), 'host', mpStatus[A]);
            assert.ok(html.includes('mp-room-kick') && html.includes(invite.room), 'the host can remove the player');
            assert.ok(!mpRoomSettingsHtml(rmGet(B), 'player', mpStatus[B]).includes('mp-room-kick'), 'a player cannot');

            // Backups and diagnostics carry no keys.
            assert.deepStrictEqual(diagnostics.diagnosticsFarm(rmGet(A)).room, { room: rmGet(A).room.room, host: true });
        } finally {
            [A, B].forEach(id => fs.rmSync(path.join(appDataDir, id), { recursive: true, force: true }));
        }
    });
});

test('rooms: a new password keeps members in; a removed player and a closed room leave farms of their own', async () => {
    const A = '7200000000011', B = '7200000000012';
    await rmWithServer(async srv => {
        try {
            const save = path.join(RM_ROOT(), 'host', 'savegame1');
            rmSave(save);
            rmFarm(A, { saveGamePath: path.join(save, 'careerSavegame.xml'), fields: [{ id: 1, crop: 'Wheat' }] });
            const invite = await rmCreate(A);
            await mpSyncPlan(rmGet(A), { ask: false });
            await mpRoomSync(rmGet(A), { force: true });
            await rmJoin(B, invite);
            await mpSyncPlan(rmGet(B), { ask: false });

            // New password: B stays in, the old one no longer opens the room.
            const changing = mpRoomChangePassword(rmGet(A));
            await waitFor(() => dialogOpen() && document.getElementById('mp-room-newpass'), 'the new password dialog');
            document.getElementById('mp-room-newpass').value = 'second-pass-77';
            document.getElementById('app-dialog-confirm').click();
            await waitFor(() => dialogOpen() && document.querySelector('.mp-room-invite'), 'the new invite', 15000);
            assert.ok(document.getElementById('app-dialog-html').textContent.includes('second-pass-77'));
            document.getElementById('app-dialog-confirm').click();
            await changing;
            await waitFor(() => !dialogOpen(), 'the invite window closed');
            assert.strictEqual(await mpRoomSync(rmGet(B), { force: true }), 'ok');
            const old = mpRoomJoin(invite);
            { const got = await rmAnswer(); assert.ok(got.includes(t('mpRoomErrPassword')), got); }
            await old;

            // The server pauses rooms: the badge says so, nothing else changes.
            srv.enabled = false;
            assert.strictEqual(await mpRoomSync(rmGet(B), { force: true }), 'disabled');
            assert.strictEqual(mpStatus[B].roomError, 'disabled');
            assert.ok(rmGet(B).room, 'still in the room');
            srv.enabled = true;
            assert.strictEqual(await mpRoomSync(rmGet(B), { force: true }), 'ok');
            assert.strictEqual(mpStatus[B].roomError, null);

            // The host removes B: B's next round finds out and keeps its farm.
            const bDir = rmGet(B).shareDir;
            const memberB = rmGet(B).room.memberId;
            const kicking = mpRoomKick(rmGet(A), memberB, 'Bob');
            await rmAnswer();
            await kicking;
            const removed = mpRoomSync(rmGet(B), { force: true });
            assert.ok((await rmAnswer()).includes(t('mpRoomRemovedTitle')));
            assert.strictEqual(await removed, 'removed');
            const b = rmGet(B);
            assert.strictEqual(b.room, undefined);
            assert.strictEqual(b.shareDir, undefined);
            assert.ok(b.saveGamePath && fs.existsSync(b.saveGamePath) && b.saveGamePath.includes('last-shared-save'), 'B keeps the last copy of the save');
            assert.deepStrictEqual(b.fields.map(f => f.crop), ['Wheat']);
            assert.ok(!fs.existsSync(bDir), 'the room copy is gone');

            // The host closes the room: deleted on the server, the farm keeps its own save.
            const closing = mpRoomStop(rmGet(A));
            await rmAnswer();
            await closing;
            assert.strictEqual(srv.rooms.size, 0);
            assert.strictEqual(rmGet(A).room, undefined);
            assert.strictEqual(rmGet(A).saveGamePath, path.join(save, 'careerSavegame.xml'));
        } finally {
            [A, B].forEach(id => fs.rmSync(path.join(appDataDir, id), { recursive: true, force: true }));
        }
    });
});

test('rooms: players take turns sending the save; the others read the newest one', async () => {
    const A = '7200000000021', B = '7200000000022';
    await rmWithServer(async srv => {
        try {
            const saveA = path.join(RM_ROOT(), 'a', 'savegame1');
            const saveB = path.join(RM_ROOT(), 'b', 'savegame4');
            rmSave(saveA, { day: 40 });
            rmFarm(A, { saveGamePath: path.join(saveA, 'careerSavegame.xml'), fields: [{ id: 1, crop: 'Wheat' }] });
            const invite = await rmCreate(A);
            const share = mpCore.readShare(rmGet(A).shareDir);
            assert.strictEqual(share.sender.id, rmGet(A).room.memberId, 'the one who made the room sends the save');
            assert.strictEqual(mpCore.readManifest(rmGet(A).shareDir).gameDay, 40);
            await mpSyncPlan(rmGet(A), { ask: false });
            await mpRoomSync(rmGet(A), { force: true });
            await rmJoin(B, invite);
            await mpSyncPlan(rmGet(B), { ask: false });
            assert.strictEqual(mpRole(rmGet(B)), 'player');
            assert.ok(mpRoomSettingsHtml(rmGet(B), 'player', mpStatus[B] || {}).includes('mp-takeover-btn'), 'a player can take over');
            assert.ok(!mpRoomSettingsHtml(rmGet(A), 'host', mpStatus[A] || {}).includes('mp-takeover-btn'));

            // B played the next episode: the save B got, a day further on.
            rmSave(saveB, { day: 41 });
            fs.writeFileSync(path.join(saveB, 'farms.xml'), '<farms><farm farmId="1" name="Green Valley" money="5555"/></farms>');
            rmEdit(B, f => { f.mpOwnSavePath = path.join(saveB, 'careerSavegame.xml'); });
            const taking = mpTakeOver(rmGet(B));
            await waitFor(() => dialogOpen() && document.querySelector('.mp-takeover-saves .save-choice.is-selected'), 'the take-over window');
            assert.ok(document.getElementById('app-dialog-html').textContent.includes(t('mpSaveDay').replace('{n}', 41)), 'the day of the save is shown');
            document.getElementById('app-dialog-confirm').click();
            assert.strictEqual(await taking, true);
            const b = rmGet(B);
            assert.strictEqual(mpRole(b), 'host');
            assert.strictEqual(b.saveGamePath, path.join(saveB, 'careerSavegame.xml'));
            assert.strictEqual(mpCore.readShare(b.shareDir).sender.id, b.room.memberId);

            // A's next round: A reads B's save from now on and sends nothing.
            await mpRoomSync(rmGet(A), { force: true });
            mpCheckSender(rmGet(A));
            assert.ok((await rmAnswer()).includes(t('mpSenderChangedTitle')));
            const a = rmGet(A);
            assert.strictEqual(mpRole(a), 'player');
            assert.strictEqual(a.mpOwnSavePath, path.join(saveA, 'careerSavegame.xml'));
            assert.ok(mpCore.checkSharedSave(a.shareDir).ok, 'B\'s save came down whole');
            const manifest = mpCore.readManifest(a.shareDir);
            assert.strictEqual(manifest.gameDay, 41);
            assert.strictEqual(manifest.byId, b.room.memberId);
            assert.ok(fs.readFileSync(path.join(a.shareDir, 'save', 'farms.xml'), 'utf-8').includes('5555'));
            const members = mpRoomMembers[A] || [];
            const html = mpRoomSettingsHtml(a, 'player', mpStatus[A] || {});
            assert.ok(html.includes(t('mpRoomSenderTag')) || !members.length, 'the member list shows who sends the save');

            // A takes over with the old save (day 40): warned first.
            const back = mpTakeOver(rmGet(A));
            await waitFor(() => dialogOpen() && document.querySelector('.mp-takeover-saves .save-choice.is-selected'), 'the take-over window');
            document.getElementById('app-dialog-confirm').click();
            await waitFor(() => dialogOpen() && document.getElementById('app-dialog-title').textContent === t('mpOlderSaveTitle'), 'the older save warning');
            assert.ok(document.getElementById('app-dialog-body').textContent.includes('41'));
            document.getElementById('app-dialog-cancel').click();
            assert.strictEqual(await back, false);
            assert.strictEqual(mpRole(rmGet(A)), 'player', 'nothing changed');
            assert.strictEqual(mpCore.readShare(rmGet(A).shareDir).sender.id, b.room.memberId);

            // A newer save of A's own: A takes over, B goes back to reading.
            rmSave(saveA, { day: 42 });
            const again = mpTakeOver(rmGet(A));
            await waitFor(() => dialogOpen() && document.querySelector('.mp-takeover-saves .save-choice.is-selected'), 'the take-over window');
            document.getElementById('app-dialog-confirm').click();
            assert.strictEqual(await again, true);
            await mpRoomSync(rmGet(B), { force: true });
            mpCheckSender(rmGet(B));
            await rmAnswer();
            assert.strictEqual(mpRole(rmGet(B)), 'player');
            assert.strictEqual(mpRole(rmGet(A)), 'host');
            assert.strictEqual(mpCore.readManifest(rmGet(B).shareDir).gameDay, 42);

            // A share from before senders: its host becomes the sender.
            const dir = rmGet(A).shareDir;
            const old = JSON.parse(fs.readFileSync(path.join(dir, 'share.json'), 'utf-8'));
            delete old.sender;
            fs.writeFileSync(path.join(dir, 'share.json'), JSON.stringify(old));
            mpCheckSender(rmGet(A));
            assert.strictEqual(mpCore.readShare(dir).sender.id, rmGet(A).room.memberId);
            assert.strictEqual(mpRole(rmGet(A)), 'host');

            const text = rmServerText(srv);
            ['Riverbend', 'Green Valley', '5555', 'sender'].forEach(s => assert.ok(!text.includes(s), 'the server can read ' + s));
        } finally {
            [A, B].forEach(id => fs.rmSync(path.join(appDataDir, id), { recursive: true, force: true }));
        }
    });
});

test('multiplayer: a folder share names its sender and a player can take over', async () => {
    const A = '7200000000031', B = '7200000000032';
    const root = path.join(appDataDir, '..', 'turns-test');
    try {
        const saveA = path.join(root, 'a', 'savegame1');
        const saveB = path.join(root, 'b', 'savegame2');
        const dir = path.join(root, 'share');
        rmSave(saveA, { day: 5 });
        rmSave(saveB, { day: 6 });
        fs.mkdirSync(dir, { recursive: true });
        rmFarm(A, { saveGamePath: path.join(saveA, 'careerSavegame.xml') });
        const a = rmGet(A);
        const idA = mpMeId(a);
        mpCore.createShare(dir, { mapTitle: 'Riverbend', by: 'A', sender: { id: idA, name: 'A' } });
        mpCore.copySaveToShare(saveA, dir, { by: 'A', byId: idA });
        rmEdit(A, f => { f.shareDir = dir; });
        rmFarm(B, { shareDir: dir, saveSource: 'shared', saveGamePath: mpCore.sharedSavePath(dir), mpOwnSavePath: path.join(saveB, 'careerSavegame.xml') });
        assert.ok(rmGet(A).mpMemberId && rmGet(A).mpMemberId === idA, 'the folder id stays with the farm');

        const taking = mpTakeOver(rmGet(B));
        await waitFor(() => dialogOpen() && document.querySelector('.mp-takeover-saves .save-choice.is-selected'), 'the take-over window');
        document.getElementById('app-dialog-confirm').click();
        assert.strictEqual(await taking, true);
        assert.strictEqual(mpCore.readShare(dir).sender.id, rmGet(B).mpMemberId);
        assert.strictEqual(mpCore.readManifest(dir).gameDay, 6);

        mpCheckSender(rmGet(A));
        await rmAnswer();
        assert.strictEqual(mpRole(rmGet(A)), 'player');
        assert.strictEqual(rmGet(A).saveGamePath, mpCore.sharedSavePath(dir));
        // The farm's id and own save never leave this computer.
        assert.ok(mpCore.LOCAL_FARM_KEYS.includes('mpMemberId') && mpCore.LOCAL_FARM_KEYS.includes('mpOwnSavePath'));
    } finally {
        [A, B].forEach(id => fs.rmSync(path.join(appDataDir, id), { recursive: true, force: true }));
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('rooms: room numbers, a blob for another path, and a full room', async () => {
    const rooms = require('./multiplayer-server');
    assert.strictEqual(rooms.normalizeRoom(' k7m-2qx '), 'K7M2QX');
    assert.strictEqual(rooms.normalizeRoom('K7M-2Q0'), null, 'no zero in room numbers');
    assert.strictEqual(rooms.formatRoom('K7M2QX'), 'K7M-2QX');
    await assert.rejects(rooms.checkAnswer({ status: 404, data: null }), e => e.code === 'unavailable', 'a 404 page: no rooms server there');
    await assert.rejects(rooms.checkAnswer({ status: 404, data: { error: 'noroom' } }, { auth: false }), e => e.code === 'noroom');
    assert.ok(!mpRoomErrorText('unavailable').includes('404'));
    assert.ok(rooms.isMirrorRel('plans/1/files/seasons/season_3.json'));
    assert.ok(!rooms.isMirrorRel('plans/1/files/../../x.json'));
    assert.ok(!rooms.isMirrorRel('save/dataS.gar'));
    const key = require('crypto').randomBytes(32);
    const a = rooms.encryptFile(key, 'save/farms.xml', Buffer.from('<farms/>'));
    const b = rooms.encryptFile(key, 'share.json', Buffer.from('{}'));
    assert.throws(() => rooms.decryptFile(key, b.key, a.blob), /badblob/, 'a blob put under another name is refused');
    assert.strictEqual(rooms.decryptFile(key, a.key, a.blob).rel, 'save/farms.xml');

    const srv = rmMakeServer();
    srv.limits.members = 2;
    const host = await rooms.createRoom(srv, { password: 'long-enough-1', card: {}, member: { name: 'A' } });
    await rooms.joinRoom(srv, host.room, 'long-enough-1', { name: 'B' });
    await assert.rejects(rooms.joinRoom(srv, host.room, 'long-enough-1', { name: 'C' }), e => e.code === 'full');
    for (let i = 0; i < 10; i++) await rooms.joinRoom(srv, host.room, 'wrong-password-' + i, {}).catch(() => {});
    await assert.rejects(rooms.joinRoom(srv, host.room, 'long-enough-1', {}), e => e.code === 'limit', 'too many wrong tries');
});

test('rooms: an invite pasted on Discord fills the join window, in any language', async () => {
    for (const lang of APP_LANGUAGES) {
        const text = TRANSLATIONS[lang].mpRoomInviteText.replace('{room}', 'K7M-2QX').replace('{name}', 'Solek: our farm').replace('{password}', 'kq7m-2fxa-p9wd');
        assert.deepStrictEqual(mpRooms.parseInvite(text), { room: 'K7M2QX', password: 'kq7m-2fxa-p9wd' }, lang);
    }
    assert.deepStrictEqual(mpRooms.parseInvite('k7m-2qx'), { room: 'K7M2QX', password: '' }, 'a bare number');
    assert.strictEqual(mpRooms.parseInvite('see you at 8: bring snacks'), null);
    assert.strictEqual(mpRooms.parseInvite('room K0O-2QX'), null, '0 and O are not in room numbers');

    const was = mpRoomClipboardText;
    try {
        mpRoomClipboardText = () => TRANSLATIONS.en.mpRoomInviteText.replace('{room}', 'K7M-2QX').replace('{name}', 'x').replace('{password}', 'kq7m-2fxa-p9wd');
        let done = mpRoomJoinDialog();
        await waitFor(dialogOpen, 'the join window');
        assert.strictEqual(document.getElementById('mp-join-room').value, 'K7M-2QX');
        assert.strictEqual(document.getElementById('mp-join-pass').value, 'kq7m-2fxa-p9wd');
        assert.strictEqual(document.getElementById('mp-join-pasted').hidden, false, 'it says where the values came from');
        const eye = document.getElementById('mp-join-pass-toggle');
        eye.click();
        assert.strictEqual(document.getElementById('mp-join-pass').type, 'text');
        assert.strictEqual(eye.getAttribute('aria-pressed'), 'true');
        eye.click();
        assert.strictEqual(document.getElementById('mp-join-pass').type, 'password');
        document.getElementById('app-dialog-cancel').click();
        assert.strictEqual(await done, null);

        mpRoomClipboardText = () => 'nothing to see';
        done = mpRoomJoinDialog();
        await waitFor(dialogOpen, 'the join window');
        assert.strictEqual(document.getElementById('mp-join-room').value, '');
        assert.strictEqual(document.getElementById('mp-join-pasted').hidden, true);
        assert.ok(document.getElementById('mp-join-room').placeholder.includes('K7M-2QX'));
        // The whole invite pasted into the number fills both fields.
        const paste = new Event('paste', { bubbles: true, cancelable: true });
        paste.clipboardData = { getData: () => TRANSLATIONS.pl.mpRoomInviteText.replace('{room}', 'ABC-DEF').replace('{name}', 'x').replace('{password}', 'tajne-haslo') };
        document.getElementById('mp-join-room').dispatchEvent(paste);
        assert.ok(paste.defaultPrevented);
        assert.strictEqual(document.getElementById('mp-join-room').value, 'ABC-DEF');
        assert.strictEqual(document.getElementById('mp-join-pass').value, 'tajne-haslo');
        document.getElementById('app-dialog-cancel').click();
        await done;
    } finally { mpRoomClipboardText = was; }
});
