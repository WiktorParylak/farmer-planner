// Crop generator — the view: its own item in the sidebar, a wizard in four
// steps (settings, goals, proposal, apply) with a bar of steps on top and the
// actions at the bottom. The logic is in crop-generator-core.js.
// Loaded after crop-generator-core.js.

function cgStepLabel(i) {
    return t('cgStep_' + CG_STEPS[i]);
}

function cgStepsHtml(s) {
    return `<ol class="cg-steps" aria-label="${escapeHtml(t('cgStepsLabel'))}">${CG_STEPS.map((k, i) => {
        const state = i < s.step ? ' is-done' : i === s.step ? ' is-current' : '';
        return `<li><button type="button" class="cg-step${state}" data-cg-step="${i}"${i === s.step ? ' aria-current="step"' : ''}>
            <span class="cg-step-num" aria-hidden="true">${i + 1}</span>
            <span class="cg-step-text"><span class="cg-step-name">${escapeHtml(cgStepLabel(i))}</span></span>
        </button></li>`;
    }).join('')}</ol>`;
}

function cgPageHtml(farm, s) {
    return `<div class="cg-page" data-cg-page="${CG_STEPS[s.step]}"><p class="hub-panel-note">${escapeHtml(t('cgSoon'))}</p></div>`;
}

function cgActionBarHtml(s) {
    const last = s.step === CG_STEPS.length - 1;
    const back = s.step > 0
        ? `<button type="button" class="btn btn--secondary cg-back" data-cg-go="${s.step - 1}"><i class="fa-solid fa-arrow-left" aria-hidden="true"></i> ${escapeHtml(t('cgBack'))}</button>`
        : '';
    const next = last
        ? `<button type="button" class="btn btn--primary btn--lg cg-next" data-cg-apply disabled>${escapeHtml(t('cgApplyPlan'))} <i class="fa-solid fa-check" aria-hidden="true"></i></button>`
        : `<button type="button" class="btn btn--primary btn--lg cg-next" data-cg-go="${s.step + 1}">${escapeHtml(t('cgNextTo').replace('{step}', cgStepLabel(s.step + 1)))} <i class="fa-solid fa-arrow-right" aria-hidden="true"></i></button>`;
    return `<footer class="cg-actionbar">${back}<span class="cg-actionbar-info"></span>${next}</footer>`;
}

function renderCropGeneratorPanel(titleEl, bodyEl) {
    titleEl.textContent = t('cgTitle');
    const farm = getCurrentFarm();
    if (!farm) { bodyEl.innerHTML = ''; return; }
    const s = getCropGenSettings(farm);
    bodyEl.innerHTML = `<div class="cg-view">
        <p class="cg-lead">${escapeHtml(t('cgLead'))}</p>
        ${cgStepsHtml(s)}
        ${cgPageHtml(farm, s)}
        ${cgActionBarHtml(s)}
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

(function wireCropGenerator() {
    const body = document.getElementById('hub-panel-body');
    if (!body) return;
    body.addEventListener('click', e => {
        // "Plan it in the generator" on a feed planner tile that is short.
        if (e.target.closest('.feed-to-generator')) { openCropGenerator('goals'); return; }
        if (!e.target.closest('.cg-view')) return;
        const el = e.target.closest('button');
        if (!el || el.disabled) return;
        if (el.dataset.cgStep !== undefined) return cgGoToStep(parseInt(el.dataset.cgStep, 10));
        if (el.dataset.cgGo !== undefined) return cgGoToStep(parseInt(el.dataset.cgGo, 10));
    });
})();
