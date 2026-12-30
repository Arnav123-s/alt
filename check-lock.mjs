// Locking the phone: the Even app then runs a second copy of our page, and goes back to the first one on unlock (Even's
// own description). The talk must be heard in both, and again after. node check-lock.mjs   (about a minute)
// A pretend computer, no AI, nothing saved. The microphone opens, but its sound is thrown away. A real lock can differ.
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createLive } from './live.mjs';
import { createRelay } from './relay.mjs';
import { createWake } from './wake.mjs';
const here = import.meta.dirname, PORT = 3469, SCREENS = 5183, token = 'check-only-'.padEnd(64, '0'), home = mkdtempSync(join(tmpdir(), 'g2-lock-')), all = [], wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (test, ms) => { const from = Date.now(); while (Date.now() - from < ms) { if (await Promise.resolve().then(test).catch(() => false)) return ((Date.now() - from) / 1000).toFixed(0) || '0'; await wait(200); } return ''; };
const agent = () => ({ warm: async () => {}, ask: async () => '', close: async () => {} });
const live = createLive({ makeEar: () => ({ send() {}, close() {}, async finish() {} }), answerer: agent(), noter: agent(), demo: () => ({}), store: { labels: () => [], keep() {}, forget() {}, finish() {} } });
// Waiting for "Hey Alt": which page has it, how often it changed hands, and whether sound arrives.
const waits = { by: '', starts: 0, sound: 0 }, wake = createWake({ makeEar: () => ({ send(p) { waits.sound += p.length; }, async finish() {} }) }), begin = wake.start; wake.start = (b) => { const r = begin(b); waits.by = b.client; waits.starts++; return r; };
const hearsName = async (ms) => { const from = waits.sound; return until(() => waits.sound > from + 32_000, ms); };
const heard = live.audio.bind(live); let raw = 0; live.audio = (b, pcm) => { raw += pcm.length; return heard(b, pcm); };
const relay = createRelay({ deviceId: 'laptop', deviceName: 'Laptop', token, cwd: home, terminalUrl: 'http://127.0.0.1:9', agents: [], live, wake, talk: { ready: () => '', close() {} } }), now = () => live.view().live ?? {};
let good = true; const report = (what, ok, more = '') => { good &&= !!ok; console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${more}`); };
const run = (command, cwd) => { const c = spawn(command, { cwd, shell: true, windowsHide: true, stdio: 'ignore', env: { ...process.env, G2_HUB_HOME: home } }); all.push(c); return c; }, end = (c) => spawnSync('taskkill', ['/pid', String(c.pid), '/T', '/F'], { windowsHide: true });
const page = async (port, how = '?hey') => { const c = run(`evenhub-simulator --automation-port ${port} http://127.0.0.1:${SCREENS}/${how}`, here); await until(async () => (await fetch(`http://127.0.0.1:${port}/api/screenshot/glasses`)).ok, 30_000); return c; };
const tap = (port, action = 'click') => fetch(`http://127.0.0.1:${port}/api/input`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action }) });
try {
  await new Promise((r) => relay.server.listen(PORT, '127.0.0.1', r)); writeFileSync(join(home, 'devices.json'), JSON.stringify([{ id: 'laptop', name: 'Laptop', url: `http://127.0.0.1:${PORT}`, token }]));
  run(`npx vite --port ${SCREENS} --bypass-lock`, join(here, 'app')); await until(async () => (await fetch(`http://127.0.0.1:${SCREENS}/setup.json`)).ok, 20_000);
  await page(9891); report('Nothing on: it waits for its name', await until(() => waits.by, 15_000) && await hearsName(6000)); const one = waits.by;
  const idle = await page(9892); report('Locked with nothing on: the copy waits for the name', await until(() => waits.by !== one, 15_000) && await hearsName(6000)); const n = waits.starts; await wait(5000); report('They do not fight over it', waits.starts === n && await hearsName(3000));
  end(idle); await wait(1500); await tap(9891, 'down'); await wait(800); await tap(9891, 'up'); report('Unlocked: the first page waits again', await until(() => waits.by === one, 15_000) && await hearsName(8000));
  await tap(9891); report('Listening', await until(() => now().on && now().hearing, 12_000)); const first = now().client;
  const second = await page(9892); report('Locked: the second copy takes over and hears', await until(() => now().client !== first && now().hearing, 15_000)); const copy = now().client;
  await wait(5000); report('They do not fight over the talk', now().client === copy && now().hearing);
  end(second); await wait(5500);
  const back = await until(() => now().client === first && now().hearing, 15_000); report('Unlocked: the first page hears again', back, back && `, ${Number(back) + 6} s after the copy ended`); report('Still the same talk', now().on);
  // The same in a break: "Hey Alt" off, paused, locked, unlocked, and on again.
  live.stop(); for (const c of all.splice(1)) end(c); await until(() => !now().finishing, 3000); const off = await page(9893, ''); await wait(5000); await tap(9893); await until(() => now().on && now().hearing, 12_000);
  const push = async (...a) => { for (const x of a) { await tap(9893, x); await wait(1000); } }; await push('click', 'down', 'down', 'down', 'click'); await wait(1500); let n0 = raw; await wait(4000); report('Paused: no sound at all', now().paused && raw === n0); const own = now().client;
  const other = await page(9894, ''); await until(() => now().client !== own, 15_000); await wait(3000); n0 = raw; await wait(4000); report('Paused and locked: still paused, and no sound', now().paused && raw === n0); end(other); await wait(1500);
  await push('click', 'click'); const t = Date.now(), again = await until(() => raw > n0 + 16_000, 12_000); report('Unlocked, Go on: it hears again', again && !now().paused && now().client === own, `, ${((Date.now() - t) / 1000 + 1).toFixed(1)} s after the tap`);
} catch (e) { report(e.message, false); } finally {
  for (const c of all) end(c); await wait(300); rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
}
console.log(good ? 'ALL GOOD' : 'NOT GOOD'); process.exit(good ? 0 : 1);
