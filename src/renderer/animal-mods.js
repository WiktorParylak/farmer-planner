// Animal mods that change how much the herds eat, read from the savegame and
// the mods themselves so the feed planner matches what the game really does.
//
// Base game: animals.xml food/straw values are per month ("one 24-hour day
// per month" — environment.timeAdjustment spreads them over however many
// days a month has), so monthly consumption doesn't depend on days/month.
//
// FS25_AnimalFoodCalculator (AFC), settings in <savegame>/afcConsumptionScaling.xml:
//   scale = enabled ? (autoScaleByDays ? daysPerPeriod : 1) * customMultiplier : 1
//   (AFCConsumptionScaling:getScaleFactor; modes vanilla/auto/manual/hybrid),
//   applied to food, water and straw, and to what the animals give (milk,
//   manure, slurry, pallets — getOutputProductionScaleFactor). Its
//   referenceSource picks whose animals.xml curves the barns follow, inputs
//   and outputs alike: custom = AFC's own xmls/animals.xml, animalpackage =
//   FS25_AnimalPackage_vanillaEdition's, basegame = the game's, map /
//   effective = whatever the game loaded.
//   1.2: seasonalWoolEnabled — the wool of the sheep breeds in
//   AFC_SHEAR_MONTHS piles up and comes out only in their shearing months
//   (AFCSeasonalWool), the year's total unchanged.
//
// FS25_EnhancedAnimalSystem (EAS): a cluster that has given birth eats
//   food x <lactation><key month=monthsSinceLastBirth+1 food=…> from the mod's
//   xmls/<species>.xml (EAS_AnimalCluster.getLactationFoodFactor).
//   Milk (EAS_PlaceableHusbandryMilk / …Pallets for *MILK fill types) only
//   flows while hadABirth and reproduction < 80, at the age curve x
//   <key month=monthsSinceLastBirth milk=…>; no key for that month -> 0
//   (EAS_AnimalCluster.getLactationMilkFactor).
const fs = require('fs');
const path = require('path');
const { openMod } = require('./savegame-soil');
const { locateMod } = require('./mod-locator');

const AFC_MOD = 'FS25_AnimalFoodCalculator';
const EAS_MOD = 'FS25_EnhancedAnimalSystem';
const ANIMAL_PACKAGE_MOD = 'FS25_AnimalPackage_vanillaEdition';

// AFCSeasonalWool.profileBySubType: calendar months (1 = January) the wool is
// sheared in. Exact subTypes only, as in the mod. Animals younger than
// AFC_FIRST_SHEAR_AGE months aren't sheared yet.
const AFC_SHEAR_MONTHS = {
    SHEEP_LANDRACE: [6], SHEEP_BLACK_WELSH: [6],
    SHEEP_STEINSCHAF: [5, 10], SHEEP_SWISS_MOUNTAIN: [5, 10],
    EWE_MERINO: [6], RAM_MERINO: [6], EWE_SUFFOLK: [6], RAM_SUFFOLK: [6],
    EWE_MOUNTAINSHEEP: [5, 10], RAM_MOUNTAINSHEEP: [5, 10]
};
const AFC_FIRST_SHEAR_AGE = 8;

// Shearing months of a breed under AFC's seasonal wool, or null.
function afcShearMonths(afc, subType) {
    if (!afc || !afc.seasonalWool) return null;
    return AFC_SHEAR_MONTHS[String(subType || '').toUpperCase()] || null;
}

// Animal Package has no single animals.xml: every species (and some breeds)
// has its own definition file in its own folder. Any XML in the mod with an
// <animal type> holding <subType> entries counts.
function readAnimalPackageXmls(mod) {
    const out = [];
    mod.listAll('').filter(n => n.endsWith('.xml')).forEach(rel => {
        const xml = readText(mod, rel);
        if (xml && /<animal\s[^>]*\btype\s*=/i.test(xml) && /<subType\s/i.test(xml)) out.push(xml);
    });
    return out;
}

function attr(tag, name) {
    const m = tag.match(new RegExp('\\b' + name + '\\s*=\\s*"([^"]*)"'));
    return m ? m[1] : null;
}

function readText(mod, rel) {
    const b = mod.read(rel);
    return b ? b.toString('utf-8') : null;
}

