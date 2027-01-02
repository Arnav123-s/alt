import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createMemory, createStore, cleanLabel, noteName } from './store.mjs';
import { createAsk } from './ask.mjs';
import { asDocx } from './docx.mjs';

const started = new Date(2026, 11, 6, 9, 5).getTime();
const talk = (more) => ({ id: 'one', started, label: 'Biology', note: '# Cells\n\n- Mitochondria turn food into usable energy', lines: [{ at: started, text: 'Private words.' }], cards: [{ at: started + 1, kind: 'answer', title: 'Why there?', text: 'Folds.', source: '' }], ...more });
function rig(t) { const dir = mkdtempSync(join(tmpdir(), 'g2-store-')); t.after(() => rmSync(dir, { recursive: true, force: true })); const local = join(dir, 'local'), vault = join(dir, 'vault'); return { dir, local, vault, read: (...p) => readFileSync(join(vault, ...p), 'utf8') }; }

test('a talk becomes a clean note, a raw page and a link; the copy on this computer goes', (t) => {
  const x = rig(t); mkdirSync(x.vault); const copies = [], s = createStore({ ...x, copy: (y) => copies.push(y.id) });
  s.keep(talk()); assert.ok(existsSync(join(x.local, 'one.json'))); s.publish(talk({ label: '' })); s.publish(talk()); s.finish(talk()); s.finish(talk());
  assert.deepEqual(readdirSync(join(x.vault, 'Talks', 'Biology')).sort(), ['2026-12-06 09-05 Biology.md', 'Biology.md']); assert.deepEqual(readdirSync(join(x.vault, 'Talks', 'Talk')), [], 'the page moved when the label was known');
  assert.doesNotMatch(x.read('Talks', 'Biology', '2026-12-06 09-05 Biology.md'), /Private/); assert.match(x.read('Raw', '2026-12-06 09-05 raw.md'), /Private words[\s\S]*Why there\?/);
  assert.equal(x.read('Talks', 'Biology', 'Biology.md').match(/09-05 Biology/g).length, 1); assert.ok(!existsSync(join(x.local, 'one.json'))); assert.equal(copies.length, 2); assert.deepEqual(s.labels().sort(), ['Biology', 'Talk']);
});
test('a missing folder loses nothing: the next start finishes it', (t) => {
  const x = rig(t), s = createStore(x); s.keep(talk()); assert.throws(() => s.finish(talk()), /missing/); assert.ok(existsSync(join(x.local, 'one.json')));
  mkdirSync(x.vault); assert.equal(createStore(x).recover(), 1); assert.ok(existsSync(join(x.vault, 'Talks', 'Biology', '2026-12-06 09-05 Biology.md'))); assert.equal(createStore(x).recover(), 0);
});
test('the folder comes later (Drive after the sign-in): the kept talk goes there by itself, but not while a talk runs', async (t) => {
  const x = rig(t), s = createStore(x), wait = (ms) => new Promise((r) => setTimeout(r, ms)), said = []; let busy = true; s.keep(talk());
  const end = s.later({ busy: () => busy, log: (l) => said.push(l), everyMs: 20 }); t.after(end);
  await wait(80); mkdirSync(x.vault); await wait(80); assert.ok(existsSync(join(x.local, 'one.json')), 'a talk runs: left alone'); assert.equal(said.length, 0);
  busy = false; await wait(120); assert.ok(existsSync(join(x.vault, 'Talks', 'Biology', '2026-12-06 09-05 Biology.md'))); assert.ok(!existsSync(join(x.local, 'one.json'))); assert.equal(said.length, 1);
});
test("don't keep removes this talk's files and no others; a label cannot leave its folder", (t) => {
  const x = rig(t); mkdirSync(join(x.vault, 'Raw'), { recursive: true }); writeFileSync(join(x.vault, 'Raw', 'other.md'), 'mine'); const s = createStore(x); s.keep(talk()); s.publish(talk()); s.forget(talk());
  assert.deepEqual(readdirSync(join(x.vault, 'Raw')), ['other.md']); assert.deepEqual(readdirSync(join(x.vault, 'Talks', 'Biology')), []); assert.deepEqual(readdirSync(x.local), []);
  assert.equal(cleanLabel('../../Bio/logy: "101"'), 'Bio logy 101'); assert.match(noteName({ started, label: '' }), /^2026-12-06 09-05 Talk$/);
});
test('everyday words never bring in a note about something else', async (t) => {
  const x = rig(t); mkdirSync(join(x.vault, 'Talks'), { recursive: true });
  writeFileSync(join(x.vault, 'Talks', 'Biology.md'), '- Osmosis is water moving through a membrane.\n- What does the teacher want us to know about the exam next week\n'); writeFileSync(join(x.vault, 'Talks', 'Rent.md'), '- They talked about what the rent should be when the lease ends.\n- People think this could take more time than that.\n- The treaty ended the war between France and Spain.\n- The lease in Spain ended badly for him.\n');
  const m = createMemory(x); await m.load();
  for (const q of ['What does a transformer do and what is it about?', 'What do people think about the new phone?', 'How much time does that take?', 'What is this?', '']) assert.deepEqual(m.find(q), [], q);
  assert.match(m.find('What is osmosis?').join('|'), /^Biology: Osmosis[^|]*$/); assert.match(m.find('Which treaty ended the war with Spain?')[0], /treaty/);
});
test('old notes are found by their unusual words, and made-up examples are left out', async (t) => {
  const x = rig(t); mkdirSync(x.vault); createStore(x).finish(talk()); mkdirSync(join(x.vault, 'Talks', 'Biology (example)')); writeFileSync(join(x.vault, 'Talks', 'Biology (example)', 'a.md'), '- Mitochondria made up energy example line'); writeFileSync(join(x.vault, 'Me.md'), '# Me\n- Short answers.\n');
  const m = createMemory(x); await m.load(); const found = m.find('How do mitochondria make energy?'); assert.equal(found.length, 1); assert.match(found[0], /^2026-12-06 09-05 Biology: Mitochondria turn/); assert.deepEqual(m.find('What is the weather?'), []); assert.equal(m.me(), '- Short answers.');
});
test('Ask: answers with the note it used, remembers the chat, and a new chat forgets it', async () => {
  const asked = []; let reply = 'KIND: answer\nTITLE: Energy\nTEXT: In the mitochondria.\nMORE: none\nSOURCE: Biology 6 Dec\nPICTURE: none';
  const ask = createAsk({ hermes: { warm: async () => {}, rest() {}, close: async () => {}, ask: async (q, { onText }) => { asked.push(q); await new Promise((r) => setTimeout(r, 5)); if (reply instanceof Error) throw reply; onText(reply); return reply; } }, memory: { load: async () => {}, find: () => ['Biology 6 Dec: Mitochondria make energy'], me: () => '' } });
  const done = async () => { for (let i = 0; i < 50 && ask.state().status === 'busy'; i++) await new Promise((r) => setTimeout(r, 2)); return ask.state(); };
  await ask.send('Where is energy made?'); await assert.rejects(ask.send('again'), /still answering/); assert.equal((await done()).reply, 'In the mitochondria.\n\nFrom: Biology 6 Dec'); assert.match(asked[0], /Biology 6 Dec: Mitochondria/);
  await ask.send('And why?'); await done(); assert.match(asked[1], /They asked: Where is energy made\?/); ask.fresh(); assert.equal(ask.state().status, 'idle'); await ask.send('New'); await done(); assert.doesNotMatch(asked[2], /Said before/);
  reply = new Error('down'); await ask.send('x'); assert.match((await done()).error, /did not answer/);
});
test('the Word copy opens as a real Word file', () => { const doc = asDocx('# Cells & co\n- **ATP** is energy'); assert.equal(doc.toString('latin1', 0, 2), 'PK'); assert.match(doc.toString('utf8'), /Cells &amp; co/); });
test('the meeting you are in is known from the calendar file, and a bad file does no harm', async (t) => {
  const x = rig(t); mkdirSync(join(x.vault, 'System'), { recursive: true }); const file = join(x.vault, 'System', 'Today.json'), at = (m) => new Date(started + m * 60_000).toISOString();
  writeFileSync(file, JSON.stringify([{ title: 'Budget\nreview', start: at(5), end: at(60), people: ['Priya', 'Tom'] }, { title: 'Later', start: at(120), end: at(180), people: [] }]));
  const m = createMemory(x); await m.load(); assert.equal(m.meeting(started), 'Budget review, with Priya, Tom'); assert.equal(m.meeting(started + 90 * 60_000), ''); assert.equal(m.meeting(started + 121 * 60_000), 'Later');
  writeFileSync(file, 'half a fi'); await m.load(); assert.equal(m.meeting(started), '');
});
test('only the finished note says so, with when it began and how long it was', (t) => {
  const x = rig(t); mkdirSync(x.vault); const s = createStore(x), long = talk({ lines: [{ at: started, text: 'a' }, { at: started + 25 * 60_000, text: 'b' }] }), page = () => x.read('Talks', 'Biology', '2026-12-06 09-05 Biology.md');
  s.publish(long); assert.doesNotMatch(page(), /finished/); s.finish(long); assert.match(page(), /minutes: 25\nfinished: yes\n---/); assert.ok(page().includes(`began: ${new Date(started).toISOString()}`));
});
test('a drawing made in a talk is kept with its answer, on black, and goes when the talk is not kept', (t) => {
  const x = rig(t), store = (mkdirSync(x.vault), createStore(x)), one = talk({ cards: [{ n: 3, at: started + 1, kind: 'answer', title: 'Graph of x squared', text: 'A U shape.', more: 'Lowest at 0.\nIt grows fast.', source: '', svg: '<svg viewBox="0 0 560 280"><path d="M1 1"/></svg>' }] });
  const raw = () => readdirSync(join(x.vault, 'Raw')); store.publish(one); const svg = raw().find((f) => f.endsWith('.svg')), page = readFileSync(join(x.vault, 'Raw', raw().find((f) => f.endsWith('.md'))), 'utf8');
  assert.ok(page.includes(`![[${svg}]]`)); assert.match(page, /A U shape\. Lowest at 0\. It grows fast\./); assert.match(readFileSync(join(x.vault, 'Raw', svg), 'utf8'), /^<svg[^>]*><rect[^>]*fill="black"/); store.forget(one); assert.deepEqual(raw(), []);
});
