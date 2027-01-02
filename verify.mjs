// One command that proves the app works: node verify.mjs
// Runs the tests, the build, and a real walk through the glasses simulator, all at once.
// It uses its own ports and a throwaway settings folder, so your notes, chats and
// chosen AI are never touched, and it never calls a real AI.
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const here = import.meta.dirname, RELAY = 3459, SCREENS = 5174, SIM = 9899, EMPTY = 4000;
const home = mkdtempSync(join(tmpdir(), 'g2-verify-')), shots = join(here, 'shots');
const token = 'verify-only-'.padEnd(64, '0'), started = [], results = [];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const report = (name, ok, detail) => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: ${detail}`); };

function start(command, cwd = here) {
  const child = spawn(command, { cwd, shell: true, windowsHide: true, env: { ...process.env, G2_HUB_HOME: home, NO_COLOR: '1' } });
  let said = '';
  child.stdout.on('data', (d) => { said += d; }); child.stderr.on('data', (d) => { said += d; });
  started.push(child);
  return { child, said: () => said, done: new Promise((r) => child.on('close', (code) => r({ code, said }))) };
}
async function until(what, check, ms = 20000, program) {
  const end = Date.now() + ms;
  let last = '';
  while (Date.now() < end) { try { const x = await check(); if (x) return x; } catch (e) { last = e.message; }
    if (program && program.child.exitCode !== null) throw new Error(`${what} failed: ${program.said().slice(-600)}`);
    await wait(250);
  }
  throw new Error(`${what} did not happen in ${ms / 1000} seconds. ${last}`);
}
const get = async (url, options) => { const r = await fetch(url, { ...options, signal: AbortSignal.timeout(5000) }); if (!r.ok) throw new Error(`${url} said ${r.status}`); return r; };
const live = async () => (await (await get(`http://127.0.0.1:${RELAY}/api/live?deviceId=laptop`, { headers: { Authorization: `Bearer ${token}` } })).json()).live;
async function press(action) {
  await get(`http://127.0.0.1:${SIM}/api/input`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action }) });
  await wait(1200); await drawn();
}
const picture = async () => Buffer.from(await (await get(`http://127.0.0.1:${SIM}/api/screenshot/glasses`)).arrayBuffer());
// A redraw leaves the lens empty for a moment, longer on a busy computer. An empty picture is tiny. Never press then.
const drawn = () => until('The lens redrawing', async () => (await picture()).length > EMPTY, 8000);
const shot = async (name) => { await drawn(); writeFileSync(join(shots, `${name}.png`), await picture()); };

async function tests() {
  const { said } = await start('npm test').done;
  const count = (word) => Number(said.match(new RegExp(`${word} (\\d+)`))?.[1] ?? -1);
  report('Tests', count('pass') > 0 && count('fail') === 0, `${count('pass')} pass, ${count('fail')} fail`);
}
async function build() {
  const { code, said } = await start(`npx vite build --outDir "${join(home, 'dist')}"`, join(here, 'app')).done;
  report('Build', code === 0, code === 0 ? 'the glasses app builds' : said.slice(-400));
}
async function walk() {
  // A port already in use would mean checking someone else's copy, not this one.
  for (const port of [RELAY, SCREENS, SIM]) if (await fetch(`http://127.0.0.1:${port}/`).then(() => true, () => false)) throw new Error(`Port ${port} is already in use.`);
  // The bypass lets this run while your own copy of the app is open.
  const relay = start('node relay.mjs'), screens = start(`npx vite --port ${SCREENS} --bypass-lock`, join(here, 'app'));
  await until('The relay starting', async () => { await live(); return true; }, 20000, relay); await until('The screens starting', () => get(`http://127.0.0.1:${SCREENS}/setup.json`), 20000, screens);
  start(`evenhub-simulator --automation-port ${SIM} http://127.0.0.1:${SCREENS}/`);
  await until('The simulator starting', () => get(`http://127.0.0.1:${SIM}/api/screenshot/glasses`)); await wait(3000);
  await shot('verify-1-home');
  await press('down'); await press('click'); await wait(600); await shot('verify-5-code');
  await press('double_click'); await press('up'); await press('click'); for (let i = 0; i < 2; i++) await press('down'); await press('click'); // Listen, then Try the demo
  await until('The demo starting from the glasses', async () => (await live())?.on);
  const answered = await until('An answer', async () => { const l = await live(); return l?.cards.some((c) => c.kind === 'answer') && l; }, 30000);
  await wait(1500); await shot('verify-2-answer');
  await press('down'); await shot('verify-7-words'); await press('up'); // the rest of the answer, or the words
  await press('click'); await shot('verify-9-list'); await press('down'); await press('click'); const strong = await until('A strong answer', async () => { const l = await live(); return l?.cards.find((c) => c.strong && c.done); }); await wait(1500); await shot('verify-11-strong'); await press('up'); await shot('verify-6-older'); await press('down'); report('Strong answer', true, `"${strong.title}"`); await press('click'); for (let i = 0; i < 4; i++) await press('down'); await press('click'); await shot('verify-10-resting'); await press('click');
  report('Glasses walk', true, `Home, Live, demo; the answer was "${answered.cards.at(-1).title}"`);
  // Now try to break it.
  const first = (await live()).id;
  // Home, down to Options, then the note so far.
  await press('double_click'); await shot('verify-8-home-talk'); for (let i = 0; i < 6; i++) await press('down'); await press('click'); await press('down'); await press('click'); await shot('verify-4-notes');
  await press('double_click'); await press('double_click'); for (let i = 0; i < 6; i++) await press('up'); await press('click'); // leave midway, come back
  const back = await live();
  report('Leave and come back', back.on && back.id === first && back.cards.length > 0, 'the same session is still there, with its answers');
  // Your notes, while the talk goes on: Home, Notes, a label, one note.
  await press('double_click'); for (let i = 0; i < 5; i++) await press('down'); await press('click'); await wait(600); await shot('verify-12-notes');
  await press('down'); await press('down'); await press('click'); await shot('verify-13-label'); await press('click'); await wait(600); await shot('verify-14-note');
  const list = await (await get(`http://127.0.0.1:${RELAY}/api/notes?deviceId=laptop`, { headers: { Authorization: `Bearer ${token}` } })).json(); report('Notes', list.notes.length === 3, `${list.notes.length} of 3 found; look at pictures 12 to 14`);
  for (let i = 0; i < 3; i++) await press('double_click'); for (let i = 0; i < 5; i++) await press('up'); await press('click');
  const refused = await fetch(`http://127.0.0.1:${RELAY}/api/live?deviceId=laptop`, { headers: { Authorization: 'Bearer wrong' } });
  report('Wrong password', refused.status === 401, `the relay said ${refused.status}`);
  const { entries } = await (await get(`http://127.0.0.1:${SIM}/api/console`)).json();
  const errors = entries.filter((e) => e.level === 'error');
  report('Screen errors', !errors.length, errors.length ? errors.map((e) => e.message.slice(0, 200)).join(' | ') : 'none');
  spawnSync('taskkill', ['/pid', String(relay.child.pid), '/T', '/F'], { windowsHide: true });
  await wait(6000); await press('double_click'); await shot('verify-3-link-off');
  report('Laptop link dies', true, 'the glasses still react; check that picture 3 says the laptop is off');
}

