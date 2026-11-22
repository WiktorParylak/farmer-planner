// Dev-time generator for `data/default-barns.json`: the base game's animal
// buildings with their price, daily upkeep and how many animals they hold.
// The breeding planner needs them and the app can't count on finding the
// game's install folder. NOT used at runtime — run it when the game updates.
//
// Usage:
//   node tools/generate-default-barns.js "<path to FS25 install>"
//
// Mirrors readBarnPlaceableXml in feed.js (regex instead of DOMParser).

const fs = require('fs');
const path = require('path');

function tagValue(xml, tag) {
    const m = xml.match(new RegExp('<' + tag + '>\\s*([^<]*?)\\s*</' + tag + '>'));
    return m ? m[1] : null;
}

function getAttr(attrs, name) {
    const m = attrs.match(new RegExp('\\b' + name + '\\s*=\\s*"([^"]*)"'));
    return m ? m[1] : null;
}

// -> { price, dailyUpkeep, animalType, maxNumAnimals, nameKey } or null when not an animal building.
function readBarnPlaceableXml(xml) {
    const animals = xml.match(/<husbandry\b[\s\S]*?<animals\b([^>]*)>/);
    if (!animals) return null;
    const type = getAttr(animals[1], 'type');
    const max = parseInt(getAttr(animals[1], 'maxNumAnimals'), 10);
    if (!type) return null;
    const num = tag => { const v = parseFloat(tagValue(xml, tag)); return isNaN(v) ? null : v; };
    return {
        price: num('price'),
        dailyUpkeep: num('dailyUpkeep'),
        animalType: type.toUpperCase(),
        maxNumAnimals: isNaN(max) ? null : max,
        nameKey: tagValue(xml, 'name')
    };
}

function walk(dir, out) {
    fs.readdirSync(dir, { withFileTypes: true }).forEach(e => {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) walk(p, out);
        else if (e.name.toLowerCase().endsWith('.xml')) out.push(p);
    });
    return out;
}

function main() {
    const install = process.argv[2];
    const root = install && path.join(install, 'data', 'placeables');
    if (!root || !fs.existsSync(root)) {
        console.error('Usage: node tools/generate-default-barns.js "<FS25 install>"');
        process.exit(1);
    }
    const barns = {};
    walk(root, []).forEach(file => {
        const info = readBarnPlaceableXml(fs.readFileSync(file, 'utf-8'));
        if (!info) return;
        // The key is how placeables.xml names the building: data/placeables/... in lower case.
        const key = path.relative(install, file).replace(/\\/g, '/').toLowerCase();
        barns[key] = info;
        console.log(`${key} — ${info.animalType} ×${info.maxNumAnimals}, ${info.price} + ${info.dailyUpkeep}/day`);
    });
    const outPath = path.join(__dirname, '..', 'data', 'default-barns.json');
    fs.writeFileSync(outPath, JSON.stringify(barns, null, 2) + '\n', 'utf-8');
    console.log(`\n${Object.keys(barns).length} animal building(s) written to ${outPath}`);
}

if (require.main === module) main();

module.exports = { readBarnPlaceableXml };
