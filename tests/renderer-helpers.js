// Loaded into the app's page, next to its own scripts (same global scope).
window.FT = (() => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const tests = [];

    function waitFor(check, what, ms = 4000) {
        return new Promise((resolve, reject) => {
            const start = Date.now();
            (function poll() {
                const value = check();
                if (value) return resolve(value);
                if (Date.now() - start > ms) return reject(new Error('Timed out waiting for ' + what));
                setTimeout(poll, 20);
            })();
        });
    }

    const dialogOpen = () => document.getElementById('app-dialog').style.display === 'flex';

    // Waits for the app's dialog, presses a button, returns the text it showed.
    async function answerDialog(button = 'confirm') {
        await waitFor(dialogOpen, 'a dialog');
        const text = document.getElementById('app-dialog-title').textContent + ' / ' + document.getElementById('app-dialog-body').textContent;
        document.getElementById('app-dialog-' + button).click();
        await wait(60);
        return text;
    }

    // The test farm from scratch, open on the plan, nothing to undo.
    async function freshFarm() {
        document.querySelectorAll('.modal').forEach(m => { m.style.display = 'none'; });
        if (isEditMode) setEditModeUi(false);
        removeDevFarm();
        createDevFarm();
        openPlanner(DEV_FARM_ID);
        // Past the save a farm makes 900 ms after opening (maybeFillFromRotation).
        await wait(1100);
        clearFarmUndo();
        hideUndoToast();
        return getCurrentFarm();
    }

    function field(extra) {
        return {
            number: '1', area: '5.00', crop: 'Wheat', sowingMonth: 'OCTOBER', state: 'To Plant', tillage: null,
            rolling: false, catchCrop: '', catchSowingMonth: '', limeAppliedSeason: null, limePh: null,
            manure: false, fertilizer: false, ...extra
        };
    }

    // Types into a control the way a person does: the value, then its change event.
    async function setInput(selector, value) {
        const el = document.querySelector(selector);
        if (!el) throw new Error('Nothing on screen for ' + selector);
        if (el.type === 'checkbox') el.checked = value;
        else el.value = value;
        el.dispatchEvent(new Event('change', { bubbles: true }));
        await wait(40);
    }

    // A few unzipped mods in the test game folder, for the mod manager's picture.
    function fakeMods() {
        const dir = path.join(tlGameDir(), 'mods');
        [['FS25_FrontLoader', 'Front loader', '1.2.0.0'], ['FS25_Seeder (1)', 'Seeder', '1.0.0.0'], ['FS25_BigTrailer', 'Big trailer', '2.0.1.0']].forEach(([name, title, version]) => {
            fs.mkdirSync(path.join(dir, name), { recursive: true });
            fs.writeFileSync(path.join(dir, name, 'modDesc.xml'), `<modDesc descVersion="97"><author>Green Valley</author><version>${version}</version><title><en>${title}</en></title></modDesc>`);
        });
    }

    // A savegame in the test game folder that uses one of fakeMods' mods.
    function fakeSave() {
        const dir = path.join(tlGameDir(), 'savegame1');
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, 'careerSavegame.xml'), '<careerSavegame><settings><savegameName>Green Valley</savegameName></settings><mod modName="FS25_FrontLoader" title="Front loader" version="1.2.0.0"/><mod modName="FS25_Sprayer" title="Sprayer" version="1.0.0.0"/></careerSavegame>');
    }

    // An AnimalFoodCalculator zip in the test game folder for the AFC editor,
    // its animals.xml made from the base game's curves.
    async function fakeAfcZip() {
        const src = path.join(tlGameDir(), 'fake-afc');
        fs.rmSync(src, { recursive: true, force: true });
        fs.mkdirSync(path.join(src, 'xmls'), { recursive: true });
        const lines = ['<animals>'];
        const curve = (open, close, c) => { lines.push(open); (c || []).forEach(k => lines.push(`                    <key ageMonth="${k.ageMonth}" value="${k.value}" />`)); lines.push(close); };
        const types = {};
        Object.keys(DEFAULT_ANIMALS).forEach(st => { const tp = animalTypeOf(st) || 'COW'; (types[tp] = types[tp] || []).push(st); });
        Object.keys(types).forEach(type => {
            lines.push(`    <animal type="${type}">`);
            types[type].forEach(st => {
                const d = DEFAULT_ANIMALS[st];
                lines.push(`        <subType subType="${st}">`, '            <input>');
                ['food', 'water', 'straw'].filter(k => d[k] && d[k].length).forEach(k => curve(`                <${k}>`, `                </${k}>`, d[k]));
                lines.push('            </input>', '            <output>');
                Object.keys(d.production || {}).forEach(ft => curve(`                <pallets fillType="${ft}">`, '                </pallets>', d.production[ft]));
                lines.push('            </output>');
                Object.keys(d.prices || {}).forEach(tag => curve(`            <${tag}>`, `            </${tag}>`, d.prices[tag]));
                lines.push('        </subType>');
            });
            lines.push('    </animal>');
        });
        lines.push('</animals>', '');
        const xml = lines.join('\n');
        fs.writeFileSync(path.join(src, 'xmls', 'animals.xml'), xml);
        fs.writeFileSync(path.join(src, 'modDesc.xml'), '<modDesc><version>1.2.0.1</version></modDesc>');
        const zip = path.join(tlGameDir(), 'mods', 'FS25_AnimalFoodCalculator.zip');
        fs.mkdirSync(path.dirname(zip), { recursive: true });
        fs.rmSync(zip, { force: true });
        await mmCore.writeFolderZip(src, ['modDesc.xml', 'xmls/animals.xml'], zip, () => {});
        setSetting('afcEditorZip', zip);
        return zip;
    }

    const newsVotesSent = [];
    function fakeNews() {
        newsNet.request = newsDevRequest(newsVotesSent);
        newsData = NEWS_DEV_SAMPLE;
        return NEWS_DEV_SAMPLE;
    }

    function copy(value) {
        return JSON.parse(JSON.stringify(value));
    }

    function test(name, fn) {
        tests.push({ name, fn });
    }

    async function runAll() {
        const results = [];
        for (const { name, fn } of tests) {
            try {
                await fn();
                results.push({ name, ok: true });
            } catch (e) {
                results.push({ name, ok: false, error: e.message || String(e) });
            }
        }
        return results;
    }

    // Screen review: one screen, then back to the plan with nothing left open.
    async function freshView(open) {
        if (open) (0, eval)(open);
    }

    async function backToPlan() {
        if (!document.getElementById('modmanager-view').hidden) mmClose();
        if (!document.getElementById('tramlines-view').hidden) {
            tl.editor = null; tl.saves = []; tl.saveDir = ''; tl.entries = []; tl.tab = 'paste'; tlClip = null;
            await tlClose();
        }
        if (!document.getElementById('afced-view').hidden) {
            afcEd.edits = {};
            await afcEdClose();
        }
        document.querySelectorAll('.modal').forEach(m => { m.style.display = 'none'; });
        // The field window as screens left it: its width and a map swapped out.
        const fieldWin = document.querySelector('#field-modal .field-modal-content');
        if (fieldWin) fieldWin.style.width = '';
        if (typeof fmap !== 'undefined' && fmap.key === 'nosave') fmap.key = null;
        if (HOLIDAY.preview) holidaySetPreview(false);
        if (holidayTractor.el) holidayTractor.el.style.animationDelay = '';
        fireworksStop();
        fireworks.sessionYear = null;
        fireworksRenderCountdown(null);
        timelineEndDrag(false);
        closeTimelinePop(false);
        if (isEditMode) {
            document.getElementById('cancel-edit-btn').click();
            await wait(150);
        }
        // Messages that would cover the header in the next picture.
        hideUndoToast();
        autoSyncToast.classList.remove('is-visible');
        autoSyncToast.hidden = true;
        if (plannerView.style.display === 'none') openPlanner(DEV_FARM_ID);
        document.querySelector('.sidebar-item[data-view="plan"]').click();
        await wait(150);
        const table = document.querySelector('#fields-view-switch [data-view="table"]');
        if (table.getAttribute('aria-pressed') !== 'true') table.click();
        const list = document.querySelector('.planner-crops');
        if (list.classList.contains('is-crops-open')) document.getElementById('crops-toggle').click();
        await wait(100);
    }

    return { fakeAfcZip, fakeNews, newsVotesSent, fakeMods, fakeSave, freshView, backToPlan, test, runAll, wait, waitFor, dialogOpen, answerDialog, freshFarm, field, setInput, copy };
})();
