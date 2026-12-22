// Multiplayer (PO renderer.js): a farm shared between players through a folder
// they all sync (OneDrive, Google Drive, Dropbox, Syncthing, a network drive).
// The logic without the DOM is in multiplayer-core.js; this file is the timer,
// the settings tab, joining a shared farm, the guide and fetching a rented
// server's save over FTP.
//
// Roles of a farm with farm.shareDir:
//   host   - its save is a real one (the game's, or the copy fetched over FTP):
//            the app copies it into <share>/save after each save of the game;
//   player - its save IS <share>/save: the save sync reads it once it is whole.
// Both send and take the plan (plans/<gameFarmId>/) on every tick.
// The host is whoever share.json names as the sender: players taking turns
// hand that on ("Now I send the save…"), so a host can become a player.
// A farm in a room on farmerplanner.pl (farm.room, multiplayer-rooms.js) has
// the same shareDir: the app's own copy of the room, carried to and from the
// server around each tick.
// FTP only downloads; nothing is ever sent to the server.
const mpCore = require('./multiplayer-core');

const MP_TICK_MS = 5000;
const MP_FTP_MIN_MINUTES = 2;
const MP_FTP_DEFAULT_MINUTES = 5;

let mpBusy = false;                 // a sync step or a dialog is running
let mpHost = { farmId: null, seen: null, pending: null };
let mpStatus = {};                  // farm id -> what the settings tab and the badge show
let mpNewFarmShare = null;          // { dir, share } picked in the new farm window
let mpFtpLast = {};                 // farm id -> time of the last fetch (ms)
let mpFtpRunning = false;

function mpPlayerName() {
    const name = String(getSetting('mpPlayerName') || '').trim();
    if (name) return name.slice(0, 40);
    try { return require('os').userInfo().username || 'Player'; } catch (e) { return 'Player'; }
}

function mpRole(farm) {
    if (!farm || !farm.shareDir) return null;
    return farm.saveSource === 'shared' ? 'player' : 'host';
}

function mpSetStatus(farm, patch) {
    mpStatus[farm.id] = { ...(mpStatus[farm.id] || {}), ...patch };
    mpRenderBadge();
}

// --- Local sync state (share-state.json in the farm folder, never shared) -----
// lineage: hashes of the versions of the plan this computer sent or took, newest
//          first. A version in the share whose line (rev.json: hash + ancestors)
//          holds one of them was built on it: that one is the base for merging.
// known:   the files of the last few of them, to merge against.

const MP_LINEAGE_KEEP = 200;
const MP_KNOWN_KEEP = 4;

function mpStateFile(farm) {
    return path.join(farmDir(farm), 'share-state.json');
}

function mpReadState(farm) {
    let s = null;
    try { s = JSON.parse(fs.readFileSync(mpStateFile(farm), 'utf-8')); } catch (e) { /* none yet */ }
    const key = path.resolve(farm.shareDir || '') + '|' + gameFarmIdOf(farm);
    if (!s || s.key !== key) s = { key };
    if (!Array.isArray(s.lineage)) {
        // Written before the lineage: { base, baseFiles }.
        s.lineage = s.base ? [s.base] : [];
        s.known = s.base && s.baseFiles ? { [s.base]: s.baseFiles } : {};
    }
    if (!s.known || typeof s.known !== 'object') s.known = {};
    delete s.base; delete s.baseFiles; delete s.pushed;
    return s;
}

// A version this computer now has in common with the share.
function mpRemember(state, hash, files) {
    state.lineage = [hash, ...state.lineage.filter(h => h !== hash)].slice(0, MP_LINEAGE_KEEP);
    const known = { [hash]: files };
    Object.keys(state.known).filter(h => h !== hash).slice(0, MP_KNOWN_KEEP - 1).forEach(h => { known[h] = state.known[h]; });
    state.known = known;
    delete state.pendingJoin;
}

function mpWriteState(farm, state) {
    try { fs.writeFileSync(mpStateFile(farm), JSON.stringify(state), 'utf-8'); } catch (e) { console.warn('share-state', e); }
}

// --- The save: gate for the save sync, copy for the host ---------------------

// Whether the player's copy of the save can be read now (all files in). The save
// sync (renderer.js) asks before reading; a host's own save is always ready.
function mpSaveReady(farm) {
    if (mpRole(farm) !== 'player') return true;
    const res = mpCore.checkSharedSave(farm.shareDir);
    const m = res.manifest || {};
    if (!res.ok) {
        mpSetStatus(farm, { saveWaiting: res.reason, saveAt: m.at, saveBy: m.by, saveDay: m.gameDay });
        return false;
    }
    mpSetStatus(farm, { saveWaiting: null, saveAt: m.at, saveBy: m.by, saveDay: m.gameDay });
    return true;
}

// -> true when it copied something into the share.
function mpHostTick(farm) {
    if (mpHost.farmId !== farm.id) mpHost = { farmId: farm.id, seen: null, pending: null };
    const sig = computeSaveSignature(farm.saveGamePath);
    if (!sig) return false;
    // A copy another player sent while this one took over: this save goes again.
    const there = mpCore.readManifest(farm.shareDir);
    const foreign = !!(there && there.byId && there.byId !== mpMeId(farm));
    if (!foreign) {
        if (sig === mpHost.seen) return false;
        // The game writes its files one after another: copy once they hold still.
        if (sig !== mpHost.pending) { mpHost.pending = sig; return false; }
    }
    try {
        const res = mpCore.copySaveToShare(path.dirname(farm.saveGamePath), farm.shareDir, { by: mpPlayerName(), byId: mpMeId(farm) });
        mpHost.seen = sig;
        mpHost.pending = null;
        mpSetStatus(farm, { error: null, saveAt: res.manifest.at, saveBy: res.manifest.by, saveDay: res.manifest.gameDay, saveCopied: res.copied.length });
        return res.copied.length > 0 || foreign;
    } catch (e) {
        mpSetStatus(farm, { error: 'copy', errorText: e.message });
        return false;
    }
}

// --- Taking turns: who sends the save ----------------------------------------
// share.json names the sender. Players who take turns (each plays an episode,
// then sends the others the whole save themselves) hand it on: the one who
// plays next loads the save into the game and takes over here; every other
// app reads that copy from then on.

// Who this computer is in the share: its member id in a room, a random one of
// its own in a folder.
function mpMeId(farm) {
    if (farm.room && farm.room.memberId) return farm.room.memberId;
    if (!farm.mpMemberId) {
        farm.mpMemberId = require('crypto').randomBytes(6).toString('hex');
        saveFarmData(farm, { touch: false, undo: false });
    }
    return farm.mpMemberId;
}

// Before the host's copy: when someone else took over, this farm reads theirs.
// A share from before senders gets this host as its sender.
function mpCheckSender(farm) {
    const share = mpCore.readShare(farm.shareDir);
    if (!share || mpRole(farm) !== 'host') return;
    const me = mpMeId(farm);
    if (!share.sender || !share.sender.id) { mpCore.setSender(farm.shareDir, { id: me, name: mpPlayerName() }); return; }
    if (share.sender.id !== me) mpBecomeReader(farm, share.sender);
}

function mpBecomeReader(farm, sender) {
    farm.mpOwnSavePath = farm.saveGamePath;
    farm.saveSource = 'shared';
    farm.saveGamePath = mpCore.sharedSavePath(farm.shareDir);
    saveFarmData(farm, { touch: false, undo: false });
    mpHost = { farmId: null, seen: null, pending: null };
    mpAfterSaveSwitch(farm);
    if (typeof mpRenderSettings === 'function') mpRenderSettings(getCurrentFarm());
    showNotice(t('mpSenderChangedTitle'), t('mpSenderChangedBody').replace('{name}', sender.name || '?'));
}

// The farm reads another save now: the save sync takes it in on its next ticks.
function mpAfterSaveSwitch(farm) {
    if (currentFarmId !== farm.id) return;
    startAutoSync(farm.id);
    if (autoSyncFarmId === farm.id) autoSyncSeenSig = null;
}

