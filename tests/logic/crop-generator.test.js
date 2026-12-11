// Crop generator: its own sidebar view, a wizard in four steps, and its
// settings in farm.cropGenerator (v: 2).

test('crop generator: its own sidebar item, gone from the rotation view', async () => {
    await freshFarm();
    const item = document.querySelector('#planner-sidebar .sidebar-item[data-view="cropgenerator"]');
    assert.ok(item, 'in the sidebar');
    item.click();
    assert.strictEqual(currentPlannerView, 'cropgenerator');
    assert.ok(item.classList.contains('is-active'));
    assert.strictEqual(document.getElementById('hub-panel-title').textContent, t('cgTitle'));
    assert.strictEqual(document.querySelectorAll('.cg-step').length, 4);
    showPlannerView('rotation');
    assert.ok(!document.querySelector('.rotation-tab[data-rtab="generator"]'), 'no generator tab in the rotation view');
});

test('crop generator: the steps move on and back, and the step is kept', async () => {
    await freshFarm();
    showPlannerView('cropgenerator');
    const current = () => [...document.querySelectorAll('.cg-step')].findIndex(b => b.classList.contains('is-current'));
    assert.strictEqual(current(), 0);
    assert.ok(!document.querySelector('.cg-back'), 'no Back on the first step');
    document.querySelector('.cg-next').click();
    assert.strictEqual(current(), 1);
    assert.ok(document.querySelectorAll('.cg-step')[0].classList.contains('is-done'));
    assert.strictEqual(document.querySelector('.cg-step.is-current').getAttribute('aria-current'), 'step');
    document.querySelectorAll('.cg-step')[3].click();
    assert.strictEqual(current(), 3);
    assert.ok(document.querySelector('.cg-next[data-cg-apply]'), 'the last step applies');
    document.querySelector('.cg-back').click();
    assert.strictEqual(current(), 2);
    showPlannerView('plan');
    showPlannerView('cropgenerator');
    assert.strictEqual(current(), 2, 'opens where it was left');
    assert.strictEqual(getCurrentFarm().cropGenerator.step, 2);
});

test('crop generator: the old generator\'s settings give way to the new defaults', () => {
    const farm = { fields: [], cropGenerator: { profile: 'animals', limitPct: 60, locks: { '1#0': true }, undo: { fields: [] } } };
    const s = getCropGenSettings(farm);
    assert.strictEqual(s.v, CG_VERSION);
    assert.deepStrictEqual(s.priority, CG_GROUPS);
    assert.ok(!('profile' in s) && !('undo' in s) && !Object.keys(s.locks).length, 'nothing of the old ones is left');
    // A broken value gets its default, the rest stays.
    s.priority = ['sale'];
    s.rules.maxSharePct = 0;
    s.seasons = 9;
    s.limitHa = 120;
    const again = getCropGenSettings(farm);
    assert.deepStrictEqual(again.priority, CG_GROUPS);
    assert.strictEqual(again.rules.maxSharePct, 40);
    assert.strictEqual(again.seasons, 3);
    assert.strictEqual(again.limitHa, 120);
});

test('crop generator: "Plan it in the generator" opens it on its goals', async () => {
    await freshFarm();
    openCropGenerator('goals');
    assert.strictEqual(currentPlannerView, 'cropgenerator');
    assert.strictEqual(document.querySelector('.cg-step.is-current').dataset.cgStep, '1');
});

// ---------- step 1: settings ----------

const cgOpen = async step => { openCropGenerator(step); await wait(40); };
const cgField = (fields, number) => fields.find(x => x.number === number);

test('crop generator: fields that grow, are planned by hand or go back with their lease are not for it', async () => {
    const farm = await freshFarm();
    const s = getCropGenSettings(farm);
    s.period = 'this';
    let fields = cgFields(farm, s);
    assert.strictEqual(cgField(fields, '3-4').state, 'growing', 'canola is sown');
    assert.strictEqual(cgField(fields, '1').state, 'on');
    s.period = 'next';
    farm.fields[0].nextCrop = { crop: 'Barley', sowingMonth: 'SEPTEMBER', manual: true };
    fields = cgFields(farm, s);
    assert.strictEqual(cgField(fields, '1').state, 'hand', 'planned by hand on the timeline');
    assert.strictEqual(cgField(fields, '3-4').state, 'on', 'next season it is free again');
    // Field 7: leased since season 1 for 3 seasons, then back; field 8 is bought.
    assert.strictEqual(cgField(fields, '7').state, 'leaseEnd');
    assert.strictEqual(cgField(fields, '7').leaseUntil, 3);
    assert.strictEqual(cgField(fields, '8').state, 'on');
    assert.strictEqual(cgField(fields, '8').leaseUntil, null, 'bought at the end: no end');
    s.period = 'this';
    assert.strictEqual(cgField(cgFields(farm, s), '7').state, 'on', 'this season it is still leased');
    // A field shared by two crops is two rows, told apart.
    const five = fields.filter(x => x.number === '5');
    assert.deepStrictEqual(five.map(x => x.label), ['5', '5 (2)']);
});

