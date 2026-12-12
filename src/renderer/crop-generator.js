// Crop generator — the view: its own item in the sidebar, a wizard in four
// steps (settings, goals, proposal, apply) with a bar of steps on top and the
// actions at the bottom. The logic is in crop-generator-core.js.
// Loaded after crop-generator-core.js.

const cgNum = (v, digits = 0) => Number(v || 0).toLocaleString(FIN_LOCALE(), { minimumFractionDigits: digits, maximumFractionDigits: digits });
const cgHa = v => cgNum(v, 1) + ' ha';
const cgLitres = v => cgNum(Math.round(v)) + ' l';

function cgStepLabel(i) {
    return t('cgStep_' + CG_STEPS[i]);
}

// --- Frame: steps on top, the bar at the bottom ---------------------------------------
function cgStepsHtml(s, subs) {
    return `<ol class="cg-steps" aria-label="${escapeHtml(t('cgStepsLabel'))}">${CG_STEPS.map((k, i) => {
        const state = i < s.step ? ' is-done' : i === s.step ? ' is-current' : '';
        const sub = subs[i] ? `<span class="cg-step-sub">${escapeHtml(subs[i])}</span>` : '';
        return `<li><button type="button" class="cg-step${state}" data-cg-step="${i}"${i === s.step ? ' aria-current="step"' : ''}>
            <span class="cg-step-num" aria-hidden="true">${i + 1}</span>
            <span class="cg-step-text"><span class="cg-step-name">${escapeHtml(cgStepLabel(i))}</span>${sub}</span>
        </button></li>`;
    }).join('')}</ol>`;
}

function cgActionBarHtml(s, info, changes) {
    const last = s.step === CG_STEPS.length - 1;
    const back = s.step > 0
        ? `<button type="button" class="btn btn--secondary cg-back" data-cg-go="${s.step - 1}"><i class="fa-solid fa-arrow-left" aria-hidden="true"></i> ${escapeHtml(t('cgBack'))}</button>`
        : '';
    const next = last
        ? `<button type="button" class="btn btn--primary btn--lg cg-next" data-cg-apply${changes ? '' : ' disabled'}>${escapeHtml(t('cgApplyPlan'))} <i class="fa-solid fa-check" aria-hidden="true"></i></button>`
        : `<button type="button" class="btn btn--primary btn--lg cg-next" data-cg-go="${s.step + 1}">${escapeHtml(t('cgNextTo').replace('{step}', cgStepLabel(s.step + 1)))} <i class="fa-solid fa-arrow-right" aria-hidden="true"></i></button>`;
    return `<footer class="cg-actionbar">${back}<span class="cg-actionbar-info">${escapeHtml(info || '')}</span>${next}</footer>`;
}

function cgCardHead(icon, title, hint, extra) {
    return `<div class="cg-card-head${extra ? ' cg-card-head--row' : ''}"><div>
        <h3 class="cg-card-title"><i class="fa-solid ${icon}" aria-hidden="true"></i> ${escapeHtml(title)}</h3>
        ${hint ? `<p class="cg-card-hint">${hint}</p>` : ''}
    </div>${extra || ''}</div>`;
}

// --- Step 1: settings ------------------------------------------------------------------
function cgGroupDetail(group, info) {
    const g = info[group];
    if (!g.available) return t('cgGroupNone_' + group);
    if (group === 'animals') return t('cgGroupAnimals').replace('{n}', cgNum(g.heads)).replace('{barns}', g.names.join(', '));
    if (group === 'production' || group === 'biogas') return g.names.join(', ');
    if (group === 'rotation') return t('cgGroupRotation').replace('{n}', g.fields);
    return t('cgGroupSale');
}

function cgPriorityHtml(farm, s) {
    const info = cgGroupInfo(farm);
    const active = s.priority.filter(g => info[g].available);
    const rows = s.priority.map(g => {
        const on = info[g].available;
        const pos = active.indexOf(g);
        const name = t('cgGroup_' + g);
        const move = on ? `<span class="cg-prio-move">
                <button type="button" class="cg-icon-btn" data-cg-prio="${g}" data-cg-by="-1" aria-label="${escapeHtml(t('cgMoveUp').replace('{name}', name))}"${pos === 0 ? ' disabled' : ''}><i class="fa-solid fa-chevron-up" aria-hidden="true"></i></button>
                <button type="button" class="cg-icon-btn" data-cg-prio="${g}" data-cg-by="1" aria-label="${escapeHtml(t('cgMoveDown').replace('{name}', name))}"${pos === active.length - 1 ? ' disabled' : ''}><i class="fa-solid fa-chevron-down" aria-hidden="true"></i></button>
            </span>` : '';
        return `<li class="cg-prio-item${on ? '' : ' is-off'}${pos === 0 ? ' is-first' : ''}" data-cg-group="${g}"${on ? ' draggable="true"' : ''}>
            <span class="cg-grip" aria-hidden="true"><i class="fa-solid fa-grip-vertical"></i></span>
            <span class="cg-prio-num">${on ? pos + 1 : '–'}</span>
            <i class="fa-solid ${CG_GROUP_ICONS[g]} cg-prio-icon" aria-hidden="true"></i>
            <span class="cg-prio-text"><b>${escapeHtml(name)}</b><small>${escapeHtml(cgGroupDetail(g, info))}</small></span>
            ${move}
        </li>`;
    }).join('');
    return `<section class="cg-card">
        ${cgCardHead('fa-ranking-star', t('cgPriorityTitle'), escapeHtml(t('cgPriorityHint')))}
        <ol class="cg-prio">${rows}</ol>
    </section>`;
}

function cgFieldChipHtml(x) {
    const tip = x.state === 'leaseEnd' || x.leaseUntil !== null ? t('cgLeaseUntil').replace('{season}', x.leaseUntil) : '';
    if (x.state === 'on' || x.state === 'off') {
        const sub = x.state === 'off' ? t('cgFieldOff') : cgHa(x.area);
        const lease = x.leaseUntil !== null ? ` <i class="fa-solid fa-file-signature" aria-hidden="true"></i>` : '';
        return `<button type="button" class="cg-chip cg-field-chip${x.state === 'off' ? ' is-off' : ''}" data-cg-field="${escapeHtml(x.key)}" aria-pressed="${x.state === 'on'}"${tip ? ` data-fp-tip="${escapeHtml(tip)}"` : ''}>${escapeHtml(x.label)}${lease} <small>${escapeHtml(sub)}</small></button>`;
    }
    const icon = { growing: 'fa-seedling', hand: 'fa-pen', leaseEnd: 'fa-file-signature' }[x.state];
    const why = x.state === 'leaseEnd' ? tip : t('cgFieldState_' + x.state);
    return `<button type="button" class="cg-chip cg-field-chip" disabled data-fp-tip="${escapeHtml(why)}"><i class="fa-solid ${icon}" aria-hidden="true"></i> ${escapeHtml(x.label)} <small>${escapeHtml(t('cgFieldShort_' + x.state))}</small></button>`;
}

