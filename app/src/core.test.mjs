import test from 'node:test';
import assert from 'node:assert/strict';
import { draw } from './draw.mjs';
import { best, start, view, update, pages, lineCount, screen, approvals, subtitles, peek, ROOM } from './core.mjs';
import { land, scenes } from './scenes.mjs';
import { apart, follow, pointAt, prepare } from './nav.mjs';
import { drawMap, MAP, mapOf, PARTS, short, steps, zoomOf } from './minimap.mjs';
import { differs, evenly, glide, paceMs } from './glide.mjs';
const devices = [{ id: 'laptop', name: 'Laptop', url: 'x' }, { id: 'pc2', name: 'Laptop 2', url: 'y' }, { id: 'desk', name: 'Desktop' }, { id: 'iphone', name: 'iPhone', kind: 'phone' }];
const ai = (o) => ({ id: 'codex', name: 'Codex', ready: true, status: 'idle', asked: '', reply: '', error: '', tool: '', approval: null, ...o });
const on = (...agents) => ({ online: true, terminal: true, agents });
const need = (o) => ({ requestId: 'r1', tool: 'Shell', detail: 'npm test', folder: 'C:/work', canAllow: true, secondsLeft: 42, ...o });
let now = 0;
const boot = (layout, st = { laptop: on(ai()) }) => { now = 0; let s = start({ layout, devices, prompts: [{ label: 'Say hello', text: 'hello' }] }); for (const [device, value] of Object.entries(st)) s = update(s, { type: 'status', device, value }).state; return s; };
const tap = (s, label) => { now += 1000; const index = view(s).items.findIndex((i) => i.label === label); assert.ok(index >= 0, `no "${label}" in ${view(s).items.map((i) => i.label)}`); return update(s, { type: 'tap', index, label, now }); };
const back = (s) => update(s, { type: 'back', now: now += 1000 }).state;
const press = (s) => update(s, { type: 'tap', now: now += 1000 });
const walk = (s, ...labels) => labels.reduce((x, l) => tap(x, l).state, s);

for (const layout of ['laptop', 'phone']) {
  test(`${layout}: open an AI and send it a message`, () => {
    const chat = walk(boot(layout), 'T3 Code', 'Laptop', 'Codex'); assert.equal(screen(chat).name, 'chat');
    const r = tap(back(chat), 'Say hello'); assert.equal(screen(r.state).name, 'chat');
    assert.deepEqual(r.effect, { do: 'send', device: 'laptop', agent: 'codex', text: 'hello' });
  });
  test(`${layout}: deny and allow carry the device, AI and request`, () => {
    const s = walk(boot(layout, { laptop: on(ai({ approval: need() })) }), 'T3 Code', 'Approvals', 'Codex');
    assert.equal(view(s).items[0].label, 'Deny');
    assert.deepEqual(tap(s, 'Deny').effect, { do: 'answer', device: 'laptop', agent: 'codex', requestId: 'r1', choice: 'deny' });
    assert.equal(tap(s, 'Allow once').effect.choice, 'allow');
  });
}
test('a tap with nothing in it can only mean Deny', () => {
  const s = walk(boot('laptop', { laptop: on(ai({ approval: need() })) }), 'T3 Code', 'Approvals', 'Codex');
  assert.equal(update(s, { type: 'tap', now: now + 5000 }).effect.choice, 'deny');
});
test('a tap that does not match the label, or comes too soon, is ignored', () => {
  const s = walk(boot('laptop', { laptop: on(ai({ approval: need() })) }), 'T3 Code', 'Approvals', 'Codex');
  assert.equal(update(s, { type: 'tap', index: 1, label: 'Codex', now: now + 5000 }).effect, null);
  assert.equal(update(s, { type: 'tap', index: 1, label: 'Allow once', now: now + 100 }).effect, null);
});
test('a long request must be read to the end before Allow appears', () => {
  let s = walk(boot('laptop', { laptop: on(ai({ approval: need({ detail: 'x '.repeat(400) + 'rm everything' }) })) }), 'T3 Code', 'Approvals', 'Codex');
  assert.match(view(s).right, /45s left/); assert.ok(lineCount(view(s).body, ROOM.approve) <= ROOM.approve.rows);
  let reads = 0; while (view(s).items[1].label === 'Read more') { s = walk(s, 'Read more'); reads++; }
  assert.ok(reads >= 2); assert.match(view(s).body, /rm everything/); assert.equal(view(s).items[1].label, 'Allow once');
});
test('an expired request, or a newer one, cannot be approved from an old screen', () => {
  let s = walk(boot('laptop', { laptop: on(ai({ approval: need() })) }), 'T3 Code', 'Approvals', 'Codex');
  s = update(s, { type: 'status', device: 'laptop', value: on(ai({ approval: need({ requestId: 'r2', detail: 'delete' }) })) }).state;
  assert.equal(view(s).items.length, 0); assert.match(view(s).body, /closed/);
  assert.equal(update(s, { type: 'tap', index: 1, now: now + 5000 }).effect, null);
});
test('a new approval never moves the screen', () => {
  const s = back(walk(boot('laptop'), 'T3 Code', 'Laptop', 'Codex')); const labels = view(s).items.map((i) => i.label);
  const t = update(s, { type: 'status', device: 'laptop', value: on(ai({ approval: need() })) }).state;
  assert.equal(screen(t).name, 'chatmenu'); assert.deepEqual(view(t).items.map((i) => i.label), labels); assert.match(view(t).right, /1 approval/);
});
test('switching device changes where messages go; approvals from all devices show', () => {
  const st = { laptop: on(ai()), pc2: on(ai({ approval: need({ requestId: 'z' }) })) };
  let s = boot('laptop', st); assert.equal(approvals(s).length, 1);
  const r = tap(walk(s, 'T3 Code', 'Settings', 'Runs on: automatic'), 'Laptop 2'); assert.deepEqual(r.effect, { do: 'save', device: 'pc2' });
  assert.equal(tap(back(walk(r.state, 'T3 Code', 'Laptop 2', 'Codex')), 'Say hello').effect.device, 'pc2');
});
test('an open chat stays with its own device', () => {
  const s = back(walk(boot('laptop', { laptop: on(ai()), pc2: on(ai()) }), 'T3 Code', 'Laptop', 'Codex'));
  assert.equal(tap({ ...s, device: 'pc2' }, 'Say hello').effect.device, 'laptop');
});
test('devices that are off or not set up say so', () => {
  const s = walk(boot('laptop', { laptop: { online: false } }), 'T3 Code', 'Settings', 'Runs on: automatic');
  assert.match(view(s).body, /Laptop: off/); assert.match(view(s).body, /Desktop: not set up/); assert.doesNotMatch(view(s).body, /iPhone/, 'a phone cannot do this work');
  assert.match(view(walk(boot('laptop', { laptop: { online: false } }), 'T3 Code', 'Laptop')).body, /Laptop is off/);
});
test('tools that are not running explain why and cannot be messaged', () => {
  const s = walk(boot('laptop', { laptop: on(ai({ ready: false, how: 'Start it first' })) }), 'T3 Code', 'Laptop'); assert.match(view(s).body, /Codex: not running/);
  const r = walk(s, 'Codex'); assert.equal(view(r).body, 'Start it first'); assert.equal(view(r).items.length, 0);
});
test('the first screen is Listen, T3 Code and Ask, and what is not set up says so', () => {
  const s = boot('laptop'); assert.deepEqual(view(s).items.map((i) => i.label), ['Listen', 'T3 Code', 'Ask', 'Maps', 'Notes', 'Options', 'Close G2 Hub']);
  const r = tap(s, 'Ask'); assert.equal(r.effect, null); assert.match(view(r.state).body, /not set up/);
  assert.match(view(withLive(s, heard({ seconds: 125 }))).about, /Listening, 2 min/);
});
test('Code: choose a computer, then only Claude Code, Codex and Antigravity', () => {
  const all = on(ai(), ai({ id: 'dot', name: 'Dot' }), done(), ai({ id: 'gemini', name: 'Antigravity' }), ai({ id: 'claude', name: 'Claude Code' }));
  let s = walk(boot('laptop', { laptop: on(ai()), pc2: all }), 'T3 Code'); assert.deepEqual(view(s).items.map((i) => i.label), ['Laptop', 'Laptop 2', 'Desktop', 'Approvals', 'Settings']);
  assert.match(view(walk(s, 'Desktop')).body, /not set up/);
  s = walk(s, 'Laptop 2'); assert.deepEqual(view(s).items.map((i) => i.label), ['Claude Code', 'Codex', 'Antigravity']);
  assert.equal(screen(walk(s, 'Codex')).device, 'pc2'); assert.equal(best(s, 'talk').id, 'laptop', 'Listen stays on its own computer');
});
test('style switch is saved, double tap goes back, then leaves from home', () => {
  const s = walk(boot('laptop'), 'T3 Code', 'Settings'); const r = tap(s, 'Use phone style');
  assert.equal(r.state.layout, 'phone'); assert.deepEqual(r.effect, { do: 'save', layout: 'phone' });
  const b = update(update(r.state, { type: 'back', now }).state, { type: 'back', now }); assert.equal(screen(b.state).name, 'home');
  assert.equal(update(b.state, { type: 'back', now }).effect.do, 'exit');
});
test('long answers are split without losing words', () => {
  const text = Array.from({ length: 300 }, (_, i) => `word${i}`).join(' ');
  for (const room of Object.values(ROOM)) {
    for (const sample of [text, 'W'.repeat(900), 'WIDE CAPITALS '.repeat(60), 'a\n\n'.repeat(40)]) {
      const all = pages(sample, room);
      assert.equal(all.join(''), sample);
      assert.ok(all.every((p, i) => lineCount(room.spare === 0 ? p : `${p}\n(${i + 1} of ${all.length})`, room) <= room.rows + (p.endsWith('\n') ? 1 : 0)));
    }
  }
});
for (const layout of ['laptop', 'phone']) test(`${layout}: Allow only appears once every line of the request has fitted on the screen`, () => {
  const detail = 'C:/projects/a.txt\n\ntest\n{"Content":"test","Path":"C:/projects/a.txt"}\none\ntwo\nthree\nlast line';
  let s = walk(boot(layout, { laptop: on(ai({ approval: need({ detail }) })) }), 'T3 Code', 'Approvals', 'Codex');
  let seen = '';
  for (;;) {
    assert.ok(lineCount(view(s).body, ROOM.approve) <= ROOM.approve.rows, view(s).body);
    seen += view(s).body;
    if (view(s).items[1].label === 'Allow once') break;
    s = walk(s, 'Read more');
  }
  assert.match(seen, /last line/); assert.match(seen, /Folder: C:\/work/);
});
for (const layout of ['laptop', 'phone']) test(`${layout}: read any session, continue only one from the glasses`, () => {
  let s = back(walk(boot(layout), 'T3 Code', 'Laptop', 'Codex'));
  let r = tap(s, 'Sessions'); assert.deepEqual(r.effect, { do: 'sessions', device: 'laptop', agent: 'codex' }); assert.match(view(r.state).body, /Loading/);
  const long = 'A very long session title that would never fit in the narrow list on the left side of the lens at all';
  s = update(r.state, { type: 'data', key: 'sessions:laptop:codex', value: [{ id: 'a', title: long, folder: 'codex', mine: true }, { id: 'b', title: 'Desktop', folder: 'app', mine: false }] }).state;
  assert.equal(view(s).items.length, 2); assert.ok(view(s).items[0].label.length <= 64);
  r = tap(s, view(s).items[0].label); assert.deepEqual(r.effect, { do: 'history', device: 'laptop', agent: 'codex', id: 'a' });
  assert.deepEqual(tap(r.state, 'Continue').effect, { do: 'open', device: 'laptop', agent: 'codex', id: 'a' });
  assert.equal(screen(tap(r.state, 'Continue').state).name, 'chat');
  const other = tap(s, 'Desktop').state;
  assert.ok(!view(other).items.some((i) => i.label === 'Continue'));
  const filled = update(other, { type: 'data', key: 'history:laptop:codex:b', value: 'You: hi' }).state; assert.match(view(filled).body, /You: hi/);
});
const heard = (o) => ({ live: { on: true, demo: false, kept: true, cues: true, paused: false, hearing: true, finishing: false, seconds: 60, problem: '', thinking: false, lines: [], partial: '', cards: [], note: '', label: '', ...o }, setup: '' });
const withLive = (s, value) => update(s, { type: 'data', key: 'live:laptop', value }).state;
const qa = (n, more) => ({ kind: 'answer', n, title: `Question ${n}?`, text: `Answer ${n}.`, more: '', source: '', done: true, age: 1, ...more });
const cue = (n, more) => qa(n, { kind: 'cue', title: `Cue ${n}`, text: `Meaning ${n}.`, ...more });
const said = (...t) => t.map((text, n) => ({ n, text }));
const inClass = (o, layout = 'laptop') => withLive(update(boot(layout), { type: 'resume', device: 'laptop', now }).state, heard(o));
const swipe = (s, by) => update(s, { type: 'swipe', by, now });
test('Listen starts by itself; not set up opens its menu and never the microphone; a running one just opens', () => {
  const r = tap(withLive(boot('laptop'), { live: null, setup: '' }), 'Listen'); assert.deepEqual(r.effect, { do: 'live', device: 'laptop', what: 'start' }); assert.equal(screen(r.state).name, 'liveview');
  const no = tap(withLive(boot('laptop'), { live: null, setup: 'No listener.' }), 'Listen'); assert.equal(no.effect.what, undefined); assert.match(view(no.state).body, /No listener/); assert.equal(tap(no.state, 'Start listening').effect, null);
  assert.equal(tap(boot('laptop'), 'Listen').effect.what, undefined, 'not known yet: look first');
  const on2 = tap(withLive(boot('laptop'), heard({})), 'Listen'); assert.equal(on2.effect.what, undefined); assert.equal(screen(on2.state).name, 'liveview');
});
test('Listen shows the answer and film subtitles in one frame, and new words never redraw the screen', () => {
  const none = inClass({}), full = inClass({ cards: [qa(0), cue(1), qa(2, { text: 'long words '.repeat(80) })], lines: said('So why are leaves green?', 'many words '.repeat(60)), partial: 'and then' });
  assert.match(view(none).now.title, /Answers show up here/); assert.deepEqual(shape(full), shape(none)); assert.deepEqual(shape(inClass({ cards: [cue(1)] })), shape(none), 'nor does a word card');
  const v = view(full).now; assert.equal(v.title, 'Question 2?'); assert.match(v.answer, /^long words/); assert.match(v.subs[1], /and then$/);
  assert.ok(lineCount(v.answer, ROOM.answer) <= ROOM.answer.rows); for (const row of v.subs) assert.equal(lineCount(row, ROOM.words), 1);
  for (const b of boxes(full)) assert.ok(b.xPosition >= 0 && b.xPosition + b.width <= 576 && b.yPosition + b.height <= 288); assert.equal(boxes(full).filter((b) => b.isEventCapture).length, 1);
  const subs = boxes(full).filter((b) => b.content.includes(v.subs[1])); assert.equal(subs.length, 1); assert.ok(subs[0].content.includes(v.subs[0]), 'both rows in one box: as two, one line stood there twice for a moment'); assert.equal(subs[0].borderWidth, 1);
  assert.ok(lineCount(subs[0].content, { width: subs[0].width - 2 * subs[0].paddingLength - 2 }) <= 2, 'the rows fit in their frame');
  const old = inClass({ cards: [qa(0, { age: 900 })], lines: said('Still talking.') }); assert.deepEqual([view(old).now.answer, view(old).now.subs[1]], ['Answer 0.', 'Still talking.'], 'it stays, however long ago'); assert.equal(boxes(old).find((b) => b.containerName === 'answer').textColor, 2, 'old ones are dim');
  assert.match(view(inClass({ hearing: false })).header, /NO SOUND/); assert.match(view(inClass({ paused: true })).header, /^PAUSED/); assert.match(view(inClass({ kept: false })).header, /not kept/); assert.match(view(inClass({ demo: true })).header, /DEMO/);
  assert.match(view(update(none, { type: 'status', device: 'laptop', value: { online: false } }).state).header, /NOT CONNECTED/);
});
test('a word card takes the top line for some seconds and is gone; what is wrong, or what you do, comes first', () => {
  const top = (s) => boxes(s).find((b) => b.containerName === 'header'), with1 = (more, o) => inClass({ cards: [qa(0), cue(1, more)], ...o });
  assert.match(top(with1()).content, /^Cue 1: Meaning 1\.$/); assert.equal(top(with1()).textColor, 4); assert.match(top(with1({ age: 12 })).content, /Listening/); assert.equal(top(with1({ age: 12 })).textColor, 2);
  assert.equal(view(with1()).now.answer, 'Answer 0.', 'the answer stays'); assert.ok(lineCount(top(with1({ text: 'many words '.repeat(60) })).content, { width: 568 }) <= 2);
  for (const o of [{ cues: false }, { problem: 'Hearing stopped.' }, { on: false }]) assert.doesNotMatch(top(with1({}, o)).content, /Cue 1/); assert.match(top({ ...with1(), note: 'Saved' }).content, /Saved/);
});
test('subtitle rows stay where they are while a line grows', () => {
  const l = { lines: said('First line that was said.'), partial: 'the second' }, one = subtitles(l), two = subtitles({ ...l, partial: 'the second one grows' }); assert.equal(one[0], two[0]); assert.match(two[1], /second one grows$/);
});
test('subtitles are hidden only in Options, never by a swipe, and a new talk brings them back', () => {
  const s = inClass({ lines: said('Hello there.') }), o = walk(back(s), 'Options'), r = tap(o, 'Subtitles: on'); assert.equal(r.effect, null, 'never remembered'); assert.equal(view(walk(back(r.state), 'Listen')).now.subs, null);
  for (const by of [1, -1]) assert.equal(swipe(s, by).state.subs, true); assert.equal(start({ devices, prompts: [], subs: false }).subs, true, 'hidden by an older version: back');
  const next = tap({ ...withLive(boot('laptop'), { live: null, setup: '' }), subs: false }, 'Listen'); assert.equal(next.effect.what, 'start'); assert.equal(next.state.subs, true);
});
const up = (s) => swipe(s, -1).state;
test('the words close by themselves; an older answer stays until a newer one came and you had time to read', () => {
  const live = (s, at, more = []) => update(s, { type: 'data', key: 'live:laptop', value: heard({ cards: [qa(0), qa(1), ...more], lines: said('Hello there.') }), now: at }).state;
  const base = inClass({ cards: [qa(0), qa(1)], lines: said('Hello there.') }), w = swipe(base, 1).state; assert.equal(view(live(w, now + 19_000)).now, undefined); assert.ok(view(live(w, now + 21_000)).now);
  const s = up(base), dim = (x) => boxes(x).find((b) => b.containerName === 'answer').textColor === 2; assert.equal(view(s).now.answer, 'Answer 0.'); assert.equal(dim(s), false);
  const later = live(s, now + 21_000); assert.equal(view(later).now.answer, 'Answer 0.', 'nothing newer: it stays'); assert.equal(dim(later), true);
  assert.equal(view(live(s, now + 19_000, [qa(2)])).now.answer, 'Answer 0.'); assert.match(view(live(s, now + 19_000, [qa(2)])).now.mark, /new/); assert.equal(view(live(s, now + 21_000, [qa(2)])).now.answer, 'Answer 2.');
});
test('swipe up goes to older answers, down reads on and ends at the words; nothing else moves, and no redraw', () => {
  const base = inClass({ cards: [qa(0), cue(5), qa(1, { more: 'More about it.', source: 'Biology 3 Oct' })], lines: said('Hello there.') });
  assert.equal(view(base).now.answer, 'Answer 1.\nMore about it.\nFrom: Biology 3 Oct'); assert.equal(view(base).now.mark, '2/2');
  let s = up(base); assert.deepEqual([view(s).now.title, view(s).now.mark], ['Question 0?', '1/2']); assert.deepEqual(shape(s), shape(base)); assert.equal(view(s).now.subs[1], 'Hello there.'); assert.equal(swipe(s, -1).state, s, 'the first one is the end');
  s = withLive(s, heard({ cards: [qa(0), qa(1), cue(2), qa(3)], lines: said('Hello there.') })); assert.equal(view(s).now.title, 'Question 0?', 'a new one never moves what you read'); assert.match(view(s).now.mark, /new +1\/3/);
  s = swipe(swipe(s, 1).state, 1).state; assert.equal(view(s).now.title, 'Question 3?'); assert.doesNotMatch(view(s).now.mark, /new/); s = withLive(s, heard({ cards: [qa(3), qa(4)], lines: said('Hi.') })); assert.equal(view(s).now.title, 'Question 4?', 'at the newest, it follows');
  s = swipe(base, 1).state; assert.match(view(s).body, /Hello there/); assert.equal(swipe(s, 1).state, s, 'a swipe that counts twice does nothing more'); assert.ok(view(up(s)).now); assert.ok(view(press(s).state).now, 'a tap goes back'); assert.ok(view(back(s)).now, 'so does a double tap');
  assert.equal(screen(press(up(base)).state).name, 'livedo', 'a tap opens the short list, wherever you read'); assert.ok(view(swipe(inClass({}), -1).state).now); assert.ok(view(swipe(inClass({}), 1).state).now, 'nothing to look at yet');
});
test('a long answer grows in place and can be read to its end by swiping, page by page', () => {
  const text = `${'long words here '.repeat(60)}THE END`, at = (n) => inClass({ cards: [qa(0), qa(1, { text: text.slice(0, n) })] });
  let was = ''; for (const n of [20, 90, 200]) { const now = view(at(n)).now.answer; assert.ok(now.startsWith(was), 'what is there stays'); was = now; }
  let s = at(9999), seen = ''; for (let i = 0; i < 12; i++) { assert.ok(lineCount(view(s).now.answer, ROOM.answer) <= ROOM.answer.rows); seen += view(s).now.answer; if (/THE END/.test(seen)) break; s = swipe(s, 1).state; }
  assert.match(seen, /^long words[\s\S]*THE END$/); s = up(s); assert.equal(view(s).now.title, 'Question 1?'); for (let i = 0; i < 9 && view(s).now.title !== 'Question 0?'; i++) s = up(s); assert.equal(view(s).now.answer, 'Answer 0.');
});
test('one tap in a talk: a short list, the harmless row first; every stop goes Home', () => {
  const s = inClass({ lines: said('Hello there.') }), l = press(s); assert.equal(l.effect, null, 'a tap by accident changes nothing'); assert.deepEqual(view(l.state).items.map((i) => i.label), ['Go on', 'Stop and save', 'Stop and delete', 'Pause', 'Rest the lens']);
  assert.equal(screen(press(l.state).state).name, 'liveview', 'a second tap is back too'); assert.equal(screen(back(l.state)).name, 'liveview');
  let r = tap(l.state, 'Stop and save'); assert.deepEqual([r.effect.what, r.effect.keep, screen(r.state).name], ['stop', undefined, 'home']); r = tap(l.state, 'Pause'); assert.deepEqual([r.effect.what, r.effect.on, screen(r.state).name], ['pause', true, 'liveview']);
  const p = press(inClass({ paused: true })).state; assert.equal(view(p).items[0].label, 'Go on listening'); assert.equal(tap(p, 'Go on listening').effect.on, false); assert.ok(!view(press(inClass({ demo: true })).state).items.some((i) => /delete|save/.test(i.label)), 'a demo is never saved');
  const idle = (at) => screen(update(l.state, { type: 'data', key: 'live:laptop', value: heard({}), now: at }).state).name; assert.equal(idle(now + 10_000), 'livedo'); assert.equal(idle(now + 60_000), 'liveview', 'left alone, it goes away');
});
test('Stop and delete waits 5 seconds, and one tap takes it back, from the talk and from Home', () => {
  for (const s of [press(inClass({ lines: said('Hello there.') })).state, tap(back(inClass({ lines: said('Hello there.') })), 'Stop or delete').state]) {
    const r = tap(s, 'Stop and delete'); assert.equal(r.effect, null, 'nothing is lost yet'); assert.match(view(r.state).header, /Deleting this session +Tap: cancel/);
    const no = press(r.state); assert.equal(no.state.due, null); assert.equal(no.effect, null); assert.equal(update(no.state, { type: 'due', now: now + 60_000 }).effect, null);
    const done = update(r.state, { type: 'due', now: now + 60_000 }); assert.deepEqual(done.effect, { do: 'live', device: 'laptop', what: 'stop', keep: false });
    const gone = withLive(done.state, heard({ on: false })); assert.deepEqual([screen(gone).name, view(gone).items[view(gone).pick].label], ['home', 'Listen'], 'never slides onto something else');
  }
});
test('Rest the lens: dark while it listens; a new answer lights it for a while; the first touch only lights it', () => {
  const lit = (x) => draw(view(x), x.layout).textObject.filter((b) => b.content.trim()).map((b) => b.content.trim()), at = (x, o) => withLive(x, heard({ lines: said('Hello there.'), ...o }));
  const s = tap(press(inClass({ cards: [qa(0)], lines: said('Hello there.') })).state, 'Rest the lens').state, same = at(s, { cards: [qa(0)] }); assert.deepEqual(lit(same), ['\u25cf'], 'only a dot'); assert.ok(!boxes(same).some((b) => b.borderWidth), 'no frame either');
  assert.ok(lit(at(s, { cards: [qa(0), qa(1)] })).includes('Answer 1.')); assert.deepEqual(lit(at(s, { cards: [qa(0), qa(1, { age: 30 })] })), ['\u25cf']); assert.deepEqual(lit(at(s, { cards: [qa(0), cue(1)] })), ['\u25cf']); assert.match(lit(at(s, { problem: 'Hearing stopped. Starting it again.' }))[0], /Hearing stopped/);
  for (const e of [{ type: 'tap' }, { type: 'back' }, { type: 'swipe', by: 1 }]) { const r = update(same, { ...e, now: now + 5000 }); assert.equal(r.effect, null); assert.equal(screen(r.state).name, 'liveview'); assert.ok(lit(r.state).includes('Answer 0.'), e.type); }
});
test('hold asks for help; double tap never stops by itself; Options has only settings and the note', () => {
  const s = inClass({ lines: said('Hello there.') }); assert.equal(update(s, { type: 'hold', now }).effect.what, 'help'); assert.equal(update(s, { type: 'back', now }).effect, null, 'leaving never stops it');
  const o = walk(back(s), 'Options'); assert.match(view(o).about, /Control it by voice/); assert.ok(!view(o).items.some((i) => /Stop|Pause|delete/.test(i.label))); assert.equal(tap(o, 'Word cards: on').effect.on, false);
  assert.ok(!view(o).items.some((i) => /^Mic/.test(i.label)), 'always the microphone of the glasses');
  assert.deepEqual(view(s).menu.map((i) => i.label), ['Ask about this']); assert.equal(update(s, { type: 'menu', label: 'Gone', now }).effect, null);
});
test('"Hey Alt" is off until you turn it on, and is remembered', () => {
  assert.equal(boot('laptop').hey, false); const r = tap(walk(withLive(boot('laptop'), { live: null, setup: '' }), 'Options'), 'Hey Alt: off'); assert.deepEqual(r.effect, { do: 'save', hey: true }); assert.equal(r.state.hey, true); assert.equal(start({ devices, prompts: [], hey: true }).hey, true);
  assert.ok(!view(walk(boot('laptop'), 'T3 Code', 'Settings')).items.some((i) => /^Name/.test(i.label)), 'no name to choose while it is off');
});
test('every page of the note can be reached', () => {
  let s = walk(back(inClass({ note: `# Plants\n\n**All about plants.**\n${Array.from({ length: 12 }, (_, i) => `- note ${i} ${'x '.repeat(40)}`).join('\n')}` }, 'phone')), 'Options', 'Note so far'); assert.match(view(s).body, /^Plants\n\nAll about plants/); let all = '';
  for (let i = 0; i < view(s).count; i++) { assert.ok(lineCount(view(s).body, ROOM.full) <= ROOM.full.rows); all += view(s).body; s = swipe(s, 1).state; } assert.match(all, /note 11 /);
});

