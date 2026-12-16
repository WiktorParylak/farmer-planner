// Breeding planner (Planer hodowli): the Livestock panel's last tab. A classic
// <script> loaded after breed-norms.js and before renderer.js (see
// index.html): only definitions here, everything runs when the tab is opened.
//
// Pick a breed and what you keep it for; the planner follows one animal month
// by month from the age you buy it to the age you sell it — what it eats and
// gives (animalMonthNeed / animalMonthOutput in feed.js: the breed's curves,
// AnimalFoodCalculator's scale, EAS lactation, the barn's ration and
// productivity), when it has young and how many (breedingRules: the base
// game, EnhancedAnimalSystem or what the farm measured), what it costs
// (price, transport, own feed at the farm's input costs, the barn's upkeep
// per place, EAS insemination) and what it brings (products at the save's
// prices, manure at the fertilizer it saves, the young, the sale) — and tries
// every buy age the dealer offers against every sell age for the best one.

let breedPlanState = { subType: null, purpose: null, goal: 'profit', buyAge: null, sellAge: null, heads: 10, barn: null };

// Prices per 1000 l when the save has none (base game sell prices, rounded).
const BREED_PLAN_BASE_PRICES = { MILK: 700, GOATMILK: 2800, BUFFALOMILK: 1500, WOOL: 940, EGG: 1100, MANURE: 33, LIQUIDMANURE: 33 };
const BREED_PLAN_MAX_MONTHS = 180;          // 15 years: no plan keeps an animal longer
const BREED_PLAN_NEW_BARN_YEARS = 10;       // a new barn's price spread over this many years
const BREED_PLAN_ALTERNATIVES = 3;
const BREED_PLAN_GOALS = ['profit', 'product'];
const BREED_PLAN_MAX_BATCHES = 4;           // fattening: the herd split into at most this many groups
const BREED_PLAN_BATCH_SPAN = 24;           // months of the batch schedule shown

// The output the breed is kept for (milk, eggs, wool…), or null.
function breedPlanMainProduct(subType) {
    const def = ANIMAL_NEEDS_DATA[subType] || {};
    return Object.keys(def.production || {}).find(ft => !FEED_UNSCALED_OUTPUT.includes(ft)) || null;
}

// What a breed can be kept for: its product, fattening (bought young, sold
// older) and breeding (the young it has). Horses have another economy.
function breedPlanPurposes(subType) {
    const type = animalTypeOf(subType);
    if (!type || type === 'HORSE') return [];
    const out = [];
    if (breedPlanMainProduct(subType)) out.push('product');
    if (breedPlanPrices(subType)) out.push('fattening');
    const repro = getReproductionDef(subType);
    if (repro && repro.supported !== false && parseFloat(repro.durationMonth) > 0) out.push('breeding');
    return out;
}

// Buy / sell / transport price curves: the breed's own, else the base game
// breed of the same species (a mod's breed without prices). null without any.
function breedPlanPrices(subType) {
    const own = (ANIMAL_NEEDS_DATA[subType] || {}).prices;
    if (own && own.buyPrice && own.sellPrice) return { ...own, borrowed: null };
    const type = animalTypeOf(subType);
    const base = Object.keys(DEFAULT_ANIMALS).find(st => animalTypeOf(st) === type && DEFAULT_ANIMALS[st].prices);
    return base ? { ...DEFAULT_ANIMALS[base].prices, borrowed: base } : null;
}

// The game's own prices while Farmer Planner Link runs: its curves, the sale
// times what it pays for the farm's herds against them (health, economy). The
// dealer's price doesn't depend on the farm's herds. null without.
function breedPlanLivePrices(live, subType) {
    const def = live && live.defs && live.defs.subTypes[subType];
    if (!def || !def.prices) return null;
    const factor = typeof liveAnimalPriceFactor === 'function' ? liveAnimalPriceFactor(live, subType) : 1;
    const scale = curve => curve.map(k => ({ ageMonth: k.ageMonth, value: k.value * factor }));
    return { buyPrice: def.prices.buyPrice, sellPrice: scale(def.prices.sellPrice), transportPrice: def.prices.transportPrice, borrowed: null, live: true, factor };
}

// Average price over the year per litre (the save's economy, else the base
// price) and the best month of it.
function breedPlanProductPrice(farm, fillType) {
    const market = getFarmMarket(farm);
    const row = market && market.prices[fillType];
    const vals = row ? row.filter(v => v !== null) : [];
    if (vals.length) {
        const best = marketPriceSummary(market, fillType, farm && farm.month);
        return { perLitre: vals.reduce((s, v) => s + v, 0) / vals.length / 1000, best: best ? best.max / 1000 : null, bestMonth: best ? best.best : null, estimate: false };
    }
    const base = BREED_PLAN_BASE_PRICES[fillType];
    return { perLitre: base ? base / 1000 : 0, best: null, bestMonth: null, estimate: true };
}

// The barns a plan can go into: the farm's own of the species (empty ones too,
// their species from the barn's file or else Farmer Planner Link), then the
// base game's to build.
function breedPlanBarnOptions(farm, subType) {
    const type = animalTypeOf(subType);
    const live = typeof liveAnimals === 'function' ? liveAnimals(farm) : null;
    const liveBarn = b => live && live.barns ? live.barns.find(l => l.id === String(b.id)) || null : null;
    const ofType = b => {
        if (b.placeable) return b.placeable.animalType === type;
        if ((b.clusters || []).length) return b.clusters.some(c => animalTypeOf(c.subType) === type);
        const l = liveBarn(b);
        return !!(l && l.animalType === type);
    };
    // An empty barn with no name of the player's: the game's name for it (Link).
    const name = b => {
        const l = b.empty && !(farm.animalBuildingNames && farm.animalBuildingNames[b.id]) ? liveBarn(b) : null;
        return l && l.name ? l.name : buildingDisplayName(farm, b);
    };
    const barns = [
        ...((farm && farm.animalBuildings) || []),
        ...((farm && farm.emptyAnimalBuildings) || []).map(b => ({ ...b, empty: true }))
    ];
    const own = barns.filter(ofType).map(b => ({
        key: 'barn:' + b.id, barnId: b.id, name: name(b), placeable: b.placeable || null,
        // An empty barn's productivity says nothing about how a herd would do.
        productivity: !b.empty && typeof b.productivity === 'number' ? b.productivity : null,
        building: b, empty: !!b.empty
    }));
    const fresh = baseBarnsFor(type).map(p => ({ key: 'new:' + p.filename, barnId: null, name: breedPlanBarnName(p.filename), placeable: p, productivity: null, isNew: true }));
    return { own, fresh };
}

// "data/placeables/.../cowBarnBig/cowBarnBig.xml" -> "Cow barn big".
function breedPlanBarnName(filename) {
    const base = String(filename).split('/').pop().replace(/\.xml$/i, '');
    const words = base.replace(/([a-z])([A-Z0-9])/g, '$1 $2').replace(/[_-]+/g, ' ').toLowerCase();
    return words.charAt(0).toUpperCase() + words.slice(1);
}

// Places in a barn and its daily upkeep: the running game's (Farmer Planner
// Link — mods that raise animal limits change them), else the barn's file,
// and never fewer places than the animals it holds now.
function breedPlanBarnPlaces(barn, live) {
    const liveBarn = barn && barn.barnId != null && live && live.barns ? live.barns.find(b => b.id === String(barn.barnId)) : null;
    if (liveBarn && liveBarn.maxNumAnimals > 0) return { places: liveBarn.maxNumAnimals, upkeep: liveBarn.dailyUpkeep, live: true };
    const pl = barn && barn.placeable;
    let places = pl && pl.maxNumAnimals > 0 ? pl.maxNumAnimals : null;
    const heads = barn && barn.building ? (barn.building.clusters || []).reduce((s, c) => s + c.numAnimals, 0) : 0;
    if (places !== null && heads > places) places = heads;
    return { places, upkeep: pl && pl.dailyUpkeep !== null && pl.dailyUpkeep !== undefined ? pl.dailyUpkeep : null, live: false };
}

// The ages both price curves name.
function breedPlanPriceAges(p) {
    return [...new Set([...p.buyPrice, ...p.sellPrice].map(k => k.ageMonth))].sort((a, b) => a - b);
}

// The first age the dealer sells at for which selling the animal straight
// back pays more than it cost, transport both ways counted (a mod's prices,
// most likely; the base game's sell curve only passes the buy curve at ages
// the dealer doesn't sell): { age, buy, sell } with transport, or null.
function breedPlanPriceFlip(p, buyAges) {
    if (!p || !p.buyPrice || !p.sellPrice || !p.buyPrice.length || !p.sellPrice.length) return null;
    const tr = age => (p.transportPrice && p.transportPrice.length ? interpolateNeedCurve(p.transportPrice, age) : 0);
    for (const age of (buyAges && buyAges.length ? buyAges : [0])) {
        const buy = interpolateNeedCurve(p.buyPrice, age) + tr(age);
        const sell = interpolateNeedCurve(p.sellPrice, age) - tr(age);
        if (sell > buy + 0.5) return { age, buy, sell };
    }
    return null;
}

