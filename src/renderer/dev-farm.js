// Developer test farm, built from scratch (not copied from a real savegame).
// Turned on in the app settings when the app runs from the repo (npm start).
// It is meant to show every state the planner has in one place:
//   fields   — sow now / overdue / planted / empty row, a field shared by two
//              crops with hectares left unassigned, a catch crop, grassland
//              with cuts (and a map's own meadow to plough up),
//              two leases (return / buy), a field with an empty work
//              list, every lime state (limed this season with an undo history,
//              limed earlier, low pH, never limed, a crop that takes no lime),
//              a no-till field the game wants ploughed (ploughing required);
//   animals  — five barns: cows (lactating, pregnant, heifers, calves), pigs
//              short of grain, an empty chicken coop, sheep and goats with low
//              health, horses; troughs with and without a capacity entered;
//   feed     — stock in every source, bales, two mixer wagons (one without a
//              capacity), a pig food mixer with three recipes;
//   history  — two archived seasons and 32 in-game months for the charts;
//   notes    — this month, several months, checklist, no checklist;
//   weather  — rain later today;
//   market   — price curves for its crops and inputs, three great demands;
//   productions — a grain mill running, a biogas plant on silage and slurry,
//              an oil mill switched off (the crop generator plans for the two);
//   rotation — three cycles, a field on its cycle, one off it, grassland in
//              its last season, an empty field the cycle fills in.
// No savegame path, so nothing is ever synced over it.

const DEV_FARM_ID = '1000000000001';

// period -> month, same order as FS_PERIOD_TO_MONTH in renderer.js
const DEV_MONTHS = ["MARCH", "APRIL", "MAY", "JUNE", "JULY", "AUGUST", "SEPTEMBER", "OCTOBER", "NOVEMBER", "DECEMBER", "JANUARY", "FEBRUARY"];

const DEV_YEAR = 3;
const DEV_MONTH_INDEX = 7;   // OCTOBER
const DEV_SEASON = 3;

function devField(number, area, crop, sowingMonth, state, tillage, extra) {
    return {
        number, area: area.toFixed(2), crop, sowingMonth,
        rolling: false, catchCrop: "", catchSowingMonth: "",
        state, tillage,
        limeAppliedSeason: null, limePh: null,
        manure: false, fertilizer: false,
        ...extra
    };
}

function devCluster(subType, numAnimals, age, health, extra) {
    return {
        subType, numAnimals, age, health,
        reproduction: 0, isInseminated: false, monthsSinceLastBirth: 0, hadABirth: false,
        ...extra
    };
}

function devFields() {
    return [
        // Sow now; limed this season over an older liming, so "Undo liming" brings season 1 back.
        devField("1", 5.2, "Wheat", "OCTOBER", "To Plant", "plowed", {
            rotation: { id: "rot_dev_norfolk", step: 0, stepSeason: 1 },
            limeAppliedSeason: DEV_SEASON, limePh: 1, limePrev: { season: 1, ph: 0.62 },
            work: [{ step: "harvest", done: true }, { step: "plow", done: true }, { step: "lime", done: true },
                { step: "sow", done: false }, { step: "fertilize", done: false }]
        }),
        // Sowing month already passed; never limed; weeds marked, but not sown yet,
        // so "What to do today" doesn't list them. Off its rotation: the cycle wants wheat after canola.
        devField("2", 3.4, "Barley", "SEPTEMBER", "To Plant", null, { weeds: "needed", rotation: { id: "rot_dev_canola", step: 1, stepSeason: 1 } }),
        // Two farmlands in one field; planted, rolled, fertilized.
        devField("3-4", 7.8, "Canola", "AUGUST", "Planted", "noTill", {
            limeAppliedSeason: 2, limePh: 0.85, fertilizer: true, rolling: true, rollingDone: true,
            rotation: { id: "rot_dev_canola", step: 0, stepSeason: 1 }
        }),
        // One field of 5 ha shared by two crops, 0.5 ha left unassigned; the first has a catch crop.
        devField("5", 2.0, "Soybean", "APRIL", "To Plant", "noTill", {
            limeAppliedSeason: 2, limePh: 0.9, catchCrop: "Oilseedradish", catchSowingMonth: "SEPTEMBER"
        }),
        devField("5", 2.5, "Maize", "APRIL", "To Plant", "plowed", { limeAppliedSeason: 2, limePh: 0.9, manure: true }),
        // Grassland: two cuts made (one seen in the save, one ticked by hand),
        // the third planned for now (October); the first went to silage.
        devField("6", 4.0, "Grass", "MARCH", "Planted", null, {
            limeAppliedSeason: DEV_SEASON, limePh: 1, fertilizer: true,
            rotation: { id: "rot_dev_dairy", step: 1, stepSeason: 3 },
            grass: {
                crop: "Grass", sownSeason: 1, start: "MARCH", use: "hay", useByCut: { 1: "silage" }, plough: false, prep: {},
                cuts: [
                    { month: "MAY", use: "silage", from: "game", prep: { fert: true, roll: true } },
                    { month: "JULY", use: "hay", from: "user", prep: {} }
                ]
            }
        }),
        // Leases: one ends and goes back, one is bought at the end.
        devField("7", 1.2, "Potato", "APRIL", "To Plant", "plowed", {
            limeAppliedSeason: 1, limePh: 0.7, lease: { since: 1, seasons: 3, then: "return" }
        }),
        devField("8", 2.9, "Sugarbeet", "APRIL", "To Plant", "plowed", {
            lease: { since: DEV_SEASON, seasons: 5, then: "buy" }
        }),
        // A crop that takes no lime.
        devField("9", 0.6, "Rice", "MAY", "To Plant", null, {}),
        // Big field with the work list cleared on purpose ("No work").
        devField("10-11-12", 12.4, "Maize", "APRIL", "To Plant", "plowed", {
            limeAppliedSeason: 2, limePh: 0.95, manure: true, work: []
        }),
        // Low pH from an old liming.
        devField("13", 0.85, "Sunflower", "APRIL", "To Plant", "noTill", { limeAppliedSeason: 1, limePh: 0.55, plowRequired: true, stones: 0.08 }),
        // Sown, weeds to spray ("What to do today" lists it).
        devField("14", 3.1, "Oat", "MARCH", "Planted", "noTill", { limeAppliedSeason: 2, limePh: 0.8, fertilizer: true, weeds: "needed" }),
        // A field bought but not planned yet; its rotation fills in wheat when the planner opens (October).
        devField("15", 1.75, "", "", "To Plant", null, { rotation: { id: "rot_dev_norfolk", step: 0, stepSeason: 1 } }),
        // Nothing planned and no cycle: giving it one fills in the step's crop.
        devField("16", 0.9, "", "", "To Plant", null, {}),
        // The map's own grassland under its own name: no cuts made yet, to plough up after this season.
        devField("17", 2.2, "Lucernemeadow", "APRIL", "Planted", null, {
            grass: { crop: "Lucernemeadow", sownSeason: DEV_SEASON, start: "APRIL", use: "silage", useByCut: {}, plough: true, cuts: [], prep: {} }
        })
    ];
}