const inChat = (o) => walk(boot('laptop', { laptop: on(ai(o)) }), 'T3 Code', 'Laptop', 'Codex');
const news = (s, o) => update(s, { type: 'status', device: 'laptop', value: on(ai(o)) }).state;
const boxes = (s) => draw(view(s), s.layout).textObject;
const shape = (s) => boxes(s).map((t) => [t.containerID, t.xPosition, t.yPosition, t.width, t.height].join());
test('a chat looks like a chat: bubble at the right edge, answer, and a bar that takes the taps', () => {
  const s = inChat({ status: 'done', asked: 'Fix the login bug', reply: 'Fixed.' }), all = boxes(s), get = (n) => all.find((t) => t.containerName === n);
  assert.equal(get('asked').xPosition + get('asked').width, 576); assert.equal(get('asked').content, 'Fix the login bug');
  assert.equal(get('body').content, 'Fixed.'); assert.match(get('bar').content, /Tap to talk to Codex/);
  assert.deepEqual(all.filter((t) => t.isEventCapture).map((t) => [t.containerName, t.content]), [['touch', ' ']], 'only an empty box may take touches: the glasses bounce it on every swipe');
  assert.equal(boxes(inChat()).some((t) => t.containerName === 'asked'), false, 'no empty bubble');
  for (const t of boxes(inChat({ asked: 'W'.repeat(500) }))) assert.ok(t.xPosition >= 0 && t.xPosition + t.width <= 576 && t.yPosition + t.height <= 288);
});
test('a growing answer keeps every box still; only a new question moves them', () => {
  const s = inChat({ status: 'busy', asked: 'hi', reply: 'a' });
  assert.deepEqual(shape(news(s, { status: 'busy', asked: 'hi', reply: 'word '.repeat(300) })), shape(s));
  assert.notDeepEqual(shape(news(s, { status: 'busy', asked: 'a longer question', reply: '' })), shape(s));
});
test('a long answer fits, and swiping reads all of it and stops at the ends', () => {
  const reply = Array.from({ length: 200 }, (_, i) => `word${i}`).join(' ');
  let s = inChat({ status: 'done', asked: 'hi', reply }), seen = '';
  for (let i = 0; i < view(s).count; i++) { assert.ok(lineCount(view(s).body, ROOM.chat) <= ROOM.chat.rows); seen += view(s).body; if (i < view(s).count - 1) s = update(s, { type: 'swipe', by: 1, now }).state; }
  assert.equal(seen, reply); assert.equal(update(s, { type: 'swipe', by: 1, now }).state.stack.at(-1).page, view(s).count - 1);
  for (let i = 0; i < 99; i++) s = update(s, { type: 'swipe', by: -1, now }).state; assert.match(view(s).body, /^word0 /);
});
test('tap to talk: tap, speak, tap, read it, tap to send', () => {
  let r = press(inChat()); assert.deepEqual(r.effect, { do: 'talk', what: 'start', device: 'laptop', agent: 'codex' });
  assert.match(view(r.state).chat.bar, /Starting/); assert.equal(press(r.state).effect, null, 'nothing to finish before the microphone is on');
  let s = update(r.state, { type: 'talk', value: { phase: 'listening', text: 'run the' } }).state;
  const before = shape(s); s = update(s, { type: 'talk', value: { phase: 'listening', text: 'run the tests '.repeat(60) } }).state;
  assert.deepEqual(shape(s), before, 'new words must not redraw the screen'); assert.ok(lineCount(view(s).chat.said, ROOM.said) <= ROOM.said.rows);
  r = press(s); assert.equal(r.effect.what, 'finish'); assert.equal(press(r.state).effect, null, 'nothing is sent while checking');
  s = update(r.state, { type: 'talk', value: { phase: 'ready', text: 'run the tests' }, settle: true, now }).state;
  assert.equal(update(s, { type: 'tap', now: now + 100 }).effect, null, 'an early tap must not send unread words');
  r = press(s); assert.deepEqual(r.effect, { do: 'send', device: 'laptop', agent: 'codex', text: 'run the tests' }); assert.equal(r.state.talk, null);
});
test('double tap while talking throws the words away and stays in the chat', () => {
  const r = update(press(inChat()).state, { type: 'back', now: now + 1000 });
  assert.equal(r.effect.what, 'cancel'); assert.equal(r.state.talk, null); assert.equal(screen(r.state).name, 'chat');
});
test('a tap in a chat can open an approval but never answer it', () => {
  let r = press(inChat({ status: 'awaiting', approval: need() }));
  assert.equal(r.effect, null); assert.equal(screen(r.state).name, 'approve'); assert.equal(view(r.state).items[0].label, 'Deny');
  assert.equal(update(r.state, { type: 'tap', now: now + 100 }).effect, null, 'a quick second tap does nothing');
  const talking = update(press(inChat()).state, { type: 'talk', value: { phase: 'listening', text: '' } }).state;
  assert.equal(press(news(talking, { approval: need() })).effect.what, 'finish', 'an approval arriving while you speak changes nothing');
});
test('with no key, or while the AI is working, a tap does nothing and the bar says why', () => {
  const s = update(inChat(), { type: 'status', device: 'laptop', value: { ...on(ai()), voice: 'Add your Gemini key.' } }).state;
  assert.equal(press(s).effect, null); assert.match(view(s).body, /Add your Gemini key/); assert.doesNotMatch(view(s).chat.bar, /talk/);
  assert.equal(press(inChat({ status: 'busy', asked: 'hi' })).effect, null);
});
test('an AI that stops without an answer says so', () => { assert.match(view(inChat({ status: 'done', asked: 'hi' })).body, /without an answer/); });
test('formatting marks are left off the lens, but sums and code words stay', () => {
  const s = inChat({ status: 'done', asked: 'hi', reply: '# Title\n**Bold** and `code` 2*3\n\n\n`★ Note ─────────`\nend' });
  assert.equal(view(s).body, 'Title\nBold and code 2*3\n\n★ Note\nend');
});
test('home says the computer is off, on every row', () => {
  const s = boot('laptop', { laptop: { online: false } }); for (const x of [s, swipe(s, 1).state]) assert.match(view(x).about, /Laptop is off/); assert.match(view(s).right, /Laptop off/);
  assert.match(view(boot('laptop')).about, /Ready/);
});
const done = (o) => ai({ id: 'ask', name: 'Ask', chat: true, quick: true, status: 'done', asked: 'Why green?', reply: 'Chlorophyll.', ...o });
const opened = (s, name = 'Ask') => tap(name === 'Ask' ? s : walk(s, 'T3 Code', 'Laptop'), name);
test('Ask is one chat: opening it again wipes nothing, a tap goes on talking, and swiping up shows what was said before', () => {
  const first = opened(boot('laptop', { laptop: on(done({ status: 'idle', asked: '', reply: '' })) })); assert.deepEqual(first.effect, { do: 'new', device: 'laptop', agent: 'ask', stay: true }, 'only wakes its AI');
  const turns = (o) => done({ turns: 3, began: 7, asked: 'And at night?', reply: 'They rest.', ...o }); let s = update(first.state, { type: 'status', device: 'laptop', value: on(turns()) }).state;
  const again = tap(back(s), 'Ask'); assert.notEqual(again.effect?.stay, undefined); assert.match(view(again.state).body, /They rest/, 'still there'); s = again.state;
  assert.equal(update(s, { type: 'tap', now: now + 90_000 }).effect.what, 'start', 'one tap and you speak'); assert.deepEqual(peek(s), { do: 'thread', device: 'laptop', agent: 'ask', of: '7/3' });
  const list = [{ asked: 'Why green?', reply: 'Chlorophyll.' }, { asked: 'What is it?', reply: 'A pigment. '.repeat(60) }, { asked: 'And at night?', reply: 'They rest.' }]; s = update(s, { type: 'data', key: 'thread:laptop:ask', value: { of: '7/3', list } }).state; assert.equal(peek(s), null, 'asked once, not at every look'); assert.match(view(s).right, /\u25b2/); assert.match(view(s).body, /They rest/);
  const up = (x) => update(x, { type: 'swipe', by: -1, now: now + 91_000 }).state; let u = up(s); assert.equal(view(u).chat.asked, 'What is it?'); assert.match(view(u).body, /pigment/); for (let i = 0; i < 20; i++) u = up(u); assert.equal(view(u).chat.asked, 'Why green?'); assert.match(view(u).body, /Chlorophyll/);
  for (let i = 0; i < 20 && !/They rest/.test(view(u).body); i++) { u = update(u, { type: 'swipe', by: 1, now: now + 92_000 }).state; assert.equal(screen(u).name, 'chat'); } assert.match(view(u).body, /They rest/, 'and down again to the newest');
  // The next question: everything said so far is above it, nothing twice.
  const next = update(up(s), { type: 'status', device: 'laptop', value: on(turns({ status: 'busy', asked: 'Why?', reply: '' })) }).state; assert.equal(view({ ...next, stack: [...next.stack.slice(0, -1), { ...screen(next), page: 0 }] }).before, view(s).before + 1);
  const other = update(s, { type: 'status', device: 'laptop', value: on(done({ turns: 1, began: 9, asked: 'New one', reply: 'Yes.' })) }).state; assert.equal(view(other).before, 0, 'a new chat shows nothing of the old one');
});
test('a chat with an answer you have not seen, or one still coming, is never thrown away', () => {
  for (const o of [{}, { status: 'busy', reply: '' }, { approval: need() }]) assert.equal(opened(boot('laptop', { laptop: on(done(o)) })).effect, null);
  let s = opened(boot('laptop', { laptop: on(done({ status: 'busy', reply: '' })) })).state;
  s = back(s); // left while it was thinking; the answer came later
  s = update(s, { type: 'status', device: 'laptop', value: on(done()) }).state;
  const r = tap(s, 'Ask'); assert.equal(r.effect, null); assert.match(view(r.state).body, /Chlorophyll/);
});
test('Codex and Claude Code keep their thread', () => {
  const s = back(back(opened(boot('laptop', { laptop: on(ai({ status: 'done', asked: 'q', reply: 'r' })) }), 'Codex').state));
  assert.equal(tap(s, 'Codex').effect, null);
});
const hold = (s) => update(s, { type: 'hold', now: now + 1000 }), lift = (s) => update(s, { type: 'lift', now: now + 3000 });
const hears = (s, text = 'why is the sky blue') => update(s, { type: 'talk', value: { ...s.talk, phase: 'listening', text } }).state;
const inGpt = (o) => { const s = inChat(); return { ...update(s, { type: 'status', device: 'laptop', value: on(done({ status: 'idle', asked: '', reply: '', ...o })) }).state, stack: [...s.stack.slice(0, -1), { ...screen(s), agent: 'ask' }] }; };
test('hold to talk: a question AI gets the words when you lift your finger', () => {
  let r = hold(inGpt()); assert.deepEqual(r.effect, { do: 'talk', what: 'start', device: 'laptop', agent: 'ask' });
  const s = hears(r.state); assert.match(view(s).right, /Lift: send/);
  r = lift(s); assert.equal(r.effect.what, 'finish'); assert.equal(r.state.talk.send, true); assert.equal(lift(r.state).effect, null, 'lifting twice sends once');
});
test('hold to talk: works when the first tap already started the microphone', () => {
  let r = hold(press(inGpt()).state); assert.equal(r.effect, null, 'the microphone is not started twice');
  r = lift(hears(r.state)); assert.equal(r.effect.what, 'finish'); assert.equal(r.state.talk.send, true);
});
test('hold to talk: a coding agent shows the words first', () => {
  const r = lift(hears(hold(inChat()).state)); assert.equal(r.effect.what, 'finish'); assert.equal(r.state.talk.send, false);
});
test('hold to talk: letting go before the microphone is on loses nothing: it listens, and a tap sends', () => {
  const r = lift(hold(inGpt()).state); assert.equal(r.effect, null); assert.equal(r.state.talk.phase, 'starting'); const s = hears(r.state, ''); assert.match(view(s).chat.bar, /Listening.*tap to send/); now += 5000; const t = press(hears(s)); assert.equal(t.effect.what, 'finish'); assert.equal(t.state.talk.send, true);
});
test('hold to talk: never answers an approval, interrupts a reply, or works outside a chat', () => {
  assert.equal(hold(inGpt({ approval: need() })).effect, null); assert.equal(hold(inGpt({ status: 'busy' })).effect, null);
  assert.equal(hold(boot('laptop')).effect, null); assert.equal(lift(inGpt()).effect, null);
  assert.equal(lift(hears(press(inGpt()).state)).effect, null, 'a plain tap still ends with a tap');
  const quick = press(hears(press(inGpt()).state)); assert.equal(quick.state.talk.send, true, 'in Ask the second tap sends');
});
test('a fresh app starts on a computer that is set up, not just the first in the list', () => {
  assert.equal(start({ devices: [{ id: 'hp', name: 'HP' }, { id: 'dell', name: 'Dell', url: 'x' }], prompts: [] }) && best(start({ devices: [{ id: 'hp', name: 'HP' }, { id: 'dell', name: 'Dell', url: 'x' }], prompts: [] }), 'talk').id, 'dell');
  assert.equal(best(start({ devices: [{ id: 'hp', name: 'HP' }], prompts: [] }), 'talk').id, 'hp');
});
const says = (ms, can = {}) => ({ online: true, ms, can: { talk: true, ask: true, maps: true, ...can }, agents: [ai({ id: 'ask', name: 'Ask', quick: true })] });
const hear = (s, device, value) => update(s, { type: 'status', device, value }).state;
test('a main computer: everything new starts there, but a talk that is on stays where it is', () => {
  const main = (ms, can) => ({ ...says(ms, can), main: true }); let s = hear(hear(start({ devices: devices.slice(0, 2), prompts: [] }), 'laptop', says(5)), 'pc2', main(300)); assert.equal(best(s, 'ask').id, 'pc2');
  s = hear(s, 'pc2', { online: false }); assert.equal(best(s, 'ask').id, 'laptop', 'off: the other one'); const talk = { ...s, data: { ...s.data, 'live:laptop': { live: { on: true } } } };
  s = hear(s, 'pc2', main(300)); assert.equal(best(s, 'ask').id, 'pc2', 'back: the main one again'); assert.equal(best(hear(talk, 'pc2', main(300)), 'talk').id, 'laptop'); assert.equal(best(hear(s, 'pc2', main(5, { ask: false })), 'ask').id, 'laptop', 'it cannot do it');
  assert.equal(best({ ...s, device: 'laptop' }, 'ask').id, 'laptop', 'the one you picked yourself wins');
});
test('automatic: the first choice is the quickest one, and then it stays there: speed alone never moves it', () => {
  let s = hear(hear(start({ devices: devices.slice(0, 2), prompts: [] }), 'laptop', says(300)), 'pc2', says(40));
  assert.equal(best(s, 'talk').id, 'pc2', 'the quickest, though the other one answered first'); assert.equal(best(s, 'maps').id, 'pc2');
  for (const ms of [400, 900, 60, 700]) { s = hear(hear(s, 'pc2', says(ms)), 'laptop', says(5)); assert.equal(best(s, 'talk').id, 'pc2', `it stays, also at ${ms} ms`); }
  s = hear(s, 'pc2', { online: false }); assert.equal(best(s, 'talk').id, 'laptop', 'gone: the other takes over');
  s = hear(s, 'pc2', says(1)); assert.equal(best(s, 'talk').id, 'laptop', 'and keeps it: no hopping back');
});
test('automatic: a connection that is really bad for a while does move it, one slow moment does not', () => {
  let s = hear(hear(start({ devices: devices.slice(0, 2), prompts: [] }), 'laptop', says(20)), 'pc2', says(200)); assert.equal(best(s, 'ask').id, 'laptop');
  for (let i = 0; i < 4; i++) s = hear(s, 'laptop', says(2500)); assert.equal(best(s, 'ask').id, 'laptop'); s = hear(s, 'laptop', says(100)); for (let i = 0; i < 4; i++) s = hear(s, 'laptop', says(2500)); assert.equal(best(s, 'ask').id, 'laptop', 'the count starts again');
  s = hear(s, 'laptop', says(2500)); assert.equal(best(s, 'ask').id, 'pc2', 'five in a row'); for (let i = 0; i < 6; i++) s = hear(s, 'pc2', says(3000)); assert.equal(best(s, 'ask').id, 'pc2', 'both bad: moving helps nobody');
});
test('automatic: one computer for everything, and all of it moves together', () => {
  const all = (s) => ['talk', 'ask', 'maps'].map((j) => best(s, j).id).join(' ');
  let s = hear(hear(start({ devices: devices.slice(0, 2), prompts: [], using: { talk: 'laptop', ask: 'pc2', maps: 'pc2' } }), 'laptop', says(200)), 'pc2', says(10)); assert.equal(all(s), 'laptop laptop laptop');
  s = hear(s, 'laptop', { online: false }); assert.equal(all(s), 'pc2 pc2 pc2'); s = hear(s, 'laptop', says(5)); assert.equal(all(s), 'pc2 pc2 pc2');
});
test('automatic: after the phone starts the page again it is still the same computer, even if the other answers first', () => {
  let s = start({ devices: devices.slice(0, 2), prompts: [], using: { talk: 'pc2', ask: 'pc2', maps: 'gone' } }); assert.equal(best(s, 'talk').id, 'pc2', 'before any answer');
  s = hear(s, 'laptop', says(5)); assert.equal(best(s, 'talk').id, 'pc2'); s = hear(s, 'pc2', says(500)); assert.deepEqual([best(s, 'talk').id, best(s, 'ask').id], ['pc2', 'pc2']);
  assert.equal(best(start({ devices: devices.slice(0, 2), using: 'x' }), 'talk').id, 'laptop', 'nonsense is ignored');
});
test('automatic: on is not the same as able, for each job apart', () => {
  const s = hear(hear(start({ devices, prompts: [] }), 'laptop', says(300)), 'pc2', says(10, { talk: false, ask: false }));
  assert.deepEqual(['talk', 'ask', 'maps'].map((j) => best(s, j).id), ['laptop', 'laptop', 'laptop'], 'Maps stays with the rest, though the other is quicker');
  const other = hear(s, 'laptop', says(300, { maps: false })); assert.equal(best(other, 'maps').id, 'pc2', 'only what it cannot do goes to the other'); assert.equal(best(other, 'talk').id, 'laptop');
  assert.equal(tap(s, 'Ask').effect?.device ?? screen(tap(s, 'Ask').state).device, 'laptop');
  const mine = { ...s, device: 'pc2' }; assert.equal(best(mine, 'maps').id, 'pc2'); assert.equal(best(mine, 'talk').id, 'laptop', 'your pick cannot, so one that can does');
});
test('automatic: a computer that is already listening keeps the talk; if it dies the pages follow', () => {
  const l = { live: { id: 'x', on: true, seconds: 5, lines: [], cards: [] }, setup: '' };
  let s = hear(hear(start({ devices, prompts: [] }), 'laptop', says(900)), 'pc2', says(10));
  s = update(s, { type: 'data', key: 'live:laptop', value: l }).state; assert.equal(best(s, 'talk').id, 'laptop', 'never moved for speed alone');
  s = { ...s, stack: [{ name: 'home' }, { name: 'live', device: 'laptop' }, { name: 'liveview', device: 'laptop' }] };
  s = update(s, { type: 'moved', from: 'laptop', to: 'pc2', value: l }).state;
  assert.deepEqual(s.stack.map((x) => x.device), [undefined, 'pc2', 'pc2']); assert.equal(s.data['live:laptop'], undefined); assert.equal(best(s, 'talk').id, 'pc2');
});

