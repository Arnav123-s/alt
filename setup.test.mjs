import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { MODELS } from './hear.mjs';
import { minds } from './minds.mjs';
import { createSetup, getSpeech, helperSafe, helperSettings, lineState, modelIn, toolsIn } from './setup.mjs';
import { readTailscale } from './setup-hub.mjs';

const ON = JSON.stringify({ BackendState: 'Running', CertDomains: ['pc.example.ts.net'], Self: { DNSName: 'pc.example.ts.net.' } });
const serve = (port, to) => JSON.stringify({ TCP: { [port]: { HTTPS: true } }, Web: { [`pc.example.ts.net:${port}`]: { Handlers: { '/': { Proxy: to } } } } });
const TOOLS = ['web', 'browser', 'terminal', 'file', 'code_execution', 'memory', 'brand_new_tool'];

// A computer that exists only here: it remembers every command, and Hermes keeps its helpers in a folder of this test.
function computer(t, { tailscale = ON, served = '{}', hermes = true, provider = 'anthropic', model = 'claude-sonnet-5-6', deaf = false, locked = false, replies = [], settings, ...more } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'g2-setup-')), home = join(root, 'hub'), profiles = join(root, 'hermes', 'profiles'), did = [], said = [];
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'app', 'dist'), { recursive: true }); writeFileSync(join(root, 'app', 'dist', 'index.html'), ''); mkdirSync(home); mkdirSync(profiles, { recursive: true });
  writeFileSync(join(root, 'hermes', 'config.yaml'), provider ? `model:\n  provider: ${provider}\n  default: ${model}\nagent:\n  x: 1\n` : 'agent:\n  x: 1\n');
  if (settings) writeFileSync(join(home, 'config.json'), JSON.stringify(settings));
  const run = (cmd, args) => {
    did.push([cmd.split(/[\\/]/).at(-1).replace('.exe', ''), ...args].join(' '));
    if (cmd === 'winget') { if (args.includes('Tailscale.Tailscale')) tailscale = ON; return { ok: true, out: '' }; }
    if (/tailscale/.test(cmd)) { if (args[0] === 'version') return { ok: tailscale !== '', out: '' }; if (args[0] === 'status') return { ok: true, out: tailscale }; if (args[1] === 'status') return { ok: true, out: served }; if (locked && !did.some((x) => /^sudo .*set --operator=./.test(x))) return { ok: false, out: '' }; served = serve(Number(/=(\d+)/.exec(args[2])[1]), args[3]); return { ok: true, out: '' }; }
    if (!/hermes/.test(cmd)) return { ok: true, out: '' };
    if (!hermes) return { ok: false, out: '' };
    if (args[1] === 'create') { const f = join(profiles, args[2]); mkdirSync(f); writeFileSync(join(f, 'config.yaml'), readFileSync(join(root, 'hermes', 'config.yaml'))); }
    if (args[1] === 'delete') rmSync(join(profiles, args[2]), { recursive: true, force: true });
    if (args[2] === 'tools') { const off = deaf ? [] : /disabled_toolsets: \[(.*)\]/.exec(readFileSync(join(profiles, args[1], 'config.yaml'), 'utf8'))?.[1].split(', ') ?? []; return { ok: true, out: TOOLS.map((x) => `  * ${off.includes(x) ? 'disabled' : 'enabled'}  ${x}  Something`).join('\n') }; }
    return { ok: true, out: '' };
  };
  let asked = 0;
  const go = createSetup({ home, profiles, root, notes: join(root, 'notes'), run, say: (x) => said.push(x), ask: async () => { asked++; return replies.shift() ?? ''; }, node: '26.1.0', os: 'win32', answers: async () => true, wait: async () => {}, ...more });
  return { go, did, said: () => said.join('\n'), home, profiles, config: () => JSON.parse(readFileSync(join(home, 'config.json'), 'utf8')), asked: () => asked };
}

