// "Hey Alt" for real: spoken words go through this computer's own listener into the app, on simulated glasses.
// node check-voice.mjs   (about a minute and a half)
// The voices are Windows' own. The real microphone is never heard: its sound is swapped for these phrases. No AI, nothing saved.
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAsk } from './ask.mjs';
import { createEars } from './hear.mjs';
import { createLive } from './live.mjs';
import { createRelay } from './relay.mjs';
import { createTalk } from './talking.mjs';
import { createWake } from './wake.mjs';
const here = import.meta.dirname, PORT = 3473, SCREENS = 5187, SIM = 9896, token = 'check-only-'.padEnd(64, '0'), home = mkdtempSync(join(tmpdir(), 'g2-voice-')), all = [], wait = (ms) => new Promise((r) => setTimeout(r, ms)), sim = `http://127.0.0.1:${SIM}/api`;
const until = async (test, ms) => { const from = Date.now(); while (Date.now() - from < ms) { if (await Promise.resolve().then(test).catch(() => false)) return ((Date.now() - from) / 1000).toFixed(1); await wait(50); } return ''; };
let good = true; const report = (what, ok, more = '') => { good &&= !!ok; console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${more}`); };
const run = (command, cwd) => { const c = spawn(command, { cwd, shell: true, windowsHide: true, stdio: 'ignore', env: { ...process.env, G2_HUB_HOME: home } }); all.push(c); return c; };
const PHRASES = { none: 'Stop listening. Take me to the zoo.', zoo: 'Hey Alt, take me to the zoo.', start: 'Hey Alt, start listening.', class: 'Today we talk about how cells make energy. Stop listening to that noise. Stop listening.', stop: 'Hey Alt, stop listening.', name: 'Hey Alt.', bare: 'Stop listening.', nosave: "Hey Alt, close listening, don't save.", home: 'Hey Alt, go home.', notes: 'Hey Alt, show my notes about photosynthesis.', browse: 'Hey Alt, browse for the museum opening hours.', deepseek: 'Hey Alt, use DeepSeek.', 'deepseek-paid': 'Hey Alt, use paid DeepSeek.', muse: 'Hey Alt, switch to Muse.', prime: 'Hey Alt, ask what is a prime number.' };
let queue = Buffer.alloc(0), opened = 0, talked = 0; const phrase = {}, kept = [];
// Exactly as much sound as the microphone gave, but ours.
const swap = (pcm) => { const out = Buffer.alloc(pcm.length); queue.copy(out, 0, 0, Math.min(queue.length, out.length)); queue = queue.subarray(out.length); return out; };
const ears = createEars({ dir: join(homedir(), '.g2-hub', 'speech') }), said = [], makeEar = (on) => { const e = ears.makeEar({ ...on, onFinal: (t) => { said.push(t); on.onFinal(t); } }); return { send: (pcm) => e.send(swap(pcm)), finish: () => e.finish() }; };
const agent = () => ({ warm: async () => {}, free: () => true, rest() {}, ask: async () => 'none', close: async () => {} }), store = Object.fromEntries(['keep', 'publish', 'finish', 'forget'].map((k) => [k, () => kept.push(k)]));
const live = createLive({ makeEar, answerer: agent(), noter: agent(), demo: () => ({}), store: { labels: () => [], ...store } }), talk = createTalk({ makeEar: (on) => { talked++; return makeEar(on); } }), wake = createWake({ makeEar: (on) => { opened++; return makeEar(on); } });
const asked = [], browse = createAsk({ id: 'browse', name: 'Browse', open: async () => { throw new Error('not here'); }, hermes: { warm: async () => asked.push('woken'), rest() {}, close: async () => {}, ask: async (q) => { asked.push(/Latest words: (.*)/.exec(q)[1]); return 'KIND: answer\nTITLE: M\nTEXT: Nine to five.\nMORE: none\nSOURCE: https://m.example/\nPICTURE: none'; } } });
const minds = createAsk({ models: ['deepseek', 'deepseek-paid', 'muse'].map((id) => ({ id, name: id, about: '', extra: id === 'muse', hermes: { warm: async () => {}, rest() {}, close: async () => {}, ask: async (q) => { asked.push(`${id}: ${q.slice(-40).replace(/\n/g, ' ')}`); return 'KIND: answer\nTITLE: P\nTEXT: Only 1 and itself divide it.\nMORE: none\nSOURCE: none\nPICTURE: none'; } } })) });
const looked = [], one = { id: 'n1', group: 'Biology', title: 'Photosynthesis', day: '2026-12-28', time: '10:00' }, shelf = { ready: () => true, list: async () => ({ notes: [one] }), find: async (t) => { looked.push(t); return { notes: /photo/i.test(t) ? [one] : [] }; }, read: async () => ({ ...one, text: '# Photosynthesis\n\nPlants turn light into sugar.' }) };
let dropped = 0; const drop = talk.cancel; talk.cancel = (x) => { dropped++; return drop(x); };
const relay = createRelay({ shelf, browse, ask: minds, deviceId: 'laptop', deviceName: 'Laptop', token, cwd: home, terminalUrl: 'http://127.0.0.1:9', agents: [], live, talk, wake, maps: { find: async () => [] } }), now = () => live.view().live ?? {};
const say = async (name) => { queue = Buffer.concat([queue, phrase[name]]); await until(() => !queue.length, 30_000); };
// The app tells its own console which page an order led to.
const went = async (page) => (await (await fetch(`${sim}/console`)).json()).entries.some((e) => e.message.includes(`order: ${page}`));
const send = (action) => fetch(`${sim}/input`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action }) }), tap = () => send('click'), press = async (action) => { await send(action); await wait(1100); };
const shot = async (name) => writeFileSync(join(here, 'shots', `${name}.png`), Buffer.from(await (await fetch(`${sim}/screenshot/glasses`)).arrayBuffer()));
try {
  mkdirSync(join(here, 'shots'), { recursive: true }); writeFileSync(join(home, 'phrases.json'), JSON.stringify(PHRASES));
  writeFileSync(join(home, 'speak.ps1'), `param($d); Add-Type -AssemblyName System.Speech; $f = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(16000, 'Sixteen', 'Mono'); $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; (Get-Content "$d\\phrases.json" | ConvertFrom-Json).PSObject.Properties | ForEach-Object { $s.SetOutputToWaveFile("$d\\$($_.Name).wav", $f); $s.Speak($_.Value) }; $s.Dispose()`);
  spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(home, 'speak.ps1'), home], { windowsHide: true });
  for (const name of Object.keys(PHRASES)) { const wav = readFileSync(join(home, `${name}.wav`)); phrase[name] = wav.subarray(wav.indexOf('data') + 8); }
  ears.warm(); await new Promise((r) => relay.server.listen(PORT, '127.0.0.1', r)); writeFileSync(join(home, 'devices.json'), JSON.stringify([{ id: 'laptop', name: 'Laptop', url: `http://127.0.0.1:${PORT}`, token }]));
  run(`npx vite --port ${SCREENS} --bypass-lock`, join(here, 'app')); await until(async () => (await fetch(`http://127.0.0.1:${SCREENS}/setup.json`)).ok, 20_000);
  run(`evenhub-simulator --automation-port ${SIM} "http://127.0.0.1:${SCREENS}/?hey&browse"`, here); await until(async () => (await fetch(`${sim}/screenshot/glasses`)).ok, 30_000);
  report('It waits for its name by itself', await until(() => opened === 1 && ears.using(), 15_000)); await wait(2500); await shot('voice-1-home');
  await say('none'); await wait(3500); report('Without the name nothing happens', !await went('') && !now().on);
  await say('zoo'); let t = await until(() => went('places'), 8000); report('"Hey Alt, take me to the zoo"', t, ` ${t} s after the last word`); await wait(600); await shot('voice-2-zoo');
  await say('home'); report('"Hey Alt, go home"', await until(() => went('home'), 8000)); await wait(500); await shot('voice-3-home');
  await say('notes'); t = await until(() => looked.length, 8000); await wait(1500); report('"Hey Alt, show my notes about photosynthesis" opens that note', t && /photosynthesis/i.test(looked[0]), ` ${t} s: ${looked[0]}`); await shot('voice-8-note'); await say('home'); await wait(2500);
  await say('browse'); t = await until(() => asked.some((x) => /museum/i.test(x)), 8000); await wait(1500); report('"Hey Alt, browse for the museum opening hours" goes to the AI that browses', t && asked[0] === 'woken', ` ${t} s: ${asked.join(', ')}`); await shot('voice-3-browse'); await say('home'); await wait(3500);
  for (const id of ['deepseek-paid', 'muse', 'deepseek']) { await say(id); await wait(3000); asked.length = 0; await say('prime'); t = await until(() => asked.some((x) => /prime/i.test(x)), 9000); await wait(1200); report(`"${PHRASES[id]}", then a question goes to it`, t && asked.at(-1).startsWith(`${id}: `), ` ${asked.join(' | ') || `heard: ${said.slice(-3).join(' / ')}`}`); await shot(`voice-3-${id}`); await say('home'); await wait(3000); }
  // Maps borrows the microphone from the waiting, and you change your mind: the waiting must come back.
  const was = opened; for (const a of ['down', 'down', 'down', 'click', 'click']) await press(a); const spoke = talked > 0; await press('double_click'); await press('double_click'); report('Maps can borrow the microphone, and it waits for its name again after', spoke && await until(() => opened > was, 8000)); await wait(1500);
  await say('start'); t = await until(() => now().on, 8000); report('"Hey Alt, start listening"', t, ` ${t} s`); await wait(2500);
  await say('class'); await wait(7500); report('In a talk, "stop listening" without the name is only a sentence', now().on && now().lines.some((l) => /stop/i.test(l.text)), ` (${now().lines?.length} lines)`);
  await say('stop'); t = await until(() => now().order, 5000); await wait(900); await shot('voice-4-stopping'); await tap(); await wait(6500); report('"Stop listening", then one tap: it goes on', t && now().on); await shot('voice-5-cancelled');
  const n = now().order?.n; await say('name'); t = await until(() => now().hears !== null, 4000); await wait(500); await shot('voice-6-woken'); await tap(); await wait(1000); const off = now().hears === null; await say('bare'); await wait(7500); report('Woken by accident, one tap closes it', t && off && now().on && now().order?.n === n);
  kept.length = 0; const before = opened; await say('nosave'); t = await until(() => !now().on, 12_000); await wait(1000); report('"Hey Alt, close listening, don\'t save"', t && kept.at(-1) === 'forget', ` stopped ${t} s after the last word, ${kept.at(-1) === 'forget' ? 'note thrown away' : `last: ${kept.at(-1)}`}`); await shot('voice-7-stopped');
  report('No order ended up in the talk', !now().lines.some((l) => /\balt\b|kalt|save/i.test(l.text)));
  report('Then it waits for its name again', await until(() => opened > before, 8000)); await wait(1500); await say('start'); report('And hears it', await until(() => now().on, 8000));
  const { entries } = await (await fetch(`${sim}/console`)).json(), late = entries.filter((e) => e.level === 'error' && dropped && /409 .*\/api\/talk\/audio/.test(e.message)).slice(0, dropped), bad = entries.filter((e) => e.level === 'error' && !late.includes(e)); if (late.length) console.log(`(one piece of sound was still on its way when the spoken search in Maps was closed; the app leaves it out)`);
  report('No errors on the screen', !bad.length, bad.map((e) => ` ${e.message.slice(0, 200)}`).join(' |'));
} catch (e) { report(e.stack, false); } finally {
  for (const c of all) spawnSync('taskkill', ['/pid', String(c.pid), '/T', '/F'], { windowsHide: true }); ears.close(); await wait(500); rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
}
console.log(good ? 'ALL GOOD' : 'NOT GOOD'); process.exit(good ? 0 : 1);
