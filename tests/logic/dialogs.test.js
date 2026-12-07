// Dialogs and the keyboard; farm settings saving as they change; the plan's treatment legend.
const pressKey = (key, extra = {}) => document.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...extra }));

test('dialogs: every dialog is a labelled modal dialog', () => {
    const bad = [...document.querySelectorAll('.modal')].filter(m => {
        const d = m.getAttribute('role') === 'dialog' ? m : m.querySelector('.modal-content[role="dialog"]');
        if (!d || d.getAttribute('aria-modal') !== 'true') return true;
        const label = document.getElementById(d.getAttribute('aria-labelledby') || '');
        return !label;
    }).map(m => m.id);
    assert.deepStrictEqual(bad, []);
});

test('dialogs: focus goes in, Tab stays in, Escape closes and focus comes back', async () => {
    await freshFarm();
    const opener = document.getElementById('settings-btn');
    const modal = document.getElementById('settings-modal');
    opener.focus();
    opener.click();
    await wait(60);
    assert.ok(modal.contains(document.activeElement), 'focus moves into the dialog');
    const items = modalFocusables(modal);
    assert.ok(items.length > 2);
    items[items.length - 1].focus();
    pressKey('Tab');
    assert.strictEqual(document.activeElement, items[0], 'Tab from the last control wraps to the first');
    pressKey('Tab', { shiftKey: true });
    assert.strictEqual(document.activeElement, items[items.length - 1], 'Shift+Tab from the first wraps to the last');
    opener.focus();
    pressKey('Tab');
    assert.ok(modal.contains(document.activeElement), 'Tab from outside comes back in');
    pressKey('Escape');
    await waitFor(() => modal.style.display === 'none');
    assert.strictEqual(document.activeElement, opener, 'focus goes back to the button that opened it');
});

test('farm settings: a change saves at once; typing then Escape saves too', async () => {
    await freshFarm();
    assert.ok(!document.getElementById('save-settings-btn'), 'no separate save button');
    document.getElementById('settings-btn').click();
    await wait(60);
    await setInput('#settings-map-name', 'Riverbend');
    assert.strictEqual(getCurrentFarm().mapName, 'Riverbend');
    const status = document.getElementById('settings-save-status');
    assert.ok(status.classList.contains('is-saved') && status.textContent.includes(t('settingsSaved')), 'says it saved');
    await setInput('#grassland-limit-input', '6');
    assert.strictEqual(getCurrentFarm().grasslandMaxSeasons, 6);
    ['save', 'planner', 'multiplayer', 'rates'].forEach(tab => {
        showSettingsTab(tab);
        assert.strictEqual(document.getElementById('cancel-settings-btn').textContent, t('close'), tab);
    });
    showSettingsTab('save');
    const input = document.getElementById('settings-map-name');
    input.focus();
    input.value = 'Zielonka';
    pressKey('Escape');
    await waitFor(() => document.getElementById('settings-modal').style.display === 'none');
    assert.strictEqual(getCurrentFarm().mapName, 'Zielonka', 'the field being typed in counts');
});

test('plan: the treatment legend names the letters on the chips, in every language', async () => {
    await freshFarm();
    const chip = document.querySelector('#fields-body .fert-open');
    const legend = document.querySelector('.treatments-legend [data-i18n="fertilizerLetter"]');
    assert.ok(chip && legend);
    assert.strictEqual(legend.textContent.trim(), chip.textContent.trim());
    APP_LANGUAGES.forEach(l => {
        assert.strictEqual(TRANSLATIONS[l].fertilizerLetter || TRANSLATIONS.en.fertilizerLetter, chip.textContent.trim(), l);
    });
});

test('look: one checkbox and one fold marker everywhere, never the system ones', async () => {
    await freshFarm();
    document.getElementById('settings-btn').click();
    await wait(60);
    const auto = document.getElementById('auto-sync-toggle');
    assert.strictEqual(getComputedStyle(auto).appearance, 'none', 'the farm settings checkbox is the app one');
    assert.strictEqual(getComputedStyle(auto).width, '20px');
    showSettingsTab('advanced');
    const summary = document.querySelector('#settings-advanced > summary');
    assert.strictEqual(getComputedStyle(summary).listStyleType, 'none', 'no system triangle');
    assert.notStrictEqual(getComputedStyle(summary, '::before').content, 'none', 'a chevron instead');
    closeModal(document.getElementById('settings-modal'));
});

test('look: names in tables and edit fields use the body face; the type scale starts at 11 px', async () => {
    await freshFarm();
    const face = s => s.split(',')[0].replace(/["']/g, '').trim();
    const body = face(getComputedStyle(document.body).getPropertyValue('--font-body'));
    const td = document.querySelector('#fields-body td');
    assert.strictEqual(face(getComputedStyle(td).fontFamily), body);
    const root = getComputedStyle(document.documentElement);
    assert.strictEqual(root.getPropertyValue('--fs-2xs').trim(), '11px');
    assert.strictEqual(root.getPropertyValue('--fs-base').trim(), '14px');
    renderEditTableWithDropdowns(getCurrentFarm().fields || []);
    try {
        const input = document.querySelector('.field-card .edit-input');
        assert.ok(input);
        assert.strictEqual(face(getComputedStyle(input).fontFamily), body);
    } finally { renderSeasonView(); }
});

test('look: every button that shows only an icon has a name', () => {
    const files = fs.readdirSync(__dirname).filter(f => f.endsWith('.js')).concat('index.html');
    const pat = /<button\b([^>]*)>\s*(?:<i\b[^>]*>\s*<\/i>|[×✕+]|\.\.\.)\s*<\/button>/g;
    const bad = [];
    files.forEach(f => {
        const s = fs.readFileSync(path.join(__dirname, f), 'utf-8');
        for (const m of s.matchAll(pat)) if (!/aria-label/.test(m[1])) bad.push(f + ':' + (s.slice(0, m.index).split('\n').length));
    });
    assert.deepStrictEqual(bad, []);
    applyLanguage(currentLang);
    assert.strictEqual(document.getElementById('titlebar-close').getAttribute('aria-label'), t('titlebarClose'));
    assert.strictEqual(document.getElementById('browse-save-btn').getAttribute('aria-label'), t('browsePick'));
});

test('look: the work list moves and removes steps with the app icon tools', async () => {
    await freshFarm();
    openWorkModal(0);
    await wait(60);
    const btns = [...document.querySelectorAll('#work-list .work-item-btns button')];
    assert.ok(btns.length >= 3);
    btns.forEach(b => assert.ok(b.classList.contains('feed-ration-tool') && b.getAttribute('aria-label'), b.className));
    closeModal(document.getElementById('work-modal'));
});