const t3 = (o) => ai({ id: 't3', name: 'T3 Code', sessions: true, session: 'a', title: 'Fix login', mode: 'auto', waiting: '', ...o });
const listed = (s, ...items) => update(s, { type: 'data', key: 'sessions:laptop:t3', value: items.map((id) => ({ id, title: `Work ${id}`, folder: 'Site', mine: true, waiting: id === 'b' })) }).state;
const status = (s, a) => update(s, { type: 'status', device: 'laptop', value: on(a) }).state;
test('T3 Code: pick a session, talk, and the words go to that session only after a second tap', () => {
  let s = walk(boot('laptop', { laptop: on(t3({ session: '' })) }), 'T3 Code');
  assert.equal(screen(s).name, 'sessions'); s = listed(s, 'a', 'b'); assert.match(view(swipe(swipe(s, 1).state, 1).state).about, /Needs you/);
  const r = tap(s, 'Work a'); assert.deepEqual([r.effect.do, r.effect.id], ['open', 'a']); s = r.state;
  assert.match(view(s).body, /Opening/); assert.equal(press(s).effect, null);
  s = status(s, t3({ status: 'done', asked: 'hi', reply: 'Done it' }));
  assert.match(view(s).header, /Fix login.*auto/); assert.match(view(s).body, /Done it/);
  const talk = press(s); assert.equal(talk.effect.what, 'start');
  s = update(talk.state, { type: 'talk', value: { phase: 'ready', text: 'ship it' } }).state;
  assert.deepEqual(press(s).effect, { do: 'send', device: 'laptop', agent: 't3', session: 'a', text: 'ship it' });
  assert.equal(screen(back(back(s))).name, 'sessions');
});
test('T3 Code: if the computer has another session open, nothing can be said or shown', () => {
  let s = listed(walk(boot('laptop', { laptop: on(t3()) }), 'T3 Code'), 'a', 'b');
  s = status(tap(s, 'Work a').state, t3({ session: 'b', reply: 'other work' }));
  assert.doesNotMatch(view(s).body, /other work/); assert.equal(press(s).effect, null);
  assert.equal(update(s, { type: 'hold', now: now += 1000 }).effect, null);
});
test('T3 Code: an approval opens the approve screen with no countdown; without the pass it only tells you', () => {
  let s = listed(walk(boot('laptop', { laptop: on(t3()) }), 'T3 Code'), 'a');
  s = tap(s, 'Work a').state;
  const no = status(s, t3({ status: 'busy', waiting: 'It needs your OK.' })); assert.match(view(no).body, /needs your OK/); assert.equal(press(no).effect, null);
  s = press(status(s, t3({ status: 'awaiting', approval: need({ secondsLeft: null }) }))).state;
  assert.equal(screen(s).name, 'approve'); assert.doesNotMatch(view(s).header, /left/); assert.match(view(s).body, /npm test/);
  now += 600; assert.deepEqual(tap(s, 'Allow once').effect, { do: 'answer', device: 'laptop', agent: 't3', requestId: 'r1', choice: 'allow' });
});
test('Allow needs a moment to read; "always" appears only when offered, and says how long', () => {
  const ask = (o) => press(status(tap(listed(walk(boot('laptop', { laptop: on(t3()) }), 'T3 Code'), 'a'), 'Work a').state, t3({ status: 'awaiting', approval: need({ secondsLeft: null, ...o }) }))).state;
  assert.deepEqual(view(ask()).items.map((i) => i.label), ['Deny', 'Allow once']); assert.deepEqual(view(ask({ always: 'acceptForSession' })).items.map((i) => i.label), ['Deny', 'Allow once', 'Allow this session']);
  const s = ask({ always: 'acceptAlways' }); assert.equal(update(s, { type: 'tap', index: 1, now: now + 1200 }).effect, null); now += 600; assert.equal(tap(s, 'Allow always').effect.choice, 'always');
});
test('T3 Code: a new chat asks for folder, AI, model and effort, then your words start it; a failure keeps them', () => {
  const r = tap(listed(walk(boot('laptop', { laptop: on(t3({ status: 'busy', reply: 'other work' })) }), 'T3 Code'), 'a'), '+ New chat'); assert.deepEqual(r.effect, { do: 'choices', device: 'laptop' }); assert.match(view(r.state).body, /Loading/);
  const got = (value) => update(r.state, { type: 'data', key: 'choices:laptop', value }).state; assert.match(view(got('It needs the pass.')).body, /needs the pass/);
  const offer = { projects: [{ id: 'p', name: 'Site' }, { id: 'q', name: 'Notes' }], ais: [{ id: 'codex', name: 'Codex', models: [{ id: 'm', name: 'Luna', effort: { id: 'e', now: 'medium', list: [{ id: 'low', name: 'Low' }, { id: 'medium', name: 'Medium' }] } }, { id: 'n', name: 'Plain', effort: null }] }] };
  let s = got(offer); assert.deepEqual([view(s).items.map((i) => i.label), view(s).body], [['Talk', 'AI', 'Model', 'Effort', 'Folder'], 'Codex\nLuna\nMedium\nSite']);
  assert.deepEqual(view(walk(s, 'Model', 'Plain')).items.map((i) => i.label), ['Talk', 'AI', 'Model', 'Folder'], 'no effort to pick, no row for it');
  s = walk(s, 'Effort'); assert.equal(view(s).items[view(s).pick].label, 'Medium', 'you start on the one in use');
  // Long lists start short, the mode is a row when there is a choice, and another computer brings its own list.
  const many = got({ ...offer, ais: [{ ...offer.ais[0], modes: [{ id: 'auto', name: 'Auto' }, { id: 'approval-required', name: 'Asks first' }], models: Array.from({ length: 30 }, (_, i) => ({ id: `m${i}`, name: `Model ${i}`, effort: null })) }] });
  assert.match(view(many).header, /auto/); assert.deepEqual(view(many).items.map((i) => i.label), ['Talk', 'AI', 'Model', 'Folder', 'Mode']); const short = walk(many, 'Model'); assert.equal(view(short).items.length, 12); const all = tap(short, 'All 30 models').state; assert.equal(view(all).items.length, 30); assert.deepEqual(tap(all, 'Model 29').effect, { do: 'save', choice: { model: 'm29' } });
  const asks = tap(walk(many, 'Mode'), 'Asks first').state; assert.match(view(asks).header, /asks first/); assert.equal(screen(tap(asks, 'Talk').state).draft.mode, 'approval-required');
  const two = { ...many, devices: [...many.devices.filter((d) => d.id !== 'hp'), { id: 'hp', name: 'HP', kind: 'laptop' }], status: { ...many.status, hp: on(t3()) } }; assert.equal(view(two).items[1].label, 'Computer');
  const other = tap(walk(two, 'Computer'), 'HP'); assert.deepEqual([other.effect, screen(other.state).name, screen(other.state).device, other.state.stack.length], [{ do: 'choices', device: 'hp' }, 'newchat', 'hp', two.stack.length]);
  const low = tap(s, 'Low'); assert.deepEqual(low.effect, { do: 'save', choice: { effort: 'low' } }); assert.match(view(low.state).body, /Low/);
  assert.match(view({ ...low.state, choice: { ai: 'gone', model: 'gone', folder: 'q' } }).body, /^Codex\nLuna\nMedium\nNotes$/, 'a choice that is no longer offered falls back');
  const talk = tap(low.state, 'Talk'); assert.equal(talk.effect.what, 'start'); s = talk.state;
  assert.match(view(s).header, /New: Luna, Low/); assert.doesNotMatch(view(s).body, /other work/);
  s = press(hears(s, 'fix it')).state; assert.equal(s.talk.send, false, 'a coding AI shows your words first'); s = update(s, { type: 'talk', value: { phase: 'ready', text: 'fix it' }, settle: true, now }).state;
  const go = press(s); assert.deepEqual([go.effect.do, go.effect.text, go.effect.project, go.effect.model, go.effect.effort], ['start', 'fix it', 'p', 'm', 'low']); assert.match(view(go.state).body, /Working/); assert.equal(press(go.state).effect, null, 'never started twice');
  const failed = update(go.state, { type: 'notstarted', now }).state; assert.equal(failed.talk.text, 'fix it'); assert.equal(press(failed).effect.do, 'start');
  const ok = status(update(go.state, { type: 'started', session: 'new' }).state, t3({ session: 'new', reply: 'On it' })); assert.match(view(ok).body, /On it/); assert.equal(screen(back(ok)).name, 'sessions');
});
const layouts = scenes.map(([name, s]) => [name, s, draw(view(s), s.layout)]);
test('every kind of screen fits the lens: inside the edges, at most 8 boxes, one that takes touches, and no text too tall', () => {
  for (const [name, , page] of layouts) {
    const all = page.textObject; assert.ok(all.length <= 8 && all.length + (page.imageObject?.length ?? 0) === page.containerTotalNum, name); assert.equal(all.filter((b) => b.isEventCapture).length, 1, name);
    assert.equal(new Set(all.map((b) => b.containerID)).size, all.length, name);
    for (const b of all) {
      assert.ok(b.xPosition >= 0 && b.xPosition + b.width <= 576 && b.yPosition >= 0 && b.yPosition + b.height <= 288, `${name} ${b.containerName}`);
      assert.ok(b.content.length <= 1000, name);
      const pad = 2 * b.paddingLength + 2 * (b.borderWidth ?? 0); assert.ok(lineCount(b.content, { width: b.width - pad }) * 27 + pad <= b.height + 1, `${name}: ${b.containerName} is too tall`);
    }
  }
});
test('moving through a list only changes words, never the boxes, and follows the chat, not the row', () => {
  const [, s] = scenes.find(([n]) => n === 'chats'), boxesOf = (x) => draw(view(x), x.layout).textObject.map(({ content, ...b }) => b);
  const next = swipe(s, 1).state; assert.deepEqual(boxesOf(next), boxesOf(s)); assert.notEqual(view(next).pick, view(s).pick);
  const mine = view(s).items[view(s).pick].key, list = s.data['sessions:hp:t3'], moved = update(s, { type: 'data', key: 'sessions:hp:t3', value: [{ id: 'new', title: 'New one', folder: 'x' }, ...list] }).state;
  assert.equal(view(moved).items[view(moved).pick].key, mine); assert.equal(update(moved, { type: 'tap', now: now + 1e6 }).effect.id, mine);
  let end = s; for (let i = 0; i < 50; i++) end = swipe(end, 1).state; assert.equal(view(end).items[view(end).pick].label, 'Computers'); for (let i = 0; i < 50; i++) end = swipe(end, -1).state; assert.equal(view(end).pick, 0);
});
test('approving: it starts on Deny, a swipe up never reaches Allow, and reading on goes back to Deny', () => {
  const s = walk(boot('laptop', { laptop: on(ai({ approval: need({ detail: 'x '.repeat(400) }) })) }), 'T3 Code', 'Approvals', 'Codex');
  assert.equal(view(swipe(s, -1).state).pick, 0); const at = swipe(s, 1).state; assert.equal(view(at).items[view(at).pick].label, 'Read more');
  const next = press(at).state; assert.equal(view(next).pick, 0); assert.equal(press(next).effect.choice, 'deny');
});
test('resting on a chat fetches its words once, for the right side', () => {
  const [, s] = scenes.find(([n]) => n === 'chats'), e = peek(s); assert.deepEqual([e.do, e.id], ['history', 'essay']);
  const got = update(s, { type: 'data', key: 'history:hp:t3:essay', value: 'AI: here' }).state; assert.equal(peek(got), null); assert.equal(peek(boot('laptop')), null);
  assert.notEqual(peek(update(got, { type: 'data', key: 'sessions:hp:t3', value: s.data['sessions:hp:t3'] }).state), null, 'a fresh list fetches fresh words');
});
test('when your computer is off, one that is on takes over; T3 Code opens where it is ready', () => {
  let s = boot('laptop', { laptop: { online: false }, pc2: on(done({ status: 'idle' }), t3()) }); assert.match(view(s).right, /on Laptop 2/);
  assert.equal(tap(s, 'T3 Code').effect.device, 'pc2'); assert.equal(tap(s, 'Ask').effect.device, 'pc2');
  s = boot('laptop', { laptop: on(done({ status: 'idle' })), pc2: on(t3()) }); assert.equal(tap(s, 'T3 Code').effect.device, 'pc2'); assert.equal(tap(s, 'Ask').effect.device, 'laptop');
});
test('the street map: wider when fast, never closer because a turn comes, your own zoom stays', () => {
  const [, s] = scenes.find(([n]) => n === 'drive'), at = (togo, speed, more) => zoomOf({ nav: { ...s.nav, at: { ...s.nav.at, togo }, ...more }, here: { ...s.here, speed } });
  assert.equal(at(30, 10), at(2000, 10), 'nothing grows on the way to a turn'); assert.ok(at(2000, 10) < at(2000, 30)); assert.equal(at(100, 10, { swiped: true }), at(2000, 30, { swiped: true }));
  assert.ok(Math.abs(at(1000, 23.9) - at(1000, 24.1)) < 0.1, 'a little faster never makes it jump');
  assert.deepEqual([short('West Lake Street'), short('Invalidenstraße')], ['W Lake St', 'Invalidenstr.']);
  const page = draw(view(s), s.layout); assert.equal(page.imageObject.length, PARTS); for (const i of page.imageObject) assert.ok(i.width <= 288 && i.height <= 144 && i.xPosition + i.width <= 576 && i.yPosition + i.height <= 288);
});
test('the map lies flat: twice as far ahead is twice as high, so nothing looks like a road that runs away from you', () => {
  const across = (metres) => { drawMap(paper(), { here: { lat: 0, lon: 0 }, metresPerPixel: 1.8, car: true, land: field([[[metres * DOT, -900 * DOT], [metres * DOT, 900 * DOT]]], 'primary', 3), way: [] }); const rows = [...Array(MAP.height).keys()].filter((y) => steps()[y * MAP.width + 5]); return { up: MAP.height * 0.8 - (rows[0] + rows.at(-1)) / 2, thick: rows.length }; };
  const near = across(50), far = across(100); assert.ok(Math.abs(far.up - 2 * near.up) <= 1.5, `${near.up}, ${far.up}`); assert.ok(Math.abs(far.thick - near.thick) <= 1, 'and just as thick');
});
// A road north, then a corner to the right: 1 degree is 111 km.
const corner = () => { const M = 1 / 111195, line = [[0, 0], [300 * M, 0], [300 * M, 300 * M]]; return prepare({ by: 'drive', line, steps: [{ at: 0, seconds: 30, say: 'go' }, { at: 1, seconds: 30, say: 'right' }, { at: 2, seconds: 0, say: 'there' }] }); };
const ride = (fixes, until, every = 400) => { const route = corner(), out = []; let f = null, i = 0, last = null, here = null, hereAt = 0; for (let t = 0; t <= until; t += every) { while (i < fixes.length && fixes[i][0] <= t) { const [at, along, more] = fixes[i++]; here = { ...pointAt(route, along), speed: 13, ...more }; hereAt = at; f = follow(route, here, f); } out.push(last = glide(last, { nav: { n: 1, by: 'drive', route, zoom: 2, at: f }, here, hereAt }, t, 0.35)); } return out; };
test('the map glides between two positions, and a corner turns it bit by bit', () => {
  const out = ride([...Array(40)].map((_, i) => [i * 1000, i * 13]), 39_000), steps = out.slice(1).map((x, i) => [x.along - out[i].along, Math.abs(x.heading - out[i].heading), x.scale / out[i].scale]);
  // At the corner it waits a moment for you to really take it; everywhere else every picture moves on.
  for (const [i, [metres, turn, zoom]] of steps.entries()) { if (i < 3) continue; assert.ok((metres > 3 || Math.abs(out[i].along - 300) < 10) && metres < 13, `${metres} m in one picture at ${out[i].along}`); assert.ok(turn < 25, `${turn} degrees in one picture`); assert.ok(zoom > 0.75 && zoom < 1.3, `zoom ${zoom}`); }
  assert.ok(Math.abs(out.at(-1).heading - 90) < 2);
});
test('the glide stops by itself: no new position, a red light, off the route; and it never invents a position for the directions', () => {
  const lost = ride([[0, 0], [1000, 13]], 30_000); assert.ok(lost.at(-1).along < 13 + 13 * 2.6, `${lost.at(-1).along}`); assert.equal(lost.at(-1).rest, true);
  const red = ride([[0, 0], [1000, 13], [2000, 20, { speed: 0 }], [3000, 22, { speed: 0 }], [4000, 19, { speed: 0 }]], 20_000); assert.equal(red.at(-1).along, red.at(-10).along); assert.equal(red.at(-1).rest, true);
  const away = ride([[0, 0], [1000, 13], [2000, 26, { lon: 0.002 }], [3000, 39, { lon: 0.002 }]], 9000).at(-1); assert.equal(away.on, false); assert.equal(away.here.lon, 0.002);
  const mute = ride([...Array(10)].map((_, i) => [i * 1000, i * 13, { speed: -1 }]), 9000); assert.ok(mute.at(-1).along - mute.at(-2).along > 3, 'a phone that does not say its speed');
});
// Real positions, on the route or not: [ms, metres east, metres north, more].
const trace = (by, fixes, until) => { const M = 1 / 111195, line = [[0, 0], [300 * M, 0], [300 * M, 300 * M]], route = prepare({ by, line, steps: [{ at: 0, seconds: 30, say: 'go' }, { at: 1, seconds: 30, say: 'right' }, { at: 2, seconds: 0, say: 'there' }] }), out = []; let f = null, i = 0, last = null, here = null, hereAt = 0; for (let t = 0; t <= until; t += 400) { while (i < fixes.length && fixes[i][0] <= t) { const [at, x, y, more] = fixes[i++]; here = { lat: y * M, lon: x * M, ...more }; hereAt = at; f = follow(route, here, f); } last = glide(last, { nav: { n: 1, by, route, zoom: 2, at: f }, here, hereAt }, t, 0.35); out.push({ ...last, t, x: last.here.lon / M, y: last.here.lat / M }); } return out; };
test('you miss the turn and go straight on: the map does not make the turn without you', () => {
  for (const [by, v] of [['drive', 13], ['walk', 1.4]]) for (const more of [{}, { heading: 0 }]) {
    const from = 300 - v * 10, out = trace(by, [...Array(60)].map((_, i) => [i * 1000, 0, from + i * v, { speed: v, ...more }]), 59_000);
    for (const o of out.slice(3)) { const real = from + o.t / 1000 * v, off = Math.hypot(o.x, o.y - real); assert.ok(off < 30, `${by}: ${off.toFixed(0)} m wrong at ${o.t} ms`); assert.ok(Math.abs(o.heading) < 50, `${by}: turned ${o.heading.toFixed(0)} at ${o.t} ms`); }
    for (const o of out.slice(-8)) { assert.ok(Math.abs(o.heading) < 5, `${by}: still turned ${o.heading.toFixed(0)}`); assert.ok(Math.hypot(o.x, o.y - from - o.t / 1000 * v) < 15); }
  }
});
test('you walk back a bit: the arrow comes with you', () => {
  const north = (i) => (i < 36 ? i * 1.4 : 50 - (i - 36) * 1.4), out = trace('walk', [...Array(57)].map((_, i) => [i * 1000, 0, north(i), { speed: 1.4 }]), 56_000);
  for (const o of out) assert.ok(Math.abs(o.y - north(o.t / 1000)) < 13, `${(o.y - north(o.t / 1000)).toFixed(0)} m at ${o.t} ms`);
  assert.ok(Math.abs(out.at(-1).y - north(56)) < 6, `${out.at(-1).y} not ${north(56)}`);
});
test('a phone that leaves the speed out: it follows from the positions', () => { for (const speed of [null, undefined, -1]) { const out = trace('drive', [...Array(10)].map((_, i) => [i * 1000, 0, i * 13, { speed }]), 9000); assert.ok(out.at(-1).y - out.at(-2).y > 3, String(speed)); } });
test('a swipe zooms the map at once, the zoom by itself takes its time', () => {
  const route = corner(), nav = { n: 1, by: 'drive', route, zoom: 2, at: follow(route, { ...pointAt(route, 100) }) }, s = { nav, here: { ...pointAt(route, 100), speed: 0 }, hereAt: 0 }, one = glide(null, s, 0);
  const swiped = glide(one, { ...s, nav: { ...nav, zoom: 3, swiped: true } }, 400); assert.equal(swiped.scale, 3.6); assert.ok(differs(swiped, one));
  const near = glide(one, { ...s, nav: { ...nav, at: { ...nav.at, togo: 50 } } }, 400); assert.equal(near.scale, one.scale); const fast = glide(one, { ...s, here: { ...s.here, speed: 28 } }, 400); assert.ok(fast.scale > one.scale && fast.scale < 3.6);
});
// A pen that really draws straight lines (soft edges and all), so the tests can look at the dots of the map.
globalThis.Path2D ??= class { moveTo() {} lineTo() {} arc() {} closePath() {} };
function paper(seen = () => {}) {
  const { width: w, height: h } = MAP, data = new Uint8ClampedArray(w * h * 4); let from = [0, 0], to = [0, 0];
  return { lineWidth: 1, clearRect: () => data.fill(0), fillRect() {}, strokeRect() {}, fill() {}, beginPath() {}, moveTo: (...p) => { from = p; }, lineTo: (...p) => { to = p; }, closePath() {}, strokeText() {}, fillText: seen, measureText: (t) => ({ width: t.length * 8 }),
    stroke(path) { if (path) return; const [x0, y0] = from, dx = to[0] - x0, dy = to[1] - y0, l = dx * dx + dy * dy || 1, r = this.lineWidth / 2;
      for (let y = Math.max(0, Math.floor(Math.min(y0, to[1]) - r - 1)); y < Math.min(h, Math.max(y0, to[1]) + r + 1); y++) for (let x = Math.max(0, Math.floor(Math.min(x0, to[0]) - r - 1)); x < Math.min(w, Math.max(x0, to[0]) + r + 1); x++) { let n = 0; for (const a of [0.125, 0.375, 0.625, 0.875]) for (const b of [0.125, 0.375, 0.625, 0.875]) { const k = Math.max(0, Math.min(1, ((x + a - x0) * dx + (y + b - y0) * dy) / l)); if (Math.hypot(x + a - x0 - k * dx, y + b - y0 - k * dy) <= r) n++; } const i = (y * w + x) * 4 + 3; data[i] = Math.max(data[i], n * 255 / 16); } },
    getImageData: (x, y, a, b) => { const part = new Uint8ClampedArray(a * b * 4); for (let j = 0; j < b; j++) part.set(data.subarray(((y + j) * w + x) * 4, ((y + j) * w + x + a) * 4), j * a * 4); return { data: part }; }, createImageData: () => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData() {} };
}
const field = (lines, kind, width) => ({ water: [], names: [], streets: lines.map((line) => ({ kind, width, line })) }), DOT = 1 / 111195;
test('a thin faint street never vanishes, wherever it falls between the dots', () => {
  // A street across your way and one beside it, moved on by a tenth of a dot at a time, on foot and in a car.
  for (const car of [false, true]) for (let i = 0; i < 30; i++) {
    drawMap(paper(), { here: { lat: i * 0.1 * DOT, lon: i * 0.1 * DOT }, metresPerPixel: 0.9, car, land: field([[[40 * DOT, -300 * DOT], [40 * DOT, 300 * DOT]], [[-300 * DOT, 45 * DOT], [300 * DOT, 45 * DOT]]], 'path', 1), way: [] });
    const map = steps(), lit = (x, y) => [-3, -2, -1, 0, 1, 2, 3].some((d) => map[(y + d) * MAP.width + x] === 1), row = [...Array(MAP.height).keys()].find((y) => map[y * MAP.width + 10]);
    assert.ok(row > 0, `gone at ${i / 10} (${car})`); for (let x = 5; x < 60; x++) assert.ok(lit(x, row), `a hole at ${x} (${i / 10}, ${car})`);
  }
});
test('only whole steps of the lens reach the glasses: streets 1 and 2, your way 5 with an edge of 3', () => {
  const route = corner(), m = glide(null, { nav: { n: 1, by: 'drive', route, zoom: 1, at: follow(route, pointAt(route, 100)) }, here: { ...pointAt(route, 100), speed: 5 }, hereAt: 0 }, 0);
  drawMap(paper(), mapOf({ nav: { by: 'drive', route, to: { lat: 1, lon: 1 }, at: null } }, field([[[-0.01, 0.0004], [0.01, 0.0004]]], 'secondary', 3), m)); const used = new Set(steps());
  assert.deepEqual([...used].filter((v) => ![0, 1, 2, 3, 5].includes(v)), []); assert.ok(used.has(5) && used.has(2));
});
test('the faster you drive, the fewer side streets, and they do not come and go', () => {
  const side = [...Array(24)].map((_, i) => [[(i * 12 - 100) * DOT * 3, -900 * DOT], [(i * 12 + 60) * DOT * 3, 900 * DOT]]), land = { water: [], names: [], streets: [...side.map((line) => ({ kind: 'minor', width: 2, line })), { kind: 'motorway', width: 3, line: [[-3000 * DOT, 30 * DOT], [3000 * DOT, 30 * DOT]] }] };
  const look = (fast, kept) => drawMap(paper(), { here: { lat: 0, lon: 0 }, metresPerPixel: 3, car: true, fast, land, way: [], kept });
  const fast = look(1); assert.ok(fast.rank < 4, 'side streets at full speed'); assert.ok(steps().includes(2), 'the motorway stays');
  assert.equal(look(1, fast).rank, fast.rank, 'the same place looks the same'); const few = { ...land, streets: land.streets.slice(-1) }; assert.equal(drawMap(paper(), { here: { lat: 0, lon: 0 }, metresPerPixel: 1, car: true, fast: 0, land: few, way: [] }).rank, 5);
  assert.equal(drawMap(paper(), { here: { lat: 0, lon: 0 }, metresPerPixel: 3, car: false, land, way: [] }).rank, 5, 'on foot everything stays');
});
test('fast: only the name of your next street, and the names do not blink around that speed', () => {
  const land = { water: [], streets: [], names: ['Side', 'Next'].map((name, i) => ({ name, width: 3, line: [[(40 + 60 * i) * DOT, -200 * DOT], [(40 + 60 * i) * DOT, 200 * DOT]] })) };
  const look = (fast, kept) => { const seen = []; const k = drawMap(paper((t) => seen.push(t)), { here: { lat: 0, lon: 0 }, metresPerPixel: 1.8, car: true, fast, next: 'Turn left onto Next', land, way: [], kept }); return [seen.sort().join(), k]; };
  assert.equal(look(0)[0], 'Next'); const [seen, kept] = look(0.75); assert.equal(seen, 'Next'); assert.equal(look(0.6, kept)[0], 'Next', 'a little slower'); const none = (fast, kept) => { const seen = []; const k = drawMap(paper((t) => seen.push(t)), { here: { lat: 0, lon: 0 }, metresPerPixel: 1.8, car: true, fast, land, way: [], kept }); return [seen.join(), k]; };
  assert.notEqual(none(0.6)[0], ''); const [quiet, quick] = none(0.75); assert.equal(quiet, ''); assert.equal(none(0.6, quick)[0], '', 'a little slower'); assert.notEqual(none(0.4, quick)[0], '');
});
test('pictures go out evenly, and on a slow link it rests', () => { assert.equal(evenly([]), 10); assert.equal(evenly([200, 210, 220, 900]), 230); assert.equal(evenly([600, 600, 600]), 800); });
test('a street name stays on its spot while the map moves under it', () => {
  const M = 1 / 111195, land = { streets: [], water: [], buildings: [], names: [{ name: 'Cross', width: 3, line: [[50 * M, -100 * M], [50 * M, 100 * M]] }] }, route = corner(), seen = []; let kept = new Map();
  const pen = paper((t, x, y) => seen.push([x, y]));
  for (const heading of [0, 20]) for (const along of [0, 10, 20]) { const spot = kept.get('Cross'); kept = drawMap(pen, mapOf({ nav: { by: 'drive', route, to: { lat: 1, lon: 1 }, at: null } }, land, { along, here: pointAt(route, along), heading, scale: 1.1 }, kept)); if (spot) assert.ok(apart(spot, kept.get('Cross')) < 0.5); }
  assert.ok(seen[2][1] > seen[0][1], 'it comes closer');
});
test('the pretend trip is a drive when you drive, from a landmark and never from where you are', () => {
  const [, s] = scenes.find(([n]) => n === 'maps'), go = (by) => { let x = { ...s, by, stack: s.stack }; const v = view(x), n = v.items.findIndex((i) => i.key === 'pretend'); for (let i = 0; i < Math.abs(n - v.pick); i++) x = swipe(x, Math.sign(n - v.pick)).state; return update(x, { type: 'tap', now: now + 1e6 }).effect; };
  assert.deepEqual([go('drive').by, go('walk').by, go('transit').by], ['drive', 'walk', 'walk']); assert.ok(go('drive').demo.lat > 41 && go('walk').demo.lat > 52);
});

