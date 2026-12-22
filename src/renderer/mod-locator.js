// Where a savegame's mods actually live. Players don't always use the default
// <FarmingSimulator2025>/mods folder:
//   - gameSettings.xml <modsDirectoryOverride active="true" directory="…"/>
//     points the game at another folder (set by hand or by a mod manager);
//   - FSG Mod Assistant keeps several "collections" (one folder each, listed
//     in its config.json "modFolders") and switches the override between them,
//     so a savegame may belong to a collection that isn't active right now.
// modsDirsForSave() returns every candidate folder that exists, the one holding
// most of the savegame's active mods (careerSavegame.xml <mod modName>) first;
// locateMod() finds the folder that has a given mod (folder or .zip).
const fs = require('fs');
const path = require('path');
const os = require('os');

function isDir(p) {
    try { return fs.statSync(p).isDirectory(); } catch { return false; }
}

function attr(tag, name) {
    const m = tag.match(new RegExp('\\b' + name + '\\s*=\\s*"([^"]*)"'));
    return m ? m[1] : null;
}

// This computer's <FarmingSimulator2025> folder, set by renderer.js
// (Documents\My Games\FarmingSimulator2025 next to the farms' folder).
let defaultGameDir = null;
function setDefaultGameDir(dir) {
    defaultGameDir = dir || null;
    cache.clear();
}

// A save that lies in a game folder (<FarmingSimulator2025>/savegameN). The
// copies the app makes for multiplayer are in folders named otherwise
// (<share>/save, <data>/remote-saves/<farm>/savegame).
function isInGameDir(saveGamePath) {
    return !!saveGamePath && /^savegame\d+$/i.test(path.basename(path.dirname(saveGamePath)));
}

// <savegameN>/careerSavegame.xml -> <FarmingSimulator2025>. A copy of a save
// kept elsewhere (a multiplayer host's save in a shared folder, one fetched
// over FTP) has no game folder around it: its mods are the ones the game
// downloaded into this computer's own game folder, so that one stands in.
function gameDirForSave(saveGamePath) {
    if (!saveGamePath) return null;
    if (defaultGameDir && !isInGameDir(saveGamePath)) return defaultGameDir;
    return path.dirname(path.dirname(saveGamePath));
}

function overrideDir(gameDir) {
    try {
        const gs = fs.readFileSync(path.join(gameDir, 'gameSettings.xml'), 'utf-8');
        const tag = (gs.match(/<modsDirectoryOverride\b[^>]*>/) || [])[0];
        if (tag && attr(tag, 'active') === 'true') {
            const dir = attr(tag, 'directory');
            if (dir && isDir(dir)) return dir;
        }
    } catch { /* no gameSettings.xml — default folder only */ }
    return null;
}

// FSG Mod Assistant (electron-store config.json in %APPDATA%\<app>).
const MOD_ASSISTANT_APP_DIRS = ['FSModAssistant', 'fsg-mod-assistant', 'FSG Mod Assistant'];
function modAssistantFolders() {
    const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
    for (const app of MOD_ASSISTANT_APP_DIRS) {
        try {
            const cfg = JSON.parse(fs.readFileSync(path.join(appData, app, 'config.json'), 'utf-8'));
            if (Array.isArray(cfg.modFolders)) return cfg.modFolders.filter(p => typeof p === 'string' && isDir(p));
        } catch { /* not installed / unreadable */ }
    }
    return [];
}

// Folders of the mod manager's libraries, set by mod-manager.js.
let libraryDirs = [];
function setLibraryDirs(dirs) {
    libraryDirs = Array.isArray(dirs) ? dirs.slice() : [];
    cache.clear();
}

function clearModsDirCache() {
    cache.clear();
}

// Where mods are looked for, to hand to a child process (field-map-worker.js)
// so it finds the same folders.
function locatorState() {
    return { defaultGameDir, libraryDirs: libraryDirs.slice() };
}
function setLocatorState(state) {
    defaultGameDir = (state && state.defaultGameDir) || null;
    libraryDirs = (state && Array.isArray(state.libraryDirs)) ? state.libraryDirs.slice() : [];
    cache.clear();
}

function activeModsOfSave(saveGamePath) {
    try {
        const career = fs.readFileSync(saveGamePath, 'utf-8');
        return [...career.matchAll(/<mod\b[^>]*\bmodName="([^"]+)"/g)].map(m => m[1]);
    } catch { return []; }
}

function hasMod(dir, modName) {
    return isDir(path.join(dir, modName)) || fs.existsSync(path.join(dir, modName + '.zip'));
}

// Short cache: every panel asks for the same save's folders right after each
// other, and auto-sync re-reads the save every few seconds.
const CACHE_MS = 15000;
const cache = new Map();

function modsDirsForSave(saveGamePath) {
    if (!saveGamePath) return [];
    const hit = cache.get(saveGamePath);
    if (hit && Date.now() - hit.at < CACHE_MS) return hit.dirs;

    const gameDir = gameDirForSave(saveGamePath);
    const seen = new Set();
    const dirs = [];
    const add = (p, source) => {
        if (!p || !isDir(p)) return;
        const key = path.resolve(p).toLowerCase();
        if (seen.has(key)) return;
        seen.add(key);
        dirs.push({ dir: p, source });
    };
    add(overrideDir(gameDir), 'override');
    add(path.join(gameDir, 'mods'), 'default');
    modAssistantFolders().forEach(p => add(p, 'modAssistant'));
    libraryDirs.forEach(p => add(p, 'library'));
    // A player who joins a multiplayer game gets the server's mods (the map,
    // Precision Farming…) downloaded here by the game, not into mods.
    add(path.join(gameDir, 'modsDownloads'), 'downloads');

    const mods = activeModsOfSave(saveGamePath);
    dirs.forEach((d, i) => { d.order = i; d.score = mods.filter(m => hasMod(d.dir, m)).length; });
    dirs.sort((a, b) => b.score - a.score || a.order - b.order);

    const result = dirs.map(d => d.dir);
    cache.set(saveGamePath, { at: Date.now(), dirs: result });
    return result;
}

// Folder holding most of this save's mods — for "scan the whole mods folder"
// jobs like breed pictures.
function primaryModsDir(saveGamePath) {
    return modsDirsForSave(saveGamePath)[0] || null;
}

function locateMod(saveGamePath, modName) {
    if (!modName) return null;
    return modsDirsForSave(saveGamePath).find(dir => hasMod(dir, modName)) || null;
}

module.exports = { gameDirForSave, setDefaultGameDir, isInGameDir, modsDirsForSave, primaryModsDir, locateMod, modAssistantFolders, overrideDir, activeModsOfSave, hasMod, setLibraryDirs, clearModsDirCache, locatorState, setLocatorState };
