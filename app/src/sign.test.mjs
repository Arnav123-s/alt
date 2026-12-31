import test from 'node:test';
import assert from 'node:assert/strict';
import { draw } from './draw.mjs';
import { screen, start, update, view } from './core.mjs';
import { MAP, drawMap, mapOf, steps } from './minimap.mjs';
import { drawSign, signOf } from './sign.mjs';
import { arrows, wordsOf } from './maps.mjs';
import { follow, pointAt, prepare } from './nav.mjs';

const DEG = 111_195, devices = [{ id: 'laptop', name: 'Laptop', url: 'x' }];
// 3 km north, then a turn, then 500 m east.
const route = (turn = 'left', more = {}) => prepare({ by: 'drive', metres: 3500, seconds: 240, line: [[0, 0], [3000 / DEG, 0], [3000 / DEG, 500 / DEG]], steps: [{ turn: 'straight', say: 'Drive north', at: 0, seconds: 200 }, { turn, say: 'Turn onto Garden Avenue', at: 1, seconds: 40, ...more }, { turn: 'there', say: 'You have arrived', at: 2, seconds: 0 }] });
// On the way, some metres before the turn.
const on = (togo, { turn, step, by = 'drive', speed = 13, settings, ...more } = {}) => {
  const r = { ...route(turn, step), by }, here = { ...pointAt(r, 3000 - togo), speed, accuracy: 5 };
  return { ...start({ devices, carView: 'arrow', ...settings }), here, hereAt: 1000, nav: { n: 1, device: 'laptop', to: { name: 'Museum', lat: 3000 / DEG, lon: 500 / DEG }, by, zoom: 2, demo: true, route: r, at: follow(r, here) }, stack: [{ name: 'home' }, { name: 'maps', device: 'laptop' }, { name: 'map', device: 'laptop' }], ...more };
};
const words = (s) => Object.fromEntries(draw(view(s), 'laptop').textObject.filter((t) => t.containerID > 2).map((t) => [t.containerName, t.content.trim()]));
const list = (s) => ({ ...s, since: 0, stack: [...s.stack, { name: 'mapdo', device: 'laptop' }] }), pick = (s, key) => update(list(s), { type: 'tap', index: view(list(s)).items.findIndex((i) => i.key === key), now: 5000 });

