const { app, BrowserWindow, ipcMain, dialog, shell, safeStorage, screen } = require('electron');
const path = require('path');
const fs = require('fs');
const DiscordPresence = require('./discord-presence');
const updater = require('./updater');

// Discord "application" id for Rich Presence. Create one (free) at
// https://discord.com/developers/applications — the app name shown on the
// profile is the application's name, and you can upload a 512x512 art asset
// there named "logo" to get the game icon (see largeImageKey in renderer.js).
// Leave as-is / empty to disable the integration entirely.
const DISCORD_CLIENT_ID = process.env.FARMER_PLANNER_DISCORD_ID || '1546951675217182821';

const discordPresence = new DiscordPresence(DISCORD_CLIENT_ID);

// --- Where the user's farms live ---------------------------------------------
// Kept under Documents\Farmer Planner (not AppData) so people can find, copy
// and sync their data without digging through hidden folders. Resolved once the
// app is ready; the renderer asks for it via the synchronous 'get-data-dir'
// IPC below.
let dataDir = null;

function copyDirRecursive(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const from = path.join(src, entry.name);
    const to = path.join(dest, entry.name);
    if (entry.isDirectory()) copyDirRecursive(from, to);
    else if (!fs.existsSync(to)) fs.copyFileSync(from, to);
  }
}

function resolveDataDir() {
  dataDir = path.join(app.getPath('documents'), 'Farmer Planner');
  try {
    fs.mkdirSync(dataDir, { recursive: true });

    // One-time migration from the old %APPDATA%\FarmerPlanner location. We copy
    // (not move) and leave a marker so the old folder stays as a safety net and
    // the migration never runs twice.
    const legacyDir = path.join(app.getPath('appData'), 'FarmerPlanner');
    const migratedMarker = path.join(dataDir, '.migrated-from-appdata');
    if (fs.existsSync(legacyDir) && !fs.existsSync(migratedMarker)) {
      copyDirRecursive(legacyDir, dataDir);
      fs.writeFileSync(migratedMarker, new Date().toISOString(), 'utf-8');
      console.log('Migrated farm data from', legacyDir, 'to', dataDir);
    }
  } catch (err) {
    console.error('Could not prepare data directory:', err);
  }
}

// Renderer resolves its data folder through this at startup (synchronous so the
// rest of renderer.js can stay simple).
ipcMain.on('get-data-dir', (event) => {
  event.returnValue = dataDir;
});

// The mod manager waits here for a mod the browser downloads from ModHub.
ipcMain.on('get-downloads-dir', (event) => {
  try { event.returnValue = app.getPath('downloads'); } catch (e) { event.returnValue = ''; }
});

// Farm folders only (a direct child of the data folder), so the renderer can't
// trash or open anything else.
function farmFolderPath(folderName) {
  if (!dataDir || typeof folderName !== 'string' || !folderName || folderName !== path.basename(folderName)) return null;
  return path.join(dataDir, folderName);
}

// Deleting a farm when the folder can't be removed in place (OneDrive keeps
// files open): move it to the Recycle Bin instead.
ipcMain.handle('trash-farm-folder', async (event, folderName) => {
  const p = farmFolderPath(folderName);
  if (!p || !fs.existsSync(p)) return false;
  try {
    await shell.trashItem(p);
    return true;
  } catch (err) {
    console.error('Moving the farm folder to the Recycle Bin failed:', err);
    return false;
  }
});

// The mod manager's Recycle Bin. shell.trashItem only works here: in the
// renderer Windows fails with "Failed to create FileOperation instance".
ipcMain.handle('trash-path', async (event, p) => {
  if (typeof p !== 'string' || !path.isAbsolute(p) || path.parse(p).root === path.resolve(p)) {
    throw new Error('Not a path to trash: ' + p);
  }
  // Nothing there, nothing to trash (trashItem would fail with "Failed to parse path").
  if (!fs.existsSync(p)) return;
  await shell.trashItem(path.resolve(p));
});

ipcMain.handle('open-farm-folder', (event, folderName) => {
  const p = farmFolderPath(folderName);
  return p && fs.existsSync(p) ? shell.openPath(p) : null;
});

