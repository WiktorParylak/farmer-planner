// Farmer Planner Link: the days of history.xml filed into monthly.json, only
// once the save has got past them, never over the save's own days.

function linkHistoryFarm(days) {
    const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'fp-linkhist-'));
    const save = path.join(tmp, 'FarmingSimulator2025', 'savegame1');
    const link = path.join(tmp, 'FarmingSimulator2025', 'modSettings', 'FS25_FarmerPlannerLink', 'savegame1');
    fs.mkdirSync(save, { recursive: true });
    fs.mkdirSync(link, { recursive: true });
    fs.writeFileSync(path.join(save, 'careerSavegame.xml'), '<careerSavegame><settings><mapTitle>Test Map</mapTitle></settings></careerSavegame>');
    const xml = days.map(d => `<day day="${d.day}" daysPerPeriod="1" balance="${d.balance}" loan="0" animals="4">`
        + Object.keys(d.cats).map(k => `<stat name="${k}" value="${d.cats[k]}"/>`).join('') + '</day>').join('');
    fs.writeFileSync(path.join(link, 'history.xml'), `<farmerPlannerLink format="1" session="s1" farmId="1" mapTitle="Test Map">${xml}</farmerPlannerLink>`);
    const folderName = path.basename(tmp);
    fs.mkdirSync(path.join(appDataDir, folderName), { recursive: true });
    const career = path.join(save, 'careerSavegame.xml');
    return { tmp, farm: { id: 'linkhist', folderName, saveGamePath: career, monthlySavePath: career, autoSync: true, currentSeason: 1 } };
}

test('link history: fills the days and months between saves, the save wins, nothing past the save', () => {
    // Day 1 = January (period 0). Saves seen in month 0 (day 1) and now day 5 (period 4).
    const h = linkHistoryFarm([
        { day: 1, balance: 100, cats: { harvestIncome: 10 } },
        { day: 2, balance: 200, cats: { harvestIncome: 20 } },
        { day: 3, balance: 300, cats: { purchaseSeeds: -30 } },
        { day: 5, balance: 500, cats: { harvestIncome: 50 } },
        { day: 6, balance: 600, cats: { harvestIncome: 60 } }
    ]);
    const savedFarmData = saveFarmData;
    try {
        saveMonthlyHistory(h.farm, [{ period: 0, month: FS_PERIOD_TO_MONTH[0], balance: 100, financeDays: { 1: { harvestIncome: 11 } } }]);
        recordMonthlySnapshot(h.farm, { gamePeriod: 4, gameYear: 1, gameDay: 5, daysPerPeriod: 1, financeDays: { 4: { soldMilk: 40 }, 5: { soldMilk: 5 } } });
        let rows = loadMonthlyHistory(h.farm);
        assert.deepStrictEqual(rows.map(r => r.period), [0, 1, 2, 4], 'months 1 and 2 from the Link, month 3 had no day');
        assert.deepStrictEqual(rows[0].financeDays[1], { harvestIncome: 11 }, 'the save\'s day stays');
        assert.ok(!rows[0].linkDays, 'nothing from the Link on day 1');
        assert.ok(rows[1].fromLink && rows[1].balance === 200 && rows[1].financeDays[2].harvestIncome === 20);
        assert.strictEqual(rows[3].financeDays[5].soldMilk, 5, 'day 5 is still the save\'s');
        assert.ok(!rows[3].financeDays[6], 'day 6: the save hasn\'t got there');
        // The same sync again changes nothing.
        const before = JSON.stringify(rows);
        recordMonthlySnapshot(h.farm, { gamePeriod: 4, gameYear: 1, gameDay: 5, daysPerPeriod: 1, financeDays: { 4: { soldMilk: 40 }, 5: { soldMilk: 5 } } });
        assert.strictEqual(JSON.stringify(loadMonthlyHistory(h.farm).map(r => ({ ...r, recordedAt: 0, updatedAt: 0 }))),
            JSON.stringify(JSON.parse(before).map(r => ({ ...r, recordedAt: 0, updatedAt: 0 }))), 'each day once');
        assert.deepStrictEqual(linkHistoryCounts(h.farm), { days: 2, months: 2 });
        // Removing takes them out and keeps them out.
        saveFarmData = () => {};
        removeLinkHistory(h.farm);
        rows = loadMonthlyHistory(h.farm);
        assert.deepStrictEqual(rows.map(r => r.period), [0, 4]);
        assert.deepStrictEqual(linkHistoryCounts(h.farm), { days: 0, months: 0 });
        recordMonthlySnapshot(h.farm, { gamePeriod: 4, gameYear: 1, gameDay: 5, daysPerPeriod: 1, financeDays: {} });
        assert.deepStrictEqual(loadMonthlyHistory(h.farm).map(r => r.period), [0, 4], 'removed days stay out');
    } finally {
        saveFarmData = savedFarmData;
        fs.rmSync(path.join(appDataDir, h.farm.folderName), { recursive: true, force: true });
        fs.rmSync(h.tmp, { recursive: true, force: true });
    }
});

test('link history: a day the Link filled in gives way to the save', () => {
    const h = linkHistoryFarm([{ day: 2, balance: 200, cats: { harvestIncome: 20 } }]);
    try {
        saveMonthlyHistory(h.farm, [{ period: 0, month: FS_PERIOD_TO_MONTH[0], financeDays: {} }]);
        recordMonthlySnapshot(h.farm, { gamePeriod: 2, gameYear: 1, gameDay: 3, daysPerPeriod: 1, financeDays: {} });
        assert.deepStrictEqual(loadMonthlyHistory(h.farm)[1].linkDays, [2]);
        recordMonthlySnapshot(h.farm, { gamePeriod: 2, gameYear: 1, gameDay: 3, daysPerPeriod: 1, financeDays: { 2: { harvestIncome: 25 } } });
        const row = loadMonthlyHistory(h.farm)[1];
        assert.strictEqual(row.financeDays[2].harvestIncome, 25);
        assert.deepStrictEqual(row.linkDays, []);
    } finally {
        fs.rmSync(path.join(appDataDir, h.farm.folderName), { recursive: true, force: true });
        fs.rmSync(h.tmp, { recursive: true, force: true });
    }
});
