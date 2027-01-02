// Our own hearing against Google's free live model, on the made-up class only (computer voices, never a real talk). Both hear it at the same moment, at the speed of real speech.
// node check-google-live.mjs [local]    two minutes; "local" sends nothing out
import { readFileSync, writeFileSync } from 'node:fs'; import { homedir } from 'node:os'; import { join } from 'node:path';
import { createEars } from './hear.mjs'; import { googleEar, readKey } from './google-live.mjs';
const from = join(import.meta.dirname, 'docs/history/tests/messy-class'), wav = readFileSync(join(from, 'room.wav')), pcm = wav.subarray(wav.indexOf('data') + 8), truth = JSON.parse(readFileSync(join(from, 'truth.json'), 'utf8')), local = process.argv[2] === 'local';
// "um" and "uh" do not count, "A T P" is one word, and so are numbers however written.
const NUM = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 }, words = (t) => t.toLowerCase().replaceAll('’', "'").replace(/\b(?:[a-z] ){1,}[a-z]\b/g, (s) => s.replaceAll(' ', '')).replaceAll('okay', 'ok').match(/[a-z0-9']+/g)?.filter((w) => !/^(um|uh|uhm|mm|hmm)$/.test(w)).map((w) => String(NUM[w] ?? w)) ?? [];
const wrong = (r, h) => { let d = Array.from({ length: h.length + 1 }, (_, i) => i); r.forEach((a, i) => { let p = d[0]; d[0] = i + 1; h.forEach((b, j) => { const was = d[j + 1]; d[j + 1] = Math.min(was + 1, d[j] + 1, p + (a !== b)); p = was; }); }); return d.at(-1); };
const key = readKey(); if (!local && !key) { console.log('No key yet: "Add Google key.cmd".'); process.exit(1); }
let t0 = 0; const listener = (name) => { const l = { name, finals: [], seen: [], partials: 0 }; const see = (t) => l.seen.push([(Date.now() - t0) / 1000, words(`${l.finals.slice(-3).join(' ')} ${t}`).slice(-14).join(' ')]);
  l.onPartial = (t) => { t = typeof t === 'string' ? t : t?.text ?? ''; l.partials++; see(t); }; l.onFinal = (t) => { l.finals.push(typeof t === 'string' ? t : t.text); see(''); }; l.onProblem = (e) => { l.problem = e; }; return l; };
const ears = createEars({ dir: join(homedir(), '.g2-hub', 'speech'), behindS: 1e6 }), list = [];
{ const l = listener('ours, Nemotron on this computer'); l.ear = ears.makeEar(l); list.push(l); }
if (!local) for (const n of ['Google, first line', 'Google, second line']) { const l = listener(n); try { l.ear = await googleEar({ key, ...l }); list.push(l); } catch (e) { console.log(`${n}: ${e.message}`); } }
{ const warm = ears.makeEar({ onPartial() {}, onFinal() {}, onProblem() {} }); warm.send(Buffer.alloc(32_000)); await warm.finish(60_000); } // the model is in memory before the clock starts
t0 = Date.now(); for (let i = 0, n = 0; i < pcm.length; i += 3_200, n++) { const wait = t0 + n * 100 - Date.now(); if (wait > 0) await new Promise((r) => setTimeout(r, wait)); for (const l of list) l.ear.send(pcm.subarray(i, i + 3_200)); }
list[0].ear.send(Buffer.alloc(48_000)); await Promise.all(list.map((l, i) => (i ? l.ear.finish() : l.ear.finish(30_000))));
const all = words(truth.map((t) => t.text).join(' '));
for (const l of list) {
  const text = l.finals.join(' '), got = words(text), late = [];
  // From the end of a sentence to its last two words on the screen.
  for (const t of truth) { const end = words(t.text).slice(-2).join(' '), at = l.seen.find(([s, w]) => s > t.end - 0.6 && w.endsWith(end)); if (at) late.push(at[0] - t.end); } late.sort((a, b) => a - b);
  console.log(`\n== ${l.name}${l.problem ? ` (problem: ${l.problem})` : ''}\n${(100 * wrong(all, got) / all.length).toFixed(1)}% of ${all.length} words wrong (${wrong(all, got)}), ${got.length} words heard, ${l.partials} early texts, ${l.finals.length} finished lines\nlast words of a sentence on screen: usual ${late[late.length >> 1]?.toFixed(2)} s after it, slowest ${late.at(-1)?.toFixed(2)} s (${late.length} of ${truth.length} sentences)${l.ear.why ? `\nline closed: ${l.ear.why}` : ''}`);
  writeFileSync(join(process.env.TEMP, `g2-heard-${list.indexOf(l)}.txt`), l.finals.join('\n'));
}
ears.close(); process.exit(0);
