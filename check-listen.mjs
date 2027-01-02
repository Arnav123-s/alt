// What reaches the glasses while people talk: the real listener's words of a made-up class (recorded once, check-listen.json) and a pretend AI
// that writes answers and word cards, over a link as slow as Bluetooth. Counts lines shown twice, late words and redraws.
// node check-listen.mjs   (about a minute; nothing of your plan is used, nothing is saved)
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAsk } from './ask.mjs';
import { createLive } from './live.mjs';
import { createRelay } from './relay.mjs';
import { quarters } from './see.mjs';
import { DRAWING } from './app/src/draw.mjs';
const here = import.meta.dirname, PORT = 3478, SCREENS = 5192, SIM = 9898, CDP = 9340, token = 'check-only-'.padEnd(64, '0'), home = mkdtempSync(join(tmpdir(), 'g2-listen-')), all = [], sim = `http://127.0.0.1:${SIM}/api`, wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (test, ms) => { const from = Date.now(); while (Date.now() - from < ms) { if (await Promise.resolve().then(test).catch(() => false)) return true; await wait(100); } return false; };
const script = JSON.parse(readFileSync(join(here, 'check-listen.json'), 'utf8')), heard = []; // heard: when each new last word was known
let n = 0, asks = 0, sketches = 0; const typed = [];
const LINES = 'DRAWING: <svg viewBox="0 0 560 280"><path d="M40 240H520M280 20V260" stroke="white" stroke-width="2"/><path d="M120 40Q280 440 440 40" stroke="white" stroke-width="3"/><text x="450" y="60" font-size="24" fill="white">y = x²</text></svg>';
const answerer = { warm: async () => {}, free: () => true, rest() {}, forget: async () => {}, close: async () => {}, async ask(q, o) {
  if (/drawing job/.test(q)) { sketches++; await wait(1500); return LINES; }
  if (o.pictures || /MARKER/.test(q)) { typed.push({ q, pictures: o.pictures ?? [] }); const said = 'KIND: answer\nTITLE: The long side x\nTEXT: x is 13 cm: the root of 5 squared plus 12 squared.\nMORE: 25 + 144 = 169\nSOURCE: none\nPICTURE: none'; o.onText(said); return said; }
  if (asks++ % 2) return 'none';
  const i = ++n, said = `KIND: answer\nTITLE: ${['Where do plants store sugar?', 'Which gradient drives synthase?', 'When does glycolysis finish?', 'What carries electrons?'][i % 4]}\nTEXT: Answer ${i} starts here. ${'It goes on for a while with words that mean nothing much. '.repeat(3)}\nMORE: ${'And this is the longer part, which needs a swipe. '.repeat(5)}\nSOURCE: none\nPICTURE: a U shape\nKIND: cue\nTITLE: ${['Chloroplast', 'Gradient', 'Pyruvate', 'Carrier'][i % 4]}\nTEXT: What word number ${i} means, in one short sentence.\nMORE: none\nSOURCE: none`;
  for (let c = 40; c < said.length; c += 40) { await wait(100); o.onText(said.slice(0, c)); }
  return said;
} };
const quiet = { warm: async () => {}, free: () => true, ask: async () => 'none', forget: async () => {}, rest() {}, close: async () => {} };
const live = createLive({ demo: () => ({}), answerer, noter: quiet, store: { labels: () => [], keep() {}, publish() {}, forget() {}, finish() {} }, makeEar: (on) => {
  on.onProblem(''); const from = Date.now(); let i = 0;
  const t = setInterval(() => { while (i < script.length && script[i][0] <= Date.now() - from) { const [, kind, text] = script[i++]; kind === 'final' ? on.onFinal(text) : on.onPartial(text); const w = text.split(/\s+/).filter(Boolean).slice(-2).join(' '); if (w && heard.at(-1)?.w !== w) heard.push({ at: Date.now(), w }); } }, 20);
  return { send() {}, async finish() { clearInterval(t); } };
} });
const ask = createAsk({ models: [{ id: 'deepseek', name: 'DeepSeek', about: 'Free', hermes: answerer }] });
const relay = createRelay({ deviceId: 'laptop', deviceName: 'Laptop', token, cwd: home, terminalUrl: 'http://127.0.0.1:9', agents: [], live, ask });
let good = true; const report = (what, ok, more = '') => { good &&= !!ok; console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${more}`); };
const run = (command, cwd, env) => { const c = spawn(command, { cwd, shell: true, windowsHide: true, stdio: 'ignore', env: { ...process.env, G2_HUB_HOME: home, ...env } }); all.push(c); };
const press = async (action) => { await fetch(`${sim}/input`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action }) }); await wait(900); };
const shot = async (name) => writeFileSync(join(here, 'shots', `${name}.png`), Buffer.from(await (await fetch(`${sim}/screenshot/glasses`)).arrayBuffer()));
async function inside(code) {
  const page = (await (await fetch(`http://127.0.0.1:${CDP}/json`)).json()).find((x) => x.type === 'page' && x.url.includes(String(SCREENS))), ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((r, no) => { ws.onopen = r; ws.onerror = no; });
  const got = await new Promise((r) => { ws.onmessage = (m) => r(JSON.parse(m.data).result?.result?.value); ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: code, returnByValue: true, awaitPromise: true } })); }); ws.close(); return got;
}
try {
  mkdirSync(join(here, 'shots'), { recursive: true });
  await new Promise((r) => relay.server.listen(PORT, '127.0.0.1', r)); writeFileSync(join(home, 'devices.json'), JSON.stringify([{ id: 'laptop', name: 'Laptop', url: `http://127.0.0.1:${PORT}`, token }]));
  run(`npx vite --port ${SCREENS} --bypass-lock`, join(here, 'app')); await until(async () => (await fetch(`http://127.0.0.1:${SCREENS}/setup.json`)).ok, 20_000);
  run(`evenhub-simulator --automation-port ${SIM} http://127.0.0.1:${SCREENS}/?bluetooth`, here, { WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${CDP}` }); await until(async () => (await fetch(`${sim}/screenshot/glasses`)).ok, 30_000); await wait(3000);
  await press('click'); if (!await until(() => live.view().live?.on && live.view().live.hearing, 10_000)) throw new Error('Listen did not start');
  const from = Date.now(); await until(() => live.view().live.cards.some((c) => c.kind === 'cue'), 30_000); await wait(1200); await shot('listen-1-cue'); await wait(Math.max(0, from + 46_000 - Date.now())); await shot('listen-2-later');
  const took = []; for (const way of ['down', 'up', 'up']) { const at = Date.now(); await press(way); took.push((await inside('window.g2writes')).find((w) => w[0] >= at && w[2] === 'answer')?.[0] - at); await shot(`listen-3-${took.length}-${way}`); } report('A swipe shows the next part at once', took.every((x) => x < 400), `: ${took.join(', ')} ms`);
  const writes = (await inside('window.g2writes')).filter((w) => w[0] > from + 1000), row = {}; let twice = 0, twiceMs = 0, since = 0;
  const rows = () => `${row.before ?? ''}\n${row.newest ?? ''}\n${row.subtitles ?? ''}`.split('\n').map((x) => x.trim()).filter(Boolean), late = heard.filter((h) => h.at > from + 1500).map(({ at, w }) => { const hit = writes.find((x) => x[0] >= at && ['before', 'newest', 'subtitles'].includes(x[2]) && x[3].replace(/\s+/g, ' ').includes(w)); return hit ? hit[0] - at : null; });
  for (const [at, , name, content] of writes) { if (since) { twiceMs += at - since; since = 0; } if (Array.isArray(content)) for (const [k, t] of content) row[k] = t; else row[name] = content; const r = rows(); if (r.some((x, i) => i && (x === r[i - 1]))) { twice++; since = at; } }
  const got = late.filter((x) => x !== null).sort((a, b) => a - b), at = (p) => got[Math.min(got.length - 1, Math.floor(got.length * p))];
  report('No line is ever shown twice', !twice, `: ${twice} times in 45 s, ${twice ? Math.round(twiceMs / twice) : 0} ms each`);
  report('Words reach the glasses in time', at(0.5) < 600 && at(0.95) < 1000, `: ${at(0.5)} ms in the middle, ${at(0.95)} ms at worst but one in twenty, ${at(1)} ms at worst, of ${got.length} new words; ${late.length - got.length} went by too fast to show`);
  // "Connecting..." becoming the talk is a new page and should be; from the first words on nothing may redraw.
  const first = writes.find((w) => w[2] === 'subtitles' && w[3].trim())?.[0] ?? 0; for (let i = writes.length - 1; i >= 0; i--) if (writes[i][0] < first && writes[i][1] === 'rebuildPageContainer') writes.splice(i, 1);
  report('The page is not drawn again while people talk', first && !writes.some((w) => w[1] === 'rebuildPageContainer'), `: ${writes.filter((w) => w[1] === 'rebuildPageContainer').map((w) => `after ${((w[0] - from) / 1000).toFixed(1)} s (${w[3].map(([k, t]) => `${k}=${t.trim().slice(0, 18)}`).join(', ')})`).join('; ') || 'never'}, ${writes.length} writes in all`);
  report('Drawings were made while people talked', sketches > 0 && live.view().live.cards.some((c) => c.drawing), `: ${sketches}`);
  // Swiped to, the drawing fills the lens; the talk goes on behind it.
  // Judged by the picture on the lens: lines in all four quarters below the title, where a page of words has its subtitle box and gaps.
  let drawn = [], opened = false; for (let i = 0; i < 9 && !opened; i++) { const at = Date.now(); await press('down'); opened = await until(async () => new Set((await inside('window.g2writes')).filter((w) => w[0] > at && w[1] === 'updateImageRawData').map((w) => w[2])).size === 4, 2500); } await wait(600); drawn = quarters(Buffer.from(await (await fetch(`${sim}/screenshot/glasses`)).arrayBuffer()), DRAWING); await shot('listen-4-drawing'); report('Swipe on: the drawing, in all its four parts', opened && drawn.every((x) => x > 80), `: ${drawn.join(', ')} bright points`);
  await press('up'); await press('up'); await shot('listen-5-back');
  // The phone: a picture with a question, in the middle of the talk.
  const box = await inside(`[document.getElementById('ask').hidden, document.getElementById('message').placeholder, document.getElementById('pictures').hidden].join()`); report('The phone page has a box for questions and pictures', box === 'false,Type a question,false', `: ${box}`);
  const added = await inside(`(async () => { const c = Object.assign(document.createElement('canvas'), { width: 3000, height: 2000 }), p = c.getContext('2d'); p.fillStyle = '#fff'; p.fillRect(0, 0, 3000, 2000); p.lineWidth = 20; p.strokeRect(300, 300, 2400, 1400); p.fillStyle = '#000'; p.font = '200px sans-serif'; p.fillText('x = ?', 1000, 1000); const f = new File([await new Promise((r) => c.toBlob(r, 'image/png'))], 'photo.png', { type: 'image/png' }), d = new DataTransfer(); d.items.add(f); const i = document.getElementById('file'); i.files = d.files; i.dispatchEvent(new Event('change')); await new Promise((r) => setTimeout(r, 1500)); const m = document.querySelector('#chosen img'); return m ? m.naturalWidth + 'x' + m.naturalHeight : document.getElementById('told').textContent; })()`); report('A photo is made small before it leaves the phone', added === '1280x853', `: ${added}`);
  { const page = (await (await fetch(`http://127.0.0.1:${CDP}/json`)).json()).find((x) => x.type === 'page' && x.url.includes(String(SCREENS))), ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((r) => { ws.onopen = r; }); const got = await new Promise((r) => { ws.onmessage = (m) => r(JSON.parse(m.data).result?.data); ws.send(JSON.stringify({ id: 1, method: 'Page.captureScreenshot', params: { format: 'png' } })); }); ws.close(); if (got) writeFileSync(join(here, 'shots', 'listen-6-phone.png'), Buffer.from(got, 'base64')); }
  const sent = Date.now(); await inside(`document.getElementById('message').value = 'MARKER How long is x?'; document.getElementById('ask').requestSubmit()`);
  await until(() => typed.length, 8000); report('The question and its picture reach the AI together', typed.length === 1 && /How long is x/.test(typed[0].q) && typed[0].pictures.length === 1 && typed[0].pictures[0].type === 'image/jpeg', `: ${typed.length}, ${Math.round((typed[0]?.pictures[0]?.data.length ?? 0) / 1024)} KB, after ${Date.now() - sent} ms`);
  const shown = await until(async () => (await inside('window.g2writes')).some((w) => w[0] > sent && JSON.stringify(w[3]).includes('x is 13 cm')), 8000); await wait(800); await shot('listen-7-typed'); report('Its answer is on the lens', shown); report('The picture is gone from the page after sending', await inside(`document.querySelectorAll('#chosen img').length`) === 0);
  // The same in Ask, once the talk is over.
  await live.stop({}); await wait(1500); await press('double_click'); await press('up', 6); await press('down'); await press('down'); await press('click'); await wait(1200); await shot('listen-8-ask');
  const inAsk = await inside(`(async () => { if (document.getElementById('pictures').hidden) return 'no button'; const c = Object.assign(document.createElement('canvas'), { width: 400, height: 300 }); const f = new File([await new Promise((r) => c.toBlob(r, 'image/png'))], 'b.png', { type: 'image/png' }), d = new DataTransfer(); d.items.add(f); const i = document.getElementById('file'); i.files = d.files; i.dispatchEvent(new Event('change')); await new Promise((r) => setTimeout(r, 800)); document.getElementById('ask').requestSubmit(); return 'sent'; })()`);
  await until(() => typed.length === 2, 8000); await wait(1500); await shot('listen-9-ask-answer'); report('Ask takes a picture as well, even without words', inAsk === 'sent' && typed.length === 2 && typed[1].pictures.length === 1 && /What is on this picture/.test(typed[1].q) && ask.state().reply.includes('13 cm'), `: ${inAsk}, ${typed.length - 1}`);
  const { entries } = await (await fetch(`${sim}/console`)).json(), bad = entries.filter((e) => e.level === 'error' && !/Failed to load|ERR_|fetch/.test(e.message)); report('No errors on the screen', !bad.length, bad.map((e) => ` ${e.message.slice(0, 200)}`).join(' |'));
} catch (e) { report(e.stack, false); } finally {
  for (const c of all) spawnSync('taskkill', ['/pid', String(c.pid), '/T', '/F'], { windowsHide: true }); await wait(300); rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
}
console.log(good ? 'ALL GOOD' : 'NOT GOOD'); process.exit(good ? 0 : 1);
