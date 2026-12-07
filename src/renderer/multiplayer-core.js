// Multiplayer: a folder the players share (OneDrive, Google Drive, Dropbox,
// Syncthing, a network drive) carries the host's save and the farm's plan to
// everyone. No DOM here, so the tests can drive it; multiplayer.js is the UI.
//
//   <share>/share.json             what this folder is (format, map, save name) and
//                                  who sends the save now: sender { id, name, at }
//   <share>/save/<file>            copy of the save files the app reads
//   <share>/save/manifest.json     size + sha1 of every file, written LAST
//   <share>/plans/<gameFarmId>/    the plan of one farm of the game:
//       rev.json                   { rev, hash, prev, ancestors, files: { rel: sha1 }, by, at }, written LAST
//       files/<rel>                data.json (shared keys only), notes, configs, seasons
//       history/<rev>-<hash>.json  the last pushes, whole: read when files/ is a mix, and to go back to by hand
//       conflicts/<time>-<by>.json the side that lost a conflict
//
// A cloud folder brings files over one by one, so a reader may see half of a
// new save next to half of the old one. Manifest and rev.json are written last
// and list every file's hash: until all files match, the reader waits.
//
// The game's files are only read (copied from the save folder, never written).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const SHARE_FORMAT = 1;
const SHARE_FILE = 'share.json';
const SAVE_DIR = 'save';
const MANIFEST = 'manifest.json';
const PLANS_DIR = 'plans';
const HISTORY_KEEP = 20;
const CONFLICTS_KEEP = 10;
const ANCESTORS_KEEP = 200;     // hashes of earlier versions carried in rev.json

// Every file of a save the app reads. A file the save doesn't have (no Precision
// Farming, no ELS) is left out of the manifest.
const SHARED_SAVE_FILES = [
    'careerSavegame.xml', 'environment.xml', 'farms.xml', 'fields.xml', 'farmland.xml', 'economy.xml',
    'vehicles.xml', 'placeables.xml', 'items.xml', 'els_loans.xml', 'bankCredit.xml', 'leaseDeals.xml',
    'fieldLeasingAgreements.xml', 'precisionFarming.xml', 'precisionFarming_soilMap.grle',
    'precisionFarming_phMap.grle', 'precisionFarming_nitrogenMap.grle', 'cropDependentRolling.xml',
    'MoistureSystem.xml', 'afcConsumptionScaling.xml'
];

// Keys of data.json that belong to one computer: where its save is, how it
// syncs, which farm of the game it is. Never sent, never taken from the share.
const LOCAL_FARM_KEYS = [
    'id', 'folderName', 'isDevFarm', 'saveGamePath', 'monthlySavePath', 'saveSource', 'shareDir', 'room', 'ftp', 'mpMemberId', 'mpOwnSavePath',
    'autoSync', 'gameFarmId', 'gameFarmConfirmed', 'seasonHintYear', 'seasonHintSeason', 'lastEdited'
];

// Files of the farm folder that make up the plan. monthly.json and field_log.json
// are worked out from the save by every player's app alike, backups are local.
function isPlanFile(rel) {
    const r = rel.replace(/\\/g, '/');
    if (['data.json', 'notes.json', 'crops_config.json', 'animal_needs_config.json'].includes(r)) return true;
    return /^seasons\/season_\d+\.json$/.test(r);
}

function sha1(buf) {
    return crypto.createHash('sha1').update(buf).digest('hex');
}

// Same content, same text, whatever order the keys were written in.
function canonical(value) {
    if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
    if (value && typeof value === 'object') {
        return '{' + Object.keys(value).sort().filter(k => value[k] !== undefined)
            .map(k => JSON.stringify(k) + ':' + canonical(value[k])).join(',') + '}';
    }
    return JSON.stringify(value === undefined ? null : value);
}

function hashJson(value) {
    return sha1(canonical(value));
}

function readJson(file) {
    try { return JSON.parse(fs.readFileSync(file, 'utf-8')); } catch (e) { return null; }
}

// Write through a temporary file, so a reader never meets half a file.
function writeAtomic(file, data) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = file + '.' + process.pid + '.tmp';
    fs.writeFileSync(tmp, data);
    fs.renameSync(tmp, file);
}

function writeJsonAtomic(file, value) {
    writeAtomic(file, JSON.stringify(value, null, 2));
}