// The same prices with the sell price never above the buy price at an age.
function breedPlanCapSell(p) {
    const sellPrice = breedPlanPriceAges(p).map(age => ({ ageMonth: age, value: Math.min(interpolateNeedCurve(p.sellPrice, age), interpolateNeedCurve(p.buyPrice, age)) }));
    return { ...p, sellPrice, capped: true };
}

// Everything a run needs, worked out once for a breed, a barn and a farm.
// minHold: fattening keeps the animals at least this many months (0 = any).
function breedPlanContext(farm, subType, barnKey, minHold = 0) {
    const type = animalTypeOf(subType);
    const def = ANIMAL_NEEDS_DATA[subType] || {};
    const { own, fresh } = breedPlanBarnOptions(farm, subType);
    const barn = [...own, ...fresh].find(b => b.key === barnKey) || own[0] || fresh[0] || null;
    const plan = getFeedPlan(farm);
    const ration = type ? resolveRation(type, plan, barn && barn.barnId != null ? barn.barnId : undefined) : null;
    const feedCost = feedRationCost(farm, ration);
    const days = feedDaysPerPeriod(farm);
    // A new barn: the farm's other barns of the species as the guess.
    const ownProd = own.map(b => b.productivity).filter(p => p !== null);
    const barnProductivity = barn && barn.productivity !== null ? barn.productivity
        : (ownProd.length ? ownProd.reduce((s, p) => s + p, 0) / ownProd.length : 1);
    // The player's switch: count as if the barn ran at its best (100%).
    const fullProductivity = String(getSetting('breedPlanFullProductivity')) === 'true';
    const productivity = fullProductivity ? 1 : barnProductivity;
    const live = typeof liveAnimals === 'function' ? liveAnimals(farm) : null;
    const pl = barn && barn.placeable;
    const { places, upkeep } = breedPlanBarnPlaces(barn, live);
    const upkeepPerPlace = places && upkeep !== null ? upkeep * days / places : null;
    const buildPerPlace = barn && barn.isNew && pl && places && pl.price ? pl.price / (BREED_PLAN_NEW_BARN_YEARS * FEED_PERIODS_PER_YEAR) / places : 0;
    const outputs = Object.keys(def.production || {});
    const prices = {};
    outputs.forEach(ft => { prices[ft] = breedPlanProductPrice(farm, ft); });
    // Manure is worth the fertilizer it saves buying.
    const market = getFarmMarket(farm);
    ['MANURE', 'LIQUIDMANURE'].forEach(ft => {
        if (!prices[ft]) return;
        const buy = market ? marketInputPrice(farm, market, ft) : null;
        if (buy !== null) prices[ft] = { ...prices[ft], perLitre: buy / 1000, estimate: false };
    });
    const rules = breedingRules(farm, subType);
    const repro = getReproductionDef(subType);
    // Farmer Planner Link: the breed as the running game has it (display only).
    const liveDef = live && live.defs ? live.defs.subTypes[subType] || null : null;
    if (liveDef && rules.source === 'eas' && !rules.measured && liveDef.offspring.length) {
        const total = liveDef.offspring.reduce((s, o) => s + o.p, 0);
        rules.perMother = liveDef.offspring.reduce((s, o) => s + o.n * o.p, 0) / total;
        rules.liveOffspring = true;
    }
    const livePrices = breedPlanLivePrices(live, subType);
    // Prices that sell an animal above what it costs at the same age make
    // "buy and sell at once" the best plan; the player can level them.
    const gamePrices = livePrices || breedPlanPrices(subType);
    const buyAges = liveDef && liveDef.buyAges.length ? liveDef.buyAges : (def.buyAges && def.buyAges.length ? def.buyAges : [0]);
    // Kept for a while anyway, "buy and sell at once" is off the table.
    const priceFlip = minHold > 1 ? null : breedPlanPriceFlip(gamePrices, buyAges);
    const animalPrices = priceFlip && String(getSetting('breedPlanCapSell')) === 'true' ? breedPlanCapSell(gamePrices) : gamePrices;
    const malePrices = rules.malePart && ANIMAL_NEEDS_DATA[rules.malePart] ? breedPlanPrices(rules.malePart) : null;
    // EAS: a male of the breed's malePart in the barn makes insemination free.
    const hasMale = !!(rules.malePart && barn && barn.building && (barn.building.clusters || []).some(c => {
        const r = getReproductionDef(c.subType);
        return c.subType === rules.malePart && c.age >= (r ? parseFloat(r.minAgeMonth) || 0 : 0);
    }));
    return {
        farm, subType, type, def, barn, ration, feedCost, days, productivity, barnProductivity, fullProductivity, places, upkeepPerPlace, buildPerPlace,
        prices, animalPrices, priceFlip, malePrices, rules, hasMale, minHold,
        buyAges,
        live: !!liveDef,
        minBreedAge: repro && repro.supported !== false ? parseFloat(repro.minAgeMonth) || 0 : null,
        pregnancyMonths: repro && repro.supported !== false ? parseFloat(repro.durationMonth) || 0 : 0,
        main: breedPlanMainProduct(subType),
        // Manure comes from straw bedding: none in a barn that gets no straw.
        straw: !(barn && barn.building) || barnGetsStraw(farm, barn.building),
        health: barn && barn.building ? avgHealthFromBuildings([barn.building]) : null
    };
}

// The oldest age worth trying: past every curve of the breed, at most 15 years,
// and under EAS's age of dying when animals can die.
function breedPlanMaxAge(ctx) {
    const def = ctx.def;
    const curves = [def.food, ...Object.values(def.production || {}), ...Object.values(ctx.animalPrices || {}).filter(Array.isArray)];
    const last = Math.max(24, ...curves.flatMap(c => (c || []).map(p => p.ageMonth)));
    let max = Math.min(BREED_PLAN_MAX_MONTHS, Math.ceil(last * 1.5));
    if (ctx.rules.maxAge) max = Math.min(max, ctx.rules.maxAge);
    return max;
}

function breedPlanBuyAges(ctx) {
    const ages = ctx.buyAges.filter(a => a < breedPlanMaxAge(ctx));
    return ages.length ? ages : [0];
}

// EAS: the months after a birth until insemination usually works (the first
// month with a chance of at least a half), and how many tries that takes on average.
function breedPlanInsemination(ctx, s) {
    if (!ctx.rules.needsInsemination) return { wait: 0, tries: 0 };
    for (let m = s.hadABirth ? s.monthsSinceLastBirth : 0; m < 24; m++) {
        const p = inseminationChance(ctx.rules, { ...s, monthsSinceLastBirth: m }) / 100;
        if (p >= 0.5) return { wait: m - (s.hadABirth ? s.monthsSinceLastBirth : 0), tries: 1 / p };
    }
    return { wait: Infinity, tries: 0 };
}