// Leaving, closing and switching (the user, 2026-12-29: "hard and confusing").
const sceneOf = (name) => scenes.find(([n]) => n === name)[1], leave = (s) => update(s, { type: 'back', now: now += 1000 });
test('one double tap goes Home from the main screen of every app, and nothing that runs is stopped by it', () => {
  for (const name of ['talk', 'chats', 'ask', 'maps', 'drive', 'trip-ride', 'talk-options']) { const r = leave(sceneOf(name)); if (name !== 'talk-options') assert.equal(screen(r.state).name, 'home', name); assert.equal(r.effect, null, name); assert.equal(!!r.state.nav, !!sceneOf(name).nav, name); }
  // From the inside of an app it is two, or three from a list inside a page; never a dead end.
  for (const [name, s] of scenes) { let x = { ...s, talk: null }, n = 0; while (screen(x).name !== 'home' && n < 9) { x = leave(x).state; n++; } assert.ok(n <= 3, `${name}: ${n}`); assert.equal(leave(x).effect.do, 'exit', name); }
});
test('Home shows what runs, and one tap goes back to it', () => {
  const t = leave(sceneOf('talk')).state, v = view(t); assert.equal(v.items[v.pick].label, 'Listen'); assert.equal(v.items[1].label, 'Stop or delete'); assert.match(v.right, /Listening/);
  const again = tap(t, 'Listen'); assert.equal(screen(again.state).name, 'liveview'); assert.equal(again.effect.what, undefined, 'it goes on, it does not start again');
  const d = leave(sceneOf('drive')).state, w = view(d); assert.equal(w.items[w.pick].label, 'Maps'); assert.equal(w.items[w.pick + 1].label, 'Stop the route'); assert.ok(view(tap(d, 'Maps').state).map);
  assert.ok(!view(sceneOf('home')).items.some((i) => /^Stop/.test(i.label)), 'nothing runs, nothing to stop');
});
test('stopping from Home stays on Home, and never slides onto something else', () => {
  let r = tap(leave(sceneOf('talk')).state, 'Stop or delete'); assert.equal(r.effect, null); assert.equal(view(r.state).items[view(r.state).pick].label, 'Stop and save'); r = tap(r.state, 'Stop and save'); assert.deepEqual([r.effect.do, r.effect.what], ['live', 'stop']); const l = r.state.data['live:hp'].live;
  const s = update(r.state, { type: 'data', key: 'live:hp', value: { live: { ...l, on: false, finishing: true } } }).state; assert.equal(view(s).items[view(s).pick].label, 'Listen'); assert.match(view(s).about, /Finishing/); assert.doesNotMatch(view(s).right, /Listening/);
  r = tap(leave(sceneOf('drive')).state, 'Stop the route'); assert.equal(r.state.nav, null); assert.equal(screen(r.state).name, 'home'); assert.equal(view(r.state).items[view(r.state).pick].label, 'Maps'); assert.equal(r.effect.do, 'arrived');
});
test('Close closes at once when nothing runs, and asks when something does', () => {
  assert.deepEqual(tap(sceneOf('home'), 'Close G2 Hub').effect, { do: 'exit', now: true });
  for (const n of ['talk', 'drive']) assert.deepEqual(tap(leave(sceneOf(n)).state, 'Close G2 Hub').effect, { do: 'exit', now: false }, n);
});
test('a talk in the background is named on every other screen, with its trouble', () => {
  const t = leave(sceneOf('talk')).state, inMaps = tap(t, 'Maps').state, say = (o) => view({ ...inMaps, data: { ...inMaps.data, 'live:hp': { live: { ...inMaps.data['live:hp'].live, ...o } } } }).right;
  assert.match(say({}), /\u25cf Listening/); assert.match(say({ hearing: false }), /no sound/); assert.match(say({ paused: true }), /paused/); assert.doesNotMatch(say({ on: false }), /Listening|Talk/);
  assert.match(view(update(inMaps, { type: 'status', device: 'hp', value: { online: false } }).state).right, /cut off/);
});
test('no way found: leaving goes back to the places, to try another one', () => {
  const s = sceneOf('drive'), r = leave({ ...s, nav: { ...s.nav, route: null, at: null, why: 'No way there.' } }); assert.equal(screen(r.state).name, 'maps'); assert.equal(r.state.nav, null); assert.equal(r.effect.do, 'arrived');
});
test('through a corner the map keeps moving in small steps, and a new way does not start it over', () => {
  // As the user saw it on 2026-12-29: "stuck" and "like an old video game". A picture takes 185 ms, new words 83 ms in between.
  for (const [by, v] of [['walk', 1.4], ['drive', 6]]) {
    const M = 1 / 111195, route = prepare({ by, line: [[0, 0], [60 * M, 0], [60 * M, 60 * M]], steps: [{ at: 0, seconds: 30, say: 'go' }, { at: 1, seconds: 30, say: 'right' }, { at: 2, seconds: 0, say: 'there' }] }); let last = null, sent = null, f = null, here = null, hereAt = -1, still = 0;
    for (let t = 1000; t < 100_000 / v; t += 268) {
      const now = Math.floor(t / 1000) * 1000; if (now !== hereAt) { hereAt = now; here = { ...pointAt(route, (now - 1000) / 1000 * v), speed: v, accuracy: 5 }; f = follow(route, here, f); }
      const next = glide(last, { nav: { n: 1, by, route, zoom: 1, at: f }, here, hereAt }, t, 0.185); if (last && f.along > 40 && f.along < 80) { if (!sent || differs(next, sent)) { sent = next; still = 0; } else still += 268; /* on foot one dot of the lens is most of a second */ assert.ok(still < (by === 'walk' ? 1700 : 600), `${by}: stuck for ${still} ms`); assert.ok(Math.abs(next.heading - last.heading) < 15, `${by}: ${next.heading - last.heading} degrees at once`); }
      last = next;
    }
  }
  const one = ride([...Array(8)].map((_, i) => [i * 1000, i * 13]), 7000).at(-1), other = { ...corner(), total: 600.5 }, here = { ...pointAt(other, 97), speed: 13 };
  const next = glide({ ...one, heading: 60 }, { nav: { n: 1, by: 'drive', route: other, zoom: 2, at: follow(other, here) }, here, hereAt: 7200 }, 7200, 0.185); assert.ok(next.heading > 39, `it swings to the new way, it does not snap: ${next.heading}`);
});
test('on foot the map follows you when you turn off the way or turn round, and does not stand still on the way', () => {
  // The user, 2026-12-29: "changing directions ... the map gets stuck". It used to face the old way for 13 s, and for good when you turned round.
  const M = 1 / 111195, route = prepare({ by: 'walk', line: [[0, 0], [200 * M, 0], [200 * M, 200 * M]], steps: [{ at: 0, seconds: 150, say: 'go' }, { at: 1, seconds: 150, say: 'right' }, { at: 2, seconds: 0, say: 'there' }] });
  const walk = (turnAt, to, tell = (h) => h) => { let last = null, f = null, here = null, hereAt = -1, sent = null, still = 0; const r = { faced: Infinity, still: 0, wrong: 0 };
    for (let t = 1000; t < (turnAt + 15) * 1000; t += 200) {
      const now = Math.floor(t / 1000) * 1000; if (now !== hereAt) { hereAt = now; const s = now / 1000 - 1, first = Math.min(s, turnAt), then = Math.max(0, s - turnAt), a = to * Math.PI / 180, wobble = [0, 2, 3, 1, -2, -3, -1][s % 7]; here = { lat: (first * 1.4 + Math.cos(a) * then * 1.4 + wobble) * M, lon: (Math.sin(a) * then * 1.4 + wobble / 2) * M, speed: 1.4, accuracy: 6, heading: tell(((s > turnAt ? to : 0) + wobble * 6 + 360) % 360) }; f = follow(route, here, f); }
      last = glide(last, { nav: { n: 1, by: 'walk', route, zoom: 1, at: f }, here, hereAt }, t, 0.185); const off = Math.abs(((last.heading - to + 540) % 360) - 180);
      if (t < turnAt * 1000) { r.wrong = Math.max(r.wrong, Math.abs(((last.heading + 540) % 360) - 180)); if (!sent || differs(last, sent)) { sent = last; still = 0; } else r.still = Math.max(r.still, still += 200); } else if (off < 30) r.faced = Math.min(r.faced, t / 1000 - turnAt);
    } return r; };
  for (const to of [270, 180, 90]) { const r = walk(40, to); assert.ok(r.faced < 8, `${to}: faces your way after ${r.faced} s`); assert.ok(r.wrong < 30, `${to}: turned ${r.wrong} without you`); assert.ok(r.still < 2500, `stood still for ${r.still} ms`); }
  assert.ok(walk(40, 270, () => -1).faced < 12, 'a phone that does not say its direction'); assert.ok(walk(40, 0, (h) => (h + 90) % 360).wrong < 30, 'a phone in the pocket pointing sideways does not turn the map');
});
test('the map is quiet: your way is clear up to just past the next turn, never at full brightness, and at most two names', () => {
  const route = corner(), nav = { by: 'walk', route, to: { lat: 1, lon: 1 }, at: { step: 1 } }, land = { streets: [{ width: 3, line: [[0, -0.01], [0, 0.01]] }], names: [1, 2, 3, 4].map((i) => ({ name: `Road ${i}`, width: 2, line: [[0.0023 + i * 0.0002, -0.004], [0.0023 + i * 0.0002, 0.004]] })) };
  const m = mapOf({ nav }, land, { along: 250, here: pointAt(route, 250), heading: 0, scale: 1 }), end = m.way.at(-1); assert.equal(m.turning, true); assert.ok(Math.abs(end[1] * 111195 - 20) < 1, 'it ends 20 dots round the corner'); assert.deepEqual(m.later[0], end);
  assert.equal(mapOf({ nav: { ...nav, at: { step: 2 } } }, land, { along: 400, here: pointAt(route, 400), heading: 90, scale: 1 }).turning, false, 'no arrowhead where you arrive');
  const names = new Set(); drawMap(paper((t) => names.add(t)), m); assert.ok(names.size > 0 && names.size <= 2, `${names.size} names`); assert.ok(Math.max(...steps()) <= 9, `brightness ${Math.max(...steps())}`);
});
test('on the way the upper half of the view stays empty for the road, and only one line tells of a camera or your speed', () => {
  for (const name of ['drive', 'drive-long', 'trip-walk', 'trip-ride', 'trip-board']) {
    const [, s] = scenes.find(([n]) => n === name), page = draw(view(s), s.layout); assert.equal(page.textObject.find((b) => b.containerName === 'header').content, ' ', name);
    for (const b of [...page.textObject, ...page.imageObject]) if (!['touch', 'header'].includes(b.containerName)) { assert.ok(b.yPosition >= 144, `${name}: ${b.containerName} at ${b.yPosition}`); assert.ok(b.yPosition + b.height <= 288); }
  }
  const [, s] = scenes.find(([n]) => n === 'drive'), m = view(s).map; assert.doesNotMatch(m.then, /\n/); assert.match(m.then, /Camera .* SLOW DOWN to 25/); assert.equal(m.far, false);
  const later = view({ ...s, here: { ...s.here, speed: 5 }, nav: { ...s.nav, at: { ...s.nav.at, togo: 2000 } } }).map; assert.equal(later.far, true, 'a turn far away is dim'); assert.match(view({ ...s, battery: 20 }).right, /20%/, 'a nearly empty battery is still told'); assert.match(view({ ...s, note: 'No connection' }).header, /No connection/);
});
test('subtitles: while a row grows, the words already there never move', () => {
  const [, s] = scenes.find(([n]) => n === 'talk'), key = Object.keys(s.data).find((k) => k.startsWith('live:')), at = (partial) => draw(view({ ...s, data: { ...s.data, [key]: { live: { ...s.data[key].live, lines: [], partial } } } }), s.layout).textObject.find((b) => b.containerName === 'subtitles').content;
  const words = 'so when interest rates go up'.split(' '); let before = at(words[0]); assert.match(before, /^ \nso$/);
  for (let i = 2; i <= words.length; i++) { const now = at(words.slice(0, i).join(' ')); assert.ok(now.startsWith(before), `"${before}" moved to "${now}"`); before = now; }
});
test('the map spends battery only where it helps', () => {
  const nav = (by, togo, misses = 0) => ({ route: { by }, at: { togo, misses } });
  assert.ok(paceMs({ nav: nav('drive', 200) }) < paceMs({ nav: nav('drive', 3000) })); assert.equal(paceMs({ nav: nav('drive', 3000), bending: true }), paceMs({ nav: nav('drive', 200) })); assert.equal(paceMs({ nav: nav('walk', 900, 1) }), paceMs({ nav: nav('walk', 50) }));
  assert.equal(paceMs({ nav: nav('walk', 50), battery: 12 }), 2 * paceMs({ nav: nav('walk', 50), battery: 80 })); assert.ok(paceMs({ nav: nav('walk', 50), mic: true }) >= 500, 'the sound comes first');
});
const say = (s, text, at = now) => update(s, { type: 'order', text, now: at }), tapAt = (s, at) => update(s, { type: 'tap', now: at }), device = (s) => best(s, 'talk').id;
test('voice: stop waits 5 seconds and shows it; one tap takes it back; "don\'t save" said late still counts', () => {
  const [, s] = scenes.find(([n]) => n === 'talk'), id = Object.keys(s.data).find((k) => k.startsWith('live:')).slice(5), r = say(s, "close listening, don't save"); assert.equal(r.effect, null); assert.match(view(r.state).header, /Stopping, not saved +Tap: cancel/);
  assert.equal(update(r.state, { type: 'due', now: now + 4000 }).effect, null); const done = update(r.state, { type: 'due', now: now + 5000 }); assert.deepEqual(done.effect, { do: 'live', device: id, what: 'stop', keep: false }); assert.equal(screen(done.state).name, 'home');
  const no = tapAt(r.state, now + 100); assert.equal(no.state.due, null); assert.equal(no.effect, null); assert.equal(screen(no.state).focus, undefined, 'the tap only cancels'); assert.equal(update(no.state, { type: 'due', now: now + 9000 }).effect, null);
  const late = say(say(s, 'stop listening').state, "don't save", now + 2000); assert.equal(late.state.due.act.keep, false); assert.equal(update(late.state, { type: 'due', now: now + 5000 }).effect, null, 'the 5 seconds start again'); assert.equal(update(late.state, { type: 'due', now: now + 7000 }).effect.keep, false);
  assert.match(say({ ...s, data: {} }, 'stop listening').state.note, /not on/);
});
test('voice: woken by accident, one tap closes it', () => {
  const [, s] = scenes.find(([n]) => n === 'talk'), heard = update(s, { type: 'hears', text: 'close lis' }).state; assert.match(view(heard).header, /Alt: close lis +Tap: cancel/);
  const r = tapAt(heard, now + 5000); assert.equal(r.effect.do, 'unhear'); assert.equal(r.state.hears, null); assert.equal(screen(r.state).focus, undefined);
  const can = { ...s, status: Object.fromEntries(Object.entries(s.status).map(([k, v]) => [k, { ...v, can: { talk: true, ask: true, maps: true } }])) }, wait = say(can, 'wrap this thing up'); assert.equal(wait.effect.do, 'order'); const off = tapAt(wait.state, now + 5000).state; assert.equal(update(off, { type: 'order', text: 'stop listening', sure: true, n: wait.effect.n, now: now + 6000 }).state.due, null, 'a late meaning is dropped');
  assert.ok(update(wait.state, { type: 'order', text: 'stop listening', sure: true, n: wait.effect.n, now: now + 6000 }).state.due);
});
test('voice: goes everywhere, and never answers an approval or speaks to a coding agent', () => {
  const [, s] = scenes.find(([n]) => n === 'drive'), names = (x) => x.state.stack.map((y) => y.name).join(' ');
  assert.equal(names(say(s, 'go home')), 'home'); assert.equal(names(say(s, 'open settings')), 'home settings'); assert.equal(say(s, 'stop the route').state.nav, null); assert.equal(say(s, 'zoom out').state.nav.zoom, s.nav.zoom + 1);
  const zoo = say(s, 'take me to the zoo'); assert.equal(names(zoo), 'home maps places'); assert.deepEqual([zoo.effect.do, zoo.effect.text], ['places', 'the zoo']); assert.equal(say(s, 'walk me to the zoo').state.by, 'walk'); assert.match(say({ ...s, places: [] }, 'take me home').state.note, /No Home saved/);
  const saved = { ...s, places: [{ name: 'My street 1', lat: 1, lon: 2, tag: 'Home' }] }; assert.equal(say(saved, 'take me home').effect.to.name, 'My street 1');
  for (const [name, x] of scenes) for (const text of ['allow it', 'approve', 'yes', 'deny', 'accept always', 'tell Claude to delete the folder', 'the first one', 'open T3 code', 'new chat', 'new chat on the HP', 'go back', 'close the app', 'stop']) { const { effect } = say(x, text); assert.ok(!['answer', 'start', 'open'].includes(effect?.do) && !(effect?.do === 'send' && effect.agent !== 'ask'), `${name}: ${text}`); }
});
test('voice: a new chat on the computer you name; nothing is sent before a tap', () => {
  const t3 = (ready) => ({ online: true, agents: [ai({ id: 't3', name: 'T3 Code', sessions: true, ready })] }), two = [{ id: 'dell', name: 'Dell', url: 'x' }, { id: 'hp', name: 'HP', url: 'y' }];
  const s = hear(hear(start({ devices: two, prompts: [] }), 'dell', t3(false)), 'hp', t3(true)), where = (x) => [screen(x.state).name, screen(x.state).device, x.effect?.do];
  for (const t of ['new chat on the HP', 'new chat on the H P', 'new chat']) assert.deepEqual(where(say(s, t)), ['newchat', 'hp', 'choices'], t);
  const no = say(s, 'new chat on the Dell'); assert.equal(no.state.note, 'Open T3 Code on Dell first'); assert.equal(no.effect, null); assert.match(say(s, 'new chat on the moon').state.note, /No computer called Moon/); assert.equal(say(hear(s, 'hp', { online: false }), 'new chat on the hp').state.note, 'HP is off');
  assert.equal(screen(update(say(s, 'new chat on the HP').state, { type: 'back', now }).state).name, 'home');
});
test('voice without the name: hold, or Even\'s menu, then speak; never on an approval', () => {
  const [, base] = scenes.find(([n]) => n === 'drive'), s = { ...base, status: Object.fromEntries(Object.entries(base.status).map(([k, v]) => [k, { ...v, voice: '', can: { talk: true, ask: true, maps: true } }])) }, go = (x, type, more) => update(x, { type, now, ...more });
  const hear = (x, text) => go(x, 'talk', { value: { ...x.talk, phase: 'listening', text } }).state;
  let r = go(s, 'hold'); assert.deepEqual([r.effect.do, r.effect.what, r.effect.agent], ['talk', 'start', 'hub']); assert.match(view(r.state).header, /Starting/); let x = hear(r.state, 'stop the route'); assert.match(view(x).header, /stop the route/); assert.equal(go(x, 'swipe', { by: 1 }).state, x);
  r = go(x, 'lift'); assert.equal(r.effect.what, 'finish'); assert.equal(r.state.talk.send, true); assert.equal(go({ ...r.state, talk: null }, 'send', { agent: 'hub', device: r.effect.device, text: 'stop the route' }).state.nav, null);
  r = go(go(s, 'hold').state, 'lift'); assert.equal(r.effect, null); assert.equal(go(hear(r.state, 'zoom in'), 'tap').effect.what, 'finish', 'let go too early: a tap ends it');
  assert.ok(view(s).menu.some((m) => m.label === 'Say a command')); r = go(s, 'menu', { label: 'Say a command' }); assert.equal(r.effect.what, 'start'); x = hear(r.state, 'go home'); assert.equal(go(x, 'tap').effect.what, 'finish'); r = go(x, 'back'); assert.equal(r.effect.what, 'cancel'); assert.equal(screen(r.state).name, 'map');
  for (const [name, z] of scenes) if (['approve', 'chat', 'liveview', 'maps'].includes(screen(z).name)) assert.ok(!view(z).menu.some((m) => m.label === 'Say a command'), name);
  const list = { ...s, stack: [{ name: 'home' }, { name: 'approve', device: 'laptop', agent: 'x', requestId: '1', page: 0 }] }; assert.equal(go(list, 'hold').effect, null);
});
test('one tap on the map: a short list; it goes away by itself, and the way goes on under it', () => {
  const s = sceneOf('drive'), l = press(s).state, names = view(l).items.map((i) => i.label); assert.deepEqual(names.slice(0, 3), ['Go on', 'Stop the route', 'Next turns']); assert.ok(names.includes('Another place')); assert.ok(view(press(l).state).map, 'a second tap is the map again');
  const stop = tap(l, 'Stop the route'); assert.deepEqual([stop.state.nav, screen(stop.state).name, stop.effect.do], [null, 'home', 'arrived']);
  const turns = tap(l, 'Next turns').state; assert.equal(view(turns).about, 'Next'); assert.ok(view(press(turns).state).map); const other = tap(l, 'Another place').state; assert.equal(screen(other).name, 'maps'); assert.ok(other.nav);
  const here = (at) => update(l, { type: 'here', here: l.here, now: at }).state; assert.equal(screen(here(now + 3000)).name, 'mapdo'); assert.ok(view(here(now + 60_000)).map); assert.ok(here(now + 3000).nav.at, 'it keeps following you');
  assert.equal(screen(press({ ...s, nav: { ...s.nav, done: true } }).state).name, 'home');
});

