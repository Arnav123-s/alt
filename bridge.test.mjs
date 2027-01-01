import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { answer, comes, decide, goes, over, pages, round } from './bridge.mjs';

function pair(t) {
  const root = mkdtempSync(join(tmpdir(), 'g2-bridge-')); t.after(() => rmSync(root, { recursive: true, force: true }));
  const home = join(root, 'home'), server = join(root, 'server'), live = join(root, 'live'), file = join(root, 'state', 'bridge.json');
  const write = (v, p, text) => { mkdirSync(dirname(join(v, p)), { recursive: true }); writeFileSync(join(v, p), text); }, read = (v, p) => (existsSync(join(v, p)) ? readFileSync(join(v, p), 'utf8') : null);
  mkdirSync(home); const far = async (q) => JSON.parse(JSON.stringify(answer(q, { vault: server, live })));
  return { root, home, server, live, file, write, read, far, go: (f = far) => round({ vault: home, far: f, file }) };
}
const A = 'Talks/Biology/2026-01-05 10-00 Biology.md', B = 'Talks/Biology/2026-01-06 10-00 Biology.md', LIST = 'Talks/Biology/Biology.md';

test('a talk on the server comes home, home notes go there, and a second round has nothing to do', async (t) => {
  const x = pair(t); x.write(x.home, A, 'home'); x.write(x.home, 'Me.md', '- me'); x.write(x.home, 'Raw/2026-01-05 10-00 raw.md', 'word for word'); x.write(x.home, 'Diary/secret.md', 'mine');
  x.write(x.server, B, 'server'); x.write(x.server, 'Raw/2026-01-06 10-00 raw.md', 'said');
  assert.deepEqual(await x.go(), { busy: false, home: 2, far: 2 });
  assert.equal(x.read(x.home, B), 'server'); assert.equal(x.read(x.home, 'Raw/2026-01-06 10-00 raw.md'), 'said'); assert.equal(x.read(x.server, A), 'home'); assert.equal(x.read(x.server, 'Me.md'), '- me');
  assert.equal(x.read(x.server, 'Raw/2026-01-05 10-00 raw.md'), null, 'what was said at home stays home'); assert.equal(x.read(x.server, 'Diary/secret.md'), null);
  assert.deepEqual(await x.go(), { busy: false, home: 0, far: 0 });
});
test('an emptied server never empties home, and gets its copy again', async (t) => {
  const x = pair(t); x.write(x.home, A, 'home'); x.write(x.server, B, 'server'); await x.go();
  rmSync(x.server, { recursive: true }); await x.go();
  assert.equal(x.read(x.home, A), 'home'); assert.equal(x.read(x.home, B), 'server'); assert.equal(x.read(x.server, B), 'server');
});
test('a note deleted at home goes away on the server too, and does not come back', async (t) => {
  const x = pair(t); x.write(x.server, B, 'server'); await x.go(); rmSync(join(x.home, B)); await x.go(); await x.go();
  assert.equal(x.read(x.home, B), null); assert.equal(x.read(x.server, B), null);
});
test('changed on both sides: both are kept; the list of a label gets the links of both', async (t) => {
  const x = pair(t); x.write(x.home, A, 'one'); x.write(x.home, LIST, '# Biology\n\n## Notes\n- [[a]]\n'); await x.go();
  x.write(x.home, A, 'home'); x.write(x.server, A, 'server'); x.write(x.home, LIST, '# Biology\nmy words\n- [[a]]\n- [[b]]\n'); x.write(x.server, LIST, '# Biology\n\n## Notes\n- [[a]]\n- [[c]]\n');
  await x.go();
  assert.equal(x.read(x.home, A), 'home'); assert.equal(x.read(x.server, A), 'home'); assert.equal(x.read(x.home, A.replace('.md', ' (from the server).md')), 'server');
  for (const v of [x.home, x.server]) assert.equal(x.read(v, LIST), '# Biology\nmy words\n- [[a]]\n- [[b]]\n- [[c]]\n');
  await x.go(); assert.deepEqual(await x.go(), { busy: false, home: 0, far: 0 });
});
test('the link dies halfway: nothing is lost or doubled, the next round goes on', async (t) => {
  const x = pair(t); x.write(x.home, A, 'home'); x.write(x.server, B, 'server');
  await assert.rejects(x.go(async (q) => { if (q.op === 'put') throw new Error('gone'); return x.far(q); }));
  await assert.rejects(x.go(async (q) => { const a = await x.far(q); if (q.op === 'put') throw new Error('gone'); return a; }), 'it arrived, but the answer did not');
  assert.deepEqual(await x.go(), { busy: false, home: 0, far: 0 }); assert.equal(Object.keys(pages(x.home)).length, 2); assert.equal(Object.keys(pages(x.server)).length, 2);
});
test('a talk still being written there is left alone; a note changed in between is not overwritten', async (t) => {
  const x = pair(t); x.write(x.server, B, 'half'); mkdirSync(x.live); writeFileSync(join(x.live, 'now.json'), '{}');
  assert.equal((await x.go()).busy, true); assert.equal(x.read(x.home, B), null); rmSync(x.live, { recursive: true }); await x.go();
  x.write(x.server, B, 'server again'); await x.go(async (q) => { const a = await x.far(q); x.write(x.home, B, 'just typed'); return a; });
  assert.equal(x.read(x.home, B), 'just typed');
});
test('a bad server cannot write anywhere else, nor change what you wrote about yourself', async (t) => {
  const x = pair(t); x.write(x.home, 'Me.md', '- me');
  for (const p of ['../evil.md', 'Talks/../../evil.md', 'Talks/a/../../../evil.md', '/etc/x.md', 'C:/x.md', 'Talks/a/b.exe', '.obsidian/plugins/x.md', 'Talks/.obsidian/x.md', 'Talks/a\\..\\..\\b.md', 'Talks/a/x.md:y.md', 'Me.md', 'System/Today.json']) assert.equal(comes(p), false, p);
  for (const p of ['../x.md', 'Raw/x.md', 'Diary/x.md', '.env']) assert.equal(goes(p), false, p);
  await x.go(async (q) => (q.op === 'look' ? { pages: { '../evil.md': 'x', 'Me.md': 'changed', 'Talks/a/../../../evil.md': 'x' } } : { done: [] }));
  assert.equal(existsSync(join(x.root, 'evil.md')), false); assert.equal(x.read(x.home, 'Me.md'), '- me');
});
test('no notes folder at home (Drive not there yet): it stops, and deletes nothing on the server', async (t) => {
  const x = pair(t); x.write(x.home, A, 'home'); await x.go(); rmSync(x.home, { recursive: true });
  await assert.rejects(x.go(), /missing/); assert.equal(x.read(x.server, A), 'home');
});
test('the real program at the other end of a pipe, and none at all', async (t) => {
  const x = pair(t), hub = join(x.root, 'hub'); mkdirSync(hub); writeFileSync(join(hub, 'config.json'), JSON.stringify({ vault: x.server })); x.write(x.home, A, 'Größe ∑ 你好');
  process.env.G2_HUB_HOME = hub; t.after(() => { delete process.env.G2_HUB_HOME; });
  assert.deepEqual(await x.go(over(process.execPath, [join(import.meta.dirname, 'bridge.mjs'), 'far'])), { busy: false, home: 0, far: 1 }); assert.equal(x.read(x.server, A), 'Größe ∑ 你好');
  await assert.rejects(x.go(over(process.execPath, ['-e', 'process.exit(3)'])), /did not answer/); await assert.rejects(x.go(over('no-such-program-here', [])), /did not answer/);
});
test('another computer that never answers is given up on, and a missing program leaves no clock running', async () => {
  await assert.rejects(over(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], 400)({}), /did not answer/);
  const before = process.getActiveResourcesInfo().filter((x) => x === 'Timeout').length;
  await assert.rejects(over('no-such-program-here', [])({}), /did not answer/); await new Promise((r) => setImmediate(r));
  assert.equal(process.getActiveResourcesInfo().filter((x) => x === 'Timeout').length, before);
});