// One animal bought at buyAge, month by month to the oldest age worth trying.
// Returns a running total per month; breedPlanWindow reads one sell age off it.
function breedPlanLife(ctx, buyAge) {
    const maxAge = breedPlanMaxAge(ctx);
    const farm = ctx.farm;
    const s = { subType: ctx.subType, age: buyAge, hadABirth: false, monthsSinceLastBirth: 0, reproduction: 0, isInseminated: false };
    const breeds = ctx.minBreedAge !== null && ctx.pregnancyMonths > 0
        && (ctx.health === null || ctx.health >= ctx.rules.minHealth);
    let waitLeft = null;
    const run = { feedL: 0, feedCost: 0, upkeep: 0, insemination: 0, product: {}, productValue: 0, manureValue: 0, young: 0, youngValue: 0, births: 0 };
    const steps = [];
    const youngValue = () => {
        const female = ctx.animalPrices ? interpolateNeedCurve(ctx.animalPrices.sellPrice, 0) - interpolateNeedCurve(ctx.animalPrices.transportPrice || [], 0) : 0;
        const maleP = ctx.malePrices || ctx.animalPrices;
        const male = maleP ? interpolateNeedCurve(maleP.sellPrice, 0) - interpolateNeedCurve(maleP.transportPrice || [], 0) : 0;
        return female * (1 - ctx.rules.maleShare) + male * ctx.rules.maleShare;
    };
    const perYoung = Math.max(0, youngValue());
    for (let age = buyAge; age < maxAge; age++) {
        s.age = age;
        // What this month eats and gives (lactation by the months since the birth).
        const food = animalMonthNeed(farm, s, 'food');
        run.feedL += food;
        if (ctx.feedCost) run.feedCost += food * ctx.feedCost.perLitre;
        run.upkeep += (ctx.upkeepPerPlace || 0) + ctx.buildPerPlace;
        Object.keys(ctx.def.production || {}).forEach(ft => {
            if (ft === 'MANURE' && !ctx.straw) return;
            const manure = FEED_UNSCALED_OUTPUT.includes(ft);
            const litres = animalMonthOutput(farm, s, ft, ctx.ration) * (manure ? 1 : ctx.productivity);
            if (!(litres > 0)) return;
            run.product[ft] = (run.product[ft] || 0) + litres;
            const value = litres * (ctx.prices[ft] ? ctx.prices[ft].perLitre : 0);
            if (manure) run.manureValue += value; else run.productValue += value;
        });
        steps.push({ age: age + 1, ...run, product: { ...run.product } });
        // The month turns: older, and further on in the pregnancy.
        let born = false;
        if (breeds && age + 1 >= ctx.minBreedAge) {
            if (!s.isInseminated) {
                if (waitLeft === null) {
                    const ins = breedPlanInsemination(ctx, s);
                    waitLeft = ins.wait;
                    if (ins.tries && !ctx.hasMale) run.insemination += ins.tries * (ctx.rules.inseminationCost || 0);
                }
                if (waitLeft <= 0) { s.isInseminated = true; waitLeft = null; }
                else waitLeft--;
            }
            if (s.isInseminated) {
                s.reproduction += 100 / ctx.pregnancyMonths;
                if (s.reproduction >= 100 - 1e-9) {
                    s.reproduction = 0;
                    s.isInseminated = false;
                    s.hadABirth = true;
                    s.monthsSinceLastBirth = 0;
                    run.births++;
                    run.young += ctx.rules.perMother;
                    run.youngValue += ctx.rules.perMother * perYoung;
                    born = true;
                }
            }
        }
        if (!born && s.hadABirth) s.monthsSinceLastBirth++;
        steps[steps.length - 1].afterBirth = born;
    }
    return { buyAge, steps };
}

// The money and goods of one animal kept from buyAge to sellAge (life from breedPlanLife).
function breedPlanWindow(ctx, life, sellAge) {
    const months = sellAge - life.buyAge;
    const step = life.steps[months - 1];
    if (!step || months <= 0) return null;
    const p = ctx.animalPrices;
    const at = (curve, age) => curve && curve.length ? interpolateNeedCurve(curve, age) : 0;
    const buy = p ? at(p.buyPrice, life.buyAge) + at(p.transportPrice, life.buyAge) : 0;
    const sell = p ? Math.max(0, at(p.sellPrice, sellAge) - at(p.transportPrice, sellAge)) : 0;
    const income = step.productValue + step.manureValue + step.youngValue + sell;
    const costs = buy + step.feedCost + step.upkeep + step.insemination;
    const profit = income - costs;
    const mainL = ctx.main ? step.product[ctx.main] || 0 : 0;
    return {
        buyAge: life.buyAge, sellAge, months, buy, sell, feedL: step.feedL, feedCost: step.feedCost, upkeep: step.upkeep,
        insemination: step.insemination, product: step.product, productValue: step.productValue, manureValue: step.manureValue,
        young: step.young, youngValue: step.youngValue, births: step.births, income, costs, profit,
        perMonth: profit / months, mainPerMonth: mainL / months, youngPerMonth: step.young / months
    };
}

// The number a window is judged by, for a purpose and a goal.
function breedPlanScore(w, purpose, goal) {
    if (goal === 'product' && purpose === 'product') return w.mainPerMonth;
    if (goal === 'product' && purpose === 'breeding') return w.youngPerMonth;
    return w.perMonth;
}

// The context for the planner's state: its breed, barn and, when fattening, the shortest hold.
function breedPlanStateContext(farm, st) {
    return breedPlanContext(farm, st.subType, st.barn, st.purpose === 'fattening' ? st.minHold || 0 : 0);
}

// Every buy age the dealer sells × every sell age after it, best first.
function breedPlanOptimize(ctx, purpose, goal) {
    const maxAge = breedPlanMaxAge(ctx);
    const all = [];
    breedPlanBuyAges(ctx).forEach(buyAge => {
        const life = breedPlanLife(ctx, buyAge);
        for (let sellAge = buyAge + 1; sellAge <= maxAge; sellAge++) {
            const w = breedPlanWindow(ctx, life, sellAge);
            if (!w) continue;
            // A product is only kept while it gives; breeding needs a birth;
            // fattening sells before the first young.
            if (purpose === 'product' && !(w.mainPerMonth > 0)) continue;
            if (purpose === 'breeding' && !(w.births > 0)) continue;
            if (purpose === 'fattening' && (w.births > 0 || w.months < (ctx.minHold || 0))) continue;
            w.score = breedPlanScore(w, purpose, goal);
            all.push(w);
        }
    });
    all.sort((a, b) => b.score - a.score || a.months - b.months);
    // Alternatives that differ: not the best one moved by a month.
    const picks = [];
    for (const w of all) {
        if (picks.every(p => Math.abs(p.buyAge - w.buyAge) + Math.abs(p.sellAge - w.sellAge) >= 6)) picks.push(w);
        if (picks.length > BREED_PLAN_ALTERNATIVES) break;
    }
    return { best: picks[0] || null, alternatives: picks.slice(1), maxAge };
}

// One run for the state's own buy and sell age (the handles), or null.
function breedPlanEvaluate(ctx, buyAge, sellAge) {
    return breedPlanWindow(ctx, breedPlanLife(ctx, buyAge), sellAge);
}

// ---------------------------------------------------------------------------
// The view: the top of the Livestock panel's "Breeding planner" tab (the breed
// norms sit under it, see renderBreedNormsPanel).

const BREED_PLAN_PURPOSE_ICONS = { product: 'fa-bottle-droplet', fattening: 'fa-weight-scale', breeding: 'fa-baby-carriage' };

// Picks a purpose, a barn and the best window for a breed (on a breed change).
function breedPlanDefaults(farm, subType) {
    const purposes = breedPlanPurposes(subType);
    const { own, fresh } = breedPlanBarnOptions(farm, subType);
    const withHerd = own.find(b => (b.building.clusters || []).some(c => c.subType === subType));
    const barn = withHerd || own[0] || fresh[0] || null;
    const saved = breedPlanSaved(farm, subType, barn ? barn.barnId : null);
    if (saved) return { subType, purpose: saved.purpose, goal: saved.goal, buyAge: saved.buyAge, sellAge: saved.sellAge, heads: saved.heads, batches: saved.batches || 1, minHold: saved.minHold || 0, barn: barn ? barn.key : null };
    const st = { subType, purpose: purposes[0] || null, goal: 'profit', buyAge: null, sellAge: null, heads: 10, batches: 1, minHold: 0, barn: barn ? barn.key : null };
    if (withHerd) st.heads = withHerd.building.clusters.filter(c => c.subType === subType).reduce((s, c) => s + c.numAnimals, 0);
    else if (barn) {
        const places = breedPlanBarnPlaces(barn, typeof liveAnimals === 'function' ? liveAnimals(farm) : null).places;
        if (places) st.heads = places;
    }
    breedPlanPickBest(farm, st);
    return st;
}

// Moves the handles to the optimizer's best window.
function breedPlanPickBest(farm, st) {
    if (!st.purpose) return null;
    const opt = breedPlanOptimize(breedPlanStateContext(farm, st), st.purpose, st.goal);
    if (opt.best) { st.buyAge = opt.best.buyAge; st.sellAge = opt.best.sellAge; }
    return opt;
}

function breedPlanSaved(farm, subType, barnId) {
    return ((farm && farm.breedingPlans) || []).find(p => p.subType === subType && String(p.barnId) === String(barnId)) || null;
}

const breedPlanMoney = v => finMoney(v);
const breedPlanNum = v => v.toLocaleString(FIN_LOCALE(), { maximumFractionDigits: v !== 0 && Math.abs(v) < 10 ? 1 : 0 });