test('crop generator: a field left out stays out, and the land limit follows the picked fields', async () => {
    await freshFarm();
    await cgOpen('settings');
    const chip = () => document.querySelector('.cg-field-chip[data-cg-field="1#0"]');
    assert.strictEqual(chip().getAttribute('aria-pressed'), 'true');
    chip().click();
    await wait(40);
    assert.strictEqual(chip().getAttribute('aria-pressed'), 'false');
    assert.ok(getCurrentFarm().cropGenerator.offFields['1#0'], 'saved with the farm');
    showPlannerView('plan');
    await cgOpen();
    assert.strictEqual(chip().getAttribute('aria-pressed'), 'false', 'still out when opened again');
    const farm = getCurrentFarm();
    const s = getCropGenSettings(farm);
    const land = cgLand(farm, s);
    assert.ok(Math.abs(land.farmHa - land.pickedHa - 5.2 - cgFields(farm, s).filter(x => x.state !== 'on' && x.number !== '1').reduce((n, x) => n + x.area, 0)) < 0.01);
    assert.strictEqual(land.limitHa, land.pickedHa, 'no limit: all the picked land');
    await setInput('[data-cg-limit-num]', '10');
    assert.strictEqual(getCurrentFarm().cropGenerator.limitHa, 10);
    assert.strictEqual(cgLand(getCurrentFarm(), getCurrentFarm().cropGenerator).limitHa, 10);
    await setInput('[data-cg-limit-num]', String(land.pickedHa + 50));
    assert.strictEqual(getCurrentFarm().cropGenerator.limitHa, null, 'all of it is no limit');
});

test('crop generator: Settings ask about land, timing and crops first, what matters most last', async () => {
    await freshFarm();
    await cgOpen('settings');
    const prio = document.querySelector('.cg-prio').closest('.cg-card');
    const cards = [...prio.parentElement.children].filter(el => el.matches('.cg-card, .cg-grid2'));
    assert.strictEqual(cards[cards.length - 1], prio, 'the priorities are the last card');
});

test('crop generator: priorities move with the arrows, and a group the farm lacks sits out', async () => {
    const farm = await freshFarm();
    farm.productions = (farm.productions || []).filter(p => p.kind !== 'biogas');
    saveFarmData(farm);
    await cgOpen('settings');
    const info = cgGroupInfo(getCurrentFarm());
    assert.ok(info.animals.available && info.production.available);
    assert.ok(!info.biogas.available, 'no biogas plant');
    assert.ok(document.querySelector('.cg-prio-item[data-cg-group="biogas"]').classList.contains('is-off'));
    assert.ok(document.querySelector('[data-cg-prio="animals"][data-cg-by="-1"]').disabled, 'the first cannot go up');
    document.querySelector('[data-cg-prio="sale"][data-cg-by="-1"]').click();
    await wait(40);
    const order = getCurrentFarm().cropGenerator.priority;
    assert.ok(order.indexOf('sale') < order.indexOf('rotation'), 'sale went up');
});

test('crop generator: crops can be left out, and a crop can get a most-land limit', async () => {
    await freshFarm();
    await cgOpen('settings');
    document.querySelector('.cg-chip[data-cg-crop="Barley"]').click();
    await wait(40);
    assert.ok(getCurrentFarm().cropGenerator.excluded.includes('Barley'));
    assert.ok(!genCropPool(getCurrentFarm().cropGenerator).includes('Barley'));
    document.querySelector('[data-cg-crops="all"]').click();
    await wait(40);
    assert.deepStrictEqual(getCurrentFarm().cropGenerator.excluded, []);
    const pick = document.querySelector('[data-cg-limit-pick]');
    pick.value = 'Maize';
    document.querySelector('[data-cg-limit-add]').click();
    await wait(40);
    await setInput('[data-cg-limit-crop="Maize"]', '0.5');
    assert.strictEqual(getCurrentFarm().cropGenerator.cropLimits.Maize, 0.5);
    assert.ok(document.querySelector('.cg-chip[data-cg-crop="Maize"]').textContent.includes('0'), 'the chip shows its limit');
    document.querySelector('[data-cg-limit-remove="Maize"]').click();
    await wait(40);
    assert.ok(!('Maize' in getCurrentFarm().cropGenerator.cropLimits));
});

