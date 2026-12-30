// Changing between the apps in the middle of a talk: one double tap to Home, a question to Maps by voice while Listen
// listens, and back. The talk must go on, and hear again after. node check-switch.mjs   (about a minute)
// The simulator has no position, so Maps stays on "Looking...".
// A pretend computer, no AI, nothing saved. The microphone opens, but its sound is thrown away. Real glasses can differ.
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createLive } from './live.mjs';
import { createRelay } from './relay.mjs';
import { createWake } from './wake.mjs';
import { createTalk } from './talking.mjs';
const here = import.meta.dirname, PORT = 3471, SCREENS = 5185, SIM = 9894, token = 'check-only-'.padEnd(64, '0'), home = mkdtempSync(join(tmpdir(), 'g2-switch-')), all = [], wait = (ms) => new Promise((r) => setTimeout(r, ms)), sim = `http://127.0.0.1:${SIM}/api`;
const until = async (test, ms) => { const from = Date.now(); while (Date.now() - from < ms) { if (await Promise.resolve().then(test).catch(() => false)) return ((Date.now() - from) / 1000).toFixed(1); await wait(100); } return ''; };
const agent = () => ({ warm: async () => {}, ask: async () => '', close: async () => {} });
// Count the sound each listener gets, so "it hears" means sound really arrives.
const got = { talk: 0, live: 0, raw: 0 }, kept = []; let asked = null;
const live = createLive({ makeEar: () => ({ send(p) { got.live += p.length; }, close() {}, async finish() {} }), answerer: agent(), noter: agent(), demo: () => ({}), store: { labels: () => [], keep() { kept.push('keep'); }, forget() { kept.push('forget'); }, finish() { kept.push('finish'); } } });
const heard = live.audio.bind(live); live.audio = (b, pcm) => { got.raw += pcm.length; return heard(b, pcm); };
const talk = createTalk({ makeEar: (on) => { on.onProblem(''); return { send(p) { got.talk += p.length; on.onPartial('the zoo'); }, async finish() {} }; } });
let slow = 0, woken = 0; const audio = talk.audio.bind(talk); talk.audio = async (...a) => { const r = audio(...a); if (slow) await wait(slow); return r; };
const finish = talk.finish.bind(talk); talk.finish = async (b) => { const r = await finish(b); asked = r.text; return r; };
const relay = createRelay({ deviceId: 'laptop', deviceName: 'Laptop', token, cwd: home, terminalUrl: 'http://127.0.0.1:9', agents: [], live, talk, wake: createWake({ makeEar: () => { woken++; return { send() {}, async finish() {} }; } }), maps: { find: async () => [] } }), now = () => live.view().live ?? {};
let good = true; const report = (what, ok, more = '') => { good &&= !!ok; console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${more}`); };
const run = (command, cwd) => { const c = spawn(command, { cwd, shell: true, windowsHide: true, stdio: 'ignore', env: { ...process.env, G2_HUB_HOME: home } }); all.push(c); return c; };
const press = async (action, n = 1) => { for (let i = 0; i < n; i++) { await fetch(`${sim}/input`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action }) }); await wait(1100); } };
const shot = async (name) => writeFileSync(join(here, 'shots', `${name}.png`), Buffer.from(await (await fetch(`${sim}/screenshot/glasses`)).arrayBuffer()));
const hears = (which, ms) => { const from = got[which]; return until(() => got[which] > from + 16_000, ms); }; // half a second of sound
try {
  mkdirSync(join(here, 'shots'), { recursive: true });
  await new Promise((r) => relay.server.listen(PORT, '127.0.0.1', r)); writeFileSync(join(home, 'devices.json'), JSON.stringify([{ id: 'laptop', name: 'Laptop', url: `http://127.0.0.1:${PORT}`, token }]));
  run(`npx vite --port ${SCREENS} --bypass-lock`, join(here, 'app')); await until(async () => (await fetch(`http://127.0.0.1:${SCREENS}/setup.json`)).ok, 20_000);
  run(`evenhub-simulator --automation-port ${SIM} http://127.0.0.1:${SCREENS}/?slowmic`, here); await until(async () => (await fetch(`${sim}/screenshot/glasses`)).ok, 30_000); await wait(5000);
  report('"Hey Alt" is off until you turn it on: no microphone on Home', woken === 0);
  await press('click'); report('A talk starts', await until(() => now().on, 8000) && await hears('live', 8000)); const { id } = now();
  await press('double_click'); await shot('switch-1-home'); report('One double tap to Home, and it still listens', now().on && await hears('live', 4000));
  // Home: Listen, Stop or delete, T3 Code, Ask, Maps. Then "Say where" is the first row of Maps.
  await press('down', 5); await press('click'); await shot('switch-2-maps'); const before = got.talk;
  await press('click'); report('Maps hears you, in the middle of the talk', await until(() => got.talk > before + 16_000, 8000)); const during = got.live; await wait(600);
  report('What you say to Maps stays out of the talk', got.live === during); await shot('switch-3-say');
  await press('click'); report('Maps got your words', await until(() => asked === 'the zoo', 8000)); await shot('switch-4-places');
  const back = await hears('live', 9000); report('The same talk hears again by itself', back && now().on && now().id === id, back && `, ${back} s after`);
  // Speak again and throw it away: the microphone must come back from that too.
  await press('double_click'); await press('click'); await until(() => got.talk > before + 40_000, 6000); await press('double_click'); report('And after a question you cancel', await hears('live', 9000) && now().id === id);
  // Changing your mind quickly: while the microphone still starts, and while the last sound is still on its way.
  // The first question then ends late, and must not switch off the microphone the talk just got back.
  const quick = async (action) => { await fetch(`${sim}/input`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action }) }); await wait(250); };
  await wait(800); await quick('click'); await press('double_click'); await wait(2500); report('Cancelled while the microphone still starts', await hears('live', 9000) && now().id === id);
  const more = got.talk; await press('click'); await until(() => got.talk > more + 16_000, 8000); slow = 2500; await quick('click'); await press('double_click'); await wait(3000); slow = 0; report('Cancelled during "One moment"', await hears('live', 9000) && now().id === id);
  // Back in the talk. One tap: its list. Pause turns the microphone itself off, and going on turns it on again.
  await press('double_click'); await press('up', 5); await press('click'); await press('click'); await shot('switch-5-list'); await press('down', 3); await press('click'); await wait(1500); const quiet = got.raw; await wait(6500);
  report('Pause: the microphone is off, for 6.5 s', now().paused && got.raw === quiet, `, ${got.raw - quiet} bytes came in`); await shot('switch-6-paused');
  await press('click'); await press('click'); report('Go on: it hears again', await hears('live', 6000) && !now().paused && now().id === id);
  // Delete by accident, taken back with one tap; then for real, from Home.
  await press('click'); await press('down', 2); await press('click'); await shot('switch-7-deleting'); await press('click'); await wait(5500); report('Stop and delete, taken back with one tap', now().on && !kept.includes('forget') && await hears('live', 3000));
  await press('double_click'); await press('down'); await press('click'); await shot('switch-8-from-home'); await press('down'); await press('click'); report('Stop and delete, from Home', await until(() => !now().on, 8000) && await until(() => !now().finishing, 5000) && kept.at(-1) === 'forget', `, last: ${kept.at(-1)}`);
  await wait(1000); await press('up', 3); await press('click'); report('A new talk', await until(() => now().on && now().id !== id, 8000) && await hears('live', 8000)); await press('click'); await press('down'); await press('click'); report('Tap, Stop and save', await until(() => !now().on && !now().finishing, 8000) && kept.at(-1) !== 'forget'); await shot('switch-9-stopped');
  const { entries } = await (await fetch(`${sim}/console`)).json(), bad = entries.filter((e) => e.level === 'error'); report('No errors on the screen', !bad.length, bad.map((e) => ` ${e.message.slice(0, 200)}`).join(' |'));
} catch (e) { report(e.message, false); } finally {
  for (const c of all) spawnSync('taskkill', ['/pid', String(c.pid), '/T', '/F'], { windowsHide: true }); await wait(300); rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
}
console.log(good ? 'ALL GOOD' : 'NOT GOOD'); process.exit(good ? 0 : 1);