// The whole life: food, the product and the sell price over age, the kept
// window shaded, a handle at buying and one at selling, the best window dashed.
const BREED_PLAN_W = 640, BREED_PLAN_H = 200, BREED_PLAN_P = 6;
function breedPlanChartHtml(ctx, st, best, maxAge) {
    const W = BREED_PLAN_W, H = BREED_PLAN_H, P = BREED_PLAN_P;
    const x = a => P + (Math.max(0, Math.min(a, maxAge)) / maxAge) * (W - 2 * P);
    const lines = [{ label: t('breedNorm_food'), curve: ctx.def.food, cls: 'breed-curve-food' }];
    if (ctx.main) lines.push({ label: formatFillType(ctx.main), curve: ctx.def.production[ctx.main], cls: 'breed-curve-out' });
    if (ctx.animalPrices) lines.push({ label: t('breedPlanSellPrice'), curve: ctx.animalPrices.sellPrice, cls: 'breed-plan-price' });
    const step = maxAge > 72 ? 12 : 6;
    let svg = '';
    for (let a = step; a < maxAge; a += step) svg += `<line class="breed-curve-grid" x1="${x(a).toFixed(1)}" x2="${x(a).toFixed(1)}" y1="0" y2="${H}"/>`;
    svg += `<rect class="breed-plan-window" x="${x(st.buyAge).toFixed(1)}" width="${(x(st.sellAge) - x(st.buyAge)).toFixed(1)}" y="0" height="${H}"/>`;
    lines.forEach(l => {
        if (!l.curve || !l.curve.length) return;
        const top = Math.max(...l.curve.map(p => p.value)) || 1;
        const y = v => H - P - (v / top) * (H - 2 * P);
        const pts = [];
        for (let i = 0; i <= 120; i++) { const a = maxAge * i / 120; pts.push(`${x(a).toFixed(1)},${y(interpolateNeedCurve(l.curve, a)).toFixed(1)}`); }
        svg += `<polyline class="${l.cls}" points="${pts.join(' ')}"/>`;
    });
    if (best && (best.buyAge !== st.buyAge || best.sellAge !== st.sellAge)) {
        svg += `<line class="breed-plan-best" x1="${x(best.buyAge).toFixed(1)}" x2="${x(best.buyAge).toFixed(1)}" y1="0" y2="${H}"/>`
            + `<line class="breed-plan-best" x1="${x(best.sellAge).toFixed(1)}" x2="${x(best.sellAge).toFixed(1)}" y1="0" y2="${H}"/>`;
    }
    breedPlanBuyAges(ctx).forEach(a => { svg += `<circle class="breed-plan-dealer" cx="${x(a).toFixed(1)}" cy="${H - 5}" r="4"/>`; });
    svg += `<line class="breed-plan-handle breed-plan-handle--buy" x1="${x(st.buyAge).toFixed(1)}" x2="${x(st.buyAge).toFixed(1)}" y1="0" y2="${H}"/>`
        + `<line class="breed-plan-handle breed-plan-handle--sell" x1="${x(st.sellAge).toFixed(1)}" x2="${x(st.sellAge).toFixed(1)}" y1="0" y2="${H}"/>`;
    const ticks = [];
    for (let a = 0; a <= maxAge; a += step) ticks.push(`<span style="left:${(x(a) / W * 100).toFixed(2)}%">${a}</span>`);
    // A flag near an edge hangs inward from its line, so its text isn't cut off.
    const flags = [['buy', st.buyAge, t('breedPlanBuyAt')], ['sell', st.sellAge, t('breedPlanSellAt')]]
        .map(([k, a, label]) => {
            const left = x(a) / W * 100;
            const side = left < 12 ? ' is-start' : (left > 88 ? ' is-end' : '');
            return `<span class="breed-plan-flag breed-plan-flag--${k}${side}" style="left:${left.toFixed(2)}%">${escapeHtml(label.replace('{age}', a))}</span>`;
        }).join('');
    const legend = lines.filter(l => l.curve && l.curve.length).map(l => `<span class="breed-curve-key ${l.cls}">${escapeHtml(l.label)}</span>`).join('');
    return `<figure class="breed-curve-wrap breed-plan-chart">
        <div class="breed-plan-flags" aria-hidden="true">${flags}</div>
        <svg class="breed-plan-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" data-max-age="${maxAge}" role="img" aria-label="${escapeHtml(t('breedPlanChartLabel'))}">${svg}</svg>
        <div class="breed-curve-ticks" aria-hidden="true">${ticks.join('')}</div>
        <figcaption>${legend}<span class="breed-curve-key breed-plan-key-dealer">${escapeHtml(t('breedPlanDealerAges'))}</span><span class="breed-curve-axis">${t('breedNormsAxis').replace('{max}', maxAge)} · ${t('breedPlanChartHint')}</span></figcaption>
    </figure>`;
}

// The details under the verdict: smaller figures, then the money of one head
// (in / out) folded away, open or closed as the player left it.
function breedPlanCardsHtml(ctx, st, w) {
    if (!w) return '';
    const row = (label, v, sub) => v ? `<li><span>${escapeHtml(label)}${sub ? `<small>${escapeHtml(sub)}</small>` : ''}</span><b>${breedPlanMoney(v)}</b></li>` : '';
    const mainL = ctx.main ? w.product[ctx.main] || 0 : 0;
    const manureL = (w.product.MANURE || 0) + (w.product.LIQUIDMANURE || 0);
    const feedSub = ctx.feedCost && ctx.feedCost.items.length
        ? [t('breedPlanOwnFeed').replace('{list}', ctx.feedCost.items.filter(i => i.own).map(i => feedCategoryLabel(i.category)).join(', ')),
            t('breedPlanBoughtFeed').replace('{list}', ctx.feedCost.items.filter(i => !i.own).map(i => feedCategoryLabel(i.category)).join(', '))]
            .filter((s, i) => ctx.feedCost.items.some(it => it.own === (i === 0))).join(' · ')
        : '';
    const income = [
        row(ctx.main ? formatFillType(ctx.main) : t('breedPlanProducts'), w.productValue, mainL ? `${breedPlanNum(mainL)} l` : ''),
        row(t('breedPlanManure'), w.manureValue, manureL ? `${breedPlanNum(manureL)} l · ${t('breedPlanManureHint')}` : ''),
        row(t('breedPlanYoung'), w.youngValue, w.young ? t('breedPlanYoungSub').replace('{n}', breedPlanNum(w.young)).replace('{births}', w.births) : ''),
        row(t('breedPlanSale'), w.sell, t('breedPlanAtAge').replace('{age}', w.sellAge))
    ].join('');
    const costs = [
        row(t('breedPlanPurchase'), w.buy, t('breedPlanAtAge').replace('{age}', w.buyAge)),
        row(t('breedPlanFeed'), w.feedCost, `${breedPlanNum(w.feedL)} l${feedSub ? ' · ' + feedSub : ''}`),
        row(t('breedPlanUpkeep'), w.upkeep, ctx.barn && ctx.barn.isNew ? t('breedPlanUpkeepNew').replace('{years}', BREED_PLAN_NEW_BARN_YEARS) : t('breedPlanUpkeepSub')),
        row(t('breedPlanInsemination'), w.insemination, '')
    ].join('');
    const kpi = (label, value) => `<div class="breed-plan-kpi"><span>${escapeHtml(label)}</span><b>${value}</b></div>`;
    const kpis = [
        kpi(t('breedPlanPerPlace'), breedPlanMoney(w.perMonth)),
        ctx.main ? kpi(t('breedPlanProductPerMonth').replace('{product}', formatFillType(ctx.main)), `${breedPlanNum(w.mainPerMonth)} l`) : '',
        w.young ? kpi(t('breedPlanYoungPerYear'), breedPlanNum(w.youngPerMonth * 12)) : ''
    ].join('');
    const open = String(getSetting('breedPlanMoneyOpen')) === 'true';
    return `<div class="breed-plan-kpis">${kpis}</div>
        <details class="breed-plan-fold" data-setting="breedPlanMoneyOpen"${open ? ' open' : ''}>
            <summary>${t('breedPlanMoneyFold')}</summary>
            <div class="breed-plan-money">
                <div><h5>${t('breedPlanIncome')}</h5><ul>${income}</ul><p class="breed-plan-sum"><span>${t('breedPlanTotal')}</span><b>${breedPlanMoney(w.income)}</b></p></div>
                <div><h5>${t('breedPlanCosts')}</h5><ul>${costs}</ul><p class="breed-plan-sum"><span>${t('breedPlanTotal')}</span><b>${breedPlanMoney(w.costs)}</b></p></div>
            </div>
        </details>`;
}

// A window's goal figure (money, litres of the product or young) for the
// plan's heads over a number of months.
function breedPlanGoalAmount(w, st, months) {
    return breedPlanScore(w, st.purpose, st.goal) * months * st.heads;
}

function breedPlanGoalText(ctx, st, v) {
    if (st.goal === 'product' && st.purpose === 'product') return `${breedPlanNum(v)} l`;
    if (st.goal === 'product' && st.purpose === 'breeding') return t('breedPlanYoungN').replace('{n}', breedPlanNum(v));
    return breedPlanMoney(v);
}

const breedPlanSigned = (ctx, st, v) => (v >= 0 ? '+' : '−') + breedPlanGoalText(ctx, st, Math.abs(v));