test('driving shows the small map until you choose the still arrow; nonsense in the settings falls back', () => {
  for (const carView of [undefined, 'nonsense', 'streets']) assert.equal(arrows(on(300, { settings: { carView, mapWords: 'nonsense' } })), false); assert.equal(arrows(on(300)), true); assert.equal(wordsOf(on(300, { settings: { mapWords: 'nonsense' } })), 'short');
  assert.equal(arrows(on(300, { by: 'walk' })), false, 'on foot nothing changes'); assert.equal(wordsOf(on(100, { by: 'walk' })), 'all'); assert.equal(wordsOf(on(300, { settings: { carView: 'streets' } })), 'short', 'few words in a car, whichever picture');
  const trip = on(100, { by: 'walk', settings: { mapWords: 'none' } }); assert.equal(wordsOf({ ...trip, nav: { ...trip.nav, trip: { legs: [] } } }), 'all', 'on a train the words are everything');
});
test('both choices sit in the list on the map, are kept, and you see them at once', () => {
  let r = pick(on(300), 'words'); assert.deepEqual(r.effect, { do: 'save', mapWords: 'none' }); assert.equal(screen(r.state).name, 'map'); r = pick(r.state, 'words'); assert.equal(r.effect.mapWords, 'all'); r = pick(r.state, 'words'); assert.equal(r.effect.mapWords, 'short');
  r = pick(on(300), 'car'); assert.deepEqual(r.effect, { do: 'save', carView: 'streets' }); assert.equal(arrows(r.state), false); assert.equal(pick(r.state, 'car').effect.carView, 'arrow');
  const rows = (s) => view(list(s)).items.map((i) => i.key); assert.ok(!rows(on(100, { by: 'walk' })).includes('car'), 'no driving row on foot'); assert.ok(rows(on(100, { by: 'walk' })).includes('words'));
  assert.deepEqual(rows(on(300)).slice(-3), ['side', 'words', 'car']);
});
test('a whole drive with a wobbling position needs only a few pictures, and the arrow never empties', () => {
  let sign = null, seen = [], last = 0; const jump = [0, 6, -7, 3, -5, 8, -8];
  for (let i = 0, togo = 2900; togo > 4; i++, togo -= 13) { const s = on(togo + jump[i % 7]); sign = signOf(s, sign); const key = JSON.stringify(sign.look); if (seen.at(-1) !== key) seen.push(key); if (s.nav.at.step === 1) { assert.ok(sign.part >= last, `${togo}`); last = sign.part; } }
  assert.ok(seen.length <= 8, `${seen.length} pictures: ${seen}`); assert.equal(last, 5, 'full at the turn');
});
test('far from the turn it never points to a side; the faster you go, the earlier it shows', () => {
  assert.equal(signOf(on(2000), null).look.kind, 'ahead'); assert.equal(signOf(on(390), null).look.kind, 'left'); assert.equal(signOf(on(600), null).look.kind, 'ahead'); assert.equal(signOf(on(600, { speed: 30 }), null).look.kind, 'left', 'a motorway');
  for (const speed of [undefined, null, -1, NaN]) assert.equal(signOf(on(300, { speed }), null).look.kind, 'left', `a phone that says ${speed}`);
  const a = signOf(on(390), null), other = signOf({ ...on(390), nav: { ...on(390).nav, n: 2 } }, { ...a, part: 5 }); assert.equal(other.part, 0, 'a new way starts empty');
});
test('no arrow while it could be wrong, and the same one is back afterwards', () => {
  const s = on(200), a = signOf(s, null), off = { ...s, nav: { ...s.nav, at: { ...s.nav.at, misses: 1 } } };
  for (const x of [off, { ...s, hereOld: true }, { ...s, nav: { ...s.nav, asking: true } }, { ...s, nav: { ...s.nav, at: null } }]) { const b = signOf(x, a); assert.equal(b.look.kind, 'none'); assert.deepEqual(signOf(s, b), a); }
  assert.match(words({ ...off, mapWords: 'none' }).step, /Off the route/); assert.match(words({ ...s, hereOld: true, mapWords: 'none' }).step, /No position$/); assert.match(words({ ...s, nav: { ...s.nav, asking: true }, mapWords: 'short' }).step, /new way/);
});
test('a roundabout tells its exit, also while you are in it; without a number the words stay', () => {
  const s = on(200, { turn: 'round', step: { exit: 3 } }); assert.deepEqual(signOf(s, null).look, { kind: 'round', exit: 3, part: signOf(s, null).part });
  const r = prepare({ ...route('round', { exit: 3 }), steps: [{ turn: 'straight', say: 'x', at: 0, seconds: 1 }, { turn: 'round', exit: 3, say: 'Enter', at: 1, seconds: 1 }, { turn: 'round', say: 'Exit', at: 2, seconds: 1 }] }), here = pointAt(r, 3100); assert.equal(signOf({ ...s, here, nav: { ...s.nav, route: r, at: follow(r, here) } }, null).look.exit, 3);
  const none = on(200, { turn: 'round', settings: { mapWords: 'none' } }); assert.match(words(none).step, /Garden Avenue/); assert.equal(words({ ...s, mapWords: 'none' }).step, '');
});
test('the turn right after a roundabout, and a roundabout right after a turn, are told apart', () => {
  const then = (step) => { const s = on(300), r = s.nav.route; return words({ ...s, nav: { ...s.nav, route: { ...r, steps: [...r.steps.slice(0, 2), { ...r.steps[2], ...step }, ...r.steps.slice(3)] } } }).then; };
  assert.equal(then({ turn: 'round', exit: 2 }), 'Then exit 2'); assert.equal(then({ turn: 'round' }), ''); assert.equal(then({ turn: 'left' }), 'Then \u2190');
});
test('all, short and none: how many words are left, and a warning always stays', () => {
  const all = words(on(300, { settings: { mapWords: 'all' } })); assert.match(all.step, /Garden Avenue/); assert.match(all.when, /300 m/); assert.ok(all.foot);
  assert.deepEqual(words(on(300)), { when: '', step: '300 m', then: 'Then \u25cf', foot: '' }); assert.deepEqual(words(on(300, { settings: { mapWords: 'none' } })), { when: '', step: '', then: '', foot: '' });
  assert.equal(words(on(100, { by: 'walk', settings: { mapWords: 'short' } })).step, '\u2190 100 m'); assert.equal(words(on(100, { by: 'walk', settings: { mapWords: 'none' } })).step, '');
  const over = on(300, { speed: 25 }); over.nav.route = { ...over.nav.route, limits: [{ from: 0, to: 9000, kmh: 50 }] }; assert.equal(words(over).then, 'SLOW DOWN to 50');
  for (const mapWords of ['all', 'short', 'none']) { const s = on(300, { speed: 25, settings: { mapWords } }); s.nav.route = { ...s.nav.route, limits: [{ from: 0, to: 9000, kmh: 50 }], cameras: [2900] }; assert.match(words(s).then, /Camera .* SLOW DOWN to 50/, mapWords); s.bare = s.priv = true; assert.match(words(s).foot, /not private/, mapWords); }
});
test('the glasses page itself stays the same from far away to the turn, so nothing blinks', () => {
  for (const side of ['both sides', 'left', 'right']) for (const mapWords of ['all', 'short', 'none']) {
    const shape = (s) => { const p = draw(view(s), 'laptop'); for (const b of [...p.textObject.filter((t) => t.containerID > 2), ...p.imageObject]) assert.ok(b.yPosition >= (side === 'both sides' ? 144 : 36) && b.yPosition + b.height <= 288 && b.xPosition >= 0 && b.xPosition + b.width <= 576, `${side} ${b.containerName}`); return JSON.stringify([p.textObject.map(({ content, textColor, ...t }) => t), p.imageObject, view(s).menu.map((m) => m.label)]); };
    const settings = { side, mapWords }, far = shape(on(2000, { settings })), s = on(100, { settings }); assert.equal(shape(s), far); assert.equal(shape({ ...s, nav: { ...s.nav, at: { ...s.nav.at, misses: 1 } } }), far);
  }
});
test('a swipe does nothing on the still arrow, and zooms the streets', () => {
  const s = on(300); assert.equal(update(s, { type: 'swipe', by: 1, now: 9 }).state.nav.zoom, 2); assert.ok(!update(s, { type: 'swipe', by: 1, now: 9 }).state.nav.swiped); assert.equal(update({ ...s, carView: 'streets' }, { type: 'swipe', by: 1, now: 9 }).state.nav.zoom, 3);
});