function safeRel(rel) {
    const n = String(rel).replace(/\\/g, '/');
    return n && !n.startsWith('/') && !/^[A-Za-z]:/.test(n) && !n.split('/').some(s => s === '..' || s === '' || s === '.');
}

function safeGameFarmId(id) {
    const s = String(id == null ? '1' : id);
    return /^\d{1,4}$/.test(s) ? s : '1';
}

// --- The share ---------------------------------------------------------------

function readShare(dir) {
    const s = dir ? readJson(path.join(dir, SHARE_FILE)) : null;
    return s && s.format >= 1 ? s : null;
}

// A folder can be a share when it is one already or holds nothing of ours yet.
// sender: who sends the save from now on (the one sharing it); without it the
// share keeps the sender it has.
function createShare(dir, { mapTitle = '', saveName = '', by = '', sender = null, now = Date.now() } = {}) {
    const old = readShare(dir);
    const share = { format: SHARE_FORMAT, app: 'Farmer Planner', mapTitle, saveName, createdBy: (old && old.createdBy) || by, createdAt: (old && old.createdAt) || new Date(now).toISOString() };
    if (sender) share.sender = { id: String(sender.id), name: String(sender.name || '').slice(0, 40), at: new Date(now).toISOString() };
    else if (old && old.sender) share.sender = old.sender;
    writeJsonAtomic(path.join(dir, SHARE_FILE), share);
    return share;
}

// Players taking turns: whoever plays next sends the save, the others read it.
function setSender(dir, { id, name = '', now = Date.now() }) {
    const share = readShare(dir);
    if (!share) throw new Error('noshare');
    share.sender = { id: String(id), name: String(name).slice(0, 40), at: new Date(now).toISOString() };
    writeJsonAtomic(path.join(dir, SHARE_FILE), share);
    return share;
}

// The day of the game a save is at (environment.xml), or null.
function saveGameDay(saveDir) {
    try {
        const m = fs.readFileSync(path.join(saveDir, 'environment.xml'), 'utf-8').match(/<currentDay[^>]*>\s*(\d+)\s*</i);
        return m ? parseInt(m[1], 10) : null;
    } catch (e) { return null; }
}

// --- The save ----------------------------------------------------------------

function sharedSavePath(dir) {
    return path.join(dir, SAVE_DIR, 'careerSavegame.xml');
}

// The manifest of the copy in the share as it is, without checking the files.
function readManifest(shareDir) {
    return readJson(path.join(shareDir, SAVE_DIR, MANIFEST));
}

// Copies the save into the share; only files whose content moved. The manifest
// goes last. Returns { copied: [names], manifest } (copied empty: nothing new).
// byId: the sender, so a copy someone else put there is known as theirs.
function copySaveToShare(saveDir, shareDir, { by = '', byId = '', now = Date.now() } = {}) {
    const dest = path.join(shareDir, SAVE_DIR);
    const old = readJson(path.join(dest, MANIFEST)) || { files: {} };
    const files = {};
    const copied = [];
    SHARED_SAVE_FILES.forEach(name => {
        let buf;
        try { buf = fs.readFileSync(path.join(saveDir, name)); } catch (e) { return; }
        const entry = { size: buf.length, sha1: sha1(buf) };
        files[name] = entry;
        const prev = old.files && old.files[name];
        const target = path.join(dest, name);
        let onDisk = null;
        try { onDisk = fs.statSync(target).size; } catch (e) { /* not there yet */ }
        if (prev && prev.sha1 === entry.sha1 && onDisk === entry.size) return;
        writeAtomic(target, buf);
        copied.push(name);
    });
    if (!files['careerSavegame.xml']) throw new Error('nosave');
    // The manifest comes from the share, which other players write: only names
    // of our own list are ever touched.
    const removed = Object.keys(old.files || {}).filter(n => !files[n] && SHARED_SAVE_FILES.includes(n));
    removed.forEach(n => { try { fs.unlinkSync(path.join(dest, n)); } catch (e) { /* gone */ } });
    if (!copied.length && !removed.length && old.format && (old.byId || '') === byId) return { copied, manifest: old };
    const manifest = { format: SHARE_FORMAT, at: new Date(now).toISOString(), by, files };
    if (byId) manifest.byId = byId;
    const day = saveGameDay(saveDir);
    if (day != null) manifest.gameDay = day;
    writeJsonAtomic(path.join(dest, MANIFEST), manifest);
    return { copied, manifest };
}

