import test from 'node:test';
import assert from 'node:assert/strict';
import { createSender } from './sound.mjs';
const settle = () => new Promise((r) => setTimeout(r, 10));
const piece = (n, v) => new Uint8Array(n).fill(v);

test('sound goes out in order, in pieces, one at a time', async () => {
  const got = []; let open = 0, most = 0;
  const s = createSender(async (p) => { open++; most = Math.max(most, open); await settle(); got.push(p); open--; });
  for (let i = 1; i <= 20; i++) s.add(piece(6400, i));
  const end = Date.now() + 2000;
  while (got.reduce((n, p) => n + p.pcm.length, 0) < 120000 && Date.now() < end) await settle();
  assert.ok(got.length >= 3);
  const all = got.flatMap((p) => [...p.pcm]);
  assert.ok(all.every((v, i) => v === Math.floor(i / 6400) + 1)); assert.equal(most, 1);
  assert.deepEqual(got.map((p) => p.seq), got.map((_, i) => i)); assert.ok(got.every((p) => p.pcm.length <= 60000 && p.pcm.length % 2 === 0));
});
test('a failed piece is sent again with the same number', async () => {
  const seen = []; const s = createSender(async (p) => { seen.push(p.seq); if (seen.length < 3) throw new Error('x'); }, { retryMs: 1 });
  s.add(piece(6400, 1)); await settle(); await settle(); await settle();
  assert.deepEqual(seen, [0, 0, 0]);
});
test('after 30 seconds without a link, the oldest sound is dropped and counted', async () => {
  let free; const gate = new Promise((r) => { free = r; }); const got = [];
  const s = createSender(async (p) => { if (p.seq === 0) await gate; got.push(p); });
  s.add(piece(6400, 1)); for (let i = 0; i < 35; i++) s.add(piece(32000, 2));
  free(); while (got.length < 5) await settle();
  assert.equal(got[1].missed, 5); s.stop();
});

test('in a talk, sound older than 2 seconds is dropped, not replayed', async () => {
  let free; const gate = new Promise((r) => { free = r; }); const got = [];
  const s = createSender(async (p) => { if (p.seq === 0) await gate; got.push(p); }, { mostS: 2 });
  s.add(piece(6400, 1)); for (let i = 0; i < 14; i++) s.add(piece(32000, 2));
  free(); while (got.length < 2) await settle(); assert.equal(got[1].missed, 12); s.stop();
});
test('finishing sends the last short piece, then nothing more', async () => {
  const got = []; const s = createSender(async (p) => { got.push(...p.pcm); }, { wait: () => new Promise((r) => setTimeout(r, 1)) });
  s.add(new Uint8Array(100).fill(7)); await new Promise((r) => setTimeout(r, 10)); assert.equal(got.length, 0);
  await s.finish(); assert.equal(got.length, 100);
  s.add(new Uint8Array(9000)); assert.equal(got.length, 100);
});
test('who was speaking goes along with the sound, and is counted once', async () => {
  const got = []; const s = createSender(async (p) => { got.push(p); }); s.add(piece(3200, 1), 'self'); s.add(piece(6400, 1), 'other'); s.add(piece(6400, 1), 'unknown'); s.add(piece(6400, 1)); while (got.reduce((n, p) => n + p.pcm.length, 0) < 22400) await settle();
  assert.deepEqual([got.reduce((n, p) => n + p.you, 0), got.reduce((n, p) => n + p.them, 0)], [100, 200]); s.stop();
});
test('each piece says since when it waited, also after some was dropped', async () => {
  let clock = 1000, free; const gate = new Promise((r) => { free = r; }), got = [], s = createSender(async (p) => { if (p.seq === 0) await gate; got.push(p); }, { mostS: 3, now: () => clock });
  s.add(piece(6400, 1)); for (let i = 0; i < 5; i++) { clock += 1000; s.add(piece(32000, 2)); }
  free(); while (got.length < 3) await settle(); assert.equal(got[0].since, 1000); assert.equal(got[1].missed, 2); assert.equal(got[1].since, 4000); assert.equal(got[2].since, 5875); s.stop();
});
