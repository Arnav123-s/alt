import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createEars, createSplitter } from './hear.mjs';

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
