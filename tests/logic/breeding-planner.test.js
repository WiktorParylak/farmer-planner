// Breeding planner: one animal followed month by month from buying to
// selling, the best ages for a purpose and a goal, saved plans in the feed
// demand and on the herds in the Barn tab.

test('breeding planner: a breed offers only the purposes its curves allow', () => {
    assert.deepStrictEqual(breedPlanPurposes('COW_HOLSTEIN'), ['product', 'fattening', 'breeding']);
    assert.ok(!breedPlanPurposes('PIG_LANDRACE').includes('product'), 'pigs give only manure');
    assert.ok(breedPlanPurposes('PIG_LANDRACE').includes('fattening'));
    assert.deepStrictEqual(breedPlanPurposes('HORSE_BAY'), [], 'horses have another economy');
});

test('breeding planner: one window adds up — income minus costs, per month and per head', async () => {
    const farm = await freshFarm();
    const ctx = breedPlanContext(farm, 'COW_HOLSTEIN', 'barn:dev-cowbarn');
    const w = breedPlanEvaluate(ctx, 6, 36);
    assert.ok(w, 'a result');
    assert.strictEqual(w.months, 30);
    const income = w.productValue + w.manureValue + w.youngValue + w.sell;
    const costs = w.buy + w.feedCost + w.upkeep + w.insemination;
    assert.ok(Math.abs(w.income - income) < 1e-6 && Math.abs(w.costs - costs) < 1e-6);
    assert.ok(Math.abs(w.perMonth - (income - costs) / 30) < 1e-6);
    // Buying at 6 months costs the curve's price at 6 plus the transport.
    const p = ctx.animalPrices;
    assert.ok(Math.abs(w.buy - interpolateNeedCurve(p.buyPrice, 6) - interpolateNeedCurve(p.transportPrice, 6)) < 1e-6);
    // Upkeep: the barn's daily cost × days a month / its places, every month.
    const pl = farm.animalBuildings.find(b => b.id === 'dev-cowbarn').placeable;
    assert.ok(Math.abs(w.upkeep - pl.dailyUpkeep * feedDaysPerPeriod(farm) / pl.maxNumAnimals * 30) < 1e-6);
    // The food is the shared model's, month by month.
    let food = 0;
    const life = breedPlanLife(ctx, 6);
    for (let i = 0; i < 30; i++) food += animalMonthNeed(farm, { subType: 'COW_HOLSTEIN', age: 6 + i, hadABirth: false }, 'food');
    assert.ok(food > 0 && life.steps[29].feedL >= food * 0.99, `${life.steps[29].feedL} vs ${food}`);
});

test('breeding planner: the buy age is one the dealer sells, the best is ahead of the rest', async () => {
    const farm = await freshFarm();
    const ctx = breedPlanContext(farm, 'COW_HOLSTEIN', 'barn:dev-cowbarn');
    const opt = breedPlanOptimize(ctx, 'product', 'profit');
    assert.ok(opt.best, 'a best window');
    assert.ok(ANIMAL_NEEDS_DATA.COW_HOLSTEIN.buyAges.includes(opt.best.buyAge), String(opt.best.buyAge));
    opt.alternatives.forEach(a => assert.ok(a.score <= opt.best.score));
    // Most milk can pick other ages than most money, never less milk a month.
    const milk = breedPlanOptimize(ctx, 'product', 'product').best;
    assert.ok(milk.mainPerMonth >= opt.best.mainPerMonth - 1e-9);
    // Fattening sells before any young.
    const fat = breedPlanOptimize(ctx, 'fattening', 'profit').best;
    if (fat) assert.strictEqual(fat.births, 0);
});

