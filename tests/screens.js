// `npm run test:screens`: every main screen of the test farm, in every language,
// photographed and checked for what a person would call broken. The pictures
// and an index.html to look through them go to test-output/screens/.
const fs = require('fs');
const path = require('path');

const SIZES = [[1600, 900], [1280, 720]];

// Opens one screen at a time. Runs in the page; every step starts from the plan.
const VIEWS = {
    'start-screen': `exitBtn.click()`,
    'plan': ``,
    'plan-timeline': `document.querySelector('#fields-view-switch [data-view="timeline"]').click()`,
    'plan-timeline-edit': `(() => { fieldsViewMode = 'timeline'; renderSeasonView(); const b = document.querySelector('#fields-timeline .timeline-bar.is-editable[data-step="1"][data-lane="0"]'); b.scrollIntoView({ block: 'center', inline: 'center' }); b.click(); timelinePop.othersOpen = true; renderTimelinePop(); })()`,
    'plan-timeline-add': `(() => { fieldsViewMode = 'timeline'; renderSeasonView(); const add = document.querySelector('#fields-timeline .timeline-add'); add.scrollIntoView({ block: 'center' }); openTimelinePop(+add.dataset.idx, add, { season: 1, month: 'OCTOBER' }); })()`,
    'plan-timeline-drag': `(() => { fieldsViewMode = 'timeline'; renderSeasonView(); const farm = getCurrentFarm(); const bar = [...document.querySelectorAll('#fields-timeline .timeline-bar.is-editable[data-draggable][data-step="1"]')].find(b => (farm.fields[+b.dataset.idx] || {}).state === 'Planted'); bar.scrollIntoView({ block: 'center' }); document.querySelector('#fields-timeline .timeline-scroll').scrollLeft = 0; const tr = bar.closest('.timeline-track').getBoundingClientRect(), br = bar.getBoundingClientRect(), y = br.top + br.height / 2; const ev = (t, x) => new PointerEvent(t, { bubbles: true, clientX: x, clientY: y, button: 0, pointerId: 3 }); bar.dispatchEvent(ev('pointerdown', br.left + 4)); bar.dispatchEvent(ev('pointermove', br.left + 10)); bar.dispatchEvent(ev('pointermove', br.left + 4 - tr.width / 3)); })()`,
    // Nitrogen from Precision Farming under the pH (stand-in save data, put back after drawing).
    'plan-nitrogen': `(() => { const was = PF_FIELD_DATA; PF_FIELD_DATA = { farmId: currentFarmId, fields: { 1: { ha: 5.2, counts: [0, 1, 0, 0], ph: { avg: 6.1, optimal: 6.5, limeL: 0, coverage: 1 }, nitrogen: { avg: 40, coverage: 1 } }, 2: { ha: 3.4, counts: [0, 0, 1, 0], ph: { avg: 6.8, optimal: 6.75, limeL: 0, coverage: 1 }, nitrogen: { avg: 125, coverage: 1 } } } }; renderSeasonView(); PF_FIELD_DATA = was; })()`,
    'plan-map': `(() => { setSetting('fieldMapLayer', 'crop'); document.querySelector('#planner-sidebar .sidebar-item[data-view="map"]').click(); })()`,
    'plan-map-owned': `(() => { setSetting('fieldMapLayer', 'owned'); showPlannerView('map'); })()`,
    'plan-map-ph': `(() => { setSetting('fieldMapLayer', 'ph'); showPlannerView('map'); })()`,
    'plan-map-soil': `(() => { setSetting('fieldMapLayer', 'soil'); showPlannerView('map'); })()`,
    // The yield layer with the tooltip over field 1.
    // Zoomed out past the whole map: room around it.
    'plan-map-zoomed-out': `(() => { setSetting('fieldMapLayer', 'owned'); showPlannerView('map'); setTimeout(() => { fmap.view = { cx: 0, cz: 0, zoom: FIELD_MAP_MIN_ZOOM }; fieldMapClampView(); fieldMapDraw(); }, 120); })()`,
    'plan-map-align': `(() => { setSetting('fieldMapLayer', 'owned'); showPlannerView('map'); setTimeout(() => { fieldMapAlignStart(); fmap.picEdit = { x0: -1000, z0: -1060, x1: 1060, z1: 1024 }; fieldMapAlignBar(); fieldMapDraw(); }, 120); })()`,
    'plan-map-yield': `(() => { if (fmap.picEdit) fieldMapAlignEnd('cancel'); setSetting('fieldMapLayer', 'yield'); showPlannerView('map'); setTimeout(() => { fieldMapDraw(); const c = fieldMapCanvas(), r = c.getBoundingClientRect(), f = fmap.data.info['1']; const [px, py] = fieldMapToScreen(f.x, f.z); c.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: r.left + px, clientY: r.top + py, pointerId: 4 })); }, 120); })()`,
    'plan-edit': `document.getElementById('edit-season-btn').click()`,
    'plan-crops-list': `document.getElementById('crops-toggle').click()`,
    'field-crop': `openFieldModal(0, 'crop')`,
    'field-crop-month-first': `(() => { openFieldModal(getCurrentFarm().fields.findIndex(x => !x.crop), 'crop'); document.querySelector('.field-view-sow').value = 'OCTOBER'; document.querySelector('.field-view-sow').closest('label').insertAdjacentHTML('afterend', sowPickChipsHtml('OCTOBER', '')); })()`,
    'field-work': `openFieldModal(0, 'work')`,
    'field-soil': `openFieldModal(0, 'soil')`,
    'field-soil-nitrogen': `(() => { openFieldModal(0, 'soil'); document.querySelector('#field-modal-body .field-view-fert-target').closest('section').scrollIntoView({ block: 'start' }); })()`,
    'field-soil-live': `(() => { const f = liveLinkPfSoil, m = modEnabled; const farm = getCurrentFarm(); const ids = gameFieldIds(farm.fields[0]); liveLinkPfSoil = () => Object.fromEntries(ids.map(id => [id, parseLivePfSoil('<field id="' + id + '" pfSoil="0.000,0.422,0.578,0.000" pfHa="4" pfSampled="0.800" pfPh="5.986" pfPhOptimal="6.394" pfPhCoverage="0.800" pfLime="1.250" pfN="151.4" pfNCoverage="0.800"/>')])); modEnabled = id => id === 'precisionFarming' || m(id); openFieldModal(0, 'soil'); liveLinkPfSoil = f; modEnabled = m; })()`,
    'field-crop-rotation-mod': `(() => { openFieldModal(getCurrentFarm().fields.findIndex(f => f.number === '3-4'), 'crop'); [...document.querySelectorAll('#field-modal-body h4')].find(h => h.textContent === t('rcrTitle')).scrollIntoView({ block: 'start' }); })()`,
    'field-soil-legume-n': `(() => { openFieldModal(getCurrentFarm().fields.findIndex(f => f.number === '2'), 'soil'); document.querySelector('#field-modal-body .fertplan-legume').scrollIntoView({ block: 'center' }); })()`,
    'field-history': `openFieldModal(0, 'history')`,
    'field-narrow': `(() => { openFieldModal(0, 'crop'); document.querySelector('#field-modal .field-modal-content').style.width = '880px'; })()`,
    'field-no-map': `(() => { fieldMapSetData('nosave', { ok: false, reason: 'nolink' }); const ensure = fieldMapEnsureData; fieldMapEnsureData = () => {}; openFieldModal(0, 'crop'); fieldMapEnsureData = ensure; })()`,
    'field-shared-leased': `openFieldModal(getCurrentFarm().fields.findIndex(f => f.lease), 'crop')`,
    'field-work-catch': `openFieldModal(getCurrentFarm().fields.findIndex(f => f.catchCrop), 'work')`,
    'work-window-catch': `openWorkModal(getCurrentFarm().fields.findIndex(f => f.catchCrop))`,
    'work-window': `openWorkModal(0)`,
    'grass-window': `openGrassModal(getCurrentFarm().fields.findIndex(f => f.number === '6'))`,
    // The meadow as Farmer Planner Link sees it in the game (stand-in data, put back after drawing).
    'grass-window-live': `(() => { const s = LIVE_CROP_STATES, f = todayLiveFieldsById; LIVE_CROP_STATES = { GRASS: { cutState: 5, regrows: true, firstRegrowthState: 2, minHarvest: 3, maxHarvest: 4, windrow: 'GRASS_WINDROW' } }; todayLiveFieldsById = () => ({ 6: { id: '6', fruitType: 'GRASS', growthState: 3, cutShare: 0.4, areaHa: 4 } }); openGrassModal(getCurrentFarm().fields.findIndex(x => x.number === '6')); LIVE_CROP_STATES = s; todayLiveFieldsById = f; })()`,
    'rotation': `document.querySelector('.sidebar-item[data-view="rotation"]').click()`,
    'rotation-game': `openRotationView('game')`,
    'crop-generator': `openCropGenerator('settings')`,
    // What matters most: the last card of Settings, just before Next.
    'crop-generator-priority': `(() => { openCropGenerator('settings'); document.querySelector('.cg-prio').scrollIntoView({ block: 'center' }); })()`,
    'crop-generator-goals': `openCropGenerator('goals')`,
    'crop-generator-land': `(() => { openCropGenerator('settings'); const f = getCurrentFarm(); const s = getCropGenSettings(f); s.offFields['16#0'] = true; s.cropLimits.Oat = 0.5; s.excluded = ['Rice']; s.rules.maxSharePct = 100; saveFarmData(f, { touch: false }); openHubPanel('cropgenerator'); document.querySelector('.cg-grid2').scrollIntoView({ block: 'start' }); })()`,
    'crop-generator-proposal': `(() => { openCropGenerator('proposal'); const f = getCurrentFarm(); getCropGenSettings(f).period = 'next'; saveFarmData(f, { touch: false }); openHubPanel('cropgenerator'); const b = document.querySelector('[data-cg-open]'); if (b) b.click(); document.querySelector('.cg-alert, .cg-listbar').scrollIntoView({ block: 'start' }); })()`,
    'crop-generator-seasons': `(() => { openCropGenerator('proposal'); const f = getCurrentFarm(); const s = getCropGenSettings(f); s.period = 'multi'; s.seasons = 4; saveFarmData(f, { touch: false }); openHubPanel('cropgenerator'); document.querySelector('.cg-seasons').scrollIntoView({ block: 'start' }); })()`,
    'crop-generator-apply': `(() => { openCropGenerator('apply'); const f = getCurrentFarm(); const s = getCropGenSettings(f); s.period = 'multi'; s.seasons = 3; saveFarmData(f, { touch: false }); openHubPanel('cropgenerator'); })()`,
    'yields-prices': `document.querySelector('.sidebar-item[data-view="yieldforecast"]').click()`,
    'yields-prices-past': `document.querySelector('.sidebar-item[data-view="yieldforecast"]').click(); document.querySelector('.yield-season-arrow[data-season]').click()`,
    'plan-past-season': `viewedSeason = getCurrentFarm().currentSeason - 1; renderSeasonView(); document.querySelector('tr.fields-carried-head').scrollIntoView({ block: 'center' })`,
    'notes': `document.querySelector('.sidebar-item[data-view="notes"]').click()`,
    // A farm with no fields yet (drawn only, the farm keeps its fields).
    'plan-no-fields': `viewedSeason = getCurrentFarm().currentSeason || 1; renderFieldsTable([])`,
    'timeline-no-fields': `(() => { viewedSeason = getCurrentFarm().currentSeason || 1; const b = document.querySelector('#fields-view-switch [data-view="timeline"]'); if (b) b.click(); setTimeout(() => renderFieldsTable([]), 150); })()`,
    'animals': `livestockLastView = 'animals'; document.querySelector('.sidebar-item[data-view="livestock"]').click()`,
    'livestock-barn': `setSetting('barnBalancePeriod', 'day'); showPlannerView('livestock'); document.querySelector('#livestock-tabs [data-tab="barn"]').click()`,
    'livestock-barn-year': `setSetting('barnBalancePeriod', 'year'); showPlannerView('livestock'); document.querySelector('#livestock-tabs [data-tab="barn"]').click(); setTimeout(() => document.querySelector('#hub-panel-body .barn-balance-section').scrollIntoView({ block: 'center' }), 50)`,
    'breed-norms': `openBreedNorms('COW_HOLSTEIN', 30)`,
    'breeding-planner': `openBreedPlan('COW_HOLSTEIN', 'dev-cowbarn')`,
    'breeding-planner-pigs': `openBreedPlan('PIG_LANDRACE', null)`,
    'breeding-planner-batches': `openBreedPlan('PIG_LANDRACE', 'dev-pigbarn'); { const b = document.getElementById('hub-panel-body'); b.querySelector('.breed-plan-purpose[data-purpose="fattening"]').click(); const s = b.querySelector('.breed-plan-batches-select'); s.value = '2'; s.dispatchEvent(new Event('change', { bubbles: true })); b.querySelector('.breed-plan-batches').scrollIntoView({ block: 'center' }); }`,
    'feed-plan': `showPlannerView('feedplan')`,
    'feed-plan-grain': `showPlannerView('feedplan'); document.querySelector('#hub-panel-body .feed-barn-tile[data-building="dev-chickencoop"]').click()`,
    'feed-plan-mixer': `showPlannerView('feedplan'); (document.querySelector('#hub-panel-body .mixer') || document.querySelector('#hub-panel-body .feed-ing-grid')).scrollIntoView({ block: 'start' })`,
    // Pigs fed from the mixer, another recipe than the game's picked (the plan is put back after drawing).
    'feed-plan-mixer-recipe': `(() => { const farm = getCurrentFarm(); const old = farm.feedPlan; const p = getFeedPlan(farm); setBarnRation(p, 'dev-pigbarn', 'PIG', 'mixer:dev-pigmixer'); p.mixerRecipes = { 'dev-pigmixer': 'pigfoodA' }; saveFeedPlan(p); showPlannerView('feedplan'); feedSelectedBuilding = 'dev-pigbarn'; rerenderFeedPlan(); document.querySelector('#hub-panel-body .feed-ration-row').scrollIntoView({ block: 'start' }); const f = getCurrentFarm(); f.feedPlan = old; saveFarmData(f, { touch: false }); })()`,
    // The ingredient tiles: need, stock, fields, and what's left over or missing.
    'feed-plan-tiles': `showPlannerView('feedplan'); setTimeout(() => document.querySelector('#hub-panel-body .feed-ing-tile').scrollIntoView({ block: 'start' }), 50)`,
    'feed-plan-bottom': `showPlannerView('feedplan'); (() => { const d = document.querySelector('#hub-panel-body .feed-settings'); d.open = true; setTimeout(() => document.querySelector('#hub-panel-body .feed-notes').scrollIntoView({ block: 'end' }), 50); })()`,
    'storage': `document.querySelector('.sidebar-item[data-view="storage"]').click()`,
    // Loose bales and bunker silos live from Farmer Planner Link (stand-in data, put back after drawing).
    'storage-live': `(() => { const f = liveStorage; liveStorage = () => ({ daysPerPeriod: 3, bales: [{ fillType: 'SILAGE', wrapped: true, count: 5, litres: 20000, fermenting: 2, fermentingPct: 60 }, { fillType: 'STRAW', wrapped: false, count: 3, litres: 6000, fermenting: 0, fermentingPct: null }], bunkers: [{ id: 'dev-bunker', state: 'closed', fillType: 'CHAFF', litres: 150000, fermentingPct: 25, compactedPct: 100 }] }); document.querySelector('.sidebar-item[data-view="storage"]').click(); liveStorage = f; })()`,
    'supplies': `setSetting('suppliesTab', 'seed'); document.querySelector('.sidebar-item[data-view="supplies"]').click()`,
    'supplies-fertilizer': `setSetting('suppliesTab', 'fert'); document.querySelector('.sidebar-item[data-view="supplies"]').click()`,
    'finance': `document.querySelector('.sidebar-item[data-view="finance"]').click()`,
    // A panel of a farm without a save and with nothing to show (drawn only).
    'panel-link-save': `document.querySelector('.sidebar-item[data-view="storage"]').click(); document.getElementById('hub-panel-body').innerHTML = linkSaveCtaHtml()`,
    // The farm settings' list of the game's saves (a save in the test game folder).
    'settings-save-list': `FT.fakeSave(); document.getElementById('settings-btn').click()`,
    // The arrow next to New season (shown as after a new season; no files written).
    'plan-undo-season': `(() => { const b = document.getElementById('undo-season-header-btn'); b.hidden = false; const l = t('undoNewSeasonHint').replace(/{n}/g, 3).replace(/{c}/g, 2); b.title = l; b.setAttribute('aria-label', l); b.scrollIntoView({ block: 'nearest' }); })()`,
    'plan-footer-csv': `document.getElementById('export-csv-btn').scrollIntoView({ block: 'end' })`,
    'new-season-done': `(() => { const d = s => s.replace(/{c}/g, 2).replace(/{n}/g, 3); showDialog({ title: d(t('newSeasonDoneTitle')), body: d(t('newSeasonDone')) + '\\n\\n' + d(t('newSeasonUndoLater')), confirmText: t('seasonModalOk'), extraText: t('undoNewSeasonShort'), extraQuiet: true, icon: 'fa-circle-check' }); })()`,
    'first-start-welcome': `exitBtn.click(); setTimeout(() => showFirstStartWelcome(), 100)`,
    'app-settings-shortcuts': `exitBtn.click(); setTimeout(() => { document.getElementById('app-settings-btn').click(); document.querySelector('#app-settings-modal .shortcut-list').scrollIntoView({ block: 'center' }); }, 100)`,
    'season-summary': `document.querySelector('.sidebar-item[data-view="seasonsummary"]').click()`,
    'field-soil-list': `showPlannerView('fieldsoil')`,
    'settings': `document.getElementById('settings-btn').click()`,
    'settings-multiplayer': `document.getElementById('settings-btn').click(); showSettingsTab('multiplayer')`,
    // Which crops are grassland: the farm's own choice next to what the game says.
    'settings-grassland': `document.getElementById('settings-btn').click(); showSettingsTab('planner'); document.getElementById('grassland-crops').scrollIntoView({ block: 'center' })`,
    'multiplayer-guide': `mpShowGuide()`,
    // A long room badge and farm name in the planner header: the badge shortens, balance, month and year stay whole (farm put back after drawing).
    'plan-header-room': `setTimeout(() => { const real = getCurrentFarm(); const farm = { ...real, shareDir: 'x', room: { room: 'WDXNFS', memberId: 'a', host: true } }; const was = getCurrentFarm, st = mpStatus[real.id]; getCurrentFarm = () => farm; mpStatus[real.id] = { roomOnline: 1, saveAt: new Date().toISOString(), saveBy: 'Claudia Neumann-Schäfer', saveDay: 21 }; mpRenderBadge(); getCurrentFarm = was; if (st) mpStatus[real.id] = st; else delete mpStatus[real.id]; document.getElementById('planner-farm-name').textContent = 'Green Valley Farm · Riverbend cooperative'; }, 150)`,
    // A room as its host sees it (stand-in members, drawn into the settings tab; the farm itself is untouched).
    'settings-room': `document.getElementById('settings-btn').click(); showSettingsTab('multiplayer'); (() => { const farm = { ...getCurrentFarm(), id: 'screen-room', shareDir: 'x', room: { room: 'K7M2QX', memberId: 'a', host: true, name: 'Green Valley coop' } }; const ago = m => new Date(Date.now() - m * 60000).toISOString(); mpRoomMembers['screen-room'] = [{ id: 'a', host: true, online: true, name: 'Anna', me: true, seen: ago(0) }, { id: 'b', host: false, online: true, name: 'Bartek', seen: ago(0) }, { id: 'c', host: false, online: false, name: 'Claudia Neumann-Schäfer', seen: ago(180) }]; document.getElementById('mp-settings').innerHTML = mpRoomSettingsHtml(farm, 'host', { saveAt: ago(4), saveBy: 'Anna', planRev: 3, planBy: 'Bartek', planAt: ago(1), roomOnline: 2 }); delete mpRoomMembers['screen-room']; })()`,
    'settings-room-player': `document.getElementById('settings-btn').click(); showSettingsTab('multiplayer'); (() => { const farm = { ...getCurrentFarm(), id: 'screen-room', shareDir: 'x', saveSource: 'shared', room: { room: 'K7M2QX', memberId: 'b', host: false, name: 'Green Valley coop' } }; const ago = m => new Date(Date.now() - m * 60000).toISOString(); mpRoomMembers['screen-room'] = [{ id: 'a', host: true, online: false, name: 'Anna', seen: ago(600) }, { id: 'b', host: false, online: true, name: 'Bartek', me: true, seen: ago(0) }]; document.getElementById('mp-settings').innerHTML = mpRoomSettingsHtml(farm, 'player', { saveAt: ago(900), saveBy: 'Anna', saveDay: 41, planRev: 3, planBy: 'Bartek', planAt: ago(1), roomOnline: 1 }); delete mpRoomMembers['screen-room']; })()`,
    'room-takeover': `(() => { const was = listGameSaves, day = mpCore.saveGameDay; mpCore.saveGameDay = dir => /savegame3/.test(dir) ? 38 : 41; listGameSaves = () => [{ file: 'C:/x/savegame3/careerSavegame.xml', slot: 3, name: 'Green Valley', map: 'Riverbend', date: '2026-12-04' }, { file: 'C:/x/savegame5/careerSavegame.xml', slot: 5, name: 'Green Valley – episode 12', map: 'Riverbend', date: '2026-12-05' }]; mpPickOwnSave({ ...getCurrentFarm(), mpOwnSavePath: '' }, { mapTitle: 'Riverbend' }); listGameSaves = was; mpCore.saveGameDay = day; })()`,
    'room-older-save': `showConfirm({ title: t('mpOlderSaveTitle'), body: t('mpOlderSaveBody').replace('{mine}', 40).replace('{theirs}', 41).replace('{name}', 'Anna'), confirmText: t('mpSendAnyway') })`,
    'room-create':`mpRoomCreate({ ...getCurrentFarm(), saveGamePath: 'none' })`,
    'room-invite': `mpRoomKeys['screen-room'] = { password: 'kq7m-2fxa-p9wd' }; mpRoomShowInvite({ id: 'screen-room', room: { room: 'K7M2QX' } }, 'mpRoomReadyTitle', 'mpRoomReadyBody').then(() => { delete mpRoomKeys['screen-room']; })`,
    'room-join': `(() => { const was = mpRoomClipboardText; mpRoomClipboardText = () => ''; mpRoomJoinDialog(); mpRoomClipboardText = was; })()`,
    'room-join-pasted': `(() => { const was = mpRoomClipboardText; mpRoomClipboardText = () => t('mpRoomInviteText').replace('{room}', 'K7M-2QX').replace('{name}', 'Green Valley').replace('{password}', 'kq7m-2fxa-p9wd'); mpRoomJoinDialog(); mpRoomClipboardText = was; })()`,
    'new-farm-join': `exitBtn.click(); setTimeout(() => document.querySelector('.add-farm-btn').click(), 100)`,
    'new-farm-name-missing': `exitBtn.click(); setTimeout(() => { document.querySelector('.add-farm-btn').click(); document.getElementById('new-farm-name').value = ''; document.getElementById('confirm-btn').click(); }, 100)`,
    'app-settings': `exitBtn.click(); setTimeout(() => document.getElementById('app-settings-btn').click(), 100)`,
    'app-settings-bottom': `exitBtn.click(); setTimeout(() => { document.getElementById('app-settings-btn').click(); document.getElementById('dev-farm-setting').hidden = false; setTimeout(() => { const c = document.querySelector('#app-settings-modal .modal-content'); c.scrollTop = c.scrollHeight; }, 50); }, 100)`,
    'news-badge': `FT.fakeNews(); setSetting('newsSeen', '[]'); renderNewsBadge(); exitBtn.click()`,
    'news': `FT.fakeNews(); setSetting('newsSeen', '[]'); exitBtn.click(); setTimeout(() => document.getElementById('news-btn').click(), 100)`,
    'news-poll': `FT.fakeNews(); setSetting('newsVotes', JSON.stringify({ 'test-next': ['a'] })); exitBtn.click(); setTimeout(() => showNewsWindow([newsPosts()[1]]), 100)`,
    // The tramline editor's Select tool, a set with an area selected and something copied (no save needed).
    'tramlines-editor-select': `exitBtn.click(); setTimeout(() => {
        dashboardView.style.display = 'none'; document.getElementById('tramlines-view').hidden = false;
        tl.saves = [{ dir: 'x', name: 'savegame1', title: 'Test map' }]; tl.saveDir = 'x'; tl.tab = 'editor';
        tl.entries = [{ name: 'Field 7', mapSize: 4096, x: 100, y: 100, w: 4, h: 4 }];
        tl.editor = { name: 'Field 7', entry: tl.entries[0], x: 96, y: 96, w: 8, h: 8, rgba: new Uint8ClampedArray(256), undo: [], mode: 'select', dirty: true, canvas: null, sel: { x0: 1, y0: 1, x1: 5, y1: 5 } };
        tlClip = { w: 4, h: 4, rgba: new Uint8ClampedArray(64), mapSize: 4096 };
        tlRenderSide();
    }, 100)`,
    'mod-manager': `FT.fakeMods(); mm.tab = 'mods'; exitBtn.click(); setTimeout(() => document.getElementById('modmanager-btn').click(), 100)`,
    'mod-manager-compare': `FT.fakeMods(); FT.fakeSave(); mm.tab = 'compare'; exitBtn.click(); setTimeout(() => document.getElementById('modmanager-btn').click(), 100)`,
    'holiday-start': `holidaySetPreview(true, holidayDevDate('12-15')); exitBtn.click()`,
    'holiday-advent': `holidaySetPreview(true, holidayDevDate('12-15')); setSetting('advent' + holidayNow().getFullYear(), '[6, 9]'); exitBtn.click(); setTimeout(openAdventCalendar, 100)`,
    'holiday-advent-door': `holidaySetPreview(true, holidayDevDate('12-24')); exitBtn.click(); setTimeout(() => { openAdventCalendar(); adventRenderDoor(24); }, 100)`,
    'holiday-advent-tip': `holidaySetPreview(true, holidayDevDate('12-24')); exitBtn.click(); setTimeout(() => { openAdventCalendar(); adventRenderDoor(15); }, 100)`,
    'holiday-start-scene': `holidaySetPreview(true, holidayDevDate('12-20')); exitBtn.click(); setTimeout(() => { holidayDrift.ground = holidayDrift.ground.map((v, i) => 8 + 20 * Math.abs(Math.sin(i / 9))); holidayDrift.cap = holidayDrift.cap.map((v, i) => 6 + 8 * Math.abs(Math.sin(i / 5))); holidayTractorDrive(); holidayTractor.el.style.animationDelay = '-5s'; }, 400)`,
    'holiday-timeline': `holidaySetPreview(true, holidayDevDate('12-20')); document.querySelector('#fields-view-switch [data-view="timeline"]').click()`,
    'holiday-year-review': `holidaySetPreview(true, holidayDevDate('12-28')); openYearReview(getCurrentFarm().id); yearReviewGo(1)`,
    'holiday-year-card': `holidaySetPreview(true, holidayDevDate('12-28')); openYearReview(getCurrentFarm().id); yearReviewGo(9)`,
    'holiday-fireworks': `fireworks.sessionYear = null; holidaySetPreview(true, holidayDevDate('01-01T10:00')); exitBtn.click(); setTimeout(() => { fireworks.until = performance.now() + 60000; }, 50)`,
    'holiday-countdown': `holidaySetPreview(true, holidayDevDate('12-31T23:58')); fireworksTick()`,
    'holiday-plan': `holidaySetPreview(true, holidayDevDate('12-15'))`,
    'holiday-livestock': `holidaySetPreview(true, holidayDevDate('12-28')); showPlannerView('livestock')`,
    'afc-editor': `exitBtn.click(); FT.fakeAfcZip().then(() => { setSetting('afcEditorFarm', DEV_FARM_ID); afcEdOpen(); afcEd.sel = 'SHEEP_LANDRACE'; afcEdApplyChanges({ 'SHEEP_LANDRACE|input|food|': afcEdCurve('SHEEP_LANDRACE|input|food|').keys.map(k => ({ ageMonth: k.ageMonth, value: k.value * 1.5 })) }); afcEd.scope = 'breed'; afcEdRender(); document.getElementById('afced-main').scrollTop = 0; })`,
    'afc-editor-curves': `exitBtn.click(); FT.fakeAfcZip().then(() => { setSetting('afcEditorFarm', DEV_FARM_ID); afcEdOpen(); afcEd.sel = 'SHEEP_LANDRACE'; afcEdApplyChanges({ 'SHEEP_LANDRACE|input|food|': afcEdCurve('SHEEP_LANDRACE|input|food|').keys.map(k => ({ ageMonth: k.ageMonth, value: k.value * 1.5 })) }); afcEd.scope = 'breed'; afcEdRender(); const m = document.getElementById('afced-main'); m.scrollTop = m.querySelector('.afced-group-box').offsetTop - m.offsetTop; })`,
    'afc-editor-picked': `exitBtn.click(); FT.fakeAfcZip().then(() => { setSetting('afcEditorFarm', DEV_FARM_ID); afcEdOpen(); afcEd.sel = 'COW_HOLSTEIN'; afcEd.scope = 'breed'; afcEdPickType('COW', true); afcEd.picked.delete('COW_ANGUS'); afcEdCopy([afcEdCurve('COW_HOLSTEIN|input|food|')], afcEdCurveLabel(afcEdCurve('COW_HOLSTEIN|input|food|'))); afcEdRender(); document.getElementById('afced-main').scrollTop = 0; })`,
    'afc-editor-farm': `exitBtn.click(); FT.fakeAfcZip().then(() => { setSetting('afcEditorFarm', DEV_FARM_ID); afcEdOpen(); afcEd.sel = 'SHEEP_LANDRACE'; afcEdApplyChanges({ 'SHEEP_LANDRACE|input|food|': afcEdCurve('SHEEP_LANDRACE|input|food|').keys.map(k => ({ ageMonth: k.ageMonth, value: k.value * 1.5 })) }); afcEd.scope = 'farm'; afcEdRender(); })`
};

