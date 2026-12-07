// Rooms: a multiplayer farm shared through farmerplanner.pl in place of a folder
// the players sync themselves. No DOM here, so the tests can drive it;
// multiplayer.js is the UI.
//
// The server stands in for the cloud folder. Each computer keeps a copy of the
// share in <data>/server-shares/<room>/ (share.json, save/, plans/… exactly as
// in a shared folder), and mirrorStep() carries that copy to and from the
// server. Everything multiplayer-core.js does with a folder (manifest and
// rev.json written last, lineage, merging, conflicts) works on it unchanged.
//
// Encryption, end to end: the server never sees a save, a plan or a name.
//   roomKey   32 random bytes made by the host; never leaves the players' computers
//             unencrypted. Files, the room card and the member records are sealed
//             with keys taken from it (AES-256-GCM).
//   password  scrypt(password, salt) -> joinToken (the server keeps its sha256) and
//             passKey, which wraps roomKey ("wrap", kept by the server). A new
//             password re-wraps the same roomKey: nothing is encrypted again.
//   token     a member's own random key for the server, handed out on joining;
//             removing a member revokes it.
// File names on the server are HMACs of the paths; the path itself travels
// inside the sealed blob and is checked against the name on the way back.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');
const mpCore = require('./multiplayer-core');