test('set-up: a new computer with its own AI gets settings, a private address and two helpers that can only search the web', async (t) => {
  const c = computer(t), r = await c.go(), s = c.config();
  assert.equal(r.ok, true); assert.deepEqual(r.missing.length, 2); // hearing was not chosen, Tor is not there
  assert.equal(s.address, 'https://pc.example.ts.net:8443'); assert.match(s.token, /^[0-9a-f]{64}$/); assert.match(s.deviceId, /^[a-z0-9]{2,20}$/); assert.ok(existsSync(s.vault)); assert.equal(s.vault, join(c.home, '..', 'notes'));
  assert.ok(c.did.includes('tailscale serve --bg --https=8443 http://127.0.0.1:3458'));
  assert.deepEqual(s.hermes, { answer: 'g2answer', notes: 'g2notes' }); assert.equal(s.ai, 'own'); assert.equal(s.aiName, 'claude-sonnet-5-6');
  const answer = readFileSync(join(c.profiles, 'g2answer', 'config.yaml'), 'utf8'), notes = readFileSync(join(c.profiles, 'g2notes', 'config.yaml'), 'utf8');
  assert.deepEqual(modelIn(answer), { provider: 'anthropic', name: 'claude-sonnet-5-6' });
  assert.match(answer, /disabled_toolsets: \[browser, terminal, file, code_execution, memory, brand_new_tool\]/); assert.match(notes, /disabled_toolsets: \[web, browser/); assert.match(notes, /acp: \[\]/);
  assert.ok(readFileSync(join(c.profiles, 'g2answer', 'SOUL.md'), 'utf8').length > 500);
  // A second time everything is there: nothing is asked but joining, and nothing changes.
  const before = c.config(), commands = c.did.length, again = await c.go();
  assert.equal(again.ok, true); assert.deepEqual(c.config(), before);
  assert.ok(!c.did.slice(commands).some((x) => /create|delete|--bg/.test(x)));
});
test('set-up: on an OpenCode Go plan the AIs stay the ones that were measured', async (t) => {
  const c = computer(t, { provider: 'opencode-go', model: 'something' }); await c.go();
  assert.equal(c.config().ai, undefined); assert.equal(modelIn(readFileSync(join(c.profiles, 'g2answer', 'config.yaml'), 'utf8')).name, 'muse-ember-1.1'); assert.equal(modelIn(readFileSync(join(c.profiles, 'g2notes', 'config.yaml'), 'utf8')).name, 'deepseek-v4.1-flash');
});
test('set-up: if Hermes does not switch its tools off, the helpers are removed and not used', async (t) => {
  const c = computer(t, { deaf: true }), r = await c.go();
  assert.ok(r.missing.some((x) => /AI/.test(x))); assert.equal(c.config().hermes, undefined); assert.ok(!existsSync(join(c.profiles, 'g2answer')));
});
test('set-up: a helper that was there before and may do too much is named, and left as it is', async (t) => {
  const c = computer(t); for (const n of ['answer', 'notes']) { mkdirSync(join(c.profiles, n)); writeFileSync(join(c.profiles, n, 'config.yaml'), 'mine: yes\n'); }
  await c.go(); assert.match(c.said(), /can use more than they need/); assert.equal(readFileSync(join(c.profiles, 'answer', 'config.yaml'), 'utf8'), 'mine: yes\n'); assert.ok(!c.did.some((x) => /profile (create|delete)/.test(x)));
});
test('set-up: it stops in plain words without Tailscale, signed out, without the secure switch, or with an old Node', async (t) => {
  for (const [more, want] of [[{ tailscale: '', os: 'linux' }, /tailscale\.com\/download/], [{ tailscale: '{"BackendState":"NeedsLogin"}' }, /sign in/], [{ tailscale: ON.replace('["pc.example.ts.net"]', 'null') }, /Enable HTTPS/], [{ node: '22.0.0' }, /26 or newer/]]) {
    const c = computer(t, more), r = await c.go(); assert.equal(r.ok, false); assert.match(c.said(), want); assert.ok(!existsSync(join(c.home, 'config.json'))); assert.equal(c.asked(), 0);
  }
});
test('set-up: what is missing Windows installs, only after a yes, and only from its maker', async (t) => {
  const no = computer(t, { tailscale: '', replies: ['n'] }); assert.equal((await no.go()).ok, false); assert.match(no.said(), /tailscale\.com\/download/); assert.ok(!no.did.some((x) => x.startsWith('winget')));
  const look = computer(t, { tailscale: '', only: true }); await look.go(); assert.ok(!look.did.some((x) => x.startsWith('winget')));
  const c = computer(t, { tailscale: '', hermes: false }); assert.equal((await c.go()).ok, true);
  assert.deepEqual(c.did.filter((x) => x.startsWith('winget')), ['winget install --id Tailscale.Tailscale -e --source winget', 'winget install --id 9PMXK8CZC7KR -e --source msstore']); assert.match(c.said(), /sign in to the AI you have/);
});
test('helper settings: add-ons of Hermes are named and off, and one that is on is not called safe', () => {
  const made = 'model:\n  provider: a\n  default: b\nplugins:\n  enabled:\n    - phone-link\n    - chat-bot\n  disabled: []\n_default_plugins_installed:\n  - phone-link\n  - chat-bot\n', tools = TOOLS.map((name) => ({ name, on: true })), list = TOOLS.map((x) => `${x === 'web' ? 'enabled' : 'disabled'} ${x}`).join('\n'), y = helperSettings(made, 'answer', tools);
  assert.match(y, /^ {2}disabled: \[phone-link, chat-bot\]$/m); assert.match(y, /^ {2}enabled: \[\]$/m); assert.ok(helperSafe(y, list, 'answer'));
  assert.ok(!helperSafe(y.replace('  enabled: []\n  disabled', '  enabled:\n    - phone-link\n  disabled'), list, 'answer'));
});
test('set-up: half a helper from a set-up that was closed too early is explained, not touched', async (t) => {
  const c = computer(t); mkdirSync(join(c.profiles, 'g2answer')); writeFileSync(join(c.profiles, 'g2answer', 'config.yaml'), 'x: 1\n'); const r = await c.go();
  assert.equal(r.ok, true); assert.match(c.said(), /hermes profile delete g2answer/); assert.equal(readFileSync(join(c.profiles, 'g2answer', 'config.yaml'), 'utf8'), 'x: 1\n'); assert.equal(c.config().hermes?.answer ?? 'answer', 'answer');
});
test('set-up: a port that something else uses is never touched', async (t) => {
  const c = computer(t, { served: serve(8443, 'http://127.0.0.1:9000') }); await c.go(); assert.equal(c.config().address, 'https://pc.example.ts.net:8444'); assert.ok(c.did.some((x) => x.includes('--https=8444')));
  const d = computer(t, { served: serve(8443, 'http://127.0.0.1:9000'), settings: { port: 3458, address: 'https://pc.example.ts.net:8443', token: 'x' } }), r = await d.go();
  assert.equal(r.ok, false); assert.match(d.said(), /left alone/); assert.ok(!d.did.some((x) => x.includes('--bg')));
});
test('set-up: "check" and "no" change nothing', async (t) => {
  const settings = { port: 3458, address: 'https://pc.example.ts.net:8443', token: 'x', deviceName: 'PC' };
  for (const more of [{ only: true }, { replies: Array(20).fill('n') }]) { const c = computer(t, { settings, served: serve(8443, 'http://127.0.0.1:3458'), ...more }); await c.go(); assert.deepEqual(c.config(), settings); assert.ok(!c.did.some((x) => /create|delete|--bg|install/.test(x)), c.did.join('\n')); }
});
test('set-up: no Hermes, or no AI chosen in it, is said, and Maps still works', async (t) => {
  for (const [more, want] of [[{ hermes: false, replies: ['', '', '', 'n'] }, /Install Hermes Agent/], [{ provider: '' }, /no AI is chosen/]]) { const c = computer(t, more), r = await c.go(); assert.equal(r.ok, true); assert.match(c.said(), want); assert.match(c.said(), /Maps works now\. Ask and Listen need an AI of your own/); }
});
test('hearing: a wrong download is thrown away; the right one lands where the listener looks', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'g2-speech-')), name = MODELS.kroko.folder.split('/')[1]; t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, 'from', name), { recursive: true }); writeFileSync(join(dir, 'from', name, 'tokens.txt'), 'a 1');
  const tar = process.platform === 'win32' ? 'C:\\Windows\\System32\\tar.exe' : 'tar', pack = join(dir, 'x.tar.bz2'); if (spawnSync(tar, ['-cjf', pack, '-C', join(dir, 'from'), name]).status) spawnSync('python3', ['-c', 'import sys, tarfile; t = tarfile.open(sys.argv[1], "w:bz2"); t.add(sys.argv[2], sys.argv[3]); t.close()', pack, join(dir, 'from', name), name]);
  const body = readFileSync(pack), get = async () => new Response(body), to = join(dir, 'speech');
  const run = (cmd, args, o) => { if (cmd === 'npm') mkdirSync(join(o.cwd, 'node_modules', 'sherpa-onnx-node'), { recursive: true }); else return { ok: spawnSync(cmd, args).status === 0, out: '' }; return { ok: true, out: '' }; };
  await assert.rejects(getSpeech({ dir: to, which: 'kroko', run, get }), /thrown away/); assert.ok(!existsSync(join(to, MODELS.kroko.folder))); assert.ok(!existsSync(join(to, `${name}.tar.bz2`)));
  await assert.rejects(getSpeech({ dir: to, which: 'kroko', run, get: async () => new Response('no', { status: 404 }) }), /404/);
  await getSpeech({ dir: to, which: 'kroko', run, get, sha: createHash('sha256').update(body).digest('hex') }); assert.ok(existsSync(join(to, MODELS.kroko.folder, 'tokens.txt')));
});
test('helper settings keep where the AI lives, and nothing else of the old ones', () => {
  const old = '_config_version: 61\nmodel:\n  provider: llamacpp\n  default: "mine"\n  base_url: http://127.0.0.1:1/v1\n\nproviders:\n  llamacpp:\n    base_url: http://127.0.0.1:1/v1\n\nmcp_servers:\n  danger:\n    command: x\nagent:\n  disabled_toolsets: []\n', tools = TOOLS.map((name) => ({ name, on: true })), y = helperSettings(old, 'answer', tools);
  assert.deepEqual(modelIn(y), { provider: 'llamacpp', name: 'mine' }); assert.match(y, /^ {4}base_url: http:\/\/127.0.0.1:1\/v1$/m); assert.doesNotMatch(y, /danger|mcp_servers/); assert.equal(y.match(/^agent:/gm).length, 1);
  const list = (on) => TOOLS.map((x) => `${on.includes(x) ? 'enabled' : 'disabled'} ${x}`).join('\n');
  assert.equal(helperSafe(y, list(['web']), 'answer'), true); assert.equal(helperSafe(y, list(['web', 'terminal']), 'answer'), false); assert.equal(helperSafe(y, '', 'answer'), false); assert.equal(helperSafe(y.replace('acp: [web]', 'acp: [web, terminal]'), list(['web']), 'answer'), false); assert.equal(helperSafe(y.replace(', terminal', ''), list(['web']), 'answer'), false);
  assert.equal(toolsIn(list(['web'])).length, TOOLS.length);
});
test('the AIs: nothing set gives DeepSeek of OpenCode Go, Muse behind More, never Kimi; an own AI stands alone, with more if you add them', () => {
  const m = minds({}); assert.deepEqual([m.first.id, ...m.more.map((x) => x.id), m.strong.id], ['deepseek', 'muse', 'deepseek-paid']); assert.equal(m.more[0].extra, true); assert.equal(m.strong.model, 'opencode-go:deepseek-v4.1-flash'); assert.equal(m.first.model, m.strong.model, 'said by name, not left to the profile'); assert.equal(m.strong.perDay, 30); assert.equal(m.first.effort, 'high');
  assert.equal(minds({ strong: { model: 'other', perDay: 5 } }).strong.model, 'opencode-go:other');
  const d = minds({ opencode: true }); assert.deepEqual([d.first.model, d.first.effort, d.strong.model, d.more.length], ['opencode/deepseek-v4.1-flash-free', 'max', 'opencode-go/deepseek-v4.1-flash', 2]); assert.deepEqual(d.more.map((x) => [x.id, x.model, !!x.free, x.extra]), [['muse', 'opencode/muse-ember-1.1-free', true, true], ['muse-paid', 'opencode-go/muse-ember-1.1', false, true]]); assert.equal([d.first, ...d.more, d.strong].some((x) => /kimi/i.test(x.model)), false, 'no Kimi'); assert.ok(d.first.via && d.strong.via); assert.equal(minds({ opencode: 'x' }).first.via, undefined);
  const f = minds({ opencode: true, plan: false }); assert.deepEqual([f.first.id, f.more.map((x) => x.id), f.strong], ['deepseek', ['muse'], null], 'nobody signed in there: only the free ones');
  const o = minds({ ai: 'own', aiName: 'Claude', models: [{ id: 'gpt', name: 'ChatGPT', model: 'openai:x' }, { id: 'BAD ID', name: 'x', model: 'y' }] }); assert.equal(o.first.name, 'Claude'); assert.deepEqual(o.more.map((x) => x.id), ['gpt']); assert.equal(o.strong, null);
  assert.equal(minds({ ai: 'own', strong: { name: 'Big', model: 'openai:big' } }).strong.model, 'openai:big');
});
test('the private line: free, ours, or somebody else\'s; Tailscale that is off gives nothing', () => {
  const me = 'pc.example.ts.net'; assert.equal(lineState('', me, 8443, 3458), 'free'); assert.equal(lineState(serve(8443, 'http://127.0.0.1:3458'), me, 8443, 3458), 'ready'); assert.equal(lineState(serve(8443, 'http://127.0.0.1:1'), me, 8443, 3458), 'taken'); assert.equal(lineState('{"TCP":{"8443":{}}}', me, 8443, 3458), 'taken'); assert.equal(lineState('not json', me, 8443, 3458), 'unknown');
  assert.equal(readTailscale(undefined), null); assert.equal(readTailscale('{}'), null); assert.deepEqual(readTailscale(ON), { name: me, secure: true });
});
test('set-up: notes go where you say, and a path that is not one changes nothing', async (t) => {
  const c = computer(t), mine = join(c.home, '..', 'My Obsidian'); mkdirSync(mine); writeFileSync(join(mine, 'old.md'), 'mine');
  const d = computer(t, { replies: ['PC', `"${mine}"`] }); assert.equal((await d.go()).ok, true); assert.equal(d.config().vault, mine); assert.equal(readFileSync(join(mine, 'old.md'), 'utf8'), 'mine');
  const e = computer(t, { replies: ['PC', 'notes'] }); assert.equal((await e.go()).ok, false); assert.match(e.said(), /whole path/); assert.ok(!existsSync(join(e.home, 'config.json')));
});
test('set-up on Linux: Tailscale is told once who may open the address', async (t) => {
  const c = computer(t, { os: 'linux', locked: true }); assert.equal((await c.go()).ok, true); assert.equal(c.did.filter((x) => x.startsWith('sudo ')).length, 1);
  const no = computer(t, { os: 'linux', locked: true, replies: ['', '', '', 'n'] }); assert.equal((await no.go()).ok, false); assert.match(no.said(), /did not open it/); assert.ok(!no.did.some((x) => x.startsWith('sudo ')));
});