// Whether the copy of the save is whole: every file of the manifest there with
// its size and hash. { ok, manifest, reason: 'nomanifest' | 'incomplete' }.
// sha1 is worked out again only for a file whose size or time moved.
const fileHashCache = new Map();
function fileSha1(file, st) {
    const key = file + ':' + st.mtimeMs + ':' + st.size;
    if (!fileHashCache.has(key)) {
        if (fileHashCache.size > 200) fileHashCache.clear();
        fileHashCache.set(key, sha1(fs.readFileSync(file)));
    }
    return fileHashCache.get(key);
}

function checkSharedSave(shareDir) {
    const dir = path.join(shareDir, SAVE_DIR);
    const manifest = readJson(path.join(dir, MANIFEST));
    if (!manifest || !manifest.files || !manifest.files['careerSavegame.xml']) return { ok: false, reason: 'nomanifest', manifest: null };
    for (const [name, want] of Object.entries(manifest.files)) {
        if (!SHARED_SAVE_FILES.includes(name)) continue;
        try {
            const file = path.join(dir, name);
            const st = fs.statSync(file);
            if (st.size !== want.size || fileSha1(file, st) !== want.sha1) return { ok: false, reason: 'incomplete', manifest, file: name };
        } catch (e) {
            return { ok: false, reason: 'incomplete', manifest, file: name };
        }
    }
    return { ok: true, manifest };
}

// --- The plan ----------------------------------------------------------------

function planDir(shareDir, gameFarmId) {
    return path.join(shareDir, PLANS_DIR, safeGameFarmId(gameFarmId));
}

function sharedPart(farm) {
    const out = {};
    Object.keys(farm || {}).forEach(k => { if (!LOCAL_FARM_KEYS.includes(k)) out[k] = farm[k]; });
    return out;
}

// The farm's own keys over a plan from the share.
function withLocalKeys(sharedData, localFarm) {
    const out = sharedPart(sharedData);
    LOCAL_FARM_KEYS.forEach(k => { if (localFarm && localFarm[k] !== undefined) out[k] = localFarm[k]; });
    return out;
}

// The plan files of a farm folder: { rel: value }, data.json cut to its shared part.
function collectPlan(farmDir, farm) {
    const out = {};
    const walk = (dir, rel) => {
        let entries;
        try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
        entries.forEach(e => {
            const r = rel ? rel + '/' + e.name : e.name;
            if (e.isDirectory()) walk(path.join(dir, e.name), r);
            else if (isPlanFile(r)) {
                const v = readJson(path.join(dir, e.name));
                if (v !== null) out[r] = v;
            }
        });
    };
    walk(farmDir, '');
    if (farm) out['data.json'] = farm;
    if (out['data.json']) out['data.json'] = sharedPart(out['data.json']);
    return out;
}

function hashPlan(files) {
    const hashes = {};
    Object.keys(files).sort().forEach(rel => { hashes[rel] = hashJson(files[rel]); });
    return { hash: sha1(canonical(hashes)), files: hashes };
}

function readRev(shareDir, gameFarmId) {
    return readJson(path.join(planDir(shareDir, gameFarmId), 'rev.json'));
}

// The files a rev.json lists, each with its hash, or null.
function filesOfRev(dir, rev) {
    const files = {};
    for (const [rel, want] of Object.entries(rev.files || {})) {
        if (!safeRel(rel) || !isPlanFile(rel)) continue;
        const v = readJson(path.join(dir, rel));
        if (v === null || hashJson(v) !== want) return null;
        files[rel] = v;
    }
    return files;
}

// A version of the plan kept whole in history/, by its hash: { rev, files } or null.
function historyEntry(shareDir, gameFarmId, hash) {
    if (!/^[0-9a-f]{40}$/.test(String(hash))) return null;
    const hist = path.join(planDir(shareDir, gameFarmId), 'history');
    let name;
    try { name = fs.readdirSync(hist).find(f => f.endsWith('-' + hash + '.json')); } catch (e) { return null; }
    const h = name && readJson(path.join(hist, name));
    if (!h || !h.rev || h.rev.hash !== hash || !h.files || hashPlan(h.files).hash !== hash) return null;
    return h;
}

