import test from 'node:test';
import assert from 'node:assert/strict';
import { asks, createLive, readCard, readCards, readNote, sameTitle, smallFix, whoSaid } from './live.mjs';
import { makeDemo } from './demo.mjs';

const until = async (f, ms = 2000) => { const end = Date.now() + ms; while (!f()) { if (Date.now() > end) assert.fail(`waited too long for ${f}`); await new Promise((r) => setTimeout(r, 5)); } };
const settle = (ms = 25) => new Promise((r) => setTimeout(r, ms));
const pcm = Buffer.alloc(3200), NOTE = 'label: Biology\n# Cells\n\n## Summary\nCells make energy.';
const card = (kind, title, text = 'Because.') => `KIND: ${kind}\nTITLE: ${title}\nTEXT: ${text}\nMORE: none\nSOURCE: none\nPICTURE: none`;
function rig(t, more = {}) {
  const x = { ears: [], asked: [], noted: [], log: [], busy: 0, room: more.room ?? 2, answer: more.answer ?? (() => 'none'), note: more.note ?? (() => NOTE) };
  const answerer = { warm: async () => {}, free: () => x.busy < x.room, rest() { x.rested = true; }, forget: async () => { x.forgot = [...(x.forgot ?? []), `answers, finishing: ${x.live.view().live.finishing}`]; }, close: async () => {}, async ask(text, o) { if (x.busy >= x.room) return null; x.busy++; x.asked.push(text); try { const said = await x.answer(text, o); o.onText?.(said); return said; } finally { x.busy--; } } };
  x.answerer = answerer;
  const noter = { warm() {}, rest() {}, forget: async () => { x.forgot = [...(x.forgot ?? []), `notes after ${x.noted.length}`]; }, close: async () => {}, async ask(text) { x.noted.push(text); return x.note(text); } };
  const store = Object.fromEntries(['keep', 'publish', 'finish', 'forget'].map((how) => [how, (s) => { if (x.broken) throw new Error('no folder'); x.log.push([how, s.note, s.lines.map((l) => l.text)]); }]));
  x.live = createLive({ makeEar: (on) => { const e = { on, got: [], send: (b) => e.got.push(b), finish: async () => { e.ended = true; e.last?.(); } }; x.ears.push(e); return e; }, answerer, noter, demo: makeDemo({ stepMs: 10 }), store: { ...store, labels: () => ['Maths'] }, tickMs: 5, keepMs: 5, noteMs: 1e6, retryMs: 5, ...more.live });
  t.after(() => x.live.close());
  x.now = () => x.live.view().live; x.say = (text) => x.ears[0].on.onFinal(text);
  x.begin = async (o) => { x.live.start({ client: 'a', ...o }); await settle(); };
  return x;
}