// Multiplayer: the password of a rented server's FTP, kept encrypted with
// Windows' DPAPI (only this Windows user on this computer can read it back).
ipcMain.handle('mp-encrypt', (event, text) => {
  if (!safeStorage.isEncryptionAvailable()) throw new Error('encryption unavailable');
  return safeStorage.encryptString(String(text)).toString('base64');
});
ipcMain.handle('mp-decrypt', (event, b64) => {
  if (!b64 || !safeStorage.isEncryptionAvailable()) return '';
  try { return safeStorage.decryptString(Buffer.from(String(b64), 'base64')); } catch (e) { return ''; }
});

ipcMain.on('get-app-version', (event) => {
  event.returnValue = app.getVersion();
});

// Update popup -> the version's entry on the website's Versions page, in the
// app's language. The address is built here from the version alone, so the
// renderer can't open anything else.
const VERSIONS_PAGES = {
  en: 'https://farmerplanner.pl/versions/',
  pl: 'https://farmerplanner.pl/pl/wersje/',
  de: 'https://farmerplanner.pl/de/versionen/'
};
ipcMain.handle('open-release-page', (event, version, lang) => {
  if (typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version)) return null;
  const page = VERSIONS_PAGES[lang] || VERSIONS_PAGES.en;
  return shell.openExternal(page + '#v' + version.replace(/\./g, '-'));
});

// Settings -> Help: fixed addresses only, picked by name.
const HELP_PAGES = {
  issues: { en: 'https://github.com/WiktorParylak/farmer-planner/issues/new' },
  contact: { en: 'https://farmerplanner.pl/contact/', pl: 'https://farmerplanner.pl/pl/kontakt/', de: 'https://farmerplanner.pl/de/kontakt/' }
};
ipcMain.handle('open-help-page', (event, target, lang) => {
  const pages = HELP_PAGES[target];
  if (!pages) return null;
  return shell.openExternal(pages[lang] || pages.en);
});

// Where we remember the window's last size/position/maximized state.
const stateFilePath = path.join(app.getPath('userData'), 'window-state.json');

function loadWindowState() {
  const defaults = { width: 1920, height: 1080, x: undefined, y: undefined, isMaximized: false };
  try {
    if (fs.existsSync(stateFilePath)) {
      const saved = JSON.parse(fs.readFileSync(stateFilePath, 'utf-8'));
      return { ...defaults, ...saved };
    }
  } catch (err) {
    console.error('Could not read saved window state, using defaults:', err);
  }
  return defaults;
}

function saveWindowState(win) {
  try {
    if (!win || win.isDestroyed()) return;
    const isMaximized = win.isMaximized();
    // getNormalBounds() gives the un-maximized size, so restoring later
    // doesn't leave you stuck at full-screen dimensions.
    const bounds = isMaximized ? win.getNormalBounds() : win.getBounds();

    fs.writeFileSync(stateFilePath, JSON.stringify({
      width: bounds.width,
      height: bounds.height,
      x: bounds.x,
      y: bounds.y,
      isMaximized
    }, null, 2), 'utf-8');
  } catch (err) {
    console.error('Could not save window state:', err);
  }
}

// The saved size and place, fitted to the screens there are now: a window
// larger than a laptop's screen, or left on a monitor that was unplugged
// (its title bar out of reach, the window has no frame), comes back in view.
function fitWindowState(state) {
  let displays = [];
  try { displays = screen.getAllDisplays(); } catch (e) { return state; }
  if (!displays.length) return state;
  const hasPlace = Number.isFinite(state.x) && Number.isFinite(state.y);
  const onScreen = hasPlace && displays.find(d => {
    const a = d.workArea;
    // The top strip (the title bar) must be on a screen, enough of it to drag.
    return state.x + 100 <= a.x + a.width && state.x + state.width - 100 >= a.x
      && state.y >= a.y && state.y + 32 <= a.y + a.height;
  });
  const area = (onScreen || screen.getPrimaryDisplay()).workArea;
  const width = Math.max(800, Math.min(state.width || 1920, area.width));
  const height = Math.max(600, Math.min(state.height || 1080, area.height));
  if (onScreen) {
    return { ...state, width, height,
      x: Math.min(Math.max(state.x, area.x), area.x + area.width - width),
      y: Math.min(Math.max(state.y, area.y), area.y + area.height - height) };
  }
  // No place, or off every screen: centred on the main one.
  return { ...state, width, height,
    x: area.x + Math.round((area.width - width) / 2),
    y: area.y + Math.round((area.height - height) / 2) };
}

