// The game's fill type icons next to crop and product names: bundled base-game
// icons, the map's own ones, and the BC7 decoder they come through.

test('fill icons: BC7 mode 6 block decodes to its endpoint colour', () => {
    const { decodeDds } = require('./dds');
    const block = Buffer.alloc(16);
    let pos = 0;
    const put = (v, n) => { for (let k = 0; k < n; k++, pos++) if ((v >> k) & 1) block[pos >> 3] |= 1 << (pos & 7); };
    put(1 << 6, 7);                 // mode 6
    [127, 0, 64, 0, 0, 0, 127, 0].forEach(v => put(v, 7));  // R0 R1 G0 G1 B0 B1 A0 A1
    put(1, 1); put(0, 1);           // p-bits: endpoint 0 gets 1
    // all indices 0 -> every pixel is endpoint 0
    const head = Buffer.alloc(148);
    head.writeUInt32LE(0x20534444, 0); head.writeUInt32LE(124, 4);
    head.writeUInt32LE(4, 12); head.writeUInt32LE(4, 16);
    head.writeUInt32LE(0x4, 80); head.write('DX10', 84, 'latin1');
    head.writeUInt32LE(98, 128);
    const img = decodeDds(Buffer.concat([head, block]));
    assert.ok(img, 'BC7 is read');
    assert.deepStrictEqual(Array.from(img.data.slice(0, 4)), [255, 129, 1, 255]);
    assert.deepStrictEqual(Array.from(img.data.slice(60, 64)), [255, 129, 1, 255]);
});

test('fill icons: crops, fill types and animal sub types find the game\'s icon', () => {
    const file = src => path.join(__dirname, src);
    for (const name of ['Wheat', 'Oilseedradish', 'Meadow', 'LIQUIDMANURE', 'MILK', 'COW_HOLSTEIN', 'Sugarbeet', 'SEEDS']) {
        const src = fillIconSrc(name);
        assert.ok(src, 'icon for ' + name);
        assert.ok(fs.existsSync(file(src)), src);
    }
    assert.ok(fillIconSrc('Oilseedradish').endsWith('/oilradish.png'));
    assert.ok(fillIconSrc('COW_HOLSTEIN').endsWith('/cow.png'));
    assert.strictEqual(fillIconSrc('Rye'), null, 'no base-game icon for a map crop');
    ['Winterwheat', 'WHEAT_WINTER', 'Springwheat'].forEach(n => assert.ok(String(fillIconSrc(n)).endsWith('/wheat.png'), n));
    assert.ok(String(fillIconSrc('Winterbarley')).endsWith('/barley.png'));
    assert.strictEqual(fillIconHtml('Rye'), '');
    assert.ok(/^<img class="fill-icon"[^>]*alt=""/.test(fillIconHtml('Wheat')));
});

test('fill icons: a map mod\'s own icons come from its fillTypes, .png path read as .dds', async () => {
    const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'fp-fillicons-'));
    const farm = await freshFarm();
    try {
        const game = path.join(tmp, 'FarmingSimulator2025'), map = path.join(game, 'mods', 'FS25_TestMap');
        const put = (rel, data) => { fs.mkdirSync(path.dirname(path.join(map, rel)), { recursive: true }); fs.writeFileSync(path.join(map, rel), data); };
        put('modDesc.xml', '<modDesc><maps><map id="TestMap" configFilename="maps/testMap.xml"/></maps></modDesc>');
        put('maps/testMap.xml', '<map><fruitTypes><fruitType filename="foliage/rye/rye.xml"/></fruitTypes><fillTypes filename="maps/fillTypes.xml"/></map>');
        put('foliage/rye/rye.xml', '<fruitType name="rye"/>');
        put('maps/fillTypes.xml', '<map><fillTypes>'
            + '<fillType name="WHEAT"><image hud="$dataS/menu/hud/fillTypes/hud_fill_wheat.png"/></fillType>'
            + '<fillType name="RYE"><image hud="maps/huds/hud_fill_rye.png"/></fillType>'
            + '<fillType name="HARD_WHEAT"><image hud="$dataS/menu/hud/fillTypes/hud_fill_wheat.png"/></fillType>'
            + '<fillType name="../../EVIL"><image hud="maps/huds/hud_fill_rye.png"/></fillType>'
            + '<!-- <fillType name="OLD"><image hud="maps/huds/hud_fill_rye.png"/></fillType> -->'
            + '</fillTypes></map>');
        // 4x4 plain 32-bit DDS, solid red.
        const dds = Buffer.alloc(128 + 64);
        dds.writeUInt32LE(0x20534444, 0); dds.writeUInt32LE(124, 4);
        dds.writeUInt32LE(4, 12); dds.writeUInt32LE(4, 16);
        dds.writeUInt32LE(0x41, 80); dds.writeUInt32LE(32, 88);
        dds.writeUInt32LE(0xff0000, 92); dds.writeUInt32LE(0xff00, 96); dds.writeUInt32LE(0xff, 100); dds.writeUInt32LE(0xff000000, 104);
        for (let i = 0; i < 16; i++) dds.writeUInt32LE(0xffff0000, 128 + i * 4);
        put('maps/huds/hud_fill_rye.dds', dds);
        fs.mkdirSync(path.join(game, 'savegame1'), { recursive: true });
        const save = path.join(game, 'savegame1', 'careerSavegame.xml');
        fs.writeFileSync(save, '<careerSavegame><settings><mapId>FS25_TestMap.TestMap</mapId></settings></careerSavegame>');

        loadFarmConfigs({ ...farm, saveGamePath: save });
        const rye = fillIconSrc('Rye');
        assert.ok(rye && rye.startsWith('file:'), String(rye));
        const png = fs.readFileSync(require('url').fileURLToPath(rye));
        const { decodePng } = require('./tramlines-core');
        const img = decodePng(png);
        assert.strictEqual(img.w, 64);
        assert.deepStrictEqual(Array.from(img.rgba.slice(0, 4)), [255, 0, 0, 255]);
        assert.ok(fillIconSrc('Wheat').startsWith('../../data/'), 'base-game icon stays the bundled one');
        assert.ok(String(fillIconSrc('Hardwheat')).endsWith('/wheat.png'), 'a map crop with a game icon shows it');
        assert.strictEqual(fillIconSrc('OLD'), null, 'commented-out fill type is skipped');
        const cacheDir = path.dirname(path.dirname(require('url').fileURLToPath(rye)));
        assert.ok(!fs.existsSync(path.join(cacheDir, 'evil.png')) && !fs.existsSync(path.join(path.dirname(cacheDir), 'evil.png')), 'a fill type name can\'t leave the cache folder');

        // Second load reads the cache: same file, not written again.
        const before = fs.statSync(require('url').fileURLToPath(rye)).mtimeMs;
        loadFarmConfigs({ ...farm, saveGamePath: save });
        assert.strictEqual(fs.statSync(require('url').fileURLToPath(fillIconSrc('Rye'))).mtimeMs, before);
    } finally {
        loadFarmConfigs(farm);
        fs.rmSync(tmp, { recursive: true, force: true });
    }
    assert.strictEqual(fillIconSrc('Rye'), null, 'the map\'s icons go with its farm');
});