test('a card is read while it is still being written, and never before its form begins', () => {
  assert.equal(readCard('Let me search for that.'), null);
  assert.equal(readCard('none'), null);
  for (const k of ['KIND:', '**KIND:**', ' **KIND**:']) { const c = readCard(`Checking for the newest one.${k} answer\nTITLE: Newest\nTEXT: Node 26.`); assert.deepEqual([c?.kind, c?.title, c?.text], ['answer', 'Newest', 'Node 26.'], k); }
  const half = readCard('I will look.\nKIND: answer\nTITLE: Why green?\nTEXT: Chloro');
  assert.deepEqual([half.kind, half.title, half.text], ['answer', 'Why green?', 'Chloro']);
  assert.equal(readCard('KIND: answer\nTITLE: Why gre').titled, false);
  const whole = readCard('**KIND:** cue\n**TITLE:** ATP\n**TEXT:** Energy money of the cell.\nMORE: Line one.\nLine two.\nSOURCE: Biology 3 Oct\nPICTURE: none');
  assert.deepEqual([whole.kind, whole.title, whole.text, whole.more, whole.source], ['cue', 'ATP', 'Energy money of the cell.', 'Line one.\nLine two.', 'Biology 3 Oct']);
});
test('a talk that ends is cleared from both helpers, the notes after the last note, so the next talk cannot mix it in', async (t) => {
  const x = rig(t); await x.begin(); x.say('Today we talk about how cells make energy.'); assert.equal(x.forgot, undefined, 'never during the talk'); x.live.stop({}); await until(() => x.forgot?.length === 2);
  assert.deepEqual(x.forgot, ['answers, finishing: true', 'notes after 1']);
});
test('one reply can bring an answer and a word card: the answer first, and neither pushes the other away', async (t) => {
  const both = `${card('answer', 'Why are leaves green?')}\n\n${card('cue', 'Chlorophyll', 'The green stuff in leaves.')}`; let clock = 1e6;
  assert.deepEqual(readCards(both).map((c) => [c.kind, c.title, c.text]), [['answer', 'Why are leaves green?', 'Because.'], ['cue', 'Chlorophyll', 'The green stuff in leaves.']]); assert.equal(readCards('none').length, 0);
  let open; const x = rig(t, { live: { now: () => clock }, answer: async (q, o) => { o.onText(both.slice(0, both.indexOf('MORE'))); await new Promise((r) => { open = r; }); clock += 14_000; return both; } });
  await x.begin(); x.say('So why are leaves green, with all that chlorophyll?');
  await until(() => x.now().cards.length === 1); assert.equal(x.now().cards[0].kind, 'answer', 'the answer does not wait for the word');
  open(); await until(() => x.now().cards.length === 2); assert.deepEqual(x.now().cards.map((c) => [c.kind, c.done]), [['answer', true], ['cue', true]]);
  const y = rig(t, { answer: () => both }); await y.begin(); y.live.cues({ on: false }); y.say('So why are leaves green, with all that chlorophyll?'); await until(() => y.now().cards[0]?.done); assert.equal(y.now().cards.length, 1, 'word cards off');
});
test('it knows your own voice from others, tells both agents, and does not guess when unsure', async (t) => {
  assert.deepEqual([whoSaid({ you: 2000, them: 100 }), whoSaid({ you: 0, them: 900 }), whoSaid({ you: 900, them: 800 }), whoSaid({ you: 0, them: 0 })], ['me', 'other', '', '']);
  const x = rig(t); await x.begin(); const hear = (seq, you, them, text) => { x.live.audio({ client: 'a', seq, you, them }, pcm); x.say(text); };
  hear(0, 0, 1500, 'When will the report be ready?'); hear(1, 1200, 0, 'I will send it on Friday.'); hear(2, 0, 0, 'Good, thank you very much.');
  assert.deepEqual(x.now().lines.map((l) => l.who), ['other', 'me', '']); await until(() => x.asked.length > 0); assert.match(x.asked[0], /\[other\] When will the report be ready\?/);
  x.live.stop(); await until(() => x.noted.length > 0); assert.match(x.noted[0], /\[other\] When will[\s\S]*\[me\] I will send it on Friday\.[\s\S]*Good, thank you/); assert.doesNotMatch(x.noted[0], /\] Good, thank/);
});
test('a bad reply never replaces a good note', () => {
  const old = `# Cells\n${'- a point worth keeping\n'.repeat(10)}`;
  for (const bad of ['', 'I am sorry, I cannot.', '# Cells', '# Cells\n- only one line is left']) assert.equal(readNote(bad, old), null);
  assert.deepEqual(readNote('```md\nlabel: Biology\n# Cells\n\nEnergy comes from food.\n```', ''), { label: 'Biology', note: '# Cells\n\nEnergy comes from food.' });
});
test('repeats are spotted by their words, and a word fix may not rewrite', () => {
  assert.ok(sameTitle('Why do leaves look green?', 'Why leaves are green')); assert.ok(!sameTitle('Mitochondria', 'Chloroplast'));
  assert.ok(smallFix('the mighty condria makes a tp', 'The mitochondria makes ATP') === false, 'too different to trust');
  assert.ok(smallFix('the cell wall is ridged in plants', 'The cell wall is rigid in plants')); assert.ok(!smallFix('who can tell me why', 'The answer is chlorophyll'));
});
test('a question gets a card; small words wait; what was shown is told to the agent and not shown twice', async (t) => {
  const x = rig(t, { answer: (q) => (/green/.test(q.split('Latest words:')[1]) ? card('answer', 'Why are leaves green?') : 'none') });
  await x.begin();
  x.say('Okay.'); await settle(); assert.equal(x.asked.length, 0, 'one small word is not worth asking about');
  x.say('So why are leaves green?');
  await until(() => x.now().cards.length === 1);
  assert.match(x.asked[0], /Latest words: Okay\. So why are leaves green\?/);
  assert.deepEqual([x.now().cards[0].kind, x.now().cards[0].title, x.now().cards[0].done], ['answer', 'Why are leaves green?', true]);
  x.say('Right, leaves are green, everyone.'); await until(() => x.asked.length === 2); await settle();
  assert.match(x.asked[1], /Cards already shown: Why are leaves green\?/); assert.equal(x.now().cards.length, 1);
  x.live.help(); await until(() => x.now().cards.length === 2, 2000);
});
test('while both are busy the words wait together, and none are lost', async (t) => {
  let open; const gate = new Promise((r) => { open = r; });
  const x = rig(t, { answer: async () => { await gate; return 'none'; } });
  await x.begin();
  x.say('First thing that was said.'); x.say('What was the second thing?'); x.say('Third thing that was said.'); x.say('Fourth thing that was said.');
  await until(() => x.asked.length === 2); await settle(); assert.equal(x.asked.length, 2);
  assert.match(x.asked[1], /Being answered right now: First thing/);
  open(); await until(() => x.asked.length === 3); assert.match(x.asked[2], /Latest words: Third thing that was said\. Fourth thing/);
});
test('late cards are dropped, cues can be off, and a failing agent leaves subtitles working', async (t) => {
  let clock = 1e6, kind = 'cue';
  const x = rig(t, { live: { now: () => clock }, answer: () => { if (kind === 'fail') throw new Error('down'); clock += kind === 'late' ? 13_000 : 0; return card(kind === 'late' ? 'cue' : kind, `Title ${clock}`); } });
  await x.begin();
  kind = 'late'; x.say('Something about cell walls today.'); await until(() => x.asked.length === 1); await settle(); assert.equal(x.now().cards.length, 0);
  kind = 'cue'; x.live.cues({ on: false }); x.say('Something about cell walls again.'); await until(() => x.asked.length === 2); await settle(); assert.equal(x.now().cards.length, 0);
  x.live.cues({ on: true }); x.say('Something about membranes this time.'); await until(() => x.now().cards.length === 1);
  kind = 'fail'; x.say('This one will fail for sure.'); await until(() => /No answers right now/.test(x.now().problem)); assert.match(x.now().lines.at(-1).text, /fail for sure/);
  kind = 'answer'; x.say('And then it works again.'); await until(() => x.now().problem === '');
});
test('a full stop that comes late joins the line it ends', async (t) => {
  const x = rig(t); await x.begin();
  x.say('The test is on Monday'); x.say('. Bring a pencil'); assert.deepEqual(x.now().lines.map((l) => l.text), ['The test is on Monday.', 'Bring a pencil']);
});
test('stopping saves the last words, then the note; an empty start leaves nothing', async (t) => {
  const x = rig(t); await x.begin();
  x.say('Plants make their own food.'); x.ears[0].last = () => x.say('Goodbye everyone and see you.');
  x.live.stop(); await until(() => !x.now().finishing);
  const [how, note, lines] = x.log.at(-1); assert.deepEqual([how, note, lines.at(-1)], ['finish', '# Cells\n\n## Summary\nCells make energy.', 'Goodbye everyone and see you.']);
  assert.match(x.noted[0], /Labels already used: Maths/); assert.equal(x.now().label, 'Biology'); assert.ok(x.rested);
  const y = rig(t); await y.begin(); y.live.stop(); await until(() => !y.now().finishing); assert.ok(!y.log.some(([h]) => h === 'finish'));
});
test('a failed note is tried again with the same words, and the words are saved either way', async (t) => {
  let n = 0; const x = rig(t, { live: { noteMs: 20 }, note: () => (n++ ? NOTE : 'Sorry, something went wrong.') });
  await x.begin(); x.say('The powerhouse is the mitochondria.');
  await until(() => x.now().note); assert.ok(x.noted.length >= 2); assert.match(x.noted[1], /powerhouse/); assert.equal(x.now().problem, '');
  x.broken = true; x.live.stop(); await until(() => !x.now().finishing); assert.match(x.now().problem, /Kept on the computer/);
});
test("don't keep: nothing is written, and it can be switched back", async (t) => {
  const x = rig(t); await x.begin({ keep: false }); x.say('This stays between the two of us.'); await settle(); x.live.stop(); await until(() => !x.now().finishing); assert.deepEqual(x.log, []);
  const y = rig(t); await y.begin(); y.say('This was kept at first today.'); await until(() => y.log.length); y.live.keep({ on: false }); assert.equal(y.log.at(-1)[0], 'forget');
  const n = y.log.length; y.say('And this is not kept any more.'); await settle(); assert.equal(y.log.length, n); y.live.keep({ on: true }); assert.equal(y.log.at(-1)[0], 'keep');
});
test('the same sound sent twice is heard once; a gap is written down; pause hears nothing', async (t) => {
  let clock = 1e6; const x = rig(t, { live: { now: () => clock } }); await x.begin();
  x.live.audio({ client: 'a', seq: 0 }, pcm); x.live.audio({ client: 'a', seq: 0 }, pcm); assert.equal(x.ears[0].got.length, 1);
  clock += 14_000; x.live.audio({ client: 'a', seq: 1 }, pcm); assert.equal(x.now().lines.at(-1).text, '[gap 14 s]');
  x.live.pause({ on: true }); clock += 9000; x.live.audio({ client: 'a', seq: 2 }, pcm); assert.equal(x.ears[0].got.length, 2); assert.equal(x.now().lines.length, 1);
  assert.throws(() => x.live.audio({ client: 'a', seq: 3 }, Buffer.alloc(3)), /Bad sound/); assert.throws(() => x.live.audio({ client: 'b', seq: 3 }, pcm), /Another screen/);
  x.live.attach({ client: 'b' }); x.live.pause({ on: false }); x.live.audio({ client: 'b', seq: 0 }, pcm); assert.equal(x.ears[0].got.length, 3);
});
test('a forgotten session ends itself; not set up says why; the demo works and saves nothing', async (t) => {
  let clock = 1e6; const x = rig(t, { live: { now: () => clock } }); await x.begin(); x.say('Someone said something here.'); clock += 600_001; await until(() => !x.now().on && !x.now().finishing); assert.equal(x.log.at(-1)[0], 'finish');
  const y = rig(t, { live: { ready: () => 'No listener.' } }); assert.throws(() => y.live.start({ client: 'a' }), /No listener/);
  y.live.start({ client: 'a', demo: true }); await until(() => y.now().cards.length === 2); y.live.stop(); await until(() => !y.now().finishing);
  assert.match(y.now().note, /How plants make food/); assert.deepEqual([y.log, y.asked], [[], []]);
});
test('"Hey Jarvis" in a talk is an order: it stays out of the note and the answers', async (t) => {
  const x = rig(t); await x.begin({ name: 'Jarvis' }); x.say('Cells make energy all day long.'); await until(() => x.asked.length === 1);
  x.say('stop listening everyone please now'); assert.equal(x.now().order, null, 'no name, no order'); await until(() => x.asked.length === 2);
  x.ears[0].on.onPartial('Hey Jarvis close'); assert.equal(x.now().hears, 'close'); x.say("Hey Jarvis, close listening, don't save."); assert.deepEqual(x.now().order, { n: 0, text: "close listening, don't save." }); assert.equal(x.now().hears, null); await settle();
  assert.equal(x.asked.length, 2); assert.ok(!x.now().lines.some((l) => /Jarvis|save/.test(l.text)));
  x.ears[0].on.onPartial('and hey Jarvis'); x.live.cancel({ client: 'a' }); x.say('and hey Jarvis was his name in the film'); assert.equal(x.now().order.n, 0); assert.match(x.now().lines.at(-1).text, /in the film/, 'tapped away: ordinary words');
  x.live.stop({ keep: false }); await until(() => !x.now().finishing); assert.ok(x.log.some(([how]) => how === 'forget')); assert.ok(!x.log.slice(x.log.findIndex(([how]) => how === 'forget')).some(([how]) => how !== 'forget'), 'nothing is saved after that');
});
test('if the note cannot be removed, "don\'t save" says so and the talk goes on', async (t) => { const x = rig(t); await x.begin({ name: 'Jarvis' }); x.say('Cells make energy all day long.'); x.broken = true; assert.throws(() => x.live.stop({ keep: false }), /Could not change/); assert.ok(x.now().on); assert.ok(x.now().kept, 'and it says it is still kept'); x.broken = false; });
test('paused: only the name still counts, and nothing said in the pause is kept', async (t) => {
  const x = rig(t); await x.begin({ name: 'Jarvis' }); x.ears[0].on.onPartial('the last words before'); x.live.pause({ on: true }); assert.equal(x.now().lines.at(-1).text, 'the last words before'); x.say('the last words before the pause');
  x.live.audio({ client: 'a', seq: 0 }, pcm); assert.equal(x.ears[0].got.length, 1); x.ears[0].on.onPartial('private thing'); assert.equal(x.now().partial, ''); x.say('a private thing'); x.say('Hey Jarvis, go on.'); assert.equal(x.now().order.text, 'go on.');
  x.ears[0].on.onPartial('still private'); x.live.pause({ on: false }); x.say('still private stuff'); x.say('and we continue here now'); assert.doesNotMatch(JSON.stringify(x.now().lines), /private/); assert.match(x.now().lines.at(-1).text, /continue/);
});
test('paused, a talk waits an hour for you; not paused, it ends after ten minutes without sound', async (t) => {
  for (const paused of [true, false]) {
    let at = 1000; const pause = () => new Promise((r) => setTimeout(r, 60)), idle = { warm: async () => {}, ask: async () => '', free: () => true };
    const x = createLive({ makeEar: () => ({ send() {}, async finish() {} }), answerer: idle, noter: idle, demo: () => ({}), now: () => at, tickMs: 5 }); t.after(() => x.close());
    x.start({ client: 'a' }); if (paused) x.pause({ on: true }); at += 11 * 60_000; await pause(); assert.equal(x.view().live.on, paused); at += 55 * 60_000; await pause(); assert.equal(x.view().live.on, false);
  }
});
test('a strong answer in a talk: only when you ask, beside the quick ones, checked against the limit', async (t) => {
  let open, taken = 0, back = 0, full = false; const got = [], strong = { busy: () => !!open, rest() {}, close: async () => {}, ask: async (q) => { got.push(q); const said = await new Promise((r) => { open = r; }); open = null; if (said === 'fail') throw new Error('down'); return said; } };
  const plan = { look: async () => {}, known: () => new Promise((r) => setTimeout(r, 20)), take: () => { if (full) throw new Error('All 30'); taken++; return () => { back++; }; } };
  const x = rig(t, { live: { strong, plan }, answer: () => card('answer', 'Why do bonds fall?') }); await x.begin(); await assert.rejects(x.live.help({ strong: true }), /Nothing heard/);
  x.say('So why do bonds fall when rates rise?'); await until(() => x.now().cards[0]?.done); assert.equal(got.length, 0, 'never by itself');
  const tap = x.live.help({ strong: true }); await assert.rejects(x.live.help({ strong: true }), /still busy/, 'a second tap at once'); await tap; assert.equal(taken, 1); assert.equal(x.now().strong, true); assert.match(got[0], /why do bonds fall/); await assert.rejects(x.live.help({ strong: true }), /still busy/);
  x.answer = () => card('answer', 'What is a coupon?'); x.say('And what is a coupon on a bond then?'); await until(() => x.now().cards.length === 2);
  open(card('answer', 'Why do bonds fall?', 'Better.')); await until(() => x.now().cards.length === 3); assert.deepEqual([x.now().cards[2].title, x.now().cards[2].strong, x.now().strong], ['Strong: Why do bonds fall?', true, false]); assert.deepEqual([taken, back], [1, 0]);
  await x.live.help({ strong: true }); open('fail'); await until(() => back === 1); assert.match(x.now().problem, /No strong answer/); full = true; await assert.rejects(x.live.help({ strong: true }), /All 30/); assert.equal(got.length, 2);
  const y = rig(t); await y.begin(); y.say('Hello there everyone today'); await assert.rejects(y.live.help({ strong: true }), /not set up/);
});
test('what nobody asked comes in time or not at all, and may take longer when it looks something up; an answer to a question is kept', async (t) => {
  for (const [web, shown, said] of [[true, 1, 'The election last week was won by someone new.'], [false, 0, 'The election last week was won by someone new.'], [false, 1, 'So who won the election last week then?']]) {
    let clock = 1e6; const x = rig(t, { live: { now: () => clock }, answer: async (q, o) => { if (web) o.onTool(); clock += 35_000; return card('answer', 'Who won?'); } });
    await x.begin(); x.say(said); await settle(60); assert.equal(x.now().cards.length, shown, said);
  }
});