const ROOM_FORMAT = 1;
const ROOM_API = 'https://farmerplanner.pl/sync/api.php';
const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';   // no 0/O, 1/I
const ROOM_PASSWORD_MIN = 8;
const ROOM_ONLINE_MS = 60000;
const MIRROR_STATE = '.room-mirror.json';
const BLOB_MAGIC = Buffer.from('FPR1');
const SCRYPT_OPTS = { N: 1 << 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

// --- Room number ---------------------------------------------------------------

// "k7m 2qx", "K7M-2QX" -> "K7M2QX"; anything else -> null.
function normalizeRoom(input) {
    const s = String(input || '').toUpperCase().replace(/[\s-]+/g, '');
    return s.length === 6 && [...s].every(c => ROOM_ALPHABET.includes(c)) ? s : null;
}

function formatRoom(room) {
    return room ? room.slice(0, 3) + '-' + room.slice(3) : '';
}

// The invite as the host's app copies it, in any of its languages ("… room
// K7M-2QX (name), password: abcd-efgh-jkmn. Join in …"), pasted on Discord and
// copied back. -> { room, password } or null when the text holds no room number.
function parseInvite(text) {
    const s = String(text || '').slice(0, 2000);
    const code = s.match(/(?:^|[^A-Za-z0-9])([A-Za-z2-9]{3}-[A-Za-z2-9]{3})(?![A-Za-z0-9])/);
    const room = code && normalizeRoom(code[1]);
    if (!room) return null;
    const after = s.slice(code.index + code[0].length);
    // After the word for password, up to the full stop that ends the sentence;
    // without the word, after the last colon.
    const pass = after.match(/(?:password|hasło|passwort)\s*:\s*(.+?)(?:\.\s+\S[^]*|\.?\s*)$/i)
        || after.match(/:\s*(\S+?)\.?(?:\s|$)/);
    return { room, password: pass ? pass[1].trim() : '' };
}

// --- Errors --------------------------------------------------------------------
// code: 'removed' (token revoked or room gone), 'password', 'noroom', 'full',
// 'limit', 'size', 'host', 'disabled', 'conflict', 'badroom', 'badblob', 'http'.

class RoomError extends Error {
    constructor(code, message, extra = {}) {
        super(message || code);
        this.code = code;
        Object.assign(this, extra);
    }
}

// A server answer -> its data, or a RoomError.
function checkAnswer(res, { auth = true } = {}) {
    if (res && res.status === 200) return res.data;
    const err = res && res.data && !Buffer.isBuffer(res.data) ? res.data : {};
    const status = res ? res.status : 0;
    let code = typeof err.error === 'string' ? err.error : 'http';
    // Not our API answering at all (a 404 page, a proxy error): the rooms server isn't there.
    if (code === 'http' && (status === 404 || status >= 500) && status !== 503) code = 'unavailable';
    else if (status === 401 || (auth && (code === 'noroom' || status === 410))) code = 'removed';
    else if (status === 409) code = 'conflict';
    else if (status === 429) code = 'limit';
    else if (status === 413 || status === 507) code = 'size';
    else if (status === 503) code = 'disabled';
    return Promise.reject(new RoomError(code, 'HTTP ' + status + (err.error ? ' ' + err.error : ''), { status, ver: err.ver, info: err.message }));
}

// --- Crypto --------------------------------------------------------------------

function subKey(roomKey, label) {
    return crypto.createHmac('sha256', roomKey).update('fp-room|' + label).digest();
}

function seal(key, plain, aad) {
    const iv = crypto.randomBytes(12);
    const c = crypto.createCipheriv('aes-256-gcm', key, iv);
    c.setAAD(Buffer.from(String(aad)));
    const ct = Buffer.concat([c.update(plain), c.final()]);
    return Buffer.concat([BLOB_MAGIC, iv, c.getAuthTag(), ct]);
}

function unseal(key, blob, aad) {
    if (!Buffer.isBuffer(blob) || blob.length < 32 || !blob.subarray(0, 4).equals(BLOB_MAGIC)) throw new RoomError('badblob');
    const d = crypto.createDecipheriv('aes-256-gcm', key, blob.subarray(4, 16));
    d.setAAD(Buffer.from(String(aad)));
    d.setAuthTag(blob.subarray(16, 32));
    try { return Buffer.concat([d.update(blob.subarray(32)), d.final()]); } catch (e) { throw new RoomError('badblob'); }
}

function sealJson(roomKey, label, value) {
    return seal(subKey(roomKey, label), Buffer.from(JSON.stringify(value)), label).toString('base64');
}

function unsealJson(roomKey, label, b64) {
    try { return JSON.parse(unseal(subKey(roomKey, label), Buffer.from(String(b64 || ''), 'base64'), label).toString('utf-8')); } catch (e) { return null; }
}

function derivePassword(password, saltHex) {
    return new Promise((resolve, reject) => {
        crypto.scrypt(String(password).normalize('NFC'), Buffer.from(saltHex, 'hex'), 64, SCRYPT_OPTS, (err, out) => {
            if (err) reject(err);
            else resolve({ joinToken: out.subarray(0, 32).toString('hex'), passKey: out.subarray(32) });
        });
    });
}

function wrapKey(passKey, roomKey) {
    return seal(passKey, roomKey, 'wrap').toString('base64');
}

function unwrapKey(passKey, b64) {
    try { return unseal(passKey, Buffer.from(String(b64 || ''), 'base64'), 'wrap'); } catch (e) { throw new RoomError('password'); }
}

// The server's name for a file of the share.
function fileKey(roomKey, rel) {
    return subKey(roomKey, 'name|' + rel).toString('hex').slice(0, 32);
}

// A file of the share -> what goes to the server: gzip(path length, path, content), sealed.
function encryptFile(roomKey, rel, data) {
    const name = Buffer.from(rel, 'utf-8');
    const head = Buffer.alloc(2);
    head.writeUInt16BE(name.length, 0);
    const key = fileKey(roomKey, rel);
    return { key, blob: seal(subKey(roomKey, 'files'), zlib.gzipSync(Buffer.concat([head, name, data])), key) };
}

function decryptFile(roomKey, key, blob) {
    const plain = zlib.gunzipSync(unseal(subKey(roomKey, 'files'), blob, key));
    const len = plain.readUInt16BE(0);
    const rel = plain.subarray(2, 2 + len).toString('utf-8');
    if (fileKey(roomKey, rel) !== key) throw new RoomError('badblob');
    return { rel, data: plain.subarray(2 + len) };
}

// --- What the mirror carries ---------------------------------------------------

function isMirrorRel(rel) {
    if (!mpCore.safeRel(rel)) return false;
    if (rel === 'share.json') return true;
    const save = rel.match(/^save\/([^/]+)$/);
    if (save) return save[1] === 'manifest.json' || mpCore.SHARED_SAVE_FILES.includes(save[1]);
    const plan = rel.match(/^plans\/\d{1,4}\/(.+)$/);
    if (!plan) return false;
    const r = plan[1];
    if (r === 'rev.json') return true;
    if (r.startsWith('files/')) return mpCore.isPlanFile(r.slice(6));
    return /^(history|conflicts)\/[\w.-]+\.json$/.test(r);
}

// Written last both ways, and only over the version this computer last saw.
function isMarker(rel) {
    return rel === 'save/manifest.json' || /^plans\/\d{1,4}\/rev\.json$/.test(rel);
}

// A folder that can't be read now (OneDrive or antivirus holding it) stops
// the round: its files would look deleted and go from the server for everyone.
function walkMirror(dir) {
    const out = {};
    const walk = (abs, rel) => {
        let entries;
        try { entries = fs.readdirSync(abs, { withFileTypes: true }); } catch (e) {
            if (e.code === 'ENOENT') return;   // not there (yet): nothing in it
            throw new RoomError('localread', 'Could not read ' + (rel || dir) + ': ' + e.code);
        }
        entries.forEach(e => {
            const r = rel ? rel + '/' + e.name : e.name;
            if (e.isDirectory()) walk(path.join(abs, e.name), r);
            else if (isMirrorRel(r)) out[r] = path.join(abs, e.name);
        });
    };
    walk(dir, '');
    return out;
}

function readMirrorState(dir) {
    let s = null;
    try { s = JSON.parse(fs.readFileSync(path.join(dir, MIRROR_STATE), 'utf-8')); } catch (e) { /* first step */ }
    return s && s.files && typeof s.files === 'object' ? s : { ver: 0, files: {} };
}

function writeMirrorState(dir, st) {
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, MIRROR_STATE);
    fs.writeFileSync(file + '.tmp', JSON.stringify(st));
    fs.renameSync(file + '.tmp', file);
}

