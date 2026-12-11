// Fields as the game's soil shows them, no DOM: the worked ground of the save
// (densityMap_ground ≠ 0) against the map's farmlands. FS25 numbers each field
// after the farmland it lies on, and keeps neighbouring fields apart with a
// strip of ground that isn't worked. Work that strip and the two fields are one
// piece of soil: joined.

// Above this the ground is looked at in blocks (a 4x map's 16384² ground map
// would need gigabytes); a block counts its worked pixels, so no area is lost.
const GROUND_MAX_DIM = 4096;

// A field only counts as joined to another when this much of one piece of
// soil lies on each (ha): a headland cut a little into the neighbour isn't a join.
const JOIN_MIN_HA = 0.1;
// Pieces of soil smaller than this are left out (ha): a stray pass, a yard.
const PIECE_MIN_HA = 0.02;
// Worked soil narrower than this (m) doesn't join two fields: a joining strip
// is worked across its whole width, a pass along the edge isn't.
const BRIDGE_M = 6;

// ground: { dim, values } (gdmDecode of densityMap_ground; any channel ≠ 0 = worked)
// farmlands: { w, h, data } (the map's farmlands info layer, value = farmland id)
// mapSize: metres across the map. fieldIds: the fields to look at (owned ones).
// Returns { fields: { id: { ha, groupHa } }, groups: [[ids…] joined, sorted] }
//   ha = the field's worked area (its share of a joined piece by the farmland
//   it lies on); groupHa = the area of all the fields it is joined with (= ha alone).
function groundFieldAreas(ground, farmlands, mapSize, fieldIds, opts = {}) {
    const want = new Set((fieldIds || []).map(String));
    const step = Math.max(1, Math.ceil(ground.dim / (opts.maxDim || GROUND_MAX_DIM)));
    const gd = Math.ceil(ground.dim / step);
    const pxHa = (mapSize / ground.dim) * (mapSize / ground.dim) / 10000;

    // Worked pixels per cell.
    const count = new Uint8Array(gd * gd);
    const gv = ground.values, dim = ground.dim;
    for (let y = 0; y < dim; y++) {
        const row = ((y / step) | 0) * gd, o = y * dim;
        for (let x = 0; x < dim; x++) if (gv[o + x]) count[row + ((x / step) | 0)]++;
    }

    // Shrunk first, so a narrow strip of worked soil doesn't join two fields;
    // the pieces then grow back over all their soil.
    const cellM = mapSize / gd;
    const rounds = Math.max(1, Math.round((opts.bridgeM != null ? opts.bridgeM : BRIDGE_M) / 2 / cellM));
    let core = new Uint8Array(gd * gd);
    for (let i = 0; i < core.length; i++) core[i] = count[i] ? 1 : 0;
    for (let r = 0; r < rounds; r++) {
        const next = new Uint8Array(gd * gd);
        for (let y = 1; y < gd - 1; y++) for (let x = 1; x < gd - 1; x++) {
            const i = y * gd + x;
            if (core[i] && core[i - 1] && core[i + 1] && core[i - gd] && core[i + gd]) next[i] = 1;
        }
        core = next;
    }
    const lab = new Int32Array(gd * gd);
    const parent = [0];
    const find = a => { while (parent[a] !== a) { parent[a] = parent[parent[a]]; a = parent[a]; } return a; };
    for (let y = 0; y < gd; y++) for (let x = 0; x < gd; x++) {
        const i = y * gd + x;
        if (!core[i]) continue;
        const up = y ? lab[i - gd] : 0, left = x ? lab[i - 1] : 0;
        if (!up && !left) { parent.push(parent.length); lab[i] = parent.length - 1; }
        else if (up && left) {
            const a = find(up), b = find(left);
            lab[i] = Math.min(a, b);
            if (a !== b) parent[Math.max(a, b)] = Math.min(a, b);
        } else lab[i] = up || left;
    }
    for (let i = 0; i < lab.length; i++) if (lab[i]) lab[i] = find(lab[i]);
    let ring = [];
    const spread = (i, l) => { if (count[i] && !lab[i]) { lab[i] = l; ring.push(i); } };
    const around = (i, l) => {
        const x = i % gd;
        if (x) spread(i - 1, l);
        if (x < gd - 1) spread(i + 1, l);
        if (i >= gd) spread(i - gd, l);
        if (i < gd * (gd - 1)) spread(i + gd, l);
    };
    for (let i = 0; i < lab.length; i++) if (lab[i]) around(i, lab[i]);
    while (ring.length) {
        const now = ring;
        ring = [];
        for (let k = 0; k < now.length; k++) around(now[k], lab[now[k]]);
    }
    // A worked pixel no core reached (a lone strip): a piece of its own.
    for (let i = 0; i < lab.length; i++) if (count[i] && !lab[i]) {
        parent.push(parent.length);
        lab[i] = parent.length - 1;
        ring = [i];
        while (ring.length) { const now = ring; ring = []; for (let k = 0; k < now.length; k++) around(now[k], lab[i]); }
    }

    // Each piece: worked pixels per farmland it lies on.
    const fx = farmlands.w / gd, fy = farmlands.h / gd;
    const pieces = new Map();   // label -> { px, on: { farmlandId: px } }
    for (let y = 0; y < gd; y++) {
        const frow = Math.min(farmlands.h - 1, Math.floor((y + 0.5) * fy)) * farmlands.w;
        for (let x = 0; x < gd; x++) {
            const i = y * gd + x, l = lab[i];
            if (!l) continue;
            let p = pieces.get(l);
            if (!p) { p = { px: 0, on: {} }; pieces.set(l, p); }
            p.px += count[i];
            const id = farmlands.data[frow + Math.min(farmlands.w - 1, Math.floor((x + 0.5) * fx))];
            if (id) p.on[id] = (p.on[id] || 0) + count[i];
        }
    }

    // Fields a piece belongs to: the wanted farmlands it really lies on. A piece
    // mostly on one field and only grazing another belongs to the first alone.
    const joinPx = (opts.joinMinHa != null ? opts.joinMinHa : JOIN_MIN_HA) / pxHa;
    const minPx = (opts.pieceMinHa != null ? opts.pieceMinHa : PIECE_MIN_HA) / pxHa;
    const owner = {};
    const ofField = id => { while (owner[id] !== id) id = owner[id]; return id; };
    const ownPx = {};
    const kept = [];
    pieces.forEach(p => {
        if (p.px < minPx) return;
        const on = Object.keys(p.on).filter(id => want.has(String(id)));
        if (!on.length) return;
        on.sort((a, b) => p.on[b] - p.on[a]);
        const members = on.filter((id, k) => k === 0 || p.on[id] >= joinPx);
        members.forEach(id => { if (owner[id] === undefined) owner[id] = id; });
        for (let k = 1; k < members.length; k++) {
            const a = ofField(members[0]), b = ofField(members[k]);
            if (a !== b) owner[b] = a;
        }
        kept.push({ members, px: p.px, on: p.on });
    });
    // Area: a piece of one field goes to it whole (headlands over the line
    // too); a joined piece to each member as its share, and whole to the group.
    const groupPx = {};
    kept.forEach(k => {
        const root = ofField(k.members[0]);
        groupPx[root] = (groupPx[root] || 0) + k.px;
        if (k.members.length === 1) { ownPx[k.members[0]] = (ownPx[k.members[0]] || 0) + k.px; return; }
        const onMembers = k.members.reduce((s, id) => s + k.on[id], 0);
        k.members.forEach(id => { ownPx[id] = (ownPx[id] || 0) + k.px * k.on[id] / onMembers; });
    });
    const byRoot = {};
    Object.keys(owner).forEach(id => { const r = ofField(id); (byRoot[r] = byRoot[r] || []).push(String(id)); });
    const groups = Object.values(byRoot).filter(g => g.length > 1)
        .map(g => g.sort((a, b) => a - b))
        .sort((a, b) => a[0] - b[0]);
    const fields = {};
    Object.keys(owner).forEach(id => {
        const r = ofField(id);
        fields[String(id)] = { ha: (ownPx[id] || 0) * pxHa, groupHa: groupPx[r] * pxHa };
    });
    return { fields, groups };
}

// "3-4" for a group of fields, the way the plan writes joined fields.
function joinedFieldNumber(ids) {
    return ids.map(String).sort((a, b) => a - b).join('-');
}

module.exports = { groundFieldAreas, joinedFieldNumber, GROUND_MAX_DIM, JOIN_MIN_HA, PIECE_MIN_HA, BRIDGE_M };
