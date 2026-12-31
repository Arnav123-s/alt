// Ask and Ask strong on the pretend glasses, from the first tap to Delete: a question by voice, a stronger answer, its drawing,
// Save and Delete. node check-ask.mjs   (about a minute). A pretend AI and a pretend vault: nothing of your plan is used.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAsk } from './ask.mjs';
import { createLive } from './live.mjs';
import { createPlan } from './plan.mjs';
import { createMemory, createStore } from './store.mjs';
import { createRelay } from './relay.mjs';
import { createTalk } from './talking.mjs';
import { createShelf } from './shelf.mjs';
import { quarters } from './see.mjs';
import { DRAWING } from './app/src/draw.mjs';
import { SKETCH } from './app/src/scenes.mjs';
const here = import.meta.dirname, PORT = 3473, SCREENS = 5187, SIM = 9896, token = 'check-only-'.padEnd(64, '0'), home = mkdtempSync(join(tmpdir(), 'g2-ask-')), vault = join(home, 'vault'), all = [], wait = (ms) => new Promise((r) => setTimeout(r, ms)), sim = `http://127.0.0.1:${SIM}/api`;
const until = async (test, ms) => { const from = Date.now(); while (Date.now() - from < ms) { if (await Promise.resolve().then(test).catch(() => false)) return true; await wait(100); } return false; };
mkdirSync(vault);
const asked = [], agent = (name, said) => ({ warm: async () => {}, rest() {}, busy: () => false, forget: async () => {}, close: async () => {}, async ask(q, o) { asked.push([name, q]); await wait(1200); const text = `KIND: answer\nTITLE: T\nTEXT: ${said}\nMORE: none\nSOURCE: none\n${name === 'strong' ? `DRAWING: ${SKETCH}` : 'PICTURE: none'}`; o.onText(text); return text; } });
const store = createStore({ local: join(home, 'local'), vault }), memory = createMemory({ vault });
const plan = createPlan({ file: join(home, 'strong.json'), read: async () => { await wait(3000); return JSON.stringify({ windows: [{ label: 'Weekly', used_percent: 7 }] }); } });
const ask = createAsk({ models: [{ id: 'muse', name: 'Muse', about: 'Quick, for everyday', hermes: agent('muse', 'About 30 metres.') }, { id: 'deepseek', name: 'DeepSeek', about: 'Thinks longer', hermes: agent('deepseek', 'On the moon about 214 metres.') }, { id: 'kimi', name: 'Kimi', about: 'The strongest, and it draws', hermes: agent('strong', 'It is 35.3 metres.'), plan }], usage: plan, store, memory });
const talk = createTalk({ makeEar: (on) => { on.onProblem(''); return { send() { on.onPartial('How far does the ball go?'); }, async finish() {} }; } });
const idle = () => ({ warm: async () => {}, ask: async () => '', close: async () => {} }), live = createLive({ makeEar: idle, answerer: idle(), noter: idle(), demo: () => ({}), store: { labels: () => [] } });
const relay = createRelay({ deviceId: 'laptop', deviceName: 'Laptop', token, cwd: home, terminalUrl: 'http://127.0.0.1:9', agents: [], ask, talk, live, shelf: createShelf({ vault }) });
let good = true; const report = (what, ok, more = '') => { good &&= !!ok; console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${more}`); };
const run = (command, cwd) => { const c = spawn(command, { cwd, shell: true, windowsHide: true, stdio: 'ignore', env: { ...process.env, G2_HUB_HOME: home } }); all.push(c); };
const press = async (action, n = 1) => { for (let i = 0; i < n; i++) { await fetch(`${sim}/input`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action }) }); await wait(1000); } };
const picture = async () => Buffer.from(await (await fetch(`${sim}/screenshot/glasses`)).arrayBuffer()), shot = async (name) => writeFileSync(join(here, 'shots', `${name}.png`), await picture());
// How many points glow in each of the four pictures a drawing is made of.
const lit = async () => quarters(await picture(), DRAWING);
const drawn = async (ms) => { let n; const ok = await until(async () => { n = await lit(); return n.every((k) => k > 80); }, ms); return [ok, `, lit points ${n}`]; };
const pages = () => (existsSync(join(vault, 'Asks')) ? readdirSync(join(vault, 'Asks')).filter((f) => f.endsWith('.md')) : []);
try {
  mkdirSync(join(here, 'shots'), { recursive: true });
  await new Promise((r) => relay.server.listen(PORT, '127.0.0.1', r)); writeFileSync(join(home, 'devices.json'), JSON.stringify([{ id: 'laptop', name: 'Laptop', url: `http://127.0.0.1:${PORT}`, token }]));
  run(`npx vite --port ${SCREENS} --bypass-lock`, join(here, 'app')); await until(async () => (await fetch(`http://127.0.0.1:${SCREENS}/setup.json`)).ok, 20_000);
  run(`evenhub-simulator --automation-port ${SIM} http://127.0.0.1:${SCREENS}/`, here); await until(async () => (await fetch(`${sim}/screenshot/glasses`)).ok, 30_000); await wait(4000);
  if (process.argv[2] === 'note') {
    // Asking about the note you have open (node check-ask.mjs note, about 40 seconds).
    mkdirSync(join(vault, 'Talks', 'Physics'), { recursive: true }); writeFileSync(join(vault, 'Talks', 'Physics', '2026-12-30 10-00 Physics.md'), `# Throwing a ball\n\n## Summary\nIt goes farthest at 45 degrees.\n\n${'- Air slows a light ball down more than a heavy one.\n'.repeat(12)}\nLabel: [[Physics]]\n`);
    await press('down', 4); await press('click'); await wait(800); await press('down'); await press('click'); await wait(800); await shot('note-1-open'); await press('down'); await shot('note-2-next');
    await press('click'); await wait(1200); await shot('note-3-speaking'); await press('click'); const ok = await until(() => ask.thread().length === 1, 12_000), q = asked.at(-1)?.[1] ?? ''; await wait(1500); await shot('note-4-answer');
    report('A question about the open note gets its answer, with the note along', ok && /NOTE "Throwing a ball" \(Physics/.test(q) && /45 degrees/.test(q), `, asked: "${ask.thread()[0]?.asked}"`);
    await press('click'); await press('click'); await wait(1500); await press('click'); report('Ask more: the same chat, the note still along', await until(() => ask.thread().length === 2, 12_000) && /NOTE "/.test(asked.at(-1)[1]) && /You answered/.test(asked.at(-1)[1])); await wait(1500);
    await press('double_click'); await shot('note-5-back'); await press('double_click', 2); await shot('note-6-home');
    const { entries } = await (await fetch(`${sim}/console`)).json(), bad = entries.filter((e) => e.level === 'error'); report('No errors on the screen', !bad.length, bad.map((e) => ` ${e.message.slice(0, 200)}`).join(' |')); throw 'done';
  }
  await press('down', 2); await press('click'); await shot('ask-0-empty'); await press('down'); await shot('ask-0-models'); await press('double_click'); await press('click'); await wait(1500); await press('click');
  report('Ask: a question by voice gets its answer', await until(() => ask.thread().length === 1, 12_000), `, asked: "${ask.thread()[0]?.asked}"`); await wait(1500);
  await press('click'); await shot('ask-1-list'); await press('down'); await press('click'); await shot('ask-2-asking');
  report('Stronger answer: the strongest AI gets the question and the first answer, in the same chat', await until(() => ask.thread().length === 2, 15_000) && /You answered: About 30 metres/.test(asked.find(([who]) => who === 'strong')[1]) && plan.view().used === 1); await wait(1500); await shot('ask-3-strong');
  await press('down'); const [ok, more] = await drawn(8000); await shot('ask-4-drawing'); report('Swipe down: all four parts of the drawing', ok, more);
  await press('click'); await press('double_click'); const [again, count] = await drawn(8000); report('The drawing is back after the list', again, count);
  await press('click'); await press('down', 2); await press('click'); await wait(400); await press('down'); await shot('ask-4-models'); await press('click'); await wait(1200); await press('click'); await press('click'); await wait(1500); await press('click');
  report('Another AI from the list goes on in the same chat, and knows what was said', await until(() => ask.thread().length === 3, 15_000) && asked.at(-1)[0] === 'deepseek' && /You answered: It is 35\.3/.test(asked.at(-1)[1]) && plan.view().used === 1, `, asked ${asked.at(-1)[0]}`); await wait(1500); await shot('ask-4-other');
  await press('click'); await press('down', 3); await press('click'); report('Save: one page with its drawing in the vault', await until(() => pages().length === 1, 6000) && readdirSync(join(vault, 'Asks', 'Drawings')).length === 1);
  await press('click'); await press('down', 4); await press('click'); await shot('ask-5-deleting'); await press('click'); await wait(5500); report('Delete, taken back with one tap', ask.thread().length === 3);
  await press('click'); await press('down', 4); await press('click'); report('Delete: gone after 5 seconds, the saved page stays', await until(() => ask.thread().length === 0, 9000) && pages().length === 1); await wait(800); await shot('ask-6-home');
  const { entries } = await (await fetch(`${sim}/console`)).json(), bad = entries.filter((e) => e.level === 'error'); report('No errors on the screen', !bad.length, bad.map((e) => ` ${e.message.slice(0, 200)}`).join(' |'));
} catch (e) { if (e !== 'done') report(e.stack, false); } finally {
  for (const c of all) spawnSync('taskkill', ['/pid', String(c.pid), '/T', '/F'], { windowsHide: true }); await wait(300); rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
}
console.log(good ? 'ALL GOOD' : 'NOT GOOD'); process.exit(good ? 0 : 1);
