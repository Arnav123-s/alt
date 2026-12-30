import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { addKey, cleanKey } from './add-key.mjs';

const KEY = 'pretend-key-for-tests-0123456789', NEW = 'another-pretend-key-9876543210';
function rig(t, { both = true } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'g2-key-')); t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const p of both ? ['answer', 'notes'] : ['answer']) mkdirSync(join(dir, p));
  const said = [], file = (p) => join(dir, p, '.env');
  return { dir, said, file, read: (p) => readFileSync(file(p), 'utf8'), run: (key, good = true) => addKey({ profiles: dir, ask: async () => key, check: async () => good, say: (s) => said.push(s) }) };
}
test('a good key goes to both helpers, other lines stay, and it is never shown', async (t) => {
  const x = rig(t); writeFileSync(x.file('answer'), `OTHER=keep\nOPENCODE_GO_API_KEY=${KEY}\n`);
  assert.equal(await x.run(`  ${NEW}\r`), true);
  assert.equal(x.read('answer'), `OTHER=keep\nOPENCODE_GO_API_KEY=${NEW}\n`); assert.equal(x.read('notes'), `OPENCODE_GO_API_KEY=${NEW}\n`);
  assert.ok(!x.said.join().includes(NEW));
});
test('a key OpenCode refuses changes nothing', async (t) => {
  const x = rig(t); writeFileSync(x.file('answer'), `OPENCODE_GO_API_KEY=${KEY}\n`);
  assert.equal(await x.run(NEW, false), false); assert.equal(x.read('answer'), `OPENCODE_GO_API_KEY=${KEY}\n`); assert.ok(!x.read('notes').includes(NEW));
});
test('something that is not a key, or missing helpers, changes nothing', async (t) => {
  for (const bad of ['', 'short', 'two words that are quite long here', `X=${KEY}`]) { const x = rig(t); assert.equal(await x.run(bad), false); assert.equal(existsSync(x.file('answer')), false); }
  const y = rig(t, { both: false }); assert.equal(await y.run(KEY), false); assert.equal(existsSync(y.file('answer')), false);
  assert.equal(cleanKey(`\x1b[200~${KEY}\x1b[201~`), KEY); assert.equal(cleanKey(`"${KEY}"`), KEY);
});
