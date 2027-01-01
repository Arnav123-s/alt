// Makes G2-Hub.ehpk, the app file for Even's own store tools, with your computers' private addresses and the free map
// services filled in: it can reach nothing else.
// No keys go in: the phone still joins with six digits. Uploading is a separate step you decide on. node pack-app.mjs
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { HOSTS as MAPS } from './app/src/mapsource.mjs'; import { WEB_HOSTS } from './app/src/browse.mjs';
const HOSTS = [...MAPS, ...WEB_HOSTS];
const here = import.meta.dirname, home = join(homedir(), '.g2-hub'), read = (f) => JSON.parse(readFileSync(f, 'utf8'));
const own = read(join(home, 'config.json')), list = [own.address, ...(existsSync(join(home, 'devices.json')) ? read(join(home, 'devices.json')) : []).map((d) => d.url)].filter((u) => /^https:/.test(u ?? '')), work = mkdtempSync(join(tmpdir(), 'g2-pack-'));
const run = (c, cwd) => { const r = spawnSync(c, { cwd, shell: true, windowsHide: true, encoding: 'utf8' }); if (r.status) { console.log(r.stdout, r.stderr); process.exit(1); } return r.stdout; };
run('npx vite build', join(here, 'app')); cpSync(join(here, 'app', 'dist'), join(work, 'dist'), { recursive: true });
writeFileSync(join(work, 'dist', 'setup.json'), JSON.stringify({ address: own.address }));
const app = read(join(here, 'app', 'app.json')); for (const p of app.permissions) if (p.name === 'network') p.whitelist = [...new Set([...list, ...HOSTS])];
if (own.packageId) app.package_id = own.packageId; // your own name at Even, kept out of the code
writeFileSync(join(work, 'app.json'), JSON.stringify(app, null, 2));
const all = run(`evenhub pack "${join(work, 'app.json')}" "${join(work, 'dist')}" -o "${join(here, 'G2-Hub.ehpk')}"`, work), text = spawnSync(`findstr /s /m /c:"${own.token}" *`, { cwd: work, shell: true, encoding: 'utf8' }).stdout.trim();
rmSync(work, { recursive: true, force: true }); console.log(all.trim().split('\n').slice(-3).join('\n')); console.log(text ? 'STOP: a key is inside!' : `No key inside. Addresses: ${[...new Set([...list, ...HOSTS])].join(', ')}`);
// Put away, so you can always come back to it (versions.mjs).
if (!text) { const { createVersions } = await import('./versions.mjs'); const v = createVersions(); v.keep(); console.log(`Saved as ${v.newest()}, to go back to later.`); }
process.exit(text ? 1 : 0);