// What can go wrong with the plan, said at the top.
function breedPlanWarnings(ctx, st, w) {
    const notes = [];
    if (ctx.places && st.heads > ctx.places) notes.push(t('breedPlanOverPlaces').replace('{n}', ctx.places));
    if (!ctx.fullProductivity && ctx.main && !(ctx.productivity > 0)) notes.push(t('breedPlanZeroProductivity').replace('{product}', formatFillType(ctx.main)));
    if (w && ctx.rules.source === 'eas' && w.young && !ctx.rules.capByPlaces) notes.push(t('breedPlanEasCrowd'));
    if (ctx.health !== null && ctx.health < ctx.rules.minHealth && st.purpose === 'breeding') notes.push(t('breedPlanSrcHealth').replace('{pct}', Math.round(ctx.rules.minHealth)));
    return notes;
}

// The game sells this breed above what it costs at some age: said in the
// verdict, with a switch to count the sale at most at the buy price.
function breedPlanFlipHtml(ctx) {
    const f = ctx.priceFlip;
    if (!f) return '';
    return `<div class="breed-plan-flip">
            <p><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> ${escapeHtml(t('breedPlanFlip')
                .replace('{breed}', formatAnimalName(ctx.subType)).replace('{age}', f.age)
                .replace('{buy}', breedPlanMoney(f.buy)).replace('{sell}', breedPlanMoney(f.sell)))}</p>
            <label class="breed-plan-cap"><input type="checkbox" class="breed-plan-cap-sell" ${ctx.animalPrices && ctx.animalPrices.capped ? 'checked' : ''}> ${t('breedPlanCapSell')}</label>
        </div>`;
}

// The verdict, first thing in the result: what the plan earns over its whole
// cycle (buy to sell, all its heads), and the best window over the same months
// — a shorter cycle earns less once but turns over more often.
function breedPlanVerdictHtml(ctx, st, w, opt) {
    if (!w) return `<div class="breed-plan-verdict is-loss"><p>${t('breedPlanNoWindow')}</p></div>`;
    const best = opt.best;
    const isBest = !!best && best.buyAge === w.buyAge && best.sellAge === w.sellAge;
    const mine = breedPlanGoalAmount(w, st, w.months);
    const theirs = best ? breedPlanGoalAmount(best, st, w.months) : mine;
    const close = !best || isBest || (theirs > 0 ? mine >= theirs * 0.9 : mine >= theirs);
    const tone = w.profit < 0 ? 'is-loss' : (close ? 'is-good' : 'is-meh');
    const icon = w.profit < 0 ? 'fa-circle-exclamation' : (close ? 'fa-circle-check' : 'fa-circle-info');
    const total = w.profit * st.heads;
    const sub = t('breedPlanVerdictSub').replace('{buy}', w.buyAge).replace('{sell}', w.sellAge)
        .replace('{heads}', st.heads.toLocaleString(FIN_LOCALE())).replace('{months}', w.months);
    const goalName = st.purpose === 'fattening' ? '' : t('breedPlanGoal_' + st.goal + '_' + st.purpose).replace('{product}', ctx.main ? formatFillType(ctx.main) : '');
    // With "most product / young" as the goal, that amount is said too.
    const goalLine = st.goal === 'product' && st.purpose !== 'fattening'
        ? `<span class="breed-plan-verdict-sub">${escapeHtml(goalName)}: <b>${breedPlanGoalText(ctx, st, mine)}</b></span>` : '';
    let bestHtml = '';
    if (best && isBest) {
        bestHtml = `<span class="badge breed-plan-best-badge"><i class="fa-solid fa-trophy" aria-hidden="true"></i> ${t('breedPlanIsBest')}</span>
            ${goalName ? `<span class="breed-plan-verdict-sub">${t('breedPlanVerdictBy').replace('{goal}', escapeHtml(goalName))}</span>` : ''}`;
    } else if (best) {
        const cycles = w.months / best.months;
        bestHtml = `<span class="breed-plan-verdict-label">${t('breedPlanVerdictBest').replace('{buy}', best.buyAge).replace('{sell}', best.sellAge)}${goalName ? ` · ${escapeHtml(goalName)}` : ''}</span>
            <span class="breed-plan-verdict-best">${t('breedPlanVerdictSameTime').replace('{months}', w.months)
                .replace('{cycles}', cycles.toLocaleString(FIN_LOCALE(), { maximumFractionDigits: 1 }))}
                <b>≈ ${breedPlanGoalText(ctx, st, theirs)}</b> <span class="breed-plan-verdict-diff">(${breedPlanSigned(ctx, st, theirs - mine)})</span></span>
            <button type="button" class="btn btn--secondary breed-plan-best-btn">${escapeHtml(t('breedPlanSetBest').replace('{buy}', best.buyAge).replace('{sell}', best.sellAge))}</button>`;
    }
    const warnings = breedPlanWarnings(ctx, st, w);
    return `<div class="breed-plan-verdict ${tone}">
            <div class="breed-plan-verdict-main">
                <span class="breed-plan-verdict-label"><i class="fa-solid ${icon}" aria-hidden="true"></i> ${t(total < 0 ? 'breedPlanVerdictLose' : 'breedPlanVerdictEarn')}</span>
                <b class="breed-plan-verdict-value">${breedPlanMoney(Math.abs(total))}</b>
                <span class="breed-plan-verdict-sub">${sub}</span>
                ${st.heads > 1 ? `<span class="breed-plan-verdict-sub">${t('breedPlanVerdictPerHead').replace('{money}', breedPlanMoney(w.profit))}</span>` : ''}
                ${goalLine}
            </div>
            ${bestHtml ? `<div class="breed-plan-verdict-side">${bestHtml}</div>` : ''}
            ${breedPlanFlipHtml(ctx)}
            ${warnings.length ? `<ul class="breed-plan-verdict-warn">${warnings.map(n => `<li><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> ${escapeHtml(n)}</li>`).join('')}</ul>` : ''}
        </div>`;
}

// Other good windows: what one cycle earns, and the difference to your plan
// over your plan's months.
function breedPlanAltHtml(ctx, alternatives, st, w) {
    if (!alternatives.length) return '';
    const mine = w ? breedPlanGoalAmount(w, st, w.months) : null;
    const items = alternatives.map(a => {
        const cycle = st.goal === 'profit' || st.purpose === 'fattening' ? breedPlanMoney(a.profit * st.heads) : breedPlanGoalText(ctx, st, breedPlanGoalAmount(a, st, a.months));
        const diff = mine !== null ? breedPlanGoalAmount(a, st, w.months) - mine : null;
        return `<button type="button" class="breed-plan-alt" data-buy="${a.buyAge}" data-sell="${a.sellAge}">
            <span>${escapeHtml(t('breedPlanAltWindow').replace('{buy}', a.buyAge).replace('{sell}', a.sellAge))}</span>
            <b>${cycle}</b>${diff !== null ? `<small title="${escapeHtml(t('breedPlanAltDiffHint').replace('{months}', w.months))}">${escapeHtml(t('breedPlanAltDiff')).replace('{diff}', breedPlanSigned(ctx, st, diff))}</small>` : ''}</button>`;
    }).join('');
    return `<div class="breed-plan-alts"><h5>${t('breedPlanAlternatives')}</h5><div class="breed-plan-alt-row">${items}</div></div>`;
}

// The herd: heads × the window, over a year, and what it means for the barn.
function breedPlanHerdHtml(ctx, st, w) {
    if (!w) return '';
    const year = v => v / w.months * FEED_PERIODS_PER_YEAR * st.heads;
    const lines = [
        [t('breedPlanHerdProfit'), breedPlanMoney(year(w.profit))],
        [t('breedPlanHerdFeed'), `${breedPlanNum(year(w.feedL))} l`]
    ];
    if (ctx.main) lines.push([formatFillType(ctx.main), `${breedPlanNum(year(w.product[ctx.main] || 0))} l`]);
    lines.push([t('breedPlanHerdBuys'), breedPlanNum(st.heads / w.months * FEED_PERIODS_PER_YEAR)]);
    return `<div class="breed-plan-herd">
        <h5>${t('breedPlanHerdTitle').replace('{n}', st.heads.toLocaleString(FIN_LOCALE()))}</h5>
        <dl>${lines.map(([k, v]) => `<div><dt>${escapeHtml(k)}</dt><dd>${v}</dd></div>`).join('')}</dl>
    </div>`;
}