test('crop generator: number boxes show "100" whole', async () => {
    await freshFarm();
    await cgOpen('settings');
    await setInput('[data-cg-rule-num="maxSharePct"]', '100');
    const box = document.querySelector('[data-cg-rule-num="maxSharePct"]');
    assert.strictEqual(box.value, '100');
    assert.ok(box.scrollWidth <= box.clientWidth + 1, `fits: ${box.scrollWidth} <= ${box.clientWidth}`);
});

// ---------- step 2: goals ----------

test('crop generator: the goals are the farm\'s needs, by priority, and can be changed', async () => {
    const farm = await freshFarm();
    const s = getCropGenSettings(farm);
    const needs = cgFarmNeeds(farm, s);
    const feed = needs.filter(r => r.group === 'animals');
    assert.ok(feed.length, 'the animals need feed');
    assert.ok(feed.every(r => r.need > 0 && r.short === Math.max(0, r.need - r.stock)));
    const grown = feed.find(r => r.refCrop && r.short > 0);
    assert.ok(grown && grown.refHa > 0, 'a shortfall is counted in hectares of a crop');
    // More reserve, more need.
    s.rules.reservePct = 30;
    const more = cgFarmNeeds(farm, s).find(r => r.id === grown.id);
    assert.ok(more.need > grown.need);
    s.rules.reservePct = 10;
    saveFarmData(farm);

    await cgOpen('goals');
    document.querySelector(`.cg-check[data-cg-goal="${grown.id}"]`).click();
    await wait(40);
    assert.ok(getCurrentFarm().cropGenerator.goals.off[grown.id], 'left out');
    assert.ok(document.querySelector(`.cg-check[data-cg-goal="${grown.id}"]`).closest('tr').classList.contains('is-off'));
    document.querySelector(`.cg-check[data-cg-goal="${grown.id}"]`).click();
    await wait(40);
    await setInput(`[data-cg-goal-amount="${grown.id}"]`, '123456');
    const row = cgFarmNeeds(getCurrentFarm(), getCurrentFarm().cropGenerator).find(r => r.id === grown.id);
    assert.deepStrictEqual([row.need, row.edited], [123456, true]);
    document.querySelector(`[data-cg-goal-reset="${grown.id}"]`).click();
    await wait(40);
    assert.ok(!(grown.id in getCurrentFarm().cropGenerator.goals.amounts), 'back to the counted amount');
});

test('crop generator: a goal of your own, and a production it cannot read', async () => {
    await freshFarm();
    await cgOpen('goals');
    assert.ok(document.querySelector('.cg-warn').textContent.includes('FS25_GrainMill'), 'the unreadable production is named');
    document.querySelector('[data-cg-custom="crop"]').value = 'Canola';
    document.querySelector('[data-cg-custom="amount"]').value = '12';
    document.querySelector('[data-cg-custom="unit"]').value = 'ha';
    document.querySelector('[data-cg-custom-add]').click();
    await wait(40);
    const goals = getCurrentFarm().cropGenerator.goals.custom;
    assert.strictEqual(goals.length, 1);
    assert.deepStrictEqual([goals[0].crop, goals[0].amount, goals[0].unit, goals[0].group], ['Canola', 12, 'ha', 'sale']);
    const before = cgActiveGoalCount(getCurrentFarm(), getCurrentFarm().cropGenerator);
    document.querySelector(`[data-cg-custom-remove="${goals[0].id}"]`).click();
    await wait(40);
    assert.strictEqual(getCurrentFarm().cropGenerator.goals.custom.length, 0);
    assert.strictEqual(cgActiveGoalCount(getCurrentFarm(), getCurrentFarm().cropGenerator), before - 1);
    // Without an amount nothing is added.
    document.querySelector('[data-cg-custom-add]').click();
    await wait(40);
    assert.strictEqual(getCurrentFarm().cropGenerator.goals.custom.length, 0);
});

