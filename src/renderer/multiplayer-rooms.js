// Rooms on farmerplanner.pl (PO multiplayer.js): a multiplayer farm shared
// through the server in place of a folder the players sync themselves.
// The logic without the DOM is in multiplayer-server.js; this file is the
// network, the round with the server on each tick, the room section of the
// settings, creating and joining a room.
//
// farm.room = { room, memberId, host, name, tokenEnc, keyEnc, passEnc }: the
// member token, the room key and the password, encrypted by Windows
// (safeStorage, main process). They never leave this computer: not in the
// share, farm backups or diagnostics. farm.shareDir is the app's own copy of
// the room in <data>/server-shares/.
const mpRooms = require('./multiplayer-server');

const MP_ROOM_EVERY_MS = 15000;
const MP_ROOM_TIMEOUT_MS = 30000;
const MP_ROOM_MAX_ANSWER = 8 * 1024 * 1024;

let mpRoomLast = {};                // farm id -> time of the last round with the server
let mpRoomKeys = {};                // farm id -> { token, key: Buffer, password }, decrypted, in memory only
let mpRoomMembers = {};             // farm id -> members from the last round

// Network layer, swapped for the fake server by the tests.
let mpRoomNet = {
    request({ a, room, token, method = 'GET', query = {}, json, body, binary }) {
        return new Promise((resolve, reject) => {
            if (process.env.FP_TEST_TMP) { reject(new Error('No network in tests')); return; }
            const u = new URL(mpRooms.ROOM_API);
            u.searchParams.set('a', a);
            if (room) u.searchParams.set('room', room);
            Object.entries(query).forEach(([k, v]) => { if (v != null) u.searchParams.set(k, String(v)); });
            const payload = json ? Buffer.from(JSON.stringify(json)) : body || null;
            const req = require('https').request(u, {
                method,
                headers: {
                    'User-Agent': 'Farmer-Planner/' + APP_VERSION,
                    'Cache-Control': 'no-cache',
                    ...(token ? { 'X-FP-Token': token } : {}),
                    ...(payload ? { 'Content-Type': json ? 'application/json' : 'application/octet-stream', 'Content-Length': payload.length } : {})
                },
                timeout: MP_ROOM_TIMEOUT_MS
            }, res => {
                const chunks = [];
                let size = 0;
                res.on('data', c => { size += c.length; if (size > MP_ROOM_MAX_ANSWER) { req.destroy(new Error('Too large')); return; } chunks.push(c); });
                res.on('end', () => {
                    const buf = Buffer.concat(chunks);
                    if (binary && res.statusCode === 200) { resolve({ status: 200, data: buf }); return; }
                    let data = null;
                    try { data = JSON.parse(buf.toString('utf-8')); } catch (e) { /* not JSON: an error page */ }
                    resolve({ status: res.statusCode, data });
                });
                res.on('error', reject);
            });
            req.on('timeout', () => req.destroy(new Error('Timeout')));
            req.on('error', reject);
            if (payload) req.write(payload);
            req.end();
        });
    }
};

// The room's copy of a member: one folder per member, so a host and a player
// on the same computer (testing) don't share one.
function mpRoomDir(room, memberId) {
    return path.join(appDataDir, 'server-shares', room + '-' + String(memberId).slice(0, 8));
}

function mpRoomMember() {
    return { name: mpPlayerName(), version: APP_VERSION };
}

async function mpRoomSecrets(farm) {
    if (mpRoomKeys[farm.id]) return mpRoomKeys[farm.id];
    const r = farm.room || {};
    const dec = v => v ? ipcRenderer.invoke('mp-decrypt', v) : Promise.resolve('');
    const [token, key, password] = await Promise.all([dec(r.tokenEnc), dec(r.keyEnc), dec(r.passEnc)]);
    if (!token || !/^[0-9a-f]{64}$/.test(key)) return null;
    mpRoomKeys[farm.id] = { token, key: Buffer.from(key, 'hex'), password };
    return mpRoomKeys[farm.id];
}

async function mpRoomEncrypt({ token, key, password }) {
    const enc = v => ipcRenderer.invoke('mp-encrypt', v);
    return { tokenEnc: await enc(token), keyEnc: await enc(key.toString('hex')), passEnc: password ? await enc(password) : '' };
}

function mpRoomClient(farm, sec) {
    return mpRooms.roomClient(mpRoomNet, farm.room.room, sec.token);
}