// The take-over window: the game's saves of the share's map with their day of
// the game; picked is the one furthest on (on a tie, the one this farm sent last).
async function mpPickOwnSave(farm, share) {
    const map = share && share.mapTitle;
    const saves = listGameSaves().filter(s => !map || !s.map || s.map === map);
    const own = farm.mpOwnSavePath && fs.existsSync(farm.mpOwnSavePath) ? farm.mpOwnSavePath : '';
    if (own && !saves.some(s => s.file === own)) {
        const info = mpMapTitleOf(own);
        saves.unshift({ file: own, slot: null, name: info.name, map: info.map });
    }
    saves.forEach(s => { s.day = mpCore.saveGameDay(path.dirname(s.file)); });
    const ownSave = saves.find(s => s.file === own);
    const furthest = saves.reduce((best, s) => (!best || (s.day || 0) > (best.day || 0) ? s : best), ownSave || null);
    let picked = (furthest && furthest.file) || '';
    for (;;) {
        const item = s => {
            const day = s.day;
            const sub = [s.slot != null ? `savegame${s.slot}` : path.dirname(s.file), day != null ? t('mpSaveDay').replace('{n}', day) : '', s.date].filter(Boolean).join(' · ');
            return `<button type="button" class="save-choice${s.file === picked ? ' is-selected' : ''}" data-path="${escapeHtml(s.file)}">
                <span class="save-choice-title">${escapeHtml(`${s.name || t('newFarmSaveUnnamed')} · ${s.map || '?'}`)}</span><span class="save-choice-sub">${escapeHtml(sub)}</span></button>`;
        };
        const html = `<p>${escapeHtml(t('mpTakeOverBody'))}</p>
            <div class="new-farm-saves mp-takeover-saves">${saves.map(item).join('')}</div>
            ${saves.length ? '' : `<p class="settings-hint">${escapeHtml(t('mpTakeOverNone'))}</p>`}`;
        const done = showDialog({ title: t('mpTakeOverTitle'), bodyHtml: html, confirmText: t('mpTakeOverConfirm'), cancelText: t('cancel'), extraText: t('mpTakeOverBrowse'), extraQuiet: true, icon: 'fa-right-left' });
        const box = document.getElementById('app-dialog-html');
        if (box) box.querySelectorAll('.save-choice').forEach(b => b.addEventListener('click', () => {
            picked = b.dataset.path;
            box.querySelectorAll('.save-choice').forEach(x => x.classList.toggle('is-selected', x === b));
        }));
        const answer = await done;
        if (answer === 'extra') {
            const res = await ipcRenderer.invoke('show-open-dialog', {
                title: t('mpTakeOverTitle'), properties: ['openFile'],
                filters: [{ name: 'careerSavegame.xml', extensions: ['xml'] }, { name: 'All files', extensions: ['*'] }]
            });
            if (res.canceled || !res.filePaths || !res.filePaths.length) continue;
            const file = res.filePaths[0];
            if (!saves.some(s => s.file === file)) { const info = mpMapTitleOf(file); saves.unshift({ file, slot: null, name: info.name, map: info.map, day: mpCore.saveGameDay(path.dirname(file)) }); }
            picked = file;
            continue;
        }
        if (answer !== true) return null;
        if (picked && fs.existsSync(picked)) return picked;
    }
}

// "Now I send the save…": this computer's save goes to the others from now on.
async function mpTakeOver(farm) {
    const share = mpCore.readShare(farm.shareDir);
    const file = await mpPickOwnSave(farm, share);
    if (!file) return false;
    const info = mpMapTitleOf(file);
    if (share && share.mapTitle && info.map && share.mapTitle !== info.map) {
        await showNotice(t('mpWrongMapTitle'), t('mpWrongMapBody').replace('{folderMap}', share.mapTitle).replace('{saveMap}', info.map), true);
        return false;
    }
    const there = mpCore.readManifest(farm.shareDir);
    const mine = mpCore.saveGameDay(path.dirname(file));
    if (there && there.gameDay != null && mine != null && mine < there.gameDay) {
        const ok = await showConfirm({
            title: t('mpOlderSaveTitle'),
            body: t('mpOlderSaveBody').replace('{mine}', mine).replace('{theirs}', there.gameDay).replace('{name}', there.by || '?'),
            confirmText: t('mpSendAnyway')
        });
        if (!ok) return false;
    }
    while (mpBusy) await new Promise(r => setTimeout(r, 100));
    mpBusy = true;
    try {
        const fresh = getAllFarms().find(f => f.id === farm.id) || farm;
        const me = mpMeId(fresh);
        // The sender first: an app that sees the new copy also sees whose it is.
        const shareBefore = mpCore.readShare(fresh.shareDir);
        mpCore.setSender(fresh.shareDir, { id: me, name: mpPlayerName() });
        let res;
        try {
            res = mpCore.copySaveToShare(path.dirname(file), fresh.shareDir, { by: mpPlayerName(), byId: me });
        } catch (e) {
            // Not copied: whoever sent the save before still does, or nobody would.
            if (shareBefore && shareBefore.sender) { try { mpCore.setSender(fresh.shareDir, shareBefore.sender); } catch (err) { /* told below */ } }
            throw e;
        }
        fresh.mpOwnSavePath = file;
        fresh.saveGamePath = file;
        fresh.saveSource = fresh.ftp && fresh.ftp.host && path.dirname(file) === mpFtpLocalDir(fresh) ? 'ftp' : 'local';
        saveFarmData(fresh, { touch: false, undo: false });
        mpHost = { farmId: fresh.id, seen: computeSaveSignature(file), pending: null };
        mpSetStatus(fresh, { error: null, saveWaiting: null, saveAt: res.manifest.at, saveBy: res.manifest.by, saveDay: res.manifest.gameDay });
        mpAfterSaveSwitch(fresh);
        if (fresh.room) await mpRoomSync(fresh, { force: true });
    } catch (e) {
        await showNotice(t('noticeErrorTitle'), t('mpShareFailed').replace('{error}', e.message), true);
        return false;
    } finally {
        mpBusy = false;
    }
    mpRenderSettings(getCurrentFarm());
    mpRenderBadge();
    return true;
}

// --- The plan ----------------------------------------------------------------

function mpReadFarmFromDisk(farm) {
    return getAllFarms().find(f => f.id === farm.id) || farm;
}

// Puts a plan from the share into the farm folder: data.json keeps this
// computer's own keys, season files the share doesn't have go.
function mpApplyPlan(farm, files) {
    const dir = farmDir(farm);
    const local = mpReadFarmFromDisk(farm);
    Object.entries(files).forEach(([rel, value]) => {
        if (rel === 'data.json' || !mpCore.safeRel(rel) || !mpCore.isPlanFile(rel)) return;
        const dest = path.join(dir, rel);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.writeFileSync(dest, JSON.stringify(value, null, 2), 'utf-8');
    });
    try {
        fs.readdirSync(path.join(dir, 'seasons')).forEach(f => {
            const rel = 'seasons/' + f;
            if (mpCore.isPlanFile(rel) && !files[rel]) fs.unlinkSync(path.join(dir, rel));
        });
    } catch (e) { /* no seasons folder */ }
    if (files['data.json']) {
        const merged = mpCore.withLocalKeys(files['data.json'], local);
        merged.lastEdited = local.lastEdited;
        saveFarmData(merged, { touch: false, undo: false });
    }
}

function mpRefreshAfterPull(farm, by) {
    if (farm.id !== currentFarmId || !plannerView || plannerView.style.display === 'none') return;
    const fresh = getCurrentFarm();
    loadFarmConfigs(fresh);
    refreshPlannerHeader(fresh);
    if (!isEditMode) {
        renderSeasonView();
        if (currentPlannerView && currentPlannerView !== 'plan' && typeof openHubPanel === 'function') openHubPanel(currentPlannerView);
    }
    showAutoSyncToast(t('mpPlanUpdatedBy').replace('{name}', by || '?'), 4000);
}

function mpCanSyncPlan(farm) {
    // A room's copy that has never met the server yet: nothing to compare with.
    if (farm.room && !mpCore.readShare(farm.shareDir)) return 'offline';
    if (!farm.shareDir || !fs.existsSync(farm.shareDir)) return 'nofolder';
    // In a save with several farms the plan is the chosen farm's: wait for the choice.
    if (farm.saveGamePath && listSaveFarms(farm.saveGamePath).length > 1 && !farm.gameFarmConfirmed) return 'needfarm';
    return null;
}

// A choice put off ("Later", or the first sync's window closed) waits for the
// player to click the badge, or for the other side to push something new: the
// window doesn't come back on every tick. farm id -> 'first|<their hash>' | 'conflict|<their hash>'.
let mpSnooze = {};

