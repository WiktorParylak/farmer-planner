// Grassland logic without the DOM, shared by the app (renderer.js reads a
// map's crop files) and tools/generate-default-agronomy.js (the base game's).
//
// What the game treats as grassland: a fruit type that grows back after it is
// cut (<foliageState regrowthStart="true">) and leaves a windrow that isn't
// straw (grass_windrow, alfalfa_windrow…). Sugarcane and poplar grow back too,
// but leave no windrow, so they are not grassland.
//
// When it can be cut comes from its <growth><seasonal> table: a field takes
// one step by a period's rules as that period ends, so a step shows from the
// next period on (the same rule as the crop calendar in parseCropGrowthXml).

const GRASS_PERIOD_TO_MONTH = ["MARCH", "APRIL", "MAY", "JUNE", "JULY", "AUGUST", "SEPTEMBER", "OCTOBER", "NOVEMBER", "DECEMBER", "JANUARY", "FEBRUARY"];
const GRASS_MONTHS = ["JANUARY", "FEBRUARY", "MARCH", "APRIL", "MAY", "JUNE", "JULY", "AUGUST", "SEPTEMBER", "OCTOBER", "NOVEMBER", "DECEMBER"];

// regrows: the file has a regrowthStart state; windrowFillType: <windrow fillType>.
function isGrasslandFruit(regrows, windrowFillType) {
    return !!regrows && !!windrowFillType && !/straw/i.test(windrowFillType);
}

// states: [{ name, ready, yieldScale, cut }] in file order; periods: 12 slots
// (EARLY_SPRING first) of [{ from, to }]; initialState: <seasonal initialState>.
// -> { cutMonths: [month], regrowAfter: { cutMonth: readyMonth } } or null.
// A cut is planned when the field is fully grown: the state named
// harvestReady, else a ready state at full yield, else the last ready one.
function grassCutSchedule(states, periods, initialState) {
    const ready = states.filter(s => s.ready);
    if (!ready.length) return null;
    const full = ready.find(s => s.name === 'harvestReady') || ready.find(s => !(s.yieldScale < 1)) || ready[ready.length - 1];
    const cut = states.find(s => s.cut);
    if (!full || !cut) return null;
    const step = (state, p) => {
        const rule = (periods[p] || []).find(u => u.from === state);
        return rule ? rule.to : state;
    };

    // A cut in each month: the first month it is fully grown again (none in a
    // year → no entry).
    const regrowAfter = {};
    for (let p = 0; p < 12; p++) {
        let state = cut.name;
        for (let n = 0; n < 12; n++) {
            state = step(state, (p + n) % 12);
            if (state === full.name) { regrowAfter[GRASS_PERIOD_TO_MONTH[p]] = GRASS_PERIOD_TO_MONTH[(p + n + 1) % 12]; break; }
        }
    }

    // A year of cuts: an established field cut every time it is fully grown,
    // from January with the file's initial state; the third year is kept, by
    // then the start doesn't matter.
    let state = initialState || full.name;
    let p = 10;   // JANUARY
    const cuts = [];
    for (let n = 0; n < 36; n++) {
        if (state === full.name) {
            if (n >= 24) cuts.push(GRASS_PERIOD_TO_MONTH[p]);
            state = cut.name;
        }
        state = step(state, p);
        p = (p + 1) % 12;
    }
    if (!cuts.length) return null;
    cuts.sort((a, b) => GRASS_MONTHS.indexOf(a) - GRASS_MONTHS.indexOf(b));
    return { cutMonths: cuts, regrowAfter };
}

module.exports = { isGrasslandFruit, grassCutSchedule, GRASS_PERIOD_TO_MONTH, GRASS_MONTHS };