// A room error in words the player knows.
function mpRoomErrorText(code, detail) {
    const keys = {
        password: 'mpRoomErrPassword', noroom: 'mpRoomErrNoRoom', badroom: 'mpRoomErrBadRoom', full: 'mpRoomErrFull',
        limit: 'mpRoomErrLimit', size: 'mpRoomErrSize', keys: 'mpRoomErrKeys', shortpassword: 'mpRoomPasswordShort', unavailable: 'mpRoomErrUnavailable'
    };
    if (code === 'disabled') return t('mpRoomErrDisabled') + (detail ? ' ' + detail : '');
    if (keys[code]) return t(keys[code]).replace('{n}', mpRooms.ROOM_PASSWORD_MIN);
    return t('mpRoomErrNetwork').replace('{error}', detail || code || '?');
}

function mpRoomErrorOf(e) {
    const info = e && e.info;
    const detail = info && typeof info === 'object' ? (info[currentLang] || info.en || '') : (e && e.message) || '';
    return { code: (e && e.code) || 'offline', text: mpRoomErrorText((e && e.code) || 'offline', detail), detail };
}

// --- The round with the server -------------------------------------------------
// -> 'later' | 'ok' | 'removed' | <error code>.

async function mpRoomSync(farm, { force = false } = {}) {
    const now = Date.now();
    if (!force && now - (mpRoomLast[farm.id] || 0) < MP_ROOM_EVERY_MS) return 'later';
    mpRoomLast[farm.id] = now;
    const sec = await mpRoomSecrets(farm);
    if (!sec) { mpSetStatus(farm, { roomError: 'keys' }); return 'keys'; }
    const client = mpRoomClient(farm, sec);
    try {
        const res = await mpRooms.mirrorStep(farm.shareDir, client, sec.key);
        const members = mpRooms.readMembers(sec.key, res.list, farm.room.memberId);
        mpRoomMembers[farm.id] = members;
        const me = members.find(m => m.me);
        if (me && (me.name !== mpPlayerName() || me.version !== APP_VERSION)) await client.member(mpRooms.sealJson(sec.key, 'member', mpRoomMember()));
        mpSetStatus(farm, { roomError: null, roomErrorText: null, roomAt: new Date().toISOString(), roomOnline: members.filter(m => m.online).length });
        const box = document.getElementById('mp-settings');
        if (box && box.offsetParent && farm.id === currentFarmId) mpRenderSettings(getCurrentFarm());
        return 'ok';
    } catch (e) {
        if (e.code === 'removed') { await mpRoomRemoved(farm); return 'removed'; }
        const err = mpRoomErrorOf(e);
        mpSetStatus(farm, { roomError: err.code, roomErrorText: err.detail });
        return err.code;
    }
}

// The host closed the room or removed this member: the farm goes on alone.
async function mpRoomRemoved(farm) {
    const wasHost = farm.room && farm.room.host;
    const fresh = getAllFarms().find(f => f.id === farm.id) || farm;
    mpDetachShare(fresh);
    await showNotice(t('mpRoomRemovedTitle'), t(wasHost ? 'mpRoomClosedBody' : 'mpRoomRemovedBody'), true);
}

// What a farm leaving a room leaves behind on this computer.
function mpRoomForget(farm, dir) {
    delete mpRoomKeys[farm.id];
    delete mpRoomMembers[farm.id];
    delete mpRoomLast[farm.id];
    const root = path.join(appDataDir, 'server-shares');
    if (dir && path.resolve(dir).startsWith(path.resolve(root) + path.sep)) {
        try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { console.warn('room folder', e); }
    }
}

// --- Settings: the room section ------------------------------------------------