// The base game barns the test farm's barns are (data/default-barns.json).
const DEV_BARN_FILES = [
    '$data/placeables/rudolfHormann/cowBarnBig/cowBarnBig.xml',
    '$data/placeables/rudolfHormann/pigBarnBig/pigBarnBig.xml',
    '$data/placeables/rudolfHormann/chickenBarnBig/chickenBarnBig.xml',
    '$data/placeables/rudolfHormann/sheepBarnBig/sheepBarnBig.xml',
    '$data/placeables/rudolfHormann/horseBarnBig/horseBarnBig.xml'
];

function devAnimalBuildings() {
    return [
        {
            id: "dev-cowbarn", name: "data/placeables/cowBarnBig/cowBarnBig.xml",
            clusters: [
                devCluster("COW_HOLSTEIN", 24, 40, 95, { reproduction: 60, isInseminated: true, hadABirth: true, monthsSinceLastBirth: 5 }),
                devCluster("COW_HOLSTEIN", 10, 16, 100),
                devCluster("COW_HOLSTEIN", 6, 2, 100)
            ],
            food: [{ fillType: "SILAGE", level: 70000 }, { fillType: "GRASS_WINDROW", level: 40000 }],
            production: [{ fillType: "MILK", level: 9200 }, { fillType: "LIQUIDMANURE", level: 30000 }, { fillType: "MANURE", level: 12000 }]
        },
        {
            id: "dev-pigbarn", name: "data/placeables/pigBarnBig/pigBarnBig.xml",
            clusters: [
                devCluster("PIG_LANDRACE", 40, 18, 90, { reproduction: 35, isInseminated: true }),
                devCluster("PIG_LANDRACE", 25, 4, 100)
            ],
            food: [{ fillType: "MAIZE", level: 1200 }, { fillType: "WHEAT", level: 900 }, { fillType: "SOYBEAN", level: 300 }],
            production: [{ fillType: "LIQUIDMANURE", level: 18000 }]
        },
        {
            id: "dev-chickencoop", name: "data/placeables/chickenCoop/chickenCoop.xml",
            clusters: [devCluster("CHICKEN", 120, 10, 100), devCluster("CHICKEN_ROOSTER", 5, 12, 100)],
            food: [],
            production: [{ fillType: "EGG", level: 500 }]
        },
        {
            id: "dev-sheeppasture", name: "data/placeables/sheepPasture/sheepPasture.xml",
            clusters: [devCluster("SHEEP_LANDRACE", 30, 24, 64), devCluster("GOAT", 8, 20, 70)],
            food: [{ fillType: "GRASS_WINDROW", level: 15000 }],
            production: [{ fillType: "WOOL", level: 1200 }, { fillType: "GOATMILK", level: 300 }]
        },
        {
            id: "dev-horsestable", name: "data/placeables/horseStable/horseStable.xml",
            clusters: [devCluster("HORSE_BAY", 3, 36, 100), devCluster("HORSE_BLACK", 1, 60, 85)],
            food: [{ fillType: "OAT", level: 2000 }, { fillType: "DRYGRASS_WINDROW", level: 3000 }],
            production: []
        }
    ];
}

function devTotals(buildings) {
    const breakdown = {}, production = {};
    let animals = 0;
    buildings.forEach(b => {
        b.clusters.forEach(c => {
            breakdown[c.subType] = (breakdown[c.subType] || 0) + c.numAnimals;
            animals += c.numAnimals;
        });
        b.production.forEach(p => { production[p.fillType] = (production[p.fillType] || 0) + p.level; });
    });
    return { animals, breakdown, production };
}

function devArchivedSeasons() {
    const archived = (season, fields, balance, loan, animals, avgHealth) => ({
        season, dateArchived: new Date(Date.UTC(2026, season, 1)).toISOString(),
        fields, balance, loan, animals, avgHealth
    });
    const seasons = [
        archived(1, [
            devField("1", 5.2, "Canola", "AUGUST", "Planted", "plowed", { limeAppliedSeason: 1, limePh: 1, harvestMonth: "JUNE", fertilizer: true }),
            devField("2", 3.4, "Wheat", "OCTOBER", "Planted", "plowed", { harvestMonth: "JULY" }),
            devField("3-4", 7.8, "Maize", "APRIL", "Planted", "plowed", { harvestMonth: "OCTOBER", manure: true }),
            devField("5", 4.5, "Barley", "SEPTEMBER", "Planted", "noTill", { harvestMonth: "JUNE" }),
            devField("6", 4.0, "Grass", "MARCH", "Planted", null, { limeAppliedSeason: 1, limePh: 1 })
        ], 95000, 200000, 62, 88),
        archived(2, [
            devField("1", 5.2, "Barley", "SEPTEMBER", "Planted", "noTill", { harvestMonth: "JUNE" }),
            devField("2", 3.4, "Canola", "AUGUST", "Planted", "plowed", { harvestMonth: "JUNE", fertilizer: true }),
            devField("3-4", 7.8, "Wheat", "OCTOBER", "Planted", "plowed", { limeAppliedSeason: 2, limePh: 1, harvestMonth: "JULY" }),
            devField("5", 4.5, "Soybean", "APRIL", "Planted", "noTill", { limeAppliedSeason: 2, limePh: 1, harvestMonth: "SEPTEMBER" }),
            devField("6", 4.0, "Grass", "MARCH", "Planted", null, {}),
            devField("7", 1.2, "Sugarbeet", "APRIL", "Planted", "plowed", { harvestMonth: "OCTOBER" }),
            devField("10-11-12", 12.4, "Sunflower", "APRIL", "Planted", "plowed", { limeAppliedSeason: 2, limePh: 1, harvestMonth: "OCTOBER" }),
            devField("14", 3.1, "Wheat", "SEPTEMBER", "Planted", "plowed", { limeAppliedSeason: 2, limePh: 1, harvestMonth: "JULY" })
        ], 214000, 160000, 210, 91)
    ];
    // Season 2 kept the fields that gave nothing in it and went on (season 1 is from before that).
    seasons[1].carriedOver = [
        devField("15", 2.6, "Oat", "MARCH", "To Plant", null, {}),
        devField("16", 1.8, "Potato", "APRIL", "To Plant", "plowed", {})
    ];
    // Season 2 kept the prices of the month it ended in; season 1 is from before they were kept.
    seasons[1].market = devMarketSnapshot('FEBRUARY', ['CANOLA', 'WHEAT', 'BARLEY', 'SOYBEAN', 'GRASS', 'SUGARBEET', 'SUNFLOWER']);
    return seasons;
}