// What's wrong on the screen as it is now. Runs in the page.
const CHECK = `(() => {
    const issues = [];
    const text = document.body.innerText;
    for (const [re, what] of [[/\\bundefined\\b/, 'the word undefined'], [/\\bNaN\\b/, 'the word NaN'], [/\\[object Object\\]/, '[object Object]'], [/\\{[a-zA-Z]+\\}/, 'an unfilled {placeholder}']]) {
        const m = text.match(re);
        if (m) issues.push(what + ' in: ' + text.slice(Math.max(0, m.index - 40), m.index + 40).replace(/\\s+/g, ' '));
    }
    // A translation key shown as text, or as a tooltip: t() falls back to the key.
    const isKey = s => /^[a-z]+[A-Z_][A-Za-z0-9_]*$/.test(s) && !(s in TRANSLATIONS.en);
    const shown = el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
        const s = walker.currentNode.textContent.trim();
        if (isKey(s) && walker.currentNode.parentElement.closest('script, style') === null && shown(walker.currentNode.parentElement)) issues.push('a raw key on screen: ' + s);
    }
    const allKeys = new Set(Object.keys(TRANSLATIONS.en));
    document.querySelectorAll('[title]').forEach(el => {
        const s = el.getAttribute('title').trim();
        if (shown(el) && /^[a-z]+[A-Z][A-Za-z0-9_]*$/.test(s) && !allKeys.has(s)) issues.push('a raw key as a tooltip: ' + s);
    });
    const root = document.documentElement;
    if (root.scrollWidth > root.clientWidth + 1) issues.push('the page scrolls sideways by ' + (root.scrollWidth - root.clientWidth) + ' px');
    document.querySelectorAll('.modal').forEach(m => {
        if (m.style.display !== 'flex') return;
        const c = m.querySelector('.modal-content, .app-dialog-content');
        if (c && c.scrollWidth > c.clientWidth + 1) issues.push('window #' + m.id + ' scrolls sideways by ' + (c.scrollWidth - c.clientWidth) + ' px');
    });
    // Controls past the window edge, unless they sit in something that scrolls.
    const scrolls = el => { for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) { if (/auto|scroll/.test(getComputedStyle(p).overflowX)) return true; } return false; };
    const seen = new Set();
    document.querySelectorAll('button, input, select, a').forEach(el => {
        if (!shown(el) || scrolls(el)) return;
        const r = el.getBoundingClientRect();
        const label = (el.textContent || el.className || el.id || el.tagName).trim().slice(0, 40);
        if ((r.right > innerWidth + 1 || r.left < -1) && !seen.has(label)) { seen.add(label); issues.push('past the window edge: ' + label); }
    });
    // Text cut off inside a button or a tab.
    const cut = new Set();
    document.querySelectorAll('button, th, .badge').forEach(el => {
        if (!shown(el) || el.scrollWidth <= el.clientWidth + 1 || !el.clientWidth) return;
        if (getComputedStyle(el).overflowX !== 'hidden') return;
        cut.add(el.textContent.trim().slice(0, 50));
    });
    return { issues, cut: [...cut].filter(Boolean) };
})()`;

