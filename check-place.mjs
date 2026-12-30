// Maps with no computer, as you use it outside: type a place on the phone, pick it on the glasses, follow it.
// node check-place.mjs   (about a minute, not together with another simulator check)
// The only "computer" takes the call and never says a word, as a sleeping laptop does. The real map services answer.
// The phone's position is made up: the Brandenburg Gate in Berlin. At the end the computer wakes up and can hear you, and
// you type anyway: the microphone must go off.
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { route } from './see.mjs';
import { HOSTS } from './app/src/mapsource.mjs';

const here = import.meta.dirname, RELAY = 3465, SCREENS = 5180, SIM = 9895, CDP = 9334, sim = `http://127.0.0.1:${SIM}/api`, home = mkdtempSync(join(tmpdir(), 'g2-place-')), all = [];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (what, test, ms = 20_000) => { const end = Date.now() + ms; let last = ''; while (Date.now() < end) { try { const v = await test(); if (v) return v; } catch (e) { last = e.message; } await wait(250); } throw new Error(`${what} did not happen. ${last}`); };
const start = (command, cwd, env) => { all.push(spawn(command, { cwd, shell: true, windowsHide: true, stdio: 'ignore', env: { ...process.env, G2_HUB_HOME: home, ...env } })); };
const press = async (action) => { await fetch(`${sim}/input`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action }) }); await wait(1300); };
const shot = async (name) => { const p = Buffer.from(await (await fetch(`${sim}/screenshot/glasses`)).arrayBuffer()); writeFileSync(join(here, 'shots', `place-${name}.png`), p); return p; };
let good = true; const report = (what, ok, more = '') => { good &&= !!ok; console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${more ? `: ${more}` : ''}`); };
mkdirSync(join(here, 'shots'), { recursive: true });
writeFileSync(join(home, 'devices.json'), JSON.stringify([{ id: 'laptop', name: 'Laptop', url: `http://127.0.0.1:${RELAY}`, token: 'x' }]));
try {
  let awake = false; const heard = [], HEAD = { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization, Content-Type' };
  await new Promise((r) => createServer((q, a) => { if (!awake) return; heard.push(q.url); q.resume(); a.writeHead(200, HEAD); a.end(JSON.stringify({ deviceId: 'laptop', deviceName: 'Laptop', can: {}, voice: '', agents: [], live: null, text: '' })); }).listen(RELAY, '127.0.0.1', r).unref());
  start(`npx vite --port ${SCREENS} --bypass-lock`, join(here, 'app')); await until('The screens', () => fetch(`http://127.0.0.1:${SCREENS}/setup.json`).then((r) => r.ok));
  start(`evenhub-simulator --automation-port ${SIM} http://127.0.0.1:${SCREENS}/`, here, { WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${CDP}`, WEBVIEW2_USER_DATA_FOLDER: join(home, 'web') });
  const target = await until('The app page', async () => (await (await fetch(`http://127.0.0.1:${CDP}/json`)).json()).find((t) => t.url.includes(`:${SCREENS}`)));
  const ws = new WebSocket(target.webSocketDebuggerUrl), asked = new Set(); await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let n = 0; const tell = (method, params = {}) => new Promise((r) => { const id = ++n, on = (m) => { const d = JSON.parse(m.data); if (d.id === id) { ws.removeEventListener('message', on); r(d.result); } }; ws.addEventListener('message', on); ws.send(JSON.stringify({ id, method, params })); });
  const js = async (expression) => (await tell('Runtime.evaluate', { expression, awaitPromise: true }))?.result?.value, text = () => js(`document.getElementById('where').textContent + '\\n' + document.getElementById('text').textContent`);
  ws.addEventListener('message', (m) => { const d = JSON.parse(m.data); if (d.method === 'Network.requestWillBeSent' && d.params.request.url.startsWith('https:')) asked.add(new URL(d.params.request.url).origin); });
  await tell('Network.enable'); await until('Home', async () => (await text())?.includes('G2 Hub'));
  // The made-up position.
  await js(`(() => { const w = window.flutter_inappwebview, real = w.callHandler.bind(w); window.mics = []; w.callHandler = async (name, m) => (/audioControl/.test(m) ? (window.mics.push(/true/.test(m)), true) : /getAppLocation/.test(m) ? { latitude: window.away ? 52.5200 : 52.5163, longitude: 13.3777, accuracy: 5 } : /AppLocationUpdates/.test(m) ? true : real(name, m)); })()`);
  await wait(1500); for (let i = 0; i < 3; i++) await press('down'); await press('click'); await press('down'); await press('click'); await press('click'); await press('up');
  report('Maps opens without a computer, going by car', await until('Maps', async () => (await text()).startsWith('Maps')), (await text()).replace(/\n+/g, ' '));
  report('The phone page offers a box to type in', await js(`!document.getElementById('ask').hidden && document.getElementById('message').placeholder`)); await shot('1-maps');
  // Two homes: the first with one tap, the second under a name typed on the phone.
  for (let i = 0; i < 4; i++) await press('down'); await press('click'); await shot('1-homes-none'); await press('click');
  report('Home is saved with one tap', await until('Home', async () => /Brandenburg|Home|Driving/.test(await text()) && !/None saved/.test(await text())).catch(() => false), (await text()).replace(/\n+/g, ' '));
  await js('window.away = true'); await press('down'); await press('click'); await until('The names', async () => /^Which name/.test(await text())); await shot('1-names'); await js(`document.getElementById('message').value = "mom's house"; document.getElementById('ask').requestSubmit()`);
  await until('The second home', async () => /^Homes/.test(await text())); await shot('1-homes'); await js('window.away = false'); await press('double_click'); report('Two homes, and one row for them', await until('Maps', async () => /^Maps[^]*2 saved[^]*Home[^]*Mom's house/.test(await text())).catch(() => false), (await text()).replace(/\n+/g, ' ')); await shot('1-maps-after');
  await js(`document.getElementById('message').value = 'Berlin Zoo'; document.getElementById('ask').requestSubmit()`);
  const from = Date.now(); report('The place was found', await until('The list', async () => /km|mi|ft/.test(await text())), `${(await text()).replace(/\n+/g, ' ')} (${Date.now() - from} ms)`); await shot('2-found');
  await press('click'); let map; for (let i = 0; i < 30 && !route(map = await shot('3-way')); i++) await wait(500); report('The way is drawn', route(map), (await text()).replace(/\n+/g, ' '));
  await until('The limits', () => ['https://valhalla1.openstreetmap.de', 'https://overpass-api.de'].every((x) => asked.has(x)), 8000).catch(() => {}); await wait(2500); await shot('4-streets');
  await press('double_click'); await press('up'); await shot('5-home');
  // The computer is back: speak, then type instead.
  awake = true; await until('The computer', () => heard.filter((u) => u === '/api/state').length > 1, 12_000); await js(`window.mics.length = 0`);
  await press('down'); await press('down'); await press('click'); await press('click'); await press('click'); // Stop the route, Maps, Say where
  report('The microphone is on for "Say where"', await until('The microphone', () => js(`window.mics.at(-1) === true`), 8000).catch(() => false), (await text()).replace(/\n+/g, ' ')); await shot('6-say');
  await js(`document.getElementById('message').value = 'the Reichstag in Berlin'; document.getElementById('ask').requestSubmit()`);
  report('Typing instead turns it off and finds the place', await until('The list', async () => /km|mi|ft/.test(await text())).catch(() => false) && await js(`window.mics.at(-1) === false`) && heard.includes('/api/talk/cancel'), `${JSON.stringify(await js('window.mics.join()'))}, ${(await text()).replace(/\n+/g, ' ')}`); await shot('7-typed');
  const odd = [...asked].filter((x) => !HOSTS.includes(x)); report('It asked only addresses on the list', !odd.length && asked.size >= 4, odd.join(', ') || [...asked].map((x) => new URL(x).host).join(', '));
  const { entries } = await (await fetch(`${sim}/console`)).json(), bad = entries.filter((e) => ['error', 'warn'].includes(e.level) && !/vite/i.test(e.message) && !e.message.includes(`:${RELAY}/`)); report('No errors', !bad.length, bad.map((e) => e.message.slice(0, 200)).join(' | '));
} catch (e) { report('Walk', false, e.message); } finally {
  for (const c of all) spawnSync('taskkill', ['/pid', String(c.pid), '/T', '/F'], { windowsHide: true });
  await wait(800); rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 400 });
}
console.log(good ? 'ALL GOOD' : 'NOT GOOD'); process.exit(good ? 0 : 1);