function createWindow() {
  const state = fitWindowState(loadWindowState());

  const win = new BrowserWindow({
    width: state.width,
    height: state.height,
    x: state.x,
    y: state.y,
    minWidth: 800,
    minHeight: 600,
    frame: false,
    backgroundColor: '#16261D',
    icon: path.join(__dirname, '..', '..', 'Assets', 'Logo.ico'),
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false,
      enableRemoteModule: true
    }
  });

  if (state.isMaximized) win.maximize();

  // The window has Node access: it never opens another page in itself or in
  // a new window. Links go to the browser (https only), anything else is dropped.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (url !== win.webContents.getURL()) e.preventDefault();
  });

  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));

  // Debounce saving while the user is actively dragging/resizing.
  let saveTimeout = null;
  const scheduleSave = () => {
    clearTimeout(saveTimeout);
    saveTimeout = setTimeout(() => saveWindowState(win), 400);
  };
  win.on('resize', scheduleSave);
  win.on('move', scheduleSave);
  win.on('close', () => saveWindowState(win));

  // Let the custom titlebar button swap its icon between "maximize" / "restore".
  win.on('maximize', () => win.webContents.send('window-maximized-change', true));
  win.on('unmaximize', () => win.webContents.send('window-maximized-change', false));

  ipcMain.on('window-minimize', () => win.minimize());
  ipcMain.on('window-maximize-toggle', () => {
    if (win.isMaximized()) win.unmaximize();
    else win.maximize();
  });
  ipcMain.on('window-close', () => win.close());

  // Native save/open dialogs — used for exporting/importing farm backups.
  ipcMain.handle('show-save-dialog', (event, options) => dialog.showSaveDialog(win, options));
  ipcMain.handle('show-open-dialog', (event, options) => dialog.showOpenDialog(win, options));
  // A part of the page as PNG bytes (the year review's "Save as image").
  ipcMain.handle('capture-rect', async (event, rect) => {
    const r = rect && {
      x: Math.max(0, Math.round(rect.x)), y: Math.max(0, Math.round(rect.y)),
      width: Math.max(1, Math.round(rect.width)), height: Math.max(1, Math.round(rect.height))
    };
    const image = await win.webContents.capturePage(r || undefined);
    return image.toPNG();
  });

  // The renderer's recent warnings/errors (uncaught ones included) for the
  // diagnostic file. Kept here so DevTools still shows where each came from.
  win.webContents.on('console-message', (event, level, message, line, sourceId) => {
    if (level < 2) return;
    consoleLog.push({
      time: new Date().toISOString(),
      level: level === 2 ? 'warn' : 'error',
      text: String(message).slice(0, 4000),
      source: sourceId ? path.basename(sourceId) + ':' + line : ''
    });
    if (consoleLog.length > CONSOLE_LOG_LIMIT) consoleLog.splice(0, consoleLog.length - CONSOLE_LOG_LIMIT);
  });
}

updater.register();

const CONSOLE_LOG_LIMIT = 200;
const consoleLog = [];
ipcMain.handle('get-console-log', () => consoleLog.slice());

// --- Discord Rich Presence bridge ---
// The renderer knows what the user is doing (which farm, how many fields); it
// pushes a plain activity object here and the main process talks to Discord.
ipcMain.on('discord-presence:set', (event, activity) => {
  discordPresence.setActivity(activity);
});
ipcMain.on('discord-presence:clear', () => {
  discordPresence.clearActivity();
});

app.whenReady().then(() => {
  resolveDataDir();
  createWindow();
  discordPresence.connect();
});

app.on('before-quit', () => discordPresence.destroy());

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