const hit = (s, label) => (label ? tap(s, label) : update(s, { type: 'tap', now: now += 2000 }));
const USED = { used: 3, of: 30, plan: { hours: 4, week: 2, month: 1 } }, strongOne = (o) => ai({ id: 'strong', name: 'Ask strong', chat: true, quick: true, canSave: true, strong: USED, ...o });
const MINDS = [{ id: 'muse', name: 'Muse', about: 'Quick, for everyday' }, { id: 'deepseek', name: 'DeepSeek', about: 'Thinks longer' }, { id: 'kimi', name: 'Kimi', about: 'The strongest, and it draws', strong: true }];
const twoAsks = (quick) => boot('laptop', { laptop: on(done({ canSave: true, by: 'muse', models: MINDS, usage: USED, ...quick }), strongOne()) });
// Swiping on past the end of an answer: what you can do with it.
const doList = (s) => { for (let i = 0; i < 8 && screen(s).name !== 'askdo'; i++) s = update(s, { type: 'swipe', by: 1, now: now += 2000 }).state; assert.equal(screen(s).name, 'askdo'); return s; };
const inOne = (s, agent) => ({ ...s, stack: [{ name: 'home', key: 'Ask' }, { name: 'chat', device: 'laptop', agent, page: 0 }] }), names = (s) => view(s).items.map((i) => i.label);
test('Ask: swiping on after an answer opens a short list; a tap on it goes on talking at once; an empty chat talks on the first tap', () => {
  const s = doList(inOne(twoAsks(), 'ask')); assert.deepEqual(names(s), ['Ask more', 'Stronger answer', 'AI: Muse', 'Save', 'New chat']); const more = hit(s, 'Ask more'); assert.equal(screen(more.state).name, 'chat'); assert.deepEqual(more.effect, { do: 'talk', what: 'start', device: 'laptop', agent: 'ask' });
  assert.equal(hit(inOne(twoAsks({ status: 'idle', asked: '', reply: '' }), 'ask')).effect.what, 'start'); assert.equal(hit(inOne(twoAsks({ reply: '', error: 'No answer came.' }), 'ask')).effect.what, 'start', 'after a failure too');
});
test('Ask: a stronger answer comes in the same chat, and the numbers show before you choose', () => {
  let s = doList(inOne(twoAsks(), 'ask')); s = update(s, { type: 'swipe', by: 1, now: now += 2000 }).state; assert.match(view(s).body, /3 of 30/); assert.match(view(s).body, /5 hours 4%, week 2%, month 1%/);
  const r = hit(s, 'Stronger answer'); assert.deepEqual(r.effect, { do: 'send', device: 'laptop', agent: 'ask', model: 'kimi', better: true, text: 'Why green?' }); assert.deepEqual(r.state.stack.map((x) => x.agent ?? x.name), ['home', 'ask']);
  const kimi = (usage) => ({ ...inOne(twoAsks({ by: 'kimi', usage }), 'ask'), model: 'kimi' }); assert.match(view(kimi(USED)).title, /Kimi   3\/30 today, plan 4%/); assert.equal(names(doList(kimi(USED))).includes('Stronger answer'), false);
  assert.match(view(kimi({ used: 0, of: 30, plan: null })).title, /0\/30 today$/, 'unknown is not shown as 0%'); assert.equal(boot('laptop', { laptop: on(done()) }) && names(doList(inOne(boot('laptop', { laptop: on(done()) }), 'ask'))).includes('Stronger answer'), false);
});
test('Ask: delete waits 5 seconds, one tap takes it back, and afterwards nothing of it is on the lens', () => {
  const s = hit(doList(inOne(twoAsks(), 'ask')), 'New chat').state; assert.equal(hit(s).state.due, null); assert.match(view(hit(s).state).body, /Chlorophyll/, 'still there');
  const r = update(s, { type: 'due', now: now + 6000 }); assert.deepEqual(r.effect, { do: 'chat', what: 'delete', device: 'laptop', agent: 'ask' }); assert.equal(screen(r.state).name, 'home'); assert.doesNotMatch(JSON.stringify(r.state.status), /Chlorophyll/);
  assert.deepEqual(hit(doList(inOne(twoAsks(), 'ask')), 'Save').effect, { do: 'chat', what: 'save', device: 'laptop', agent: 'ask' }); assert.ok(names(doList(inOne(twoAsks({ saved: true }), 'ask'))).includes('Saved')); assert.equal(names(doList(inOne(twoAsks({ canSave: false }), 'ask'))).includes('Save'), false);
});
test('a drawing is the page after the words, fits the lens, and leaves with one swipe', () => {
  const s = inOne(twoAsks({ by: 'kimi', status: 'done', asked: 'How far?', reply: '35 metres.', drawing: 2 }), 'ask'); assert.equal(view(s).drawing, undefined); assert.match(view(s).chat.bar, /drawing/); const d = update(s, { type: 'swipe', by: 1 }).state; assert.deepEqual(view(d).drawing, { device: 'laptop', agent: 'ask', n: 2 });
  const p = draw(view(d), 'laptop'); assert.equal(p.imageObject.length, 4); assert.equal(p.containerTotalNum, p.textObject.length + 4); for (const b of p.imageObject) assert.ok(b.width <= 288 && b.height <= 144 && b.xPosition + b.width <= 576 && b.yPosition + b.height <= 288);
  assert.equal(view(update(d, { type: 'swipe', by: -1 }).state).drawing, undefined); assert.deepEqual(names(doList(d)), ['Ask more', 'See the drawing', 'AI: Muse', 'Save', 'New chat']); assert.ok(view(hit(doList(s), 'See the drawing').state).drawing);
});
test('Listen: a strong answer is one choice in the list, only where there is a strong one, and goes on listening', () => {
  const l = withLive(twoAsks(), heard({})), open = (s) => hit({ ...s, stack: [{ name: 'home' }, { name: 'liveview', device: 'laptop' }] }).state; assert.equal(names(open(l))[1], 'Strong answer'); const r = hit(open(l), 'Strong answer'); assert.equal(r.effect.what, 'help'); assert.equal(r.effect.strong, true); assert.equal(screen(r.state).name, 'liveview');
  assert.equal(names(open(withLive(boot('laptop'), heard({})))).includes('Strong answer'), false);
});
test('by voice: ask strong, a stronger answer, save and delete this chat', () => {
  const say = (s, text) => update(s, { type: 'order', text, now: now += 2000 }), s = inOne(twoAsks(), 'ask'); assert.deepEqual(say(s, 'ask strong why the sky is blue').effect, { do: 'send', device: 'laptop', agent: 'ask', model: 'kimi', text: 'why the sky is blue' });
  assert.deepEqual([say(s, 'stronger answer').effect.model, say(s, 'stronger answer').effect.better], ['kimi', true]); assert.equal(say(s, 'save this chat').effect.what, 'save'); assert.equal(say(s, 'delete this chat').state.due.act.what, 'delete'); assert.equal(say(boot('laptop'), 'delete this chat').state.due, null); assert.match(say(boot('laptop'), 'save it').state.note, /no chat/);
});
test('a page ends between two lines, not inside a sum, and nothing is lost', () => {
  const text = 'About 35 metres, and it gets about 5.1 metres high.\n\nSpeed up: 20 x sin 30 = 10 m/s\nTime in the air: 2 x 10 / 9.81 = 2.04 s\nDistance: 17.3 m/s x 2.04 s = 35.3 m\n\nFrom: general knowledge', all = pages(text, ROOM.chat);
  assert.equal(all.join(''), text); assert.ok(all.length > 1); assert.ok(all.some((p) => p.includes('= 35.3 m'))); for (const p of all) assert.ok(lineCount(p, ROOM.chat) <= ROOM.chat.rows);
  assert.match(view(hit(doList(inOne(twoAsks(), 'ask')), 'New chat').state).chat.bar, /cancel/);
});
test('Ask: you pick the AI in one chat, by touch or by voice, and it is remembered', () => {
  const say = (s, text) => update(s, { type: 'order', text, now: now += 2000 }), s = inOne(twoAsks(), 'ask'), empty = inOne(twoAsks({ status: 'idle', asked: '', reply: '' }), 'ask'); assert.match(view(s).title, /^Ask   Muse   plan 4%$/); assert.match(view(empty).chat.bar, /Swipe: other AI/); assert.match(view(empty).body, /Muse\. Quick[\s\S]*month 1%/);
  const list = update(empty, { type: 'swipe', by: 1, now: now += 2000 }).state; assert.deepEqual(names(list), ['Muse', 'DeepSeek', 'Kimi']); const r = hit(list, 'DeepSeek'); assert.deepEqual(r.effect, { do: 'save', model: 'deepseek' }); assert.equal(screen(r.state).name, 'chat'); assert.match(view(r.state).title, /DeepSeek/); assert.equal(hit(r.state).effect.what, 'start', 'the next tap talks');
  const later = hit(doList(s), 'AI: Muse').state; assert.equal(view(later).items[view(later).pick].label, 'Muse'); assert.equal(screen(hit(later, 'Kimi').state).name, 'chat'); assert.match(view(hit(later, 'Kimi').state).body, /Chlorophyll/, 'the chat stays');
  for (const [words, id] of [['use deepseek', 'deepseek'], ['Switch to Deep Seek.', 'deepseek'], ['use Kimi', 'kimi'], ['switch to Kimmy', 'kimi']]) if (id) assert.deepEqual(say(s, words).effect, { do: 'save', model: id }, words);
  const opened = say(s, 'open ask strong'); assert.equal(opened.state.model, 'kimi'); assert.equal(opened.effect.keep?.model ?? opened.effect.model, 'kimi', 'kept too'); assert.match(view(inOne({ ...s, model: start({ devices: s.devices, model: 'deepseek' }).model }, 'ask')).title, /DeepSeek/, 'still there after a restart');
  assert.equal(say(s, 'ask Kimmy why the sky is blue').effect.model, 'kimi'); for (const words of ['use', 'choose the AI', 'which model', 'change the model']) assert.equal(screen(say(s, words).state).name, 'models', words);
  assert.equal(say(s, 'ask Kimi why the sky is blue').effect.model, 'kimi'); assert.equal(say(s, 'ask Kimi why the sky is blue').state.model, undefined, 'only this once'); assert.match(say(s, 'use ChatGPT').state.note, /ChatGPT is not in Ask yet/); assert.equal(say(s, 'use ChatGPT').effect, null);
  assert.match(view(doList(update(boot('laptop', { laptop: on(done({ canSave: true })) }), { type: 'act', act: { do: 'go', to: { name: 'chat', device: 'laptop', agent: 'ask', page: 0 } }, now: now += 2000 }).state)).items.map((i) => i.label).join(), /Ask more/, 'a computer that offers no choice still works');
});