// A player whose plan the share holds checks now and then that its files are all
// there: two pushes at once can leave rev.json from one player and files from the
// other. The others read that version from history/ meanwhile; files/ is put right.
// farm id -> { at, rev, since }.
const MP_VERIFY_MS = 30000;
const MP_REPAIR_AFTER_MS = 60000;
let mpVerify = {};

// Sends the plan, built on `on` (the revision in the share it holds all of, or
// null). The new version joins this computer's lineage.
function mpPush(farm, state, files, on) {
    const pushed = mpCore.writeSharedPlan(farm.shareDir, gameFarmIdOf(farm), files, { by: mpPlayerName(), on });
    mpRemember(state, pushed.hash, files);
    mpWriteState(farm, state);
    mpSetStatus(farm, { conflict: false, firstPending: false, planRev: pushed.rev, planBy: pushed.by, planAt: pushed.at });
    return pushed;
}

// The share holds this player's plan (same hash): its files should all be there.
// Still a mix a minute later (two pushes at once) -> written again.
function mpRepairShare(farm, rev, mine, state, now) {
    const v = mpVerify[farm.id] || {};
    if (v.at && now - v.at < MP_VERIFY_MS) return null;
    v.at = now;
    mpVerify[farm.id] = v;
    if (mpCore.readSharedPlan(farm.shareDir, gameFarmIdOf(farm), { strict: true }).ok) { delete v.rev; delete v.since; return null; }
    if (v.rev !== rev.rev) { v.rev = rev.rev; v.since = now; return null; }
    if (now - v.since < MP_REPAIR_AFTER_MS) return null;
    mpPush(farm, state, mine, rev);
    mpVerify[farm.id] = { at: now };
    return 'repair';
}

// The badge or the settings button: ask again about a choice put off.
async function mpResolveNow(farm) {
    if (!farm) return null;
    if (isEditMode) { showAutoSyncToast(t('mpResolveAfterEdit'), 4000); return null; }
    if (mpBusy) { showAutoSyncToast(t('mpSyncBusy'), 3000); return null; }
    delete mpSnooze[farm.id];
    mpBusy = true;
    try {
        return await mpSyncPlan(farm);
    } catch (e) {
        console.warn('multiplayer', e);
        mpSetStatus(farm, { error: 'sync', errorText: e.message });
        return null;
    } finally {
        mpBusy = false;
        mpRenderBadge();
    }
}

// One step of the plan sync. Returns what it did, for the tests:
// 'same' | 'push' | 'pull' | 'merge' | 'conflict' | 'wait' | 'first' | 'repair' | <reason>.
async function mpSyncPlan(farm, { ask = true, now = Date.now() } = {}) {
    const blocked = mpCanSyncPlan(farm);
    if (blocked) { mpSetStatus(farm, { planBlocked: blocked }); return blocked; }
    const gid = gameFarmIdOf(farm);
    const by = mpPlayerName();
    const state = mpReadState(farm);
    const mine = mpCore.collectPlan(farmDir(farm));
    const mineHash = mpCore.hashPlan(mine).hash;
    const rev = mpCore.readRev(farm.shareDir, gid);
    const theirsHash = rev && rev.hash;
    mpSetStatus(farm, { planBlocked: null, planRev: rev && rev.rev, planBy: rev && rev.by, planAt: rev && rev.at });

    if (!theirsHash) {
        mpPush(farm, state, mine, null);
        return 'push';
    }
    if (mineHash === theirsHash) {
        if (state.lineage[0] !== mineHash) { mpRemember(state, mineHash, mine); mpWriteState(farm, state); }
        mpSetStatus(farm, { conflict: false, firstPending: false });
        return mpRepairShare(farm, rev, mine, state, now) || 'same';
    }

    // The newest version of ours the share's version was built on.
    const common = mpCore.revLine(rev).find(h => state.lineage.includes(h)) || null;
    if (common === theirsHash) {
        // The share is behind us: ours holds all of it.
        mpPush(farm, state, mine, rev);
        return 'push';
    }
    const remote = mpCore.readSharedPlan(farm.shareDir, gid);
    if (!remote.ok) return 'wait';                          // the cloud is still bringing the files
    if (remote.rev.hash !== theirsHash) return 'wait';      // changed while reading: next tick
    const snoozed = kind => mpSnooze[farm.id] === kind + '|' + theirsHash;

    // None of our versions in its line: the first sync of this farm with this
    // folder, or a plan started over elsewhere. Whose plan goes on?
    if (common == null) {
        let take = state.pendingJoin === 'pull';
        if (!take) {
            if (!ask || snoozed('first')) { mpSetStatus(farm, { firstPending: true }); return 'first'; }
            const choice = await showDialog({
                title: t('mpFirstSyncTitle'),
                body: t('mpFirstSyncBody').replace('{name}', rev.by || '?'),
                confirmText: t('mpFirstSyncTheirs'), cancelText: t('cancel'), extraText: t('mpFirstSyncMine'),
                icon: 'fa-people-arrows'
            });
            if (choice === false) {
                mpSnooze[farm.id] = 'first|' + theirsHash;
                mpSetStatus(farm, { firstPending: true });
                return 'first';
            }
            take = choice === true;
        }
        delete mpSnooze[farm.id];
        mpSetStatus(farm, { firstPending: false });
        if (take) {
            mpApplyPlan(farm, remote.files);
            mpRemember(state, theirsHash, remote.files);
            mpWriteState(farm, state);
            mpRefreshAfterPull(farm, rev.by);
            return 'pull';
        }
        mpCore.writeConflictCopy(farm.shareDir, gid, remote.files, { by: rev.by });
        mpPush(farm, state, mine, rev);
        return 'push';
    }

    if (common === mineHash) {
        // Built on what we have, and we changed nothing since: take it.
        mpApplyPlan(farm, remote.files);
        mpRemember(state, theirsHash, remote.files);
        mpWriteState(farm, state);
        mpSetStatus(farm, { conflict: false, firstPending: false });
        mpRefreshAfterPull(farm, rev.by);
        return 'pull';
    }

    // Both sides changed since the version they share: merge, part by part.
    const hist = state.known[common] ? null : mpCore.historyEntry(farm.shareDir, gid, common);
    const baseFiles = state.known[common] || (hist && hist.files) || {};
    const m = mpCore.mergePlans(baseFiles, mine, remote.files);
    let files = m.files;
    let result = 'merge';
    if (m.conflicts.length) {
        if (!ask || snoozed('conflict')) { mpSetStatus(farm, { conflict: true }); return 'conflict'; }
        const choice = await showDialog({
            title: t('mpConflictTitle'),
            bodyHtml: `<p>${escapeHtml(t('mpConflictBody').replace('{name}', rev.by || '?'))}</p>
                <ul class="mp-conflict-list">${m.conflicts.slice(0, 8).map(c => `<li>${escapeHtml(mpConflictLabel(c))}</li>`).join('')}${m.conflicts.length > 8 ? `<li>${escapeHtml(t('mpConflictMore').replace('{n}', m.conflicts.length - 8))}</li>` : ''}</ul>
                <p class="settings-hint">${escapeHtml(t('mpConflictKept'))}</p>`,
            confirmText: t('mpConflictMine'), extraText: t('mpConflictTheirs'), cancelText: t('mpConflictLater'),
            icon: 'fa-code-merge'
        });
        if (choice === false) {
            mpSnooze[farm.id] = 'conflict|' + theirsHash;
            mpSetStatus(farm, { conflict: true });
            return 'conflict';
        }
        if (choice === 'extra') {
            files = mpCore.mergePlans(baseFiles, remote.files, mine).files;
            mpCore.writeConflictCopy(farm.shareDir, gid, mine, { by });
        } else {
            mpCore.writeConflictCopy(farm.shareDir, gid, remote.files, { by: rev.by });
        }
        result = 'conflict';
    }
    delete mpSnooze[farm.id];
    mpApplyPlan(farm, files);
    const merged = mpCore.collectPlan(farmDir(farm));
    mpRemember(state, theirsHash, remote.files);
    mpPush(farm, state, merged, rev);
    mpRefreshAfterPull(farm, rev.by);
    return result;
}

