// Start-up animation: the tractor from the logo drives in and uncovers FARMER,
// PLANNER drops in letter by letter, a line, the author and a glint, then the
// whole thing dissolves into the start screen. Built from Assets/Logo.svg so it
// follows the logo. Runs before renderer.js (its own scope, no globals); a
// click or a key skips it, reduced motion shortens it, and the app setting
// "Start-up animation" (farmer_planner_splash = '0') turns it off. In the
// holiday period the tractor wears a Santa hat and it snows.
(function startSplash() {
    const splash = document.getElementById('splash');
    if (!splash) return;
    const nodeFs = require('fs');
    const nodePath = require('path');

    const remove = () => { if (splash.parentNode) splash.parentNode.removeChild(splash); };
    let settings = {};
    try {
        const dataDir = require('electron').ipcRenderer.sendSync('get-data-dir');
        const settingsFile = dataDir ? nodePath.join(dataDir, 'settings.json') : null;
        if (settingsFile && nodeFs.existsSync(settingsFile)) settings = JSON.parse(nodeFs.readFileSync(settingsFile, 'utf-8')) || {};
    } catch (e) { /* no settings yet: play it */ }
    if (settings.farmer_planner_splash === '0') { remove(); return; }
    // Holiday look (holiday.js: holidayPeriod and the "holidayTheme" setting): 6 Dec – 15 Jan.
    const today = new Date();
    const holiday = settings.holidayTheme !== '0'
        && ((today.getMonth() === 11 && today.getDate() >= 6) || (today.getMonth() === 0 && today.getDate() <= 15));

    let svg;
    try {
        const text = nodeFs.readFileSync(nodePath.join(__dirname, '..', '..', 'Assets', 'Logo.svg'), 'utf-8');
        svg = new DOMParser().parseFromString(text, 'image/svg+xml').documentElement;
        if (!svg || svg.nodeName !== 'svg') throw new Error('Logo.svg');
    } catch (e) { remove(); return; }

    // Logo.svg: three groups — FARMER, PLANNER, the tractor (body + two wheels).
    svg.querySelectorAll('style').forEach(s => s.remove());
    svg.removeAttribute('id');
    svg.setAttribute('class', 'splash-logo');
    svg.setAttribute('aria-hidden', 'true');
    const [farmer, planner, tractor] = Array.from(svg.children).filter(n => n.nodeName === 'g');
    if (!farmer || !planner || !tractor) { remove(); return; }
    farmer.setAttribute('class', 'splash-farmer');
    planner.setAttribute('class', 'splash-planner');
    Array.from(planner.children).forEach((p, i) => { p.setAttribute('class', 'splash-letter'); p.setAttribute('style', `--i:${i}`); });

    // Tractor: drive (outer) > bob and brake (inner) > body + spinning wheels + dust.
    const NS = 'http://www.w3.org/2000/svg';
    const inner = document.createElementNS(NS, 'g');
    inner.setAttribute('class', 'splash-tractor-inner');
    Array.from(tractor.children).forEach(ch => {
        // A wheel group is the tyre and its fender: only the tyre turns.
        const tyre = ch.nodeName === 'g' && ch.querySelector('path');
        if (tyre) tyre.setAttribute('class', ((tyre.getAttribute('class') || '') + ' splash-wheel').trim());
        inner.appendChild(ch);
    });
    // Dust puffs behind the rear wheel while it drives.
    [[318, 44, 0], [311, 40, 1], [320, 36, 2], [313, 46, 3]].forEach(([cx, cy, i]) => {
        const c = document.createElementNS(NS, 'circle');
        c.setAttribute('cx', cx); c.setAttribute('cy', cy); c.setAttribute('r', 4);
        c.setAttribute('class', 'splash-dust');
        c.setAttribute('style', `--i:${i}`);
        tractor.appendChild(c);
    });
    if (holiday) {
        // The Santa hat of holiday.js (HOLIDAY_HAT_SVG), in the logo's coordinates: it rides with the cab.
        const hat = new DOMParser().parseFromString('<svg xmlns="http://www.w3.org/2000/svg">'
            + '<path d="M338.5,2 Q341,-9 351,-12.5 Q356.5,-7 359.5,2 Z" fill="#C42630"/>'
            + '<path d="M351.5,-12.5 Q341,-15.5 333.5,-7.5 Q343,-10.5 353.5,-9.5 Z" fill="#C42630"/>'
            + '<rect x="336" y="-0.5" width="25.5" height="6.5" rx="3.2" fill="#FBF7EC"/>'
            + '<circle cx="333" cy="-6.8" r="3.4" fill="#FBF7EC"/></svg>', 'image/svg+xml').documentElement;
        Array.from(hat.children).forEach(ch => inner.appendChild(document.importNode(ch, true)));
        svg.style.overflow = 'visible';
        splash.classList.add('is-holiday');
    }
    tractor.appendChild(inner);
    tractor.setAttribute('class', 'splash-tractor');

    const stage = splash.querySelector('.splash-stage');
    stage.insertBefore(svg, stage.firstChild);
    splash.classList.add('is-playing');

    const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let done = false;
    const finish = (fast) => {
        if (done) return;
        done = true;
        splash.classList.add(fast ? 'is-skipped' : 'is-leaving');
        setTimeout(remove, fast ? 260 : 520);
        window.removeEventListener('keydown', skip, true);
    };
    const skip = e => {
        // A key that skips the splash does only that: it doesn't also press
        // the button behind it (the language window's first button has the focus).
        if (e && e.type === 'keydown') { e.preventDefault(); e.stopPropagation(); }
        finish(true);
    };
    splash.addEventListener('click', skip);
    window.addEventListener('keydown', skip, true);
    setTimeout(() => finish(false), reduced ? 700 : 3550);
})();