test('breeding planner: EAS young and insemination change the breeding result', async () => {
    const farm = await freshFarm();
    const saved = ANIMAL_MODS;
    try {
        ANIMAL_MODS = null;
        const base = breedPlanContext(farm, 'PIG_LANDRACE', 'barn:dev-pigbarn');
        const wBase = breedPlanEvaluate(base, 0, 36);
        assert.strictEqual(base.rules.perMother, 1);
        assert.ok(wBase.births > 0 && Math.abs(wBase.young - wBase.births) < 1e-9, 'one young a birth');
        assert.strictEqual(wBase.insemination, 0);
        const pig = parseEasSubTypeBody(`<reproduction><key numOfAnimals="10" probability="100"/></reproduction>
            <inseminationProbabilities tooOldAge="48" steps="4"><key monthSinceLastBirth="0" probability="0"/><key monthSinceLastBirth="1" probability="40"/><key monthSinceLastBirth="2" probability="80"/></inseminationProbabilities>`);
        ANIMAL_MODS = { eas: { lactation: {}, breeding: { PIG: { inseminationCost: 10, maxAge: 180, maxAgeDiePercentage: 5, subTypes: { default: pig } } } }, animalPackageXml: [] };
        const eas = breedPlanContext(farm, 'PIG_LANDRACE', 'barn:dev-pigbarn');
        const wEas = breedPlanEvaluate(eas, 0, 36);
        assert.strictEqual(eas.rules.source, 'eas');
        assert.ok(Math.abs(wEas.young - wEas.births * 10) < 1e-9, 'ten a litter');
        assert.ok(wEas.births <= wBase.births, 'the wait for insemination makes births no more often');
        assert.ok(wEas.insemination > 0, 'no boar in the barn: automatic insemination is paid');
        assert.ok(wEas.youngValue > wBase.youngValue);
    } finally { ANIMAL_MODS = saved; }
});

test('breeding planner: own feed costs come from the farm\'s feed fields, the rest from the market', async () => {
    const farm = await freshFarm();
    const costs = feedCategoryCosts(farm);
    assert.strictEqual(costs.STRAW.perLitre, 0, 'straw is a by-product');
    const bought = Object.keys(costs).filter(c => !costs[c].own && costs[c].perLitre !== null);
    assert.ok(bought.length, 'something is bought at the market price');
    bought.forEach(c => assert.ok(Math.abs(costs[c].perLitre - marketInputPrice(farm, getFarmMarket(farm), FEED_CATEGORY_BUY_FILLTYPE[c]) / 1000) < 1e-9, c));
    const ration = resolveRation('COW', getFeedPlan(farm), 'dev-cowbarn');
    const rc = feedRationCost(farm, ration, costs);
    const sum = rc.items.reduce((s, i) => s + (i.perLitre || 0) * i.share, 0);
    assert.ok(Math.abs(rc.perLitre - sum) < 1e-9);
    assert.ok(Math.abs(rc.items.reduce((s, i) => s + i.share, 0) - 1) < 1e-9, 'shares add up to the whole ration');
});

test('breeding planner: a plan for new animals counts in the feed, a plan on a herd does not count twice', async () => {
    const farm = await freshFarm();
    const plan = getFeedPlan(farm);
    const withPlans = buildFeedDemand(farm, plan);
    const without = buildFeedDemand({ ...farm, breedingPlans: [] }, plan);
    // The test farm: cows planned in their own barn (already counted), pigs for a new barn.
    assert.strictEqual(withPlans.bySpecies.COW.food, without.bySpecies.COW.food, 'the herd is counted once');
    const pigs = farm.breedingPlans.find(p => p.subType === 'PIG_LANDRACE');
    assert.ok(Math.abs(withPlans.bySpecies.PIG.food - without.bySpecies.PIG.food - breedingPlanYearNeed(farm, pigs, 'food')) < 1e-6);
    assert.strictEqual(withPlans.bySpecies.PIG.planned, pigs.heads);
    // A year of the plan: its heads spread over the ages it keeps them.
    let sum = 0;
    for (let a = pigs.buyAge; a < pigs.sellAge; a++) sum += animalMonthNeed(farm, { subType: 'PIG_LANDRACE', age: a }, 'food');
    assert.ok(Math.abs(breedingPlanYearNeed(farm, pigs, 'food') - sum / (pigs.sellAge - pigs.buyAge) * 12 * pigs.heads) < 1e-6);
});

