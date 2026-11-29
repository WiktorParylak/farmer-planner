// The forecast strip in Today: days from the save, or from Farmer Planner Link
// while the game runs, and the dry days before the next rain.

test('forecast: day by day, the wettest weather of each day, dry days before rain', () => {
    const saved = todayForecastSource;
    try {
        todayForecastSource = () => ({ gameDay: 10, dayMinutes: 600, live: true, list: [
            { type: 'SUN', startDay: 10, startMin: 0, minutes: 1440 },
            { type: 'CLOUDY', startDay: 11, startMin: 0, minutes: 1200 },
            { type: 'RAIN', startDay: 11, startMin: 1200, minutes: 600 },   // over midnight into day 12
            { type: 'SUN', startDay: 13, startMin: 0, minutes: 1440 }
        ] });
        const fc = todayForecastDays(getCurrentFarm());
        assert.deepStrictEqual(fc.days.map(d => [d.day, d.type, d.wet]), [[0, 'SUN', false], [1, 'RAIN', true], [2, 'RAIN', true], [3, 'SUN', false]]);
        assert.strictEqual(fc.dry, 1, 'only today is dry');
        assert.ok(fc.live);
        todayForecastSource = () => ({ gameDay: 10, dayMinutes: 600, list: [{ type: 'SUN', startDay: 10, startMin: 0, minutes: 2880 }] });
        assert.strictEqual(todayForecastDays(getCurrentFarm()).dry, 2, 'dry through the whole forecast');
        // A wet spell already over today does not count.
        todayForecastSource = () => ({ gameDay: 10, dayMinutes: 600, list: [{ type: 'RAIN', startDay: 10, startMin: 0, minutes: 300 }, { type: 'SUN', startDay: 10, startMin: 300, minutes: 1140 }] });
        assert.strictEqual(todayForecastDays(getCurrentFarm()).dry, 1);
    } finally {
        todayForecastSource = saved;
    }
});

test('forecast: the game\'s live forecast parsed into the save\'s shape', () => {
    const root = new DOMParser().parseFromString('<farmerPlannerLink format="3" session="s"><time day="10" dayTime="36000000"/>'
        + '<forecast><instance typeName="RAIN" startDay="10" startDayTime="3600000" duration="7200000"/></forecast></farmerPlannerLink>', 'text/xml').documentElement;
    const head = parseLiveHead(root);
    assert.deepStrictEqual(head.forecast, [{ type: 'RAIN', startDay: 10, startMin: 60, minutes: 120 }]);
    assert.strictEqual(head.time.day, 10);
});
