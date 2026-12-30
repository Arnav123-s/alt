// A talk moves to another computer when the first one dies, in the real glasses app. node check-move.mjs   (about a minute)
// Two pretend computers in this program: pretend hearing, pretend answers, no AI, nothing saved. The microphone opens, but its sound is thrown away.
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createLive } from './live.mjs';
import { createRelay } from './relay.mjs';
import { createWake } from './wake.mjs';
const here = import.meta.dirname, SIM = 9895, SCREENS = 5177, sim = `http://127.0.0.1:${SIM}/api`, token = 'check-only-'.padEnd(64, '0'), home = mkdtempSync(join(tmpdir(), 'g2-move-')), all = [], wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (what, test, ms = 30_000) => { for (const end = Date.now() + ms; Date.now() < end; await wait(250)) { if (await Promise.resolve().then(test).catch(() => false)) return true; } console.log(`(waited ${ms / 1000} s for: ${what})`); return false; };
const agent = () => ({ warm: async () => {}, ask: async () => '', close: async () => {} }), kept = {};
function computer(id, name, port, late) {
  const live = createLive({ makeEar: () => ({ send() {}, close() {}, async finish() {} }), answerer: agent(), noter: agent(), demo: () => ({}), store: { labels: () => [], keep() { kept[id] = true; }, forget() {}, finish() {} } });
  const relay = createRelay({ deviceId: id, deviceName: name, token, cwd: home, terminalUrl: 'http://127.0.0.1:9', agents: [], live, talk: { ready: () => '', close() {} }, wake: createWake({ makeEar: () => ({ send() {}, async finish() {} }) }) });
  const slow = relay.server.listeners('request')[0]; relay.server.removeAllListeners('request'); relay.server.on('request', (q, r) => setTimeout(() => slow(q, r), late));
  return { id, name, port, live, url: `http://127.0.0.1:${port}`, on: () => new Promise((r) => relay.server.listen(port, '127.0.0.1', r)), off: () => new Promise((r) => { relay.server.close(r); relay.server.closeAllConnections(); }), listening: () => !!live.view().live?.on };
}
const press = async (action) => { await fetch(`${sim}/input`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action }) }); await wait(1300); };
const shot = async (name) => writeFileSync(join(here, 'shots', `${name}.png`), Buffer.from(await (await fetch(`${sim}/screenshot/glasses`)).arrayBuffer()));
let good = true; const report = (what, ok) => { good &&= !!ok; console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`); };
const run = (command, cwd) => all.push(spawn(command, { cwd, shell: true, windowsHide: true, stdio: 'ignore', env: { ...process.env, G2_HUB_HOME: home } }));
const slow = computer('laptop', 'Slow', 3466, 400), quick = computer('laptop2', 'Quick', 3467, 0);
try {
  mkdirSync(join(here, 'shots'), { recursive: true }); await slow.on(); await quick.on();
  writeFileSync(join(home, 'devices.json'), JSON.stringify([slow, quick].map(({ id, name, url }) => ({ id, name, url, token }))));
  run(`npx vite --port ${SCREENS} --bypass-lock`, join(here, 'app')); await until('the app', async () => (await fetch(`http://127.0.0.1:${SCREENS}/setup.json`)).ok);
  run(`evenhub-simulator --automation-port ${SIM} http://127.0.0.1:${SCREENS}/`, here); await until('the glasses', async () => (await fetch(`${sim}/screenshot/glasses`)).ok); await wait(6000);
  await shot('move-1-home'); await press('click');
  if (!quick.listening() && !slow.listening()) await press('click');
  report('The quicker computer was chosen', await until('listening', quick.listening, 8000) && !slow.listening());
  await quick.off(); const t = Date.now();
  report('It died, and the other one took over', await until('the move', slow.listening, 45_000)); console.log(`      after ${((Date.now() - t) / 1000).toFixed(0)} s`);
  await wait(1500); await shot('move-2-moved');
  await quick.on(); report('The first one came back and finished its own part', await until('the end of part one', () => !quick.listening(), 15_000));
  report('The talk is still on, on the other one', slow.listening());
  if (!good) console.log((await (await fetch(`${sim}/console`)).json()).entries.filter((x) => !/vite/i.test(x.message)).slice(-8).map((x) => `      app: ${x.level} ${x.message.slice(0, 160)}`).join('\n'));
} catch (e) { report(e.message, false); } finally {
  for (const c of all) spawnSync('taskkill', ['/pid', String(c.pid), '/T', '/F'], { windowsHide: true });
  await wait(300); rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
}
console.log(good ? 'ALL GOOD' : 'NOT GOOD'); process.exit(good ? 0 : 1);