// "data.json.fields[12].crop" -> "Field 12 — crop" in words the player knows.
function mpConflictLabel(p) {
    const season = p.match(/^seasons\/season_(\d+)\.json/);
    if (season) return t('mpConflictSeason').replace('{n}', season[1]);
    const field = p.match(/^data\.json\.fields\[([^\]]+)\]/);
    if (field) {
        const f = ((getCurrentFarm() || {}).fields || []).find(x => String(x.id) === field[1]);
        return t('mpConflictField').replace('{name}', (f && (f.name || f.fieldNumber || f.id)) || field[1]);
    }
    if (p.startsWith('notes.json')) return t('mpConflictNotes');
    const key = p.replace(/^data\.json\.?/, '').split(/[.[]/)[0];
    return t('mpConflictOther').replace('{part}', key || p);
}

// --- Timer -------------------------------------------------------------------

async function mpTick() {
    if (mpBusy || isEditMode || currentFarmId == null || !plannerView || plannerView.style.display === 'none') return;
    let farm = getCurrentFarm();
    if (!farm) return;
    const farmId = farm.id;
    mpBusy = true;
    try {
        if (farm.ftp && farm.ftp.host) {
            await mpFtpMaybeFetch(farm);
            // The network can take a while: the farm as it is now, not as it was.
            farm = reloadFarm(farmId);
            if (!farm || currentFarmId !== farmId) return;
        }
        if (!farm.shareDir) return;
        // A room: what the others sent comes down first, what this tick wrote goes up right after.
        if (farm.room) {
            if ((await mpRoomSync(farm)) === 'removed') return;
            farm = reloadFarm(farmId);
            if (!farm || !farm.shareDir || currentFarmId !== farmId) return;
        }
        let wrote = false;
        mpCheckSender(farm);
        if (mpRole(farm) === 'host' && farm.saveGamePath && fs.existsSync(farm.saveGamePath)) wrote = mpHostTick(farm);
        if (mpRole(farm) === 'player') mpSaveReady(farm);
        const did = await mpSyncPlan(farm);
        if (farm.room && (wrote || ['push', 'merge', 'conflict', 'repair'].includes(did))) await mpRoomSync(farm, { force: true });
    } catch (e) {
        console.warn('multiplayer', e);
        mpSetStatus(farm, { error: 'sync', errorText: e.message });
    } finally {
        mpBusy = false;
        mpRenderBadge();
    }
}

setInterval(mpTick, MP_TICK_MS);

// --- Badge in the planner header ---------------------------------------------

function mpAgo(iso) {
    const ms = Date.now() - Date.parse(iso || '');
    if (!isFinite(ms)) return '–';
    const min = Math.round(ms / 60000);
    if (min < 1) return t('mpJustNow');
    if (min < 60) return t('mpMinutesAgo').replace('{n}', min);
    const h = Math.round(min / 60);
    if (h < 48) return t('mpHoursAgo').replace('{n}', h);
    return t('mpDaysAgo').replace('{n}', Math.round(h / 24));
}

function mpRenderBadge() {
    const el = document.getElementById('mp-badge');
    if (!el) return;
    const farm = currentFarmId != null ? getCurrentFarm() : null;
    const role = mpRole(farm);
    const ftp = farm && farm.ftp && farm.ftp.host;
    if (!role && !ftp) { el.hidden = true; return; }
    const s = mpStatus[farm.id] || {};
    let text, hint, warn = false;
    if (s.error) { text = t('mpBadgeError'); hint = t(s.error === 'ftp' ? 'mpErrorFtp' : 'mpErrorSync').replace('{error}', s.errorText || ''); warn = true; }
    else if (farm.room && s.roomError) { text = t('mpBadgeOffline'); hint = mpRoomErrorText(s.roomError, s.roomErrorText); warn = true; }
    else if (s.planBlocked === 'offline') { text = t('mpBadgeOffline'); hint = t('mpRoomWaitingFirst'); }
    else if (s.planBlocked === 'nofolder') { text = t('mpBadgeNoFolder'); hint = t('mpNoFolderHint').replace('{dir}', farm.shareDir); warn = true; }
    else if (s.planBlocked === 'needfarm') { text = t('mpBadgeNeedFarm'); hint = t('mpNeedFarmHint'); warn = true; }
    else if (s.conflict) { text = t('mpBadgeConflict'); hint = t('mpConflictPending'); warn = true; }
    else if (s.firstPending) { text = t('mpBadgeChoosePlan'); hint = t('mpFirstPending'); warn = true; }
    else if (s.saveWaiting) { text = t('mpBadgeWaiting'); hint = t(s.saveWaiting === 'nomanifest' ? 'mpWaitingNoSave' : 'mpWaitingIncomplete'); }
    else {
        text = role ? t(role === 'host' ? 'mpBadgeHost' : 'mpBadgeShared') : t('mpBadgeFtp');
        if (farm.room) text = t('mpBadgeRoom').replace('{room}', mpRooms.formatRoom(farm.room.room)) + (s.roomOnline ? ' · ' + t('mpBadgeOnline').replace('{n}', s.roomOnline) : '');
        // Whose save the planner reads, and its game day: taking turns, it changes hands.
        if (role && s.saveAt && s.saveBy) text += ' · ' + t('mpBadgeSaveOf').replace('{name}', s.saveBy) + (s.saveDay != null ? ', ' + t('mpSaveDay').replace('{n}', s.saveDay) : '');
        else if (s.saveAt) text += ' · ' + t('mpBadgeSaveAgo').replace('{ago}', mpAgo(s.saveAt));
        hint = [s.saveAt ? t('mpHintSave').replace('{name}', s.saveBy || '?').replace('{ago}', mpAgo(s.saveAt)) : '',
            s.planRev ? t('mpHintPlan').replace('{name}', s.planBy || '?').replace('{ago}', mpAgo(s.planAt)) : '',
            ftp && s.ftpAt ? t('mpHintFtp').replace('{ago}', mpAgo(s.ftpAt)) : ''].filter(Boolean).join('\n');
    }
    el.innerHTML = `<i class="fa-solid ${warn ? 'fa-triangle-exclamation' : 'fa-people-group'}" aria-hidden="true"></i><span class="mp-badge-text">${escapeHtml(text)}</span>`;
    // The badge shortens when the header is tight, so the tip starts with its full text.
    el.title = [text, hint].filter(Boolean).join('\n');
    el.classList.toggle('is-warn', warn);
    el.hidden = false;
}

const mpBadgeEl = document.getElementById('mp-badge');
if (mpBadgeEl) mpBadgeEl.addEventListener('click', () => {
    const farm = currentFarmId != null ? getCurrentFarm() : null;
    const s = (farm && mpStatus[farm.id]) || {};
    if (s.conflict || s.firstPending) { mpResolveNow(farm); return; }
    if (typeof showSettingsTab !== 'function' || !settingsBtn) return;
    settingsBtn.click();
    showSettingsTab('multiplayer');
});

// --- Settings tab ------------------------------------------------------------

// The way picked in the tab before anything is shared: 'room', 'folder', 'ftp'.
let mpWayPicked = null;
const MP_WAYS = [
    { id: 'room', icon: 'fa-door-open', recommended: true },
    { id: 'folder', icon: 'fa-folder-open' },
    { id: 'ftp', icon: 'fa-server' }
];

