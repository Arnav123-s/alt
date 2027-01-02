import test from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { bends, createMaps, streets, thin, unpack } from './maps.mjs';
import { HOSTS, createMaps as onPhone, signsOn } from './app/src/mapsource.mjs';
import { stretch, cameraAhead, follow, legRoute, limitAt, lost, prepare, pointAt, distance, lasting, speed } from './app/src/nav.mjs';
import { start, update, view } from './app/src/core.mjs';
const json = (o, status = 200) => ({ ok: status < 400, status, json: async () => o });
const maps = (get, clock = { t: 0 }) => createMaps({ fetch: get, now: () => clock.t, wait: async (ms) => { clock.t += ms; } });
const here = { lat: 52.5, lon: 13.4 };
test('a spoken wish becomes a short search near you, asked once', async () => {
  const urls = []; const m = maps(async (u) => { urls.push(new URL(u)); return json({ features: [{ properties: { name: 'Zoo', street: 'A St', housenumber: '1', city: 'Berlin' }, geometry: { coordinates: [13.3, 52.4] } }, { properties: { name: 'Zoo', street: 'A St', housenumber: '1', city: 'Berlin' }, geometry: { coordinates: [13.3, 52.4] } }] }); });
  assert.deepEqual(await m.find({ text: 'Take me to the nearest zoo.', ...here }), [{ name: 'Zoo', area: '1 A St, Berlin', lat: 52.4, lon: 13.3 }]); await m.find({ text: 'zoo', ...here });
  assert.equal(urls.length, 1); assert.equal(urls[0].searchParams.get('q'), 'zoo');
  await assert.rejects(m.find({ text: ' ', ...here }), /Say where/); await assert.rejects(m.find({ text: 'zoo', lat: null, lon: 1 }), /Where are you/);
});
test('a spoken address is searched as you would type it, and tried once more with its number', async () => {
  const q = []; const m = maps(async (u) => { q.push(new URL(u).searchParams.get('q')); return json({ features: [] }); });
  await m.find({ text: 'Take me to twenty two, King Drive.', ...here }); await m.find({ text: 'Twenty two Broadway', ...here }); await m.find({ text: 'Zoo', ...here });
  assert.deepEqual(q, ['22 King Drive', 'Twenty two Broadway', '22 Broadway', 'Zoo']);
});
test('the free servers are asked at most once a second, and a failure is said in plain words', async () => {
  const clock = { t: 5000 }, at = []; const m = maps(async () => { at.push(clock.t); return json({ features: [] }); }, clock);
  await Promise.all(['a', 'b', 'c'].map((text) => m.find({ text, ...here }))); assert.ok(at[1] - at[0] >= 1000 && at[2] - at[1] >= 1000);
  await assert.rejects(maps(async () => { throw new Error('x'); }).route({ from: here, to: here }), /did not answer/); await assert.rejects(maps(async () => json({}, 400)).route({ from: here, to: here }), /No way there/); await assert.rejects(maps(async () => json({}, 429)).route({ from: here, to: here }), /busy/);
  await assert.rejects(m.route({ from: here, to: here, by: 'fly' }), /walk, bike or drive/);
});
test('the packed line of a route is unpacked', () => { const got = unpack('_izlhA~rlgdF_{geC~ywl@'), want = [[38.5, -120.2], [40.7, -120.95]]; got.forEach((p, i) => p.forEach((v, k) => assert.ok(Math.abs(v - want[i][k]) < 0.001, String(v)))); assert.equal(got.length, 2); });
test('street names and water come out of a map tile too; roads still being built do not', () => {
  const v = (n) => { const o = []; do { o.push((n & 127) | (n > 127 ? 128 : 0)); n = Math.floor(n / 128); } while (n); return o; }, part = (t, b) => [...v(t * 8 + 2), ...v(b.length), ...b], str = (s) => [...new TextEncoder().encode(s)], z = (n) => (n << 1) ^ (n >> 31);
  const line = [9, z(0), z(0), 10, z(4096), z(0)].flatMap(v), ring = [9, z(0), z(0), 18, z(4096), z(0), z(0), z(4096), 15].flatMap(v);
  const layer = (name, kind, shape, keys, values, tags) => part(3, [...part(1, str(name)), ...part(2, [...part(2, tags), ...v(24), kind, ...part(4, shape)]), ...keys.flatMap((k) => part(3, str(k))), ...values.flatMap((x) => part(4, part(1, str(x)))), ...v(40), ...v(4096)]);
  const got = streets(Uint8Array.from([...layer('transportation_name', 2, line, ['class', 'name', 'name:latin'], ['primary', 'Улица', 'Main Street'], [0, 0, 1, 1, 2, 2]), ...layer('water', 3, ring, ['class'], ['river'], [0, 0]), ...layer('transportation', 2, line, ['class'], ['primary_construction'], [0, 0])]), 0, 0, 0);
  assert.deepEqual(got.names.map((n) => [n.name, n.width]), [['Main Street', 3]]); assert.equal(got.water[0][0].length, 3); assert.equal(got.streets.length, 0);
});
test('streets are read from a map tile; tunnels and rails are left out', () => {
  const v = (n) => { const o = []; do { o.push((n & 127) | (n > 127 ? 128 : 0)); n = Math.floor(n / 128); } while (n); return o; }, part = (t, b) => [...v(t * 8 + 2), ...v(b.length), ...b], str = (s) => [...new TextEncoder().encode(s)], z = (n) => (n << 1) ^ (n >> 31);
  const shape = [9, z(0), z(0), 10, z(4096), z(0)].flatMap(v), feature = (tags) => part(2, [...part(2, tags), ...v(24), 2, ...part(4, shape)]);
  const layer = [...part(1, str('transportation')), ...feature([0, 0]), ...feature([0, 1]), ...feature([0, 0, 1, 2]), ...part(3, str('class')), ...part(3, str('brunnel')), ...['primary', 'rail', 'tunnel'].flatMap((s) => part(4, part(1, str(s)))), ...v(40), ...v(4096)];
  const got = streets(Uint8Array.from(part(3, layer)), 0, 0, 0).streets; assert.equal(got.length, 1); assert.equal(got[0].width, 3); assert.deepEqual(got[0].line.map((p) => Math.round(p[1])), [-180, 180]);
});
// 300 m north, then 300 m east.
const LINE = [[52.5, 13.4], [52.5027, 13.4], [52.5027, 13.40443]], route = { by: 'walk', metres: 600, seconds: 430, line: LINE, steps: [{ turn: 'straight', say: 'Go north', at: 0, seconds: 215 }, { turn: 'right', say: 'Turn right', at: 1, seconds: 215 }, { turn: 'there', say: 'You have arrived', at: 2, seconds: 0 }] };
test('following: the next turn, what is left, off the path, and arriving', () => {
  const r = prepare(route); assert.ok(Math.abs(r.total - 600) < 5);
  let f = follow(r, pointAt(r, 100)); assert.equal(f.step, 1); assert.ok(Math.abs(f.togo - 200) < 5 && Math.abs(f.left - 500) < 5 && Math.abs(f.seconds - 358) < 8); assert.ok(Math.abs(f.heading) < 1);
  f = follow(r, pointAt(r, 320), f); assert.equal(f.step, 2); assert.ok(Math.abs(f.heading - 90) < 1); assert.equal(follow(r, pointAt(r, 595), f).there, true);
  let away = null; for (let i = 0; i < 3; i++) { away = follow(r, { lat: 52.501, lon: 13.41 }, away); assert.equal(lost(away), i === 2); }
  assert.equal(follow(r, { lat: 52.501, lon: 13.4009, accuracy: 50 }).misses, 0, 'a poor position is not "off the path"');
});
test('a route that comes back past itself does not make you jump ahead', () => {
  const loop = prepare({ ...route, line: [[52.5, 13.4], [52.5045, 13.4], [52.5045, 13.4002], [52.5, 13.4002]], steps: [{ at: 0, seconds: 1 }, { at: 3, seconds: 0 }] });
  let f = follow(loop, { lat: 52.5005, lon: 13.4 }); f = follow(loop, { lat: 52.5007, lon: 13.40012 }, f); assert.ok(f.along < 200, String(f.along));
});
// In metres from 52.5, 13.4: north, east.
const at = (n, e = 0) => [52.5 + n / 111_195, 13.4 + e / (111_195 * Math.cos(52.5 * Math.PI / 180))], spot = (n, e, accuracy = 8) => { const [lat, lon] = at(n, e); return { lat, lon, accuracy }; };
const inner = prepare({ by: 'drive', metres: 313, seconds: 60, line: [at(0), at(200), at(200, 100), at(213, 100)], steps: [{ turn: 'straight', at: 0, seconds: 30 }, { turn: 'right', at: 1, seconds: 20 }, { turn: 'left', at: 2, seconds: 10 }, { turn: 'there', at: 3, seconds: 0 }] });
test('in a car a wrong turn inside a mall is noticed within about 50 metres, a poor position is not one', () => {
  const drive = (points) => { let f = null; for (const [i, p] of points.entries()) { f = follow(inner, p, f); if (lost(f)) return i; } return -1; };
  const up = [...Array(20)].map((_, i) => spot(i * 10, 0)), wrong = drive([...up, ...[...Array(20)].map((_, i) => spot(200, -i * 6))]); assert.ok(wrong > 20 && (wrong - 20) * 6 <= 60, `noticed after ${(wrong - 20) * 6} m`);
  assert.equal(drive([...up, ...[...Array(20)].map((_, i) => spot(200 + i * 6, 0))]) > 0, true, 'driving straight on past the turn');
  assert.equal(drive([...Array(20)].map((_, i) => spot(i * 10, 20 * Math.sin(i / 3), 15))), -1, 'wandering 20 metres to both sides'); assert.equal(drive([...Array(12)].map((_, i) => spot(20, 60 - i * 5))), -1, 'coming out of a parking place, before you were on the way');
});
test('you are not there while the last turn is still ahead', () => {
  let f = null; for (const n of [150, 190]) f = follow(inner, spot(n, 0), f); for (const e of [20, 50, 80]) { f = follow(inner, spot(200, e), f); assert.equal(f.there, false, `${e} m along the last street`); } assert.equal(follow(inner, spot(206, 100), f).there, true);
});
test('signs: only those on your own road that face you, and one light for each crossing', () => {
  const line = [at(0), at(500)], node = (n, e, tags) => { const [lat, lon] = at(n, e); return { type: 'node', lat, lon, tags }; }, road = (...points) => ({ type: 'way', geometry: points.map(([lat, lon]) => ({ lat, lon })) });
  const along = road(at(0), at(100), at(200), at(300), at(500)), across = road(at(300, -50), at(300, 3), at(300, 50));
  assert.deepEqual(signsOn(line, [along, across, node(100, 0, { highway: 'stop', direction: 'forward' }), node(200, 0, { highway: 'stop', direction: 'backward' }), node(300, 3, { highway: 'stop', direction: 'forward' }), node(150, 0, { highway: 'stop' }), node(250, 0, { highway: 'stop', stop: 'all' }), node(300, 0, { highway: 'give_way', direction: 'forward' }), node(400, 0, { highway: 'traffic_signals' }), node(420, 2, { highway: 'traffic_signals' }), node(120, 8, { highway: 'traffic_signals' })]),
    [{ m: 100, kind: 'stop' }, { m: 250, kind: 'stop' }, { m: 300, kind: 'yield' }, { m: 400, kind: 'light' }]);
  const back = signsOn([at(500), at(0)], [along, node(200, 0, { highway: 'stop', direction: 'backward' }), node(100, 0, { highway: 'stop', direction: 'forward' })]); assert.deepEqual(back, [{ m: 300, kind: 'stop' }], 'driving the other way');
});
test('a place in a town you name: first the town, then inside it', async () => {
  const urls = [], town = (name, extent = [13, 53, 14, 52]) => ({ properties: { name, extent }, geometry: { coordinates: [13.5, 52.6] } }), gym = { properties: { name: 'Planet Fitness', street: 'A St', city: 'Potsdam' }, geometry: { coordinates: [13.4, 52.6] } };
  const run = async (text, first, inside = [gym]) => { urls.length = 0; const m = maps(async (u) => { const q = new URL(u).searchParams; urls.push(q); return json({ features: q.has('layer') ? (first ? [first] : []) : q.has('bbox') ? inside : [] }); }); const l = await m.find({ text, lat: 40, lon: 3 }); return [l.length, ...urls.map((q) => q.get('q'))]; };
  assert.deepEqual(await run('the planet fitness in Potsdam', town('Potsdam')), [1, 'Potsdam', 'planet fitness']); assert.equal(urls[1].get('bbox'), '12.9700,51.9700,14.0300,53.0300'); assert.equal(urls[1].get('lat'), '52.6', 'around the town, not around you'); assert.ok(urls[0].getAll('layer').includes('city'));
  assert.deepEqual(await run('zoo in potsdamm', town('Potsdam')), [1, 'potsdamm', 'zoo'], 'heard a letter off');
  assert.deepEqual(await run('walk in clinic', town('Clifton')), [0, 'clinic', 'clinic', 'walk in clinic'], 'not a town: the whole words'); assert.deepEqual(await run('zoo in Potsdam', town('Potsdam'), []), [0, 'Potsdam', 'zoo', 'Potsdam', 'zoo', 'zoo in Potsdam'], 'nothing inside: the best known town of that name, then the whole words'); assert.equal(urls[2].get('lat'), null);
  for (const [said, q] of [['twelve King Street', '12 King Street'], ['one twenty three Main Street', '123 Main Street'], ['twelve forty five Main Street', '1245 Main Street'], ['one hundred five Oak Road', '105 Oak Road'], ['two hundred Oak Road', '200 Oak Road'], ['one hundred twenty five Oak Road', '125 Oak Road'], ['seven eleven', 'seven eleven'], ['Fifth Avenue', 'Fifth Avenue'], ['12 King Street', '12 King Street']]) assert.equal((await run(said))[1], q, said);
});
test('distances and times read like a sign', () => { assert.deepEqual([distance(44), distance(420), distance(1500), distance(30, true), distance(800, true)], ['40 m', '400 m', '1.5 km', '100 ft', '0.5 mi']); assert.deepEqual([lasting(20), lasting(3700)], ['1 min', '1 h 2 min']); });
let now = 0; const does = (s, e) => update(s, { now: now += 2000, ...e }), boot = () => does(start({ devices: [{ id: 'hp', name: 'HP', url: 'x' }], prompts: [] }), { type: 'status', device: 'hp', value: { online: true, agents: [] } }).state;
const pick = (s, label) => does(s, { type: 'tap', index: view(s).items.findIndex((i) => i.label === label), label });
test('Maps from start to end: say it, pick it, follow it, get a new way when lost, arrive', () => {
  let r = pick(pick(boot(), 'Maps').state, 'Say where'); assert.deepEqual([r.effect.what, r.effect.agent], ['start', 'maps']);
  r = does(does(r.state, { type: 'talk', value: { phase: 'listening', text: 'the zoo' } }).state, { type: 'tap' }); assert.equal(r.state.talk.send, true); assert.equal(r.effect.what, 'finish');
  r = does({ ...r.state, talk: null }, { type: 'send', device: 'hp', agent: 'maps', text: 'the zoo' }); assert.deepEqual(r.effect, { do: 'places', device: 'hp', text: 'the zoo' }); assert.match(view(r.state).body, /Looking/);
  r = does(does(r.state, { type: 'data', key: 'places:hp', value: [{ name: 'Zoo', area: 'Berlin', lat: 52.5027, lon: 13.40443 }] }).state, { type: 'tap' }); assert.deepEqual([r.effect.do, r.effect.to.name, r.effect.places, r.state.places.length], ['way', 'Zoo', undefined, 0], 'a place you only go to is not kept'); const n = r.effect.n;
  let s = does(r.state, { type: 'here', here }).state; assert.match(view(s).body, /Finding the way/);
  assert.equal(does(s, { type: 'way', n: n + 1, route }).state.nav.route, null, 'an answer to an older question is thrown away'); s = does(s, { type: 'way', n, route }).state;
  assert.match(view(s).map.when, /In 300 m/); assert.match(view(s).map.step, /Turn right/); now += 20_000;
  let ask = null; for (let i = 0; i < 6; i++) { r = does(s, { type: 'here', here: { lat: 52.501, lon: 13.42 } }); s = r.state; if (r.effect) { assert.equal(ask, null, 'asks once'); ask = r.effect; } } assert.equal(ask.do, 'way'); assert.match(view(s).map.when, /new way/);
  s = does(s, { type: 'way', n, route: null, why: 'busy' }).state; assert.ok(view(s).map, 'a failed new way keeps the old one'); assert.match(view(does(s, { type: 'nowhere' }).state).map.when, /Off the route|Last known/);
  r = does(does(s, { type: 'way', n, route }).state, { type: 'here', here: { lat: 52.5027, lon: 13.4044 } }); assert.equal(r.effect.do, 'arrived'); assert.match(view(r.state).about, /You are there/);
  s = does(r.state, { type: 'back' }).state; assert.equal(s.nav, null, 'you are there: leaving ends it'); r = pick(s, 'Maps'); assert.equal(view(r.state).title, 'Maps'); assert.ok(!view(r.state).items.some((i) => i.label === 'Zoo'), 'the list does not grow');
});
test('only the way still to come is lit, and speed, limit and camera are read from the route', () => {
  const r = { ...prepare(route), limits: [{ from: 0, to: 300, kmh: 40 }], cameras: [350] }; assert.equal(stretch(r, 0, r.total).length, 3); const rest = stretch(r, 310, r.total); assert.equal(rest.length, 2); assert.ok(rest[0][1] > 13.4);
  assert.deepEqual([limitAt(r, 100), limitAt(r, 100, true), limitAt(r, 400)], [40, 25, null]); assert.equal(cameraAhead(r, 100), 250); assert.equal(cameraAhead(r, 360), null); assert.equal(cameraAhead({ ...r, cameras: null }, 1), null);
  assert.deepEqual([speed(10, true), speed(10), speed(-1), speed(undefined), speed(0)], [22, 36, null, null, 0]);
});
test('a long line gets fewer points without leaving the road', () => { const line = Array.from({ length: 500 }, (_, i) => [52.5 + i * 1e-5, 13.4 + (i > 250 ? (i - 250) * 2e-5 : 0)]); const few = thin(line, 5); assert.ok(few.length <= 4); assert.deepEqual([few[0], few.at(-1)], [line[0], line.at(-1)]); });
test('driving: heading, avoiding and other ways are asked; missing limits or cameras never break it', async () => {
  const asked = [], line = '_izlhA~rlgdF_{geC~ywl@', trip = { legs: [{ shape: line, summary: { length: 1, time: 60 }, maneuvers: [{ type: 1, instruction: 'Go.', begin_shape_index: 0, time: 60 }, { type: 4, instruction: 'There.', begin_shape_index: 1, time: 0 }] }] };
  const m = maps(async (u, o) => { asked.push(u); if (u.includes('/route?')) return json({ trip, alternates: [{ trip }] }); if (u.includes('trace')) return json({ edges: [{ speed_limit: 40, begin_shape_index: 0, end_shape_index: 1 }] }); throw new Error('down'); });
  const r = await m.route({ from: here, to: here, by: 'drive', heading: 91.6, avoid: 'tolls' }), q = JSON.parse(new URL(asked[0]).searchParams.get('json')); assert.equal(q.locations[0].heading, 92); assert.equal(q.costing_options.auto.use_tolls, 0); assert.equal(r.others.length, 1); assert.notEqual(r.others[0].id, r.id);
  const x = await m.extras({ id: r.id }); assert.equal(x.limits[0].kmh, 40); assert.equal(x.cameras, null); assert.deepEqual(x.signs, []); await assert.rejects(m.extras({ id: 'no' }), /gone/);
});
test('nearby sorts by distance and has a spare service', async () => {
  const m = maps(async (u) => { if (u.includes('overpass')) return json({}, 504); return json({ features: [2, 1].map((n) => ({ properties: { name: `Cafe ${n}` }, geometry: { coordinates: [13.4 + n / 1000, 52.5] } })) }); }); assert.deepEqual((await m.nearby({ kind: 'Coffee', ...here })).map((p) => p.name), ['Cafe 1', 'Cafe 2']); await assert.rejects(m.nearby({ kind: 'constructor', ...here }), /kind of place/);
});
const T0 = 1_800_000_000_000, MIN = 60_000, leg = (o) => ({ ride: false, line: '', to: '', from: 'A', off: 'B', track: '', late: null, stops: 1, cancelled: false, metres: 300, seconds: 240, way: LINE.slice(0, 2), steps: [{ turn: 'straight', say: 'Walk to B', at: 0, seconds: 240 }, { turn: 'there', say: 'You are at B', at: 1, seconds: 0 }], ...o });
const TRIP = { start: T0, end: T0 + 20 * MIN, seconds: 1200, legs: [leg({ start: T0, end: T0 + 4 * MIN }), leg({ ride: true, line: 'S1', to: 'Frohnau', from: 'B', off: 'C', track: '3', late: 2, stops: 4, start: T0 + 6 * MIN, end: T0 + 14 * MIN, way: [[52.5027, 13.4], [52.53, 13.44]] }), leg({ start: T0 + 14 * MIN, end: T0 + 20 * MIN, way: [[52.53, 13.44], [52.531, 13.44]] })] };
test('a trip by train: pick a time, walk, board, ride without a signal, get off, arrive', () => {
  let s = { ...boot(), by: 'transit' }; s = does(pick(s, 'Maps').state, { type: 'here', here, now: T0 }).state; let r = update(s, { type: 'tap', index: -1, now: T0 });
  s = { ...s, places: [{ tag: 'Zoo', name: 'Zoo', area: '', lat: 52.531, lon: 13.44 }] }; r = pick(pick(s, 'Places').state, 'Zoo'); assert.equal(r.effect.do, 'trips'); r = does(r.state, { type: 'data', key: 'trips:hp', value: [TRIP] }); assert.match(view(r.state).about, /S1/); assert.match(view(r.state).body, /\+2 min/);
  r = update(r.state, { type: 'tap', index: 0, now: T0 }); assert.equal(r.effect.do, 'watch'); s = r.state; assert.match(view(s).map.then, /Then S1/); const ev = (e, t) => update(s, { ...e, now: T0 + t * MIN });
  s = ev({ type: 'here', here: { lat: 52.5026, lon: 13.4 } }, 4).state; assert.equal(s.nav.leg, 1); assert.match(view(s).map.when, /Leaves in 2 min/); assert.match(view(s).map.then, /Track 3/);
  for (let i = 0; i < 5; i++) { r = ev({ type: 'here', here: { lat: 52.51, lon: 13.6 } }, 7); assert.equal(r.effect, null, 'no new way while riding'); s = r.state; } assert.match(view(s).map.when, /Get off in 7 min/);
  s = ev({ type: 'nowhere', old: true }, 14.5).state; assert.equal(s.nav.leg, 1); s = ev({ type: 'nowhere', old: true }, 15.5).state; assert.equal(s.nav.leg, 2, 'the timetable moves it on');
  s = ev({ type: 'swipe', by: -1 }, 16).state; assert.equal(s.nav.leg, 1, 'a swipe goes back a part'); s = ev({ type: 'swipe', by: 1 }, 16).state; r = ev({ type: 'here', here: { lat: 52.531, lon: 13.44 } }, 19); assert.equal(r.effect.do, 'arrived'); assert.match(view(r.state).about, /You are there/);
});
test('a place saved on the way; another way swaps and can come back', () => {
  let s = does(pick(boot(), 'Maps').state, { type: 'here', here }).state; s = { ...s, places: [{ name: 'Zoo', area: 'Berlin', lat: 52.5027, lon: 13.40443 }] }; let r = update(s, { type: 'act', act: { do: 'route', device: 'hp', to: s.places[0], by: 'walk' }, now }); s = { ...r.state, places: [] }; s = does(s, { type: 'way', n: r.effect.n, route: { ...route, id: 'a', others: [{ ...route, id: 'b' }] } }).state;
  r = pick(does(s, { type: 'menu', label: 'Save this place' }).state, 'Home'); assert.deepEqual(r.effect.places, [{ name: 'Zoo', area: 'Berlin', lat: 52.5027, lon: 13.40443, tag: 'Home', home: true }]); s = r.state; assert.ok(view(s).map, 'back on the map'); s = does(s, { type: 'menu', label: 'Another way' }).state; assert.equal(s.nav.route.id, 'b'); s = does(s, { type: 'menu', label: 'Another way' }).state; assert.equal(s.nav.route.id, 'a');
  assert.equal(does(s, { type: 'extras', id: 'b', limits: [], cameras: [1] }).state.nav.route.cameras, undefined, 'limits of another route are ignored'); s = pick(does(s, { type: 'tap' }).state, 'Another place').state; assert.ok(s.nav, 'the way goes on meanwhile'); assert.ok(view(pick(s, 'Homes').state).items.some((i) => i.label === 'Home'));
});
test('turns of a walk come from the bends in its line, one per corner', () => {
  const got = bends([[52.5, 13.4], [52.501, 13.4], [52.50103, 13.40004], [52.50104, 13.4001], [52.50104, 13.402], [52.502, 13.402], [52.503, 13.4021]]); assert.deepEqual(got.map((b) => b.turn), ['right', 'left']);
});
test('the app starts again on the way: it carries on, by foot and by train', () => {
  let r = does(boot(), { type: 'guide', nav: { to: { name: 'Zoo', lat: 52.5027, lon: 13.40443 }, by: 'walk', device: 'hp' } }); assert.equal(r.effect.do, 'way'); assert.equal(view(r.state).title, 'Zoo'); assert.ok(does(r.state, { type: 'way', n: r.effect.n, route }).state.nav.route);
  r = update(boot(), { type: 'guide', now: T0 + 7 * MIN, nav: { to: { name: 'Zoo' }, by: 'transit', device: 'hp', trip: TRIP, leg: 1 } }); assert.equal(r.effect.do, 'watch'); assert.match(view(r.state).map.when, /Get off in 7 min/);
});
test('one square of the street map that fails does not take the others away, and is asked again', async () => {
  const asked = {}; let bad = () => false;
  const m = maps(async (u) => { if (u.endsWith('/planet')) return json({ tiles: ['https://t/{z}/{x}/{y}'] }); asked[u] = (asked[u] ?? 0) + 1; if (bad(u)) throw new Error('gone'); return json({}, 404); });
  let first; bad = (u) => { first ??= u; return u === first && asked[u] === 1; };
  assert.equal((await m.around(here)).part, undefined, 'a second try is enough'); assert.equal(asked[first], 2);
  const far = { lat: 48.1, lon: 11.5 }; let broken; bad = (u) => { broken ??= u; return u === broken; };
  const some = await m.around(far); assert.equal(some.part, true); assert.deepEqual(some.streets, []);
  bad = () => false; assert.equal((await m.around(far)).part, undefined); assert.equal(asked[broken], 3, 'only the missing one is asked again');
  bad = () => true; await assert.rejects(m.around({ lat: 40, lon: -100 }), /did not answer/);
});