// What a new season keeps of the prices (seasonMarketSnapshot in market.js).
function devMarketSnapshot(month, crops) {
    const m = devMarket(), i = DEV_MONTHS.indexOf(month);
    const pick = list => Object.fromEntries(list.map(ft => [ft, m.prices[ft][i]]));
    return { month, prices: pick(crops), inputs: pick(['SEEDS', 'FERTILIZER', 'LIME']) };
}

// One row per in-game month from year 1 MARCH to now. Money and the herd grow
// with a little wobble so the trend charts have something to show.
// A log as field-log.js writes it: last year's work and this autumn's, with one
// crop lost, grass cut twice and the summary of last year still to be looked at.
function devFieldLog() {
    const y1 = DEV_YEAR - 1, y2 = DEV_YEAR;
    const e = (y, m, d, id, type, crop, ha) => ({ y, m, d, day: ((y - 1) * 12 + DEV_MONTHS.indexOf(m)) * 3 + d, id, type, crop, ha });
    return {
        since: { y: y1, m: 'MARCH', d: 1 },
        year: y2,
        summaryDue: y1,
        day: 23,
        daysPerPeriod: 3,
        fields: {},
        events: [
            e(y1, 'MARCH', 2, '6', 'fertilize', null, 4.0),
            e(y1, 'APRIL', 1, '10', 'cultivate', null, 6.2),
            e(y1, 'APRIL', 2, '10', 'sow', 'Maize', 6.2),
            e(y1, 'MAY', 3, '6', 'mow', 'Grass', 4.0),
            e(y1, 'JUNE', 1, '14', 'withered', 'Oat', 3.1),
            e(y1, 'JULY', 1, '1', 'harvest', 'Wheat', 8.4),
            e(y1, 'JULY', 3, '6', 'mow', 'Grass', 4.0),
            e(y1, 'AUGUST', 1, '1', 'stubble', null, 8.4),
            e(y1, 'AUGUST', 2, '3', 'plow', null, 4.1),
            e(y1, 'AUGUST', 3, '3', 'sow', 'Canola', 4.1),
            e(y1, 'OCTOBER', 2, '10', 'harvest', 'Maize', 6.2),
            e(y2, 'MARCH', 1, '3', 'fertilize', null, 4.1),
            e(y2, 'MARCH', 3, '3', 'lime', null, 4.1),
            e(y2, 'JULY', 2, '3', 'harvest', 'Canola', 4.1),
            e(y2, 'AUGUST', 1, '3', 'mulch', null, 4.1),
            e(y2, 'SEPTEMBER', 1, '1', 'sow', 'Wheat', 8.4)
        ]
    };
}

// Silos, a fermented bunker silo, a manure heap (level not in saves) and a shed, as readFarmStorageFromSave gives them.
function devStorage() {
    return {
        places: [
            { id: 'dev-silo', name: 'Grain silo', kind: 'silo', state: null, fills: { WHEAT: 42000, BARLEY: 18000, CANOLA: 9000 } },
            { id: 'dev-silo2', name: 'Silo extension', kind: 'silo', state: null, fills: {} },
            { id: 'dev-bunker', name: 'Bunker silo', kind: 'bunker', state: 'fermented', fills: { SILAGE: 240000 } },
            { id: 'dev-heap', name: 'Manure heap', kind: 'heap', state: null, fills: {} },
            { id: 'dev-shed', name: 'Bale shed', kind: 'shed', state: null, fills: { STRAW: 60000 } }
        ],
        totals: {
            WHEAT: { silo: 42000 }, BARLEY: { silo: 18000 }, CANOLA: { silo: 9000 }, SILAGE: { bunker: 240000, bale: 28000 },
            STRAW: { bale: 60000 }, MINERAL_FEED: { pallet: 1500 }, SEEDS: { pallet: 2000 },
            FERTILIZER: { pallet: 4000 }
        },
        looseBales: { SILAGE: 28000 }
    };
}

function devMonthlyHistory() {
    const rows = [];
    const last = (DEV_YEAR - 1) * 12 + DEV_MONTH_INDEX;
    for (let period = 0; period <= last; period++) {
        const k = period / last;
        const wobble = Math.sin(period * 1.7);
        const season = Math.min(DEV_SEASON, Math.floor(period / 12) + 1);
        const cows = Math.round(20 + 20 * k);
        rows.push({
            period,
            month: DEV_MONTHS[period % 12],
            gameYear: Math.floor(period / 12) + 1,
            gameDay: period * 3 + 1,
            appSeason: season,
            recordedAt: new Date(Date.UTC(2026, 0, 1 + period)).toISOString(),
            balance: Math.round(60000 + 252450 * k + 18000 * wobble),
            loan: Math.round(200000 - 80000 * k),
            equipment: 8 + Math.round(15 * k),
            animals: Math.round(40 + 213 * k),
            avgHealth: Math.round(86 + 6 * k + 3 * wobble),
            production: { MILK: Math.round(4000 + 5200 * k), EGG: Math.round(100 + 400 * k), LIQUIDMANURE: Math.round(10000 + 38000 * k) },
            productionEst: {
                MILK: Math.round(cows * 2000 * (0.9 + 0.1 * wobble)),
                EGG: Math.round(3600 * k),
                WOOL: Math.round(900 * k),
                GOATMILK: period > 12 ? Math.round(1200 * k) : 0
            },
            // Income and costs of the last ten months only, as when the farm
            // started collecting them with 0.11.0 (three days per month).
            financeDays: period > last - 10 ? devFinanceDays(period, k) : undefined
        });
    }
    return rows;
}

