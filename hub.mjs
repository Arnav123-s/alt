// Keeps the hub running: starts relay.mjs, starts it again if it stops or no longer answers. Windows starts this
// at sign-in, and looks every five minutes whether it is still there.
// node hub.mjs (run), node hub.mjs stop (stop politely, notes are saved first; stays off until start), node hub.mjs start.
import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const home = process.env.G2_HUB_HOME ?? join(homedir(), '.g2-hub'), log = join(home, 'hub.log'), stop = join(home, 'stop'), off = join(home, 'off');
const CHECK_MS = Number(process.env.G2_HUB_CHECK_MS ?? 20_000), MISSES = 3, wait = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync(home, { recursive: true });
const port = () => { try { return JSON.parse(readFileSync(join(home, 'config.json'), 'utf8')).port; } catch { return 3458; } };
const answers = () => fetch(`http://127.0.0.1:${port()}/health`, { signal: AbortSignal.timeout(5000) }).then((r) => r.ok, () => false);
if (process.argv[2] === 'stop') {
  writeFileSync(off, ''); writeFileSync(stop, ''); for (let i = 0; i < 50 && await answers(); i++) await wait(500);
  const on = await answers(); await wait(1500); console.log(on ? 'It is still running.' : 'Stopped.'); process.exit(on ? 1 : 0);
}
if (process.argv[2] === 'start') rmSync(off, { force: true });
if (existsSync(off)) { console.log('You stopped the hub. Use "Start G2 Hub".'); process.exit(0); }
if (await answers()) { console.log('The hub is already running.'); process.exit(0); }
rmSync(stop, { force: true });
// The program and everything it started. On Linux it is the first of its own group.
const win = process.platform === 'win32', end = (pid) => { if (win) spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true }); else try { process.kill(-pid, 'SIGKILL'); } catch { /* already gone */ } };
// Only what happened and when. Never what anyone said.
const note = (line) => { try { if (existsSync(log) && statSync(log).size > 1e6) renameSync(log, `${log}.old`); appendFileSync(log, `${new Date().toISOString()} ${line}\n`); } catch { /* a full disk must not stop the hub */ } };
// Which version: the newest, from this folder, unless you went back to a saved one (versions.mjs).
const place = () => { try { const v = readFileSync(join(home, 'use'), 'utf8').trim(), d = join(home, 'versions', v, 'program'); if (/^\d+\.\d+\.\d+$/.test(v) && existsSync(join(d, 'relay.mjs'))) { note(`Running the saved version ${v}.`); return d; } } catch { /* no choice made */ } return import.meta.dirname; };
let quick = 0, leaving = false;
while (!leaving) {
  const began = Date.now(), child = spawn(process.execPath, ['relay.mjs'], { cwd: place(), windowsHide: true, detached: !win, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
  for (const s of [child.stdout, child.stderr]) s.on('data', (d) => note(String(d).trim().slice(0, 500)));
  const gone = new Promise((r) => child.once('exit', (code) => r(code ?? 'killed')));
  let code, misses = 0, checked = Date.now(); gone.then((c) => { code = c; });
  while (code === undefined) {
    await Promise.race([gone, wait(1000)]);
    if (existsSync(stop) && !leaving) { leaving = true; rmSync(stop, { force: true }); if (child.connected) child.send('leave'); setTimeout(() => end(child.pid), 25_000).unref(); }
    if (leaving || code !== undefined || Date.now() - checked < CHECK_MS) continue;
    checked = Date.now(); misses = await answers() ? 0 : misses + 1;
    if (misses >= MISSES) { note('No answer. Starting it again.'); end(child.pid); }
  }
  if (leaving) break;
  // Starting again at once is right after one stop, not after ten in a row.
  quick = Date.now() - began < 60_000 ? quick + 1 : 0; const pause = Math.min(1000 * 2 ** quick, 60_000);
  note(`It stopped (${code}). Again in ${pause / 1000} s.`); await wait(pause);
}
note('Stopped on request.'); process.exit(0);