// Nothing shared yet: three tiles, the details only under the one picked.
// Every panel stays in the page (hidden), so a switch keeps what was typed.
function mpWaysHtml(farm) {
    const hasSave = !!(farm && farm.saveGamePath);
    const way = mpWayPicked || (farm && farm.ftp && farm.ftp.host ? 'ftp' : 'room');
    const needsSave = hasSave ? '' : `<p class="settings-hint mp-needs-save"><i class="fa-solid fa-circle-info" aria-hidden="true"></i> ${escapeHtml(t('mpShareNeedsSave'))}
        <button type="button" class="gen-link-btn" id="mp-goto-save">${escapeHtml(t('mpGotoSaveTab'))}</button></p>`;
    const guide = `<button type="button" class="settings-btn mp-btn-quiet" id="mp-guide-btn"><i class="fa-solid fa-circle-question" aria-hidden="true"></i> ${escapeHtml(t('mpGuideBtn'))}</button>`;
    const panels = {
        room: `<p class="settings-hint">${escapeHtml(t('mpIntro'))}</p>${needsSave}
            <div class="mp-actions">
                <button type="button" class="settings-btn" id="mp-room-create-btn" ${hasSave ? '' : 'disabled'}><i class="fa-solid fa-door-open" aria-hidden="true"></i> ${escapeHtml(t('mpRoomCreateBtn'))}</button>
                ${guide}
            </div>`,
        folder: `<p class="settings-hint">${escapeHtml(t('mpFolderIntro'))}</p>${needsSave}
            <div class="mp-actions">
                <button type="button" class="settings-btn" id="mp-share-btn" ${hasSave ? '' : 'disabled'}><i class="fa-solid fa-folder-open" aria-hidden="true"></i> ${escapeHtml(t('mpShareBtn'))}</button>
            </div>`,
        ftp: mpFtpSettingsHtml(farm, true)
    };
    const tiles = MP_WAYS.map(w => `<button type="button" class="feed-ration-tile mp-way${w.id === way ? ' feed-ration-tile--active' : ''}" data-mp-way="${w.id}" aria-pressed="${w.id === way}">
            <i class="fa-solid ${w.icon}" aria-hidden="true"></i>
            <span class="mp-way-name">${escapeHtml(t('mpWay_' + w.id))}${w.recommended ? ` <span class="mp-way-badge">${escapeHtml(t('mpWayRecommended'))}</span>` : ''}</span>
            <small>${escapeHtml(t('mpWayHint_' + w.id))}</small></button>`).join('');
    return `<p class="settings-hint mp-ways-intro">${escapeHtml(t('mpWaysIntro'))}</p>
        <div class="mp-ways" role="group" aria-label="${escapeHtml(t('mpWaysIntro'))}">${tiles}</div>
        ${MP_WAYS.map(w => `<div class="mp-way-panel" data-mp-way-panel="${w.id}"${w.id === way ? '' : ' hidden'}>${panels[w.id]}</div>`).join('')}`;
}

function mpPickWay(id) {
    mpWayPicked = id;
    const box = document.getElementById('mp-settings');
    if (!box) return;
    box.querySelectorAll('[data-mp-way]').forEach(b => {
        const on = b.dataset.mpWay === id;
        b.classList.toggle('feed-ration-tile--active', on);
        b.setAttribute('aria-pressed', String(on));
    });
    box.querySelectorAll('[data-mp-way-panel]').forEach(p => { p.hidden = p.dataset.mpWayPanel !== id; });
}

function mpRenderSettings(farm) {
    const box = document.getElementById('mp-settings');
    if (!box) return;
    const role = mpRole(farm);
    const s = (farm && mpStatus[farm.id]) || {};
    const nameRow = `<label class="settings-field"><span>${escapeHtml(t('mpPlayerNameLabel'))}</span>
        <input type="text" id="mp-player-name" maxlength="40" value="${escapeHtml(getSetting('mpPlayerName') || '')}" placeholder="${escapeHtml(mpPlayerName())}">
        <small class="settings-hint">${escapeHtml(t('mpPlayerNameHint'))}</small></label>`;
    let share;
    if (!role) {
        box.innerHTML = `${mpWaysHtml(farm)}${nameRow}`;
        return;
    } else if (farm.room) {
        share = mpRoomSettingsHtml(farm, role, s);
    } else {
        const lines = [
            [t('mpFolderLabel'), farm.shareDir],
            [t('mpRoleLabel'), t(role === 'host' ? 'mpRoleHost' : 'mpRolePlayer')],
            [t('mpSaveLabel'), mpSaveLine(s)],
            [t('mpPlanLabel'), s.planRev ? t('mpHintPlan').replace('{name}', s.planBy || '?').replace('{ago}', mpAgo(s.planAt)) : t('mpNothingYet')]
        ];
        const pending = s.conflict ? 'mpConflictPending' : s.firstPending ? 'mpFirstPending' : '';
        share = `<dl class="mp-status">${lines.map(([k, v]) => `<dt>${escapeHtml(k)}</dt><dd>${escapeHtml(v)}</dd>`).join('')}</dl>
            <p class="settings-hint">${escapeHtml(t(role === 'host' ? 'mpHostExplain' : 'mpPlayerExplain'))}</p>
            ${pending ? `<p class="settings-hint">${escapeHtml(t(pending))}</p>` : ''}
            ${mpTakeOverHtml(role)}
            <div class="mp-actions">
                ${pending ? `<button type="button" class="settings-btn" id="mp-resolve-btn"><i class="fa-solid fa-code-merge" aria-hidden="true"></i> ${escapeHtml(t('mpResolveNow'))}</button>` : ''}
                <button type="button" class="settings-btn" id="mp-open-folder"><i class="fa-solid fa-folder-open" aria-hidden="true"></i> ${escapeHtml(t('mpOpenFolder'))}</button>
                <button type="button" class="settings-btn mp-btn-quiet" id="mp-guide-btn"><i class="fa-solid fa-circle-question" aria-hidden="true"></i> ${escapeHtml(t('mpGuideBtn'))}</button>
            </div>
            <div class="mp-actions mp-actions-end">
                <button type="button" class="settings-btn reset-btn" id="mp-unshare-btn"><i class="fa-solid fa-right-from-bracket" aria-hidden="true"></i> ${escapeHtml(t(role === 'host' ? 'mpStopSharing' : 'mpLeave'))}</button>
            </div>`;
    }
    box.innerHTML = `${share}${nameRow}${mpFtpSettingsHtml(farm)}`;
}

// "Save from Ania · day 41, 2 h ago".
function mpSaveLine(s) {
    if (!s.saveAt) return t('mpNothingYet');
    const day = s.saveDay != null ? ' · ' + t('mpSaveDay').replace('{n}', s.saveDay) : '';
    return t('mpHintSave').replace('{name}', (s.saveBy || '?') + day).replace('{ago}', mpAgo(s.saveAt));
}

// A player who reads the others' save can take over sending it (taking turns).
function mpTakeOverHtml(role) {
    if (role !== 'player') return '';
    return `<p class="settings-hint">${escapeHtml(t('mpTakeOverHint'))}</p>
        <div class="mp-actions"><button type="button" class="settings-btn" id="mp-takeover-btn"><i class="fa-solid fa-right-left" aria-hidden="true"></i> ${escapeHtml(t('mpTakeOverBtn'))}</button></div>`;
}

async function mpPickFolder(title) {
    const res = await ipcRenderer.invoke('show-open-dialog', { title, properties: ['openDirectory', 'createDirectory'] });
    if (res.canceled || !res.filePaths || !res.filePaths.length) return null;
    return res.filePaths[0];
}

// A folder that has other things in it but isn't a share: ask before using it.
function mpFolderLooksBusy(dir) {
    try { return fs.readdirSync(dir).filter(n => !n.startsWith('.') && n !== 'desktop.ini').length > 0; } catch (e) { return false; }
}

function mpMapTitleOf(savePath) {
    try {
        const xml = fs.readFileSync(savePath, 'utf-8');
        const tag = n => decodeXmlEntities((xml.match(new RegExp('<' + n + '>([^<]*)</' + n + '>')) || [])[1] || '');
        return { map: tag('mapTitle'), name: tag('savegameName') };
    } catch (e) { return { map: '', name: '' }; }
}

async function mpStartSharing(farm) {
    const dir = await mpPickFolder(t('mpPickShareFolder'));
    if (!dir) return;
    const existing = mpCore.readShare(dir);
    if (existing) {
        const info = mpMapTitleOf(farm.saveGamePath);
        if (existing.mapTitle && info.map && existing.mapTitle !== info.map) {
            await showNotice(t('mpWrongMapTitle'), t('mpWrongMapBody').replace('{folderMap}', existing.mapTitle).replace('{saveMap}', info.map), true);
            return;
        }
    } else if (mpFolderLooksBusy(dir)) {
        const ok = await showConfirm({ title: t('mpBusyFolderTitle'), body: t('mpBusyFolderBody'), confirmText: t('mpUseAnyway') });
        if (!ok) return;
    }
    const info = mpMapTitleOf(farm.saveGamePath);
    try {
        const me = mpMeId(farm);
        mpCore.createShare(dir, { mapTitle: info.map, saveName: info.name, by: mpPlayerName(), sender: { id: me, name: mpPlayerName() } });
        mpCore.copySaveToShare(path.dirname(farm.saveGamePath), dir, { by: mpPlayerName(), byId: me });
    } catch (e) {
        await showNotice(t('noticeErrorTitle'), t('mpShareFailed').replace('{error}', e.message), true);
        return;
    }
    if (!(await confirmGameFarm(farm))) return;
    farm.shareDir = dir;
    if (farm.saveSource === 'shared') farm.saveSource = 'local';
    saveFarmData(farm, { touch: false, undo: false });
    mpHost = { farmId: null, seen: null, pending: null };
    mpRenderSettings(getCurrentFarm());
    await showNotice(t('mpSharedTitle'), t('mpSharedBody').replace('{dir}', dir));
    mpTick();
}

