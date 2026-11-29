// The tutorial, run start to finish on its practice farm: every step finds the
// element it points at, has its text in every language, and "Show me" gets the
// click and input steps through, so a changed view can't leave a step pointing
// at nothing.

test('tutorial: every step of every chapter finds its element and has its text', async () => {
    const problems = [];
    const wasLang = currentLang;
    const waitFor = async (cond, ms) => {
        const end = Date.now() + ms;
        while (Date.now() < end) {
            try { if (cond()) return true; } catch (e) { /* the view is still building */ }
            await FT.wait(50);
        }
        return false;
    };
    try {
        currentLang = 'en';
        startTutorial();
        startTutorialChapter(0, true);
        // A hard stop well inside the run's 5 minutes: report what was found.
        const deadline = Date.now() + 90000;
        let guard = 0;
        while (tut.active && tut.mode === 'step' && guard++ < 400) {
            if (Date.now() > deadline) { problems.push(`stopped at ${TUTORIAL_CHAPTERS[tut.chapterIdx].id}/${tutCurrentStep().id}: over 90 s`); break; }
            const chapter = TUTORIAL_CHAPTERS[tut.chapterIdx];
            const step = tutCurrentStep();
            const name = `${chapter.id}/${step.id}`;
            APP_LANGUAGES.forEach(lang => {
                const dict = TRANSLATIONS[lang] || {};
                ['_t', '_x'].forEach(part => {
                    if (!dict['tut_' + step.id + part]) problems.push(`${name}: no ${lang} text (tut_${step.id}${part})`);
                });
            });
            if (step.target && !(await waitFor(() => tutResolveTargets(step.target).length > 0, 1500))) {
                problems.push(`${name}: nothing to point at`);
            }
            if (step.type === 'click' || step.type === 'input') {
                // Some take two clicks (the Livestock item, then its tab), as a player would.
                let done = false;
                for (let i = 0; i < 3 && !done; i++) {
                    if (!tutResolveTargets(step.target).length) break;   // Show me would replay the chapter
                    tutorialShowMe();
                    done = await waitFor(() => tutCurrentStep() !== step || step.check(), 1000);
                }
                if (!done) {
                    problems.push(`${name}: "Show me" doesn't get it done`);
                    break;
                }
            }
            // A click step moves on by itself; the rest wait for Next.
            if (tutCurrentStep() === step) {
                if (step.type === 'click') await waitFor(() => tutCurrentStep() !== step, 1000);
                if (tutCurrentStep() === step) tutorialNext();
            }
            await FT.wait(30);
            // Stuck on the same step: report it once and stop rather than loop.
            if (tut.active && tutCurrentStep() === step && tut.mode === 'step') {
                problems.push(`${name}: can't move past it`);
                break;
            }
        }
        if (guard >= 400) problems.push('the tutorial never ends');
    } finally {
        if (tut.active) endTutorial();
        currentLang = wasLang;
        // Ending the tutorial leaves for the start screen: the tests after this
        // one expect the test farm open, as they found it.
        await freshFarm();
    }
    assert.deepStrictEqual(problems, []);
});