test('Listen: a word card never swallows the answer to a question about that word, and the same answer still comes once', async (t) => {
  const says = [card('cue', 'Glycolysis'), card('answer', 'ATP from glycolysis', 'Two.'), card('answer', 'Net ATP from glycolysis', 'Two.'), card('cue', 'Glycolysis')]; let n = 0;
  const x = rig(t, { answer: () => says[n++] ?? 'none' }); await x.begin();
  for (const [i, line] of ['The first step is glycolysis, remember that.', 'How many ATP do we gain from glycolysis?', 'Again, how many ATP from glycolysis?', 'So glycolysis is the first step.'].entries()) { x.say(line); await until(() => x.asked.length === i + 1); await settle(); }
  assert.deepEqual(x.now().cards.map((c) => [c.kind, c.title]), [['cue', 'Glycolysis'], ['answer', 'ATP from glycolysis']]);
});

test('Listen: a question goes at once while ordinary sentences wait for each other and go as one', async (t) => {
  for (const q of ['So who can tell me the answer?', 'And how many do we gain', 'Does anyone know that', 'okay, what is it']) assert.ok(asks(q), q); for (const q of ['Please open your books.', 'That is what we saw.', 'It is how cells work.']) assert.ok(!asks(q), q);
  const open = []; const x = rig(t, { answer: () => new Promise((r) => open.push(() => r('none'))) }); await x.begin();
  x.say('Good morning to all of you.'); await until(() => x.asked.length === 1); x.say('Please open your books now.'); x.say('We are on page ninety today.'); await settle(); assert.equal(x.asked.length, 1, 'the second place stays free');
  x.say('So where is the energy made?'); await until(() => x.asked.length === 2); assert.match(x.asked[1], /Latest words: Please open your books now\. We are on page ninety today\. So where is the energy made\?/);
  x.say('Write this down for the exam.'); await settle(); assert.equal(x.asked.length, 2); open[0](); await until(() => x.asked.length === 3); assert.match(x.asked[2], /Latest words: Write this down/); open.forEach((f) => f());
});
test('a note that takes long does not keep you from starting the next talk, and both end up saved', async (t) => {
  let done; const x = rig(t, { note: () => new Promise((r) => { done = () => r(NOTE); }) }); await x.begin(); x.say('The first talk is about plants and light.'); x.live.stop(); await until(() => done);
  assert.equal(x.now().finishing, true); x.live.start({ client: 'b' }); assert.equal(x.now().on, true); assert.equal(x.now().client, 'b'); assert.equal(x.now().lines.length, 0);
  x.rested = false; done(); await until(() => x.log.some(([how]) => how === 'finish')); await settle(); assert.match(x.log.find(([how]) => how === 'finish')[1], /Cells/); assert.equal(x.rested, false, 'the helpers stay awake for the new talk'); assert.equal(x.now().on, true);
  x.ears[1].on.onFinal('What is the second talk about?'); await until(() => x.asked.length > 1); assert.doesNotMatch(x.asked.at(-1), /plants/);
});
test('a new talk writes no note and clears nothing until the old note is done, so the two never share a conversation', async (t) => {
  const order = []; let done; const x = rig(t, { live: { noteMs: 20 }, note: (text) => { order.push(/plants/.test(text) ? 'old note' : 'new note'); return done ? NOTE : new Promise((r) => { done = () => { order.push('old note done'); r(NOTE); }; }); } });
  x.live.close(); const strong = { forget: async () => { order.push('strong cleared'); }, ask: async () => 'none' }, noter = { warm() {}, forget: async () => { order.push('notes cleared'); }, ask: async (text) => x.note(text) }, ears = [];
  const y = createLive({ makeEar: (on) => { ears.push(on); return { send() {}, async finish() {} }; }, answerer: { warm: async () => {}, free: () => true, ask: async () => 'none' }, noter, strong, demo: makeDemo(), store: { labels: () => [], keep() {}, publish() {}, finish() {}, forget() {} }, tickMs: 5, noteMs: 20 }); t.after(() => y.close());
  y.start({ client: 'a' }); ears[0].onFinal('The first talk is about plants.'); y.stop(); await until(() => done); assert.deepEqual(order, ['strong cleared', 'old note'], 'the strong one is empty before a new talk can use it');
  y.start({ client: 'b' }); ears[1].onFinal('The second talk is about bridges.'); await new Promise((r) => setTimeout(r, 120)); assert.equal(order.length, 2, 'the new talk waits with its note'); done(); await until(() => order.includes('new note'));
  assert.deepEqual(order.slice(0, 5), ['strong cleared', 'old note', 'old note done', 'notes cleared', 'new note']);
});
test('a helper that does not start is tried again, and is never called ready before it is', async (t) => {
  let n = 0; const said = [], y = createLive({ makeEar: () => ({ send() {}, async finish() {} }), answerer: { warm: async () => ++n > 1, free: () => true, ask: async () => 'none' }, noter: { warm() {} }, demo: makeDemo(), againMs: 60, log: (what) => said.push(what), store: { labels: () => [], keep() {}, publish() {}, finish() {}, forget() {} } }); t.after(() => y.close());
  y.start({ client: 'a' }); await settle(); assert.match(y.view().live.problem, /No answers right now/); assert.ok(!said.some((x) => /ready/.test(x))); await until(() => n === 2); await settle(); assert.equal(y.view().live.problem, ''); assert.ok(said.some((x) => /answers ready/.test(x)));
});
test('while the helper is still waking up, the lens says so instead of nothing', async (t) => {
  let clock = 1e6, up; const x = rig(t, { live: { now: () => clock } }); x.live.close(); const y = createLive({ makeEar: () => ({ send() {}, async finish() {} }), answerer: { warm: () => new Promise((r) => { up = r; }), free: () => true, ask: async () => 'none' }, noter: { warm() {} }, demo: makeDemo(), now: () => clock }); t.after(() => y.close());
  y.start({ client: 'a' }); assert.equal(y.view().live.problem, ''); clock += 9000; assert.match(y.view().live.problem, /Answers start in a moment/); up(); await settle(); assert.equal(y.view().live.problem, '');
});
test('woken early, before a talk: it rests again if you do not listen, and is left alone if you do', async (t) => {
  let up, rests = 0, warms = 0; const make = () => createLive({ makeEar: () => ({ send() {}, async finish() {} }), answerer: { warm: () => { warms++; return new Promise((r) => { up = r; }); }, rest() { rests++; }, free: () => true, ask: async () => 'none' }, noter: { warm() {} }, demo: makeDemo() });
  const a = make(); t.after(() => a.close()); let p = a.warm(); up(true); await p; assert.deepEqual([warms, rests], [1, 1]);
  p = a.warm(); const early = up; a.start({ client: 'c' }); early(true); await p; assert.equal(rests, 1, 'a talk started meanwhile'); const n = warms; await a.warm(); assert.equal(warms, n, 'nothing to wake during a talk');
});
test('sound that a dead spot held back is no gap; sound that is missing is one', async (t) => {
  let clock = 1e6; const x = rig(t, { live: { now: () => clock } }); await x.begin(); x.live.audio({ client: 'a', seq: 0 }, pcm);
  clock += 9000; x.live.audio({ client: 'a', seq: 1, late: 8.8 }, pcm); assert.equal(x.now().lines.length, 0); clock += 9000; x.live.audio({ client: 'a', seq: 2, late: 1 }, pcm); assert.equal(x.now().lines.at(-1).text, '[gap 8 s]');
});
test('the program of the answers ends in the middle of a talk: it is woken again at once, and the words wait for it', async (t) => {
  let up = true, woken = 0, asked = 0, let_ = () => {}; const answerer = { awake: () => up, warm: async () => { woken++; if (woken > 1) { await new Promise((r) => { let_ = r; }); up = true; } }, free: () => true, rest() {}, forget: async () => {}, close: async () => {}, ask: async () => { asked++; return 'none'; } };
  const x = rig(t, { live: { answerer } }); await x.begin(); x.say('What is the energy money of the cell?'); await until(() => asked === 1);
  up = false; await until(() => woken === 2); x.say('And why is a plant leaf green?'); await settle(); assert.equal(asked, 1, 'not into a start that takes too long'); let_(); await until(() => asked === 2); assert.equal(woken, 2);
});
test('Listen: every kind of question is known as one, also without a question mark', () => {
  for (const q of ['Explain how a transistor works.', 'Give me an example of a prime.', 'I wonder how many moons Mars has.', 'Compare TCP and UDP.', 'Please draw the graph of x squared.', 'So, solve two x equals four.', 'Tell me who wrote it.', "Let's find the area.", 'Is a tomato a fruit', 'Should the state pay for it', 'Why?', 'And the capital?']) assert.ok(asks(q), q);
  for (const no of ['We drew it last week.', 'The solution is simple.', 'I told you about it.', 'Everybody has to hand it in.', 'Is, that is how it works.', 'Good, that helps.']) assert.ok(!asks(no), no);
});
test('Listen: a short question does not wait for the next sentence', async (t) => {
  const x = rig(t, { answer: () => card('answer', 'Entropy') }); await x.begin(); x.say('What is entropy?'); await settle(20); assert.equal(x.now().cards.length, 1); x.say('Oh, okay.'); await settle(20); assert.equal(x.asked.length, 1);
});
test('Listen: questions that waited while all were busy are asked one by one, each with what came right before it', async (t) => {
  const open = [], x = rig(t, { room: 1, answer: (q) => new Promise((r) => open.push(() => r(card('answer', /Latest words: (.*)/.exec(q)[1].slice(-30))))) }); await x.begin();
  for (const q of ['Who painted the Mona Lisa?', 'Ice floats on water in a glass.', 'And why is that?', 'How tall is the Eiffel Tower?']) x.say(q);
  for (let i = 0; i < 3; i++) { await settle(20); open[i](); } await settle(20);
  const latest = x.asked.map((q) => /Latest words: (.*)/.exec(q)[1]); assert.deepEqual(latest, ['Who painted the Mona Lisa?', 'Ice floats on water in a glass. And why is that?', 'How tall is the Eiffel Tower?']); assert.doesNotMatch(/Said before: (.*)/.exec(x.asked[1])[1], /Eiffel/); assert.equal(x.now().cards.length, 3);
});
test('Listen: a question broken in two by a pause is asked as one', async (t) => {
  const x = rig(t, { answer: () => card('answer', 'Derivative'), live: { holdMs: 60 } }); await x.begin(); x.say('Now what is the derivative'); await settle(20); assert.equal(x.asked.length, 0); x.say('of sine x?'); await settle(20); assert.match(x.asked[0], /Latest words: Now what is the derivative of sine x\?/); assert.equal(x.asked.length, 1);
  x.say('So how does that work'); await settle(120); assert.equal(x.asked.length, 2, 'without the rest it goes by itself after a moment');
});
test('Listen: two questions in one breath get two answers, and a question close to an earlier one is no repeat', async (t) => {
  const replies = [`${card('answer', 'Year the wall fell')}\n\n${card('answer', 'President in that year')}`, card('answer', 'How many ATP does glycolysis make?'), card('answer', 'How many ATP does the Krebs cycle make?')], x = rig(t, { answer: () => replies.shift() }); await x.begin();
  for (const q of ['When did the wall fall? And who was president?', 'How many ATP does glycolysis make?', 'How many ATP does the Krebs cycle make?']) { x.say(q); await settle(20); } assert.equal(x.now().cards.length, 4);
});
test('Listen: a question that failed is asked once more, and one that hangs is not waited for', async (t) => {
  let n = 0; const quiet = console.error; console.error = () => {}; t.after(() => { console.error = quiet; });
  const x = rig(t, { answer: async () => { if (!n++) throw new Error('broke'); return card('answer', 'Second try'); } }); await x.begin(); x.say('Who wrote Hamlet?'); await settle(40); assert.equal(x.now().cards[0]?.title, 'Second try'); assert.equal(x.now().problem, ''); assert.equal(n, 2);
  let m = 0; const y = rig(t, { live: { stuckMs: 40, quietMs: 20 }, answer: (q, o) => (m++ ? card('answer', 'Here') : new Promise((_, no) => o.signal.addEventListener('abort', () => no(new Error('ended'))))) }); await y.begin(); y.say('Who wrote Faust?'); await settle(200); assert.equal(y.now().cards[0]?.title, 'Here');
  const z = rig(t, { answer: async () => { throw new Error('broke'); } }); await z.begin(); z.say('Who wrote it?'); await settle(60); assert.equal(z.asked.length, 2, 'never again and again'); assert.match(z.now().problem, /No answers/);
});
test('Listen: while the first AI is full its spare answers, and goes back when it can', async (t) => {
  let full = 0; const by = [], spare = { free: () => true, full: () => 0, ask: async () => { by.push('spare'); return card('answer', `Spare ${by.length}`); } }, quiet = console.error; console.error = () => {}; t.after(() => { console.error = quiet; });
  const x = rig(t, { live: { spare }, answer: async () => { by.push('first'); if (by.length === 1) { full = 1000; throw Object.assign(new Error('full'), { status: 429, retryMs: 1000 }); } return card('answer', 'First again'); } }); x.full = () => full; x.answerer.full = () => full; await x.begin();
  x.say('Who wrote Hamlet?'); await settle(40); x.say('Who wrote Faust?'); await settle(30); assert.deepEqual(by, ['first', 'spare', 'spare']); assert.equal(x.now().problem, ''); full = 0; x.say('Who wrote Emma?'); await settle(30); assert.equal(by.at(-1), 'first');
});
test('Listen: while the AI of the note is full its spare goes on with the note, and another mistake never reaches the plan', async (t) => {
  const by = [], quiet = console.error; console.error = () => {}; t.after(() => { console.error = quiet; });
  const noteSpare = { warm() {}, rest() {}, forget: async () => { by.push('spare cleared'); }, close: async () => {}, ask: async () => { by.push('spare'); return NOTE; } };
  const x = rig(t, { live: { noteSpare }, note: () => { by.push('first'); throw Object.assign(new Error('full'), { status: 429 }); } }); await x.begin();
  x.say('The end of the class.'); await settle(20); await x.live.stop(); await settle(40); assert.deepEqual(by, ['first', 'spare', 'spare cleared']); assert.equal(x.log.at(-1)[1].length > 0, true, 'the note is there');
  by.length = 0; const y = rig(t, { live: { noteSpare }, note: () => { by.push('first'); throw new Error('broke'); } }); await y.begin(); y.say('Words.'); await settle(20); await y.live.stop(); await settle(40); assert.equal(by.includes('spare'), false);
});
test('Listen: a drawing comes after its answer, never before a question that waits, and is not part of every look', async (t) => {
  const SVG = '<svg viewBox="0 0 560 280"><path d="M10 20L30 40" stroke="white"/></svg>', x = rig(t, { answer: (q) => (/drawing job/.test(q) ? `DRAWING: ${SVG}` : card('answer', 'Graph of x squared').replace('PICTURE: none', 'PICTURE: a U shape through 0,0')) }); await x.begin();
  x.say('Draw the graph of x squared.'); await settle(40); const c = x.now().cards[0]; assert.equal(c.drawing, true); assert.equal(JSON.stringify(x.live.view()).includes('<svg'), false); assert.match(x.live.drawing(c.n), /^<svg/); assert.equal(x.live.drawing(99), ''); assert.match(x.asked[1], /a U shape through 0,0/);
  const y = rig(t, { answer: (q) => { if (/drawing job/.test(q)) throw new Error('no'); return card('answer', 'Graph').replace('PICTURE: none', 'PICTURE: a U'); } }), quiet = console.error; console.error = () => {}; await y.begin(); y.say('Draw it for me?'); await settle(40); console.error = quiet; assert.equal(y.now().problem, '', 'a drawing that fails is no problem of the talk'); assert.equal(y.now().cards[0].drawing, undefined);
});
test('Listen: what you type is answered by itself, with its picture, and is not mixed with what was said', async (t) => {
  const got = [], x = rig(t, { answer: (q, o) => { got.push(o.pictures); return card('answer', 'x is 13 cm'); } }); await x.begin(); x.say('We go on with geometry'); const pictures = [{ type: 'image/jpeg', data: 'AAAA' }];
  await x.live.help({ text: 'How long is x?', pictures }); await settle(30); const q = x.asked.find((a) => /How long is x/.test(a)); assert.match(q, /picture along/); assert.match(q, /Latest words: \[me\] How long is x\?\n/); assert.deepEqual(got[x.asked.indexOf(q)], pictures);
  await x.live.help({ pictures }); await settle(30); assert.match(x.asked.at(-1), /What is on this picture/);
});