// ---------- step 3: the proposal ----------

// The dev farm planned for next season, with the farm's needs switched off
// when `alone` (so a goal of the test's own is the only one).
async function cgNextSeason(alone) {
    const farm = await freshFarm();
    const s = getCropGenSettings(farm);
    s.period = 'next';
    if (alone) cgFarmNeeds(farm, s).forEach(r => { s.goals.off[r.id] = true; });
    return { farm, s, season: (farm.currentSeason || 1) + 1 };
}
const cgRow = (p, key) => p.rows.find(r => r.key === key);

test('crop generator: fields it may not change keep their crop, a hand plan stays as it is', async () => {
    const { farm, s, season } = await cgNextSeason();
    s.offFields['2#0'] = true;
    farm.fields[0].nextCrop = { crop: 'Barley', sowingMonth: 'SEPTEMBER', manual: true };
    // Field 13: fallow next season, set by hand.
    const i13 = farm.fields.findIndex(f => f.number === '13');
    farm.fields[i13].nextCrop = { crop: '', manual: true };
    const p = cgProposal(farm, s, season);
    assert.strictEqual(p.rows.length, cgFields(farm, s).length, 'a row for every field');
    assert.deepStrictEqual([cgRow(p, '1#0').reason, cgRow(p, '1#0').to, cgRow(p, '1#0').changed], ['hand', 'Barley', false]);
    assert.deepStrictEqual([cgRow(p, '13#0').reason, cgRow(p, '13#0').to], ['hand', ''], 'fallow by hand stays fallow');
    assert.strictEqual(cgRow(p, '2#0').reason, 'off');
    assert.strictEqual(cgRow(p, '2#0').to, cgPlannedCrop(farm, farm.fields[1], 1), 'left out: what is planned stays');
    const lease = p.rows.find(r => r.number === '7');
    assert.deepStrictEqual([lease.reason, lease.to], ['leaseEnd', ''], 'nothing after the lease');
    assert.ok(p.rows.filter(r => r.state === 'on').every(r => ['need', 'cycle', 'keep', 'margin', 'outside', 'perennial'].includes(r.reason)));
});

test('crop generator: a small need gets the smallest field that covers it (#39)', async () => {
    const { farm, s, season } = await cgNextSeason(true);
    cgAddCustomGoal(s, 'Canola', 1500, 'l', 'sale');
    const p = cgProposal(farm, s, season);
    const got = p.rows.filter(r => r.reason === 'need');
    assert.strictEqual(got.length, 1, 'one field is enough');
    assert.strictEqual(got[0].to, 'Canola');
    assert.ok(got[0].overHa > 0 && got[0].overHa < got[0].area, 'the surplus is shown in hectares');
    // Without that field, the next pick is no smaller.
    s.offFields[got[0].key] = true;
    const next = cgProposal(farm, s, season).rows.find(r => r.reason === 'need');
    assert.ok(next && next.area >= got[0].area, `${next && next.area} >= ${got[0].area}`);
    assert.strictEqual(p.problems.filter(x => x.goal).length, 0, 'covered');
});

test('crop generator: the most land per crop, the share rule and the land limit hold', async () => {
    const { farm, s, season } = await cgNextSeason(true);
    cgAddCustomGoal(s, 'Maize', 20, 'ha', 'sale');
    s.cropLimits.Maize = 3;
    let p = cgProposal(farm, s, season);
    assert.ok((p.byCrop.Maize || 0) <= 3 + 1e-6, `maize ${p.byCrop.Maize} ha`);
    assert.ok(p.problems.some(x => x.kind === 'cropLimit'), 'the limit is named as the reason');

    delete s.cropLimits.Maize;
    s.rules.maxSharePct = 20;
    p = cgProposal(farm, s, season);
    const share = 0.2 * p.limitHa;
    Object.entries(p.byCrop).forEach(([crop, ha]) => {
        if (ha <= share + 1e-6) return;
        const own = p.rows.filter(r => r.to === crop && (r.reason === 'need' || r.reason === 'margin'));
        assert.ok(own.length <= 1, `${crop}: ${ha} ha over ${share} from ${own.length} fields`);
    });

    s.limitHa = 10;
    p = cgProposal(farm, s, season);
    assert.ok(p.usedHa <= 10 + 1e-6, `used ${p.usedHa}`);
    const out = p.rows.filter(r => r.reason === 'outside');
    assert.ok(out.length, 'the rest stays outside');
    assert.ok(out.every(r => r.to === r.planned && !r.changed));
});

