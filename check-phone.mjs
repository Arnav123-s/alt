// The real path, as a phone does it: the built app over the private address, joined with six digits, then
// Maps with the real hub on this computer. node check-phone.mjs   (about a minute)
// It uses Berlin landmarks, and a microphone that does not exist. The hub must be running.
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { route } from './see.mjs';
const c = JSON.parse(readFileSync(join(homedir(), '.g2-hub', 'config.json'), 'utf8')), SIM = 9896, CDP = 9333, sim = `http://127.0.0.1:${SIM}/api`, wait = (ms) => new Promise((r) => setTimeout(r, ms));
const web = mkdtempSync(join(tmpdir(), 'g2-phone-')), shots = join(import.meta.dirname, 'shots'); mkdirSync(shots, { recursive: true });
const until = async (what, test, ms = 20_000) => { const end = Date.now() + ms; let last; while (Date.now() < end) { try { const v = await test(); if (v) return v; } catch (e) { last = e.message; } await wait(250); } throw new Error(`${what} did not happen. ${last ?? ''}`); };
const api = async (path) => (await fetch(`http://127.0.0.1:${c.port}${path}`, { headers: { Authorization: `Bearer ${c.token}` }, method: path.endsWith('new') ? 'POST' : 'GET' })).json();
const press = async (action) => { await fetch(`${sim}/input`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action }) }); await wait(1300); };
const shot = async (name) => { const p = Buffer.from(await (await fetch(`${sim}/screenshot/glasses`)).arrayBuffer()); writeFileSync(join(shots, `phone-${name}.png`), p); return p; };
let good = true; const report = (what, ok, more = '') => { good &&= !!ok; console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${more ? `: ${more}` : ''}`); };
const app = spawn(`evenhub-simulator --aid no-such-microphone --automation-port ${SIM} ${c.address}/`, { shell: true, windowsHide: true, stdio: 'ignore', env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${CDP}`, WEBVIEW2_USER_DATA_FOLDER: web } });
try {
  const target = await until('The app page', async () => (await (await fetch(`http://127.0.0.1:${CDP}/json`)).json()).find((t) => t.url.startsWith(c.address)), 25_000);
  const ws = new WebSocket(target.webSocketDebuggerUrl); await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let n = 0; const js = (expression) => new Promise((r) => { const id = ++n, on = (m) => { const d = JSON.parse(m.data); if (d.id === id) { ws.removeEventListener('message', on); r(d.result?.result?.value); } }; ws.addEventListener('message', on); ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } })); });
  await until('The set-up page', () => js(`!!document.getElementById('code')`));
  const said = () => js(`document.getElementById('said').textContent`), join_ = (code) => js(`document.getElementById('code').value='${code}'; document.getElementById('setup').requestSubmit(); 1`);
  await wait(1500);
  await api('/api/pair/new'); await join_('x'.repeat(6)); await js(`document.getElementById('code').pattern='.*'; document.getElementById('code').value='abcdef'; document.getElementById('setup').requestSubmit(); 1`); report('A wrong code is refused', await until('The refusal', async () => /code/i.test(await said())), await said());
  const { code } = await api('/api/pair/new'); await join_(code); await wait(5000); await shot('1-home');
  report('Joined with six digits', await until('Joining', () => js(`document.getElementById('change')?.hidden === false`), 8000));
  // The page comes from this computer, but must also be allowed to talk to your other ones.
  for (const d of JSON.parse(readFileSync(join(homedir(), '.g2-hub', 'devices.json'), 'utf8')).filter((x) => x.url && x.id !== c.deviceId)) {
    const got = await js(`fetch(${JSON.stringify(`${d.url}/api/state`)}, { headers: { Authorization: 'Bearer ${d.token}' } }).then((r) => r.json()).then((j) => j.deviceName + ', maps ' + j.can.maps, (e) => 'no: ' + e.message)`);
    report(`The app itself reaches ${d.name}`, got?.startsWith(d.name), got);
  }
  // Only Maps from here: this is the real hub, so nothing here may ever start listening.
  for (let i = 0; i < 3; i++) await press('down'); await press('click'); for (let i = 0; i < 6; i++) await press('down');
  await press('click'); let map; for (let i = 0; i < 40 && !route(map = await shot('2-maps')); i++) await wait(500);
  report('A route was drawn on the lens', route(map));
  report('No listening was started', !(await api(`/api/live?deviceId=${c.deviceId}`)).live?.on);
  await press('double_click'); await press('down'); await press('up'); await shot('3-home');
} catch (e) { report('Walk', false, e.message); } finally {
  spawnSync('taskkill', ['/pid', String(app.pid), '/T', '/F'], { windowsHide: true }); await wait(800); rmSync(web, { recursive: true, force: true, maxRetries: 5, retryDelay: 400 });
}
console.log(good ? 'ALL GOOD' : 'NOT GOOD'); process.exit(good ? 0 : 1);