// Fattening in batches: the herd split into groups bought one after another,
// so the barn stays full and animals go out every few months, not all at once.
// The money per place doesn't change; this is the schedule. null for one batch.
// -> { n, sizes, interval, events: [{ at, batch, buy, sell, cash }] } over span months.
function breedPlanBatches(st, w, span = BREED_PLAN_BATCH_SPAN) {
    if (!w || st.purpose !== 'fattening') return null;
    const n = Math.max(1, Math.min(st.batches || 1, BREED_PLAN_MAX_BATCHES, w.months, st.heads));
    if (n < 2) return null;
    const sizes = Array.from({ length: n }, (_, k) => Math.floor(st.heads / n) + (k < st.heads % n ? 1 : 0));
    const events = [];
    for (let k = 0; k < n; k++) {
        const start = Math.round(k * w.months / n);
        for (let at = start; at < span; at += w.months) {
            // The first purchase fills the batch's places; after it, every
            // exchange sells the grown batch and buys the next one.
            const sell = at > start ? sizes[k] : 0;
            events.push({ at, batch: k + 1, buy: sizes[k], sell, cash: sell * w.sell - sizes[k] * w.buy });
        }
    }
    events.sort((a, b) => a.at - b.at || a.batch - b.batch);
    // The money so far after each exchange, and the first one that leaves it
    // above zero after the purchases (-1 when the span never gets there).
    let balance = 0, turn = -1;
    events.forEach((e, i) => {
        const before = balance;
        e.balance = balance += e.cash;
        if (turn < 0 && before < 0 && balance >= 0) turn = i;
    });
    return { n, sizes, interval: w.months / n, events, turn };
}

function breedPlanBatchesHtml(ctx, st, w) {
    const b = breedPlanBatches(st, w);
    if (!b) return '';
    const monthIdx = ctx.farm && ALL_MONTHS.indexOf(ctx.farm.month);
    const when = at => {
        const rel = at === 0 ? t('breedPlanBatchNow') : t('breedPlanBatchIn').replace('{n}', at);
        return monthIdx >= 0 ? `${timelineMonthName(ALL_MONTHS[(monthIdx + at) % 12])} · ${rel}` : rel;
    };
    const heads = n => n.toLocaleString(FIN_LOCALE());
    const rows = b.events.map((e, i) => {
        const buy = t('breedPlanBatchBuy').replace('{n}', heads(e.buy)).replace('{age}', w.buyAge);
        const what = e.sell ? t('breedPlanBatchSell').replace('{n}', heads(e.sell)).replace('{age}', w.sellAge) + ', ' + buy.charAt(0).toLowerCase() + buy.slice(1) : buy;
        const turn = i === b.turn;
        return `<li${turn ? ` class="is-turn" title="${escapeHtml(t('breedPlanBatchTurn'))}"` : ''}><span>${escapeHtml(when(e.at))}<small>${escapeHtml(t('breedPlanBatchN').replace('{n}', e.batch))} · ${escapeHtml(what)}</small></span><b class="${e.cash < 0 ? 'is-negative' : ''}">${breedPlanMoney(e.cash)}</b><b class="breed-plan-balance ${e.balance < 0 ? 'is-negative' : ''}">${turn ? '<i class="fa-solid fa-arrow-trend-up" aria-hidden="true"></i> ' : ''}${breedPlanMoney(e.balance)}</b></li>`;
    }).join('');
    const head = `<li class="breed-plan-batches-head" aria-hidden="true"><span>${t('breedPlanBatchWhen')}</span><span>${t('breedPlanBatchCash')}</span><span>${t('breedPlanBatchBalance')}</span></li>`;
    const sizes = [...new Set(b.sizes)].map(heads).join('–');
    const every = breedPlanNum(Math.round(b.interval * 10) / 10);
    return `<div class="breed-plan-batches">
        <h5>${t('breedPlanBatchesTitle').replace('{n}', b.n)}</h5>
        <p class="breed-plan-batches-note">${escapeHtml(t('breedPlanBatchesNote').replace('{size}', sizes).replace('{months}', every))}</p>
        <ul>${head}${rows}</ul>
    </div>`;
}

// Where every number comes from, so the result can be trusted or questioned.
function breedPlanSourcesHtml(ctx) {
    const notes = [];
    const r = ctx.rules;
    if (ctx.live) notes.push(t('breedPlanSrcLive') + (ctx.animalPrices && ctx.animalPrices.live && Math.abs(ctx.animalPrices.factor - 1) > 0.005
        ? ' ' + t('breedPlanSrcLiveFactor').replace('{pct}', Math.round(ctx.animalPrices.factor * 100)) : ''));
    if (r.measured) notes.push(t('breedPlanSrcMeasured').replace('{births}', r.measured.births).replace('{n}', breedPlanNum(r.perMother)));
    else if (r.liveOffspring) notes.push(t('breedPlanSrcLiveEas').replace('{n}', breedPlanNum(r.perMother)));
    else if (r.source === 'eas') notes.push(t('breedPlanSrcEas').replace('{n}', breedPlanNum(r.perMother)));
    else notes.push(t('breedPlanSrcBase'));
    if (r.needsInsemination) notes.push(ctx.hasMale ? t('breedPlanSrcMale') : t('breedPlanSrcInsemination').replace('{cost}', breedPlanMoney(r.inseminationCost || 0)));
    if (ctx.animalPrices && ctx.animalPrices.borrowed) notes.push(t('breedPlanSrcBorrowed').replace('{breed}', formatAnimalName(ctx.animalPrices.borrowed)));
    if (Object.keys(ctx.prices).some(ft => ctx.prices[ft].estimate)) notes.push(t('breedPlanSrcNoMarket'));
    else if (ctx.main && ctx.prices[ctx.main] && ctx.prices[ctx.main].bestMonth) notes.push(t('breedPlanSrcMarket')
        .replace('{product}', formatFillType(ctx.main)).replace('{month}', translateMonth(ctx.prices[ctx.main].bestMonth))
        .replace('{price}', breedPlanMoney(ctx.prices[ctx.main].best * 1000)));
    if (!ctx.feedCost || ctx.feedCost.unknown) notes.push(t('breedPlanSrcFeedUnknown'));
    if (ctx.fullProductivity) notes.push(t('breedPlanSrcFullProductivity').replace('{pct}', Math.round(ctx.barnProductivity * 100)));
    else notes.push(t('breedPlanSrcProductivity').replace('{pct}', Math.round(ctx.productivity * 100))
        + (!ctx.barn || ctx.barn.productivity === null ? ' ' + t('breedPlanEstimate') : ''));
    if (ctx.upkeepPerPlace === null) notes.push(t('breedPlanSrcNoUpkeep'));
    if (afcActive(ctx.farm)) notes.push(t('breedPlanSrcAfc').replace('{x}', feedConsumptionScale(ctx.farm).toLocaleString(FIN_LOCALE(), { maximumFractionDigits: 2 })));
    if (ctx.health !== null && ctx.health < r.minHealth) notes.push(t('breedPlanSrcHealth').replace('{pct}', Math.round(r.minHealth)));
    return `<ul class="breed-norms-notes breed-plan-sources">${notes.map(n => `<li>${escapeHtml(n)}</li>`).join('')}</ul>`;
}

// AnimalFoodCalculator in the save: its curves can be edited from here (afc-editor.js).
function breedPlanAfcEditHtml(farm) {
    return typeof afcEdAvailable === 'function' && afcEdAvailable(farm)
        ? `<button type="button" class="btn btn--accent breed-plan-afc-edit"><i class="fa-solid fa-sliders" aria-hidden="true"></i> ${escapeHtml(t('breedPlanEditAfc'))}</button>` : '';
}

