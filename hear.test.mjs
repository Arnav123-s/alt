import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createEars, createSplitter, farListener } from './hear.mjs';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
function rig(t, more = {}) {
  const kids = [];
  const run = (name) => { const c = Object.assign(new EventEmitter(), { name, connected: true, got: [], send(m) { c.got.push(m); if (m.do === 'end') queueMicrotask(() => c.emit('message', { id: m.id, ended: true })); }, kill() { c.connected = false; c.killed = true; c.emit('exit'); } }); kids.push(c); return c; };
  const ears = createEars({ dir: '.', has: () => true, run, retryMs: 1, ...more }); t.after(() => ears.close());
  const said = [], open = () => ears.makeEar({ onFinal: (x) => said.push(['final', x]), onPartial: (x) => said.push(['part', x]), onProblem: (x) => said.push(['problem', x]) });
  return { kids, ears, said, open };
}
test('words are cut at a pause, never lost and never doubled', () => {
  const s = createSplitter({ pause: 0.7 }), out = [], words = 'the cell makes energy | in the mitochondria | why there'.split(' ');
  let text = '', at = 0;
  for (const w of words) { if (w === '|') { for (let i = 0; i < 5; i++) out.push(...s.push(text, at += 0.24).finals); continue; } text += ` ${w}`; out.push(...s.push(text, at += 0.24).finals); }
  out.push(...s.push(text, at + 0.1, true).finals);
  assert.deepEqual(out, ['the cell makes energy', 'in the mitochondria', 'why there']);
});
test('someone who never pauses is still cut, at a full stop if there is one', () => {
  const s = createSplitter({ pause: 0.7 }), out = []; let text = '';
  for (let i = 0; i < 100; i++) { text += i === 30 ? ' stop.' : ` w${i}`; out.push(...s.push(text, i * 0.3).finals); }
  assert.ok(out.length >= 2 && out.every((x) => x)); assert.match(out[0], /stop\.$/); out.push(...s.push(text, 31, true).finals); assert.equal(out.join(' '), text.trim());
});
test('the light listener waits for a longer pause, because it gives half words', () => {
  const s = createSplitter({ pause: 1.8, stopPause: 0.4 });
  assert.deepEqual(s.push(' mito', 1).finals, []); assert.deepEqual(s.push(' mito', 2).finals, []); assert.deepEqual(s.push(' mitochondria.', 2.1).finals, []); assert.deepEqual(s.push(' mitochondria.', 2.6).finals, ['mitochondria.']);
});
test('one listener serves everyone, and each hears only its own words', async (t) => {
  const x = rig(t), a = x.open(); x.open(); assert.equal(x.kids.length, 1);
  x.kids[0].emit('message', { ready: true }); x.kids[0].emit('message', { id: 1, final: 'hello' }); x.kids[0].emit('message', { id: 9, final: 'nobody' });
  assert.deepEqual(x.said.filter(([k]) => k === 'final'), [['final', 'hello']]); a.send(Buffer.alloc(320)); assert.equal(x.kids[0].got.at(-1).id, 1); await a.finish();
});
test('a listener that dies starts again; one that keeps dying gives way to the light one', async (t) => {
  const x = rig(t); x.open(); x.kids[0].emit('message', { ready: true }); x.kids[0].kill(); await wait(10); assert.equal(x.kids[1].name, 'nemotron'); assert.ok(x.said.some(([, w]) => /Starting it again/.test(w)));
  x.kids[1].kill(); await wait(10); assert.equal(x.kids[2].name, 'kroko'); assert.ok(x.kids[2].got.some((m) => m.do === 'open')); x.kids[2].emit('message', { ready: true }); assert.deepEqual(x.said.at(-1), ['problem', '']);
});
test('a burst after a dead spot is no slow computer', (t) => {
  const x = rig(t), a = x.open(), k = x.kids[0]; k.emit('message', { ready: true }); a.send(Buffer.alloc(14 * 32_000)); k.emit('message', { id: 1, partial: '', heard: 0.5 }); k.emit('message', { id: 1, partial: '', heard: 12 }); assert.ok(!k.killed); assert.equal(x.kids.length, 1);
});
test('too slow for this computer: it changes to the light listener', (t) => {
  const x = rig(t, { behindMs: 0 }), a = x.open(), k = x.kids[0]; k.emit('message', { ready: true }); a.send(Buffer.alloc(7 * 32_000)); k.emit('message', { id: 1, partial: '', heard: 0.5 });
  assert.ok(k.killed); assert.equal(x.kids[1].name, 'kroko'); assert.equal(x.kids.length, 2);
});
test('finishing never hangs, and no model says so', async (t) => {
  const x = rig(t), a = x.open(); x.kids[0].send = () => {}; const at = Date.now(); await a.finish(30); assert.ok(Date.now() - at < 500);
  assert.match(createEars({ dir: '.', has: () => false }).ready(), /not on this computer/);
});
const sound = (s) => Buffer.alloc(s * 32_000);
test('another machine hears first; when it is gone the spare takes over at once, with the sound nobody heard yet', async (t) => {
  const x = rig(t, { far: 'voice', has: (n) => n === 'kroko' }), a = x.open(), k = x.kids[0]; assert.equal(k.name, 'far');
  k.emit('message', { ready: true }); for (let i = 0; i < 10; i++) a.send(sound(1)); k.emit('message', { id: 1, partial: 'why do leaves', heard: 7 });
  k.kill(); assert.equal(x.kids[1].name, 'kroko'); assert.ok(x.said.some(([w, y]) => w === 'final' && y === 'why do leaves'));
  assert.deepEqual(x.kids[1].got.map((m) => m.do), ['open', 'sound', 'sound', 'sound']);
  x.kids[1].emit('message', { ready: true }); x.kids[1].emit('message', { id: 1, partial: 'look', heard: 3 }); a.send(sound(1)); x.kids[1].emit('message', { id: 1, partial: 'look green', heard: 4 });
  x.kids[1].kill(); await wait(10); assert.deepEqual(x.kids[2].got.map((m) => m.do), ['open'], 'all of it was heard: nothing goes twice');
});
test('the sound kept for a change has an end, and a slow other machine gives way too, and comes back after the talk', async (t) => {
  const x = rig(t, { far: 'voice', farMs: 15, has: (n) => n === 'kroko', behindMs: 0, keepS: 20 }), a = x.open(), k = x.kids[0]; k.emit('message', { ready: true });
  for (let i = 0; i < 50; i++) a.send(sound(1)); k.emit('message', { id: 1, partial: '', heard: 1 });
  assert.equal(x.kids[1].name, 'kroko'); assert.equal(x.kids[1].got.filter((m) => m.do === 'sound').length, 20);
  x.kids[1].emit('message', { ready: true }); await a.finish(); for (let i = 0; i < 200 && x.kids.length < 3; i++) await wait(1); assert.equal(x.kids[2]?.name, 'far');
});
test('the other machine comes back between talks, never during one', async (t) => {
  const x = rig(t, { far: 'voice', farMs: 15, has: (n) => n === 'kroko' }); x.ears.warm(); x.kids[0].kill(); assert.equal(x.kids[1].name, 'kroko', 'the spare is awake before anyone asks'); x.kids[1].emit('message', { ready: true });
  const a = x.open(); await wait(40); assert.equal(x.kids.length, 2); await a.finish(); for (let i = 0; i < 200 && x.kids.length < 3; i++) await wait(1); assert.equal(x.kids[2].name, 'far');
  x.kids[2].emit('message', { ready: true }); assert.ok(x.kids[1].killed); assert.equal(x.kids[3].name, 'far'); x.kids[3].emit('message', { ready: true }); assert.equal(x.ears.using(), 'far');
});
test('the line to another machine: words, sound and a program that is not there', async (t) => {
  const js = `require('readline').createInterface({ input: process.stdin }).on('line', (l) => { const m = JSON.parse(l); console.log('noise'); console.log(JSON.stringify(m.pcm ? { n: Buffer.from(m.pcm, 'base64').length } : m)); }).on('close', () => process.exit(0))`;
  const c = farListener(process.execPath, ['-e', js]), got = []; t.after(() => c.kill()); c.on('message', (m) => got.push(m));
  c.send({ do: 'open', id: 1 }); c.send({ do: 'sound', id: 1, pcm: Buffer.alloc(3200) }); for (let i = 0; i < 100 && got.length < 2; i++) await wait(20);
  assert.deepEqual(got, [{ do: 'open', id: 1 }, { n: 3200 }]); c.kill(); await new Promise((r) => c.once('exit', r)); c.send({ do: 'life' }); assert.equal(c.connected, false);
  await new Promise((r) => farListener('no-such-program-here', []).once('exit', r));
});
