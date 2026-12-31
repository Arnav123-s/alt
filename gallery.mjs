// Pictures of every kind of screen, in the real glasses simulator, on one sheet: node gallery.mjs
// Made-up content only: no AI, no notes, its own ports. About 40 seconds.
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { scenes } from './app/src/scenes.mjs';
import { view } from './app/src/core.mjs';
import { lit, route } from './see.mjs';

const here = import.meta.dirname, SCREENS = 5175, SIM = 9898, sim = `http://127.0.0.1:${SIM}/api`, out = join(here, 'shots', 'screens');
const home = mkdtempSync(join(tmpdir(), 'g2-gallery-')), wait = (ms) => new Promise((r) => setTimeout(r, ms));
const start = (command, cwd) => spawn(command, { cwd, shell: true, windowsHide: true, stdio: 'ignore', env: { ...process.env, G2_HUB_HOME: home } });
const picture = async () => Buffer.from(await (await fetch(`${sim}/screenshot/glasses`)).arrayBuffer());
mkdirSync(out, { recursive: true });
// Not black. By its size it cannot be told: a calm driving view is almost empty.
const any = (p) => lit(p, 0, 576, 0) > 20;
const all = [start(`npx vite --port ${SCREENS} --bypass-lock`, join(here, 'app'))];
try {
  for (let i = 0; i < 60 && !await fetch(`http://127.0.0.1:${SCREENS}/gallery.html`).then((r) => r.ok, () => false); i++) await wait(250);
  all.push(start(`evenhub-simulator --automation-port ${SIM} http://127.0.0.1:${SCREENS}/gallery.html`, here));
  for (let i = 0; i < 80 && !(await picture().catch(() => '')).length; i++) await wait(250);
  let last = Buffer.alloc(0); const missing = [], same = [];
  for (const [name, s] of scenes) {
    const seen = (p) => (view(s).map.arrow ? s.nav.at.misses || lit(p, 0, 576) > 50 : route(p, s.side === 'left')), map = !!(view(s).map && s.nav?.at);
    // Wait until the picture is new, has its map if it should, and has stopped changing.
    let fresh = false; for (let i = 0, before; i < 40; i++) { const p = await picture(); if (p.length && !p.equals(last) && any(p) && before?.equals(p) && (!map || seen(p))) { last = p; fresh = true; break; } before = p; await wait(150); }
    if (!fresh) { last = await picture(); (map && !seen(last) ? missing : same).push(name); }
    writeFileSync(join(out, `${name}.png`), last);
    await fetch(`${sim}/input`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"action":"click"}' });
  }
  const { entries } = await (await fetch(`${sim}/console`)).json(), bad = entries.filter((e) => e.level === 'error');
  console.log(`${scenes.length} pictures in shots/screens. ${bad.length ? `ERRORS: ${bad.map((e) => e.message).join(' | ')}` : 'No errors.'}${missing.length ? ` NO MAP ON: ${missing.join(', ')}` : ''}${same.length ? ` The same as the one before: ${same.join(', ')}` : ''}`);
  if (bad.length || missing.length) process.exitCode = 1;
} finally {
  for (const c of all) spawnSync('taskkill', ['/pid', String(c.pid), '/T', '/F'], { windowsHide: true });
  await wait(300); rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
}