// Everything under the breed picker that changes with the planner's state.
function breedPlanBodyHtml(farm) {
    const st = breedPlanState;
    const purposes = breedPlanPurposes(st.subType);
    if (!purposes.length) return `<p class="hub-panel-note">${t('breedPlanNoPurpose')}</p>`;
    if (!purposes.includes(st.purpose)) { st.purpose = purposes[0]; breedPlanPickBest(farm, st); }
    const ctx = breedPlanStateContext(farm, st);
    const opt = breedPlanOptimize(ctx, st.purpose, st.goal);
    if (st.buyAge === null || st.sellAge === null) { st.buyAge = opt.best ? opt.best.buyAge : 0; st.sellAge = opt.best ? opt.best.sellAge : 12; }
    const productName = ctx.main ? formatFillType(ctx.main) : '';
    const purposeTiles = purposes.map(p => `<button type="button" class="feed-ration-tile breed-plan-purpose ${p === st.purpose ? 'feed-ration-tile--active' : ''}" data-purpose="${p}" aria-pressed="${p === st.purpose}">
            <i class="fa-solid ${BREED_PLAN_PURPOSE_ICONS[p]}" aria-hidden="true"></i>
            <span class="breed-plan-purpose-name">${escapeHtml(t('breedPlanPurpose_' + p).replace('{product}', productName))}</span>
            <small>${escapeHtml(t('breedPlanPurposeHint_' + p))}</small></button>`).join('');
    const goals = st.purpose === 'fattening' ? '' : `<div class="breed-plan-goal" role="group" aria-label="${escapeHtml(t('breedPlanGoal'))}">
            <span>${t('breedPlanGoal')}</span>
            ${BREED_PLAN_GOALS.map(g => `<button type="button" class="breed-plan-goal-btn ${g === st.goal ? 'is-active' : ''}" data-goal="${g}" aria-pressed="${g === st.goal}">${escapeHtml(t('breedPlanGoal_' + g + '_' + st.purpose).replace('{product}', productName))}</button>`).join('')}
            <p class="breed-plan-goal-note">${breedPlanGoalNoteHtml(ctx, st)}</p>
        </div>`;
    const { own, fresh } = breedPlanBarnOptions(farm, st.subType);
    const live = typeof liveAnimals === 'function' ? liveAnimals(farm) : null;
    const barnOpt = b => {
        const places = breedPlanBarnPlaces(b, live).places;
        return `<option value="${escapeHtml(b.key)}" ${ctx.barn && b.key === ctx.barn.key ? 'selected' : ''}>${escapeHtml(b.name)}${places ? ` (${places})` : ''}</option>`;
    };
    const barnSelect = `<select class="breed-plan-barn">${own.length ? `<optgroup label="${escapeHtml(t('breedPlanOwnBarns'))}">${own.map(barnOpt).join('')}</optgroup>` : ''}${fresh.length ? `<optgroup label="${escapeHtml(t('breedPlanNewBarns'))}">${fresh.map(barnOpt).join('')}</optgroup>` : ''}</select>`;
    const buyOpts = breedPlanBuyAges(ctx).map(a => `<option value="${a}" ${a === st.buyAge ? 'selected' : ''}>${a}</option>`).join('');
    const saved = breedPlanSaved(farm, st.subType, ctx.barn ? ctx.barn.barnId : null);
    const actions = `<div class="breed-plan-actions">
        <button type="button" class="btn btn--primary breed-plan-save">${saved ? t('breedPlanUpdate') : t('breedPlanSave')}</button>
        ${saved ? `<button type="button" class="btn btn--secondary breed-plan-remove">${t('breedPlanRemove')}</button>` : ''}
        ${ctx.barn && ctx.barn.barnId != null && !ctx.barn.empty ? `<button type="button" class="btn btn--secondary breed-plan-feed" data-barn="${escapeHtml(String(ctx.barn.barnId))}"><i class="fa-solid fa-wheat-awn" aria-hidden="true"></i> ${t('breedPlanFeedLink')}</button>` : ''}
        ${breedPlanAfcEditHtml(farm)}
        <span class="breed-plan-actions-note">${saved ? t('breedPlanSavedNote') : t('breedPlanSaveNote')}</span>
    </div>`;
    return `<h4 class="breed-plan-question">${t('breedPlanPurposeQuestion')}</h4>
        <div class="breed-plan-purposes">${purposeTiles}</div>
        ${goals}
        <div class="breed-norms-controls breed-plan-controls">
            <label class="settings-field"><span>${t('breedPlanBarn')}</span>${barnSelect}</label>
            <label class="settings-field"><span>${t('breedPlanHeads')}</span><input type="number" class="breed-plan-heads" min="1" max="100000" step="1" value="${st.heads}"></label>
            <label class="settings-field"><span>${t('breedPlanBuyAge')}</span><select class="breed-plan-buy">${buyOpts}</select></label>
            <label class="settings-field"><span>${t('breedPlanSellAge')}</span><input type="number" class="breed-plan-sell" min="${st.buyAge + 1}" max="${opt.maxAge}" step="1" value="${st.sellAge}"></label>
            ${st.purpose === 'fattening' ? `<label class="settings-field"><span>${t('breedPlanMinHold')}</span><input type="number" class="breed-plan-min-hold" min="0" max="${opt.maxAge}" step="1" value="${st.minHold || 0}" title="${escapeHtml(t('breedPlanMinHoldHint'))}"></label>` : ''}
            ${st.purpose === 'fattening' ? `<label class="settings-field"><span>${t('breedPlanBatches')}</span><select class="breed-plan-batches-select">${Array.from({ length: BREED_PLAN_MAX_BATCHES }, (_, i) => i + 1).map(n => `<option value="${n}" ${n === (st.batches || 1) ? 'selected' : ''}>${n}</option>`).join('')}</select></label>` : ''}
        </div>
        <label class="breed-plan-cap breed-plan-full-prod">
            <input type="checkbox" class="breed-plan-full-prod-check" ${ctx.fullProductivity ? 'checked' : ''}>
            <span>${t('breedPlanFullProductivity')}</span>
            <small>${escapeHtml(t('breedPlanFullProductivityHint').replace('{pct}', Math.round(ctx.barnProductivity * 100)))}</small>
        </label>
        <div class="breed-plan-live">${breedPlanLiveHtml(ctx, st, opt)}</div>
        ${actions}`;
}

// The part redrawn on every drag step: the verdict, the chart with the other
// good windows, the details, and where the numbers come from (folded).
function breedPlanLiveHtml(ctx, st, opt) {
    const w = breedPlanEvaluate(ctx, st.buyAge, st.sellAge);
    const open = String(getSetting('breedPlanSourcesOpen')) === 'true';
    return `${breedPlanVerdictHtml(ctx, st, w, opt)}
        <div class="breed-plan-grid">
            <div class="breed-plan-chart-col">${breedPlanChartHtml(ctx, st, opt.best, opt.maxAge)}${breedPlanAltHtml(ctx, opt.alternatives, st, w)}</div>
            <div class="breed-plan-result">${breedPlanCardsHtml(ctx, st, w)}${breedPlanHerdHtml(ctx, st, w)}</div>
        </div>
        ${breedPlanBatchesHtml(ctx, st, w)}
        <details class="breed-plan-fold" data-setting="breedPlanSourcesOpen"${open ? ' open' : ''}>
            <summary>${t('breedPlanSourcesFold')}</summary>
            ${breedPlanSourcesHtml(ctx)}
        </details>`;
}

// Under the goal buttons: what the other goal costs or gives, a year for the
// plan's heads, so the choice says what it changes.
function breedPlanGoalNoteHtml(ctx, st) {
    if (st.purpose === 'fattening') return '';
    const profit = breedPlanOptimize(ctx, st.purpose, 'profit').best;
    const most = breedPlanOptimize(ctx, st.purpose, 'product').best;
    if (!profit || !most) return '';
    if (profit.buyAge === most.buyAge && profit.sellAge === most.sellAge) return t('breedPlanGoalSame');
    const lost = (profit.perMonth - most.perMonth) * FEED_PERIODS_PER_YEAR * st.heads;
    return t('breedPlanGoalTrade_' + st.purpose)
        .replace('{mbuy}', most.buyAge).replace('{msell}', most.sellAge)
        .replace('{money}', breedPlanMoney(Math.max(0, lost)))
        .replace('{pbuy}', profit.buyAge).replace('{psell}', profit.sellAge);
}

// The age under a point of the chart (clientX), in whole months.
function breedPlanAgeAt(svg, clientX) {
    const r = svg.getBoundingClientRect();
    const maxAge = parseFloat(svg.dataset.maxAge) || 0;
    if (!r.width || !maxAge) return null;
    const vx = (clientX - r.left) / r.width * BREED_PLAN_W;
    return Math.round(Math.max(0, Math.min(1, (vx - BREED_PLAN_P) / (BREED_PLAN_W - 2 * BREED_PLAN_P))) * maxAge);
}

// Sets one handle; the buy handle only stops on the ages the dealer sells.
function breedPlanSetAge(ctx, st, which, age, maxAge) {
    if (which === 'buy') {
        const ages = breedPlanBuyAges(ctx).filter(a => a < st.sellAge);
        if (!ages.length) return false;
        const near = ages.reduce((b, a) => Math.abs(a - age) < Math.abs(b - age) ? a : b, ages[0]);
        if (near === st.buyAge) return false;
        st.buyAge = near;
        return true;
    }
    const v = Math.max(st.buyAge + 1, Math.min(maxAge, Math.round(age)));
    if (v === st.sellAge) return false;
    st.sellAge = v;
    return true;
}

function breedPlanSave(farm) {
    const st = breedPlanState;
    const ctx = breedPlanStateContext(farm, st);
    const barnId = ctx.barn ? ctx.barn.barnId : null;
    if (!Array.isArray(farm.breedingPlans)) farm.breedingPlans = [];
    const plan = {
        id: (breedPlanSaved(farm, st.subType, barnId) || {}).id || String(Date.now()),
        subType: st.subType, purpose: st.purpose, goal: st.goal, buyAge: st.buyAge, sellAge: st.sellAge, heads: st.heads,
        batches: st.purpose === 'fattening' && st.batches > 1 ? st.batches : 1,
        minHold: st.purpose === 'fattening' && st.minHold > 0 ? st.minHold : 0,
        barnId, barnFile: ctx.barn && ctx.barn.isNew ? ctx.barn.placeable.filename : null
    };
    farm.breedingPlans = farm.breedingPlans.filter(p => p.id !== plan.id).concat(plan);
    saveFarmData(farm);
    return plan;
}