// The days of one month as farms.xml <finances> files them: costs negative,
// harvest money in summer and autumn, a tractor bought and an old one sold.
function devFinanceDays(period, k) {
    const m = period % 12;                       // 0 = March
    const harvest = [0, 0, 0.3, 1, 1.2, 0.6, 0.8, 0.2, 0, 0, 0, 0][m];
    const sowing = [1, 0.8, 0.2, 0, 0.4, 0.9, 0.3, 0, 0, 0, 0, 0.5][m];
    const out = {};
    for (let d = 0; d < 3; d++) {
        const day = period * 3 + 1 + d;
        const cats = {
            harvestIncome: Math.round(38000 * harvest * (1 + 0.3 * Math.sin(day))),
            soldMilk: Math.round((2600 + 3400 * k) * (1 + 0.1 * Math.cos(day))),
            soldProducts: Math.round(1800 + 900 * Math.sin(day * 0.7)),
            missionIncome: d === 1 ? Math.round(4200 + 1500 * Math.sin(period)) : 0,
            purchaseSeeds: -Math.round(9000 * sowing),
            purchaseFertilizer: -Math.round(5200 * sowing + 600),
            purchaseFuel: -Math.round(1400 + 1800 * harvest),
            vehicleRunningCost: -Math.round(900 + 700 * k),
            propertyMaintenance: -Math.round(350 + 250 * k),
            wagePayment: -Math.round(600 + 2400 * harvest),
            loanInterest: -Math.round(180 - 60 * k),
            productionCosts: -260
        };
        if (m === 1 && d === 0) cats.newVehiclesCost = -185000;
        if (m === 5 && d === 2) cats.soldVehicles = 42000;
        Object.keys(cats).forEach(c => { if (!cats[c]) delete cats[c]; });
        out[day] = cats;
    }
    return out;
}

// Productions as readProductionsFromSave returns them (feed.js).
function devProductions() {
    const recipe = (id, inputs, outputs, cyclesPerMonth, enabled) => ({
        id, cyclesPerMonth, enabled,
        inputs: inputs.map(([fillType, amount]) => ({ fillType, amount })),
        outputs: outputs.map(([fillType, amount]) => ({ fillType, amount })),
        costPerMonth: id === 'canola' ? undefined : 240
    });
    const prod = (id, kind, name, recipes, stock) => ({
        id, kind, name, nameTitles: null, fillTypeTitles: {}, mod: '',
        products: [...new Set(recipes.flatMap(r => r.outputs.map(o => o.fillType)))],
        recipes, stock, capacity: { _default: 200000 }
    });
    return [
        prod('dev-grainmill', 'production', 'Grain Mill', [recipe('flour', [['WHEAT', 1000]], [['FLOUR', 800]], 8, true)], { WHEAT: 6000 }),
        prod('dev-biogas', 'biogas', 'Biogas Plant', [
            recipe('silage', [['SILAGE', 2000], ['LIQUIDMANURE', 1000]], [['METHANE', 1200], ['DIGESTATE', 1500]], 4, true)
        ], { SILAGE: 10000 }),
        prod('dev-oilmill', 'production', 'Oil Mill', [recipe('canola', [['CANOLA', 1000]], [['OIL_CANOLA', 450]], 6, false)], {})
    ];
}

// A pig food mixer as feedMixersFromProductions returns it: three recipes, the
// second switched on, the third without an id. Kept out of the productions
// above so the crop generator doesn't plan crops for it.
function devFeedMixers() {
    const recipe = (id, inputs, enabled) => ({
        id, cyclesPerMonth: 6, enabled, costPerMonth: 180,
        inputs: inputs.map(fillType => ({ fillType, amount: 1000 })),
        outputs: [{ fillType: 'PIGFOOD', amount: 3000 }]
    });
    return [{
        id: 'dev-pigmixer', name: 'Pig Food Mixer', nameTitles: null, fillTypeTitles: {}, mod: '',
        products: ['PIGFOOD'],
        recipes: [
            recipe('pigfoodA', ['MAIZE', 'WHEAT', 'CANOLA'], false),
            recipe('pigfoodB', ['BARLEY', 'SOYBEAN', 'POTATO'], true),
            recipe('', ['MAIZE', 'BARLEY', 'SOYBEAN'], false)
        ],
        stock: { PIGFOOD: 1500, MAIZE: 2000 }, capacity: { _default: 50000 }
    }];
}

// The game's yield multiplier as the link mod measures it (base game values
// differ per fruit only for grass, which ignores ploughing and rolling).
function devHarvestScale() {
    const probe = { full: 1, spray0: 0.55, spray05: 0.775, plow0: 0.85, lime0: 0.85, weed0: 0.8, stubble0: 0.975, roller0: 0.975 };
    const out = {};
    ['WHEAT', 'BARLEY', 'OAT', 'CANOLA', 'MAIZE', 'SUNFLOWER', 'SOYBEAN', 'SUGARBEET', 'POTATO'].forEach(f => { out[f] = Object.assign({}, probe); });
    out.GRASS = Object.assign({}, probe, { plow0: 1, roller0: 1 });
    return out;
}

// Game fields as readSaveFields returns them, for the crops in the ground:
// 3 is fully worked, 4 lacks lime and half its fertilizer, 14 was not mulched.
function devSaveFields() {
    const g = (id, fruitType, areaHa, levels) => Object.assign({
        id, areaHa, fruitType, plannedFruit: fruitType, growthState: 4, sown: true, sprayType: 'FERTILIZER', groundType: 'SOWN',
        weedState: 0, sprayLevel: 2, limeLevel: 1, plowLevel: 1, stubbleShredLevel: 1, rollerLevel: 1, stoneShare: 0
    }, levels);
    return [
        g('3', 'CANOLA', 4.1, {}),
        g('4', 'CANOLA', 3.7, { sprayLevel: 1, limeLevel: 0 }),
        g('6', 'GRASS', 4.0, { sprayLevel: 1, plowLevel: 0, rollerLevel: 0 }),
        g('14', 'OAT', 3.1, { stubbleShredLevel: 0 })
    ];
}