function cgLandHtml(farm, s, fields, land) {
    const max = Math.max(1, Math.ceil(land.pickedHa));
    const limit = land.limitHa;
    const off = fields.filter(x => x.state === 'off').length;
    return `<section class="cg-card">
        ${cgCardHead('fa-ruler-combined', t('cgLandTitle'), escapeHtml(t('cgLandHint')))}
        <div class="cg-ha">
            <input type="range" class="cg-range" min="0" max="${max}" step="0.1" value="${Math.min(limit, max)}" data-cg-limit aria-label="${escapeHtml(t('cgLandLimit'))}">
            <label class="cg-num"><input type="number" min="0" max="${max}" step="0.1" value="${limit.toFixed(1)}" data-cg-limit-num aria-label="${escapeHtml(t('cgLandLimit'))}"><span>ha</span></label>
        </div>
        <p class="cg-card-hint">${t('cgLandSummary').replace('{picked}', `<b>${cgHa(land.pickedHa)}</b>`).replace('{farm}', cgHa(land.farmHa)).replace('{limit}', `<b>${cgHa(limit)}</b>`)}</p>
        <div class="cg-chips cg-field-chips" role="group" aria-label="${escapeHtml(t('cgLandFields'))}">${fields.map(cgFieldChipHtml).join('')}</div>
        ${off ? `<p class="cg-card-hint">${escapeHtml(t('cgFieldsOffHint').replace('{n}', off))}</p>` : ''}
    </section>`;
}

function cgWhenHtml(farm, s) {
    const period = cgPeriod(farm, s);
    const { first } = cgSeasons(farm, s);
    const seg = CG_PERIODS.map(p => `<button type="button" class="view-tab${p === period ? ' is-active' : ''}" data-cg-period="${p}" aria-pressed="${p === period}">${escapeHtml(t('cgPeriod_' + p))}</button>`).join('');
    const seasons = period === 'multi'
        ? `<label class="cg-inline">${escapeHtml(t('cgSeasonsCount'))} <select data-cg-seasons>${[2, 3, 4, 5].map(n => `<option value="${n}"${n === s.seasons ? ' selected' : ''}>${n}</option>`).join('')}</select></label>`
        : '';
    const r = s.rules;
    const rcr = RCR_DATA ? (() => {
        const missing = cgCropsWithoutRcr(s).length;
        return `<p class="cg-note"><i class="fa-solid fa-gamepad" aria-hidden="true"></i><span>${t('cgRcrNote')}${missing ? ' ' + escapeHtml(t('cgRcrMissing').replace('{n}', missing)) : ''}</span></p>`;
    })() : '';
    return `<section class="cg-card">
        ${cgCardHead('fa-calendar-days', t('cgWhenTitle'), escapeHtml(t('cgWhenHint').replace('{season}', first)))}
        <div class="view-tabs cg-seg" role="group" aria-label="${escapeHtml(t('cgWhenTitle'))}">${seg}</div>
        ${seasons}
        <div class="cg-subhead">${escapeHtml(t('cgRules'))}</div>
        <button type="button" class="cg-toggle" data-cg-rule="avoidRed" aria-pressed="${r.avoidRed}">
            <span class="cg-switch" aria-hidden="true"></span>
            <span class="cg-toggle-text"><b>${escapeHtml(t('cgRuleAvoidRed'))}</b>${RCR_DATA ? `<small>${escapeHtml(t('cgRuleAvoidRedRcr'))}</small>` : ''}</span>
        </button>
        <label class="cg-inline">${escapeHtml(t('cgRuleMaxShare'))} <span class="cg-num cg-num--sm"><input type="number" min="5" max="100" step="5" value="${r.maxSharePct}" data-cg-rule-num="maxSharePct"><span>%</span></span> ${escapeHtml(t('cgRuleMaxShareAfter'))}</label>
        <label class="cg-inline">${escapeHtml(t('cgRuleReserve'))} <span class="cg-num cg-num--sm"><input type="number" min="0" max="50" step="5" value="${r.reservePct}" data-cg-rule-num="reservePct"><span>%</span></span></label>
        ${rcr}
    </section>`;
}

function cgCropsHtml(farm, s) {
    const choices = cgCropChoices(s);
    const on = choices.filter(c => c.on).length;
    const map = mapCropsInfo && mapCropsInfo.ok && mapCropsInfo.modName ? ' ' + t('cgCropsFromMap').replace('{map}', `<b>${escapeHtml(mapCropsInfo.modName)}</b>`) : '';
    const tools = `<div class="cg-card-tools">
        <button type="button" class="btn btn--sm btn--secondary" data-cg-crops="all">${escapeHtml(t('cgCropsAll'))}</button>
        <button type="button" class="btn btn--sm btn--secondary" data-cg-crops="none">${escapeHtml(t('cgCropsNone'))}</button>
    </div>`;
    const chips = choices.map(c => `<button type="button" class="cg-chip${c.fromMap ? ' cg-chip--map' : ''}" data-cg-crop="${escapeHtml(c.crop)}" aria-pressed="${c.on}">${fillIconHtml(c.crop)}${escapeHtml(translateCropName(c.crop))}${c.limitHa ? ` <small>≤ ${escapeHtml(cgHa(c.limitHa))}</small>` : c.fromMap ? ` <small>${escapeHtml(t('cgCropFromMap'))}</small>` : ''}</button>`).join('');
    const limited = choices.filter(c => c.limitHa);
    const free = choices.filter(c => c.on && !c.limitHa);
    const limits = limited.map(c => `<li class="cg-limit">
            <span class="cg-limit-crop fill-label">${fillIconHtml(c.crop)}${escapeHtml(translateCropName(c.crop))}</span>
            <span class="cg-inline">${escapeHtml(t('cgLimitAtMost'))} <span class="cg-num cg-num--sm"><input type="number" min="0.1" step="0.1" value="${c.limitHa}" data-cg-limit-crop="${escapeHtml(c.crop)}" aria-label="${escapeHtml(t('cgLimitFor').replace('{crop}', translateCropName(c.crop)))}"><span>ha</span></span></span>
            <button type="button" class="cg-icon-btn" data-cg-limit-remove="${escapeHtml(c.crop)}" aria-label="${escapeHtml(t('cgLimitRemove').replace('{crop}', translateCropName(c.crop)))}"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>
        </li>`).join('');
    const add = free.length ? `<div class="cg-inline cg-limit-add">
            <select data-cg-limit-pick aria-label="${escapeHtml(t('cgLimitPick'))}">${free.map(c => `<option value="${escapeHtml(c.crop)}">${escapeHtml(translateCropName(c.crop))}</option>`).join('')}</select>
            <button type="button" class="btn btn--sm btn--dashed" data-cg-limit-add><i class="fa-solid fa-plus" aria-hidden="true"></i> ${escapeHtml(t('cgLimitAdd'))}</button>
        </div>` : '';
    return `<section class="cg-card">
        ${cgCardHead('fa-wheat-awn', t('cgCropsTitle'), escapeHtml(t('cgCropsCount').replace('{on}', on).replace('{all}', choices.length)) + map, tools)}
        <div class="cg-chips" role="group" aria-label="${escapeHtml(t('cgCropsTitle'))}">${chips}</div>
        <div class="cg-subhead">${escapeHtml(t('cgLimitsTitle'))}</div>
        <p class="cg-card-hint">${escapeHtml(t('cgLimitsHint'))}</p>
        ${limits ? `<ul class="cg-limits">${limits}</ul>` : ''}
        ${add}
    </section>`;
}

