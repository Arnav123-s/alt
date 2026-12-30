// Private Maps through the real Tor network, with a pretend home: does it work, does anything go around Tor, and what if Tor stops?
// It starts a Tor of its own: node check-tor.mjs (Tor from ~/.g2-hub/tor, or TOR_EXE). What the services may hear near home is judged by check-heard.mjs.
import { execFileSync, spawn } from 'node:child_process'; import { mkdtempSync, rmSync, writeFileSync, cpSync, existsSync } from 'node:fs'; import { homedir, tmpdir } from 'node:os'; import { join } from 'node:path';
import { byTor } from './tor.mjs'; import { hidden } from './app/src/place.mjs'; import { createMaps } from './app/src/mapsource.mjs'; import { apart } from './app/src/nav.mjs';
const PORT = 9251, dir = mkdtempSync(join(tmpdir(), 'g2-tor-')), wait = (ms) => new Promise((r) => setTimeout(r, ms)); let bad = 0, tor;
const say = (ok, what) => { if (!ok) bad++; console.log(ok ? 'good ' : 'BAD  ', what); };
if (process.env.TOR_DATA && existsSync(process.env.TOR_DATA)) for (const f of ['cached-certs', 'cached-microdesc-consensus', 'cached-microdescs', 'cached-microdescs.new']) try { cpSync(join(process.env.TOR_DATA, f), join(dir, f)); } catch {}
writeFileSync(join(dir, 'torrc'), `SocksPort 127.0.0.1:${PORT} IsolateSOCKSAuth\nClientOnly 1\nExitPolicy reject *:*\nDataDirectory ${dir.replaceAll('\\', '/')}\nLog notice stdout\n`);
const start = () => new Promise((ok, no) => { tor = spawn(process.env.TOR_EXE ?? join(homedir(), '.g2-hub', 'tor', 'tor.exe'), ['-f', join(dir, 'torrc')], { windowsHide: true }); const t = setTimeout(() => no(new Error('Tor did not start')), 60_000); tor.stdout.on('data', (b) => { if (/Bootstrapped 100%/.test(b)) { clearTimeout(t); ok(); } }); });
const HOME = { name: 'Home', lat: 41.9077, lon: -87.6766 }, shop = { lat: 41.9064, lon: -87.7010 }, asked = [], times = {};
// Every connection this program itself has, looked up in Windows while it works.
const others = new Set(); let looks = 0; const look = () => { try { const t = execFileSync('netstat', ['-ano'], { encoding: 'utf8', windowsHide: true }); looks++; for (const l of t.split('\n')) { const [kind, , to, , pid] = l.trim().split(/\s+/); if (kind === 'TCP' && +pid === process.pid && !/^(0\.0\.0\.0|\[::\]):0$/.test(to)) others.add(to); } } catch {} };
try {
  let s = Date.now(); await start(); console.log(`Tor ready after ${Date.now() - s} ms`);
  const raw = byTor({ port: PORT }), get = (u, o) => { asked.push(`${u} ${o?.body ?? ''}`); return raw(u, o); }, watch = setInterval(look, 700);
  const maps = createMaps({ fetch: get, houses: false, patience: 4 }), time = async (n, f) => { const t = Date.now(), r = await f(); times[n] = Date.now() - t; return r; };
  const corner = await time('choosing the corner, once', () => hidden({ maps, get, random: (n) => 11 % n }).choose(HOME)), p = hidden({ maps, get, places: () => [corner] });
  const walk = await time('walk from the door', () => p.route({ from: HOME, to: shop, by: 'walk' })), drive = await time('drive from the door', () => p.route({ from: HOME, to: shop, by: 'drive' })), again = await time('new way on the road', () => p.route({ from: shop, to: { lat: 41.8827, lon: -87.6233 }, by: 'drive' }));
  const found = await time('search', () => p.find({ text: 'Myopic Books', lat: HOME.lat, lon: HOME.lon })), land = await time('street map', () => p.around({ ...HOME, by: 'walk' })), trips = await time('trains', () => p.transit({ from: HOME, to: { lat: 41.8827, lon: -87.6233 } }).catch((e) => ({ why: e.message })));
  clearInterval(watch); look();
  say(!walk.rough && !drive.rough && apart([HOME.lat, HOME.lon], walk.line[0]) < 60 && again.metres > 0, `ways: walk ${walk.metres} m, drive ${drive.metres} m, new way ${again.metres} m`); say(found.length > 0 && land.streets.length > 50 && !land.part, `search ${found.length}, map ${land.streets.length} streets`); console.log(Array.isArray(trips) ? `good  trains ${trips.length}` : `NOT TESTED trains: ${trips.why}`);
  for (const [n, ms] of Object.entries(times)) console.log(`      ${n}: ${(ms / 1000).toFixed(1)} s`);
  say(!asked.some((q) => /41\.907[67]|87\.676[56]/.test(decodeURIComponent(q))), `${asked.length} questions, none with the place of home in it`);
  say(looks > 3 && [...others].every((a) => a === `127.0.0.1:${PORT}`), `this program was only ever connected to Tor (${looks} looks: ${[...others].join(', ')})`);
  // Tor dies in the middle, then comes back.
  tor.kill(); await wait(500); others.clear(); const watch2 = setInterval(look, 300); s = Date.now(); const why = await p.route({ from: shop, to: { lat: 41.8900, lon: -87.6300 }, by: 'drive' }).then(() => '', (e) => e.message); await wait(700); clearInterval(watch2);
  say(why && [...others].every((a) => a === `127.0.0.1:${PORT}`), `Tor stopped: "${why}" after ${Date.now() - s - 700} ms, and nothing went another way`);
  await start(); let back = false; for (let i = 0; i < 5 && !back; i++) back = await p.route({ from: shop, to: { lat: 41.8900, lon: -87.6300 }, by: 'drive' }).then((r) => r.metres > 0, () => wait(1500)); say(back, 'Tor back: works again by itself');
  for (const [u, n] of [['http://photon.komoot.io/api?q=x', 'an unlocked address'], ['https://photon.komoot.io:8443/', 'another door']]) say(await raw(u).then(() => false, () => true), `${n} is refused`); raw.stop();
} catch (e) { say(false, e.stack); } finally { tor?.kill(); await wait(500); try { rmSync(dir, { recursive: true, force: true }); } catch {} }
console.log(bad ? `${bad} BAD` : 'ALL GOOD'); process.exit(bad ? 1 : 0);