// EAS lactation tables per animal type ("COW") -> { month: { food, milk } },
// from the mod's xmls/*.xml.
function readEasLactation(mod) {
    const byType = {};
    mod.list('xmls/').filter(n => n.endsWith('.xml')).forEach(rel => {
        const xml = readText(mod, rel);
        if (!xml) return;
        for (const am of xml.matchAll(/<animal\b([^>]*)>([\s\S]*?)<\/animal>/g)) {
            const type = (attr(am[1], 'type') || '').toUpperCase();
            const lact = (am[2].match(/<lactation>([\s\S]*?)<\/lactation>/) || [])[1];
            if (!type || !lact) continue;
            const table = {};
            for (const k of lact.matchAll(/<key\b[^>]*>/g)) {
                const month = parseInt(attr(k[0], 'month'), 10);
                const food = parseFloat(attr(k[0], 'food'));
                const milk = parseFloat(attr(k[0], 'milk'));
                if (isNaN(month) || (isNaN(food) && isNaN(milk))) continue;
                table[month] = { food: isNaN(food) ? 1 : food, milk: isNaN(milk) ? null : milk };
            }
            if (Object.keys(table).length) byType[type] = table;
        }
    });
    return byType;
}

// EAS breeding rules from the same xmls/*.xml (EAS_AnimalSystem.loadSubTypeValues):
// per animal type -> { inseminationCost, maxAge, maxAgeDiePercentage,
// healthEmptyDiePercentage, subTypes: { default | SUBTYPE: { offspring: [{ n, p }],
// insemination: { byMonth: { monthsSinceLastBirth: % }, tooOldAge, steps }, malePart } } }.
function readEasBreeding(mod) {
    const byType = {};
    const num = (s, name) => { const v = parseFloat(attr(s, name)); return isNaN(v) ? null : v; };
    mod.list('xmls/').filter(n => n.endsWith('.xml')).forEach(rel => {
        const xml = readText(mod, rel);
        if (!xml) return;
        for (const am of xml.matchAll(/<animal\b([^>]*)>([\s\S]*?)<\/animal>/g)) {
            const type = (attr(am[1], 'type') || '').toUpperCase();
            if (!type) continue;
            const entry = {
                inseminationCost: num(am[1], 'inseminationCost'),
                maxAge: num(am[1], 'maxAge'),
                maxAgeDiePercentage: num(am[1], 'maxAgeDiePercentage'),
                healthEmptyDiePercentage: num(am[1], 'healthEmptyDiePercentage'),
                subTypes: {}
            };
            for (const st of am[2].matchAll(/<subType\b([^>]*?)(?:\/>|>([\s\S]*?)<\/subType>)/g)) {
                const name = attr(st[1], 'subType');
                if (!name) continue;
                entry.subTypes[name] = parseEasSubTypeBody(st[2] || '', attr(st[1], 'malePart'));
            }
            byType[type] = entry;
        }
    });
    return byType;
}

// <reproduction><key numOfAnimals probability> and <inseminationProbabilities>
// of one subType (EAS's own files and a breed's animals.xml use the same tags).
function parseEasSubTypeBody(body, malePart) {
    const out = {};
    if (malePart) out.malePart = malePart;
    // Not the game's self-closing <reproduction minAgeMonth … />.
    const repro = (body.match(/<reproduction\b(?:[^>]*[^/>])?>([\s\S]*?)<\/reproduction>/) || [])[1];
    if (repro) {
        const offspring = [...repro.matchAll(/<key\b[^>]*>/g)]
            .map(k => ({ n: parseInt(attr(k[0], 'numOfAnimals'), 10), p: parseFloat(attr(k[0], 'probability')) }))
            .filter(k => !isNaN(k.n) && k.p > 0);
        if (offspring.length) out.offspring = offspring;
    }
    const ins = body.match(/<inseminationProbabilities\b([^>]*)>([\s\S]*?)<\/inseminationProbabilities>/);
    if (ins) {
        const byMonth = {};
        for (const k of ins[2].matchAll(/<key\b[^>]*>/g)) {
            const m = parseInt(attr(k[0], 'monthSinceLastBirth'), 10);
            const p = parseFloat(attr(k[0], 'probability'));
            if (!isNaN(m) && !isNaN(p)) byMonth[m] = p;
        }
        const tooOld = parseFloat(attr(ins[1], 'tooOldAge'));
        const steps = parseFloat(attr(ins[1], 'steps'));
        out.insemination = { byMonth, tooOldAge: isNaN(tooOld) ? null : tooOld, steps: isNaN(steps) ? null : steps };
    }
    return out;
}

