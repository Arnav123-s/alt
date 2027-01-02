// Thousands of random touches, positions and answers: no page may break, overflow its box, or be a dead end.
import test from 'node:test';
import assert from 'node:assert/strict';
import { lineCount, screen, start, update, view } from './core.mjs';
import { draw } from './draw.mjs';

// The first throws of neighbouring seeds look alike, so a few are thrown away.
const dice = (seed) => { const next = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2 ** 32; }; for (let i = 0; i < 5; i++) next(); return next; };
const LONG = 'Llanfairpwllgwyngyllgogerychwyrndrobwllllantysiliogogogoch Railway Station and Visitor Centre, north side', NOW = Date.UTC(2027, 0, 1, 10);
const route = (id, r, more = true) => ({ id, by: 'walk', metres: 900, seconds: 700, line: [[52.5, 13.4], [52.5027, 13.4], [52.5027, 13.4044]], steps: [{ turn: 'straight', say: r() < 0.5 ? 'Go north.' : LONG, at: 0, seconds: 1 }, { turn: ['left', 'right', 'round', 'back', 'slight-left'][Math.floor(r() * 5)], say: r() < 0.5 ? 'Turn.' : LONG, at: 1, seconds: 1, ...(r() < 0.5 && { exit: 12 }) }, { turn: 'there', say: 'You are there.', at: 2, seconds: 0 }], ...(more && r() < 0.5 && { others: [route('b', r, false)] }) });
const leg = (more) => { const { line: way, steps } = route('w', () => 0.9); return { metres: 900, seconds: 700, way, steps, late: null, ...more }; };
const trip = (t, r) => ({ start: t, end: t + 3_600_000, seconds: 3600, legs: [leg({ start: t, end: t + 600_000 }), leg({ ride: true, line: r() < 0.5 ? 'S1' : LONG, to: LONG, from: LONG, off: LONG, track: '3', stops: 3, late: r() < 0.5 ? 2 : null, cancelled: r() < 0.2, start: t + 700_000, end: t + 1_900_000, way: [[52.5027, 13.4044], [52.53, 13.44]] }), leg({ start: t + 2_000_000, end: t + 3_600_000 })] });
export function roam(seed, { touches = 400 } = {}) {
  const r = dice(seed), one = (list) => list[Math.floor(r() * list.length)], spot = () => ({ lat: 52.5 + r() * 0.004, lon: 13.4 + r() * 0.006, speed: one([-1, 0, 1.4, 30, undefined]), heading: one([-1, 90, undefined]), accuracy: one([5, 80]) });
  // Somebody without any computer, and somebody with one that is on or off.
  const none = r() < 0.5, devices = [none ? { id: 'none', name: 'No computer' } : { id: 'hp', name: 'HP', url: 'x' }], step = update;
  let s = start({ devices, prompts: ['Summarize this', LONG], ...({ miles: r() < 0.5, by: one(['walk', 'bike', 'drive', 'transit', 'transit']), side: one(['both sides', 'left', 'right']), mapWords: one(['', 'all', 'short', 'none']), carView: one(['streets', 'arrow']) }) }, NOW), now = NOW, want = [], did = [];
  const go = (e) => { now += one([50, 900, 2500, 20_000]); did.push(e.label ?? e.type); const x = step(s, { now, ...e }); s = { ...x.state, clock: '23:59', battery: one([null, 5, 100]) }; if (x.effect) want.push(x.effect); };
  for (let i = 0; i < touches; i++) {
    const e = want.length && r() < 0.6 ? want.splice(0, 1)[0] : null;
    if (e?.do === 'places') go({ type: 'data', key: `places:${e.device}`, value: one(['The place search is busy. Try again in a minute.', [], [{ name: LONG, area: LONG, lat: 52.5027, lon: 13.4044 }, { name: 'Zoo', area: '', lat: 52.5, lon: 13.41 }]]) });
    else if (e?.do === 'trips') go({ type: 'data', key: `trips:${e.device}`, value: one(['No trips.', [], [trip(now, r)]]) });
    else if (e?.do === 'way') go({ type: 'way', n: e.n, ...(r() < 0.8 ? { route: route('a', r) } : { route: null, why: LONG }) });
    else if (e?.do === 'spot') go({ type: 'spot', here: spot(), home: e.home, tag: e.tag });
    else if (e?.do === 'extras') go({ type: 'extras', id: s.nav?.route?.id, limits: [{ from: 0, to: 900, kmh: 30 }], cameras: [350], signs: [{ m: 300, kind: 'stop' }, { m: 420, kind: 'light' }] });
    else go(one([...(none ? [] : [{ type: 'status', device: 'hp', value: one([{ online: false }, { online: true, voice: '', can: { maps: true, private: true }, agents: ['ask', 'claude', 'codex'].map((id) => ({ id, name: id, status: one(['idle', 'busy']), last: one(['', LONG.repeat(20)]), asked: LONG })), took: 50 }]) }, { type: 'hold' }, { type: 'lift' }, { type: 'talk', value: one([null, { phase: 'listening', text: LONG }]) }]), { type: 'webfound', text: 'x', ...one([{ list: [{ title: LONG, url: 'https://a.example', text: LONG.repeat(4) }] }, { why: LONG }]) }, { type: 'tap' }, { type: 'tap' }, { type: 'tap' }, { type: 'swipe', by: 1 }, { type: 'swipe', by: 1 }, { type: 'swipe', by: -1 }, { type: 'back' }, { type: 'here', here: spot() }, { type: 'here', here: spot() }, { type: 'nowhere', old: r() < 0.5 }]
      .concat(['maps', 'label', 'web'].includes(screen(s).name) ? [{ type: 'send', device: devices[0].id, agent: screen(s).name, text: one(['zoo', LONG, '...']) }] : [])));
    const v = view(s), p = draw(v, s.layout), where = `seed ${seed}, step ${i}, page ${screen(s).name}: ${did.slice(-6).join(' > ')}`;
    assert.ok(p.textObject.length <= 8 && (p.imageObject ?? []).length <= 4, where); assert.equal(p.textObject.filter((t) => t.isEventCapture).length, 1, where);
    for (const t of p.textObject) { assert.ok(t.containerName.length <= 16 && t.content.length < 1000 && !/undefined|NaN|\[object/.test(t.content), `${where}: "${t.content}"`); assert.ok(t.yPosition + t.height <= 288 && t.xPosition + t.width <= 576, where); if (t.content.trim()) assert.ok(lineCount(t.content, { width: t.width - 8 }) * 27 <= t.height, `${where}: too long for its box (${t.containerName}): "${t.content}"`); }
    for (const m of v.menu ?? []) assert.ok(Buffer.byteLength(m.label) <= 32, `${where}: ${m.label}`); assert.ok((v.menu ?? []).length <= 10, where);
    assert.ok(v.map || v.chat || v.items.length || v.body || v.about, `${where}: an empty page`);
    let back = s, n = 0; while (back.stack.length > 1 && n < 9) { back = step(back, { type: 'back', now: now + 5000 }).state; n++; } assert.ok(n <= 4, `${where}: ${n} double taps to get out`);
  }
  return [...new Set(did)];
}
test('random use never breaks a page, overflows a box or gets stuck', () => { const seen = new Set(); for (let seed = 1; seed <= 60; seed++) for (const x of roam(seed)) seen.add(x); assert.ok(seen.size >= 8); });