// What FS25_RealisticCropRotation would have in the save (readRealisticCropRotation
// in crop-rotation-mod.js), every field with something to show:
//   red (right after the same family): 1 wheat after barley, 5 soybean after peas,
//     7 potato after sugar beet, 9 rice after rice, 10 maize after maize,
//     13 sunflower after canola, 14 oat after wheat
//   yellow (soil disease): 3 canola three years after canola (phoma), 8 sugar
//     beet two years after canola (beet cyst nematode)
//   fine: 4, 11, 12 (a fallow year), 15 (wheat after clover), 16 (nothing planned)
//   nitrogen: peas standing on 2 (40 kg N/ha for the barley), peas tilled in on
//     5 (40 kg N/ha for the maize), clover on 15 (50 for the wheat), alfalfa on 17
//   outbreaks the game shows: 2, 3, 7, 14 (two); one still hidden on 1;
//     left in the soil: 1, 3, 7, 8, 10, 13, 15
function devCropRotation() {
    const group = (interval, relevant, treatment, destroySeverity) => ({ interval, relevant, treatment, destroySeverity });
    const crop = (family, diseases, n1 = 0, n2 = 0, cover = false) => ({ family, diseases, n1, n2, cover });
    const field = (history, active = null, growth = null) => ({ history, active, growth });
    const sick = (infections, reservoir = []) => ({
        infections: Object.entries(infections).map(([name, severity]) => ({ name, severity })),
        reservoir: Object.entries(reservoir).map(([name, load]) => ({ name, load }))
    });
    return {
        config: {
            groups: {
                SCLEROTINIA: group(3, true, 'FUNGICIDE', 0.25), PHOMA: group(4, true, 'FUNGICIDE', 0.3),
                TAKEALL: group(2, true, 'NONE', 0.3), SEPTORIA: group(2, false, 'FUNGICIDE', 0.25),
                RUST: group(0, false, 'FUNGICIDE', 0.25), FUSARIUM: group(2, true, 'FUNGICIDE', 0.3),
                LATEBLIGHT: group(0, false, 'FUNGICIDE', 0.28), BCN: group(3, true, 'NEMATICIDE', 0.3),
                CLUBROOT: group(6, true, 'NONE', 0.3)
            },
            crops: {
                WHEAT: crop('CEREAL', ['TAKEALL', 'SEPTORIA', 'RUST', 'FUSARIUM']), BARLEY: crop('CEREAL', ['TAKEALL', 'SEPTORIA', 'RUST', 'FUSARIUM']),
                OAT: crop('CEREAL', ['RUST', 'FUSARIUM']), MAIZE: crop('CEREAL', ['FUSARIUM']), RICE: crop('CEREAL', []),
                CANOLA: crop('OILSEED', ['SCLEROTINIA', 'PHOMA', 'RUST', 'BCN', 'CLUBROOT']), SUNFLOWER: crop('OILSEED', ['SCLEROTINIA', 'RUST']),
                PEA: crop('LEGUME', ['SCLEROTINIA'], 8, 2), SOYBEAN: crop('LEGUME', ['SCLEROTINIA'], 8, 2),
                ALFALFA: crop('LEGUME', [], 16, 10), CLOVER: crop('LEGUME', [], 10, 4),
                POTATO: crop('ROOT', ['SCLEROTINIA', 'LATEBLIGHT']), SUGARBEET: crop('ROOT', ['BCN']),
                GRASS: crop('FORAGE', []), OILSEEDRADISH: crop('COVER', [], 0, 0, true)
            }
        },
        fields: {
            1: field(['BARLEY', 'CANOLA', 'WHEAT', 'BARLEY']),
            2: field(['WHEAT', 'CANOLA', 'WHEAT'], 'PEA', 5),
            3: field(['WHEAT', 'MAIZE', 'CANOLA', 'WHEAT'], 'CANOLA', 4),
            4: field(['WHEAT', 'BARLEY', 'MAIZE', 'SOYBEAN'], 'CANOLA', 4),
            5: field(['PEA', 'WHEAT', 'SUGARBEET']),
            6: field(['GRASS', 'GRASS'], 'GRASS', 6),
            7: field(['SUGARBEET', 'WHEAT', 'POTATO'], 'OILSEEDRADISH', 3),
            8: field(['WHEAT', 'CANOLA', 'BARLEY', 'SUGARBEET']),
            9: field(['RICE', 'RICE']),
            10: field(['MAIZE', 'WHEAT']),
            11: field(['SUNFLOWER', 'WHEAT', 'MAIZE']),
            12: field(['__FALLOW', 'MAIZE', 'WHEAT']),
            13: field(['CANOLA', 'WHEAT', 'BARLEY']),
            14: field(['WHEAT', 'BARLEY', 'CANOLA'], 'OAT', 4),
            15: field(['CLOVER', 'CANOLA', 'OAT']),
            16: field(['POTATO', 'WHEAT'], 'OILSEEDRADISH', 2),
            17: field(['ALFALFA', 'BARLEY'], 'ALFALFA', 4)
        },
        disease: {
            1: sick({ TAKEALL: 0.12 }, { TAKEALL: 0.25, FUSARIUM: 0.1 }),
            2: sick({ SCLEROTINIA: 0.3 }),
            3: sick({ SCLEROTINIA: 0.45 }, { PHOMA: 0.3, CLUBROOT: 0.12 }),
            7: sick({ LATEBLIGHT: 0.5 }, { BCN: 0.4 }),
            8: sick({}, { BCN: 0.55 }),
            10: sick({}, { FUSARIUM: 0.35 }),
            13: sick({}, { SCLEROTINIA: 0.2, CLUBROOT: 0.08 }),
            14: sick({ RUST: 0.7, FUSARIUM: 0.35 }),
            15: sick({}, { CLUBROOT: 0.3 })
        }
    };
}

