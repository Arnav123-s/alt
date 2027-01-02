import test from 'node:test';
import assert from 'node:assert/strict';
import { start, update, view, screen } from './core.mjs';

const NOTES = [{ id: 'a1', group: 'Biology', title: 'Photosynthesis', day: '2026-12-30', time: '10:00' }, { id: 'b2', group: 'Team meeting', title: 'Budget for spring', day: '2026-12-29', time: '15:00' }, { id: 'c3', group: 'Biology', title: 'Cells and energy', day: '2026-12-28', time: '10:00' }];
let clock = 1e6; const later = () => (clock += 2000);
function boot(more = {}) {
  let s = start({ devices: [{ id: 'dell', name: 'Dell', url: 'https://dell.example' }, { id: 'hp', name: 'HP', url: 'https://hp.example' }], home: 'dell' });
  for (const [device, notes] of [['dell', true], ['hp', false]]) s = update(s, { type: 'status', device, value: { online: true, agents: [{ id: 'ask', name: 'Ask', ready: true, status: 'idle' }], approvals: [], voice: '', can: { talk: true, ask: true, notes }, ...more } }).state;
  return s;
}
const labels = (s) => view(s).items.map((i) => i.label), tap = (s, label) => update(s, { type: 'tap', index: labels(s).indexOf(label), now: later() });
const got = (s, what, more) => update(s, { type: 'notes', what, now: later(), ...more });
function open() { const r = tap(boot(), 'Notes'); assert.deepEqual(r.effect, { do: 'notes', what: 'list', device: 'dell' }); return got(r.state, 'list', { value: { notes: NOTES } }).state; }

