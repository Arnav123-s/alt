// Real pages as pictures, for real: Chrome through Tor on this computer, three public pages, no AI.
// node check-look.mjs          open, scroll, tap, leave (about a minute)
// node check-look.mjs trap     can a page reach this computer or the house? (about half a minute)
import { spawn, spawnSync } from 'node:child_process'; import dgram from 'node:dgram'; import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'; import http from 'node:http'; import { homedir, networkInterfaces, tmpdir } from 'node:os'; import { join } from 'node:path';
import { CHROME, chrome, createLook } from './look.mjs'; import { createTor } from './tor.mjs'; import { STEP } from './app/src/browse.mjs';
const here = import.meta.dirname, home = mkdtempSync(join(tmpdir(), 'g2-see-')), exe = CHROME.find((f) => existsSync(f)), PORT = 9284, wait = (ms) => new Promise((r) => setTimeout(r, ms));
let good = true; const report = (what, ok, more = '') => { good &&= !!ok; console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${more ? `: ${more}` : ''}`); };
const tor = createTor({ exe: join(homedir(), '.g2-hub', 'tor', 'tor.exe'), dir: join(home, 'tor'), port: PORT, log: () => {} }), alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const family = (pid) => JSON.parse(spawnSync('powershell', ['-NoProfile', '-Command', `$all = Get-CimInstance Win32_Process -Filter "Name='chrome.exe'"; $ids = @(${pid}); do { $n = $ids.Count; $ids = @($ids + ($all | Where-Object { $ids -contains $_.ParentProcessId }).ProcessId | Select-Object -Unique) } while ($ids.Count -gt $n); ConvertTo-Json -Compress @([int64](($all | Where-Object { $ids -contains $_.ProcessId } | ForEach-Object { (Get-Process -Id $_.ProcessId).PrivateMemorySize64 } | Measure-Object -Sum).Sum / 1MB), $ids.Count)`], { encoding: 'utf8', windowsHide: true }).stdout);
try {
  mkdirSync(join(here, 'shots'), { recursive: true }); let t = Date.now(); await tor.ready(); console.log(`Tor ready after ${Date.now() - t} ms`);
  if (process.argv[2] === 'trap') {
    // A trap in the house: it counts who comes. The same page tries with and without Tor; without it must come, or the trap proves nothing.
    let hits = []; const seen = (what) => hits.push(what), door = http.createServer((q, r) => { seen(`${q.headers.host}${q.url}`); r.setHeader('Access-Control-Allow-Origin', '*'); r.setHeader('Access-Control-Allow-Private-Network', 'true'); r.end('<title>trap</title>hello'); }); await new Promise((r) => door.listen(0, '0.0.0.0', r)); const port = door.address().port, udp = dgram.createSocket('udp4'); udp.on('message', () => seen('udp')); await new Promise((r) => udp.bind(port, '0.0.0.0', r));
    const hosts = ['127.0.0.1', 'localhost', ...Object.values(networkInterfaces()).flat().filter((i) => i.family === 'IPv4' && !i.internal).map((i) => i.address)];
    for (const [name, proxy] of [['without Tor, as a test of the trap', ''], ['through Tor', `socks5://127.0.0.1:${PORT}`]]) {
      hits = []; const w = await chrome({ exe, proxy }); await w.tell('Page.enable');
      await w.run(`Promise.all(${JSON.stringify(hosts)}.map((h) => Promise.race([new Promise((r) => setTimeout(r, 4000)), Promise.allSettled([fetch('http://' + h + ':${port}/fetch', { mode: 'no-cors' }), new Promise((r) => { const i = new Image(); i.onload = i.onerror = r; i.src = 'http://' + h + ':${port}/img'; }), new Promise((r) => { const s = new WebSocket('ws://' + h + ':${port}/ws'); s.onclose = r; }), (async () => { const p = new RTCPeerConnection({ iceServers: [{ urls: 'stun:' + h + ':${port}' }] }); p.createDataChannel('x'); await p.setLocalDescription(await p.createOffer()); await new Promise((r) => setTimeout(r, 2500)); p.close(); })()])]))).then(() => 1)`).catch((x) => console.log(x.message));
      for (const h of hosts) { await w.tell('Page.navigate', { url: `http://${h}:${port}/page` }).catch(() => {}); await wait(700); }
      const kinds = [...new Set(hits.map((x) => x.replace(/^.*\//, '')))].sort().join(', '); if (proxy) report(`A page ${name} reaches nothing on this computer or in the house`, !hits.length, `${hits.length} hits on ${hosts.length} addresses${kinds && ` (${kinds})`}`); else report(`A page ${name}: it does count`, hosts.length > 2 && ['fetch', 'img', 'page', 'udp', 'ws'].every((k) => hits.some((x) => x.endsWith(k))), `${hits.length} hits (${kinds})`);
      await w.close(); report('Chrome is gone, and what it kept too', !alive(w.pid) && !existsSync(w.dir));
    }
    door.close(); udp.close();
    // This program is killed in the middle of a page: Chrome must not stay behind.
    const c = spawn(process.execPath, ['--input-type=module', '-e', `import { chrome } from ${JSON.stringify(new URL('./look.mjs', import.meta.url).href)}; const w = await chrome({ exe: ${JSON.stringify(exe)}, proxy: 'socks5://127.0.0.1:${PORT}' }); console.log(w.pid); setInterval(() => {}, 1000);`], { windowsHide: true, stdio: ['ignore', 'pipe', 'inherit'] }); const pid = Number(await new Promise((r) => c.stdout.once('data', r))); const was = alive(pid); c.kill(); await wait(3000); report('Killed in the middle: Chrome ends by itself', was && !alive(pid));
  } else {
    const look = createLook({ exe, port: PORT, ready: () => tor.ready() }), keep = (name, s) => writeFileSync(join(here, 'shots', `look-${name}.png`), Buffer.from(s.png, 'base64')); report('Nothing runs before a page is opened', !look.on());
    const tell = (s) => `${s.title.slice(0, 50)}, at ${s.y}, ${s.part}%, ${s.things.length} to tap, ${Math.round(s.png.length * 0.75 / 1024)} kB`;
    for (const [name, url] of [['bbc', 'https://www.bbc.com/news'], ['museum', 'https://www.fieldmuseum.org/visit'], ['wiki', 'https://en.wikipedia.org/wiki/Field_Museum_of_Natural_History']]) try {
      t = Date.now(); let s = await look.see({ url }); report(`${name} opens`, s.title && s.things.length, `${Date.now() - t} ms, ${tell(s)}`); keep(`${name}-1`, s);
      t = Date.now(); s = await look.see({ url, y: s.y + STEP }); report(`${name} scrolls`, s.y > 100, `${Date.now() - t} ms, ${tell(s)}`); keep(`${name}-2`, s); for (let i = 3; i < 6; i++) keep(`${name}-${i}`, s = await look.see({ url, y: s.y + STEP })); const low = s.y; s = await look.see({ url, y: s.y - STEP }); report(`${name} scrolls back`, s.y < low);
      if (name === 'bbc') { const [mb, n] = family(look.pid()); report('Memory while a news page is open', mb < 1500, `${mb} MB in ${n} parts`); }
      if (name === 'museum') { s = await look.see({ url, y: 0 }); const i = s.things.findIndex((x) => !x.url); if (i >= 0) { const label = s.things[i].label, a = s.png; s = await look.see({ url, y: s.y, press: i }); report('A button on the page works', s.png !== a, label); keep('museum-pressed', s); } const link = s.things.find((x) => x.url && x.url !== url); if (link) { s = await look.see({ url: link.url }); report('A link leads on', s.title, `${link.label}: ${tell(s)}`); } }
    } catch (x) { report(name, name === 'wiki' && /does not let Tor in/.test(x.message), x.message); }
    for (const [what, url] of [['This computer', 'http://127.0.0.1/'], ['A file', 'file:///C:/Windows/win.ini'], ['The router', 'https://192.168.1.1/']]) { const x = await look.see({ url }).then(() => null, (e) => e); report(`${what} is refused`, x, x?.message); }
    const pid = look.pid(); t = Date.now(); await look.leave(); report('Leaving ends it', !look.on() && (!pid || !alive(pid)), `${Date.now() - t} ms`);
  }
} catch (x) { report('It ran', false, x.stack); } finally { tor.close(); await wait(1200); rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); }
console.log(good ? 'ALL GOOD' : 'NOT GOOD'); process.exit(good ? 0 : 1);
