// Where the game itself is installed — the base game's maps (data/maps/mapUS…)
// lie there unpacked, so a save on one of them can be read like a map mod.
// Read only, never written. Tried in order:
//   - the game's own log (<FarmingSimulator2025>/log.txt and logs/), which
//     names files under the install folder whatever store it came from;
//   - Steam's library folders (steamapps/libraryfolders.vdf);
//   - the usual install folders of the Giants and Epic versions.
// A folder counts only when it has data/maps.
const fs = require('fs');
const path = require('path');

const STEAM_DIRS = ['C:\\Program Files (x86)\\Steam', 'C:\\Program Files\\Steam'];
const STEAM_GAME = path.join('steamapps', 'common', 'Farming Simulator 25');
const DEFAULT_DIRS = [
    'C:\\Program Files\\Farming Simulator 2025',
    'C:\\Program Files (x86)\\Farming Simulator 2025',
    'C:\\Program Files\\Epic Games\\FarmingSimulator25',
    'C:\\Program Files\\Epic Games\\Farming Simulator 25'
];

function isGameDir(dir) {
    try { return fs.statSync(path.join(dir, 'data', 'maps')).isDirectory(); } catch { return false; }
}

// Folders the log names before a game subfolder (x64, pdlc, data), e.g.
// "C:/Program Files (x86)/Steam/steamapps/common/Farming Simulator 25/pdlc/…".
function installDirsFromLog(text) {
    const out = [];
    for (const m of String(text).matchAll(/([A-Za-z]:[\\/][^\r\n'"<>|*?]*?)[\\/](?:x64|pdlc|data)[\\/]/g)) {
        const dir = path.normalize(m[1]);
        if (!out.includes(dir)) out.push(dir);
    }
    return out;
}

function logCandidates(gameDir) {
    if (!gameDir) return [];
    const files = [path.join(gameDir, 'log.txt')];
    try {
        const logs = path.join(gameDir, 'logs');
        fs.readdirSync(logs).filter(f => /\.txt$/i.test(f))
            .map(f => path.join(logs, f))
            .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)
            .slice(0, 3).forEach(f => files.push(f));
    } catch { /* no logs folder */ }
    const out = [];
    files.forEach(f => {
        try {
            // The paths come early in the log; no need to read a long one whole.
            const fd = fs.openSync(f, 'r');
            const buf = Buffer.alloc(Math.min(fs.fstatSync(fd).size, 512 * 1024));
            fs.readSync(fd, buf, 0, buf.length, 0);
            fs.closeSync(fd);
            installDirsFromLog(buf.toString('utf-8')).forEach(d => { if (!out.includes(d)) out.push(d); });
        } catch { /* unreadable: next one */ }
    });
    return out;
}

// Library roots from libraryfolders.vdf ("path"  "D:\\SteamLibrary").
function steamLibraries(vdf) {
    return [...String(vdf).matchAll(/"path"\s+"([^"]+)"/g)].map(m => m[1].replace(/\\\\/g, '\\'));
}

function steamCandidates() {
    const out = [];
    STEAM_DIRS.forEach(steam => {
        out.push(path.join(steam, STEAM_GAME));
        try {
            steamLibraries(fs.readFileSync(path.join(steam, 'steamapps', 'libraryfolders.vdf'), 'utf-8'))
                .forEach(lib => out.push(path.join(lib, STEAM_GAME)));
        } catch { /* no Steam here */ }
    });
    return out;
}

const installCache = new Map();
// <FarmingSimulator2025> (the game's documents folder) -> install folder or null.
function findGameInstall(gameDir) {
    if (installCache.has(gameDir)) return installCache.get(gameDir);
    const found = [...logCandidates(gameDir), ...steamCandidates(), ...DEFAULT_DIRS].find(isGameDir) || null;
    // Not found is asked again: the game may write its log later.
    if (found) installCache.set(gameDir, found);
    return found;
}

// Whether Farming Simulator 25 is running: 'running', 'closed', or 'unknown'
// when Windows couldn't be asked (tasklist missing, blocked or too slow).
// The game runs as FarmingSimulator2025Game.exe, started by FarmingSimulator2025.exe.
const TASKLIST_ARGS = ['/FI', 'IMAGENAME eq FarmingSimulator2025*', '/NH'];

function runStateFrom(err, out) {
    if (err) return 'unknown';
    return /FarmingSimulator2025/i.test(String(out || '')) ? 'running' : 'closed';
}

function gameRunState() {
    return new Promise(resolve => {
        require('child_process').execFile('tasklist', TASKLIST_ARGS, { windowsHide: true, timeout: 15000 }, (err, out) => resolve(runStateFrom(err, out)));
    });
}

// The same for the workers, which check again right before they write.
function gameRunStateSync() {
    try {
        return runStateFrom(null, require('child_process').execFileSync('tasklist', TASKLIST_ARGS, { windowsHide: true, timeout: 15000, encoding: 'utf-8' }));
    } catch (e) {
        return 'unknown';
    }
}

module.exports = { findGameInstall, installDirsFromLog, steamLibraries, gameRunState, gameRunStateSync };