// The plan in the share: { ok, rev, files, fromHistory } or { ok: false, reason:
// 'none' | 'incomplete' }. When files/ doesn't match rev.json yet (the cloud is
// still bringing them, or two pushes at once left a mix), the same version is
// taken whole from history/ if it is there. strict: files/ only.
function readSharedPlan(shareDir, gameFarmId, { strict = false } = {}) {
    const dir = planDir(shareDir, gameFarmId);
    const rev = readRev(shareDir, gameFarmId);
    if (!rev || !rev.files) return { ok: false, reason: 'none' };
    const files = filesOfRev(path.join(dir, 'files'), rev);
    if (files) return { ok: true, rev, files };
    const h = strict ? null : historyEntry(shareDir, gameFarmId, rev.hash);
    if (h) return { ok: true, rev, files: h.files, fromHistory: true };
    return { ok: false, reason: 'incomplete', rev };
}

// A revision's hash and the hashes of the versions it was built on, newest first.
function revLine(rev) {
    if (!rev || !rev.hash) return [];
    return [rev.hash, ...(Array.isArray(rev.ancestors) ? rev.ancestors : rev.prev ? [rev.prev] : [])];
}

// Puts the plan in the share as the next revision. `on` is the revision in the
// share this plan was built on (it holds all of it); its line goes into the new
// rev.json, so the others can tell whether their own versions are in it. A file
// is skipped only when the one in the share already holds the same content: two
// players writing at once can leave rev.json from one and a file from the other.
function writeSharedPlan(shareDir, gameFarmId, files, { by = '', now = Date.now(), on } = {}) {
    const dir = planDir(shareDir, gameFarmId);
    const old = readRev(shareDir, gameFarmId);
    const base = on === undefined ? old : on;
    const { hash, files: hashes } = hashPlan(files);
    Object.entries(files).forEach(([rel, v]) => {
        if (!safeRel(rel) || !isPlanFile(rel)) return;
        const target = path.join(dir, 'files', rel);
        const onDisk = readJson(target);
        if (onDisk !== null && hashJson(onDisk) === hashes[rel]) return;
        writeJsonAtomic(target, v);
    });
    // Season files taken away (a season deleted) go from the share too.
    Object.keys((old && old.files) || {}).filter(rel => !hashes[rel] && safeRel(rel) && isPlanFile(rel))
        .forEach(rel => { try { fs.unlinkSync(path.join(dir, 'files', rel)); } catch (e) { /* gone */ } });
    const ancestors = [...new Set(revLine(base))].filter(h => h !== hash).slice(0, ANCESTORS_KEEP);
    const rev = {
        format: SHARE_FORMAT, rev: Math.max((old && old.rev) || 0, (base && base.rev) || 0) + 1, hash,
        prev: (base && base.hash) || null, ancestors, files: hashes, by, at: new Date(now).toISOString()
    };
    writeHistory(dir, rev, files);
    writeJsonAtomic(path.join(dir, 'rev.json'), rev);
    return rev;
}

// history/<rev>-<hash>.json: two pushes of the same revision number keep a file each.
function writeHistory(dir, rev, files) {
    const hist = path.join(dir, 'history');
    try {
        writeJsonAtomic(path.join(hist, String(rev.rev).padStart(6, '0') + '-' + rev.hash + '.json'), { rev, files });
        const all = fs.readdirSync(hist).filter(f => /^\d+(-[0-9a-f]{40})?\.json$/.test(f)).sort();
        all.slice(0, Math.max(0, all.length - HISTORY_KEEP)).forEach(f => fs.unlinkSync(path.join(hist, f)));
    } catch (e) { /* history is a convenience */ }
}

function writeConflictCopy(shareDir, gameFarmId, files, { by = '', now = Date.now() } = {}) {
    const stamp = new Date(now).toISOString().replace(/[:.]/g, '-');
    const name = stamp + '-' + String(by || 'player').replace(/[^\w.-]+/g, '_').slice(0, 40) + '.json';
    const dir = path.join(planDir(shareDir, gameFarmId), 'conflicts');
    const file = path.join(dir, name);
    writeJsonAtomic(file, { by, at: new Date(now).toISOString(), files });
    // Each copy is a whole plan: the newest few, so a room doesn't fill up.
    try {
        const all = fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort();
        all.slice(0, Math.max(0, all.length - CONFLICTS_KEEP)).forEach(f => fs.unlinkSync(path.join(dir, f)));
    } catch (e) { /* the copies are a convenience */ }
    return file;
}

