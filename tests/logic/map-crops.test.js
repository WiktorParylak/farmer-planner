// Crops of a map mod: the list the map config names, or writes in itself.

test('map crops: a list written into the map config counts, PF seed rates and decoration don\'t', () => {
    const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'fp-mapcrops-'));
    try {
        const game = path.join(tmp, 'FarmingSimulator2025'), map = path.join(game, 'mods', 'FS25_TestMap');
        const put = (rel, text) => { fs.mkdirSync(path.dirname(path.join(map, rel)), { recursive: true }); fs.writeFileSync(path.join(map, rel), text); };
        put('modDesc.xml', '<modDesc><maps><map id="TestMap" configFilename="maps/testMap.xml"/></maps>'
            + '<l10n><text name="fillType_rye"><en>Rye</en><pl>Żyto</pl></text></l10n></modDesc>');
        put('maps/testMap.xml', '<map><fruitTypes>'
            + '<fruitType filename="foliage/wheat/wheat.xml"/><fruitType filename="foliage/rye/rye.xml"/>'
            + '<fruitType filename="foliage/decoGardenFoliage/decoGardenCrops.xml"/></fruitTypes>'
            + '<precisionFarming><seedRateMap><fruitTypes><fruitType name="RYE"><seedRates rates="170 285 400" usages="0.01688 0.0288 0.04012"/></fruitType></fruitTypes></seedRateMap></precisionFarming></map>');
        put('foliage/wheat/wheat.xml', '<fruitType name="wheat"/>');
        put('foliage/rye/rye.xml', '<fruitType name="rye"/>');
        put('foliage/decoGardenFoliage/decoGardenCrops.xml', '<fruitType name="decoGardenCrops"/>');
        fs.mkdirSync(path.join(game, 'savegame1'), { recursive: true });
        const save = path.join(game, 'savegame1', 'careerSavegame.xml');
        fs.writeFileSync(save, '<careerSavegame><settings><mapId>FS25_TestMap.TestMap</mapId></settings></careerSavegame>');
        const r = readMapCrops(save, () => null, formatCropName);
        assert.ok(r.ok, r.reason);
        assert.deepStrictEqual(r.crops.map(c => c.name), ['Wheat', 'Rye']);
        assert.strictEqual(r.crops[1].titles.pl, 'Żyto');
        assert.ok(readPfSeedRates(save, formatCropName).rates.Rye, 'the map\'s own seed rates still read');
    } finally {
        fs.rmSync(tmp, { recursive: true, force: true });
    }
});

test('map crops: a base game map grows the shared list and its meadow, no bananas or coffee', () => {
    const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'fp-mapcrops-'));
    const farm = getCurrentFarm();
    try {
        const game = path.join(tmp, 'FarmingSimulator2025');
        fs.mkdirSync(path.join(game, 'savegame1'), { recursive: true });
        const save = path.join(game, 'savegame1', 'careerSavegame.xml');
        fs.writeFileSync(save, '<careerSavegame><settings><mapId>MapUS</mapId></settings></careerSavegame>');
        loadFarmConfigs({ ...farm, saveGamePath: save });
        assert.ok(AVAILABLE_CROPS.includes('Wheat') && AVAILABLE_CROPS.includes('Meadow') && AVAILABLE_CROPS.includes('Oilseedradish'), AVAILABLE_CROPS.join());
        assert.ok(!AVAILABLE_CROPS.includes('Banana') && !AVAILABLE_CROPS.includes('Coffeecherries'), AVAILABLE_CROPS.join());
    } finally {
        loadFarmConfigs(farm);
        fs.rmSync(tmp, { recursive: true, force: true });
    }
});