test('crop generator: the first priority gets the land first', async () => {
    const { farm, s, season } = await cgNextSeason();
    s.limitHa = 6;
    const first = group => {
        s.priority = [group, ...CG_GROUPS.filter(g => g !== group)];
        const p = cgProposal(farm, s, season);
        return p.goals.filter(g => g.group === group).reduce((n, g) => n + g.planned, 0);
    };
    assert.ok(first('animals') > 0, 'animals first: feed is planned');
    assert.ok(first('production') > 0, 'productions first: their inputs are planned');
    s.priority = ['production', 'animals', 'biogas', 'rotation', 'sale'];
    const p = cgProposal(farm, s, season);
    const need = p.rows.filter(r => r.reason === 'need');
    assert.ok(need.length && p.goals.find(g => g.id === need[0].goal).group === 'production');
});

test('crop generator: left-out crops are never chosen, and no red rotation warning with the rule on', async () => {
    const { farm, s, season } = await cgNextSeason();
    s.excluded = ['Wheat', 'Barley', 'Maize'];
    const p = cgProposal(farm, s, season);
    const chosen = p.rows.filter(r => ['need', 'keep', 'margin', 'cycle'].includes(r.reason) && r.to);
    assert.ok(chosen.length);
    assert.ok(chosen.every(r => !s.excluded.includes(r.to)), chosen.map(r => r.to).join(', '));
    assert.ok(p.rows.filter(r => r.changed).every(r => !r.warnings.some(w => w.level === 'red')));
    assert.ok(p.rows.filter(r => r.reason === 'need' || r.reason === 'margin').every(r => r.sow), 'every crop it picks has a sowing month');
});

test('crop generator: a field\'s harvest counts once — grass is hay or silage, not both', async () => {
    const { farm, s, season } = await cgNextSeason();
    const p = cgProposal(farm, s, season);
    const plan = getFeedPlan(farm);
    const rough = ['feed:HAY', 'feed:SILAGE', 'feed:GRASS'];
    const fixed = p.goals.filter(g => rough.includes(g.id)).reduce((n, g) => n + g.fixed, 0);
    const grass = p.rows.filter(r => r.reason === 'perennial');
    assert.ok(grass.length >= 1, 'the dev farm keeps its meadow');
    assert.ok(!grass.some(r => farm.fields[r.idx].grass && farm.fields[r.idx].grass.plough), 'not one marked to plough up');
    const expected = grass.reduce((n, r) => {
        const f = farm.fields[r.idx];
        return n + fieldExpectedYield(f, r.idx, r.to, getSupplyRates(), null, cgRateFor(r.to, 'feed:HAY', plan)).perHa * r.area;
    }, 0);
    assert.ok(Math.abs(fixed - expected) < 1, `${fixed} vs ${expected}`);
});

test('crop generator: in the proposal a field can be locked or given another crop', async () => {
    const farm = await freshFarm();
    getCropGenSettings(farm).period = 'next';
    saveFarmData(farm);
    await cgOpen('proposal');
    assert.ok(document.querySelector('.cg-summary .cg-kpi'), 'the summary is on top');
    const row = document.querySelector('[data-cg-lock]');
    const key = row.dataset.cgLock, crop = row.dataset.cgCropTo;
    row.click();
    await wait(40);
    assert.strictEqual(getCurrentFarm().cropGenerator.locks[key], crop, 'locked on the crop it shows');
    let s = getCurrentFarm().cropGenerator;
    let r = cgCurrentProposal(getCurrentFarm(), s).rows.find(x => x.key === key);
    assert.deepStrictEqual([r.reason, r.to], ['locked', crop]);
    document.querySelector(`[data-cg-lock="${key}"]`).click();
    await wait(40);
    assert.ok(!(key in getCurrentFarm().cropGenerator.locks), 'unlocked');

    // Another crop from the list under the row.
    document.querySelector(`[data-cg-open="${key}"]`).click();
    await wait(40);
    const alt = document.querySelector(`[data-cg-pick="${key}"]`);
    assert.ok(alt, 'other crops are offered');
    alt.click();
    await wait(40);
    s = getCurrentFarm().cropGenerator;
    assert.strictEqual(s.manual[key], alt.dataset.cgPickCrop);
    r = cgCurrentProposal(getCurrentFarm(), s).rows.find(x => x.key === key);
    assert.deepStrictEqual([r.reason, r.to], ['manual', alt.dataset.cgPickCrop]);

    // Grouped by crop: one heading per crop.
    document.querySelector('[data-cg-groupby="crop"]').click();
    await wait(40);
    const heads = [...document.querySelectorAll('.cg-fields > .cg-fgroup')].map(h => h.textContent);
    assert.strictEqual(new Set(heads).size, heads.length);
    cgGroupBy = 'goal';
});