function mpRoomSettingsHtml(farm, role, s) {
    const r = farm.room;
    const members = mpRoomMembers[farm.id] || [];
    const online = members.filter(m => m.online).length;
    const lines = [
        [t('mpRoomLabel'), `${mpRooms.formatRoom(r.room)}${r.name ? ' · ' + r.name : ''}`],
        [t('mpRoleLabel'), t(role === 'host' ? 'mpRoleHost' : 'mpRolePlayer')],
        [t('mpSaveLabel'), mpSaveLine(s)],
        [t('mpPlanLabel'), s.planRev ? t('mpHintPlan').replace('{name}', s.planBy || '?').replace('{ago}', mpAgo(s.planAt)) : t('mpNothingYet')]
    ];
    const pending = s.conflict ? 'mpConflictPending' : s.firstPending ? 'mpFirstPending' : '';
    const share = mpCore.readShare(farm.shareDir);
    const senderId = share && share.sender && share.sender.id;
    const memberRow = m => `<li class="mp-room-member${m.online ? ' is-online' : ''}">
            <span class="mp-room-dot" aria-hidden="true"></span>
            <span class="mp-room-member-name">${escapeHtml(m.name || '?')}</span>
            ${m.id === senderId ? `<span class="mp-room-tag">${escapeHtml(t('mpRoomSenderTag'))}</span>` : ''}
            ${m.host ? `<span class="mp-room-tag">${escapeHtml(t('mpRoomHostTag'))}</span>` : ''}
            ${m.me ? `<span class="mp-room-tag">${escapeHtml(t('mpRoomYouTag'))}</span>` : ''}
            <span class="mp-room-member-seen">${escapeHtml(m.online ? t('mpRoomOnline') : m.seen ? t('mpRoomSeen').replace('{ago}', mpAgo(m.seen)) : '')}</span>
            ${r.host && !m.me ? `<button type="button" class="mp-room-kick" data-member="${escapeHtml(m.id)}" data-name="${escapeHtml(m.name || '?')}" aria-label="${escapeHtml(t('mpRoomKickTitle').replace('{name}', m.name || '?'))}" title="${escapeHtml(t('mpRoomKickTitle').replace('{name}', m.name || '?'))}"><i class="fa-solid fa-user-xmark" aria-hidden="true"></i></button>` : ''}
        </li>`;
    return `<dl class="mp-status">${lines.map(([k, v]) => `<dt>${escapeHtml(k)}</dt><dd>${escapeHtml(v)}</dd>`).join('')}</dl>
        ${s.roomError ? `<p class="settings-hint is-error">${escapeHtml(mpRoomErrorText(s.roomError, s.roomErrorText))}</p>` : ''}
        <h4 class="hub-panel-subtitle">${escapeHtml(t('mpRoomMembersTitle').replace('{online}', online))}</h4>
        ${members.length ? `<ul class="mp-room-members">${members.map(memberRow).join('')}</ul>` : `<p class="settings-hint">${escapeHtml(t('mpRoomMembersWait'))}</p>`}
        <p class="settings-hint">${escapeHtml(t(role === 'host' ? 'mpRoomHostExplain' : 'mpRoomPlayerExplain'))}</p>
        ${pending ? `<p class="settings-hint">${escapeHtml(t(pending))}</p>` : ''}
        ${mpTakeOverHtml(role)}
        <div class="mp-actions">
            ${pending ? `<button type="button" class="settings-btn" id="mp-resolve-btn"><i class="fa-solid fa-code-merge" aria-hidden="true"></i> ${escapeHtml(t('mpResolveNow'))}</button>` : ''}
            <button type="button" class="settings-btn" id="mp-room-invite-btn"><i class="fa-solid fa-copy" aria-hidden="true"></i> ${escapeHtml(t('mpRoomCopyInvite'))}</button>
            ${r.host ? `<button type="button" class="settings-btn mp-btn-quiet" id="mp-room-password-btn"><i class="fa-solid fa-key" aria-hidden="true"></i> ${escapeHtml(t('mpRoomChangePassword'))}</button>` : ''}
            <button type="button" class="settings-btn mp-btn-quiet" id="mp-guide-btn"><i class="fa-solid fa-circle-question" aria-hidden="true"></i> ${escapeHtml(t('mpGuideBtn'))}</button>
        </div>
        <div class="mp-actions mp-actions-end">
            <button type="button" class="settings-btn reset-btn" id="mp-unshare-btn"><i class="fa-solid ${r.host ? 'fa-door-closed' : 'fa-right-from-bracket'}" aria-hidden="true"></i> ${escapeHtml(t(r.host ? 'mpRoomClose' : 'mpRoomLeave'))}</button>
        </div>`;
}

// -> true when the click was one of the room's buttons.
function mpRoomSettingsClick(e, farm) {
    if (e.target.closest('#mp-room-create-btn')) { mpRoomCreate(farm); return true; }
    if (!farm.room) return false;
    if (e.target.closest('#mp-room-invite-btn')) { mpRoomCopyInvite(farm); return true; }
    if (e.target.closest('#mp-room-password-btn')) { mpRoomChangePassword(farm); return true; }
    const kick = e.target.closest('.mp-room-kick');
    if (kick) { mpRoomKick(farm, kick.dataset.member, kick.dataset.name); return true; }
    return false;
}

