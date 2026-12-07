// The game's install folder, where the base game maps lie unpacked.
// (No backslashes or template strings here: the file runs inside one.)
const giT = require('./game-install');
const BS = String.fromCharCode(92);

test('game install: the log names the install folder, a mod path is no install', () => {
    const log = [
        'AMD FFX loader DLL: D:' + BS + 'Games' + BS + 'FS25' + BS + 'x64' + BS + 'amd_fidelityfx_loader_dx12.dll',
        '2026-11-15 13:28:37.847 D:/Games/FS25/pdlc/pumpsAndHosesPack/data/shared/hoses/hoses.i3d (242.75 ms)',
        'Info: Loading map: C:/Users/x/Documents/My Games/FarmingSimulator2025/mods/FS25_Map/data/map.i3d'
    ].join('\n');
    const dirs = giT.installDirsFromLog(log);
    assert.strictEqual(dirs[0], path.normalize('D:/Games/FS25'));
    assert.strictEqual(dirs.length, 2, 'the same folder once, the mod path as a candidate');
    const vdf = ['"0"', '{', '"path"  "C:' + BS + BS + 'Steam"', '}', '"1"', '{', '"path"  "E:' + BS + BS + 'SteamLibrary"', '}'].join('\n');
    assert.deepStrictEqual(giT.steamLibraries(vdf), ['C:' + BS + 'Steam', 'E:' + BS + 'SteamLibrary']);
});

test('game install: found from the game\'s log; a DLC map says why it can\'t be read', () => {
    const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'fp-install-'));
    try {
        const install = path.join(tmp, 'Farming Simulator 25');
        fs.mkdirSync(path.join(install, 'data', 'maps', 'mapUS'), { recursive: true });
        const gameDir = path.join(tmp, 'FarmingSimulator2025');
        fs.mkdirSync(path.join(gameDir, 'savegame1'), { recursive: true });
        fs.writeFileSync(path.join(gameDir, 'log.txt'), 'Loading map: ' + install.split(BS).join('/') + '/data/maps/mapUS/mapUS.i3d\n');
        assert.strictEqual(giT.findGameInstall(gameDir), install);
        const career = path.join(gameDir, 'savegame1', 'careerSavegame.xml');
        fs.writeFileSync(career, '<careerSavegame><settings><mapId>pdlc_highlandsFishingPack.HighlandsFishingMap</mapId></settings></careerSavegame>');
        assert.strictEqual(readFieldSoilFromSave(career).reason, 'dlcmap');
        // A base game map whose files the install doesn't have.
        fs.writeFileSync(career, '<careerSavegame><settings><mapId>MapUS</mapId></settings></careerSavegame>');
        assert.strictEqual(readFieldSoilFromSave(career).reason, 'nomap');
    } finally {
        fs.rmSync(tmp, { recursive: true, force: true });
    }
});

test('game check: a check that fails counts as running, so nothing writes', async () => {
    const gi = giT;
    assert.ok(['running', 'closed', 'unknown'].includes(await gi.gameRunState()));
    assert.ok(['running', 'closed', 'unknown'].includes(gi.gameRunStateSync()));
    gameCheckUnknown = true;
    assert.strictEqual(gameRunningText('tlGameRunning'), t('gameCheckFailed'));
    gameCheckUnknown = false;
    assert.strictEqual(gameRunningText('tlGameRunning'), t('tlGameRunning'));
});