test('breeding planner: the tab shows the planner with the breed norms under it, and saves a plan', async () => {
    await freshFarm();
    getCurrentFarm().breedingPlans = [];
    openBreedPlan('SHEEP_LANDRACE', 'dev-sheeppasture');
    assert.strictEqual(currentPlannerView, 'breednorms');
    const body = document.getElementById('hub-panel-body');
    assert.ok(body.querySelector('.breed-plan .breed-plan-svg'), 'the life chart');
    assert.ok(body.querySelector('.breed-plan-verdict .breed-plan-verdict-value'), 'the verdict');
    assert.ok(body.querySelector('.breed-norms-section .breed-norms-result'), 'the breed norms below');
    assert.strictEqual(body.querySelector('.breed-norms-breed').value, 'SHEEP_LANDRACE');
    // Dragging the sell line moves the sell age.
    const svg = body.querySelector('.breed-plan-svg');
    const r = svg.getBoundingClientRect();
    const before = breedPlanState.sellAge;
    svg.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: r.right - 2, clientY: r.top + 10 }));
    window.dispatchEvent(new PointerEvent('pointerup'));
    assert.ok(breedPlanState.sellAge > before || breedPlanState.sellAge === parseFloat(svg.dataset.maxAge), `${before} -> ${breedPlanState.sellAge}`);
    assert.strictEqual(+body.querySelector('.breed-plan-sell').value, breedPlanState.sellAge);
    body.querySelector('.breed-plan-save').click();
    const saved = getCurrentFarm().breedingPlans.find(p => p.subType === 'SHEEP_LANDRACE');
    assert.ok(saved, 'saved in the farm');
    assert.strictEqual(saved.barnId, 'dev-sheeppasture');
    assert.strictEqual(saved.sellAge, breedPlanState.sellAge);
    assert.ok(body.querySelector('.breed-plan-remove'), 'then it can be removed');
});

test('breeding planner: a herd with a plan shows when to sell in the Barn tab', async () => {
    const farm = await freshFarm();
    showPlannerView('livestock');
    openAnimalBuilding('dev-cowbarn');
    const badges = [...document.querySelectorAll('#hub-panel-body .herd-plan-badge')];
    assert.strictEqual(badges.length, 3, 'one per herd of the planned breed');
    // The oldest cows (40 m.) are 2 months from the plan's 42.
    assert.ok(badges.some(b => b.classList.contains('is-soon')));
    assert.strictEqual(breedPlanDueCount(farm), 1);
    badges[0].click();
    assert.strictEqual(currentPlannerView, 'breednorms');
    assert.strictEqual(breedPlanState.subType, 'COW_HOLSTEIN');
    assert.strictEqual(breedPlanState.sellAge, 42, 'the saved plan, not a new optimum');
});

test('breeding planner: the verdict says what the whole cycle earns and compares the best plan over the same months', async () => {
    const farm = await freshFarm();
    const ctx = breedPlanContext(farm, 'COW_HOLSTEIN', 'barn:dev-cowbarn');
    const st = { subType: 'COW_HOLSTEIN', purpose: 'product', goal: 'profit', heads: 4, barn: 'barn:dev-cowbarn' };
    const opt = breedPlanOptimize(ctx, st.purpose, st.goal);
    const box = document.createElement('div');
    // The best plan: its own badge, the money of the cycle for all heads.
    const best = breedPlanEvaluate(ctx, opt.best.buyAge, opt.best.sellAge);
    box.innerHTML = breedPlanVerdictHtml(ctx, st, best, opt);
    assert.ok(box.querySelector('.breed-plan-best-badge'));
    assert.ok(!box.querySelector('.breed-plan-best-btn'));
    assert.strictEqual(box.querySelector('.breed-plan-verdict-value').textContent, breedPlanMoney(Math.abs(best.profit * 4)));
    // A longer plan: the best one over the same months, with the difference.
    const w = breedPlanEvaluate(ctx, opt.best.buyAge, opt.best.sellAge + 30);
    box.innerHTML = breedPlanVerdictHtml(ctx, st, w, opt);
    assert.ok(box.querySelector('.breed-plan-best-btn'));
    const same = opt.best.perMonth * w.months * 4;
    assert.ok(box.querySelector('.breed-plan-verdict-best b').textContent.includes(breedPlanMoney(same)));
    assert.ok(box.querySelector('.breed-plan-verdict-diff').textContent.includes(breedPlanMoney(Math.abs(same - w.profit * 4))));
    // A loss says so.
    const loss = breedPlanEvaluate(ctx, opt.best.buyAge, opt.best.buyAge + 1);
    if (loss && loss.profit < 0) {
        box.innerHTML = breedPlanVerdictHtml(ctx, st, loss, opt);
        assert.ok(box.querySelector('.breed-plan-verdict.is-loss'));
        assert.ok(box.textContent.includes(t('breedPlanVerdictLose')));
    }
});