module.exports = async function ({ win, js, wait, consoleErrors, repo }) {
    const outDir = path.join(repo, 'test-output', 'screens');
    // FP_SCREENS_ONLY=plan,feed-plan: just the screens whose name starts with one
    // of these. The pictures of the other screens from an earlier run stay.
    const only = (process.env.FP_SCREENS_ONLY || '').split(',').map(s => s.trim()).filter(Boolean);
    const views = Object.keys(VIEWS).filter(n => !only.length || only.some(p => n.startsWith(p)));
    if (!only.length) fs.rmSync(outDir, { recursive: true, force: true });
    fs.mkdirSync(outDir, { recursive: true });
    win.show();
    win.setResizable(true);
    const shots = [];
    let lastFrame = null;
    const languages = await js('APP_LANGUAGES');
    for (const lang of languages) {
        // The dev farm's names follow the language it was built in.
        await js(`applyLanguage(${JSON.stringify(lang)}); FT.freshFarm().then(() => 1)`);
        await wait(1000);
        for (const [w, h] of SIZES) {
            // One language at the small size keeps the run short: Polish, the one
            // the app is developed in. The others run at the main size.
            if (w !== SIZES[0][0] && lang !== 'pl') continue;
            win.setContentSize(w, h);
            await wait(300);
            for (const name of views) {
                consoleErrors.length = 0;
                const fieldsBefore = await js('JSON.stringify(getCurrentFarm().fields)');
                await js(`FT.freshView(${JSON.stringify(VIEWS[name])})`);
                await wait(250);
                const { issues, cut } = await js(CHECK);
                // Looking at a screen must not change the farm. A screen shown from
                // the start screen (app settings) has no farm open: nothing to compare.
                const fieldsAfter = await js('getCurrentFarm() && JSON.stringify(getCurrentFarm().fields)');
                if (fieldsAfter && fieldsAfter !== fieldsBefore && name !== 'start-screen' && !name.startsWith('holiday-start') && !name.startsWith('holiday-advent') && name !== 'holiday-fireworks' && !name.startsWith('mod-manager') && !name.startsWith('tramlines') && !name.startsWith('news') && !name.startsWith('afc-editor')) issues.push('opening it changed the fields');
                consoleErrors.filter(e => !/ResizeObserver loop/.test(e)).forEach(e => issues.push('console error: ' + e));
                // The first capture after a change can return the frame before it.
                // Two painted frames first (capped, a hidden page paints none).
                win.webContents.invalidate();
                await js(`Promise.race([new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(1)))), new Promise(r => setTimeout(() => r(0), 1000))])`);
                await wait(250);
                await win.webContents.capturePage();
                const file = `${lang}-${w}x${h}-${name}.jpg`;
                // A frame the same as the last screen's is the old one still: wait for the new.
                let image = await win.webContents.capturePage();
                for (let k = 0; k < 8 && lastFrame && image.toBitmap().equals(lastFrame); k++) {
                    win.webContents.invalidate();
                    await wait(300);
                    image = await win.webContents.capturePage();
                }
                lastFrame = image.toBitmap();
                fs.writeFileSync(path.join(outDir, file), image.toJPEG(78));
                shots.push({ name, lang, size: `${w}x${h}`, file, issues, cut });
                await js(`FT.backToPlan()`);
            }
        }
    }
    const rows = shots.map(s => `<figure class="${s.issues.length ? 'bad' : ''}"><a href="${s.file}"><img loading="lazy" src="${s.file}"></a>
        <figcaption><b>${s.lang} ${s.size} ${s.name}</b>${[...s.issues, ...s.cut.map(c => 'text cut off: ' + c)].map(i => `<div>${i.replace(/</g, '&lt;')}</div>`).join('')}</figcaption></figure>`).join('\n');
    fs.writeFileSync(path.join(outDir, 'index.html'), `<!doctype html><meta charset="utf-8"><title>Farmer Planner screens</title>
<style>body{font:14px sans-serif;margin:16px;background:#222;color:#eee}main{display:grid;grid-template-columns:repeat(auto-fill,minmax(420px,1fr));gap:12px}
figure{margin:0;background:#333;padding:8px}figure.bad{outline:3px solid #e55}img{width:100%;display:block}figcaption div{color:#fb8;margin-top:4px}</style>
<h1>${shots.length} screens</h1><main>${rows}</main>`);
    const bad = shots.filter(s => s.issues.length);
    bad.forEach(s => s.issues.forEach(i => console.log(` FAIL  ${s.lang} ${s.size} ${s.name}: ${i}`)));
    const cut = [...new Set(shots.flatMap(s => s.cut.map(c => `${s.lang}: ${c}`)))];
    if (cut.length) console.log(`\nText cut off, worth a look (${cut.length}):\n` + cut.map(c => '  ' + c).join('\n'));
    console.log(`\n${shots.length} screens, ${bad.length} with problems. Look through them: test-output/screens/index.html`);
    return bad.length ? 1 : 0;
};