// Prices for "Yields and prices" (shape of readSaveMarket in market.js): a
// seasonal curve per crop and input, high after harvest, and three great
// demands — one running, one for a crop of the farm, one for something else.
function devMarket() {
    const base = { WHEAT: 330, BARLEY: 300, CANOLA: 640, MAIZE: 290, SOYBEAN: 720, POTATO: 260, SUGARBEET: 180,
        SUNFLOWER: 600, OAT: 380, GRASS: 45, RICE: 1100, OILSEEDRADISH: 250, SEEDS: 900, FERTILIZER: 1600, LIME: 230,
        // Animal products and feed, for the AFC editor's herd profit.
        MILK: 700, GOATMILK: 2800, WOOL: 940, EGG: 1100, STRAW: 40, SILAGE: 120, GRASS_WINDROW: 45,
        DRYGRASS_WINDROW: 56, MINERAL_FEED: 1200, MANURE: 33, LIQUIDMANURE: 33 };
    // Harvest month of each curve (period index from March): the price is lowest there.
    const low = { WHEAT: 4, BARLEY: 3, CANOLA: 4, MAIZE: 7, SOYBEAN: 6, POTATO: 6, SUGARBEET: 7, SUNFLOWER: 6, OAT: 4, RICE: 6 };
    const prices = {};
    Object.keys(base).forEach(ft => {
        const swing = ft in low ? 0.18 : 0.04;
        prices[ft] = DEV_MONTHS.map((m, i) => Math.round(base[ft] * (1 + swing * -Math.cos((i - (low[ft] || 0)) / 12 * 2 * Math.PI))));
    });
    return {
        prices,
        demands: [
            { fillType: "CANOLA", multiplier: 1.3, startDay: 23, startHour: 6, hours: 12, running: true, station: "Grain elevator" },
            { fillType: "WHEAT", multiplier: 1.2, startDay: 24, startHour: 18, hours: 18, running: false, station: "Mill" },
            { fillType: "STRAW_PELLETS", multiplier: 1.3, startDay: 26, startHour: 8, hours: 12, running: false, station: "Bale shop" }
        ]
    };
}

function devNotes(pl) {
    const now = new Date().toISOString();
    const note = (id, title, body, months, tags, checklist, fields) => ({
        id: 'note_dev_' + id, title, body, months, tags, checklist, fields: fields || [], createdAt: now, updatedAt: now
    });
    return [
        // Pinned to field 1; one tick from this year, one from last year (shows as not done).
        note('sow', pl ? "Siew pszenicy na polu 1" : "Sow wheat on field 1",
            pl ? "Wapno już jest. Najpierw siew, potem nawóz." : "Lime is done. Sow first, then fertilize.",
            ["OCTOBER"], [pl ? "pola" : "fields"],
            [{ text: pl ? "Kupić nasiona" : "Buy seed", done: true, doneYear: DEV_YEAR },
                { text: pl ? "Zasiać" : "Sow", done: true, doneYear: DEV_YEAR - 1 }],
            ["1"]),
        note('pigs', pl ? "Zboże dla świń" : "Grain for the pigs",
            pl ? "W chlewni zostało na kilka dni." : "The pig barn has a few days left.",
            ["SEPTEMBER", "OCTOBER", "NOVEMBER"], [pl ? "zwierzęta" : "animals"], []),
        note('lease', pl ? "Dzierżawa pola 7 się kończy" : "Field 7 lease ends",
            pl ? "Zdecydować: zdać czy przedłużyć." : "Decide: hand it back or extend.",
            ["FEBRUARY"], [pl ? "dzierżawa" : "lease"],
            [{ text: pl ? "Sprawdzić plony" : "Check the yields", done: false }],
            ["7"])
    ];
}

