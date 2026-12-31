import test from 'node:test';
import assert from 'node:assert/strict';
import { createAgain, firm, persist } from './firm.mjs';

test('a write that hangs ends by itself and counts as lost; a good one passes unchanged', async () => {
  const said = [], b = firm({ textContainerUpgrade: async (x) => x === 'hang' ? new Promise(() => {}) : `sent ${x}`, audioControl: async () => { throw new Error('gone'); } }, { textContainerUpgrade: 30, audioControl: 30 }, (t) => said.push(t));
  assert.equal(await b.textContainerUpgrade('hi'), 'sent hi'); assert.equal(await b.textContainerUpgrade('hang'), false); assert.equal(said.length, 1); await assert.rejects(b.audioControl(true), /gone/);
});
test('sending again gets slower, and rests in the end', () => {
  const a = createAgain(), waits = Array.from({ length: 9 }, a.lost); assert.deepEqual(waits.slice(0, 3), [250, 500, 1000]); assert.equal(waits[7], 10_000); assert.equal(waits[8], 0); a.fine(); assert.equal(a.lost(), 250);
});
test('a lost line is tried again, a real no is not', async () => {
  const quick = { wait: async () => {} }; let n = 0; assert.equal(await persist(async () => { if (++n < 3) throw new TypeError('fetch failed'); return 'ok'; }, quick), 'ok'); assert.equal(n, 3);
  n = 0; await assert.rejects(persist(async () => { n++; throw new Error('It is still answering.'); }, quick), /still/); assert.equal(n, 1);
  n = 0; await assert.rejects(persist(async () => { n++; throw new TypeError('x'); }, quick)); assert.equal(n, 3);
});
