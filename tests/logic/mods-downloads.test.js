// A player who joins a multiplayer game has the server's mods (the map,
// Precision Farming) only where the game downloaded them: modsDownloads in the
// game folder. A save copied from the host (a room, a shared folder) reads its
// map from there, or the plan has no soil, pH and lime.

test('mods downloads: a joined game\'s map is found in modsDownloads', () => {
    const locator = require('./mod-locator');
    const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'fp-mpmods-'));
    const gameDir = path.join(tmp, 'FarmingSimulator2025');
    fs.mkdirSync(path.join(gameDir, 'mods'), { recursive: true });
    fs.mkdirSync(path.join(gameDir, 'modsDownloads'), { recursive: true });
    fs.writeFileSync(path.join(gameDir, 'modsDownloads', 'FS25_HostMap.zip'), 'zip');
    const save = path.join(tmp, 'server-shares', 'ROOM-1', 'save', 'careerSavegame.xml');
    fs.mkdirSync(path.dirname(save), { recursive: true });
    fs.writeFileSync(save, '<careerSavegame><settings><mapId>FS25_HostMap.MapUS</mapId></settings><mod modName="FS25_HostMap"/></careerSavegame>');
    try {
        locator.setDefaultGameDir(gameDir);
        assert.strictEqual(locator.locateMod(save, 'FS25_HostMap'), path.join(gameDir, 'modsDownloads'));
    } finally {
        locator.setDefaultGameDir(LOCAL_GAME_DIR);
    }
});