function breedPlanRemove(farm) {
    const st = breedPlanState;
    const ctx = breedPlanStateContext(farm, st);
    const saved = breedPlanSaved(farm, st.subType, ctx.barn ? ctx.barn.barnId : null);
    if (!saved) return;
    farm.breedingPlans = farm.breedingPlans.filter(p => p.id !== saved.id);
    saveFarmData(farm);
}

// A herd in a barn with a saved plan: months to the sell age (< 0 = late), or null.
function breedPlanForCluster(farm, barnId, c) {
    const p = breedPlanSaved(farm, c.subType, barnId);
    if (!p) return null;
    return { plan: p, months: p.sellAge - Math.round(c.age) };
}

// The herd card's line in the Barn tab: when the plan says to sell.
function breedPlanClusterHtml(farm, barnId, c) {
    const r = breedPlanForCluster(farm, barnId, c);
    if (!r) return '';
    const cls = r.months < 0 ? 'is-late' : r.months <= 2 ? 'is-soon' : '';
    const text = r.months < 0 ? t('breedPlanHerdLate').replace('{age}', r.plan.sellAge).replace('{n}', -r.months)
        : r.months === 0 ? t('breedPlanHerdNow').replace('{age}', r.plan.sellAge)
        : t('breedPlanHerdIn').replace('{age}', r.plan.sellAge).replace('{n}', r.months);
    return `<button type="button" class="herd-plan-badge ${cls}" data-subtype="${escapeHtml(c.subType)}" data-barn="${escapeHtml(String(barnId))}"><i class="fa-solid fa-calendar-check" aria-hidden="true"></i> ${escapeHtml(text)}</button>`;
}

// Herds on the farm whose plan says sell within 2 months, or later than planned.
function breedPlanDueCount(farm) {
    let n = 0;
    ((farm && farm.animalBuildings) || []).forEach(b => (b.clusters || []).forEach(c => {
        const r = breedPlanForCluster(farm, b.id, c);
        if (r && r.months <= 2) n++;
    }));
    return n;
}

// Opens the planner on a breed in a barn (e.g. from a herd card).
function openBreedPlan(subType, barnId) {
    const farm = getCurrentFarm();
    if (subType && ANIMAL_NEEDS_DATA[subType]) {
        breedPlanState = breedPlanDefaults(farm, subType);
        // A plan for a barn not built yet has no barn id, only the barn's file.
        const saved = breedPlanSaved(farm, subType, barnId != null ? barnId : null);
        if (saved) Object.assign(breedPlanState, { barn: saved.barnId != null ? 'barn:' + saved.barnId : 'new:' + saved.barnFile,
            purpose: saved.purpose, goal: saved.goal, buyAge: saved.buyAge, sellAge: saved.sellAge, heads: saved.heads, batches: saved.batches || 1, minHold: saved.minHold || 0 });
        else if (barnId != null) { breedPlanState.barn = 'barn:' + barnId; breedPlanPickBest(farm, breedPlanState); }
        breedNormsState = breedNormsDefaults(farm, subType);
    }
    showPlannerView('breednorms');
}

// Wires the planner part of the tab.
function wireBreedPlan(root, farm) {
    const body = root.querySelector('.breed-plan-body');
    if (!body) return;
    const redrawAll = () => { body.innerHTML = breedPlanBodyHtml(farm); };
    const redrawLive = () => {
        const st = breedPlanState;
        const ctx = breedPlanStateContext(farm, st);
        const opt = breedPlanOptimize(ctx, st.purpose, st.goal);
        body.querySelector('.breed-plan-live').innerHTML = breedPlanLiveHtml(ctx, st, opt);
        const buy = body.querySelector('.breed-plan-buy');
        if (buy) buy.value = st.buyAge;
        const sell = body.querySelector('.breed-plan-sell');
        if (sell && document.activeElement !== sell) { sell.value = st.sellAge; sell.min = st.buyAge + 1; }
    };
    body.addEventListener('click', e => {
        const st = breedPlanState;
        const purpose = e.target.closest('.breed-plan-purpose');
        if (purpose) { st.purpose = purpose.dataset.purpose; if (st.purpose === 'fattening') st.goal = 'profit'; breedPlanPickBest(farm, st); redrawAll(); return; }
        const goal = e.target.closest('.breed-plan-goal-btn');
        if (goal) { st.goal = goal.dataset.goal; breedPlanPickBest(farm, st); redrawAll(); return; }
        if (e.target.closest('.breed-plan-best-btn')) { breedPlanPickBest(farm, st); redrawLive(); return; }
        const alt = e.target.closest('.breed-plan-alt');
        if (alt) { st.buyAge = +alt.dataset.buy; st.sellAge = +alt.dataset.sell; redrawLive(); return; }
        if (e.target.closest('.breed-plan-save')) { breedPlanSave(farm); redrawAll(); return; }
        if (e.target.closest('.breed-plan-remove')) { breedPlanRemove(farm); redrawAll(); return; }
        const feed = e.target.closest('.breed-plan-feed');
        if (feed) { livestockLastBarn = feed.dataset.barn; openLivestockTab('feed'); return; }
        if (e.target.closest('.breed-plan-afc-edit')) afcEdOpenFromPlanner(farm, st.subType);
    });
    body.addEventListener('change', e => {
        const st = breedPlanState;
        if (e.target.matches('.breed-plan-barn')) {
            st.barn = e.target.value;
            const ctx = breedPlanStateContext(farm, st);
            const saved = breedPlanSaved(farm, st.subType, ctx.barn ? ctx.barn.barnId : null);
            if (saved) Object.assign(st, { purpose: saved.purpose, goal: saved.goal, buyAge: saved.buyAge, sellAge: saved.sellAge, heads: saved.heads, batches: saved.batches || 1, minHold: saved.minHold || 0 });
            else breedPlanPickBest(farm, st);
            redrawAll();
        } else if (e.target.matches('.breed-plan-cap-sell')) {
            setSetting('breedPlanCapSell', e.target.checked);
            breedPlanPickBest(farm, st);
            redrawAll();
        } else if (e.target.matches('.breed-plan-full-prod-check')) {
            setSetting('breedPlanFullProductivity', e.target.checked);
            breedPlanPickBest(farm, st);
            redrawAll();
        } else if (e.target.matches('.breed-plan-min-hold')) {
            const v = parseInt(e.target.value, 10);
            st.minHold = isNaN(v) ? 0 : Math.max(0, Math.min(BREED_PLAN_MAX_MONTHS, v));
            breedPlanPickBest(farm, st);
            redrawAll();
        } else if (e.target.matches('.breed-plan-batches-select')) {
            st.batches = parseInt(e.target.value, 10) || 1;
            redrawLive();
        } else if (e.target.matches('.breed-plan-buy')) {
            st.buyAge = parseInt(e.target.value, 10) || 0;
            if (st.sellAge <= st.buyAge) st.sellAge = st.buyAge + 1;
            redrawLive();
        }
    });
    body.addEventListener('input', e => {
        const st = breedPlanState;
        const v = parseInt(e.target.value, 10);
        if (isNaN(v)) return;
        if (e.target.matches('.breed-plan-heads')) {
            st.heads = Math.min(100000, Math.max(1, v));
            redrawLive();
            const note = body.querySelector('.breed-plan-goal-note');
            if (note) note.innerHTML = breedPlanGoalNoteHtml(breedPlanStateContext(farm, st), st);
        }
        else if (e.target.matches('.breed-plan-sell')) {
            const svg = body.querySelector('.breed-plan-svg');
            const max = svg ? parseFloat(svg.dataset.maxAge) : BREED_PLAN_MAX_MONTHS;
            if (v > st.buyAge && v <= max) { st.sellAge = v; redrawLive(); }
        }
    });
    // Folded parts (money, sources) stay as the player left them. toggle doesn't bubble.
    body.addEventListener('toggle', e => {
        const d = e.target;
        if (d && d.matches && d.matches('details.breed-plan-fold') && d.dataset.setting) setSetting(d.dataset.setting, d.open);
    }, true);
    // Drag the handle nearest to the pointer; the chart is drawn again on every move.
    body.addEventListener('pointerdown', e => {
        const svg = e.target.closest('.breed-plan-svg');
        if (!svg) return;
        e.preventDefault();
        const st = breedPlanState;
        const ctx = breedPlanStateContext(farm, st);
        const maxAge = parseFloat(svg.dataset.maxAge) || 0;
        const age0 = breedPlanAgeAt(svg, e.clientX);
        if (age0 === null) return;
        const which = Math.abs(age0 - st.buyAge) < Math.abs(age0 - st.sellAge) ? 'buy' : 'sell';
        const move = ev => {
            const s = body.querySelector('.breed-plan-svg');
            const age = s ? breedPlanAgeAt(s, ev.clientX) : null;
            if (age !== null && breedPlanSetAge(ctx, st, which, age, maxAge)) redrawLive();
        };
        move(e);
        const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
    });
}
