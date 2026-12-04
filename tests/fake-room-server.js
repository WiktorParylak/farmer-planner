// The rooms server (farmer-planner-website: public/sync/api.php) in memory, for
// the tests: the same actions, answers, limits and checks. Keep the two alike.
const crypto = require('crypto');

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const LIMITS = { blob: 6 * 1024 * 1024, room: 40 * 1024 * 1024, files: 400, members: 16, joinTries: 10, roomsPerDay: 3, memberBlob: 2048, cardBlob: 4096 };

const sha256 = s => crypto.createHash('sha256').update(String(s)).digest('hex');

function makeServer({ now = () => Math.floor(Date.now() / 1000) } = {}) {
    const rooms = new Map();
    const tries = new Map();          // room -> failed join times
    let created = [];
    const srv = { rooms, enabled: true, requests: [], limits: { ...LIMITS } };

    const ans = (status, data) => ({ status, data });
    const newId = () => { let r; do { r = Array.from(crypto.randomBytes(6), b => ALPHABET[b % 32]).join(''); } while (rooms.has(r)); return r; };
    const isHex = (s, n) => typeof s === 'string' && new RegExp('^[0-9a-f]{' + n + '}$').test(s);
    const isB64 = (s, max) => typeof s === 'string' && s.length > 0 && s.length <= max && /^[A-Za-z0-9+/=]+$/.test(s);
    const addMember = (room, host, blob) => {
        const id = crypto.randomBytes(8).toString('hex');
        const token = crypto.randomBytes(32).toString('hex');
        room.members[id] = { tokenHash: sha256(token), host, seen: now(), blob: blob || '' };
        return { id, token };
    };
    const touch = room => { room.ver++; room.writtenAt = now(); };
    const size = room => Object.values(room.files).reduce((s, f) => s + f.size, 0);
    const memberList = room => Object.entries(room.members).map(([id, m]) => ({ id, host: m.host, seen: m.seen, blob: m.blob }));

    srv.request = async function ({ a, room: roomId, token, method = 'GET', query = {}, json, body }) {
        srv.requests.push({ a, room: roomId, method, query, json, body });
        if (!srv.enabled) return ans(503, { error: 'disabled', message: { en: 'Rooms are paused' } });
        if (a === 'create') {
            if (method !== 'POST') return ans(405, { error: 'method' });
            const j = json || {};
            if (!isHex(j.joinToken, 64) || !isHex(j.salt, 32) || !isB64(j.wrap, 200) || !isB64(j.card, LIMITS.cardBlob) || !isB64(j.member, LIMITS.memberBlob)) return ans(400, { error: 'bad request' });
            created = created.filter(t => t > now() - 86400);
            if (created.length >= srv.limits.roomsPerDay) return ans(429, { error: 'limit' });
            created.push(now());
            const id = newId();
            const room = { joinHash: sha256(j.joinToken), salt: j.salt, wrap: j.wrap, card: j.card, ver: 0, writtenAt: now(), members: {}, files: {}, blobs: {} };
            const m = addMember(room, true, j.member);
            rooms.set(id, room);
            return ans(200, { room: id, memberId: m.id, token: m.token, now: now() });
        }
        const room = rooms.get(roomId);
        if (a === 'salt') return room ? ans(200, { salt: room.salt }) : ans(404, { error: 'noroom' });
        if (a === 'join') {
            if (!room) return ans(404, { error: 'noroom' });
            const t = (tries.get(roomId) || []).filter(x => x > now() - 900);
            if (t.length >= srv.limits.joinTries) return ans(429, { error: 'limit' });
            if (!json || sha256(json.joinToken) !== room.joinHash) { t.push(now()); tries.set(roomId, t); return ans(403, { error: 'password' }); }
            if (Object.keys(room.members).length >= srv.limits.members) return ans(403, { error: 'full' });
            const m = addMember(room, false, '');
            return ans(200, { memberId: m.id, token: m.token, wrap: room.wrap, card: room.card, now: now() });
        }
        // Everything else: a member of the room, by its token.
        if (!room) return ans(404, { error: 'noroom' });
        const me = Object.entries(room.members).find(([, m]) => m.tokenHash === sha256(token || ''));
        if (!me) return ans(401, { error: 'token' });
        const [meId, member] = me;
        member.seen = now();
        const hostOnly = () => member.host ? null : ans(403, { error: 'host' });
        switch (a) {
            case 'list':
                return ans(200, { ver: room.ver, now: now(), files: Object.fromEntries(Object.entries(room.files).map(([k, f]) => [k, { ver: f.ver, size: f.size }])), members: memberList(room), card: room.card, me: meId });
            case 'get': {
                const b = room.blobs[query.key];
                return b ? ans(200, Buffer.from(b)) : ans(404, { error: 'nofile' });
            }
            case 'put': {
                const key = query.key;
                if (!isHex(key, 32) || !Buffer.isBuffer(body)) return ans(400, { error: 'bad request' });
                if (body.length > srv.limits.blob) return ans(413, { error: 'size' });
                const old = room.files[key];
                if (query.ifVer != null && Number(query.ifVer) !== (old ? old.ver : 0)) return ans(409, { error: 'conflict', ver: old ? old.ver : 0 });
                if (!old && Object.keys(room.files).length >= srv.limits.files) return ans(507, { error: 'size' });
                if (size(room) - (old ? old.size : 0) + body.length > srv.limits.room) return ans(507, { error: 'size' });
                touch(room);
                room.files[key] = { ver: room.ver, size: body.length };
                room.blobs[key] = Buffer.from(body);
                return ans(200, { ver: room.ver });
            }
            case 'del':
                if (room.files[query.key]) { touch(room); delete room.files[query.key]; delete room.blobs[query.key]; }
                return ans(200, { ver: room.ver });
            case 'member':
                if (!json || !isB64(json.blob, LIMITS.memberBlob)) return ans(400, { error: 'bad request' });
                member.blob = json.blob;
                return ans(200, { ok: true });
            case 'card':
                if (hostOnly()) return hostOnly();
                if (!json || !isB64(json.card, LIMITS.cardBlob)) return ans(400, { error: 'bad request' });
                room.card = json.card;
                return ans(200, { ok: true });
            case 'password':
                if (hostOnly()) return hostOnly();
                if (!json || !isHex(json.joinToken, 64) || !isHex(json.salt, 32) || !isB64(json.wrap, 200)) return ans(400, { error: 'bad request' });
                Object.assign(room, { joinHash: sha256(json.joinToken), salt: json.salt, wrap: json.wrap });
                return ans(200, { ok: true });
            case 'kick':
                if (hostOnly()) return hostOnly();
                if (!json || !room.members[json.memberId] || json.memberId === meId) return ans(400, { error: 'bad request' });
                delete room.members[json.memberId];
                return ans(200, { ok: true });
            case 'leave':
                if (member.host) return ans(400, { error: 'host' });
                delete room.members[meId];
                return ans(200, { ok: true });
            case 'close':
                if (hostOnly()) return hostOnly();
                rooms.delete(roomId);
                return ans(200, { ok: true });
            default:
                return ans(400, { error: 'action' });
        }
    };
    return srv;
}

module.exports = { makeServer, LIMITS };