function buildDevFarm({ pl }) {
    const buildings = devAnimalBuildings();
    // One barn short of straw and working below par, the others fine.
    buildings.forEach((b, i) => {
        b.productivity = i === 0 ? 0.62 : 1;
        b.production.push({ fillType: 'STRAW', level: i === 0 ? 400 : 90000 });
        // Price, upkeep and places, as the sync reads them from the barn's file.
        b.placeable = typeof barnPlaceableInfo === 'function' ? barnPlaceableInfo(DEV_BARN_FILES[i], null) : null;
    });
    const totals = devTotals(buildings);
    const farm = {
        id: DEV_FARM_ID,
        folderName: DEV_FARM_ID,
        isDevFarm: true,
        name: pl ? "DEV – farma testowa" : "DEV – test farm",
        mapName: "",
        lastEdited: new Date().toISOString(),
        balance: 312450,
        loan: 120000,
        bankCredit: { count: 1, total: 120000, monthly: 4200 },
        equipment: 23,
        playTime: "87h 40m",
        month: DEV_MONTHS[DEV_MONTH_INDEX],
        dayInPeriod: 2,
        daysPerPeriod: 3,
        gameDay: 23,
        dayMinutes: 600,
        // Rain from 16:00 for 3 hours (two entries in a row), then two dry days and rain again.
        forecast: [
            { type: "SUN", startDay: 23, startMin: 360, minutes: 600 },
            { type: "RAIN", startDay: 23, startMin: 960, minutes: 120 },
            { type: "RAIN", startDay: 23, startMin: 1080, minutes: 60 },
            { type: "CLOUDY", startDay: 23, startMin: 1140, minutes: 300 },
            { type: "SUN", startDay: 24, startMin: 0, minutes: 1440 },
            { type: "CLOUDY", startDay: 25, startMin: 0, minutes: 1440 },
            { type: "RAIN", startDay: 26, startMin: 300, minutes: 600 }
        ],
        devMarket: devMarket(),
        // What the link mod would report: the game's yield multiplier per fruit
        // and the state of the game fields growing a crop now (losses in
        // "Yields and prices" and the field view).
        harvestScale: devHarvestScale(),
        devSaveFields: devSaveFields(),
        devCropRotation: devCropRotation(),
        // Ploughing required, so field 13 (no-till) has to be ploughed first.
        gameRules: { plowingRequired: true, stones: true, weeds: true, lime: true },
        yearNumber: DEV_YEAR,
        currentSeason: DEV_SEASON,
        grassSchema: 1,
        seasonStartedGameYear: DEV_YEAR,
        seasonStartYear: DEV_YEAR,
        // A crop that came off this season, ahead of the rest of the farm.
        finishedCrops: [devField("13", 0.85, "Pea", "MARCH", "Planted", "noTill", { finishedSeason: DEV_SEASON, finishedMonth: "JULY" })],
        fieldSizes: { "5": 5 },
        // Crop rotation: three cycles; fields 1, 2, 3-4, 6 and 15 use them.
        // Filled without asking (new farms ask), so field 15 gets its crop on opening.
        rotationAutoFill: "auto",
        rotations: [
            { id: "rot_dev_norfolk", name: "Norfolk", color: "#c97a2b", steps: [
                { crop: "Wheat", catchCrop: "", sowingMonth: "", seasons: 1 }, { crop: "Sugarbeet", catchCrop: "", sowingMonth: "", seasons: 1 },
                { crop: "Barley", catchCrop: "", sowingMonth: "", seasons: 1 }, { crop: "Canola", catchCrop: "", sowingMonth: "", seasons: 1 }] },
            { id: "rot_dev_canola", name: pl ? "Rzepak + zboża" : "Canola + cereals", color: "#3f6fa8", steps: [
                { crop: "Canola", catchCrop: "", sowingMonth: "", seasons: 1 }, { crop: "Wheat", catchCrop: "", sowingMonth: "", seasons: 1 },
                { crop: "Barley", catchCrop: "Oilseedradish", sowingMonth: "", seasons: 1 }] },
            { id: "rot_dev_dairy", name: pl ? "Pasza" : "Dairy feed", color: "#5b8c3a", steps: [
                { crop: "Maize", catchCrop: "", sowingMonth: "", seasons: 1 }, { crop: "Grass", catchCrop: "", sowingMonth: "", seasons: 3 },
                { crop: "Wheat", catchCrop: "Oilseedradish", sowingMonth: "", seasons: 1 }] }
        ],
        // Field names (shown under the number, found by the search); most fields stay unnamed.
        fieldNames: pl
            ? { "1": "Za stodołą", "3-4": "Duże przy lesie", "6": "Łąka nad rzeką", "10-11-12": "Kukurydza północ" }
            : { "1": "Behind the barn", "3-4": "Big by the woods", "6": "River meadow", "10-11-12": "North maize" },
        fields: devFields(),
        animals: totals.animals,
        animalBreakdown: totals.breakdown,
        animalProduction: totals.production,
        animalBuildings: buildings,
        // A barn with no animals yet: only the breeding planner offers it.
        emptyAnimalBuildings: [{
            id: "dev-cowbarn-empty", name: "data/placeables/cowBarnMedium/cowBarnMedium.xml", clusters: [], productivity: 1,
            placeable: typeof barnPlaceableInfo === 'function' ? barnPlaceableInfo('$data/placeables/rudolfHormann/cowBarnMedium/cowBarnMedium.xml', null) : null
        }],
        animalBuildingNames: { "dev-cowbarn": pl ? "Obora" : "Cow barn" },
        // Breeding plans: the cows in the barn (the oldest due soon), and
        // pigs for a barn not built yet (they add to the feed demand).
        breedingPlans: [
            { id: 'dev-plan-cows', subType: 'COW_HOLSTEIN', purpose: 'product', goal: 'profit', buyAge: 18, sellAge: 42, heads: 40, barnId: 'dev-cowbarn', barnFile: null },
            { id: 'dev-plan-pigs', subType: 'PIG_LANDRACE', purpose: 'fattening', goal: 'profit', buyAge: 0, sellAge: 6, heads: 50, barnId: null, barnFile: 'data/placeables/brandless/animalhusbandries/pigbarn/pigbarn.xml' }
        ],
        animalBuildingCapacities: {
            "dev-cowbarn": { __ALL_FEED__: 120000 },
            "dev-sheeppasture": { __ALL_FEED__: 20000 }
        },
        feedPlan: {
            customFeeds: [{
                id: 'devpicks', animalType: 'CHICKEN', name: 'Layer mix', efficiency: 100,
                ingredients: [
                    { category: 'GRAIN', pct: 70 },
                    { category: 'PROTEIN', pct: 30, fillTypes: ['BEETROOT', 'BREAD', 'MAIZE'] }
                ]
            }]
        },
        feedStock: {
            SILAGE: { bunker: 240000, bale: 28000 },
            DRYGRASS_WINDROW: { bale: 36000 },
            STRAW: { bale: 60000 },
            MINERAL_FEED: { pallet: 1500 },
            PIGFOOD: { pallet: 3000 },
            WHEAT: { silo: 42000 },
            MAIZE: { silo: 18000 },
            SOYBEAN: { silo: 6000 },
            OAT: { silo: 4000 },
            FORAGE: { mixer: 8000 }
        },
        feedBales: [
            { key: "round125|SILAGE|3500", size: "round125", fillType: "SILAGE", litres: 3500, count: 8 },
            { key: "round125|DRYGRASS_WINDROW|4500", size: "round125", fillType: "DRYGRASS_WINDROW", litres: 4500, count: 8 },
            { key: "round125|STRAW|5000", size: "round125", fillType: "STRAW", litres: 5000, count: 12 }
        ],
        mixerWagons: [
            { id: "save:dev-mixer1", name: "Siloking TruckLine Premium 2.0", capacity: 24000, source: "save" },
            { id: "save:dev-mixer2", name: "Kuhn Profile 1880", capacity: null, source: "save" }
        ],
        productions: devProductions(),
        feedMixers: devFeedMixers(),
        // A mod production whose recipes the app can't read (its file is gone).
        productionsUnknown: [{ name: "FS25_GrainMill" }],
        storage: devStorage(),
        supplyRates: {
            defaultOverridesCleaned: true,
            fieldSoil: {
                "1": { loam: 60, siltyClay: 40 },
                "2": { sandyLoam: 100 },
                "3-4": { loamySand: 30, sandyLoam: 50, loam: 20 },
                "5": { loam: 100 },
                "10-11-12": { loamySand: 70, siltyClay: 30 }
            },
            fertPlan: {
                "1::Wheat": { existingN: 40, orgN: 60 },
                "3-4::Canola": { existingN: 120, orgN: 40 },
                "10-11-12::Maize": { orgN: 90 }
            }
        }
    };
    return {
        farm,
        fieldLog: devFieldLog(),
        seasons: devArchivedSeasons(),
        monthly: devMonthlyHistory(),
        notes: devNotes(pl)
    };
}