async function mpStopSharing(farm) {
    if (farm.room) { await mpRoomStop(farm); return; }
    const role = mpRole(farm);
    const ok = await showConfirm({
        title: t(role === 'host' ? 'mpStopSharing' : 'mpLeave'),
        body: t(role === 'host' ? 'mpStopSharingBody' : 'mpLeaveBody'),
        confirmText: t('confirm')
    });
    if (!ok) return;
    await mpDetachWhenIdle(farm);
}

// Leaving, from a click: waits for a tick that is still working (it may be
// writing into the share or saving the farm), then detaches the farm as it is now.
async function mpDetachWhenIdle(farm) {
    while (mpBusy) await new Promise(r => setTimeout(r, 100));
    mpBusy = true;
    try {
        const fresh = reloadFarm(farm.id);
        if (fresh && fresh.shareDir) mpDetachShare(fresh);
    } finally {
        mpBusy = false;
    }
}

// The farm goes on alone: a player keeps the last copy of the save it had.
// A room's local copy goes with it.
function mpDetachShare(farm) {
    const role = mpRole(farm);
    const roomDir = farm.room ? farm.shareDir : null;
    if (role === 'player') {
        // The farm keeps its plan and its last copy of the save, as a farm of its own.
        const keep = path.join(farmDir(farm), 'last-shared-save');
        try {
            fs.mkdirSync(keep, { recursive: true });
            mpCore.SHARED_SAVE_FILES.forEach(n => { try { fs.copyFileSync(path.join(farm.shareDir, mpCore.SAVE_DIR, n), path.join(keep, n)); } catch (e) { /* not in the save */ } });
            farm.saveGamePath = path.join(keep, 'careerSavegame.xml');
        } catch (e) { delete farm.saveGamePath; }
        delete farm.saveSource;
    }
    delete farm.shareDir;
    delete farm.room;
    try { fs.unlinkSync(mpStateFile(farm)); } catch (e) { /* none */ }
    saveFarmData(farm, { touch: false, undo: false });
    if (roomDir) mpRoomForget(farm, roomDir);
    delete mpStatus[farm.id];
    mpRenderSettings(getCurrentFarm());
    mpRenderBadge();
    startAutoSync(farm.id);
}

const mpSettingsBox = document.getElementById('mp-settings');
if (mpSettingsBox) {
    mpSettingsBox.addEventListener('click', e => {
        const farm = getCurrentFarm();
        if (!farm) return;
        if (mpRoomSettingsClick(e, farm)) return;
        const way = e.target.closest('[data-mp-way]');
        if (way) { mpPickWay(way.dataset.mpWay); return; }
        if (e.target.closest('#mp-share-btn')) mpStartSharing(farm);
        else if (e.target.closest('#mp-takeover-btn')) mpTakeOver(farm);
        else if (e.target.closest('#mp-unshare-btn')) mpStopSharing(farm);
        else if (e.target.closest('#mp-resolve-btn')) mpResolveNow(farm).then(() => mpRenderSettings(getCurrentFarm()));
        else if (e.target.closest('#mp-guide-btn')) mpShowGuide();
        else if (e.target.closest('#mp-goto-save')) showSettingsTab('save');
        else if (e.target.closest('#mp-open-folder')) require('electron').shell.openPath(farm.shareDir);
        else if (e.target.closest('#mp-ftp-test')) mpFtpTestFromForm();
        else if (e.target.closest('#mp-ftp-save')) mpFtpSaveFromForm();
        else if (e.target.closest('#mp-ftp-remove')) mpFtpRemove(farm);
        else if (e.target.closest('#mp-ftp-fetch')) mpFtpFetchNow(farm);
        else if (e.target.closest('.mp-ftp-found')) {
            const dirInput = document.getElementById('mp-ftp-dir');
            if (dirInput) dirInput.value = e.target.closest('.mp-ftp-found').dataset.dir;
        }
    });
    mpSettingsBox.addEventListener('change', e => {
        if (e.target.id === 'mp-player-name') setSetting('mpPlayerName', e.target.value.trim().slice(0, 40));
        if (e.target.id === 'mp-ftp-secure') {
            const plain = document.getElementById('mp-ftp-plain');
            if (plain) plain.hidden = e.target.checked;
        }
    });
}

// --- Joining a shared farm (new farm window) ---------------------------------

function mpRenderNewFarmShare() {
    const btn = document.getElementById('new-farm-join-share');
    const roomBtn = document.getElementById('new-farm-join-room');
    const info = document.getElementById('new-farm-share-info');
    const room = mpNewFarmShare && mpNewFarmShare.room;
    if (btn) btn.classList.toggle('is-selected', !!mpNewFarmShare && !room);
    if (roomBtn) roomBtn.classList.toggle('is-selected', !!room);
    if (info) {
        info.hidden = !mpNewFarmShare;
        info.textContent = !mpNewFarmShare ? ''
            : room ? t('mpRoomJoinPicked').replace('{room}', mpRooms.formatRoom(room.room)).replace('{name}', room.name || '?').replace('{map}', mpNewFarmShare.share.mapTitle || '?')
            : t('mpJoinPicked').replace('{dir}', mpNewFarmShare.dir).replace('{map}', mpNewFarmShare.share.mapTitle || '?');
    }
}

// Drops what the new farm window picked; a room joined there is left again.
function mpDropNewFarmShare() {
    const picked = mpNewFarmShare;
    mpNewFarmShare = null;
    if (picked && picked.room) mpRoomAbandonJoin(picked);
    mpRenderNewFarmShare();
}

const mpJoinBtn = document.getElementById('new-farm-join-share');
if (mpJoinBtn) mpJoinBtn.addEventListener('click', async () => {
    const dir = await mpPickFolder(t('mpPickJoinFolder'));
    if (!dir) return;
    const share = mpCore.readShare(dir);
    if (!share) { await showNotice(t('mpNotAShareTitle'), t('mpNotAShareBody'), true); return; }
    if (!mpCore.checkSharedSave(dir).manifest) { await showNotice(t('mpNoSaveYetTitle'), t('mpNoSaveYetBody'), true); return; }
    mpDropNewFarmShare();
    mpNewFarmShare = { dir, share };
    newFarmSavePath = '';
    document.querySelectorAll('#new-farm-saves .save-choice').forEach(b => b.classList.remove('is-selected'));
    if (newFarmMapInput && share.mapTitle) newFarmMapInput.value = share.mapTitle;
    if (newFarmInput && !newFarmInput.value.trim() && share.saveName) newFarmInput.value = share.saveName;
    mpRenderNewFarmShare();
});

// The new farm window: a save picked from the list drops the shared folder.
const mpNewFarmSaves = document.getElementById('new-farm-saves');
if (mpNewFarmSaves) mpNewFarmSaves.addEventListener('click', e => {
    if (e.target.closest('.save-choice')) mpDropNewFarmShare();
});

// Called by renderer.js while it makes the new farm. -> true when it joins a share.
function mpApplyNewFarmShare(newFarm) {
    if (!mpNewFarmShare) return false;
    newFarm.shareDir = mpNewFarmShare.dir;
    newFarm.saveSource = 'shared';
    newFarm.saveGamePath = mpCore.sharedSavePath(mpNewFarmShare.dir);
    if (mpNewFarmShare.room) {
        newFarm.room = mpNewFarmShare.room;
        mpRoomKeys[newFarm.id] = mpNewFarmShare.secrets;
    }
    mpNewFarmShare = null;
    mpRenderNewFarmShare();
    return true;
}

function mpResetNewFarmShare() {
    mpDropNewFarmShare();
}

// After a joined farm opens: pick the farm of the game, then take the plan.
async function mpAfterJoin(farmId) {
    const farm = getAllFarms().find(f => f.id === farmId);
    if (!farm) return;
    resolveGameFarmId(farm);
    if (await confirmGameFarm(farm)) saveFarmData(farm, { touch: false, undo: false });
    const fresh = getAllFarms().find(f => f.id === farmId);
    const state = mpReadState(fresh);
    state.pendingJoin = 'pull';
    mpWriteState(fresh, state);
    await mpSyncPlan(fresh);
    openPlanner(farmId);
}

// --- Guide -------------------------------------------------------------------