// ---------- Realistic Crop Rotation ----------

// The proposal's row of a field when the player puts `crop` on it next season.
function cgPickNext(farm, s, number, crop) {
    const key = cgFields(farm, s).find(x => x.number === number).key;
    s.manual[key] = crop;
    const row = cgProposal(farm, s, (farm.currentSeason || 1) + 1).rows.find(r => r.key === key);
    delete s.manual[key];
    return row;
}

test('crop generator: RCR breaks count this season\'s crop, and a crop that comes back too soon is not proposed', async () => {
    const { farm, s, season } = await cgNextSeason();
    assert.ok(RCR_DATA, 'the dev farm carries RCR data');
    // Field 13: sunflower this season, so canola (the same family) is too soon.
    const row = cgPickNext(farm, s, '13', 'Canola');
    assert.ok(row.warnings.some(w => w.level === 'red' && w.text.includes('Realistic Crop Rotation')), JSON.stringify(row.warnings));
    const p = cgProposal(farm, s, season);
    const chosen = p.rows.find(r => r.number === '13');
    assert.ok(cropOrderKey(chosen.to) !== cropOrderKey('Canola') || !s.rules.avoidRed);
    const reds = p.rows.filter(r => ['need', 'margin', 'keep'].includes(r.reason) && r.warnings.some(w => w.level === 'red'));
    assert.ok(!reds.length, JSON.stringify(reds.map(r => [r.label, r.reason, r.planned, r.to, r.warnings.map(w => w.text)])));
    // With the rule off a red crop may be chosen, and the proposal says so.
    s.rules.avoidRed = false;
    s.manual[chosen.key] = 'Canola';
    const off = cgProposal(farm, s, season);
    assert.ok(off.problems.some(x => x.kind === 'red' && x.field === chosen.key));
});

test('crop generator: a soil disease keeps the crops open to it off the field next season', async () => {
    const { farm, s } = await cgNextSeason();
    // Field 16: sunflower after potato is only yellow…
    let row = cgPickNext(farm, s, '16', 'Sunflower');
    assert.ok(!row.warnings.some(w => w.level === 'red'), JSON.stringify(row.warnings));
    // …until sclerotinia stays in its soil.
    RCR_DATA.disease[16] = { infections: [], reservoir: [{ name: 'SCLEROTINIA', load: 0.4 }] };
    row = cgPickNext(farm, s, '16', 'Sunflower');
    const red = row.warnings.find(w => w.level === 'red');
    assert.ok(red && red.disease === 'SCLEROTINIA', JSON.stringify(row.warnings));
    // A crop not open to it is fine.
    row = cgPickNext(farm, s, '16', 'Maize');
    assert.ok(!row.warnings.some(w => w.disease));
    delete RCR_DATA.disease[16];
});

test('crop generator: N left by a legume before counts in the margin', async () => {
    const { farm, s } = await cgNextSeason();
    const i16 = farm.fields.findIndex(f => f.number === '16');
    farm.fields[i16].crop = 'Soybean';
    const afterSoy = cgPickNext(farm, s, '16', 'Wheat');
    assert.strictEqual(afterSoy.nKg, 40, 'soybean: n1 8 steps of 5 kg');
    farm.fields[i16].crop = 'Barley';
    const afterBarley = cgPickNext(farm, s, '16', 'Wheat');
    assert.strictEqual(afterBarley.nKg, 0);
    assert.ok(afterSoy.margin > afterBarley.margin, `${afterSoy.margin} > ${afterBarley.margin}`);
});