test('fill icons: a cache folder Windows won\'t remove still gets the map\'s icons', async () => {
    const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'fp-fillicons-'));
    const farm = await freshFarm();
    const outDir = path.join(MAP_FILL_ICON_DIR, 'FS25_LockedMap');
    const rmSync = fs.rmSync;
    try {
        const game = path.join(tmp, 'FarmingSimulator2025'), map = path.join(game, 'mods', 'FS25_LockedMap');
        const put = (rel, data) => { fs.mkdirSync(path.dirname(path.join(map, rel)), { recursive: true }); fs.writeFileSync(path.join(map, rel), data); };
        put('modDesc.xml', '<modDesc><maps><map id="LockedMap" configFilename="maps/map.xml"/></maps></modDesc>');
        put('maps/map.xml', '<map><fillTypes filename="maps/fillTypes.xml"/></map>');
        put('maps/fillTypes.xml', '<map><fillTypes><fillType name="RYE"><image hud="maps/huds/hud_fill_rye.png"/></fillType></fillTypes></map>');
        const dds = Buffer.alloc(128 + 64);
        dds.writeUInt32LE(0x20534444, 0); dds.writeUInt32LE(124, 4);
        dds.writeUInt32LE(4, 12); dds.writeUInt32LE(4, 16);
        dds.writeUInt32LE(0x41, 80); dds.writeUInt32LE(32, 88);
        dds.writeUInt32LE(0xff0000, 92); dds.writeUInt32LE(0xff00, 96); dds.writeUInt32LE(0xff, 100); dds.writeUInt32LE(0xff000000, 104);
        put('maps/huds/hud_fill_rye.dds', dds);
        fs.mkdirSync(path.join(game, 'savegame1'), { recursive: true });
        const save = path.join(game, 'savegame1', 'careerSavegame.xml');
        fs.writeFileSync(save, '<careerSavegame><settings><mapId>FS25_LockedMap.LockedMap</mapId></settings></careerSavegame>');

        // Left behind by an earlier run: the folder, no index, an icon the map no longer has.
        fs.mkdirSync(outDir, { recursive: true });
        fs.writeFileSync(path.join(outDir, 'oldcrop.png'), 'x');
        fs.rmSync = function (p, ...rest) {
            if (path.resolve(String(p)) === path.resolve(outDir)) { const e = new Error('EPERM, Permission denied'); e.code = 'EPERM'; throw e; }
            return rmSync.call(this, p, ...rest);
        };
        loadFarmConfigs({ ...farm, saveGamePath: save });
        fs.rmSync = rmSync;
        const rye = fillIconSrc('Rye');
        assert.ok(rye && rye.startsWith('file:'), String(rye));
        assert.ok(fs.existsSync(require('url').fileURLToPath(rye)));
        assert.ok(!fs.existsSync(path.join(outDir, 'oldcrop.png')), 'stale icon removed');
        assert.ok(fs.existsSync(path.join(outDir, 'index.json')));
    } finally {
        fs.rmSync = rmSync;
        loadFarmConfigs(farm);
        fs.rmSync(tmp, { recursive: true, force: true });
        fs.rmSync(outDir, { recursive: true, force: true });
    }
});
