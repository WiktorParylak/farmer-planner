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