// Somebody who only installed the app: no computer, no set-up.
test('without any computer: Maps comes first and works, nothing is offered that cannot work', () => {
  const s = start({ layout: 'laptop', devices: [{ id: 'none', name: 'No computer' }], prompts: [] }); now = 0;
  assert.deepEqual(view(s).items.map((i) => i.label), ['Maps', 'Web', 'More', 'Close G2 Hub']); assert.match(view(s).body, /Type a place on your phone/);
  const maps = tap(s, 'Maps').state; assert.equal(screen(maps).name, 'maps'); assert.ok(!view(maps).items.some((i) => /^Say/.test(i.label)));
  const hint = tap(maps, 'Type a place'); assert.equal(hint.effect, null); assert.equal(screen(hint.state).name, 'maps', 'the box on the phone stays open'); assert.equal(hint.state.note, 'Type it in G2 Hub on your phone');
  const typed = update(maps, { type: 'send', device: 'none', agent: 'maps', text: 'Field Museum', now: now += 2000 }); assert.deepEqual(typed.effect, { do: 'places', device: 'none', text: 'Field Museum' });
  const web = tap(s, 'Web').state; assert.ok(!view(web).items.some((i) => /^Say/.test(i.label)));
  assert.match(view(tap(s, 'More').state).body, /your own computer and your own AI/); assert.equal(tap(s, 'Close G2 Hub').effect.do, 'exit');
});
test('an own AI has no plan to show, and that is not called unknown', () => {
  const ask = ai({ id: 'ask', name: 'Ask', chat: true, quick: true, by: 'own', usage: null, models: [{ id: 'own', name: 'Claude', about: 'Your own AI' }] }), s = boot('laptop', { laptop: on(ask) }), at = view(update(s, { type: 'move', index: view(s).items.findIndex((i) => i.label === 'Ask'), now: 1 }).state);
  for (const v of [at, view(tap(s, 'Ask').state)]) assert.doesNotMatch(JSON.stringify(v), /[Pp]lan used|undefined|null\b.*%/);
});
test('a name or sign longer than its box is cut, so the lens never shows a scroll bar', () => {
  const name = 'Llanfairpwllgwyngyllgogerychwyrndrobwllllantysiliogogogoch Railway Station and Visitor Centre, north side';
  for (const v of [{ items: [], about: name, body: `${name} `.repeat(6) }, { items: [{ label: name }], pick: 0, about: name, body: `${name} `.repeat(6) }]) for (const t of draw({ header: 'x', right: '', ...v }, 'laptop').textObject) assert.ok(lineCount(t.content, { width: t.width - 8 }) * 27 <= t.height, t.containerName);
});