test('crop generator: without RCR the generator works the same, with no mod warnings', async () => {
    const { farm, s, season } = await cgNextSeason();
    delete farm.devCropRotation;
    loadCropRotationData(farm);
    assert.strictEqual(RCR_DATA, null);
    const p = cgProposal(farm, s, season);
    assert.ok(p.rows.length);
    assert.ok(p.rows.every(r => r.warnings.every(w => !w.text.includes('Realistic Crop Rotation')) && !r.nKg));
    assert.deepStrictEqual(cgCropsWithoutRcr(s), []);
});

// ---------- several seasons ----------

test('crop generator: a plan over several seasons builds each on the ones before — no cereal after cereal with RCR', async () => {
    const { farm, s } = await cgNextSeason();
    s.period = 'multi';
    s.seasons = 3;
    const plans = cgPlan(farm, s);
    assert.strictEqual(plans.length, 3);
    plans.forEach((p, k) => assert.strictEqual(p.season, plans[0].season + k));
    const cereal = c => {
        const d = RCR_DATA && RCR_DATA.config && RCR_DATA.config.crops[cgRcrToken(c)];
        return !!d && d.family === 'CEREAL';
    };
    const picked = ['need', 'margin'];
    plans.forEach((p, k) => p.rows.filter(r => picked.includes(r.reason) && cereal(r.to) && !r.warnings.length).forEach(r => {
        const prev = k ? plans[k - 1].rows.find(x => x.key === r.key).to : '';
        if (k) assert.ok(!cereal(prev) || !p.rows.find(x => x.key === r.key).warnings.length, `field ${r.label}, season ${p.season}: ${prev} then ${r.to}`);
    }));
    plans.slice(1).forEach(p => p.rows.filter(r => r.changed).forEach(r => assert.ok(!r.warnings.some(w => w.level === 'red'), `field ${r.label}, season ${p.season}: ${r.to}`)));
    // Goals count from zero stock after the first season.
    plans.slice(1).forEach(p => assert.ok(p.goals.every(g => !g.stock), 'no stock in season ' + p.season));
});

test('crop generator: a field planned by hand stays as it is, season by season', async () => {
    const { farm, s } = await cgNextSeason();
    s.period = 'multi';
    s.seasons = 3;
    const f = farm.fields[0];
    delete f.rotation;
    f.nextCrop = { crop: 'Barley', sowingMonth: 'SEPTEMBER', manual: true };
    f.planAhead = [{ step: 2, crop: '', sowingMonth: '', manual: true }, { step: 3, crop: 'Canola', sowingMonth: 'AUGUST', manual: true }];
    // Wheat this season, off next summer: barley and the fallow year go in next
    // season, canola the one after — as on the timeline.
    const plans = cgPlan(farm, s);
    const rows = plans.map(p => p.rows.find(r => r.idx === 0));
    assert.deepStrictEqual(rows.map(r => [r.reason, r.to, r.changed]), [['hand', 'Barley', false], ['hand', 'Canola', false], ['hand', '', false]]);
    plans.forEach((p, k) => assert.strictEqual(rows[k].to, cgHandPlanCrop(farm, f, p.season)));
});

test('crop generator: a leased field gets nothing after its lease, a field bought at the end goes on', async () => {
    const farm = await freshFarm();
    const s = getCropGenSettings(farm);
    s.period = 'multi';
    s.seasons = 3;
    const plans = cgPlan(farm, s);
    plans.forEach(p => {
        const seven = p.rows.find(r => r.number === '7');
        if (p.season > 3) assert.deepStrictEqual([seven.reason, seven.to], ['leaseEnd', ''], 'season ' + p.season);
        else assert.notStrictEqual(seven.reason, 'leaseEnd', 'season ' + p.season);
        assert.notStrictEqual(p.rows.find(r => r.number === '8').reason, 'leaseEnd');
    });
});

// ---------- apply and undo ----------