// -> { daysPerPeriod, afc: null | {...}, eas: null | {...}, animalPackageXml: [] }
// skip: Set of app mod ids switched off for the farm ('afc', 'eas', 'animalPackage').
function readAnimalMods(careerSavegamePath, skip = new Set()) {
    const out = { daysPerPeriod: 1, afc: null, eas: null, animalPackageXml: [] };
    if (!careerSavegamePath || !fs.existsSync(careerSavegamePath)) return out;
    const saveDir = path.dirname(careerSavegamePath);
    let career = '';
    try { career = fs.readFileSync(careerSavegamePath, 'utf-8'); } catch { return out; }
    const days = parseInt((career.match(/<plannedDaysPerPeriod>(\d+)</) || [])[1], 10);
    if (days > 0) out.daysPerPeriod = days;
    const active = new Set([...career.matchAll(/<mod\b[^>]*\bmodName="([^"]+)"/g)].map(m => m[1]));
    const openSaveMod = name => { const dir = locateMod(careerSavegamePath, name); return dir ? openMod(dir, name) : null; };

    // The game loads Animal Package's breeds, so the barns follow its curves.
    if (active.has(ANIMAL_PACKAGE_MOD) && !skip.has('animalPackage')) {
        let mod = null;
        try {
            mod = openSaveMod(ANIMAL_PACKAGE_MOD);
            if (mod) out.animalPackageXml = readAnimalPackageXmls(mod);
            if (mod && !out.animalPackageXml.length) console.warn('Animal Package: no animal definitions found in the mod');
        } catch (e) { console.warn('Animal Package definitions unreadable', e); }
        finally { if (mod) mod.close(); }
    }

    if (active.has(AFC_MOD) && !skip.has('afc')) {
        const afc = { enabled: false, autoScaleByDays: false, customMultiplier: 1, mode: 'vanilla', referenceSource: 'effective', seasonalWool: false, referenceXml: [] };
        try {
            const s = fs.readFileSync(path.join(saveDir, 'afcConsumptionScaling.xml'), 'utf-8');
            const tag = (s.match(/<settings\b[^>]*>/) || [''])[0];
            afc.enabled = attr(tag, 'enabled') === 'true';
            afc.autoScaleByDays = attr(tag, 'autoScaleByDays') === 'true';
            const mult = parseFloat(attr(tag, 'customMultiplier'));
            afc.customMultiplier = isNaN(mult) ? 1 : Math.min(100, Math.max(0, mult));
            afc.mode = (attr(tag, 'mode') || 'vanilla').toLowerCase();
            afc.referenceSource = (attr(tag, 'referenceSource') || 'effective').toLowerCase();
            afc.seasonalWool = attr(tag, 'seasonalWoolEnabled') === 'true';
        } catch { /* no settings file yet — AFC defaults (off) */ }
        afc.scale = afc.enabled ? (afc.autoScaleByDays ? out.daysPerPeriod : 1) * afc.customMultiplier : 1;

        // Curves the barns follow under AFC's reference source.
        const refSrc = afc.referenceSource;
        let refMod = null;
        try {
            if (refSrc === 'custom') {
                refMod = openSaveMod(AFC_MOD);
                const xml = refMod && readText(refMod, 'xmls/animals.xml');
                if (xml) afc.referenceXml.push(xml);
            } else if (refSrc === 'animalpackage' && !skip.has('animalPackage')) {
                if (out.animalPackageXml.length) afc.referenceXml.push(...out.animalPackageXml);
                else {
                    refMod = openSaveMod(ANIMAL_PACKAGE_MOD);
                    if (refMod) afc.referenceXml.push(...readAnimalPackageXmls(refMod));
                }
            }
        } catch (e) { console.warn('AFC reference curves unreadable', e); }
        finally { if (refMod) refMod.close(); }
        out.afc = afc;
    }

    if (active.has(EAS_MOD) && !skip.has('eas')) {
        let mod = null;
        try {
            mod = openSaveMod(EAS_MOD);
            if (mod) out.eas = { lactation: readEasLactation(mod), breeding: readEasBreeding(mod) };
        } catch (e) { console.warn('EAS lactation data unreadable', e); }
        finally { if (mod) mod.close(); }
    }
    return out;
}

// EAS food factor for one cluster (1 when EAS isn't in play or it hasn't calved).
function easFoodFactor(eas, animalType, cluster) {
    if (!eas || !cluster || !cluster.hadABirth) return 1;
    const table = eas.lactation[String(animalType || '').toUpperCase()];
    if (!table) return 1;
    const key = table[(parseInt(cluster.monthsSinceLastBirth, 10) || 0) + 1];
    return key && typeof key.food === 'number' ? key.food : 1;
}

// EAS milk factor for one cluster, or null when the mod has no lactation
// table for this species (milk then follows the plain age curve).
function easMilkFactor(eas, animalType, cluster) {
    if (!eas || !cluster) return null;
    const table = eas.lactation[String(animalType || '').toUpperCase()];
    if (!table || !Object.values(table).some(k => k.milk !== null)) return null;
    if (!cluster.hadABirth || (parseFloat(cluster.reproduction) || 0) >= 80) return 0;
    const key = table[parseInt(cluster.monthsSinceLastBirth, 10) || 0];
    return key && typeof key.milk === 'number' ? key.milk : 0;
}

module.exports = { readAnimalMods, easFoodFactor, easMilkFactor, afcShearMonths, AFC_FIRST_SHEAR_AGE, parseEasSubTypeBody };
