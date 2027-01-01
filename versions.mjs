// Going back to an earlier version, and forward again. Nothing is overwritten: each version lies in its own folder in
// ~/.g2-hub/versions, and hub.mjs runs the one named in ~/.g2-hub/use (no such file: the newest, from this folder).
// node versions.mjs             what there is
// node versions.mjs keep        put this version away (before each upload)
// node versions.mjs use 0.1.6   run that program on this computer; "newest" goes forward again
// node versions.mjs pick        ask which one, then do it everywhere: this computer, the others, and the app on Beta
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { pathToFileURL } from 'node:url';

const here = import.meta.dirname, wait = (ms) => new Promise((r) => setTimeout(r, ms)), read = (f, or) => { try { return readFileSync(f, 'utf8'); } catch { return or; } };
const VERSION = /^\d+\.\d+\.\d+$/, parts = (v) => v.split('.').map(Number), order = (a, b) => { const [x, y] = [parts(a), parts(b)]; return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]; };
// Only what the program needs to run: no tests, no checks.
const NOT = /^(check-|verify|gallery|film|pack-app)|\.test\.mjs$/;

export function createVersions({ home = process.env.G2_HUB_HOME ?? join(homedir(), '.g2-hub'), from = here } = {}) {
  const root = join(home, 'versions'), use = join(home, 'use'), program = (v) => join(root, v, 'program'), app = (v) => join(root, v, 'G2-Hub.ehpk');
  const newest = () => JSON.parse(readFileSync(join(from, 'app', 'app.json'), 'utf8')).version;
  const list = () => (existsSync(root) ? readdirSync(root) : []).filter((v) => VERSION.test(v)).sort(order).reverse().map((v) => ({ version: v, program: existsSync(join(program(v), 'relay.mjs')), app: existsSync(app(v)) }));
  return {
    list, newest, use, program,
    now: () => read(use, '').trim() || 'newest',
    // The app on the phone may be older than the program, never newer: so the saved program nearest above it.
    programFor(v) { if (order(v, newest()) >= 0) return 'newest'; return list().filter((x) => x.program && order(x.version, v) >= 0).at(-1)?.version ?? 'newest'; },
    keep(v = newest(), src = from) {
      if (!VERSION.test(v)) throw new Error('That is not a version.');
      if (!existsSync(join(src, 'app', 'dist', 'index.html'))) throw new Error('Build the app first.');
      const to = program(v); rmSync(to, { recursive: true, force: true }); mkdirSync(join(to, 'app'), { recursive: true });
      for (const f of readdirSync(src)) if ((/\.mjs$/.test(f) && !NOT.test(f)) || ['package.json', 'agents.json', 'opencode-rules.json'].includes(f)) cpSync(join(src, f), join(to, f));
      cpSync(join(src, 'app', 'app.json'), join(to, 'app', 'app.json')); for (const d of ['src', 'dist']) cpSync(join(src, 'app', d), join(to, 'app', d), { recursive: true, filter: (f) => !f.endsWith('.test.mjs') });
      const pack = join(src, 'G2-Hub.ehpk'); if (existsSync(pack)) cpSync(pack, app(v)); return to;
    },
    choose(v) {
      if (v === 'newest') return rmSync(use, { force: true });
      if (!VERSION.test(v) || !existsSync(join(program(v), 'relay.mjs'))) throw new Error(`There is no saved program ${v} on this computer.`);
      writeFileSync(use, v);
    },
  };
}

// Stops the hub politely and lets Windows start it again, as after signing in.
async function restart(home) {
  const { port = 3458 } = JSON.parse(readFileSync(join(home, 'config.json'), 'utf8')), up = () => fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(3000) }).then((r) => r.ok, () => false);
  spawnSync(process.execPath, ['hub.mjs', 'stop'], { cwd: here, windowsHide: true }); rmSync(join(home, 'off'), { force: true });
  for (let i = 0; i < 15; i++) { spawnSync('schtasks', ['/run', '/tn', 'G2 Hub'], { windowsHide: true }); await wait(3000); if (await up()) { await wait(3000); if (await up()) return true; } }
  return false;
}
async function busy(home) {
  try { const c = JSON.parse(readFileSync(join(home, 'config.json'), 'utf8')), r = await fetch(`http://127.0.0.1:${c.port ?? 3458}/api/live?deviceId=${c.deviceId}`, { headers: { Authorization: `Bearer ${c.token}` }, signal: AbortSignal.timeout(4000) }), { live } = await r.json(); return !!(live?.on || live?.finishing); } catch { return false; }
}
async function change(v, versions, home) {
  if (await busy(home)) throw new Error('Listen is on. Stop it first.');
  const was = versions.now(); versions.choose(v); if (await restart(home)) return;
  versions.choose(was); const back = await restart(home); throw new Error(`${v} did not start. ${back ? `${was} runs again.` : 'Use "Start G2 Hub".'}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const home = process.env.G2_HUB_HOME ?? join(homedir(), '.g2-hub'), versions = createVersions({ home }), [what, which] = process.argv.slice(2);
  const show = () => { console.log(`On this computer runs: ${versions.now() === 'newest' ? `${versions.newest()} (newest)` : versions.now()}`); for (const x of versions.list()) console.log(`  ${x.version}  ${[x.program && 'laptop program', x.app && 'app for the phone'].filter(Boolean).join(', ')}`); };
  try {
    if (what === 'keep') { versions.keep(); show(); }
    else if (what === 'use') { await change(which, versions, home); show(); }
    else if (what === 'pick') {
      const all = [...new Set([versions.newest(), ...versions.list().map((x) => x.version)])].sort(order).reverse(), ask = createInterface({ input: process.stdin, output: process.stdout });
      console.log('Which version of G2 Hub do you want?\n'); all.forEach((v, i) => console.log(`  ${i + 1}   ${v}${v === versions.newest() ? '   (newest)' : ''}`));
      const v = all[Number(await ask.question('\nType its number and press Enter (only Enter: change nothing): ')) - 1]; ask.close();
      if (!v) console.log('Nothing changed.');
      else {
        const p = versions.programFor(v); console.log(`\nThis computer: ${p === 'newest' ? versions.newest() : p} ...`); await change(p, versions, home); console.log('  done');
        for (const o of JSON.parse(read(join(home, 'versions', 'others.json'), '[]'))) { const r = spawnSync('ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', o.ssh, `cd ${o.dir} && node versions.mjs use ${p}`], { encoding: 'utf8', windowsHide: true, timeout: 120_000 }); console.log(`${o.name}: ${r.status === 0 ? 'done' : 'not changed. It is off, or cannot be reached. It can stay as it is.'}`); }
        const id = JSON.parse(read(join(home, 'config.json'), '{}')).packageId ?? JSON.parse(readFileSync(join(here, 'app', 'app.json'), 'utf8')).package_id, r = spawnSync(`evenhub promote ${v} --to beta --package-id ${id}`, { shell: true, encoding: 'utf8', windowsHide: true, timeout: 60_000 });
        console.log(r.status === 0 ? `\nThe phone app: ${v} is on Beta.\nNow on the phone: Even app, Me, Beta tester, Install.` : `\nThe phone app was not changed. ${/log ?in|signed/i.test(r.stdout + r.stderr) ? 'Use "Sign in to Even", then try again.' : (r.stderr || r.stdout).trim().slice(0, 200)}`);
      }
    } else show();
  } catch (e) { console.log(e.message); process.exitCode = 1; }
}