test('breeding planner: the goal says what the other goal costs a year', async () => {
    const farm = await freshFarm();
    const ctx = breedPlanContext(farm, 'COW_HOLSTEIN', 'barn:dev-cowbarn');
    const st = { purpose: 'product', goal: 'profit', heads: 10 };
    const p = breedPlanOptimize(ctx, 'product', 'profit').best;
    const m = breedPlanOptimize(ctx, 'product', 'product').best;
    const note = breedPlanGoalNoteHtml(ctx, st);
    if (p.buyAge === m.buyAge && p.sellAge === m.sellAge) assert.strictEqual(note, t('breedPlanGoalSame'));
    else assert.ok(note.includes(breedPlanMoney((p.perMonth - m.perMonth) * 12 * 10)), note);
    assert.strictEqual(breedPlanGoalNoteHtml(ctx, { ...st, purpose: 'fattening' }), '');
});

test('breeding planner: prices that sell above the buy price are found, and can be levelled', async () => {
    const sane = { buyPrice: [{ ageMonth: 0, value: 500 }, { ageMonth: 24, value: 2000 }], sellPrice: [{ ageMonth: 0, value: 400 }, { ageMonth: 24, value: 1700 }] };
    assert.strictEqual(breedPlanPriceFlip(sane), null);
    // Like BULL_ANGUS in a modded game: the sale above the purchase.
    const flip = { buyPrice: [{ ageMonth: 0, value: 550 }, { ageMonth: 24, value: 3500 }], sellPrice: [{ ageMonth: 0, value: 800 }, { ageMonth: 24, value: 6300 }], transportPrice: [{ ageMonth: 0, value: 75 }] };
    const f = breedPlanPriceFlip(flip, [0, 5, 15, 28]);
    assert.deepStrictEqual([f.age, f.buy, f.sell], [0, 625, 725], 'transport both ways counted');
    // The base game: the sell curve passes the buy curve only where the dealer sells none.
    for (const st of ['COW_ANGUS', 'PIG_LANDRACE']) assert.strictEqual(breedPlanPriceFlip(DEFAULT_ANIMALS[st].prices, DEFAULT_ANIMALS[st].buyAges), null, st);
    const capped = breedPlanCapSell(flip);
    assert.ok(capped.capped);
    assert.strictEqual(breedPlanPriceFlip(capped), null);
    assert.strictEqual(interpolateNeedCurve(capped.sellPrice, 24), 3500);
    // The verdict says so, with the switch.
    const farm = await freshFarm();
    const ctx = { ...breedPlanContext(farm, 'COW_HOLSTEIN', 'barn:dev-cowbarn'), priceFlip: f, animalPrices: flip };
    const box = document.createElement('div');
    box.innerHTML = breedPlanFlipHtml(ctx);
    assert.ok(box.querySelector('.breed-plan-cap-sell') && !box.querySelector('.breed-plan-cap-sell').checked);
    assert.strictEqual(breedPlanFlipHtml({ ...ctx, priceFlip: null }), '');
});

test('breeding planner: a barn has the game\'s places, never fewer than the animals in it', () => {
    const barn = { barnId: 'p1', placeable: { maxNumAnimals: 7, dailyUpkeep: 1 }, building: { clusters: [{ subType: 'BULL_ANGUS', numAnimals: 24, age: 14 }] } };
    assert.strictEqual(breedPlanBarnPlaces(barn, null).places, 24, 'the file says 7, the barn holds 24');
    const live = { barns: [{ id: 'p1', maxNumAnimals: 30, dailyUpkeep: 1.07 }] };
    assert.deepStrictEqual(breedPlanBarnPlaces(barn, live), { places: 30, upkeep: 1.07, live: true });
    const small = { ...barn, building: { clusters: [{ subType: 'BULL_ANGUS', numAnimals: 3, age: 14 }] } };
    assert.strictEqual(breedPlanBarnPlaces(small, null).places, 7);
});
