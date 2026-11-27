// Tooltips in the app's own style instead of Windows' grey ones. Every
// element keeps its title attribute; while the pointer (or keyboard focus)
// is on it, the text moves to data-fp-tip so the system tooltip stays away,
// and one dark bubble shows it above the element (below when there is no room).
// Nothing else in the code has to know about it, and content drawn later
// works the same.

const fpTip = {
    el: null,        // the bubble
    target: null,    // the element whose title is shown
    timer: null,
    watch: null      // MutationObserver: code that sets a new title while it shows
};

const FP_TIP_DELAY = 350;

function fpTipBubble() {
    if (!fpTip.el) {
        fpTip.el = document.createElement('div');
        fpTip.el.id = 'fp-tooltip';
        fpTip.el.setAttribute('role', 'tooltip');
        fpTip.el.hidden = true;
        document.body.appendChild(fpTip.el);
    }
    return fpTip.el;
}

// The nearest element with a title that should get the app's tooltip.
function fpTipTargetOf(node) {
    const el = node && node.closest ? node.closest('[title], [data-fp-tip]') : null;
    if (!el || el.closest('svg') || el.closest('#fp-tooltip')) return null;
    if (el.tagName === 'SELECT' || el.tagName === 'OPTION' || el.tagName === 'IFRAME') return null;
    const text = el.hasAttribute('data-fp-tip') ? el.getAttribute('data-fp-tip') : el.getAttribute('title');
    return text && text.trim() ? el : null;
}

function fpTipPlace(el, bubble) {
    const r = el.getBoundingClientRect();
    const b = bubble.getBoundingClientRect();
    const gap = 8, edge = 6;
    let top = r.top - b.height - gap;
    let below = false;
    if (top < edge) { top = r.bottom + gap; below = true; }
    let left = r.left + r.width / 2 - b.width / 2;
    left = Math.max(edge, Math.min(left, window.innerWidth - b.width - edge));
    bubble.style.top = `${Math.round(top)}px`;
    bubble.style.left = `${Math.round(left)}px`;
    bubble.classList.toggle('is-below', below);
    // The arrow points at the element's middle even when the bubble is pushed in from an edge.
    const arrow = Math.max(12, Math.min(b.width - 12, r.left + r.width / 2 - left));
    bubble.style.setProperty('--fp-tip-arrow', `${Math.round(arrow)}px`);
}

function fpTipShow(el) {
    const text = el.getAttribute('data-fp-tip');
    if (!text || !el.isConnected) return;
    const bubble = fpTipBubble();
    bubble.textContent = text;
    bubble.hidden = false;
    bubble.classList.remove('is-visible');
    fpTipPlace(el, bubble);
    requestAnimationFrame(() => bubble.classList.add('is-visible'));
}

// Takes the title off the element (so Windows doesn't show its own) and waits a moment.
function fpTipStart(el) {
    if (fpTip.target === el) return;
    fpTipEnd();
    fpTip.target = el;
    if (el.hasAttribute('title')) {
        el.setAttribute('data-fp-tip', el.getAttribute('title'));
        el.removeAttribute('title');
    }
    fpTip.watch = new MutationObserver(() => {
        if (!el.hasAttribute('title')) return;
        el.setAttribute('data-fp-tip', el.getAttribute('title'));
        el.removeAttribute('title');
        if (fpTip.el && !fpTip.el.hidden) fpTipShow(el);
    });
    fpTip.watch.observe(el, { attributes: true, attributeFilter: ['title'] });
    fpTip.timer = setTimeout(() => fpTipShow(el), FP_TIP_DELAY);
}

// Hides the bubble and gives the element its title back.
function fpTipEnd() {
    clearTimeout(fpTip.timer);
    fpTip.timer = null;
    if (fpTip.watch) { fpTip.watch.disconnect(); fpTip.watch = null; }
    const el = fpTip.target;
    fpTip.target = null;
    if (el && el.hasAttribute('data-fp-tip')) {
        if (!el.hasAttribute('title')) el.setAttribute('title', el.getAttribute('data-fp-tip'));
        el.removeAttribute('data-fp-tip');
    }
    if (fpTip.el) {
        fpTip.el.classList.remove('is-visible');
        fpTip.el.hidden = true;
    }
}

(function initTooltips() {
    document.addEventListener('mouseover', e => {
        const el = fpTipTargetOf(e.target);
        if (el) fpTipStart(el);
        else if (fpTip.target && !fpTip.target.contains(e.target)) fpTipEnd();
    });
    document.addEventListener('mouseout', e => {
        if (fpTip.target && !(e.relatedTarget && fpTip.target.contains(e.relatedTarget))) fpTipEnd();
    });
    document.addEventListener('focusin', e => {
        const el = fpTipTargetOf(e.target);
        if (el && el === e.target) fpTipStart(el);
    });
    document.addEventListener('focusout', () => fpTipEnd());
    document.addEventListener('mousedown', () => fpTipEnd(), true);
    document.addEventListener('keydown', () => fpTipEnd(), true);
    document.addEventListener('scroll', () => fpTipEnd(), true);
    window.addEventListener('blur', () => fpTipEnd());
})();