// A piece of paper that knows only straight lines, enough to see where the ink goes.
globalThis.Path2D ??= class { moveTo() {} lineTo() {} arc() {} closePath() {} };
function paper(said = () => {}) {
  const { width: w, height: h } = MAP, data = new Uint8ClampedArray(w * h * 4); let a = [0, 0], b = [0, 0];
  return { lineWidth: 1, clearRect: () => data.fill(0), fillRect() {}, strokeRect() {}, fill() {}, beginPath() {}, moveTo: (...p) => { a = p; }, lineTo: (...p) => { b = p; }, closePath() {}, strokeText() {}, fillText: said, measureText: (t) => ({ width: t.length * 8 }),
    stroke(path) { if (path) return; const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy || 1; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const k = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / l)); if (Math.hypot(x - a[0] - k * dx, y - a[1] - k * dy) <= this.lineWidth / 2) data[(y * w + x) * 4 + 3] = 255; } },
    getImageData: (x, y, n, m) => { const part = new Uint8ClampedArray(n * m * 4); for (let j = 0; j < m; j++) part.set(data.subarray(((y + j) * w + x) * 4, ((y + j) * w + x + n) * 4), j * n * 4); return { data: part }; }, createImageData: () => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData() {} };
}
const lit = (look) => { drawSign(paper(), look); return Uint8Array.from(steps()); }, half = (p, left, least = 6) => p.reduce((n, v, i) => n + (v >= least && (i % MAP.width < MAP.width / 2) === left && Math.floor(i / MAP.width) < 60 ? 1 : 0), 0);
test('the arrow points the right way, fills up, is never very bright, and is nothing at all when it could be wrong', () => {
  for (const part of [0, 5]) { const l = lit({ kind: 'left', part }), r = lit({ kind: 'right', part }); assert.ok(half(l, true) > half(l, false) * 1.5, 'left'); assert.ok(half(r, false) > half(r, true) * 1.5, 'right'); }
  let before = -1; for (let part = 0; part <= 5; part++) { const n = lit({ kind: 'left', part }).filter((v) => v >= 6).length; assert.ok(n > before, `${part}`); before = n; }
  for (const kind of ['left', 'right', 'slight-left', 'slight-right', 'back', 'round', 'there', 'straight', 'ahead']) { const p = lit({ kind, part: 3, exit: 2 }), n = p.filter(Boolean).length; assert.ok(n > 60, `${kind}: ${n}`); assert.ok(Math.max(...p) <= 9, kind); }
  assert.ok(Math.max(...lit({ kind: 'ahead' })) <= 3, 'far away it is faint'); assert.equal(Math.max(...lit({ kind: 'none' })), 0);
  const said = []; drawSign(paper((t) => said.push(t)), { kind: 'round', exit: 2, part: 1 }); assert.deepEqual(said, ['2']);
});
test('without words the street map has no names either', () => {
  const land = { water: [], streets: [], names: [{ name: 'Oak Street', width: 3, line: [[2700 / DEG, -200 / DEG], [2700 / DEG, 200 / DEG]] }] }, said = (mapWords) => { const out = [], s = on(400, { settings: { mapWords, carView: 'streets' } }); drawMap(paper((t) => out.push(t)), mapOf(s, land, { along: 2600, here: pointAt(s.nav.route, 2600), heading: 0, scale: 1.8 })); return out.length; };
  assert.equal(said('all'), 1); assert.equal(said('none'), 0);
});
