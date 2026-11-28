// Farmer Planner Link: loose bales and bunker silos live in the Storage panel,
// in place of the save's, without touching farm.storage.

const LINK_STORAGE = '<r><storage>'
    + '<bales fillType="SILAGE" wrapped="true" count="5" litres="20000" fermenting="2" fermentingPct="60"/>'
    + '<bales fillType="STRAW" wrapped="false" count="3" litres="6000"/>'
    + '<bunker id="dev-bunker" state="1" fillType="CHAFF" litres="150000" fermentingPct="25" compactedPct="100"/>'
    + '</storage></r>';

test('link storage: the live bales and bunkers replace the saved ones in the view only', () => {
    const live = parseLiveStorage(new DOMParser().parseFromString(LINK_STORAGE, 'text/xml').documentElement);
    assert.strictEqual(live.bales.length, 2);
    assert.deepStrictEqual(live.bunkers[0], { id: 'dev-bunker', state: 'closed', fillType: 'CHAFF', litres: 150000, fermentingPct: 25, compactedPct: 100 });
    const saved = {
        places: [{ id: 'dev-bunker', name: 'Bunker silo', kind: 'bunker', state: 'fermented', fills: { SILAGE: 240000 } },
            { id: 'dev-shed', name: 'Bale shed', kind: 'shed', state: null, fills: { STRAW: 60000 } }],
        totals: { SILAGE: { bunker: 240000, bale: 28000 }, STRAW: { bale: 60000 } },
        looseBales: { SILAGE: 28000 }
    };
    const before = JSON.stringify(saved);
    const view = liveStorageView(saved, { ...live, daysPerPeriod: 3 });
    assert.strictEqual(view.totals.SILAGE.bale, 20000, 'loose silage bales from the game');
    assert.strictEqual(view.totals.STRAW.bale, 66000, 'shed straw from the save plus loose straw live');
    assert.strictEqual(view.totals.SILAGE.bunker, 0, 'the saved silage is gone from the bunker');
    assert.strictEqual(view.totals.CHAFF.bunker, 150000);
    const bunker = view.places.find(p => p.id === 'dev-bunker');
    assert.strictEqual(bunker.state, 'closed');
    assert.deepStrictEqual(bunker.fills, { CHAFF: 150000 });
    assert.strictEqual(JSON.stringify(saved), before, 'farm.storage untouched');
    const wasLang = currentLang;
    try {
        currentLang = 'en';
        assert.strictEqual(storageFermentText(25, 3), 'fermenting 25% · ready in about 3 d');
        assert.strictEqual(storageFermentText(100, 3), 'fermenting 100%');
    } finally {
        currentLang = wasLang;
    }
});
