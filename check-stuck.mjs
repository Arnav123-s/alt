// The evening of 2026-12-30 again, on the pretend glasses: a listener that wakes slowly, an AI that hangs, looks that get lost, the
// phone starting the page again, a talk nobody hears, and a note that takes long. node check-stuck.mjs   (about a minute and a half)
// node check-stuck.mjs link: words that get lost on the way to the glasses, writes and a microphone that hang, a dead spot, a second
// computer that is off, and the program on the computer starting again in the middle of a talk (a minute and a half). Only one half: link ask, link listen.
// A pretend computer and pretend AIs: nothing of your plan is used, nothing is saved.
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAsk } from './ask.mjs';
import { createLive } from './live.mjs';
import { createRelay } from './relay.mjs';
import { createTalk } from './talking.mjs';
import { lit } from './see.mjs';
const here = import.meta.dirname, PORT = 3477, SCREENS = 5191, SIM = 9897, CDP = 9339, token = 'check-only-'.padEnd(64, '0'), home = mkdtempSync(join(tmpdir(), 'g2-stuck-')), all = [], sim = `http://127.0.0.1:${SIM}/api`, wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (test, ms) => { const from = Date.now(); while (Date.now() - from < ms) { if (await Promise.resolve().then(test).catch(() => false)) return ((Date.now() - from) / 1000).toFixed(1); await wait(100); } return ''; };
let hang = false, slowWords = 0, note = null, broken = 0; const asked = [];
const mind = { warm: async () => {}, rest() {}, busy: () => false, forget: async () => {}, close: async () => {}, ask(q, o) { asked.push(q); return new Promise((yes, no) => { o.signal?.addEventListener('abort', () => no(new Error('Not needed any more.'))); if (!hang) setTimeout(() => { const t = `KIND: answer\nTITLE: T\nTEXT: Answer number ${asked.length}.\nMORE: none\nSOURCE: none`; o.onText(t); yes(t); }, 300); }); } };
const quiet = () => ({ warm: async () => {}, free: () => true, ask: async () => 'none', close: async () => {} });
let heardS = 0, talkOf = null; const LINK = process.argv[2] === 'link', newLive = () => createLive({ makeEar: (on) => { on.onProblem(''); return { send(pcm) { heardS += pcm.length / 32_000; }, async finish() {} }; }, answerer: quiet(), noter: { ...quiet(), ask: () => new Promise((r) => { note = () => r('label: Test\n# Test\n\nA note that is long enough.'); }) }, demo: () => ({}), store: { labels: () => [], keep() {}, publish() {}, forget() {}, finish() {} } });
talkOf = newLive(); const live = new Proxy({}, { get: (_, k) => talkOf[k] }); // the program on the computer can be a new one
const ask = createAsk({ models: [{ id: 'muse', name: 'Muse', about: 'Quick', hermes: mind }] });
const talk = createTalk({ connectMs: 25_000, makeEar: (on) => { if (slowWords) setTimeout(() => on.onProblem(''), slowWords); else on.onProblem(''); return { send() { on.onPartial('How far does the ball go?'); }, async finish() {} }; } });
const relay = createRelay({ deviceId: 'laptop', deviceName: 'Laptop', token, cwd: home, terminalUrl: 'http://127.0.0.1:9', agents: [], ask, talk, live });
// Lost looks: the computer does not answer those questions for a moment.
const answer = relay.server.listeners('request')[0]; let lose = () => false; relay.server.removeAllListeners('request'); relay.server.on('request', (q, r) => (lose(q.url) ? (broken++, q.socket.destroy()) : answer(q, r)));
let good = true; const began = Date.now(), report = (what, ok, more = '') => { good &&= !!ok; console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${more}   [${Math.round((Date.now() - began) / 1000)} s]`); };
const run = (command, cwd, env) => { const c = spawn(command, { cwd, shell: true, windowsHide: true, stdio: 'ignore', env: { ...process.env, G2_HUB_HOME: home, ...env } }); all.push(c); };
const press = async (action, n = 1) => { for (let i = 0; i < n; i++) { await fetch(`${sim}/input`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action }) }); await wait(900); } };
const shot = async (name) => writeFileSync(join(here, 'shots', `${name}.png`), Buffer.from(await (await fetch(`${sim}/screenshot/glasses`)).arrayBuffer()));
// What the phone page says it shows: the same words as the lens.
async function inside(code) {
  const page = (await (await fetch(`http://127.0.0.1:${CDP}/json`)).json()).find((x) => x.type === 'page' && x.url.includes(String(SCREENS))), ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((r, no) => { ws.onopen = r; ws.onerror = no; });
  const got = await new Promise((r) => { ws.onmessage = (m) => r(JSON.parse(m.data).result?.result?.value); ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: code } })); }); ws.close(); return got ?? '';
}
const lens = () => inside("document.getElementById('where').textContent + ' | ' + document.getElementById('text').textContent"), says = (re) => until(async () => re.test(await lens()), 15_000), send = async () => { await says(/tap to send/i); await wait(900); await press('click'); }, again = async () => { await inside('setTimeout(() => location.reload(), 50); 1'); await wait(1500); };
try {
  mkdirSync(join(here, 'shots'), { recursive: true });
  await new Promise((r) => relay.server.listen(PORT, '127.0.0.1', r)); writeFileSync(join(home, 'devices.json'), JSON.stringify([{ id: 'laptop', name: 'Laptop', url: `http://127.0.0.1:${PORT}`, token }, ...(LINK ? [{ id: 'hp', name: 'HP', url: 'http://10.255.255.1:9', token }] : [])]));
  run(`npx vite --port ${SCREENS} --bypass-lock`, join(here, 'app')); await until(async () => (await fetch(`http://127.0.0.1:${SCREENS}/setup.json`)).ok, 20_000);
  run(`evenhub-simulator --automation-port ${SIM} http://127.0.0.1:${SCREENS}/`, here, { WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${CDP}` }); await until(async () => (await fetch(`${sim}/screenshot/glasses`)).ok, 30_000); await wait(3000);
  if (LINK) {
    const png = async () => Buffer.from(await (await fetch(`${sim}/screenshot/glasses`)).arrayBuffer()), dots = async () => lit(await png(), 0, 576), set = (x) => inside(`Object.assign(g2break, ${JSON.stringify(x)}); 'ok'`), question = async () => { await press('click'); };
    const half = process.argv[3], listen = async () => {
      // Listen, while the microphone does not start at first.
      await set({ mic: true }); await press('click'); await wait(1500); await set({ mic: false }); const none = heardS, from = await until(() => heardS > none + 0.5, 25_000); report('A microphone that hangs is started again by itself', from, `, ${from} s after it worked again`);
      // A dead spot of six seconds.
      await wait(1000); const b = heardS; await wait(3000); const usual = (heardS - b) / 3, was = heardS, at = Date.now(); lose = (u) => u.startsWith('/api/live'); await wait(6000); lose = () => false; await wait(5000); const part = (heardS - was) / ((Date.now() - at) / 1000) / usual, gaps = live.view().live.lines.filter((l) => /gap/.test(l.text)); report('A dead spot of 6 seconds costs no words', part > 0.85 && !gaps.length, `, ${Math.round(part * 100)}% of the sound arrived (${usual.toFixed(2)} s of sound a second before it), ${gaps.length} gaps`);
      // The program on the computer starts again.
      const old = talkOf, then = heardS; talkOf = newLive(); const on = await until(() => live.view().live?.on && heardS > then + 0.5, 15_000); await wait(1500); report('The program starts again in the middle of a talk: Listen goes on by itself', on, `, ${on} s`); await shot('link-again'); old.close().catch(() => {});
      // But a talk you stop yourself stays stopped.
      await press('click'); await press('down'); await press('click'); await wait(4000); note?.(); report('A talk you stopped stays stopped', !live.view().live.on);
    };
    if (half === 'listen') { await listen(); throw 'done'; }
    // The other computer is off and says nothing at all. The one in use must be asked every second all the same.
    await press('down', 2); await press('click'); await question(); await send(); await until(() => ask.thread().length === 1, 10_000); await wait(1500);
    let looks = 0, drops = 1; hang = true; await question(); lose = (u) => (u === '/api/state' && looks++, u === '/api/send' && drops-- > 0); await send(); const came = await until(() => ask.state().status === 'busy', 9000); report('The line drops while a question is sent: it still arrives', came, `, ${came} s`); looks = 0; await wait(5000); report('A second computer that is off does not slow down the first', looks >= 4, `, ${looks} looks in 5 s`); lose = () => false;
    // The answer comes while words get lost on the way to the glasses, and nothing changes after that.
    await press('click'); await until(() => ask.state().status === 'done', 4000); hang = false; await wait(3500);
    for (const how of ['lost', 'hang']) {
      await question(); await until(async () => /tap to send/i.test(await lens()), 9000); await press('click'); await until(() => ask.state().status === 'done', 5000); await wait(2500); const n = ask.thread().length, before = await dots();
      await question(); await until(async () => /tap to send/i.test(await lens()), 9000); await set({ [how]: true }); await press('click'); await until(() => ask.thread().length === n + 1, 6000); await wait(1200); const during = await dots(); await set({ [how]: false }); await wait(how === 'lost' ? 5000 : 7000); const after = await dots(); await shot(`link-${how}`);
      report(how === 'lost' ? 'Words that got lost are sent again by themselves' : 'A write that hangs does not freeze the lens', Math.abs(after - before) < 260 && after !== during, `, ${before} dots normally, ${during} meanwhile, ${after} afterwards`);
    }
    if (half !== 'ask') { await press('double_click'); await press('up', 2); await listen(); }
    throw 'done';
  }
  // The listener needs 14 seconds. The phone used to give up after 12 and throw your words away.
  slowWords = 14_000; await press('down', 2); await press('click'); await says(/tap to talk/i); await press('click'); await wait(1500); const atTap = await lens(); await press('click'); // done speaking long before it is awake
  const words = await until(() => ask.thread().length === 1, 30_000); report('Ask: the listener wakes slowly, and your words still arrive', Number(words) > 5, `, ${words} s after the tap${words ? '' : `; on the lens at the tap: ${atTap}; now: ${await lens()}`}`); slowWords = 0;
  // Two looks get lost in a row.
  await wait(1200); let n = 0; lose = (u) => u === '/api/state' && n++ < 2; const seen = []; for (let i = 0; i < 25; i++) { seen.push(await lens()); await wait(200); } lose = () => false; report('Two lost looks: the chat stays on the lens', broken >= 2 && seen.every((x) => /Answer number 1/.test(x) && !/is off/.test(x)), `, ${broken} lost`);
  // The phone starts the page again.
  await again(); const back = await until(async () => /Answer number 1/.test(await lens()), 10_000); await shot('stuck-1-again'); report('The page starts again in Ask: back in the same chat', back, `, ${back} s`);
  // An AI that never answers.
  hang = true; await press('click'); await send(); await until(() => ask.state().status === 'busy', 8000); await wait(3500); await shot('stuck-2-busy'); await press('click'); const stopped = await until(() => ask.state().status === 'done', 4000); await wait(1200); await shot('stuck-3-stopped');
  report('An AI that hangs: one tap stops it', stopped && /Stopped/.test(await lens())); hang = false; await press('click'); await send(); report('... and the next question gets its answer', await until(() => ask.thread().length === 2, 10_000));
  // Listen: the page starts again while the computer does not answer at first.
  await press('double_click'); await press('up', 2); await press('click'); report('Listening', await until(() => live.view().live?.on && live.view().live.hearing, 10_000)); const id = live.view().live.id; live.view().live; await wait(1000);
  lose = (u) => u.startsWith('/api/live'); await again(); await wait(4500); lose = () => false; const heard = await until(async () => { const l = live.view().live; return l.on && l.hearing; }, 20_000); await wait(1200); const at = await lens(); await shot('stuck-4-listen');
  report('The page starts again and the first tries fail: Listen is heard again by itself', heard && live.view().live.id === id, `, ${heard} s after the line came back`); report('... and it is on the lens', /Answers show up|Listen/.test(at), `: ${at.replace(/\s+/g, ' ').slice(0, 60)}`);
  // Stop, and start a new talk while the note of the first is still being written.
  live.help({ text: 'plants need light to grow well' }); await wait(100); live.view(); const first = live.view().live.id; await press('click'); await press('down'); await press('click'); await wait(1500); await press('click'); const second = await until(() => live.view().live.on && live.view().live.id !== first, 8000); report('A new talk starts right after the last one', second); note?.();
  const { entries } = await (await fetch(`${sim}/console`)).json(), bad = entries.filter((e) => e.level === 'error' && !/Failed to load|ERR_|fetch/.test(e.message)); report('No errors on the screen', !bad.length, bad.map((e) => ` ${e.message.slice(0, 200)}`).join(' |'));
} catch (e) { if (e !== 'done') report(e.stack, false); } finally {
  for (const c of all) spawnSync('taskkill', ['/pid', String(c.pid), '/T', '/F'], { windowsHide: true }); await wait(300); rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
}
console.log(good ? 'ALL GOOD' : 'NOT GOOD'); process.exit(good ? 0 : 1);
