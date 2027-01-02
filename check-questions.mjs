// Does Listen answer every kind of question? A made-up class is read out line by line (no sound, no notes, nothing saved) and a real AI
// answers: node check-questions.mjs [deepseek|muse] [effort] [fast]. Only the free ones of OpenCode, so it uses nothing of a plan. Two minutes.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createLive } from './live.mjs';
import { createOpenCode } from './opencode.mjs';

const here = dirname(fileURLToPath(import.meta.url)), which = process.argv[2] === 'muse' ? 'muse' : 'deepseek', effort = process.argv[3] ?? (which === 'muse' ? 'high' : 'max');
const model = { muse: 'opencode/muse-ember-1.1-free', deepseek: 'opencode/deepseek-v4.1-flash-free' }[which], fast = process.argv.includes('fast'), EVERY = fast ? 1200 : 2700;
// [what is said, what an answer to it must hold, the kind of question]. Without the second: no question.
const CLASS = [
  ['Good morning everyone, please find a seat so that we can begin.'], ['Today is a mix of everything, to get ready for the exam.'], ['The homework on page forty is due this Friday at noon.'],
  ['What is entropy?', /disorder|energy|arrangement|microstate|random/i, 'three words'], ['We will come back to that idea many times this term.'],
  ['What year did the Berlin Wall fall? And who was the president of the United States then?', [/1989/, /Bush/], 'two at once'], ['That period changed Europe more than people expected.'], ['Let us go on with some electronics from last week.'],
  ['Explain how a transistor works.', /gate|switch|amplif|base/i, 'explain'], ['You will find millions of them in every phone.'],
  ['Give me an example of a prime number larger than one hundred.', /\b(1[0-9]{2}|[2-9]\d\d|\d{4,})\b/, 'give an example'], ['Good, those matter for keeping messages secret.'],
  ['Ice floats on water, as all of you have seen in a glass.'], ['And why is that?', /dens/i, 'about the sentence before'], ['Fish in a lake are quite happy about it in winter.'],
  ['Solve two x plus six equals twenty.', /\b7\b|seven/i, 'a sum'], ['I wonder how many moons Mars has.', /\b2\b|two|Phobos/i, 'I wonder'], ['Can you all see the screen in the back?', null, 'trap'],
  ['Now please tell me, what is the derivative'], ['of sine x?', /cos/i, 'broken in two'], ['It is one of the first ones you learn by heart.'],
  ['Is a tomato a fruit?', /fruit|berry/i, 'yes or no'], ['Botanists and cooks like to argue about that one.'],
  ['How many ATP does glycolysis make?', /\b2\b|two|\b4\b/i, 'a number'], ['And how many ATP does the Krebs cycle make?', /Krebs|citric|per turn|per glucose/i, 'nearly the same again'], ['The rest comes out of the last step, in the membrane.'],
  ['Do you think social media is good for teenagers?', /social media|teen/i, 'an opinion'], ['There are strong feelings about it on both sides.'],
  ['When was the homework due again?', /Friday/i, 'said earlier'], ['Shall we open a window for a moment?', null, 'trap'],
  ['Compare TCP and UDP.', /TCP.*(reliab|connection|order)/is, 'compare'], ['Both of them run below the web pages you read.'],
  ['Draw the graph of y equals x squared.', /parabola|U-shape|U shape|vertex/i, 'draw'], ['How do you say good morning in Spanish?', /Buenos/i, 'translate'],
  ['Who can tell me what the capital of Australia is?', /Canberra/i, 'a quiz'], ['Describe the water cycle step by step.', /evapor/i, 'describe'], ['That was a lot, well done, we stop here for today.'], ['Is everybody still awake back there?', null, 'trap'], ['Okay?', null, 'trap'], ['See you all on Monday and have a good weekend.'],
];
const dir = mkdtempSync(join(tmpdir(), 'g2-questions-')); mkdirSync(join(dir, 'room'), { recursive: true });
const ai = createOpenCode({ dir, model, effort, conversations: 4, prompt: readFileSync(join(here, 'prompts', 'answer.md'), 'utf8'), log: (t) => console.log(`  ${t}`) });
const idle = { warm: async () => {}, free: () => true, rest() {}, ask: async () => null, close: async () => {} };
let on; const live = createLive({ makeEar: (x) => { on = x; return { send() {}, finish: async () => {} }; }, answerer: ai, noter: idle, noteMs: 1e9, log: (t) => console.log(`  ${t}`) });
const wait = (ms) => new Promise((r) => setTimeout(r, ms)), cards = new Map();
const look = setInterval(() => { for (const c of live.view().live?.cards ?? []) { const was = cards.get(c.n); cards.set(c.n, { ...c, at: was?.at ?? Date.now(), ready: was?.ready ?? (c.done ? Date.now() : 0) }); } }, 100);
await ai.warm(); live.start({ client: 'check' }); await wait(500);
const asked = [];
for (const [text, want, kind] of CLASS) { on.onFinal(text); if (kind) asked.push({ text, want, kind, at: Date.now() }); await wait(EVERY); }
for (let i = 0; i < 60 && live.view().live.thinking; i++) await wait(500);
const due = () => [...cards.values()].filter((c) => c.drawing).length; for (let i = 0, was = -1; i < 9 && live.drawing; i++) { const n = due(); if (i > 3 && n === was) break; was = n; await wait(5000); } // the last drawings
await wait(200); clearInterval(look); const svgs = Object.fromEntries([...cards.keys()].map((n) => [n, live.drawing?.(n)]).filter(([, v]) => v)); live.stop({ keep: false }); await live.close(); rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
const all = [...cards.values()], answers = all.filter((c) => c.kind === 'answer'); let right = 0, of = 0; const took = [], used = new Map();
for (const q of asked.filter((x) => x.want)) for (const want of [q.want].flat()) {
  of++; const next = asked.find((x) => x.at > q.at && x.want && String(x.want) === String(q.want))?.at ?? Infinity, hit = answers.find((c) => (used.get(c.n) ?? q) === q && c.at >= q.at && c.at < Math.min(next, q.at + 60_000) && want.test(`${c.title} ${c.text} ${c.more}`));
  if (hit) { used.set(hit.n, q); right++; took.push(hit.at - q.at); } console.log(`${hit ? 'yes ' : 'MISSED'} ${q.kind}: ${q.text}${hit ? ` -> ${((hit.at - q.at) / 1000).toFixed(1)} s "${hit.title}"${hit.drawing ? ' + drawing' : ''}` : ''}`);
}
took.sort((a, b) => a - b); const useless = answers.filter((c) => /screen|window|awake|okay/i.test(c.title)).length, letters = Math.round(answers.reduce((n, c) => n + c.text.length + c.more.length, 0) / answers.length);
console.log(`\n${which} (${effort}${fast ? ', fast' : ''}): ${right} of ${of} answered, first words after ${(took[took.length >> 1] / 1000).toFixed(1)} s in the middle and ${(took.at(-1) / 1000).toFixed(1)} s at worst; ${answers.length} answers, ${all.length - answers.length} word cards, ${all.filter((c) => c.drawing).length} drawings, ${useless} useless, ${letters} letters each. Problem shown: ${live.view().live?.problem || 'none'}`);
mkdirSync(join(here, 'shots'), { recursive: true }); writeFileSync(join(here, 'shots', `questions-${which}-${effort}${fast ? '-fast' : ''}.json`), JSON.stringify(all.map((c) => ({ ...c, svg: svgs[c.n] })), null, 1));
process.exit(0);
