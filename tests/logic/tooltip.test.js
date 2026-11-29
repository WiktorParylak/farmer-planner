// The app's own tooltips: the title moves aside while the bubble shows and comes back after.

test('tooltip: hovering an element with a title shows the app\'s bubble', async () => {
    await freshFarm();
    const host = document.createElement('button');
    host.title = 'Line one\nLine two';
    host.textContent = 'x';
    host.style.cssText = 'position:fixed;left:200px;top:200px';
    document.body.appendChild(host);
    try {
        host.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
        assert.ok(!host.hasAttribute('title'), 'no system tooltip while ours shows');
        await wait(FP_TIP_DELAY + 100);
        const bubble = document.getElementById('fp-tooltip');
        assert.ok(bubble && !bubble.hidden, 'the bubble shows');
        assert.strictEqual(bubble.textContent, 'Line one\nLine two');
        const b = bubble.getBoundingClientRect(), h = host.getBoundingClientRect();
        assert.ok(b.bottom <= h.top, 'above the element');
        host.title = 'Changed while shown';
        await wait(20);
        assert.ok(!host.hasAttribute('title'));
        assert.strictEqual(bubble.textContent, 'Changed while shown');
        host.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }));
        assert.ok(bubble.hidden, 'gone when the pointer leaves');
        assert.strictEqual(host.title, 'Changed while shown', 'the title is back');
        assert.ok(!host.hasAttribute('data-fp-tip'));
    } finally { fpTipEnd(); host.remove(); }
});

test('tooltip: charts and drop-downs keep their own', async () => {
    await freshFarm();
    const sel = document.createElement('select');
    sel.title = 'pick';
    document.body.appendChild(sel);
    try {
        sel.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
        assert.strictEqual(sel.title, 'pick');
        assert.strictEqual(fpTip.target, null);
    } finally { sel.remove(); }
});
