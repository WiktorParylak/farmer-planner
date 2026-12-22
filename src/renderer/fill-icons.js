// The game's fill type icons (data/fill-icons, made by tools/generate-fill-icons.js)
// next to crop, fertilizer, feed, product and animal names. Loaded before
// renderer.js: only constants and functions, the folder is read on first use.
// Map mods bring their own icons for their fill types (readMapFillIcons).

// __dirname here is the folder of index.html (src/renderer).
const FILL_ICON_DIR = require('path').join(__dirname, '..', '..', 'data', 'fill-icons');
const FILL_ICON_URL = '../../data/fill-icons/';

// Our names (crop keys, fill types from the save) whose icon file is called differently.
const FILL_ICON_ALIASES = {
    oilseedradish: 'oilradish',
    meadow: 'grass',
    milk: 'milkcow',
    buffalomilk: 'milkbuffalo',
    goatmilk: 'milkgoat',
    sunfloweroil: 'oilsunflower',
    canolaoil: 'oilcanola',
    oliveoil: 'oilolive',
    hay: 'drygrasswindrow',
    drygrass: 'drygrasswindrow',
    foragemixing: 'foragemix',
    seed: 'seeds',
    eggs: 'egg',
    cowwaterbuffalo: 'buffalo',
};

// Animal sub types (COW_HOLSTEIN, PIG_LANDRACE) take their species' icon.
const FILL_ICON_SPECIES = ['cow', 'pig', 'sheep', 'goat', 'horse', 'chicken', 'buffalo'];

let fillIconIndex = null;
// The open farm's map icons ({ normalised fill type: file URL }), set in loadFarmConfigs.
let MAP_FILL_ICONS = {};
// Its fill types that use one of the game's icons ({ normalised fill type: bundled icon }).
let MAP_BASE_ICONS = {};

function setMapFillIcons(res) {
    MAP_FILL_ICONS = {};
    MAP_BASE_ICONS = (res && res.base) || {};
    const toUrl = require('url').pathToFileURL;
    Object.entries((res && res.icons) || {}).forEach(([k, p]) => { MAP_FILL_ICONS[k] = toUrl(p).href; });
}

// URL of the icon for a crop key or fill type: the map's own first, then the game's.
function fillIconSrc(name) {
    if (!name) return null;
    const norm = String(name).toLowerCase().replace(/[\s_-]+/g, '');
    const mapHit = MAP_FILL_ICONS[norm] || MAP_FILL_ICONS[FILL_ICON_ALIASES[norm]];
    if (mapHit) return mapHit;
    const key = fillIconKey(name);
    return key ? FILL_ICON_URL + key + '.png' : null;
}

function fillIconKey(name) {
    if (!name) return null;
    if (!fillIconIndex) {
        try {
            fillIconIndex = new Set(require('fs').readdirSync(FILL_ICON_DIR)
                .filter(f => f.endsWith('.png')).map(f => f.slice(0, -4)));
        } catch (e) {
            fillIconIndex = new Set();
        }
    }
    const key = String(name).toLowerCase().replace(/[\s_-]+/g, '');
    const hit = FILL_ICON_ALIASES[key] || key;
    if (fillIconIndex.has(hit)) return hit;
    if (fillIconIndex.has(MAP_BASE_ICONS[key])) return MAP_BASE_ICONS[key];
    // A map's winter or spring kind of a game crop (WINTERWHEAT, BARLEY_WINTER).
    const plain = key.replace(/^(winter|spring)|(winter|spring)$/, '');
    if (plain !== key && fillIconIndex.has(plain)) return plain;
    const species = String(name).toLowerCase().split(/[\s_-]+/)[0];
    return FILL_ICON_SPECIES.includes(species) && fillIconIndex.has(species) ? species : null;
}

// <img> for a crop key or fill type, or '' when the game has no icon for it.
function fillIconHtml(name, extraClass) {
    const src = fillIconSrc(name);
    if (!src) return '';
    return `<img class="fill-icon${extraClass ? ' ' + extraClass : ''}" src="${src.replace(/"/g, '%22')}" alt="" aria-hidden="true" draggable="false">`;
}
