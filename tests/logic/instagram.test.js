// The Instagram link in the start screen's bottom-left corner.

test('start screen: the Instagram link opens the account in the browser', async () => {
    const shell = require('electron').shell;
    const open = shell.openExternal;
    const opened = [];
    shell.openExternal = url => { opened.push(url); return Promise.resolve(); };
    try {
        const btn = document.getElementById('instagram-btn');
        assert.ok(btn, 'the link on the start screen');
        assert.ok(btn.querySelector('.fa-instagram'), 'with the Instagram icon');
        for (const lang of ['en', 'pl', 'de']) assert.ok(TRANSLATIONS[lang].instagramLink, lang + ' label');
        btn.click();
        assert.deepStrictEqual(opened, ['https://www.instagram.com/farmer_planner/']);
    } finally {
        shell.openExternal = open;
    }
});