function mpShowGuide(tab = 'room') {
    const tabs = [
        { id: 'room', icon: 'fa-door-open', title: t('mpGuideRoomTab'), steps: ['mpGuideRoom1', 'mpGuideRoom2', 'mpGuideRoom3', 'mpGuideRoom4'], note: 'mpGuideRoomNote' },
        { id: 'folder', icon: 'fa-folder-open', title: t('mpGuideFolderTab'), parts: [
            { title: t('mpGuideFolderHost'), steps: ['mpGuideHost1', 'mpGuideHost2', 'mpGuideHost3', 'mpGuideHost4'], note: 'mpGuideHostNote' },
            { title: t('mpGuideFolderPlayers'), steps: ['mpGuidePlayer1', 'mpGuidePlayer2', 'mpGuidePlayer3', 'mpGuidePlayer4'], note: 'mpGuidePlayerNote' }
        ] },
        { id: 'server', icon: 'fa-server', title: t('mpGuideServerTab'), steps: ['mpGuideServer1', 'mpGuideServer2', 'mpGuideServer3', 'mpGuideServer4'], note: 'mpGuideServerNote' }
    ];
    if (tab === 'host' || tab === 'player') tab = 'folder';
    const part = p => `${p.title ? `<h5 class="mp-guide-part">${escapeHtml(p.title)}</h5>` : ''}<ol class="mp-guide-steps">${p.steps.map(k => `<li>${escapeHtml(t(k))}</li>`).join('')}</ol>
            <p class="settings-hint">${escapeHtml(t(p.note))}</p>`;
    const faq = ['mpFaqStale', 'mpFaqTurns', 'mpFaqConflict', 'mpFaqSeparate', 'mpFaqLive', 'mpFaqSafe'];
    const html = `<p>${escapeHtml(t('mpGuideIntro'))}</p>
        <div class="mp-guide-tabs" role="tablist">${tabs.map(x => `<button type="button" class="settings-tab${x.id === tab ? ' is-active' : ''}" data-mp-guide="${x.id}"><i class="fa-solid ${x.icon}" aria-hidden="true"></i> ${escapeHtml(x.title)}</button>`).join('')}</div>
        ${tabs.map(x => `<section class="mp-guide-panel" data-mp-guide-panel="${x.id}" ${x.id === tab ? '' : 'hidden'}>
            ${(x.parts || [x]).map(part).join('')}</section>`).join('')}
        <h4 class="mp-guide-faq-title">${escapeHtml(t('mpFaqTitle'))}</h4>
        ${faq.map(k => `<details class="mp-guide-faq"><summary>${escapeHtml(t(k + 'Q'))}</summary><p>${escapeHtml(t(k + 'A'))}</p></details>`).join('')}`;
    const done = showDialog({ title: t('mpGuideTitle'), bodyHtml: html, confirmText: t('close'), icon: 'fa-people-group' });
    const box = document.getElementById('app-dialog-html');
    if (box) box.querySelectorAll('[data-mp-guide]').forEach(b => b.addEventListener('click', () => {
        box.querySelectorAll('[data-mp-guide]').forEach(x => x.classList.toggle('is-active', x === b));
        box.querySelectorAll('[data-mp-guide-panel]').forEach(p => { p.hidden = p.dataset.mpGuidePanel !== b.dataset.mpGuide; });
    }));
    return done;
}

const mpGuideStartBtn = document.getElementById('mp-guide-start-btn');
if (mpGuideStartBtn) mpGuideStartBtn.addEventListener('click', () => mpShowGuide('room'));
const mpGuideNewFarmBtn = document.getElementById('new-farm-mp-guide');
if (mpGuideNewFarmBtn) mpGuideNewFarmBtn.addEventListener('click', () => mpShowGuide('room'));

// --- FTP (rented server) -----------------------------------------------------
// The save of a rented server (G-Portal, Nitrado…) is fetched into
// <data>/remote-saves/<farm id>/savegame. Only LIST and RETR: nothing is sent
// to the server and nothing on it is changed. The password is kept encrypted
// with Windows' DPAPI (safeStorage, main process) and stays on this computer.

// Network layer, swapped for a fake by the tests.
let mpFtpNet = {
    async connect(cfg) {
        const ftp = require('basic-ftp');
        const client = new ftp.Client(30000);
        await client.access({ host: cfg.host, port: cfg.port || 21, user: cfg.user, password: cfg.password, secure: !!cfg.secure });
        return {
            list: dir => client.list(dir),
            download: (remote, local) => client.downloadTo(local, remote),
            close: () => client.close()
        };
    }
};

function mpFtpLocalDir(farm) {
    return path.join(appDataDir, 'remote-saves', String(farm.id), 'savegame');
}

async function mpFtpPassword(farm) {
    if (!farm.ftp || !farm.ftp.pass) return '';
    try { return await ipcRenderer.invoke('mp-decrypt', farm.ftp.pass); } catch (e) { return ''; }
}

function mpFtpJoin(dir, name) {
    return (String(dir || '/').replace(/\/+$/, '') || '') + '/' + name;
}

// Downloads the save's files that changed. -> { copied: [names] }.
async function mpFtpFetch(cfg, localDir) {
    const conn = await mpFtpNet.connect(cfg);
    try {
        const list = await conn.list(cfg.dir || '/');
        const remote = new Map(list.filter(f => !f.isDirectory).map(f => [f.name, f]));
        if (!remote.has('careerSavegame.xml')) throw new Error(t('mpFtpNoSaveHere').replace('{dir}', cfg.dir || '/'));
        fs.mkdirSync(localDir, { recursive: true });
        const indexFile = path.join(localDir, '..', 'ftp-index.json');
        let index = {};
        try { index = JSON.parse(fs.readFileSync(indexFile, 'utf-8')); } catch (e) { /* first fetch */ }
        const stamp = f => `${f.size}|${f.rawModifiedAt || (f.modifiedAt && f.modifiedAt.toISOString && f.modifiedAt.toISOString()) || ''}`;
        const copied = [];
        for (const name of mpCore.SHARED_SAVE_FILES) {
            const f = remote.get(name);
            const local = path.join(localDir, name);
            if (!f) { try { fs.unlinkSync(local); delete index[name]; } catch (e) { /* not there */ } continue; }
            if (index[name] === stamp(f) && fs.existsSync(local)) continue;
            const tmp = local + '.download';
            await conn.download(mpFtpJoin(cfg.dir, name), tmp);
            fs.renameSync(tmp, local);
            index[name] = stamp(f);
            copied.push(name);
        }
        fs.writeFileSync(indexFile, JSON.stringify(index), 'utf-8');
        return { copied };
    } finally {
        try { conn.close(); } catch (e) { /* closed */ }
    }
}

async function mpFtpMaybeFetch(farm) {
    if (mpFtpRunning) return;
    const every = Math.max(MP_FTP_MIN_MINUTES, parseInt(farm.ftp.minutes, 10) || MP_FTP_DEFAULT_MINUTES) * 60000;
    if (Date.now() - (mpFtpLast[farm.id] || 0) < every) return;
    await mpFtpFetchNow(farm, { quiet: true });
}

async function mpFtpFetchNow(farm, { quiet = false } = {}) {
    if (mpFtpRunning || !farm.ftp) return null;
    mpFtpRunning = true;
    mpFtpLast[farm.id] = Date.now();
    try {
        const cfg = { ...farm.ftp, password: await mpFtpPassword(farm) };
        const res = await mpFtpFetch(cfg, mpFtpLocalDir(farm));
        mpSetStatus(farm, { error: null, ftpAt: new Date().toISOString(), ftpCopied: res.copied.length });
        if (!quiet) showAutoSyncToast(res.copied.length ? t('mpFtpFetched').replace('{n}', res.copied.length) : t('mpFtpNothingNew'), 3000);
        return res;
    } catch (e) {
        mpSetStatus(farm, { error: 'ftp', errorText: e.message });
        if (!quiet) showNotice(t('noticeErrorTitle'), t('mpErrorFtp').replace('{error}', e.message), true);
        return null;
    } finally {
        mpFtpRunning = false;
        const box = document.getElementById('mp-settings');
        if (box && box.offsetParent && farm.id === currentFarmId) mpRenderSettings(getCurrentFarm());
    }
}