// --- Creating a room (host) ----------------------------------------------------

// Easy to read out and type: 3 groups of 4 from the room alphabet, lower case.
function mpRoomSuggestPassword() {
    const bytes = require('crypto').randomBytes(12);
    const chars = Array.from(bytes, b => mpRooms.ROOM_ALPHABET[b % 32].toLowerCase()).join('');
    return chars.slice(0, 4) + '-' + chars.slice(4, 8) + '-' + chars.slice(8, 12);
}

function mpRoomPasswordField(id, value) {
    return `<label class="settings-field"><span>${escapeHtml(t('mpRoomPasswordLabel'))}</span>
        <input type="text" id="${id}" maxlength="64" value="${escapeHtml(value)}" spellcheck="false" autocomplete="off">
        <small class="settings-hint">${escapeHtml(t('mpRoomPasswordHint').replace('{n}', mpRooms.ROOM_PASSWORD_MIN))}</small></label>`;
}

function mpDialogValue(id) {
    const el = document.getElementById(id);
    return el ? el.value : '';
}

async function mpRoomCreate(farm) {
    if (!farm.saveGamePath) return;
    const info = mpMapTitleOf(farm.saveGamePath);
    const ok = await showDialog({
        title: t('mpRoomCreateTitle'),
        bodyHtml: `<p>${escapeHtml(t('mpRoomCreateIntro'))}</p>
            <label class="settings-field"><span>${escapeHtml(t('mpRoomNameLabel'))}</span><input type="text" id="mp-room-name" maxlength="60" value="${escapeHtml(info.name || farm.name || '')}"></label>
            ${mpRoomPasswordField('mp-room-pass', mpRoomSuggestPassword())}
            <p class="settings-hint mp-room-privacy">${escapeHtml(t('mpRoomPrivacy'))}</p>`,
        confirmText: t('mpRoomCreateConfirm'), cancelText: t('cancel'), icon: 'fa-door-open'
    });
    if (ok !== true) return;
    const name = mpDialogValue('mp-room-name').trim().slice(0, 60) || farm.name || '';
    const password = mpDialogValue('mp-room-pass').trim();
    if (password.length < mpRooms.ROOM_PASSWORD_MIN) { await showNotice(t('noticeErrorTitle'), mpRoomErrorText('shortpassword'), true); return; }
    if (!(await confirmGameFarm(farm))) return;

    let created;
    try {
        created = await mpRooms.createRoom(mpRoomNet, { password, card: { name, map: info.map, save: info.name, host: mpPlayerName() }, member: mpRoomMember() });
    } catch (e) {
        await showNotice(t('noticeErrorTitle'), mpRoomErrorOf(e).text, true);
        return;
    }
    const sec = { token: created.token, key: created.roomKey, password };
    const client = mpRooms.roomClient(mpRoomNet, created.room, created.token);
    const dir = mpRoomDir(created.room, created.memberId);
    let enc;
    try {
        mpCore.createShare(dir, { mapTitle: info.map, saveName: info.name, by: mpPlayerName(), sender: { id: created.memberId, name: mpPlayerName() } });
        mpCore.copySaveToShare(path.dirname(farm.saveGamePath), dir, { by: mpPlayerName(), byId: created.memberId });
        enc = await mpRoomEncrypt(sec);
    } catch (e) {
        try { await client.close(); } catch (e2) { /* the server forgets it in 60 days */ }
        try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e2) { /* nothing written */ }
        await showNotice(t('noticeErrorTitle'), t('mpShareFailed').replace('{error}', e.message), true);
        return;
    }
    farm.shareDir = dir;
    farm.room = { room: created.room, memberId: created.memberId, host: true, name, ...enc };
    if (farm.saveSource === 'shared') farm.saveSource = 'local';
    saveFarmData(farm, { touch: false, undo: false });
    mpRoomKeys[farm.id] = sec;
    mpHost = { farmId: null, seen: null, pending: null };
    mpRenderSettings(getCurrentFarm());
    mpRenderBadge();
    await mpRoomShowInvite(farm, 'mpRoomReadyTitle', 'mpRoomReadyBody');
    mpTick();
}