function writeAtomic(file, data) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = file + '.' + process.pid + '.tmp';
    fs.writeFileSync(tmp, data);
    fs.renameSync(tmp, file);
}

// --- The server ----------------------------------------------------------------
// net.request({ a, room, token, method, query, json, body, binary }) -> { status, data }
// (data: Buffer when binary and 200, else parsed JSON or null). Swapped in the tests.

function roomClient(net, room, token) {
    const call = (a, opts = {}) => net.request({ a, room, token, method: 'GET', ...opts });
    return {
        list: since => call('list', { query: { since: since || 0 } }).then(checkAnswer),
        get: key => call('get', { query: { key }, binary: true }).then(checkAnswer),
        put: (key, blob, ifVer) => call('put', { method: 'POST', query: ifVer == null ? { key } : { key, ifVer }, body: blob }).then(checkAnswer),
        del: key => call('del', { method: 'POST', query: { key } }).then(checkAnswer),
        member: blob => call('member', { method: 'POST', json: { blob } }).then(checkAnswer),
        card: card => call('card', { method: 'POST', json: { card } }).then(checkAnswer),
        password: body => call('password', { method: 'POST', json: body }).then(checkAnswer),
        kick: memberId => call('kick', { method: 'POST', json: { memberId } }).then(checkAnswer),
        leave: () => call('leave', { method: 'POST' }).then(checkAnswer),
        close: () => call('close', { method: 'POST' }).then(checkAnswer)
    };
}

// The host makes a room. card: { name, map, save, host }, member: { name, version }.
// -> { room, memberId, token, roomKey }.
async function createRoom(net, { password, card, member }) {
    if (String(password || '').length < ROOM_PASSWORD_MIN) throw new RoomError('shortpassword');
    const salt = crypto.randomBytes(16).toString('hex');
    const { joinToken, passKey } = await derivePassword(password, salt);
    const roomKey = crypto.randomBytes(32);
    const res = await net.request({
        a: 'create', method: 'POST',
        json: { format: ROOM_FORMAT, joinToken, salt, wrap: wrapKey(passKey, roomKey), card: sealJson(roomKey, 'card', card), member: sealJson(roomKey, 'member', member) }
    }).then(r => checkAnswer(r, { auth: false }));
    return { room: res.room, memberId: res.memberId, token: res.token, roomKey };
}

// A player joins with the number and the password.
// -> { room, memberId, token, roomKey, card, members, now }.
async function joinRoom(net, roomInput, password, member) {
    const room = normalizeRoom(roomInput);
    if (!room) throw new RoomError('badroom');
    const { salt } = await net.request({ a: 'salt', room }).then(r => checkAnswer(r, { auth: false }));
    const { joinToken, passKey } = await derivePassword(password, salt);
    const res = await net.request({ a: 'join', room, method: 'POST', json: { joinToken } }).then(r => checkAnswer(r, { auth: false }));
    const roomKey = unwrapKey(passKey, res.wrap);
    const client = roomClient(net, room, res.token);
    await client.member(sealJson(roomKey, 'member', member));
    return { room, memberId: res.memberId, token: res.token, roomKey, card: unsealJson(roomKey, 'card', res.card) || {} };
}

// The host sets a new password: the same roomKey, wrapped anew.
async function changePassword(client, roomKey, password) {
    if (String(password || '').length < ROOM_PASSWORD_MIN) throw new RoomError('shortpassword');
    const salt = crypto.randomBytes(16).toString('hex');
    const { joinToken, passKey } = await derivePassword(password, salt);
    return client.password({ joinToken, salt, wrap: wrapKey(passKey, roomKey) });
}

// Members as the app shows them: [{ id, host, seen, online, name, version, me }].
function readMembers(roomKey, list, me) {
    const now = list.now ? list.now * 1000 : Date.now();
    return (list.members || []).map(m => {
        const info = unsealJson(roomKey, 'member', m.blob) || {};
        const seen = (m.seen || 0) * 1000;
        return {
            id: m.id, host: !!m.host, seen: seen ? new Date(seen).toISOString() : null,
            online: !!seen && now - seen < ROOM_ONLINE_MS,
            name: String(info.name || '').slice(0, 40), version: String(info.version || '').slice(0, 20), me: m.id === me
        };
    }).sort((a, b) => (b.host - a.host) || a.name.localeCompare(b.name));
}

