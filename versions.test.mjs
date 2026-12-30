import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createVersions } from './versions.mjs';

test('versions: each is put away on its own, an older app gets the nearest program that knows it, and forward again', (t) => {
  const d = mkdtempSync(join(tmpdir(), 'g2-versions-')); t.after(() => rmSync(d, { recursive: true, force: true })); const from = join(d, 'src'), home = join(d, 'home'); mkdirSync(join(from, 'app', 'dist'), { recursive: true }); mkdirSync(join(from, 'app', 'src')); mkdirSync(home);
  for (const f of ['relay.mjs', 'relay.test.mjs', 'check-x.mjs', 'package.json', 'app/dist/index.html', 'app/src/say.mjs', 'app/src/say.test.mjs', 'config.json']) writeFileSync(join(from, f), 'x');
  const at = (v) => writeFileSync(join(from, 'app', 'app.json'), JSON.stringify({ version: v })), x = createVersions({ home, from });
  at('0.1.9'); const p = x.keep(); assert.deepEqual(['relay.mjs', 'app/dist/index.html', 'app/src/say.mjs', 'relay.test.mjs', 'check-x.mjs', 'app/src/say.test.mjs', 'config.json'].map((f) => existsSync(join(p, f))), [true, true, true, false, false, false, false]);
  at('0.1.10'); x.keep(); at('0.1.11'); assert.deepEqual(x.list().map((v) => v.version), ['0.1.10', '0.1.9']);
  assert.equal(x.programFor('0.1.11'), 'newest'); assert.equal(x.programFor('0.1.10'), '0.1.10'); assert.equal(x.programFor('0.1.3'), '0.1.9');
  assert.equal(x.now(), 'newest'); x.choose('0.1.9'); assert.equal(x.now(), '0.1.9'); assert.throws(() => x.choose('0.1.2')); assert.throws(() => x.choose('../../x')); assert.equal(x.now(), '0.1.9'); x.choose('newest'); assert.equal(x.now(), 'newest');
});