test('the phone asks the services itself: only known addresses, and no headers a browser must ask permission for', async () => {
  const asked = [], line = '_izlhA~rlgdF_{geC~ywl@', trip = { legs: [{ shape: line, summary: { length: 1, time: 60 }, maneuvers: [{ type: 1, instruction: 'Go.', begin_shape_index: 0, time: 60 }] }] };
  const get = async (u, o) => { asked.push([new URL(u).origin, Object.keys(o.headers)]); return u.endsWith('/planet') ? json({ tiles: ['https://tiles.openfreemap.org/planet/x/{z}/{x}/{y}.pbf'] }) : u.includes('.pbf') ? { ok: true, status: 200, arrayBuffer: async () => gzipSync(Buffer.alloc(0)) } : json({ features: [], elements: [], itineraries: [], edges: [], trip }); };
  const m = onPhone({ fetch: get, wait: async () => {} }), r = await m.route({ from: here, to: here, by: 'drive' });
  await m.extras(r); await m.find({ text: 'zoo', ...here }); await m.nearby({ kind: 'Coffee', ...here }); await m.transit({ from: here, to: here }); assert.deepEqual((await m.around(here)).streets, [], 'a packed square is unpacked');
  assert.deepEqual([...new Set(asked.map(([o]) => o))].sort(), [...HOSTS].sort()); assert.deepEqual([...new Set(asked.flatMap(([, h]) => h))], ['Content-Type']);
  asked.length = 0; await createMaps({ fetch: get }).find({ text: 'zoo', ...here }); assert.deepEqual(asked[0][1], ['User-Agent', 'X-Client-Id'], 'a computer says who is asking');
});
test('Maps with every computer off: it opens, says what to do, takes a typed place and finds the way', () => {
  const off = { online: false }, two = [{ id: 'hp', name: 'HP', url: 'x' }, { id: 'dell', name: 'Dell', url: 'y' }], with_ = (hp, dell) => ['hp', 'dell'].reduce((s, d, i) => does(s, { type: 'status', device: d, value: [hp, dell][i] }).state, start({ devices: two, prompts: [] }));
  const s = pick(with_(off, off), 'Maps').state; assert.equal(view(s).title, 'Maps'); assert.match(`${view(s).about} ${view(s).body}`, /Needs a computer.*Type the place/s);
  let r = pick(s, 'Say where'); assert.equal(r.effect, null, 'no microphone without somebody to listen'); assert.equal(r.state.talk, null); assert.match(view(r.state).header, /type it on the phone/);
  r = does(s, { type: 'hold' }); assert.equal(r.effect, null); assert.match(view(r.state).header, /type it on the phone/); assert.equal(does(r.state, { type: 'lift' }).effect, null);
  r = does(s, { type: 'send', device: view(s).device ?? 'hp', agent: 'maps', text: 'zoo' }); assert.deepEqual([r.effect.do, r.effect.text], ['places', 'zoo']);
  r = does(does(r.state, { type: 'data', key: 'places:hp', value: [{ name: 'Zoo', area: '', lat: 52.5, lon: 13.4 }] }).state, { type: 'tap' }); assert.equal(r.effect.do, 'way');
  assert.ok(view(does(does(r.state, { type: 'here', here }).state, { type: 'way', n: r.effect.n, route }).state).map, 'the map is there');
  // The one that hears need not be the one Maps was opened with.
  r = pick(pick(with_(off, { online: true, voice: '', agents: [] }), 'Maps').state, 'Say where'); assert.equal(r.effect.device, 'dell');
  const moved = does(pick(with_(off, off), 'Maps').state, { type: 'status', device: 'dell', value: { online: true, voice: '', agents: [] } }).state; r = pick(moved, 'Say where'); assert.equal(r.effect.device, 'dell');
  r = does(does(r.state, { type: 'talk', value: { phase: 'listening', text: 'zoo' } }).state, { type: 'tap' }); assert.deepEqual([r.effect.what, r.effect.device], ['finish', 'dell'], 'the same one finishes');
});
