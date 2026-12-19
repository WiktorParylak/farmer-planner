// A multiplayer save's farms.xml: each farm also lists the farms it lets do
// contract work (<contracting><farm farmId/>). Those aren't farms: the farm
// list, the money, the loan and the daily finances come from the real ones.

function mpFarmsSave() {
    const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'fp-mpfarms-'));
    const farm = (id, name, money, loan, other, wage) => `
    <farm farmId="${id}" name="${name}" color="${id}" loan="${loan}" money="${money}">
        <players><player uniqueUserId="u${id}" farmManager="true"/></players>
        <contracting><farm farmId="${other}"/></contracting>
        <finances>
            <stats day="0"><wagePayment>-1</wagePayment></stats>
            <stats day="1"><wagePayment>${wage}</wagePayment><other>0</other></stats>
        </finances>
    </farm>`;
    fs.writeFileSync(path.join(dir, 'farms.xml'), `<?xml version="1.0" encoding="utf-8" standalone="no"?>
<farms>${farm(1, 'Moje gospodarstwo', '15000.000000', '2000.000000', 2, -300)}${farm(2, 'SKLEP I USŁUGI', '700.000000', '0.000000', 1, -45)}
</farms>`);
    // careerSavegame's money is not farm 1's own in a multiplayer save.
    fs.writeFileSync(path.join(dir, 'careerSavegame.xml'), '<careerSavegame><settings><mapId>MapUS</mapId></settings><statistics><money>99999</money></statistics></careerSavegame>');
    return path.join(dir, 'careerSavegame.xml');
}

test('multiplayer farms: the list has each farm once, without the contracting entries', () => {
    const farms = listSaveFarms(mpFarmsSave());
    assert.deepStrictEqual(farms.map(f => `${f.id} ${f.name} ${f.money}`), ['1 Moje gospodarstwo 15000', '2 SKLEP I USŁUGI 700']);
});

test('multiplayer farms: money, loan and finances are the chosen farm\'s own', () => {
    const save = mpFarmsSave();
    const before = SAVE_FARM_ID;
    try {
        useSaveFarm({ saveGamePath: save, gameFarmId: '1' });
        let r = readGameSave(save);
        assert.strictEqual(r.balance, 15000, 'farm 1: its own money, not careerSavegame\'s');
        assert.strictEqual(r.loan, 2000);
        assert.deepStrictEqual(readSaveFinanceDays(path.dirname(save), 10), { 10: { wagePayment: -1 }, 9: { wagePayment: -300 } });

        useSaveFarm({ saveGamePath: save, gameFarmId: '2' });
        r = readGameSave(save);
        assert.strictEqual(r.balance, 700);
        assert.strictEqual(r.loan, 0, 'farm 2\'s loan, not the contracting entry under farm 1');
        assert.deepStrictEqual(readSaveFinanceDays(path.dirname(save), 10), { 10: { wagePayment: -1 }, 9: { wagePayment: -45 } });
    } finally {
        SAVE_FARM_ID = before;
    }
});