test('Notes is on Home, sorted by label, the newest on top', () => {
  assert.ok(labels(boot()).includes('Notes')); let s = open(); assert.deepEqual(labels(s), ['Say what to find', 'Photosynthesis', 'Biology', 'Team meeting']); assert.match(view(s).right, /3 notes/);
  s = tap(s, 'Biology').state; assert.deepEqual(labels(s), ['Photosynthesis', 'Cells and energy']);
  const r = tap(s, 'Cells and energy'); assert.deepEqual(r.effect, { do: 'notes', what: 'read', device: 'dell', id: 'c3' }); assert.match(view(r.state).body, /Opening/);
  s = got(r.state, 'read', { id: 'c3', value: { ...NOTES[2], text: `# Cells\n\n${'Mitochondria make **ATP** all day long. '.repeat(40)}` } }).state;
  assert.match(view(s).title, /Biology, Mon, Dec 28/); assert.ok(!/[*#]/.test(view(s).body)); assert.ok(view(s).count > 1); const first = view(s).body; s = update(s, { type: 'swipe', by: 1, now: later() }).state; assert.notEqual(view(s).body, first);
  for (const name of ['noteslist', 'notes', 'home']) { s = update(s, { type: 'back', now: later() }).state; assert.equal(screen(s).name, name); }
});
test('a wish in your own words: one match opens, a label gives its list, several are a choice, none says so', () => {
  const ask = (text) => { const r = update(boot(), { type: 'order', text, sure: true, now: later() }); assert.equal(screen(r.state).name, 'noteslist'); assert.match(view(r.state).body, /Looking/); return r; };
  let r = ask('show my notes about photosynthesis'); assert.deepEqual(r.effect, { do: 'notes', what: 'find', device: 'dell', text: 'photosynthesis' });
  const one = got(r.state, 'find', { text: 'photosynthesis', value: { notes: [NOTES[0]] } }); assert.deepEqual(one.effect, { do: 'notes', what: 'read', device: 'dell', id: 'a1' }); assert.deepEqual(one.state.stack.map((x) => x.name), ['home', 'notes', 'note']);
  r = ask('show my biology notes'); let s = got(r.state, 'find', { text: 'biology', value: { group: 'Biology', notes: [NOTES[0], NOTES[2]] } }).state; assert.equal(view(s).title, 'Biology'); assert.deepEqual(labels(s), ['Photosynthesis', 'Cells and energy']);
  r = ask('find my notes from last week'); s = got(r.state, 'find', { text: 'last week', value: { notes: NOTES.slice(1) } }).state; assert.deepEqual(labels(s), ['Budget for spring', 'Cells and energy']);
  assert.match(view(got(r.state, 'find', { text: 'last week', value: { notes: [] } }).state).body, /Nothing found/); assert.match(view(got(r.state, 'find', { text: 'last week', why: 'Dell does not answer. Try again.' }).state).body, /does not answer/);
  // You went on to something else: a late find opens nothing.
  const gone = update(r.state, { type: 'back', now: later() }).state, late = got(gone, 'find', { text: 'last week', value: { notes: [NOTES[0]] } }); assert.equal(late.effect, null); assert.equal(screen(late.state).name, 'notes');
});
test('the last note opens by voice; in a talk it is the note being written', () => {
  assert.deepEqual(update(boot(), { type: 'order', text: 'show my last note', sure: true, now: later() }).effect, { do: 'notes', what: 'find', device: 'dell', text: 'last' });
  let s = boot(); s = { ...s, data: { ...s.data, 'live:dell': { live: { on: true, hearing: true, cards: [], lines: [], note: 'x', started: 1 } } } }; assert.equal(screen(update(s, { type: 'order', text: 'show my last note', sure: true, now: later() }).state).name, 'livenotes');
});
test('no notes, no answer, no computer: it says so, and never hangs', () => {
  let r = tap(boot(), 'Notes'); assert.match(view(r.state).about, /Looking/); assert.match(view(got(r.state, 'list', { value: { notes: [] } }).state).about, /No notes yet/); assert.match(view(got(r.state, 'list', { why: 'Dell does not answer. Try again.' }).state).body, /does not answer/);
  // A list you already have stays when a later look fails.
  let s = got(open(), 'list', { why: 'Dell does not answer.' }).state; assert.ok(labels(s).includes('Biology'));
  r = tap(boot({ can: { talk: true, ask: true } }), 'Notes'); assert.equal(r.effect, null); assert.match(view(r.state).body, /No computer with your notes/);
});
function reading() { const r = tap(tap(open(), 'Biology').state, 'Photosynthesis'); return got(r.state, 'read', { id: 'a1', value: { ...NOTES[0], text: 'Plants make sugar.' } }).state; }
const done = (s, more) => update(s, { type: 'status', device: 'dell', value: { online: true, agents: [{ id: 'ask', name: 'Ask', quick: true, chat: true, ready: true, status: 'done', asked: 'How?', reply: 'With light.', error: '', tool: '', approval: null, models: [{ id: 'muse', name: 'Muse' }, { id: 'kimi', name: 'Kimi', strong: true }], by: 'muse', ...more }], approvals: [], voice: '', can: { talk: true, ask: true, notes: true } } }).state;
test('with a note open, a tap asks about it; the answer lies on top, and back is the note', () => {
  let s = reading(); assert.match(view(s).about, /ask about this note/);
  let r = update(s, { type: 'tap', now: later() }); assert.deepEqual(r.effect, { do: 'talk', what: 'start', device: 'dell', agent: 'note' }); assert.match(view(r.state).title, /About this note/);
  const back = update(r.state, { type: 'back', now: later() }).state; assert.equal(back.talk, null); assert.equal(screen(back).name, 'note');
  s = { ...r.state, talk: { phase: 'listening', text: 'how' } }; r = update(s, { type: 'tap', now: later() }); assert.equal(r.effect.what, 'finish'); assert.equal(r.effect.agent, 'note');
  r = update({ ...r.state, talk: null }, { type: 'send', agent: 'note', device: 'dell', text: 'How do they do it?', now: later() });
  assert.deepEqual(r.effect, { do: 'send', device: 'dell', agent: 'ask', text: 'How do they do it?', note: 'a1' }); assert.deepEqual(r.state.stack.map((x) => x.name), ['home', 'notes', 'note', 'chat']);
  // One more question and a stronger answer stay with the note.
  s = done(r.state); assert.match(view(s).body, /With light/); r = update(s, { type: 'send', agent: 'ask', device: 'dell', text: 'And at night?', now: later() }); assert.equal(r.effect.note, 'a1');
  r = update(s, { type: 'tap', now: later() }); assert.equal(r.effect.what, 'start', 'a tap asks on'); const more = update(s, { type: 'swipe', by: 1, now: later() }).state; r = tap(more, 'Stronger answer'); assert.equal(r.effect.note, 'a1'); assert.equal(r.effect.model, 'kimi'); assert.deepEqual(r.state.stack.map((x) => x.name), ['home', 'notes', 'note', 'chat']);
  s = update(s, { type: 'back', now: later() }).state; assert.equal(screen(s).name, 'note'); assert.match(view(s).body, /sugar/);
});
test('by voice too, and a question from anywhere else has nothing to do with a note', () => {
  const r = update(reading(), { type: 'order', text: 'what do plants need', sure: true, now: later() }); assert.equal(r.effect.note, 'a1'); assert.equal(screen(r.state).name, 'chat');
  assert.equal(update(boot(), { type: 'order', text: 'what do plants need', sure: true, now: later() }).effect.note, undefined);
  const home = update(reading(), { type: 'order', text: 'go home', sure: true, now: later() }).state; assert.equal(update(home, { type: 'order', text: 'what do plants need', sure: true, now: later() }).effect.note, undefined);
});
test('a note that did not open cannot be asked about; Ask not there says so', () => {
  const r = tap(tap(open(), 'Biology').state, 'Photosynthesis'), bad = got(r.state, 'read', { id: 'a1', why: 'That note is not there any more.' }).state; assert.equal(update(bad, { type: 'tap', now: later() }).effect, null);
  const s = done(reading(), { ready: false }); assert.match(update(s, { type: 'send', agent: 'note', device: 'dell', text: 'x', now: later() }).state.note, /Ask is not there/);
});