// --- The mirror ----------------------------------------------------------------

// One round with the server: the files this computer changed go up (markers
// last, each only over the version it last saw: when someone was quicker, ours
// stays local and is overwritten by theirs on the way down, which the folder
// logic sees as a push that did not land), then the files others changed come
// down (markers last). -> { pushed, pulled, removed, conflict, list }.
async function mirrorStep(dir, client, roomKey) {
    const st = readMirrorState(dir);
    const out = { pushed: [], pulled: [], removed: [], conflict: false, list: null };
    const local = walkMirror(dir);
    const sha = {};
    const dirty = Object.keys(local).filter(rel => {
        let stat;
        try { stat = fs.statSync(local[rel]); } catch (e) { return false; }
        const was = st.files[rel];
        if (was && was.size === stat.size && was.mtime === stat.mtimeMs) return false;
        const buf = fs.readFileSync(local[rel]);
        sha[rel] = { sha: mpCore.sha1(buf), buf, size: stat.size, mtime: stat.mtimeMs };
        if (was && was.sha === sha[rel].sha) { was.size = stat.size; was.mtime = stat.mtimeMs; return false; }
        return true;
    });
    dirty.sort((a, b) => isMarker(a) - isMarker(b));

    for (const rel of dirty) {
        const { key, blob } = encryptFile(roomKey, rel, sha[rel].buf);
        const was = st.files[rel];
        try {
            const res = await client.put(key, blob, isMarker(rel) ? ((was && was.ver) || 0) : null);
            st.files[rel] = { key, ver: res.ver, sha: sha[rel].sha, size: sha[rel].size, mtime: sha[rel].mtime };
            out.pushed.push(rel);
        } catch (e) {
            if (e.code !== 'conflict') { writeMirrorState(dir, st); throw e; }
            out.conflict = true;
        }
    }
    // Files gone here (old history, a season deleted) go from the server too.
    for (const rel of Object.keys(st.files)) {
        if (local[rel] || isMarker(rel) || !st.files[rel].ver) continue;
        try { await client.del(st.files[rel].key); } catch (e) { if (e.code !== 'conflict') { writeMirrorState(dir, st); throw e; } }
        delete st.files[rel];
    }

    const list = await client.list(0);
    out.list = list;
    const byKey = {};
    Object.entries(st.files).forEach(([rel, f]) => { byKey[f.key] = rel; });
    // An answer without the list (a proxy's page, another API) would look like
    // every file is gone and delete them here.
    if (!list || typeof list.files !== 'object' || list.files === null) throw new RoomError('badlist', 'The server sent no file list');
    const remote = list.files;
    const later = [];
    for (const [key, info] of Object.entries(remote)) {
        if (!/^[0-9a-f]{32}$/.test(key)) continue;
        const known = byKey[key];
        if (known && st.files[known].ver === info.ver) continue;
        let file;
        try { file = decryptFile(roomKey, key, await client.get(key)); } catch (e) {
            if (e.code === 'removed' || e.code === 'disabled') { writeMirrorState(dir, st); throw e; }
            continue;   // gone meanwhile, or not ours to read: the next round
        }
        if (!isMirrorRel(file.rel)) continue;
        const entry = { rel: file.rel, data: file.data, key, ver: info.ver };
        if (isMarker(file.rel)) later.push(entry); else write(entry);
    }
    later.forEach(write);
    function write(e) {
        const abs = path.join(dir, ...e.rel.split('/'));
        writeAtomic(abs, e.data);
        const stat = fs.statSync(abs);
        st.files[e.rel] = { key: e.key, ver: e.ver, sha: mpCore.sha1(e.data), size: stat.size, mtime: stat.mtimeMs };
        out.pulled.push(e.rel);
    }
    // Files someone else took away.
    Object.keys(st.files).forEach(rel => {
        const f = st.files[rel];
        if (!f.ver || remote[f.key]) return;
        try { fs.unlinkSync(path.join(dir, ...rel.split('/'))); } catch (e) { /* gone */ }
        delete st.files[rel];
        out.removed.push(rel);
    });
    st.ver = list.ver || st.ver;
    writeMirrorState(dir, st);
    return out;
}

module.exports = {
    ROOM_FORMAT, ROOM_API, ROOM_ALPHABET, ROOM_PASSWORD_MIN, ROOM_ONLINE_MS, MIRROR_STATE,
    RoomError, checkAnswer, normalizeRoom, formatRoom, parseInvite,
    sealJson, unsealJson, derivePassword, wrapKey, unwrapKey, fileKey, encryptFile, decryptFile,
    isMirrorRel, isMarker, roomClient, createRoom, joinRoom, changePassword, readMembers, mirrorStep
};