function mpRoomInviteText(farm, password) {
    return t('mpRoomInviteText').replace('{room}', mpRooms.formatRoom(farm.room.room)).replace('{name}', farm.room.name || '').replace('{password}', password || '?');
}

async function mpRoomCopyInvite(farm) {
    const sec = await mpRoomSecrets(farm);
    require('electron').clipboard.writeText(mpRoomInviteText(farm, sec && sec.password));
    showAutoSyncToast(t('mpRoomInviteCopied'), 2500);
}

// The room number and the password, big enough to read out on a call.
async function mpRoomShowInvite(farm, titleKey, bodyKey) {
    const sec = await mpRoomSecrets(farm);
    const done = showDialog({
        title: t(titleKey),
        bodyHtml: `<p>${escapeHtml(t(bodyKey))}</p>
            <dl class="mp-status mp-room-invite">
                <dt>${escapeHtml(t('mpRoomNumberLabel'))}</dt><dd class="mp-room-code">${escapeHtml(mpRooms.formatRoom(farm.room.room))}</dd>
                <dt>${escapeHtml(t('mpRoomPasswordLabel'))}</dt><dd class="mp-room-code">${escapeHtml((sec && sec.password) || '')}</dd>
            </dl>
            <div class="mp-actions"><button type="button" class="settings-btn" id="mp-room-invite-copy"><i class="fa-solid fa-copy" aria-hidden="true"></i> ${escapeHtml(t('mpRoomCopyInvite'))}</button></div>`,
        confirmText: t('close'), icon: 'fa-door-open'
    });
    const btn = document.getElementById('mp-room-invite-copy');
    if (btn) btn.addEventListener('click', () => mpRoomCopyInvite(farm));
    return done;
}

async function mpRoomChangePassword(farm) {
    const ok = await showDialog({
        title: t('mpRoomChangePasswordTitle'),
        bodyHtml: `<p>${escapeHtml(t('mpRoomChangePasswordBody'))}</p>${mpRoomPasswordField('mp-room-newpass', mpRoomSuggestPassword())}`,
        confirmText: t('mpRoomChangePassword'), cancelText: t('cancel'), icon: 'fa-key'
    });
    if (ok !== true) return;
    const password = mpDialogValue('mp-room-newpass').trim();
    if (password.length < mpRooms.ROOM_PASSWORD_MIN) { await showNotice(t('noticeErrorTitle'), mpRoomErrorText('shortpassword'), true); return; }
    const sec = await mpRoomSecrets(farm);
    if (!sec) { await showNotice(t('noticeErrorTitle'), mpRoomErrorText('keys'), true); return; }
    try {
        await mpRooms.changePassword(mpRoomClient(farm, sec), sec.key, password);
        sec.password = password;
        farm.room.passEnc = await ipcRenderer.invoke('mp-encrypt', password);
        saveFarmData(farm, { touch: false, undo: false });
    } catch (e) {
        if (e.code === 'removed') { await mpRoomRemoved(farm); return; }
        await showNotice(t('noticeErrorTitle'), mpRoomErrorOf(e).text, true);
        return;
    }
    await mpRoomShowInvite(farm, 'mpRoomPasswordChangedTitle', 'mpRoomChangePasswordBody');
}

async function mpRoomKick(farm, memberId, name) {
    const ok = await showConfirm({ title: t('mpRoomKickTitle').replace('{name}', name || '?'), body: t('mpRoomKickBody'), confirmText: t('mpRoomKick'), danger: true });
    if (!ok) return;
    const sec = await mpRoomSecrets(farm);
    if (!sec) { await showNotice(t('noticeErrorTitle'), mpRoomErrorText('keys'), true); return; }
    try {
        await mpRoomClient(farm, sec).kick(memberId);
    } catch (e) {
        if (e.code === 'removed') { await mpRoomRemoved(farm); return; }
        await showNotice(t('noticeErrorTitle'), mpRoomErrorOf(e).text, true);
        return;
    }
    await mpRoomSync(farm, { force: true });
    mpRenderSettings(getCurrentFarm());
}

