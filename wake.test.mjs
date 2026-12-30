import test from 'node:test';
import assert from 'node:assert/strict';
import { createWake } from './wake.mjs';
import { createAsk } from './ask.mjs';

const pcm = Buffer.alloc(3200), rig = () => { const ears = []; return { ears, wake: createWake({ makeEar: (on) => { const e = { on, got: 0, send() { e.got++; }, async finish() { e.ended = true; } }; ears.push(e); return e; } }) }; };
test('only what follows the name comes out; the rest of the room never does', () => {
  const r = rig(), a = { client: 'a' }; r.wake.start({ ...a, name: 'Jarvis' }); const on = r.ears[0].on; let seq = 0; const see = () => r.wake.audio({ ...a, seq: seq++ }, pcm);
  on.onPartial('my secret is'); assert.deepEqual(see(), { order: null, hears: null }); on.onFinal('my secret is blue'); assert.doesNotMatch(JSON.stringify(see()), /secret|blue/);
  on.onPartial('Hey Jarvis open'); assert.equal(see().hears, 'open'); on.onFinal('Hey Jarvis, open maps.'); assert.deepEqual(see(), { order: { n: 0, text: 'open maps.' }, hears: null });
  on.onPartial('hey jarvis stop'); r.wake.cancel(a); assert.equal(see().hears, null); on.onFinal('hey jarvis stop the bus'); assert.equal(see().order.n, 0, 'tapped away');
  assert.throws(() => r.wake.audio({ client: 'b', seq: 0 }, pcm), /Another screen/); r.wake.stop(a); assert.ok(r.ears[0].ended); assert.throws(see, /Not waiting/);
});
test('it stops by itself when the glasses are gone', async () => { const ears = [], wake = createWake({ quietMs: 20, makeEar: (on) => { const e = { on, send() {}, async finish() { e.ended = true; } }; ears.push(e); return e; } }); wake.start({ client: 'a', name: 'Iris' }); await new Promise((r) => setTimeout(r, 60)); assert.ok(ears[0].ended); });
test('an AI may only choose an order the app knows', async () => {
  let reply = ''; const ask = createAsk({ hermes: { ask: async () => reply, rest() {}, warm: async () => {}, close: async () => {} } });
  for (const [said, want] of [["stop listening, don't save", "stop listening, don't save"], ['KIND: answer\nTEXT: **go home**', 'go home'], ['none', ''], ['take me to PLACE', ''], ['I deleted your files', ''], [null, '']]) { reply = said; assert.equal((await ask.order('x')).say, want, String(said)); }
});
