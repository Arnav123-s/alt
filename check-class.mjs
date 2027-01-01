// The real thing, end to end: a messy recorded class (made-up voices) goes in at real speed, exactly as the
// glasses would send it. Real listener, real Hermes agents, throwaway folders. Uses a little of your Go plan.
// node check-class.mjs [seconds] [kroko] [folder with another room.wav and truth.json] [more settings, as JSON]
import { fork, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { hermesCommand, tidyUp } from './hermes.mjs';

const [limit = '999', listener = 'nemotron', folder = '', extra = '{}'] = process.argv.slice(2), here = import.meta.dirname, PORT = 3461, token = 'check-only-'.padEnd(64, '0');
const from = folder || join(here, 'docs/history/tests/messy-class'), wav = readFileSync(join(from, 'room.wav')), pcm = wav.subarray(wav.indexOf('data') + 8);
const truth = JSON.parse(readFileSync(join(from, 'truth.json'), 'utf8')).filter((t) => t.end < Number(limit));
const home = mkdtempSync(join(tmpdir(), 'g2-class-')), vault = join(home, 'vault'), wait = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync(vault); mkdirSync(join(home, 'work'));
writeFileSync(join(home, 'config.json'), JSON.stringify({ deviceId: 'laptop', deviceName: 'Laptop', port: PORT, token, cwd: join(home, 'work'), terminalUrl: 'http://127.0.0.1:9', vault, listener, speech: join(homedir(), '.g2-hub', 'speech'), ...JSON.parse(extra) }));
const relay = fork(join(here, 'relay.mjs'), [], { env: { ...process.env, G2_HUB_HOME: home }, stdio: 'inherit' });
const call = async (path, body) => { const r = await fetch(`http://127.0.0.1:${PORT}${path}`, { method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${token}` }, body: Buffer.isBuffer(body) ? body : body && JSON.stringify(body) }); const j = await r.json(); if (!r.ok) throw new Error(j.error); return j; };
const words = (t) => t.toLowerCase().replace(/a t p/g, 'atp').replace(/[^a-z0-9' ]/g, ' ').split(/\s+/).filter((w) => w && !['um', 'uh', 'okay', 'so'].includes(w));
function wrong(r, h) { let d = Array.from({ length: h.length + 1 }, (_, i) => i); r.forEach((a, i) => { let p = d[0]; d[0] = i + 1; h.forEach((b, j) => { const was = d[j + 1]; d[j + 1] = Math.min(was + 1, d[j] + 1, p + (a !== b)); p = was; }); }); return d.at(-1); }
let ok = true;
const say = (good, text) => { ok &&= good; console.log(`${good ? 'PASS' : 'FAIL'}  ${text}`); };
try {
  for (let i = 0; ; i++) { try { await call('/api/live'); break; } catch (e) { if (i > 60) throw e; await wait(250); } }
  const to = { deviceId: 'laptop', client: 'check' };
  await call('/api/live/start', to);
  let woke = 0;
  const began = Date.now(), seen = new Map(), lines = new Map(), problems = new Set(), delays = [];
  let v, slowest = 0;
  const at = () => (Date.now() - began) / 1000, look = (x) => {
    v = x.live;
    if (/start in a moment/.test(v.problem)) woke = at(); // not a fault: the lens says that the agent is still waking up
    else if (v.problem) problems.add(`${v.problem} (${at().toFixed(0)} s)`);
    for (const l of v.lines) if (!lines.has(l.n)) lines.set(l.n, l.text); else lines.set(l.n, l.text);
    for (const c of v.cards) { const s = seen.get(c.n) ?? { first: at() }; seen.set(c.n, { ...s, ...c, ...(c.done && !s.full && { full: at() }) }); }
    const now = words(`${v.lines.slice(-2).map((l) => l.text).join(' ')} ${v.partial}`);
    for (const [i, t] of truth.entries()) if (!delays[i] && t.end <= at() && at() < t.end + 5 && now.slice(-6).includes(words(t.text).at(-1))) delays[i] = at() - t.end;
  };
  for (let i = 0; i * 0.2 < Math.min(pcm.length / 32000, Number(limit)); i++) {
    await wait(Math.max(0, began + i * 200 - Date.now()));
    const t = Date.now();
    look(await call(`/api/live/audio?deviceId=laptop&client=check&seq=${i}&missed=0`, pcm.subarray(i * 6400, (i + 1) * 6400)));
    slowest = Math.max(slowest, Date.now() - t);
  }
  const quiet = Date.now(); while (Date.now() - quiet < 4000) { look(await call('/api/live')); await wait(200); }
  await call('/api/live/stop', to);
  const stopped = Date.now(); while ((look(await call('/api/live')), v.finishing)) await wait(300);
  console.log(`\nHeard:\n${[...lines.values()].map((l) => `  ${l}`).join('\n')}\n\nCards:`);
  const asked = (c) => { const w = new Set(words(c.title).filter((x) => x.length > 3)); return truth.filter((t) => t.end < c.first && words(t.text).some((x) => w.has(x))).at(-1); };
  for (const c of seen.values()) { const q = asked(c); console.log(`  ${c.first.toFixed(1)} s, full ${(c.full ?? 0).toFixed(1)} s${q ? ` (${(c.first - q.end).toFixed(1)} s after "${q.text.slice(0, 50)}")` : ''}  ${c.kind.toUpperCase()} ${c.title}: ${c.text}`); }
  console.log(`\nNote (label "${v.label}"):\n${v.note}\n`);
  const r = words(truth.map((t) => t.text).join(' ')), h = words([...lines.values()].join(' ')), pct = Math.round((100 * wrong(r, h)) / r.length), d = delays.filter(Boolean).sort((a, b) => a - b);
  say(pct <= 15, `${pct}% of ${r.length} words wrong`);
  say(d.length > 3 && d[d.length >> 1] < 1.5, `last word of a line on screen ${d[d.length >> 1]?.toFixed(2)} s after it was said (middle of ${d.length}), slowest reply to a piece of sound ${slowest} ms`);
  say(seen.size > 0, `${seen.size} cards`);
  say(woke < 45, `answers could start after ${woke ? `${woke.toFixed(0)} s` : 'less than 8 s'}`);
  say(!problems.size, `problems on the lens: ${[...problems].join('; ') || 'none'}`);
  say(v.note.length > 200, `note of ${v.note.length} letters, finished ${((Date.now() - stopped) / 1000).toFixed(1)} s after stop`);
  const files = readdirSync(vault, { recursive: true }).filter((f) => String(f).endsWith('.md'));
  say(files.length === 3, `saved in the pretend vault: ${files.join(', ')}`);
  say(!existsSync(join(home, 'live')) || !readdirSync(join(home, 'live')).length, 'no copy left behind on this computer');
} catch (e) { say(false, e.stack); } finally {
  const over = new Promise((r) => relay.on('exit', r)); relay.send('leave'); await Promise.race([over, wait(25_000)]);
  say(relay.exitCode === 0, 'everything it started was closed'); if (relay.exitCode === null) relay.kill();
  for (const who of ['answer', 'notes', 'g2ask', 'g2strong', 'g2browse']) spawnSync(hermesCommand(), tidyUp(who, home), { windowsHide: true, timeout: 60_000 }); // this room's name never comes back, so nobody else would clear it
  await wait(300); rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
}
process.exit(ok ? 0 : 1);
