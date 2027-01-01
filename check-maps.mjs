// Maps for real, in the simulator: the pretend walk in Berlin, or the pretend drive in Chicago, with the real map services.
// node check-maps.mjs, then node check-maps.mjs drive. One after the other: two simulators at once gave a black screen.
// "node check-maps.mjs drive losing" loses every seventh map picture, as a poor Bluetooth link may: the map must keep gliding.
// "node check-maps.mjs alone" (or "drive alone") has no computer to help: it takes the call and never says a word, as a
// sleeping laptop does. The phone must do everything itself, and at once.
// "none" (or "drive none") is a phone that never joined a computer: somebody who only installed the app.
// "drive arrow" (also with "fast" or "losing") is the still arrow for driving: only a few pictures, and none that glides.
// "slow" at the end makes the app's processor four times slower than this laptop, as a phone may be.
// Uses two landmarks, never your own position. Its own ports. About a minute.
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MAP } from './app/src/minimap.mjs';
import { dim, lit, mapOnly, route } from './see.mjs';

const LOSING = process.argv.includes('losing'), ARROW = process.argv.includes('arrow'), NONE = process.argv.includes('none'), ALONE = NONE || process.argv.includes('alone'), SLOW = process.argv.includes('slow'), FAST = process.argv.includes('fast'), CDP = 9335, here = import.meta.dirname, CAR = process.argv[2] === 'drive', RELAY = CAR ? 3464 : 3463, SCREENS = CAR ? 5179 : 5176, SIM = CAR ? 9896 : 9897, HOW = `${NONE ? 'none-' : ALONE ? 'alone-' : ''}${FAST ? 'fast' : CAR ? 'drive' : 'maps'}`, sim = `http://127.0.0.1:${SIM}/api`, token = 'check-only-'.padEnd(64, '0');
const home = mkdtempSync(join(tmpdir(), 'g2-maps-')), all = [], wait = (ms) => new Promise((r) => setTimeout(r, ms));
const start = (command, cwd) => { const c = spawn(command, { cwd, shell: true, windowsHide: true, stdio: 'ignore', env: { ...process.env, G2_HUB_HOME: home, ...(SLOW && { WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${CDP}`, WEBVIEW2_USER_DATA_FOLDER: join(home, 'web') }) } }); all.push(c); return c; };
const up = async (url, options) => { for (let i = 0; i < 100; i++) { if (await fetch(url, options).then((r) => r.ok, () => false)) return; await wait(250); } throw new Error(`${url} did not start`); };
const press = async (action, ms = 1300) => { await fetch(`${sim}/input`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action }) }); await wait(ms); };
const shot = async (name) => { const p = Buffer.from(await (await fetch(`${sim}/screenshot/glasses`)).arrayBuffer()); writeFileSync(join(here, 'shots', `${name.replace('maps', HOW)}.png`), p); return p; };
mkdirSync(join(here, 'shots'), { recursive: true }); mkdirSync(join(home, 'work'));
writeFileSync(join(home, 'config.json'), JSON.stringify({ deviceId: 'laptop', deviceName: 'Laptop', port: RELAY, token, cwd: join(home, 'work'), terminalUrl: 'http://127.0.0.1:9', hermes: false }));
writeFileSync(join(home, 'devices.json'), JSON.stringify(NONE ? [] : [{ id: 'laptop', name: 'Laptop', url: `http://127.0.0.1:${RELAY}`, token }]));
let ok = false; const W = 576, DONE = Symbol('done');
try {
  if (ALONE) await new Promise((r) => createServer((x) => x.on('error', () => {})).listen(RELAY, '127.0.0.1', r).unref()); else start('node relay.mjs', here);
  start(`npx vite --port ${SCREENS} --bypass-lock`, join(here, 'app'));
  if (!ALONE) await up(`http://127.0.0.1:${RELAY}/api/live`, { headers: { Authorization: `Bearer ${token}` } }); await up(`http://127.0.0.1:${SCREENS}/setup.json`);
  start(`evenhub-simulator --automation-port ${SIM} "http://127.0.0.1:${SCREENS}/?bluetooth${LOSING ? '=losing' : ''}${FAST ? '=fast' : ''}&car=${ARROW ? 'arrow' : 'streets'}"`, here); await up(`${sim}/screenshot/glasses`); await wait(3500);
  if (SLOW) {
    const page = (await (await fetch(`http://127.0.0.1:${CDP}/json`)).json()).find((t) => t.url.includes(`:${SCREENS}`)), ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
    const got = new Promise((r) => { ws.onmessage = (m) => r(JSON.parse(m.data)); }); ws.send(JSON.stringify({ id: 1, method: 'Emulation.setCPUThrottlingRate', params: { rate: 4 } })); if ((await got).error) throw new Error('The app could not be slowed down');
  }
  if (NONE) await shot('maps-0-home'); else for (let i = 0; i < 3; i++) await press('down'); // Maps is the first row without a computer
  await press('click'); if (CAR) { await press('down'); await press('click'); await press('click'); await press('up'); }
  await shot('maps-1-menu'); for (let i = 0; i < (CAR ? 7 : 6); i++) await press('down'); const asked = Date.now(); await press('click');
  // The still arrow: it lights up before a turn, fills up, and stands still the rest of the time. Then the streets, and back.
  if (ARROW) {
    const looks = []; let same = '', from = 0, still = 0, bright = 0, p;
    for (let i = 0; i < 60 && lit(p = await shot('arrow-0'), W - MAP.width, W) < 50; i++) await wait(300);
    const quick = Date.now() - asked, until = Date.now() + 40_000; from = Date.now();
    while (Date.now() < until) { p = Buffer.from(await (await fetch(`${sim}/screenshot/glasses`)).arrayBuffer()); const now = createHash('sha1').update(mapOnly(p)).digest('hex'); if (now !== same) { still = Math.max(still, looks.length ? Date.now() - from : 0); from = Date.now(); same = now; looks.push(lit(p, W - MAP.width, W)); bright = Math.max(bright, looks.at(-1)); writeFileSync(join(here, 'shots', `arrow-${looks.length}.png`), p); } await wait(80); }
    still = Math.max(still, Date.now() - from);
    const car = async (name) => { await press('click'); for (let i = 0; i < 9; i++) await press('down', 400); await wait(900); await press('click'); await wait(4000); return shot(name); }, streets = await car('arrow-streets'), back = await car('arrow-back');
    const { entries } = await (await fetch(`${sim}/console`)).json(), bad = entries.filter((e) => ['error', 'warn'].includes(e.level) && !/vite/i.test(e.message) && !(ALONE && e.message.includes(`127.0.0.1:${RELAY}/`))).map((e) => e.message.slice(0, 200));
    if (bright < 370) bad.push(`no arrow lit up (${bright} dots)`); if (looks.length < 3 || looks.length > 24) bad.push(`${looks.length} pictures in 40 s`); if (still < 3000) bad.push(`never still for more than ${still} ms`); if (!route(streets)) bad.push('no streets after choosing them'); if (route(back) > 0 && dim(back) > 0.05) bad.push('the streets stayed after choosing the arrow');
    ok = !bad.length; console.log(`${looks.length} pictures in 40 seconds (dots lit: ${looks.join(', ')}), still for up to ${still} ms, first after ${quick} ms\n${ok ? 'ALL GOOD: the arrow lights up, fills, and stands still; streets and back work' : `NOT GOOD: ${bad.join(' | ')}`}`); throw DONE;
  }
  let first; for (let i = 0; i < 40 && !route(first = await shot('maps-2-start')); i++) await wait(500);
  const quick = Date.now() - asked;
  // How smoothly it moves: different maps in five seconds, words not counted. "?bluetooth" makes the simulator as slow as real glasses were for others.
  await wait(FAST ? 25_000 : 5000); const seen = new Set(), from = Date.now(), LOOK = CAR ? 20_000 : 5000; let news = from, frozen = 0; while (Date.now() - from < LOOK) { const before = seen.size; seen.add(createHash('sha1').update(mapOnly(Buffer.from(await (await fetch(`${sim}/screenshot/glasses`)).arrayBuffer()))).digest('hex')); if (seen.size > before) { frozen = Math.max(frozen, Date.now() - news); news = Date.now(); } await wait(30); }
  // The limits belong to pictures that take 150 ms and 0.15 ms more a byte (detail.mjs), as on real glasses. In a city with every street
  // around you about 10 is what fits; it stands still for almost a second only where the pretend car brakes from 13 to 7 m/s at once.
  // Per 5 seconds, and the longest time it stood still, corners included.
  // "slow" slows the simulator's own work on each picture just as much, so its limits only catch a map that hangs (4 to 6 pictures, 1.3 to 2.3 s, on 2026-12-29).
  const rate = Math.round(seen.size * 5000 / LOOK); frozen = Math.max(frozen, Date.now() - news);
  const later = await shot('maps-3-walking');
  await press('up'); await wait(2500); const closer = await shot('maps-4-closer'); await press('click'); await shot('maps-6-list'); await press('down'); await press('down'); await press('click'); const steps = await shot('maps-5-steps');
  // The map on one side only: a row near the end of the list (words come after it, and in a car the arrow), twice. The route must still be there, and the other half dark.
  const toSide = async () => { for (let i = 0; i < 9; i++) await press('down', 400); for (let i = 0; i < (CAR ? 2 : 1); i++) await press('up', 600); };
  await press('double_click'); const sides = {}; for (const side of ['left', 'right']) { await press('click'); await toSide(); await press('click'); await wait(2500); sides[side] = await shot(`maps-7-${side}`); }
  await press('click'); await toSide(); await press('click'); // back to both sides: the simulator remembers it for the next check
  const empty = { left: lit(sides.left, 310, 576), right: lit(sides.right, 0, 266) }, used = { left: lit(sides.left, 0, MAP.width), right: lit(sides.right, W - MAP.width, W) }; console.log(`map only left: ${used.left} dots lit there, ${empty.left} on the right half; only right: ${used.right} and ${empty.right} on the left half`);
  const wrong = [(empty.left || empty.right) && 'the side that should be empty is lit', Math.min(used.left, used.right) < 260 && 'no map on the chosen side', !route(first) && 'no route was drawn', quick > 8000 && `the route took ${quick} ms`, first.equals(later) && 'the map did not move', !route(later) && 'the route went away', dim(later) < (FAST ? 0.02 : 0.05) && `no streets under the route (${(dim(later) * 100).toFixed(1)}% lit)`, rate < (FAST ? 16 : SLOW ? 4 : LOSING ? 7 : CAR ? 9 : 5) && `the map is not smooth: ${rate} pictures in 5 seconds`, CAR && frozen > (SLOW ? 2500 : LOSING ? 1500 : FAST ? 700 : 1100) && `the map stood still for ${frozen} ms`, !route(closer) && 'the route went away after a swipe', route(steps) && 'the list of turns did not open'].filter(Boolean);
  const { entries } = await (await fetch(`${sim}/console`)).json(), bad = entries.filter((e) => ['error', 'warn'].includes(e.level) && !/vite/i.test(e.message) && !(ALONE && e.message.includes(`127.0.0.1:${RELAY}/`)));
  console.log(`${rate} pictures in 5 seconds, longest stop ${frozen} ms, ${(dim(later) * 100).toFixed(1)}% lit by streets`); for (const w of wrong) console.log(`NOT GOOD: ${w}`);
  ok = !bad.length && !wrong.length; console.log(bad.length ? `NOT GOOD: ${bad.map((e) => e.message.slice(0, 300)).join(' | ')}` : ok ? `ALL GOOD: a route was drawn after ${quick} ms, it glides (${rate} pictures in 5 seconds, never still for more than ${frozen} ms), streets under it (${(dim(later) * 100).toFixed(0)}% lit), and the list of turns opens. Zoom is tested in core.test.mjs. Look at the pictures in shots.` : 'Look at the pictures in shots.');
} catch (x) { if (x !== DONE) throw x; } finally {
  for (const c of all) spawnSync('taskkill', ['/pid', String(c.pid), '/T', '/F'], { windowsHide: true });
  await wait(300); rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
}
process.exit(ok ? 0 : 1);
