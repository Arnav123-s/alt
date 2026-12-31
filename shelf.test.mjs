import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createShelf, daysIn } from './shelf.mjs';
import { cleanPage, noteName } from './store.mjs';

function rig(t) {
  const vault = mkdtempSync(join(tmpdir(), 'g2-shelf-')); t.after(() => rmSync(vault, { recursive: true, force: true }));
  const put = (label, when, note) => { const x = { started: Date.parse(when), label, note, lines: [], cards: [] }; mkdirSync(join(vault, 'Talks', label), { recursive: true }); writeFileSync(join(vault, 'Talks', label, `${noteName(x)}.md`), cleanPage(x, true)); writeFileSync(join(vault, 'Talks', label, `${label}.md`), `# ${label}\n\n## Notes\n`); };
  put('Biology', '2026-12-28T10:00', '# Cells and energy\n\n## Summary\nMitochondria make **ATP**.'); put('Biology', '2026-12-30T10:00', '# Photosynthesis\n\nChlorophyll catches sunlight. Homework due Monday.'); put('Team meeting', '2026-12-29T15:00', '# Budget for spring\n\nPrinter costs and mitochondria joke.');
  mkdirSync(join(vault, 'Asks')); writeFileSync(join(vault, 'Asks', '2026-12-31 09-15 What is a prime number.md'), '---\ndate: 2026-12-31\nfrom: Ask\n---\n## What is a prime number?\n\nOnly 1 and itself divide it.\n\n![[a 1.svg]]\n');
  mkdirSync(join(vault, 'Private')); writeFileSync(join(vault, 'Private', '2026-12-31 09-15 Secret.md'), 'secret'); writeFileSync(join(vault, 'Me.md'), 'secret');
  return createShelf({ vault, now: () => Date.parse('2026-12-31T12:00') });
}
const names = (r) => r.notes.map((n) => n.title);
test('notes: newest first, with their label, and nothing from other folders', async (t) => {
  const s = rig(t), { notes } = await s.list(); assert.ok(s.ready()); assert.deepEqual(names({ notes }), ['What is a prime number', 'Photosynthesis', 'Budget for spring', 'Cells and energy']); assert.deepEqual([...new Set(notes.map((n) => n.group))], ['Ask chats', 'Biology', 'Team meeting']); assert.ok(!JSON.stringify(notes).includes('.md'));
  const one = await s.read(notes[3].id); assert.equal(one.text, '# Cells and energy\n\n## Summary\nMitochondria make **ATP**.'); assert.match((await s.read(notes[0].id)).text, /see it in Obsidian/);
  for (const bad of ['../../Me', 'Me.md', '', undefined, '__proto__']) await assert.rejects(s.read(bad), /not there/);
});
test('notes: a label or clear words need no AI', async (t) => {
  const s = rig(t), pick = async () => assert.fail('no AI needed');
  for (const said of ['biology', 'my Biology class', 'Biology notes']) { const r = await s.find(said, pick); assert.equal(r.group, 'Biology', said); assert.deepEqual(names(r), ['Photosynthesis', 'Cells and energy']); }
  assert.deepEqual(names(await s.find('the photosynthesis', pick)), ['Photosynthesis']); assert.deepEqual(names(await s.find('prime number', pick)), ['What is a prime number']); assert.deepEqual(names(await s.find('last', pick)), ['What is a prime number']);
});
test('notes: a vague wish goes to the AI, which only sees titles and dates and may only choose', async (t) => {
  const s = rig(t); let asked = ''; const r = await s.find('the one with the energy stuff in December', async (q) => { asked = q; return /(\d+)\. Monday.*Cells/.exec(q)[1]; }); assert.deepEqual(names(r), ['Cells and energy']); assert.ok(r.ai); assert.match(asked, /\d\. Monday 2026-12-28 10:00 \| Biology \| Cells and energy/); assert.ok(!/Mitochondria|secret/i.test(asked));
  assert.deepEqual(names(await s.find('mitochondria', async () => 'I think you mean this: KIND')), ['Budget for spring', 'Cells and energy'], 'an odd reply: what the words found'); assert.deepEqual(names(await s.find('what we did on Monday', async () => '99, 0')), ['Cells and energy']);
  assert.deepEqual(names(await s.find('mitochondria', async () => { throw new Error('off'); })).length, 2); assert.deepEqual(names(await s.find('zebra', async () => 'none')), []); assert.deepEqual(names(await s.find('zebra')), []);
});
test('notes: no folder is no error', async () => { const s = createShelf({ vault: '' }); assert.equal(s.ready(), false); assert.deepEqual(await s.list(), { notes: [] }); });
test('notes: a day is looked up by its date, never by a note that only mentions it', async (t) => {
  const s = rig(t), none = async () => assert.fail('no AI needed'); // it is Thursday, 31 December
  for (const said of ['what we did on Monday', 'my notes from Monday', 'last monday', 'biology from monday']) assert.deepEqual(names(await s.find(said, none)), ['Cells and energy'], said);
  assert.deepEqual(names(await s.find('yesterday', none)), ['Photosynthesis']); assert.deepEqual(names(await s.find('biology this week', none)), ['Photosynthesis', 'Cells and energy']); assert.deepEqual(names(await s.find('the printer thing from this week', none)), ['Budget for spring']);
  let asked = 0; await s.find('homework from last month', async () => { asked++; return 'none'; }); await s.find('what we did on Sunday', async () => { asked++; return 'none'; }); assert.equal(asked, 2, 'other times, or a day without notes, go to the AI');
  const now = Date.parse('2026-12-31T12:00'); assert.deepEqual(daysIn('thursday', now).days, ['2026-12-31']); assert.deepEqual(daysIn('last thursday', now).days, ['2026-12-24']); assert.deepEqual([daysIn('last week', now).days.at(-1), daysIn('last week', now).days[0]], ['2026-12-21', '2026-12-27']); assert.equal(daysIn('photosynthesis', now).days, null);
});