// bare: under its tile, open and without the fold.
function mpFtpSettingsHtml(farm, bare = false) {
    const f = (farm && farm.ftp) || {};
    const s = (farm && mpStatus[farm.id]) || {};
    const field = (id, label, value, type = 'text', extra = '') => `<label class="settings-field"><span>${escapeHtml(t(label))}</span><input type="${type}" id="${id}" value="${escapeHtml(value == null ? '' : String(value))}" ${extra}></label>`;
    const tag = bare ? 'div' : 'details';
    return `<${tag} class="mp-ftp${bare ? ' is-bare' : ''}" ${f.host && !bare ? 'open' : ''}>
        ${bare ? '' : `<summary><i class="fa-solid fa-server" aria-hidden="true"></i> ${escapeHtml(t('mpFtpTitle'))}</summary>`}
        <p class="settings-hint">${escapeHtml(t('mpFtpIntro'))}</p>
        <div class="settings-grid">
            ${field('mp-ftp-host', 'mpFtpHost', f.host, 'text', 'placeholder="ftp.example.com" spellcheck="false"')}
            ${field('mp-ftp-port', 'mpFtpPort', f.port || 21, 'number', 'min="1" max="65535"')}
            ${field('mp-ftp-user', 'mpFtpUser', f.user, 'text', 'spellcheck="false" autocomplete="off"')}
            ${field('mp-ftp-pass', 'mpFtpPass', '', 'password', `autocomplete="off" placeholder="${escapeHtml(f.pass ? t('mpFtpPassKept') : '')}"`)}
            ${field('mp-ftp-dir', 'mpFtpDir', f.dir || '/', 'text', 'spellcheck="false"')}
            ${field('mp-ftp-minutes', 'mpFtpMinutes', f.minutes || MP_FTP_DEFAULT_MINUTES, 'number', `min="${MP_FTP_MIN_MINUTES}" max="120"`)}
        </div>
        <label class="settings-check"><input type="checkbox" id="mp-ftp-secure" ${f.secure ? 'checked' : ''}><span><span>${escapeHtml(t('mpFtpSecure'))}</span><small>${escapeHtml(t('mpFtpSecureHint'))}</small></span></label>
        <p id="mp-ftp-plain" class="settings-hint save-path-check is-bad" ${f.secure || !f.host ? 'hidden' : ''}>${escapeHtml(t('mpFtpPlainWarning'))}</p>
        <div id="mp-ftp-found" class="mp-ftp-found-list"></div>
        <div class="mp-actions">
            <button type="button" class="settings-btn mp-btn-quiet" id="mp-ftp-test">${escapeHtml(t('mpFtpTest'))}</button>
            <button type="button" class="settings-btn" id="mp-ftp-save">${escapeHtml(t('mpFtpSave'))}</button>
            ${f.host ? `<button type="button" class="settings-btn mp-btn-quiet" id="mp-ftp-fetch">${escapeHtml(t('mpFtpFetchNow'))}</button>
            <button type="button" class="settings-btn mp-btn-quiet" id="mp-ftp-remove">${escapeHtml(t('mpFtpRemove'))}</button>` : ''}
        </div>
        ${f.host ? `<p class="settings-hint">${escapeHtml(s.ftpAt ? t('mpHintFtp').replace('{ago}', mpAgo(s.ftpAt)) : t('mpFtpNotYet'))}</p>` : ''}
        <p class="settings-hint">${escapeHtml(t('mpFtpPrivacy'))}</p>
    </${tag}>`;
}

function mpFtpFormValues() {
    const v = id => { const el = document.getElementById(id); return el ? el.value.trim() : ''; };
    const secure = document.getElementById('mp-ftp-secure');
    return {
        host: v('mp-ftp-host').replace(/^s?ftps?:\/\//i, '').replace(/\/.*$/, ''),
        port: parseInt(v('mp-ftp-port'), 10) || 21,
        user: v('mp-ftp-user'),
        password: document.getElementById('mp-ftp-pass') ? document.getElementById('mp-ftp-pass').value : '',
        dir: v('mp-ftp-dir') || '/',
        minutes: Math.max(MP_FTP_MIN_MINUTES, parseInt(v('mp-ftp-minutes'), 10) || MP_FTP_DEFAULT_MINUTES),
        secure: !!(secure && secure.checked)
    };
}

// Folders holding a careerSavegame.xml, up to three levels below the start.
async function mpFtpFindSaves(conn, start, depth = 3, out = [], budget = { dirs: 40 }) {
    if (budget.dirs-- <= 0) return out;
    let list;
    try { list = await conn.list(start); } catch (e) { return out; }
    if (list.some(f => !f.isDirectory && f.name === 'careerSavegame.xml')) out.push(start);
    if (depth <= 0) return out;
    const dirs = list.filter(f => f.isDirectory && !f.name.startsWith('.'))
        .sort((a, b) => (/savegame|profile/i.test(b.name) ? 1 : 0) - (/savegame|profile/i.test(a.name) ? 1 : 0));
    for (const d of dirs) {
        if (out.length >= 10) break;
        await mpFtpFindSaves(conn, mpFtpJoin(start, d.name), depth - 1, out, budget);
    }
    return out;
}

async function mpFtpTestFromForm() {
    const farm = getCurrentFarm();
    const cfg = mpFtpFormValues();
    if (!cfg.password && farm && farm.ftp && farm.ftp.host === cfg.host) cfg.password = await mpFtpPassword(farm);
    const box = document.getElementById('mp-ftp-found');
    if (box) box.innerHTML = `<p class="settings-hint">${escapeHtml(t('mpFtpTesting'))}</p>`;
    let conn;
    try {
        conn = await mpFtpNet.connect(cfg);
        const found = await mpFtpFindSaves(conn, cfg.dir || '/');
        if (!box) return;
        box.innerHTML = found.length
            ? `<p class="settings-hint">${escapeHtml(t('mpFtpFound'))}</p>${found.map(d => `<button type="button" class="save-choice mp-ftp-found" data-dir="${escapeHtml(d)}"><span class="save-choice-title">${escapeHtml(d)}</span></button>`).join('')}`
            : `<p class="settings-hint">${escapeHtml(t('mpFtpNoneFound'))}</p>`;
    } catch (e) {
        if (box) box.innerHTML = `<p class="settings-hint is-error">${escapeHtml(t('mpErrorFtp').replace('{error}', e.message))}</p>`;
    } finally {
        if (conn) try { conn.close(); } catch (e) { /* closed */ }
    }
}

async function mpFtpSaveFromForm() {
    const farm = getCurrentFarm();
    if (!farm) return;
    const cfg = mpFtpFormValues();
    if (!cfg.host || !cfg.user) { await showNotice(t('noticeErrorTitle'), t('mpFtpMissing'), true); return; }
    const old = farm.ftp || {};
    const ftpCfg = { host: cfg.host, port: cfg.port, user: cfg.user, dir: cfg.dir, minutes: cfg.minutes, secure: cfg.secure };
    if (cfg.password) {
        try { ftpCfg.pass = await ipcRenderer.invoke('mp-encrypt', cfg.password); }
        catch (e) { await showNotice(t('noticeErrorTitle'), t('mpFtpNoEncrypt'), true); return; }
    } else if (old.pass && old.host === cfg.host && old.user === cfg.user) ftpCfg.pass = old.pass;
    farm.ftp = ftpCfg;
    // The farm reads the fetched copy from now on (unless it plays from the share).
    if (mpRole(farm) !== 'player') {
        farm.saveSource = 'ftp';
        farm.saveGamePath = path.join(mpFtpLocalDir(farm), 'careerSavegame.xml');
    }
    saveFarmData(farm, { touch: false, undo: false });
    const res = await mpFtpFetchNow(farm);
    if (res) {
        const fresh = getCurrentFarm();
        resolveGameFarmId(fresh);
        if (await confirmGameFarm(fresh)) saveFarmData(fresh, { touch: false, undo: false });
        openPlanner(fresh.id);
    }
    mpRenderSettings(getCurrentFarm());
}

async function mpFtpRemove(farm) {
    const ok = await showConfirm({ title: t('mpFtpRemove'), body: t('mpFtpRemoveBody'), confirmText: t('confirm') });
    if (!ok) return;
    delete farm.ftp;
    if (farm.saveSource === 'ftp') delete farm.saveSource;   // keeps the last copy as its save
    saveFarmData(farm, { touch: false, undo: false });
    delete mpFtpLast[farm.id];
    mpRenderSettings(getCurrentFarm());
    mpRenderBadge();
}
