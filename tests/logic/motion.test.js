// Motion helpers (motion.js): tests run with data-motion="off", so each test
// that wants the motion switches it on for itself and back after.

function withMotion(fn) {
    return async () => {
        delete document.documentElement.dataset.motion;
        try { await fn(); } finally { document.documentElement.dataset.motion = 'off'; }
    };
}

test('motion: test runs have it off, and then everything is instant', async () => {
    assert.strictEqual(document.documentElement.dataset.motion, 'off');
    assert.ok(motionOff());
    const box = document.createElement('div');
    box.innerHTML = '<p>a</p><p>b</p>';
    document.body.appendChild(box);
    try {
        motionStagger(box, 'p');
        assert.ok(![...box.children].some(p => p.classList.contains('stagger-in')), 'no stagger');
        const n = document.createElement('span');
        motionCountUp(n, 10);
        motionCountUp(n, 250);
        assert.strictEqual(n.textContent, '250', 'final number at once');
    } finally { box.remove(); }
});

test('motion: list items get a growing delay, capped', withMotion(async () => {
    if (motionOff()) return;   // Windows' animation effects are off on this computer
    const box = document.createElement('div');
    box.innerHTML = '<p>x</p>'.repeat(20);
    document.body.appendChild(box);
    try {
        motionStagger(box, 'p');
        const ps = [...box.children];
        assert.ok(ps.every(p => p.classList.contains('stagger-in')));
        assert.strictEqual(ps[3].style.getPropertyValue('--i'), '3');
        assert.strictEqual(ps[19].style.getPropertyValue('--i'), String(MOTION_STAGGER_MAX));
    } finally { box.remove(); }
}));

test('motion: a number counts to the exact new value', withMotion(async () => {
    if (motionOff()) return;
    const n = document.createElement('span');
    document.body.appendChild(n);
    try {
        motionCountUp(n, 100, v => Math.round(v) + ' €');
        assert.strictEqual(n.textContent, '100 €', 'first value at once');
        motionCountUp(n, 1234, v => Math.round(v) + ' €');
        assert.strictEqual(n.textContent, '100 €', 'starts from the old value');
        await wait(MOTION_COUNT_MS + 200);
        assert.strictEqual(n.textContent, '1234 €');
    } finally { n.remove(); }
}));

test('motion: the tab pill sits under the active tab and follows it', withMotion(async () => {
    const row = document.createElement('div');
    row.className = 'view-tabs motion-test-tabs';
    row.innerHTML = '<button type="button" class="view-tab is-active">One</button><button type="button" class="view-tab">Second tab</button>';
    document.body.appendChild(row);
    try {
        motionTabsScan();
        const thumb = row.querySelector('.seg-thumb');
        assert.ok(thumb, 'pill added');
        const [a, b] = row.querySelectorAll('.view-tab');
        assert.strictEqual(thumb.style.width, a.offsetWidth + 'px');
        a.classList.remove('is-active');
        b.classList.add('is-active');
        motionTabsScan();
        assert.strictEqual(thumb.style.width, b.offsetWidth + 'px');
        assert.strictEqual(thumb.style.transform, `translate(${b.offsetLeft}px, ${b.offsetTop}px)`);
        assert.strictEqual(row.querySelectorAll('.seg-thumb').length, 1, 'one pill');
    } finally { row.remove(); }
}));

test('motion: opening Finance draws its chart and counts its numbers to their values', async () => {
    await freshFarm();
    showPlannerView('finance');
    const hub = document.getElementById('hub-view');
    const value = hub.querySelector('.fin-kpi-value[data-count-fmt="money"]');
    assert.ok(value, 'balance shown');
    assert.strictEqual(value.textContent, finMoney(Number(value.dataset.count)));
    showPlannerView('plan');
});
