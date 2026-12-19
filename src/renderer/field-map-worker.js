// Child process (fork, ELECTRON_RUN_AS_NODE) for the plan's map view: reads
// the save's map and layers (a second or so on a big map) and makes the PDA
// picture (seconds, once per map), so the window keeps going meanwhile.
// Messages: { id, op: 'read', args: { save, farmId, cacheDir, locator } } ->
// readFieldMap's result; { id, op: 'overview', args: { job } } -> { png }.
const core = require('./field-map-core');
const { setLocatorState } = require('./mod-locator');

process.on('message', msg => {
    const { id, op, args } = msg || {};
    try {
        let result;
        if (op === 'read') {
            setLocatorState(args.locator);
            result = core.readFieldMap(args.save, args.farmId, args.cacheDir);
        } else if (op === 'overview') {
            result = core.buildOverview(args.job);
        } else {
            throw new Error('unknown op ' + op);
        }
        process.send({ id, ok: true, result });
    } catch (e) {
        process.send({ id, ok: false, error: String(e && e.message || e) });
    }
});