// Host: close the room (deleted from the server). Player: leave it.
async function mpRoomStop(farm) {
    const host = farm.room.host;
    const ok = await showConfirm({ title: t(host ? 'mpRoomClose' : 'mpRoomLeave'), body: t(host ? 'mpRoomCloseBody' : 'mpRoomLeaveBody'), confirmText: t('confirm'), danger: host });
    if (!ok) return;
    const sec = await mpRoomSecrets(farm);
    if (sec) {
        try {
            const client = mpRoomClient(farm, sec);
            await (host ? client.close() : client.leave());
        } catch (e) {
            if (e.code !== 'removed') {
                // Offline: the farm can still go on alone; the server forgets the room in 60 days.
                const anyway = await showConfirm({ title: t('noticeErrorTitle'), body: mpRoomErrorOf(e).text + '\n\n' + t('mpRoomLeaveOffline'), confirmText: t('mpRoomLeaveAnyway') });
                if (!anyway) return;
            }
        }
    }
    await mpDetachWhenIdle(farm);
}

// --- Joining a room (new farm window) ------------------------------------------

// The clipboard, replaceable in tests.
let mpRoomClipboardText = () => require('electron').clipboard.readText();

// Fills both fields from an invite; false when the text isn't one.
function mpRoomFillInvite(text) {
    const inv = mpRooms.parseInvite(text);
    const room = document.getElementById('mp-join-room');
    const pass = document.getElementById('mp-join-pass');
    if (!inv || !room || !pass) return false;
    room.value = mpRooms.formatRoom(inv.room);
    if (inv.password) pass.value = inv.password;
    const note = document.getElementById('mp-join-pasted');
    if (note) note.hidden = false;
    (inv.password ? room : pass).focus();
    return true;
}

async function mpRoomJoinDialog() {
    const asked = showDialog({
        title: t('mpRoomJoinTitle'),
        bodyHtml: `<p>${escapeHtml(t('mpRoomJoinIntro'))}</p>
            <p class="settings-hint mp-join-pasted" id="mp-join-pasted" role="status" hidden><i class="fa-solid fa-paste" aria-hidden="true"></i> ${escapeHtml(t('mpRoomInvitePasted'))}</p>
            <label class="settings-field"><span>${escapeHtml(t('mpRoomNumberLabel'))}</span><input type="text" id="mp-join-room" maxlength="12" placeholder="${escapeHtml(t('mpRoomNumberPlaceholder'))}" spellcheck="false" autocomplete="off" class="mp-room-code-input"></label>
            <label class="settings-field"><span>${escapeHtml(t('mpRoomPasswordLabel'))}</span><span class="mp-pass-wrap"><input type="password" id="mp-join-pass" maxlength="64" autocomplete="off"><button type="button" class="mp-pass-toggle" id="mp-join-pass-toggle" aria-pressed="false" aria-label="${escapeHtml(t('mpShowPassword'))}" title="${escapeHtml(t('mpShowPassword'))}"><i class="fa-solid fa-eye" aria-hidden="true"></i></button></span></label>
            <p class="settings-hint mp-room-privacy">${escapeHtml(t('mpRoomPrivacy'))}</p>`,
        confirmText: t('mpRoomJoinNext'), cancelText: t('cancel'), icon: 'fa-door-open'
    });
    const first = document.getElementById('mp-join-room');
    const toggle = document.getElementById('mp-join-pass-toggle');
    if (toggle) toggle.addEventListener('click', () => {
        const pass = document.getElementById('mp-join-pass');
        const show = pass.type === 'password';
        pass.type = show ? 'text' : 'password';
        toggle.setAttribute('aria-pressed', String(show));
        toggle.querySelector('i').className = 'fa-solid ' + (show ? 'fa-eye-slash' : 'fa-eye');
        const label = t(show ? 'mpHidePassword' : 'mpShowPassword');
        toggle.title = label;
        toggle.setAttribute('aria-label', label);
    });
    // The whole invite pasted into the number fills the password too.
    if (first) first.addEventListener('paste', e => {
        const text = e.clipboardData ? e.clipboardData.getData('text') : '';
        if (!/\s/.test(text.trim()) && !/:/.test(text)) return;
        if (mpRoomFillInvite(text)) e.preventDefault();
    });
    let clip = '';
    try { clip = mpRoomClipboardText() || ''; } catch (e) { /* no clipboard: type it in */ }
    if (!mpRoomFillInvite(clip) && first) first.focus();
    const ok = await asked;
    if (ok !== true) return null;
    return { room: mpDialogValue('mp-join-room'), password: mpDialogValue('mp-join-pass') };
}

