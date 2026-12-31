import test from 'node:test';
import assert from 'node:assert/strict';
import { draw } from './draw.mjs';
import { best, screen, start, update, view } from './core.mjs';
import { createSpeed, createSteady, deaf, KEEP_MS, placeAgain, placeNow } from './steady.mjs';
const devices = [{ id: 'laptop', name: 'Laptop', url: 'x' }], ask = (o) => ({ id: 'ask', name: 'Ask', chat: true, quick: true, ready: true, status: 'idle', asked: '', reply: '', error: '', tool: '', approval: null, ...o });
const chat = (o, more = {}) => { let s = start({ devices, ...more }); if (o) s = update(s, { type: 'status', device: 'laptop', value: { online: true, agents: [ask(o)] } }).state; return update(s, { type: 'reopen', stack: placeAgain({ device: 'laptop', agent: 'ask', since: 0 }, devices, 5), now: 5 }).state; };

test('one or two missed looks change nothing; three in a row mean off; one answer starts the count again', () => {
  const f = createSteady(), was = { online: true, agents: [] }, no = { online: false }; assert.equal(f('a', no, undefined), no, 'never seen: off at once'); f('a', was, no);
  const kept = { ...was, took: Infinity }; assert.deepEqual([f('a', no, was), f('a', no, was), f('a', was, was), f('a', no, was), f('a', no, was), f('a', no, was)], [kept, kept, was, kept, kept, no]);
});
test('a really bad line, late or lost, moves the work after five looks, through the same steps the app takes', () => {
  const two = [...devices, { id: 'pc2', name: 'HP', url: 'y' }], can = { talk: true, ask: true, maps: true }, steady = createSteady(), speed = createSpeed(); let s = start({ devices: two });
  const look = (id, took) => { const value = took === null ? { online: false } : { online: true, can, agents: [], took, ms: speed(id, took) }; s = update(s, { type: 'status', device: id, value: steady(id, value, s.status[id]) }).state; };
  for (let i = 0; i < 8; i++) { look('laptop', 40); look('pc2', 90); } assert.equal(best(s, 'talk').id, 'laptop');
  for (const x of [4000, null, null]) look('laptop', x); look('laptop', 60); for (const x of [null, 3000, null, 5000]) look('laptop', x); assert.equal(best(s, 'talk').id, 'laptop', 'a good look in between starts the count again');
  look('laptop', 2000); assert.equal(best(s, 'talk').id, 'pc2', 'never off for three looks, but no use either');
});
test('the phone starts the page again in the middle of Ask: you are back in the chat, and it never says off before it has looked', () => {
  assert.deepEqual(placeNow([{ name: 'home' }, { name: 'chat', device: 'laptop', agent: 'ask', page: 2 }, { name: 'askdo' }], 7), { device: 'laptop', agent: 'ask', since: 7 }); assert.equal(placeNow([{ name: 'home' }], 7), null); assert.equal(placeNow([{ name: 'chat', device: 'laptop', agent: 't3' }], 7), null);
  assert.equal(placeAgain({ device: 'laptop', agent: 'ask', since: 0 }, devices, KEEP_MS + 1), null); assert.equal(placeAgain({ device: 'gone', agent: 'ask', since: 0 }, devices, 5), null); assert.equal(placeAgain(undefined, devices, 5), null);
  const s = chat(null); assert.equal(screen(s).name, 'chat'); assert.match(view(s).body, /Connecting/); assert.doesNotMatch(view(s).body, /off/);
  assert.match(view(chat({ status: 'done', asked: 'Why?', reply: 'Because.' })).body, /Because/);
});
test('while Ask is working one tap stops it, but not a stray second tap right after sending', () => {
  const s = chat({ status: 'busy', asked: 'Why?' }); assert.match(view(s).chat.bar, /Tap: stop/); assert.equal(update(s, { type: 'tap', now: 1500 }).effect, null);
  assert.deepEqual(update(s, { type: 'tap', now: 9000 }).effect, { do: 'chat', what: 'halt', device: 'laptop', agent: 'ask' });
});
test('a talk that hears nobody is found; a paused one, the demo and one that hears are left alone', () => {
  const s = (l) => ({ devices, status: { laptop: { online: true } }, data: { 'live:laptop': { live: { on: true, hearing: false, paused: false, demo: false, ...l } } } });
  assert.equal(deaf(s({})).id, 'laptop'); for (const l of [{ hearing: true }, { paused: true }, { demo: true }, { on: false }]) assert.equal(deaf(s(l)), undefined);
});
test('while the last note is still being written, Listen starts a new talk at once', () => {
  let s = update(start({ devices }), { type: 'status', device: 'laptop', value: { online: true, agents: [] } }).state; s = update(s, { type: 'data', key: 'live:laptop', value: { live: { on: false, finishing: true, seconds: 9, lines: [], cards: [] }, setup: '' }, now: 1 }).state;
  assert.equal(update(s, { type: 'tap', now: 5000 }).effect.what, 'start');
});
test('the map can be on both sides, only left or only right; it is remembered, and nothing leaves its side', () => {
  const nav = { n: 1, device: 'laptop', to: { name: 'Museum' }, by: 'drive', zoom: 2, demo: true, at: null, route: { by: 'drive', total: 9000, seconds: 5400, metres: 9000, steps: [{ turn: 'left', say: 'Turn left onto West Washington Boulevard Service Road' }], line: [[0, 0], [0, 1]], cum: [0, 9000] } };
  const on = (side) => ({ ...start({ devices, side }), nav, stack: [{ name: 'home' }, { name: 'maps', device: 'laptop' }, { name: 'map', device: 'laptop' }] }), boxes = (side) => { const p = draw(view(on(side)), 'laptop'); return [...p.textObject.filter((t) => t.containerID > 2), ...p.imageObject]; };
  assert.equal(start({ devices }).side, 'both sides'); assert.equal(start({ devices, side: 'nonsense' }).side, 'both sides');
  assert.ok(boxes('left').every((b) => b.xPosition + b.width <= 300), 'left stays left'); assert.ok(boxes('right').every((b) => b.xPosition >= 276), 'right stays right'); assert.ok(boxes('both sides').some((b) => b.xPosition === 0) && boxes('both sides').some((b) => b.xPosition > 300));
  for (const side of ['left', 'right', 'both sides']) for (const a of boxes(side)) { assert.ok(a.yPosition >= 36 && a.yPosition + a.height <= 288 && a.xPosition + a.width <= 576, `${side} ${a.containerName}`); for (const b of boxes(side)) if (a.containerID !== b.containerID && /^map/.test(b.containerName)) assert.ok(a.xPosition + a.width <= b.xPosition || b.xPosition + b.width <= a.xPosition || a.yPosition + a.height <= b.yPosition + 8 || b.yPosition + b.height <= a.yPosition, `${side}: ${a.containerName} lies on the map`); }
  let s = { ...on('both sides'), since: 0 }; s = { ...s, stack: [...s.stack, { name: 'mapdo', device: 'laptop' }] }; const row = view(s).items.findIndex((i) => i.key === 'side'), r = update(s, { type: 'tap', index: row, now: 5000 });
  assert.deepEqual(r.effect, { do: 'save', side: 'left' }); assert.equal(screen(r.state).name, 'map', 'you see it at once'); assert.equal(r.state.side, 'left');
});