function cgSettingsHtml(farm, s) {
    const fields = cgFields(farm, s);
    const land = cgLand(farm, s, fields);
    // What to sow where first; what matters most last, just before Next.
    return `<div class="cg-grid2">${cgLandHtml(farm, s, fields, land)}${cgWhenHtml(farm, s)}</div>
        ${cgCropsHtml(farm, s)}
        ${cgPriorityHtml(farm, s)}`;
}

// --- Step 2: goals ------------------------------------------------------------------
function cgSourcesNote(farm) {
    const parts = [t('cgSourceFeed')];
    if (afcActive(farm)) parts.push('AnimalFoodCalculator');
    if (easActive(farm)) parts.push('EnhancedAnimalSystem');
    const feed = parts.length > 1 ? `${parts[0]} (${parts.slice(1).join(', ')})` : parts[0];
    return `<p class="cg-note"><i class="fa-solid fa-circle-info" aria-hidden="true"></i>${escapeHtml(t('cgSourcesNote').replace('{feed}', feed).replace('{pct}', getCropGenSettings(farm).rules.reservePct))}</p>`;
}

function cgNeedRowHtml(r) {
    const name = cgResourceLabel(r.res);
    const who = r.consumers.map(c => c.name).join(', ');
    if (r.buyOnly || r.fromFarm) {
        return `<tr class="is-info"><td></td><td><b>${escapeHtml(name)}</b></td><td class="num">${cgLitres(r.need)}</td><td class="num">${cgLitres(r.stock)}</td><td class="num">—</td><td class="cg-muted">${escapeHtml(t(r.fromFarm ? 'cgNeedFromFarm' : 'cgNeedBuyOnly'))}</td></tr>`;
    }
    const ref = r.refHa !== null && r.short > 0 ? `<small>${escapeHtml(t('cgAboutHa').replace('{ha}', cgHa(r.refHa)).replace('{crop}', translateCropName(r.refCrop)))}</small>` : '';
    return `<tr${r.off ? ' class="is-off"' : ''}>
        <td><button type="button" class="cg-check" data-cg-goal="${escapeHtml(r.id)}" aria-pressed="${!r.off}" aria-label="${escapeHtml(t('cgGoalUse').replace('{name}', name))}"><i class="fa-solid fa-check" aria-hidden="true"></i></button></td>
        <td><b>${escapeHtml(name)}</b></td>
        <td class="num"><span class="cg-num cg-num--l"><input type="number" min="0" step="1000" value="${Math.round(r.need)}" data-cg-goal-amount="${escapeHtml(r.id)}" aria-label="${escapeHtml(t('cgGoalAmount').replace('{name}', name))}"${r.off ? ' disabled' : ''}><span>l</span></span>${r.edited ? `<button type="button" class="cg-icon-btn" data-cg-goal-reset="${escapeHtml(r.id)}" aria-label="${escapeHtml(t('cgGoalReset'))}" data-fp-tip="${escapeHtml(t('cgGoalReset'))}"><i class="fa-solid fa-rotate-left" aria-hidden="true"></i></button>` : ''}</td>
        <td class="num">${cgLitres(r.stock)}</td>
        <td class="num"><b>${cgLitres(r.short)}</b>${ref}</td>
        <td class="cg-muted">${escapeHtml(who)}</td>
    </tr>`;
}

function cgGoalsTableHtml(rows) {
    return `<div class="cg-table-wrap"><table class="cg-table">
        <thead><tr><th><span class="cg-sr-only">${escapeHtml(t('cgGoalUseCol'))}</span></th><th>${escapeHtml(t('cgColProduct'))}</th><th class="num">${escapeHtml(t('cgColNeed'))}</th><th class="num">${escapeHtml(t('cgColStock'))}</th><th class="num">${escapeHtml(t('cgColShort'))}</th><th>${escapeHtml(t('cgColFor'))}</th></tr></thead>
        <tbody>${rows.map(cgNeedRowHtml).join('')}</tbody>
    </table></div>`;
}

