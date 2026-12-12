// Dev-time generator for `data/fill-icons/*.png` — the game's fill type icons
// (hud_fill_*.dds, BC7) shrunk to 64 px PNGs the app can show next to crops,
// fertilizers, feed and products. NOT used at runtime; run again when the game
// adds fill types.
//
// Usage:
//   node tools/generate-fill-icons.js "<folder with hud_fill_*.dds>"
//
// The icons sit inside the game's dataS.gar, so the folder is one the player
// unpacked themselves. Output names are the normalised fill type key
// (lowercase, no underscores: hud_fill_liquidManure.dds -> liquidmanure.png),
// the same key fill-icons.js looks up.

const fs = require('fs');
const path = require('path');
const { ddsIconPng } = require('../src/renderer/dds');

const SIZE = 64;
const OUT_DIR = path.join(__dirname, '..', 'data', 'fill-icons');

function main() {
    const dir = process.argv[2];
    if (!dir || !fs.existsSync(dir)) {
        console.error('Usage: node tools/generate-fill-icons.js "<folder with hud_fill_*.dds>"');
        process.exit(1);
    }
    fs.mkdirSync(OUT_DIR, { recursive: true });
    let written = 0;
    for (const file of fs.readdirSync(dir).sort()) {
        const m = file.match(/^hud_fill_(.+)\.dds$/i);
        if (!m) continue;
        const png = ddsIconPng(fs.readFileSync(path.join(dir, file)), SIZE);
        if (!png) { console.warn('skipped (format): ' + file); continue; }
        const key = m[1].toLowerCase().replace(/_/g, '');
        fs.writeFileSync(path.join(OUT_DIR, key + '.png'), png);
        written++;
    }
    console.log(`${written} icons -> ${OUT_DIR}`);
}

main();