// --- Merging ---------------------------------------------------------------
// Three versions: base (what both had at the last sync), mine, theirs. A part
// only one side changed takes that side. Lists of things with an id (fields,
// rotations…) merge thing by thing, objects key by key. A part both changed
// differently is a conflict: { value, conflicts: [path] } with mine kept there.

function same(a, b) {
    return canonical(a) === canonical(b);
}

function idList(v) {
    return Array.isArray(v) && v.length > 0 && v.every(x => x && typeof x === 'object' && !Array.isArray(x) && x.id != null)
        && new Set(v.map(x => String(x.id))).size === v.length;
}

function isPlainObject(v) {
    return v && typeof v === 'object' && !Array.isArray(v);
}

function merge3(base, mine, theirs, at = '') {
    if (same(mine, theirs)) return { value: mine, conflicts: [] };
    if (same(base, mine)) return { value: theirs, conflicts: [] };
    if (same(base, theirs)) return { value: mine, conflicts: [] };
    if (isPlainObject(mine) && isPlainObject(theirs)) {
        const b = isPlainObject(base) ? base : {};
        const out = {};
        const conflicts = [];
        const keys = new Set([...Object.keys(b), ...Object.keys(mine), ...Object.keys(theirs)]);
        keys.forEach(k => {
            const r = merge3(b[k], mine[k], theirs[k], at ? at + '.' + k : k);
            if (r.value !== undefined) out[k] = r.value;
            conflicts.push(...r.conflicts);
        });
        return { value: out, conflicts };
    }
    if ((idList(mine) || !mine || !mine.length) && (idList(theirs) || !theirs || !theirs.length) && Array.isArray(mine) && Array.isArray(theirs)) {
        const byId = list => new Map((Array.isArray(list) && idList(list) ? list : []).map(x => [String(x.id), x]));
        const b = byId(base), m = byId(mine), t = byId(theirs);
        const order = [];
        const add = id => { if (!order.includes(id)) order.push(id); };
        mine.forEach(x => add(String(x.id)));
        theirs.forEach(x => add(String(x.id)));
        const out = [];
        const conflicts = [];
        order.forEach(id => {
            const r = merge3(b.get(id), m.get(id), t.get(id), at + '[' + id + ']');
            if (r.value !== undefined) out.push(r.value);
            conflicts.push(...r.conflicts);
        });
        return { value: out, conflicts };
    }
    return { value: mine, conflicts: [at || '(root)'] };
}

// Merges whole plans ({ rel: value }). A file one side removed is removed unless
// the other side changed it.
function mergePlans(base, mine, theirs) {
    const out = {};
    const conflicts = [];
    const rels = new Set([...Object.keys(base || {}), ...Object.keys(mine || {}), ...Object.keys(theirs || {})]);
    rels.forEach(rel => {
        const r = merge3((base || {})[rel], (mine || {})[rel], (theirs || {})[rel], rel);
        if (r.value !== undefined) out[rel] = r.value;
        conflicts.push(...r.conflicts);
    });
    return { files: out, conflicts };
}

// What one sync step should do, from the hashes alone.
//   base: hash at the last sync (null: never synced), mine: the farm folder now,
//   theirs: the share's rev.json hash (null: nothing there yet).
function syncAction(base, mine, theirs) {
    if (theirs == null) return 'push';
    if (mine === theirs) return 'same';
    if (theirs === base) return 'push';
    if (mine === base) return 'pull';
    return 'merge';
}

module.exports = {
    SHARE_FORMAT, SHARED_SAVE_FILES, LOCAL_FARM_KEYS, SAVE_DIR,
    isPlanFile, canonical, hashJson, sha1, safeRel, safeGameFarmId,
    readShare, createShare, setSender, saveGameDay, sharedSavePath, readManifest, copySaveToShare, checkSharedSave,
    planDir, sharedPart, withLocalKeys, collectPlan, hashPlan, readRev, readSharedPlan, historyEntry, revLine, writeSharedPlan, writeConflictCopy,
    merge3, mergePlans, syncAction
};
