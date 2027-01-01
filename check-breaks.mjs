// Break it on purpose, with the real listener and the real agents: ask a question, then in the middle of a talk
// kill the answer agent, kill the listener and take the notes folder away. Throwaway folders. About 90 seconds.
import { fork, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { hermesCommand, tidyUp } from './hermes.mjs';

const here = import.meta.dirname, PORT = 3462, token = 'check-only-'.padEnd(64, '0'), wav = readFileSync(join(here, 'docs/history/tests/messy-class/room.wav')), pcm = wav.subarray(wav.indexOf('data') + 8);
const home = mkdtempSync(join(tmpdir(), 'g2-break-')), vault = join(home, 'vault'), away = join(home, 'away'), wait = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync(join(vault, 'Talks', 'Biology'), { recursive: true }); mkdirSync(join(home, 'work'));
writeFileSync(join(vault, 'Talks', 'Biology', '2026-12-01 10-00 Biology.md'), '# Biology\n- Professor Lindqvist said the osmosis quiz moved to room 214 on Thursday\n');
writeFileSync(join(home, 'config.json'), JSON.stringify({ deviceId: 'laptop', deviceName: 'Laptop', port: PORT, token, cwd: join(home, 'work'), terminalUrl: 'http://127.0.0.1:9', vault, speech: join(homedir(), '.g2-hub', 'speech') }));
let relay, ok = true;
const say = (good, text) => { ok &&= good; console.log(`${good ? 'PASS' : 'FAIL'}  ${text}`); };
const call = async (path, body) => { const r = await fetch(`http://127.0.0.1:${PORT}${path}`, { method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${token}` }, body: Buffer.isBuffer(body) ? body : body && JSON.stringify(body) }); const j = await r.json(); if (!r.ok) throw new Error(j.error); return j; };
const up = async () => { relay = fork(join(here, 'relay.mjs'), [], { env: { ...process.env, G2_HUB_HOME: home }, stdio: 'inherit' }); for (let i = 0; i < 60; i++) { try { return await call('/api/live'); } catch { await wait(250); } } };
const down = async () => { const over = new Promise((r) => relay.on('exit', r)); relay.send('leave'); await Promise.race([over, wait(25_000)]); say(relay.exitCode === 0, 'it closed cleanly'); };
// Only programs this very test started: children of its own relay.
const kill = (what) => { const r = spawnSync('pwsh', ['-NoProfile', '-Command', `$k=Get-CimInstance Win32_Process -Filter "ParentProcessId=${relay.pid}" | Where-Object { $_.CommandLine -match '${what}' }; $k | ForEach-Object { taskkill /pid $_.ProcessId /T /F | Out-Null }; @($k).Count`], { encoding: 'utf8', windowsHide: true }); return Number(r.stdout.trim()); };
try {
  await up();
  const to = { deviceId: 'laptop', client: 'check' }, at0 = Date.now();
  await call('/api/send', { deviceId: 'laptop', agent: 'ask', text: 'Which room is the osmosis quiz in?' });
  let a; do { await wait(200); a = (await call('/api/state')).agents.find((x) => x.id === 'ask'); } while (a.status === 'busy');
  say(/214/.test(a.reply), `Ask used the note, ${((Date.now() - at0) / 1000).toFixed(1)} s from cold: ${JSON.stringify(a.reply || a.error)}`);
  const at1 = Date.now(); let first = 0;
  await call('/api/send', { deviceId: 'laptop', agent: 'ask', text: 'And what is osmosis, in one sentence?' });
  do { await wait(100); a = (await call('/api/state')).agents.find((x) => x.id === 'ask'); if (a.reply && !first) first = Date.now() - at1; } while (a.status === 'busy');
  say(/water/i.test(a.reply), `Ask, already warm: first words ${(first / 1000).toFixed(1)} s, all ${((Date.now() - at1) / 1000).toFixed(1)} s`);
  await call('/api/live/start', to);
  const began = Date.now(), log = [], cards = new Map(); let v, last = '';
  const look = (x) => { v = x.live; if (v.problem !== last) { last = v.problem; log.push(`${((Date.now() - began) / 1000).toFixed(0)} s: ${last || '(clear)'}`); } for (const c of v.cards) if (!cards.has(c.n)) cards.set(c.n, (Date.now() - began) / 1000); };
  // At least 62 s, and until answers are back: a new start of the agent takes 15 to 30 s, longer on a full computer.
  for (let i = 0; i < 62 * 5 || (i < 110 * 5 && ![...cards.values()].some((t) => t > 22)); i++) {
    await wait(Math.max(0, began + i * 200 - Date.now()));
    if (i === 14 * 5) say(kill('-p answer.*acp') > 0, 'killed the answer agent at 14 s');
    if (i === 38 * 5) say(kill('hear-child') === 1, 'killed the listener at 38 s');
    if (i === 50 * 5) renameSync(vault, away);
    look(await call(`/api/live/audio?deviceId=laptop&client=check&seq=${i}&missed=0`, pcm.subarray((i % 310) * 6400, (i % 310 + 1) * 6400)));
  }
  await call('/api/live/stop', to); while ((look(await call('/api/live')), v.finishing)) await wait(300);
  const heardAfter = v.lines.map((l) => l.text).join(' '); // after the stop: a listener that came back late still has to catch up
  console.log(`   lens said: ${log.join(' | ')}\n   cards at: ${[...cards.values()].map((t) => t.toFixed(0)).join(', ')} s\n   last lines: ${heardAfter.slice(-260)}`);
  say([...cards.values()].some((t) => t > 22), 'answers came back after the agent was killed');
  say(/slide|better|oxygen|fermentation|lactic/i.test(heardAfter), 'hearing came back after the listener was killed');
  say(/Obsidian is not reachable/.test(v.problem), `without the folder the lens says: ${v.problem}`);
  say(readdirSync(join(home, 'live')).length === 1, 'the talk is kept on this computer');
  await down(); renameSync(away, vault); await up();
  const files = readdirSync(join(vault, 'Raw')); say(files.length === 1 && !readdirSync(join(home, 'live')).length, `once the folder is back, the next start saved it: ${files[0]}`);
  await down();
} catch (e) { say(false, e.stack); } finally {
  if (relay?.exitCode === null) spawnSync('taskkill', ['/pid', String(relay.pid), '/T', '/F'], { windowsHide: true });
  for (const who of ['answer', 'notes', 'g2ask', 'g2strong', 'g2browse']) spawnSync(hermesCommand(), tidyUp(who, home), { windowsHide: true, timeout: 60_000 }); // this room's name never comes back, so nobody else would clear it
  await wait(300); if (existsSync(home)) rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
}
console.log(ok ? 'ALL GOOD' : 'NOT GOOD'); process.exit(ok ? 0 : 1);