test('crop generator: applying writes next season\'s crops and the feed planner, undo puts them back', async () => {
    const { farm, s } = await cgNextSeason();
    saveFarmData(farm);
    const plans = cgPlan(farm, s);
    const changes = cgChanges(plans)[0].rows;
    assert.ok(changes.length, 'the dev farm has changes to make');
    const before = JSON.stringify(farm.fields.map(f => [f.nextCrop || null, f.planAhead || null]));
    const n = cgApply(farm, plans);
    assert.strictEqual(n, new Set(changes.map(r => r.idx)).size);
    changes.forEach(r => assert.strictEqual((farm.fields[r.idx].nextCrop || {}).crop, r.to, 'field ' + r.label));
    assert.ok(changes.every(r => !(farm.fields[r.idx].nextCrop || {}).manual), 'written as the generator\'s, not by hand');
    const need = changes.find(r => r.reason === 'need' && cgFeedUse(plans[0], r) && cgFeedUse(plans[0], r) !== 'straw');
    if (need) assert.strictEqual(getFeedPlan(farm).fieldUse[fertPlanSoilKey(farm.fields[need.idx], need.idx) + '::' + need.to], cgFeedUse(plans[0], need));
    assert.ok(cgUndoInfo(farm));
    assert.strictEqual(cgChanges(cgPlan(farm, getCropGenSettings(farm))).length, 0, 'after applying, the plan matches');
    assert.ok(cgUndo(farm));
    assert.strictEqual(JSON.stringify(farm.fields.map(f => [f.nextCrop || null, f.planAhead || null])), before);
    assert.strictEqual(cgUndoInfo(farm), null);
});

test('crop generator: several seasons go to the next crop and the steps after it', async () => {
    const { farm, s } = await cgNextSeason();
    s.period = 'multi';
    s.seasons = 3;
    const plans = cgPlan(farm, s);
    const later = cgChanges(plans).filter(c => c.p.offset >= 2);
    assert.ok(later.length, 'changes after next season');
    cgApply(farm, plans);
    later.forEach(c => c.rows.forEach(r => {
        const e = fieldPlanEntries(farm, farm.fields[r.idx])[c.p.offset];
        assert.ok(e && cropOrderKey(e.crop) === cropOrderKey(r.to), `field ${r.label} step ${c.p.offset}`);
    }));
});

test('crop generator: undo keeps the crops set by hand since, a fallow year in place of its crop before them', async () => {
    const farm = await freshFarm();
    const f = farm.fields[0];
    delete f.rotation;
    getCropGenSettings(farm).undo = { at: new Date().toISOString(), season: farm.currentSeason, fields: [{ idx: 0, number: f.number, before: { nextCrop: null, planAhead: null } }] };
    f.nextCrop = { crop: 'Barley', sowingMonth: 'OCTOBER' };
    f.planAhead = [{ step: 2, crop: 'Canola', sowingMonth: 'AUGUST', manual: true }];
    assert.ok(cgUndo(farm));
    assert.strictEqual(f.planAhead && f.planAhead[0].crop, 'Canola', 'the crop set by hand stays');
    assert.strictEqual(f.nextCrop && f.nextCrop.crop, '', 'the generator\'s crop before it is gone, a fallow year holds its place');
});

test('crop generator: its undo ends with its season', async () => {
    const farm = await freshFarm();
    getCropGenSettings(farm).undo = { at: new Date().toISOString(), season: farm.currentSeason, fields: [] };
    saveFarmData(farm);
    assert.ok(cgUndoInfo(getCurrentFarm()), 'offered in its season');
    const done = runNewSeason();
    await answerDialog('confirm');
    await answerDialog('confirm');
    await done;
    const now = getCurrentFarm();
    assert.strictEqual(cgUndoInfo(now), null, 'not after a new season');
    assert.ok(!now.cropGenerator.undo, 'and gone from the farm');
    getCropGenSettings(now).undo = { at: new Date().toISOString(), season: now.currentSeason - 1, fields: [] };
    assert.strictEqual(cgUndoInfo(now), null, 'one left from an older season is not offered');
});

test('crop generator: "Apply in the plan" on the last step, then undo', async () => {
    const farm = await freshFarm();
    getCropGenSettings(farm).period = 'next';
    saveFarmData(farm);
    await cgOpen('apply');
    assert.ok(document.querySelector('.cg-diff tbody tr'), 'the changes are listed');
    const apply = document.querySelector('[data-cg-apply]');
    assert.ok(!apply.disabled);
    apply.click();
    await wait(60);
    assert.ok(cgUndoInfo(getCurrentFarm()), 'applied');
    assert.ok(document.querySelector('[data-cg-apply]').disabled, 'nothing left to apply');
    assert.ok(document.querySelector('.cg-undo'));
    document.querySelector('[data-cg-undo]').click();
    await answerDialog('confirm');
    await wait(60);
    assert.strictEqual(cgUndoInfo(getCurrentFarm()), null, 'undone');
    assert.ok(document.querySelector('.cg-diff tbody tr'), 'the changes are there to apply again');
});