test('every made-up screen is the one its name says', () => {
  for (const [name, title] of [['talk-options', 'Options'], ['note', 'Listen'], ['notes', 'Notes'], ['maps', 'Maps'], ['homes', 'Homes'], ['web', 'Web'], ['chats', 'T3 Code'], ['ask-models', 'Which AI']]) assert.match(view(sceneOf(name)).title, new RegExp(`^${title}`), name);
});
test('an AI that is not to be had: one tap offers the others, and the one you pick gets the same question', () => {
  const models = [{ id: 'free', name: 'DeepSeek', about: 'Full for 64 minutes', full: true }, { id: 'paid', name: 'Paid', about: 'On your plan' }], a = { id: 'ask', name: 'Ask', chat: true, quick: true, ready: true, status: 'done', asked: 'Why is it so?', reply: '', error: 'DeepSeek is full for 64 minutes.', down: true, by: 'free', models, tool: '', waiting: '', approval: null };
  const s0 = boot('laptop'), s = { ...s0, status: { ...s0.status, laptop: { online: true, agents: [a] } }, stack: [{ name: 'home' }, { name: 'chat', device: 'laptop', agent: 'ask', page: 0 }] };
  assert.match(view(s).body, /DeepSeek is full for 64 minutes/); assert.equal(view(s).chat.bar, 'Tap: ask another AI');
  const list = press(s); assert.equal(list.effect, null, 'no microphone'); assert.equal(screen(list.state).name, 'models'); assert.equal(view(list.state).items[view(list.state).pick].label, 'Paid'); 
  const r = press(list.state); assert.deepEqual([r.effect.do, r.effect.text, r.effect.model], ['send', 'Why is it so?', 'paid']); assert.equal(screen(r.state).name, 'chat'); assert.equal(screen(back(list.state)).name, 'chat');
  const waits = { ...s, status: { ...s.status, laptop: { online: true, agents: [{ ...a, status: 'busy', error: '', down: false, doing: 'DeepSeek is starting...' }] } } }; assert.match(view(waits).body, /DeepSeek is starting/);
});
test('Ask: "More" at the end of the list holds the other AIs, free and paid, by touch and by voice', () => {
  const models = [{ id: 'deepseek', name: 'DeepSeek', about: 'Free, for everyday', free: true }, { id: 'deepseek-paid', name: 'DeepSeek paid', about: 'On your plan', strong: true }, { id: 'muse', name: 'Muse', about: 'Free and very quick', free: true, extra: true }, { id: 'muse-paid', name: 'Muse paid', about: 'On your plan', extra: true }];
  const empty = inOne(twoAsks({ status: 'idle', asked: '', reply: '', by: 'deepseek', models }), 'ask'), swipe = (s, by = 1) => update(s, { type: 'swipe', by, now: now += 2000 }).state, marks = (s) => view(s).items.map((i) => i.mark);
  const list = swipe(empty); assert.deepEqual(names(list), ['DeepSeek', 'DeepSeek paid', 'More']); assert.match(view(list).body, /nothing of your plan/); assert.match(view(swipe(swipe(list))).body, /Muse\nMuse paid/);
  const more = hit(list, 'More'); assert.equal(more.effect, null); assert.deepEqual(names(more.state), ['Muse', 'Muse paid']); assert.equal(screen(back(more.state)).name, 'chat', 'one way back, not two');
  const r = hit(more.state, 'Muse paid'); assert.deepEqual(r.effect, { do: 'save', model: 'muse-paid' }); assert.equal(screen(r.state).name, 'chat'); assert.match(view(r.state).title, /Muse paid/);
  const again = swipe(r.state); assert.deepEqual(marks(again), ['', '', 'now']); assert.equal(view(again).items[view(again).pick].label, 'More', 'it starts where you are'); const inside = hit(again).state; assert.equal(view(inside).items[view(inside).pick].label, 'Muse paid');
  const say = (text) => update(empty, { type: 'order', text, now: now += 2000 }); for (const [words, id] of [['use Muse', 'muse'], ['switch to paid Muse', 'muse-paid'], ['use DeepSeek paid', 'deepseek-paid'], ['use deep seek', 'deepseek']]) assert.deepEqual(say(words).effect, { do: 'save', model: id }, words);
  assert.equal(say('ask paid DeepSeek why the sky is blue').effect.model, 'deepseek-paid'); assert.match(say('use Kimi').state.note, /Kimi is not in Ask yet/);
  // Both DeepSeeks full: one tap still finds one that is not, behind "More", with the same question.
  const full = inOne(twoAsks({ status: 'done', asked: 'Why green?', reply: '', error: 'DeepSeek is full for 3 hours.', down: true, by: 'deepseek', models: models.map((m) => (m.extra ? m : { ...m, full: true })) }), 'ask'), opened = hit(full).state;
  assert.equal(view(opened).items[view(opened).pick].label, 'More'); const sent = hit(hit(opened).state); assert.deepEqual([sent.effect.do, sent.effect.model, sent.effect.text], ['send', 'muse', 'Why green?']);
});
test('Listen: every page of a long answer fits its box with room to spare, and none starts with an empty line', async () => {
  const { scenes } = await import('./scenes.mjs'); let n = 0;
  for (const name of ['talk', 'talk-no-subtitles']) { let s = scenes.find(([x]) => x === name)[1], before = ''; for (let i = 0; i < 6; i++) { const v = view(s).now; if (!v?.answer || v.answer === before) break; before = v.answer; n++; assert.ok(lineCount(v.answer.trimEnd(), { width: 564 }) <= (v.subs ? ROOM.answer.rows : ROOM.answerTall.rows), v.answer); assert.doesNotMatch(v.answer, /^\n/); s = update(s, { type: 'swipe', by: 1, now: (s.seen ?? 0) + 2000 * (i + 1) }).state; } }
  assert.ok(n >= 3, `only ${n} pages seen`);
});
test('The gallery: no two screens share a name, or one picture would quietly replace the other', () => { const names = scenes.map(([n]) => n); assert.deepEqual(names.filter((n, i) => names.indexOf(n) !== i), []); });
test('Ask: the list of AIs opens on the one in use, so a tap by accident never changes to a paid one', () => { const v = view(scenes.find(([n]) => n === 'ask-models')[1]); assert.equal(v.items[v.pick].label, 'DeepSeek'); });
test('Listen: the drawing of an answer is its last page, opens only by your swipe, and its arrival moves nothing', () => {
  const card = (more) => ({ n: 4, kind: 'answer', title: 'Graph of x squared', text: 'A U shape.', more: '', source: '', done: true, age: 1, ...more }), open = (c, s = boot('laptop')) => ({ ...withLive(s, heard({ cards: [c] })), stack: [{ name: 'home' }, { name: 'liveview', device: 'laptop' }] });
  const without = open(card()), s = open(card({ drawing: true })); assert.equal(view(s).drawing, undefined, 'never by itself'); assert.match(JSON.stringify(view(s)), /A U shape/); assert.match(JSON.stringify(view(s)), /drawing/); assert.doesNotMatch(JSON.stringify(view(without)), /drawing/);
  let r = s; for (let i = 0; i < 4 && !view(r).drawing; i++) r = update(r, { type: 'swipe', by: 1, now: now + 1000 * i }).state; const d = view(r).drawing; assert.deepEqual([d?.agent, d?.n, d?.device], ['live', 4, 'laptop']);
  const later = (ms) => update(r, { type: 'data', key: 'live:laptop', value: heard({ cards: [card({ drawing: true })] }), now: now + ms }).state; assert.ok(view(later(40_000)).drawing, 'time to look at it'); assert.equal(view(later(200_000)).drawing, undefined, 'and then the talk again');
  assert.equal(view(update(r, { type: 'swipe', by: -1, now: now + 9000 }).state).drawing, undefined);
});
test('Listen: what you type on the phone is a question for its AI, and never anything else', () => {
  const s = { ...withLive(boot('laptop'), heard({})), stack: [{ name: 'home' }, { name: 'liveview', device: 'laptop' }] }, r = update(s, { type: 'send', device: 'laptop', agent: 'live', text: 'How long is x?', now });
  assert.deepEqual(r.effect, { do: 'live', device: 'laptop', what: 'help', text: 'How long is x?' }); assert.equal(screen(r.state).name, 'liveview');
  assert.equal(update({ ...withLive(boot('laptop'), { live: null, setup: '' }), stack: s.stack }, { type: 'send', device: 'laptop', agent: 'live', text: 'x', now }).effect, null, 'no talk, nothing sent');
});
test('voice: "new chat" in front of Ask starts Ask over, after the 5 seconds to take it back; elsewhere it is a new chat in T3 Code', () => {
  const s = inOne(twoAsks({ turns: 2, began: 1 }), 'ask'), r = update(s, { type: 'order', text: 'new chat', now: now += 2000 }); assert.equal(r.effect, null); assert.deepEqual([r.state.due?.act.what, r.state.due?.act.agent], ['delete', 'ask']); assert.match(view(r.state).chat.bar, /cancel/);
  const home = update({ ...s, stack: [{ name: 'home' }] }, { type: 'order', text: 'new chat', now: now += 2000 }); assert.equal(home.state.due ?? null, null);
});
test('speaking in Ask: the chat stays where it is, and the bar below hears you without drawing the page again', () => {
  const quiet = inGpt({ status: 'done', asked: 'How far?', reply: 'Thirty metres.' }), on = press(quiet); assert.equal(on.effect.what, 'start');
  const s = hears(on.state, ''), v = view(s), long = view(hears(s, 'and how far would it go on the moon '.repeat(12))); assert.equal(v.body, view(quiet).body); assert.equal(v.chat.asked, 'How far?'); assert.equal(v.chat.said, null); assert.match(v.chat.bar, /Listening.*tap to send/);
  assert.ok(lineCount(long.chat.bar, { width: 556 }) === 1 && /on the moon$/.test(long.chat.bar)); assert.equal(long.right, 'Tap: send');
  const frame = (x) => draw(view(x)).textObject.map(({ content, textColor, ...t }) => t); assert.deepEqual(frame(s), frame(quiet)); assert.deepEqual(frame(hears(s, 'hello there')), frame(quiet));
  const coding = hears(press(inChat()).state, 'run the tests'); assert.match(view(coding).chat.said, /run the tests/, 'a coding agent still shows all your words first');
});
test('a server that leads, with the main computer at home behind it: the server first, home as soon as it is gone, and the server again after', () => {
  const up = (more) => ({ online: true, ms: 50, can: { talk: true, ask: true }, agents: [], main: true, ...more }), s = (server, hp) => ({ ...boot(), using: {}, slow: {}, device: undefined, devices: [{ id: 'laptop', name: 'Dell', url: 'https://d' }, { id: 'server', name: 'Azure', url: 'https://a' }, { id: 'hp', name: 'HP', url: 'https://h' }], status: { laptop: up({ main: undefined, ms: 1 }), server, hp } });
  for (const job of ['talk', 'ask']) { assert.equal(best(s(up(), up()), job).id, 'server'); assert.equal(best(s({ online: false }, up()), job).id, 'hp'); } assert.equal(best(s(up({ can: { talk: true, ask: true, browse: false } }), up({ can: { browse: true } })), 'browse').id, 'hp', 'what the server cannot do, home does');
});