// Number + password -> the room's files on this computer -> the room card ->
// the new farm window takes it as the farm to make.
async function mpRoomJoin(input) {
    const room = mpRooms.normalizeRoom(input.room);
    if (!room) { await showNotice(t('noticeErrorTitle'), mpRoomErrorText('badroom'), true); return false; }
    showAutoSyncToast(t('mpRoomDownloading'), 3000);
    let joined;
    try {
        joined = await mpRooms.joinRoom(mpRoomNet, room, input.password, mpRoomMember());
    } catch (e) {
        await showNotice(t('noticeErrorTitle'), mpRoomErrorOf(e).text, true);
        return false;
    }
    const client = mpRooms.roomClient(mpRoomNet, room, joined.token);
    const dir = mpRoomDir(room, joined.memberId);
    const picked = { dir, room: { room, memberId: joined.memberId, host: false, name: joined.card.name || '' }, secrets: { token: joined.token, key: joined.roomKey, password: input.password } };
    let res;
    try {
        res = await mpRooms.mirrorStep(dir, client, joined.roomKey);
    } catch (e) {
        mpRoomAbandonJoin(picked);
        await showNotice(t('noticeErrorTitle'), mpRoomErrorOf(e).text, true);
        return false;
    }
    const share = mpCore.readShare(dir);
    if (!share || !mpCore.checkSharedSave(dir).manifest) {
        mpRoomAbandonJoin(picked);
        await showNotice(t('mpNoSaveYetTitle'), t('mpRoomNoSaveYet'), true);
        return false;
    }
    const members = mpRooms.readMembers(joined.roomKey, res.list, joined.memberId).filter(m => !m.me);
    const manifest = mpCore.checkSharedSave(dir).manifest;
    const card = joined.card;
    const rows = [
        [t('mpRoomNameLabel'), card.name || '?'],
        [t('mpRoomMapLabel'), card.map || share.mapTitle || '?'],
        [t('mpRoomHostLabel'), card.host || '?'],
        [t('mpRoomPlayersLabel'), members.map(m => m.name + (m.online ? ' · ' + t('mpRoomOnline') : '')).join(', ') || '–'],
        [t('mpSaveLabel'), manifest ? t('mpHintSave').replace('{name}', manifest.by || '?').replace('{ago}', mpAgo(manifest.at)) : t('mpNothingYet')]
    ];
    const ok = await showDialog({
        title: t('mpRoomCardTitle'),
        bodyHtml: `<dl class="mp-status">${rows.map(([k, v]) => `<dt>${escapeHtml(k)}</dt><dd>${escapeHtml(v)}</dd>`).join('')}</dl>`,
        confirmText: t('mpRoomJoinConfirm'), cancelText: t('cancel'), icon: 'fa-door-open'
    });
    if (ok !== true) { mpRoomAbandonJoin(picked); return false; }
    try {
        picked.room = { ...picked.room, ...(await mpRoomEncrypt(picked.secrets)) };
    } catch (e) {
        mpRoomAbandonJoin(picked);
        await showNotice(t('noticeErrorTitle'), t('mpFtpNoEncrypt'), true);
        return false;
    }
    mpDropNewFarmShare();
    mpNewFarmShare = { dir, share, room: picked.room, secrets: picked.secrets };
    newFarmSavePath = '';
    document.querySelectorAll('#new-farm-saves .save-choice').forEach(b => b.classList.remove('is-selected'));
    if (newFarmMapInput && (card.map || share.mapTitle)) newFarmMapInput.value = card.map || share.mapTitle;
    if (newFarmInput && !newFarmInput.value.trim()) newFarmInput.value = card.name || share.saveName || '';
    mpRenderNewFarmShare();
    return true;
}

// A room joined in the new farm window, but no farm made of it: leave it again.
function mpRoomAbandonJoin(picked) {
    const sec = picked.secrets;
    if (sec && sec.token) mpRooms.roomClient(mpRoomNet, picked.room.room, sec.token).leave().catch(() => { /* gone already */ });
    const root = path.join(appDataDir, 'server-shares');
    if (picked.dir && path.resolve(picked.dir).startsWith(path.resolve(root) + path.sep)) {
        try { fs.rmSync(picked.dir, { recursive: true, force: true }); } catch (e) { /* nothing there */ }
    }
}

const mpRoomJoinBtn = document.getElementById('new-farm-join-room');
if (mpRoomJoinBtn) mpRoomJoinBtn.addEventListener('click', async () => {
    const input = await mpRoomJoinDialog();
    if (input) await mpRoomJoin(input);
});