function cgCustomGoalsHtml(farm, s) {
    const rows = s.goals.custom.map(g => {
        const off = !!s.goals.off[g.id];
        const crop = translateCropName(g.crop);
        const what = g.unit === 'ha' ? t('cgCustomHa') : t('cgCustomLitres');
        return `<tr${off ? ' class="is-off"' : ''}>
            <td><button type="button" class="cg-check" data-cg-goal="${escapeHtml(g.id)}" aria-pressed="${!off}" aria-label="${escapeHtml(t('cgGoalUse').replace('{name}', crop))}"><i class="fa-solid fa-check" aria-hidden="true"></i></button></td>
            <td><b>${escapeHtml(crop)}</b> ${escapeHtml(what)}</td>
            <td class="num"><b>${g.unit === 'ha' ? cgHa(g.amount) : cgLitres(g.amount)}</b></td>
            <td class="cg-muted">${escapeHtml(t('cgCustomGroup').replace('{group}', t('cgGroup_' + g.group)))}</td>
            <td class="num"><button type="button" class="cg-icon-btn" data-cg-custom-remove="${escapeHtml(g.id)}" aria-label="${escapeHtml(t('cgCustomRemove').replace('{crop}', crop))}"><i class="fa-solid fa-trash-can" aria-hidden="true"></i></button></td>
        </tr>`;
    }).join('');
    const crops = genCropPool(s);
    const groups = s.priority.filter(g => g !== 'rotation');
    const form = `<div class="cg-custom-form" role="group" aria-label="${escapeHtml(t('cgCustomAdd'))}">
        <select data-cg-custom="crop" aria-label="${escapeHtml(t('cgCustomCrop'))}">${crops.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(translateCropName(c))}</option>`).join('')}</select>
        <span class="cg-num cg-num--l"><input type="number" min="0" step="0.1" data-cg-custom="amount" aria-label="${escapeHtml(t('cgCustomAmount'))}" placeholder="0"></span>
        <select data-cg-custom="unit" aria-label="${escapeHtml(t('cgCustomUnit'))}"><option value="ha">${escapeHtml(t('cgCustomUnitHa'))}</option><option value="l">${escapeHtml(t('cgCustomUnitL'))}</option></select>
        <select data-cg-custom="group" aria-label="${escapeHtml(t('cgCustomGroupPick'))}">${groups.map(g => `<option value="${g}"${g === 'sale' ? ' selected' : ''}>${escapeHtml(t('cgGroup_' + g))}</option>`).join('')}</select>
        <button type="button" class="btn btn--sm btn--dashed" data-cg-custom-add><i class="fa-solid fa-plus" aria-hidden="true"></i> ${escapeHtml(t('cgCustomAdd'))}</button>
    </div>`;
    return `<section class="cg-card cg-goalgroup">
        <h3 class="cg-group-title"><span class="cg-prio-num"><i class="fa-solid fa-user" aria-hidden="true"></i></span> ${escapeHtml(t('cgCustomTitle'))}</h3>
        <p class="cg-card-hint">${escapeHtml(t('cgCustomHint'))}</p>
        ${rows ? `<div class="cg-table-wrap"><table class="cg-table"><tbody>${rows}</tbody></table></div>` : ''}
        ${form}
    </section>`;
}

function cgGoalsHtml(farm, s, needs) {
    const info = cgGroupInfo(farm);
    const groups = s.priority.filter(g => needs.some(r => r.group === g)).map(g => {
        const pos = s.priority.filter(x => info[x].available).indexOf(g);
        return `<section class="cg-card cg-goalgroup">
            <h3 class="cg-group-title"><span class="cg-prio-num">${pos >= 0 ? pos + 1 : '–'}</span><i class="fa-solid ${CG_GROUP_ICONS[g]}" aria-hidden="true"></i> ${escapeHtml(t('cgGroup_' + g))}</h3>
            ${cgGoalsTableHtml(needs.filter(r => r.group === g))}
        </section>`;
    }).join('');
    const unknown = (farm.productionsUnknown || []).map(p => `<p class="cg-warn"><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i><span>${t('cgUnknownRecipe').replace('{name}', `<b>${escapeHtml(p.name)}</b>`)}</span></p>`).join('');
    const empty = needs.length ? '' : `<p class="cg-empty">${escapeHtml(t('cgNoNeeds'))}</p>`;
    return `${cgSourcesNote(farm)}${unknown}${groups}${empty}${cgCustomGoalsHtml(farm, s)}`;
}

// --- Step 3: the proposal ---------------------------------------------------------------
// How the list of fields is grouped ('goal' | 'crop'), and the rows opened.
let cgGroupBy = 'goal';
const cgOpenRows = new Set();
// Fields the generator didn't plan: listed folded at the end.
const CG_KEPT_REASONS = ['off', 'growing', 'hand', 'leaseEnd', 'outside', 'perennial'];

// The proposal of the first season planned.
function cgCurrentProposal(farm, s) {
    return cgPlan(farm, s)[0];
}
// Which season of a plan over several the proposal shows (0 = the first).
let cgSeasonIdx = 0;

function cgGoalLabel(g, s) {
    if (!g.custom) return cgResourceLabel(g.res);
    return translateCropName(g.crop) + (g.unit === 'ha' ? ' · ' + t('cgCustomHa') + ' ' + cgHa(g.need) : '');
}

function cgGoalAmount(g, v) {
    return g.unit === 'ha' ? cgHa(v) : cgLitres(v);
}

// The goals that needed land when the proposal began: { g, want, got, pct, left }.
function cgCoverage(p) {
    return p.goals.map(g => {
        const want = g.need - g.stock;
        if (!(want > cgEnough(g))) return null;
        const got = g.fixed + g.planned;
        return { g, want, got, pct: Math.round(got / want * 100), left: Math.max(0, want - got) };
    }).filter(Boolean);
}

function cgProblemText(x, p, s, farm) {
    const g = x.goal && p.goals.find(v => v.id === x.goal);
    const name = g ? cgGoalLabel(g, s) : '';
    const left = g ? cgGoalAmount(g, x.left) : '';
    if (x.kind === 'fallow') {
        const row = p.rows.find(r => r.key === x.field);
        return t('cgProblemFallow').replace('{field}', row ? row.label : '');
    }
    if (x.kind === 'red') {
        const row = p.rows.find(r => r.key === x.field);
        return t('cgProblemRed').replace('{field}', row ? row.label : '').replace('{text}', x.text);
    }
    if (x.kind === 'nocrop') return t(x.crop ? 'cgProblemNoCropExcluded' : 'cgProblemNoCrop').replace('{goal}', name).replace('{crop}', x.crop ? translateCropName(x.crop) : '');
    return t('cgProblem_' + x.kind).replace('{goal}', name).replace('{left}', left)
        .replace('{pct}', s.rules.maxSharePct).replace('{ha}', cgHa(p.limitHa));
}

function cgWhyText(r, p, s, farm) {
    const g = r.goal && p.goals.find(v => v.id === r.goal);
    if (r.reason === 'need' && g) {
        const consumers = g.custom ? '' : (cgFarmNeeds(farm, s).find(n => n.id === g.id) || { consumers: [] }).consumers.map(c => c.name).join(', ');
        let text = g.custom ? t('cgWhyCustom').replace('{goal}', cgGoalLabel(g, s)) : t('cgWhyNeed').replace('{goal}', cgGoalLabel(g, s)).replace('{who}', consumers);
        if (r.overHa > 0.05) text += ' · ' + t('cgWhyOver').replace('{ha}', cgHa(r.overHa));
        return text;
    }
    if (r.reason === 'margin') return t('cgWhyMargin').replace('{money}', r.margin !== null ? finMoney(r.margin) : '—');
    if (r.reason === 'leaseEnd') return t('cgLeaseUntil').replace('{season}', (cgFields(farm, s).find(x => x.key === r.key) || {}).leaseUntil);
    return t('cgWhy_' + r.reason);
}

// "April", not "APRIL".
function cgMonthText(month) {
    const m = String(translateMonth(month) || '').toLocaleLowerCase(FIN_LOCALE());
    return m.charAt(0).toLocaleUpperCase(FIN_LOCALE()) + m.slice(1);
}

function cgCropText(crop) {
    return crop ? translateCropName(crop) : t('cgFallow');
}

// readOnly: a later season of a plan over several — it follows from the first.
function cgFieldRowHtml(r, p, s, farm, readOnly) {
    const open = cgOpenRows.has(r.key);
    const kept = CG_KEPT_REASONS.includes(r.reason);
    const warn = r.warnings[0];
    const same = cropOrderKey(r.planned) === cropOrderKey(r.to);
    const crop = `<span class="cg-fcrop">${r.planned || !same ? `<span class="cg-from">${r.planned ? escapeHtml(translateCropName(r.planned)) : '—'}</span><i class="fa-solid ${same ? 'fa-equals' : 'fa-arrow-right'}" aria-hidden="true"></i>` : ''}<b class="fill-label">${fillIconHtml(r.to)}${escapeHtml(cgCropText(r.to))}</b></span>`;
    const why = warn && !kept
        ? `<span class="cg-fwhy"><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> ${escapeHtml(warn.text)}</span>`
        : `<span class="cg-fwhy">${escapeHtml(cgWhyText(r, p, s, farm))}${r.nKg > 0 ? ` · <span class="cg-plus">${escapeHtml(t('cgWhyN').replace('{kg}', r.nKg).replace('{crop}', rcrCropName(r.nFrom)))}</span>` : ''}</span>`;
    const sow = `<span class="cg-fsow">${r.sow ? escapeHtml(cgMonthText(r.sow)) : '—'}</span>`;
    const mine = r.reason === 'locked' || r.reason === 'manual';
    const lock = kept || readOnly ? '' : `<button type="button" class="cg-icon-btn${mine ? ' is-locked' : ''}" data-cg-lock="${escapeHtml(r.key)}" data-cg-crop-to="${escapeHtml(r.to)}" aria-pressed="${mine}" aria-label="${escapeHtml(t(mine ? 'cgUnlock' : 'cgLock').replace('{field}', r.label))}" data-fp-tip="${escapeHtml(t(mine ? 'cgUnlock' : 'cgLock').replace('{field}', r.label))}"><i class="fa-solid ${mine ? 'fa-lock' : 'fa-lock-open'}" aria-hidden="true"></i></button>`;
    const more = kept || readOnly || !r.alts.length ? '' : `<button type="button" class="cg-icon-btn" data-cg-open="${escapeHtml(r.key)}" aria-expanded="${open}" aria-label="${escapeHtml(t('cgOtherCrops').replace('{field}', r.label))}"><i class="fa-solid ${open ? 'fa-chevron-up' : 'fa-chevron-down'}" aria-hidden="true"></i></button>`;
    const detail = open && r.alts.length ? `<div class="cg-fdetail">
        ${r.warnings.length > 1 ? `<div class="cg-why">${r.warnings.map(w => `<div><span class="cg-k">${escapeHtml(t('cgRotation'))}</span><span>${escapeHtml(w.text)}</span></div>`).join('')}</div>` : '<div></div>'}
        <div class="cg-alts"><span class="cg-k">${escapeHtml(t('cgInstead'))}</span>${r.alts.map(o => {
            const g = o.goal && p.goals.find(v => v.id === o.goal);
            const sub = g ? cgGoalAmount(g, o.got) : t('cgAltMargin').replace('{money}', finMoney(o.margin));
            return `<button type="button" class="cg-alt" data-cg-pick="${escapeHtml(r.key)}" data-cg-pick-crop="${escapeHtml(o.crop)}"><span class="fill-label">${fillIconHtml(o.crop)}${escapeHtml(translateCropName(o.crop))}</span> <small>${escapeHtml(sub)}</small></button>`;
        }).join('')}</div>
    </div>` : '';
    return `<div class="cg-frow${warn && !kept ? ' cg-frow--warn' : ''}${open ? ' is-open' : ''}">
        <span class="cg-fnum">${escapeHtml(r.label)}</span><span class="cg-fha">${cgHa(r.area)}</span>
        ${crop}${why}${sow}<span class="cg-factions">${lock}${more}</span>${detail}
    </div>`;
}

function cgFieldListHtml(p, s, farm, readOnly) {
    const kept = p.rows.filter(r => CG_KEPT_REASONS.includes(r.reason));
    const planned = p.rows.filter(r => !CG_KEPT_REASONS.includes(r.reason));
    const groups = [];
    if (cgGroupBy === 'crop') {
        const crops = [...new Set(planned.map(r => r.to))].sort((a, b) => planned.filter(r => r.to === b).reduce((n, r) => n + r.area, 0) - planned.filter(r => r.to === a).reduce((n, r) => n + r.area, 0));
        crops.forEach(c => groups.push({ title: cgCropText(c), icon: 'fa-wheat-awn', rows: planned.filter(r => r.to === c) }));
    } else {
        const groupOf = r => {
            if (r.reason === 'manual' || r.reason === 'locked') return 'mine';
            if (r.reason === 'need') return (p.goals.find(g => g.id === r.goal) || {}).group || 'sale';
            return r.reason === 'cycle' || r.reason === 'fallow' ? 'rotation' : 'sale';
        };
        ['mine', ...s.priority].forEach(g => {
            const rows = planned.filter(r => groupOf(r) === g);
            if (rows.length) groups.push({ title: g === 'mine' ? t('cgGroupMine') : t('cgGroup_' + g), icon: g === 'mine' ? 'fa-user' : CG_GROUP_ICONS[g], rows });
        });
    }
    const head = (title, icon, rows) => `<h4 class="cg-fgroup"><i class="fa-solid ${icon}" aria-hidden="true"></i> ${escapeHtml(title)} <span>${escapeHtml(t('cgFieldsCount').replace('{n}', rows.length).replace('{ha}', cgHa(rows.reduce((n, r) => n + r.area, 0))))}</span></h4>`;
    const body = groups.map(g => head(g.title, g.icon, g.rows) + g.rows.map(r => cgFieldRowHtml(r, p, s, farm, readOnly)).join('')).join('');
    const why = [...new Set(kept.map(r => t('cgKept_' + r.reason)))].join(', ');
    const keptHtml = kept.length ? `<details class="cg-fkept"><summary>${escapeHtml(t('cgKeptTitle').replace('{n}', kept.length).replace('{ha}', cgHa(kept.reduce((n, r) => n + r.area, 0))))} <span class="cg-muted">(${escapeHtml(why)})</span></summary>
        ${kept.map(r => cgFieldRowHtml(r, p, s, farm, true)).join('')}</details>` : '';
    const empty = planned.length ? '' : `<p class="cg-empty cg-fields-empty">${escapeHtml(t('cgNoFieldsPlanned'))}</p>`;
    return `<section class="cg-card cg-fields">${body}${empty}${keptHtml}</section>`;
}

// A plan over several seasons: field × season, and which season to look at.
function cgSeasonsHtml(plans, idx) {
    const cell = r => {
        const kept = CG_KEPT_REASONS.includes(r.reason);
        const tip = cgCropText(r.to) + (r.changed ? ' · ' + t('cgChangedTip') : '');
        return `<td><span class="rotation-cell cg-scell${r.to ? '' : ' is-empty'}${kept ? ' is-kept' : ''}" style="--crop-color:${rotationCropColor(r.to)}" data-fp-tip="${escapeHtml(tip)}">${r.changed ? '<i class="fa-solid fa-wand-magic-sparkles" aria-hidden="true"></i> ' : ''}${escapeHtml(cgCropText(r.to))}</span></td>`;
    };
    const rows = plans[0].rows.map(r0 => `<tr><th scope="row">${escapeHtml(r0.label)}</th>${plans.map(p => cell(p.rows.find(r => r.key === r0.key))).join('')}</tr>`).join('');
    const seg = plans.map((p, i) => `<button type="button" class="view-tab${i === idx ? ' is-active' : ''}" data-cg-season="${i}" aria-pressed="${i === idx}">${escapeHtml(t('season') + ' ' + p.season)}</button>`).join('');
    return `<section class="cg-card">
        ${cgCardHead('fa-table-cells', t('cgSeasonsTitle'), escapeHtml(t('cgSeasonsHint')))}
        <div class="cg-table-wrap"><table class="cg-table cg-seasons"><thead><tr><th>${escapeHtml(t('cgColField'))}</th>${plans.map(p => `<th>${escapeHtml(t('season') + ' ' + p.season)}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div>
        <div class="view-tabs cg-seg" role="group" aria-label="${escapeHtml(t('cgSeasonPick'))}">${seg}</div>
    </section>`;
}

function cgProposalHtml(farm, s, p, plans) {
    const cover = cgCoverage(p);
    const done = cover.filter(c => c.left <= cgEnough(c.g)).length;
    const season = t('cgProposalSeason').replace('{season}', p.season);
    const kpis = `<div class="cg-summary">
        <div class="cg-kpi"><span class="cg-kpi-val">${cgNum(p.usedHa, 1)}<small> ha</small></span><span class="cg-kpi-lab">${escapeHtml(t('cgKpiLand').replace('{ha}', cgHa(p.limitHa)))}</span></div>
        <div class="cg-kpi"><span class="cg-kpi-val">${done}<small> / ${cover.length}</small></span><span class="cg-kpi-lab">${escapeHtml(t('cgKpiGoals'))}</span></div>
        <div class="cg-kpi"><span class="cg-kpi-val">${escapeHtml(finMoney(p.revenue))}</span><span class="cg-kpi-lab">${escapeHtml(t('cgKpiRevenue'))}</span></div>
    </div>`;
    const bars = cover.map(c => {
        const short = c.left > cgEnough(c.g);
        const ha = short && c.g.res && !c.g.custom ? (cgFarmNeeds(farm, s).find(n => n.id === c.g.id) || {}) : null;
        const about = ha && ha.refHa && ha.short > 0 ? ' ≈ ' + cgHa(ha.refHa * c.left / ha.short) : '';
        return `<li${short ? ' class="is-short"' : ''}><span class="cg-cover-name">${escapeHtml(cgGoalLabel(c.g, s))}</span>
            <span class="cg-bar" role="img" aria-label="${c.pct}%"><span class="cg-bar-fill" style="width:${Math.min(100, Math.max(0, c.pct))}%"></span></span>
            <span class="cg-cover-val">${c.pct > 200 ? '&gt; 200%' : c.pct + '%'}${short ? `<small>${escapeHtml(t('cgShortBy').replace('{left}', cgGoalAmount(c.g, c.left)) + about)}</small>` : ''}</span></li>`;
    }).join('');
    const mix = Object.entries(p.byCrop).filter(([, ha]) => ha > 0).sort((a, b) => b[1] - a[1]);
    const mixHtml = mix.length ? `<div class="cg-cropmix" role="img" aria-label="${escapeHtml(t('cgCropMix') + ': ' + mix.map(([c, ha]) => translateCropName(c) + ' ' + cgHa(ha)).join(', '))}">${mix.map(([c, ha]) => `<span style="flex:${ha.toFixed(2)};--crop-color:${rotationCropColor(c)}" data-fp-tip="${escapeHtml(translateCropName(c) + ' · ' + cgHa(ha))}">${escapeHtml(translateCropName(c))} ${cgNum(ha, 1)}</span>`).join('')}</div>` : '';
    const coverCard = `<section class="cg-card">
        ${cgCardHead('fa-bullseye', t('cgCoverTitle'), escapeHtml(season))}
        ${cover.length ? `<ul class="cg-cover">${bars}</ul>` : `<p class="cg-card-hint">${escapeHtml(t('cgCoverNone'))}</p>`}
        ${mixHtml}
    </section>`;
    const problems = p.problems.map(x => cgProblemText(x, p, s, farm));
    const alert = problems.length ? `<div class="cg-alert" role="status"><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i><div><b>${escapeHtml(t('cgProblemsCount').replace('{n}', problems.length))}</b><ul>${problems.map(x => `<li>${escapeHtml(x)}</li>`).join('')}</ul></div></div>` : '';
    const seg = ['goal', 'crop'].map(v => `<button type="button" class="view-tab${cgGroupBy === v ? ' is-active' : ''}" data-cg-groupby="${v}" aria-pressed="${cgGroupBy === v}">${escapeHtml(t('cgGroupBy_' + v))}</button>`).join('');
    const multi = plans && plans.length > 1;
    const readOnly = multi && p !== plans[0];
    const note = readOnly ? `<p class="cg-note"><i class="fa-solid fa-circle-info" aria-hidden="true"></i><span>${escapeHtml(t('cgLaterSeasonNote'))}</span></p>` : '';
    return `${multi ? cgSeasonsHtml(plans, plans.indexOf(p)) : ''}${kpis}${coverCard}${alert}${note}
        <div class="cg-listbar"><h3 class="cg-card-title"><i class="fa-solid fa-map-location-dot" aria-hidden="true"></i> ${escapeHtml(t('cgFieldsTitle'))}</h3>
        <div class="view-tabs cg-seg" role="group" aria-label="${escapeHtml(t('cgGroupByLabel'))}">${seg}</div></div>
        ${cgFieldListHtml(p, s, farm, readOnly)}`;
}

// --- Step 4: apply ----------------------------------------------------------------------
function cgUseText(use) {
    if (!use) return '—';
    if (use === 'straw') return t('cgUseStraw');
    const key = 'feedUse_' + use;
    return t(key) === key ? use : t(key);
}

function cgWhereText(p) {
    if (p.offset === 0) return t('cgWhere_this');
    if (p.offset === 1) return t('cgWhere_next');
    return t('cgWhere_later');
}

function cgApplyHtml(farm, s, plans) {
    const undo = cgUndoInfo(farm);
    const undoHtml = undo ? `<div class="cg-undo" role="status"><i class="fa-solid fa-rotate-left" aria-hidden="true"></i>
        <span>${escapeHtml(t('cgAppliedAt').replace('{date}', new Date(undo.at).toLocaleString(FIN_LOCALE())).replace('{n}', undo.fields.length))}</span>
        <button type="button" class="btn btn--sm btn--secondary" data-cg-undo>${escapeHtml(t('cgUndo'))}</button></div>` : '';
    const changes = cgChanges(plans);
    if (!changes.length) return `${undoHtml}<section class="cg-card"><p class="cg-empty">${escapeHtml(t('cgNoChanges'))}</p></section>`;
    const sections = changes.map(c => `<section class="cg-card">
        ${cgCardHead('fa-list-check', t('cgApplySeason').replace('{season}', c.p.season).replace('{n}', c.rows.length), escapeHtml(cgWhereText(c.p)))}
        <div class="cg-table-wrap"><table class="cg-table cg-diff">
            <thead><tr><th>${escapeHtml(t('cgColField'))}</th><th class="num">ha</th><th>${escapeHtml(t('cgColNow'))}</th><th><span class="cg-sr-only">→</span></th><th>${escapeHtml(t('cgColAfter'))}</th><th>${escapeHtml(t('cgColFeedUse'))}</th></tr></thead>
            <tbody>${c.rows.map(r => `<tr><td><b>${escapeHtml(r.label)}</b></td><td class="num">${cgNum(r.area, 1)}</td>
                <td class="cg-muted">${r.planned ? escapeHtml(translateCropName(r.planned)) : '—'}</td><td><i class="fa-solid fa-arrow-right" aria-hidden="true"></i></td>
                <td><b class="fill-label">${fillIconHtml(r.to)}${escapeHtml(cgCropText(r.to))}</b>${r.sow ? ` <span class="cg-muted">· ${escapeHtml(cgMonthText(r.sow))}</span>` : ''}</td>
                <td>${escapeHtml(cgUseText(cgFeedUse(c.p, r)))}</td></tr>`).join('')}</tbody>
        </table></div>
    </section>`).join('');
    return `${undoHtml}<p class="cg-note"><i class="fa-solid fa-shield-halved" aria-hidden="true"></i><span>${escapeHtml(t('cgApplyNote'))}</span></p>${sections}`;
}

// --- The view -------------------------------------------------------------------------
function renderCropGeneratorPanel(titleEl, bodyEl) {
    titleEl.textContent = t('cgTitle');
    const farm = getCurrentFarm();
    if (!farm) { bodyEl.innerHTML = ''; return; }
    const s = getCropGenSettings(farm);
    const fields = cgFields(farm, s);
    const land = cgLand(farm, s, fields);
    const needs = cgFarmNeeds(farm, s);
    const goals = cgActiveGoalCount(farm, s, needs);
    const plans = s.step >= 2 ? cgPlan(farm, s) : null;
    if (plans && !(cgSeasonIdx < plans.length)) cgSeasonIdx = 0;
    const p = plans ? plans[cgSeasonIdx] : null;
    const changed = plans ? new Set(cgChanges(plans).flatMap(c => c.rows.map(r => r.key))).size : 0;
    const subs = [
        t('cgStepSubSettings').replace('{ha}', cgHa(land.limitHa)),
        t('cgStepSubGoals').replace('{n}', goals),
        plans ? t('cgStepSubProposal').replace('{n}', plans[0].rows.filter(r => !CG_KEPT_REASONS.includes(r.reason)).length).replace('{w}', plans.reduce((n, x) => n + x.problems.length, 0)) : '',
        plans ? t('cgStepSubApply').replace('{n}', changed) : ''
    ];
    let page = '', info = subs[s.step];
    if (s.step === 0) page = cgSettingsHtml(farm, s);
    else if (s.step === 1) page = cgGoalsHtml(farm, s, needs);
    else if (s.step === 2) {
        page = cgProposalHtml(farm, s, p, plans);
        const cover = cgCoverage(p);
        info = t('cgProposalInfo').replace('{used}', cgNum(p.usedHa, 1)).replace('{ha}', cgHa(p.limitHa))
            .replace('{done}', cover.filter(c => c.left <= cgEnough(c.g)).length).replace('{all}', cover.length);
    }
    else page = cgApplyHtml(farm, s, plans);
    bodyEl.innerHTML = `<div class="cg-view">
        <p class="cg-lead">${escapeHtml(t('cgLead'))}</p>
        ${cgStepsHtml(s, subs)}
        <div class="cg-page" data-cg-page="${CG_STEPS[s.step]}">${page}</div>
        ${cgActionBarHtml(s, info, changed)}
    </div>`;
}

// Opens the generator (at a step, when given).
function openCropGenerator(step) {
    const farm = getCurrentFarm();
    if (farm && step !== undefined) {
        getCropGenSettings(farm).step = Math.max(0, CG_STEPS.indexOf(step));
        saveFarmData(farm, { touch: false });
    }
    showPlannerView('cropgenerator');
}

function cgGoToStep(step) {
    const farm = getCurrentFarm();
    if (!farm) return;
    const s = getCropGenSettings(farm);
    if (!(step >= 0 && step < CG_STEPS.length) || step === s.step) return;
    s.step = step;
    saveFarmData(farm, { touch: false });
    openHubPanel('cropgenerator');
    if (hubView) hubView.scrollTop = 0;
    const current = document.querySelector('.cg-step.is-current');
    if (current) current.focus();
}

// "Apply in the plan": made again on the farm as saved now (a sync may have
// come in meanwhile), written, and the plan views drawn again.
function cgApplyNow() {
    const shown = getCurrentFarm();
    const farm = shown && reloadFarm(shown.id);
    if (!farm) return;
    const n = cgApply(farm, cgPlan(farm, getCropGenSettings(farm)));
    if (!n) return;
    saveFarmData(farm);
    renderSeasonView();
    openHubPanel('cropgenerator');
    showAutoSyncToast(t('cgAppliedToast').replace('{n}', n), 3000);
}

async function cgUndoNow() {
    const shown = getCurrentFarm();
    const undo = cgUndoInfo(shown);
    if (!undo) return;
    const ok = await showConfirm({
        title: t('cgUndoTitle'),
        body: t('cgUndoBody').replace('{n}', undo.fields.length).replace('{date}', new Date(undo.at).toLocaleString(FIN_LOCALE())),
        confirmText: t('cgUndo'), icon: 'fa-rotate-left'
    });
    if (ok !== true) return;
    const farm = reloadFarm(shown.id);
    if (!farm || !cgUndo(farm)) return;
    saveFarmData(farm);
    renderSeasonView();
    openHubPanel('cropgenerator');
    showAutoSyncToast(t('cgUndoneToast'), 2500);
}

// A change to the settings: saved, and the view drawn again where it was.
function cgChanged(farm) {
    saveFarmData(farm);
    rerenderKeepingFocus(() => openHubPanel('cropgenerator'));
}

(function wireCropGenerator() {
    const body = document.getElementById('hub-panel-body');
    if (!body) return;
    const ctx = () => { const farm = getCurrentFarm(); return farm ? { farm, s: getCropGenSettings(farm) } : null; };

    body.addEventListener('click', e => {
        // "Plan it in the generator" on a feed planner tile that is short.
        if (e.target.closest('.feed-to-generator')) { openCropGenerator('goals'); return; }
        if (!e.target.closest('.cg-view')) return;
        const el = e.target.closest('button');
        if (!el || el.disabled) return;
        const d = el.dataset;
        if (d.cgStep !== undefined) return cgGoToStep(parseInt(d.cgStep, 10));
        if (d.cgGo !== undefined) return cgGoToStep(parseInt(d.cgGo, 10));
        const c = ctx();
        if (!c) return;
        const { farm, s } = c;
        if (d.cgSeason !== undefined) { cgSeasonIdx = parseInt(d.cgSeason, 10) || 0; return rerenderKeepingFocus(() => openHubPanel('cropgenerator')); }
        if (d.cgApply !== undefined) return cgApplyNow();
        if (d.cgUndo !== undefined) return cgUndoNow();
        if (d.cgGroupby) { cgGroupBy = d.cgGroupby; return rerenderKeepingFocus(() => openHubPanel('cropgenerator')); }
        if (d.cgOpen) {
            if (cgOpenRows.has(d.cgOpen)) cgOpenRows.delete(d.cgOpen); else cgOpenRows.add(d.cgOpen);
            return rerenderKeepingFocus(() => openHubPanel('cropgenerator'));
        }
        if (d.cgLock) {
            if (s.locks[d.cgLock] !== undefined || s.manual[d.cgLock] !== undefined) { delete s.locks[d.cgLock]; delete s.manual[d.cgLock]; }
            else s.locks[d.cgLock] = d.cgCropTo || '';
            return cgChanged(farm);
        }
        if (d.cgPick) {
            delete s.locks[d.cgPick];
            s.manual[d.cgPick] = d.cgPickCrop;
            return cgChanged(farm);
        }
        if (d.cgPrio) { if (cgMovePriority(s, d.cgPrio, parseInt(d.cgBy, 10))) cgChanged(farm); return; }
        if (d.cgField) {
            if (s.offFields[d.cgField]) delete s.offFields[d.cgField]; else s.offFields[d.cgField] = true;
            return cgChanged(farm);
        }
        if (d.cgPeriod) { s.period = d.cgPeriod; return cgChanged(farm); }
        if (d.cgRule) { s.rules[d.cgRule] = !s.rules[d.cgRule]; return cgChanged(farm); }
        if (d.cgCrop) {
            const i = s.excluded.indexOf(d.cgCrop);
            if (i >= 0) s.excluded.splice(i, 1); else s.excluded.push(d.cgCrop);
            return cgChanged(farm);
        }
        if (d.cgCrops) { s.excluded = d.cgCrops === 'all' ? [] : genCropPool(null).slice(); return cgChanged(farm); }
        if (d.cgLimitAdd !== undefined) {
            const pick = body.querySelector('[data-cg-limit-pick]');
            if (pick && pick.value) { s.cropLimits[pick.value] = 1; cgChanged(farm); }
            return;
        }
        if (d.cgLimitRemove) { delete s.cropLimits[d.cgLimitRemove]; return cgChanged(farm); }
        if (d.cgGoal) {
            if (s.goals.off[d.cgGoal]) delete s.goals.off[d.cgGoal]; else s.goals.off[d.cgGoal] = true;
            return cgChanged(farm);
        }
        if (d.cgGoalReset) { delete s.goals.amounts[d.cgGoalReset]; return cgChanged(farm); }
        if (d.cgCustomRemove) { if (cgRemoveCustomGoal(s, d.cgCustomRemove)) cgChanged(farm); return; }
        if (d.cgCustomAdd !== undefined) {
            const val = k => (body.querySelector(`[data-cg-custom="${k}"]`) || {}).value;
            const amount = parseFloat(String(val('amount') || '').replace(',', '.'));
            if (!(amount > 0)) { const a = body.querySelector('[data-cg-custom="amount"]'); if (a) a.focus(); return; }
            if (cgAddCustomGoal(s, val('crop'), amount, val('unit'), val('group'))) cgChanged(farm);
        }
    });

    body.addEventListener('change', e => {
        const el = e.target;
        if (!el.closest || !el.closest('.cg-view')) return;
        const c = ctx();
        if (!c) return;
        const { farm, s } = c;
        const d = el.dataset;
        const num = () => parseFloat(String(el.value).replace(',', '.'));
        if (d.cgLimit !== undefined || d.cgLimitNum !== undefined) {
            const v = num();
            const picked = cgLand(farm, s).pickedHa;
            s.limitHa = !(v >= 0) || v >= picked - 0.05 ? null : Math.round(v * 10) / 10;
            return cgChanged(farm);
        }
        if (d.cgSeasons !== undefined) { s.seasons = parseInt(el.value, 10); return cgChanged(farm); }
        if (d.cgRuleNum) {
            const v = num();
            if (v >= 0) s.rules[d.cgRuleNum] = v;
            getCropGenSettings(farm);
            return cgChanged(farm);
        }
        if (d.cgLimitCrop) {
            const v = num();
            if (v > 0) s.cropLimits[d.cgLimitCrop] = Math.round(v * 10) / 10; else delete s.cropLimits[d.cgLimitCrop];
            return cgChanged(farm);
        }
        if (d.cgGoalAmount) {
            const v = num();
            if (v > 0) s.goals.amounts[d.cgGoalAmount] = Math.round(v); else delete s.goals.amounts[d.cgGoalAmount];
            return cgChanged(farm);
        }
    });

    // The range slider shows its value in the number box while it moves.
    body.addEventListener('input', e => {
        if (!e.target.matches || !e.target.matches('[data-cg-limit]')) return;
        const box = body.querySelector('[data-cg-limit-num]');
        if (box) box.value = parseFloat(e.target.value).toFixed(1);
    });

    // Priorities can be dragged into a new order too.
    let dragged = null;
    body.addEventListener('dragstart', e => {
        const li = e.target.closest && e.target.closest('.cg-prio-item[draggable="true"]');
        if (!li) return;
        dragged = li.dataset.cgGroup;
        li.classList.add('is-dragging');
        e.dataTransfer.effectAllowed = 'move';
    });
    body.addEventListener('dragover', e => {
        const li = dragged && e.target.closest && e.target.closest('.cg-prio-item[draggable="true"]');
        if (!li) return;
        e.preventDefault();
        body.querySelectorAll('.cg-prio-item.is-drop').forEach(x => x.classList.remove('is-drop'));
        li.classList.add('is-drop');
    });
    body.addEventListener('drop', e => {
        const li = dragged && e.target.closest && e.target.closest('.cg-prio-item[draggable="true"]');
        if (!li) return;
        e.preventDefault();
        const c = ctx();
        const to = li.dataset.cgGroup;
        if (c && to !== dragged) {
            const from = c.s.priority.indexOf(dragged);
            c.s.priority.splice(from, 1);
            c.s.priority.splice(c.s.priority.indexOf(to) + (from <= c.s.priority.indexOf(to) ? 1 : 0), 0, dragged);
            cgChanged(c.farm);
        }
        dragged = null;
    });
    body.addEventListener('dragend', () => {
        dragged = null;
        body.querySelectorAll('.cg-prio-item.is-dragging, .cg-prio-item.is-drop').forEach(x => x.classList.remove('is-dragging', 'is-drop'));
    });
})();
