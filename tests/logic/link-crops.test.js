// Farmer Planner Link: the running game's crop list (data.xml <crops>) in place
// of what the files say, DLC maps too, and kept once the game is closed.

function linkCropsGame(dataCrops, mapTitle) {
    const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'fp-linkcrops-'));
    const game = path.join(tmp, 'FarmingSimulator2025');
    const save = path.join(game, 'savegame1');
    const link = path.join(game, 'modSettings', 'FS25_FarmerPlannerLink', 'savegame1');
    fs.mkdirSync(save, { recursive: true });
    fs.mkdirSync(link, { recursive: true });
    fs.writeFileSync(path.join(save, 'careerSavegame.xml'), '<careerSavegame><settings><mapId>pdlc_highlandsFishingPack.HighlandsFishingMap</mapId><mapTitle>Highlands</mapTitle></settings></careerSavegame>');
    fs.writeFileSync(path.join(link, 'live.xml'), '<farmerPlannerLink format="3" session="s1" farmId="1" mapTitle="' + mapTitle + '"/>');
    fs.writeFileSync(path.join(link, 'data.xml'), '<farmerPlannerLink session="s1" rev="1">' + dataCrops + '</farmerPlannerLink>');
    return { tmp, career: path.join(save, 'careerSavegame.xml') };
}

const LINK_CROPS = '<crops lang="pl">'
    + '<crop name="WHEAT" fillType="WHEAT" title="Pszenica" allowsSeeding="true" numGrowthStates="8" minHarvest="8" maxHarvest="8" cutState="10" regrows="false" windrow="STRAW"/>'
    + '<crop name="OILSEEDRADISH" fillType="OILSEEDRADISH" title="Rzodkiew oleista" allowsSeeding="true" regrows="false"/>'
    + '<crop name="MEADOW" fillType="MEADOW" title="Łąka górska" allowsSeeding="false" numGrowthStates="4" minHarvest="3" maxHarvest="4" cutState="5" regrows="true" firstRegrowthState="2" windrow="GRASS_WINDROW"/>'
    + '<crop name="DECOFOLIAGE" fillType="DECOFOLIAGE"/>'
    + '</crops>';

test('link crops: the game\'s list wins on a DLC map, in its order, with its titles and meadow', () => {
    const farm = getCurrentFarm();
    const g = linkCropsGame(LINK_CROPS, 'Highlands');
    const wasLang = currentLang;
    try {
        const parsed = parseLiveCrops(new DOMParser().parseFromString('<r>' + LINK_CROPS + '</r>', 'text/xml').documentElement);
        assert.deepStrictEqual(parsed.list.map(c => c.name), ['WHEAT', 'OILSEEDRADISH', 'MEADOW'], 'no decoration');
        assert.strictEqual(parsed.list[2].windrow, 'GRASS_WINDROW');
        loadFarmConfigs({ ...farm, saveGamePath: g.career, autoSync: true });
        assert.deepStrictEqual(AVAILABLE_CROPS, ['Wheat', 'Oilseedradish', 'Meadow']);
        assert.ok(LIVE_CROPS_KEY, 'from the game');
        assert.ok(isCutCrop('Meadow') && !isCutCrop('Wheat'));
        currentLang = 'pl';
        assert.strictEqual(translateCropName('Meadow'), 'Łąka górska', 'the game\'s own title');
        // Without the link (auto-sync off) the files decide again.
        loadFarmConfigs({ ...farm, saveGamePath: g.career, autoSync: false });
        assert.strictEqual(LIVE_CROPS_KEY, '');
        assert.ok(AVAILABLE_CROPS.length > 3);
    } finally {
        currentLang = wasLang;
        loadFarmConfigs(farm);
        fs.rmSync(g.tmp, { recursive: true, force: true });
    }
});

test('link crops: a list from a game on another map is not used', () => {
    const farm = getCurrentFarm();
    const g = linkCropsGame(LINK_CROPS, 'Riverbend Springs');
    try {
        loadFarmConfigs({ ...farm, saveGamePath: g.career, autoSync: true });
        assert.strictEqual(LIVE_CROPS_KEY, '');
    } finally {
        loadFarmConfigs(farm);
        fs.rmSync(g.tmp, { recursive: true, force: true });
    }
});