// The test farm has no save, so no map mod: this crop stands in for a map's
// own, read from its crop file (grassland by its regrowth and windrow, cut
// twice a year).
const DEV_MAP_CROPS = [{
    name: "Lucernemeadow",
    titles: { en: "Lucerne meadow", pl: "Łąka z lucerną", de: "Luzernewiese" },
    calendar: { MARCH: "JUNE", APRIL: "JULY", MAY: "AUGUST", AUGUST: "MAY", SEPTEMBER: "MAY" },
    agronomy: {
        seed: 120, yield: 52000, cutStates: [5], readyStates: [4], regrowState: 1,
        cutCrop: true, windrow: "ALFALFA_WINDROW", cutMonths: ["MAY", "AUGUST"],
        regrowAfter: { MAY: "AUGUST", JUNE: "SEPTEMBER", JULY: "MAY", AUGUST: "MAY", SEPTEMBER: "MAY", OCTOBER: "MAY" }
    }
}];

// The plan's map view (field-map.js) for the test farm: a 1 km map of its own
// in place of a save's — 24 fields in rows (1-17 the plan's, 7 and 8 leased,
// 18-24 a neighbour's), a drawn picture, and Precision Farming layers on a
// 4 m grid: soil bands with samples on most of the farm, pH low on 13, yield
// only where it was harvested (1, 2, 6, 14, 15).
function devFieldMap() {
    const mapSize = 1024, half = mapSize / 2;
    const noise = (x, y) => { const n = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453; return n - Math.floor(n); };
    const fields = [];
    for (let r = 0; r < 4; r++) {
        for (let c = 0; c < 6; c++) {
            const id = r * 6 + c + 1, x0 = -450 + c * 150, z0 = -400 + r * 200, lean = (id % 3 - 1) * 8;
            const pts = id === 9 ? [[x0, z0 + 170], [x0 + 130, z0 + 170], [x0 + 65, z0 + 40]]
                : [[x0 + lean, z0], [x0 + 130 + lean, z0], [x0 + 130, z0 + 170], [x0, z0 + 170]];
            fields.push({ id: String(id), rings: [pts] });
        }
    }
    const owned = ['1', '2', '3', '4', '5', '6', '9', '10', '11', '12', '13', '14', '15', '16', '17'];
    const { idGridFromFields } = require('./field-map-core');

    const res = 256, grid = idGridFromFields(fields, mapSize, res);
    const layer = () => ({ w: res, h: res, data: new Uint8Array(res * res) });
    const soil = layer(), ph = layer(), nitrogen = layer(), yieldMap = layer();
    const unsampled = new Set([7, 8, 9, 15, 16, 17]), harvested = new Set([1, 2, 6, 14, 15]);
    for (let y = 0; y < res; y++) {
        for (let x = 0; x < res; x++) {
            const i = y * res + x, u = x / res, id = grid[i];
            const nz = noise(x, y);
            const band = Math.min(3, Math.floor(u * 4 + (nz - 0.5) * 0.5 + Math.sin(y / 18) * 0.3));
            soil.data[i] = Math.max(0, band) | (id && id <= 17 && !unsampled.has(id) ? 4 : 0);
            const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(v)));
            ph.data[i] = id === 13 ? clamp(7 + nz * 3, 1, 31) : clamp(12 + (id % 5) * 2 + (u - 0.5) * 6 + nz * 2, 1, 31);
            nitrogen.data[i] = clamp(9 + (id * 7) % 25 + (y / res) * 10 + nz * 4, 1, 45);
            yieldMap.data[i] = harvested.has(id) ? clamp(14 + (id % 4) * 3 + u * 8 + nz * 5, 1, 31) : 0;
        }
    }

    // The picture: meadow, fields in stripes, the gaps between them as tracks, a stream.
    // Like the game's: twice the map across, the map in its middle half (the land around it).
    const side = 512, pic = 2 * side, px = new Uint8ClampedArray(pic * pic * 4), picGrid = idGridFromFields(fields, 2 * mapSize, pic);
    const pgrid = idGridFromFields(fields, mapSize, side);
    for (let y = 0; y < pic; y++) {
        for (let x = 0; x < pic; x++) {
            const i = y * pic + x, o = i * 4, nz = noise(x * 0.37, y * 0.41) * 18;
            const wx = x / pic * 2 * mapSize - mapSize, wz = y / pic * 2 * mapSize - mapSize;
            let c;
            if (picGrid[i]) c = (x + y) % 6 < 3 ? [176, 150, 102] : [163, 138, 92];
            else if (Math.abs(wz - (-215 + Math.sin(wx / 60) * 12)) < 8) c = [92, 140, 170];
            else if ((wx > -470 && wx < 460 && ((wx + 470) % 150) > 128) || (((wz + 410) % 200) > 175 && wz > -410)) c = [150, 146, 132];
            else c = [112, 138, 84];
            px[o] = c[0] + nz - 9; px[o + 1] = c[1] + nz - 9; px[o + 2] = c[2] + nz - 9; px[o + 3] = 255;
        }
    }
    // What grows in the ground: a crop per field, numbered like the game's
    // list (the numbers mean nothing here); a strip of field 4 in barley.
    const fruitNames = { 8: 'WHEAT', 9: 'CANOLA', 10: 'BARLEY', 11: 'MAIZE', 7: 'GRASS', 12: 'POTATO' };
    const fruitOf = [8, 9, 10, 11, 7, 12];
    const fruits = { w: side, h: side, data: new Uint8Array(side * side), state: new Uint8Array(side * side), names: fruitNames };
    for (let i = 0; i < pgrid.length; i++) {
        const id = pgrid[i];
        if (!id || id === 6 || id > 17) continue;
        fruits.data[i] = id === 4 && (i % side) % 40 < 8 ? 10 : fruitOf[id % 6];
        fruits.state[i] = 3;
    }
    return {
        ok: true, mapTitle: 'Green Valley', modName: 'dev-farm', mapSize, fields, owned, shapes: 'outlines',
        idGrid: { side, data: pgrid },
        layers: { soil, ph, nitrogen, yield: yieldMap, fruits },
        overviewRgba: { w: pic, h: pic, data: px }
    };
}

module.exports = { DEV_FARM_ID, DEV_MAP_CROPS, buildDevFarm, devFieldMap };