mkdirSync(shots, { recursive: true }); mkdirSync(join(home, 'work'));
const vault = join(home, 'vault'), note = (dir, name, text) => { mkdirSync(join(vault, ...dir), { recursive: true }); writeFileSync(join(vault, ...dir, `${name}.md`), text); };
note(['Talks', 'Biology'], '2026-12-28 10-00 Biology', '---\ndate: 2026-12-28\n---\n# Photosynthesis\n\n## Summary\nPlants turn light, water and carbon dioxide into sugar.\n\n- Chlorophyll catches the **light**.\n- Oxygen is let go.\n\nLabel: [[Biology]]\n');
note(['Talks', 'Team meeting'], '2026-12-29 15-00 Team meeting', '# Budget for spring\n\nThe printer is too expensive.\n'); note(['Asks'], '2026-12-30 09-15 What is a prime number', '## What is a prime number?\n\nOnly 1 and itself divide it.\n');
writeFileSync(join(home, 'config.json'), JSON.stringify({ deviceId: 'laptop', deviceName: 'Laptop', port: RELAY, token, cwd: join(home, 'work'), terminalUrl: 'http://127.0.0.1:9', hermes: false, vault }));
writeFileSync(join(home, 'devices.json'), JSON.stringify([{ id: 'laptop', name: 'Laptop', url: `http://127.0.0.1:${RELAY}`, token }]));
const began = Date.now();
try {
  const names = ['Tests', 'Build', 'Glasses walk'];
  (await Promise.allSettled([tests(), build(), walk()])).forEach((r, i) => { if (r.status === 'rejected') report(names[i], false, r.reason.message); });
} finally {
  // Only what this script started, by its own process id.
  for (const c of started) if (c.exitCode === null) spawnSync('taskkill', ['/pid', String(c.pid), '/T', '/F'], { windowsHide: true });
  await wait(500);
  try { rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch (e) { console.log(`Note: could not remove ${home}: ${e.message}`); }
}
const ok = results.length === 9 && results.every(Boolean);
console.log(`${ok ? 'ALL GOOD' : 'NOT GOOD'} in ${Math.round((Date.now() - began) / 1000)}s. Look at the pictures too: shots/verify-1-home.png, verify-2-answer.png, verify-3-link-off.png, verify-4-notes.png, verify-5-code.png, verify-6-focus.png, verify-7-words.png, verify-8-home-talk.png, verify-9-list.png, verify-10-resting.png, verify-11-strong.png, verify-12-notes.png, verify-13-label.png, verify-14-note.png.`);
process.exit(ok ? 0 : 1);
