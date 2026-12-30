// The Calendar script against a pretend Google: folders, Docs, a calendar and memory that behave like the real ones.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { cleanPage } from './store.mjs';

function google() {
  let ids = 0, clock = Date.parse('2026-12-29T12:00:00Z'); const files = new Map(), events = new Map(), memory = new Map(), g = { files, events, memory, triggers: [], log: [], mine: [] };
  const list = (all) => { let i = 0; return { hasNext: () => i < all.length, next: () => all[i++] }; };
  const file = (name, text, home, folder) => { const f = { id: `f${++ids}`, name, text, home, folder, at: clock, trashed: false, getId: () => f.id, getName: () => f.name, isTrashed: () => f.trashed, getLastUpdated: () => new Date(f.at), getBlob: () => { g.reads = (g.reads ?? 0) + 1; return { getDataAsString: () => f.text }; }, setContent: (t) => { f.text = t; f.at = clock; }, moveTo: (to) => { f.home = to.id; },
    getFoldersByName: (n) => list([...files.values()].filter((x) => x.folder && x.home === f.id && x.name === n)), getFolders: () => list([...files.values()].filter((x) => x.folder && x.home === f.id)), getFilesByName: (n) => list([...files.values()].filter((x) => !x.folder && x.home === f.id && x.name === n)),
    searchFiles: (q) => { const from = Date.parse(/^modifiedDate > "(\d{4}-\d\d-\d\d)"$/.exec(q)[1]); return list([...files.values()].filter((x) => !x.folder && x.home === f.id && x.at > from)); }, createFolder: (n) => file(n, '', f.id, true), createFile: (n, t) => file(n, t, f.id) }; files.set(f.id, f); return f; };
  const root = file('My Drive', '', '', true), vault = file('vault_g2glasses', '', root.id, true), talks = file('Talks', '', vault.id, true);
  const doc = (f) => ({ getId: () => f.id, getBody: () => ({ getText: () => f.text, setText: (t) => { f.text = t; f.at = clock; } }), saveAndClose() {} });
  const cal = { getId: () => 'cal', createEvent: (title, from, to, o) => { if (g.down) throw new Error('Calendar is busy'); const e = { id: `e${++ids}`, title, from, to, about: o.description, at: clock, getId: () => e.id, getDescription: () => e.about, getLastUpdated: () => new Date(e.at), setDescription: (d) => { e.about = d; e.at = clock; } }; events.set(e.id, e); return e; }, getEventById: (id) => events.get(id) ?? null, getEvents: (from, to) => [...events.values()].filter((e) => e.to > from && e.from < to) };
  const world = { console: { log() {}, warn: (m) => g.log.push(m) }, JSON, Date: class extends Date { constructor(...a) { super(...(a.length ? a : [clock])); } static now() { return clock; } },
    LockService: { getUserLock: () => ({ tryLock: () => true, releaseLock() {} }) }, PropertiesService: { getUserProperties: () => ({ getProperty: (k) => memory.get(k) ?? null, getProperties: () => Object.fromEntries(memory), setProperty: (k, v) => { assert.ok(v.length < 9000, 'Google keeps 9 KB at most'); memory.set(k, v); } }) },
    DriveApp: { getFoldersByName: (n) => list([...files.values()].filter((x) => x.folder && x.name === n)), getRootFolder: () => root, getFileById: (id) => files.get(id), createFolder: (n) => file(n, '', root.id, true) }, DocumentApp: { create: (n) => doc(file(n, '', root.id)), openById: (id) => doc(files.get(id)) },
    CalendarApp: { getCalendarById: () => cal, createCalendar: () => { g.made = (g.made ?? 0) + 1; return cal; }, getDefaultCalendar: () => ({ getEvents: () => g.mine }) },
    ScriptApp: { getProjectTriggers: () => g.triggers, deleteTrigger: (t) => { g.triggers = g.triggers.filter((x) => x !== t); }, newTrigger: (n) => ({ timeBased: () => ({ everyMinutes: (m) => ({ create: () => g.triggers.push({ m, getHandlerFunction: () => n }) }) }) }) } };
  vm.createContext(world); vm.runInContext(readFileSync(new URL('./calendar/g2-notes.gs', import.meta.url), 'utf8'), world);
  return Object.assign(g, { world, later: (min) => { clock += min * 60_000; }, note: (label, name, text) => file(name, text, ([...files.values()].find((f) => f.home === talks.id && f.name === label) ?? file(label, '', talks.id, true)).id), docs: () => [...files.values()].filter((f) => files.get(f.home)?.name === 'G2 notes'), today: () => [...files.values()].find((f) => f.name === 'Today.json') });
}
const started = Date.parse('2026-12-29T11:00:00Z'), page = (note, finished = true) => cleanPage({ started, label: 'Team meeting', note, lines: [{ at: started + 30 * 60_000 }] }, finished), NAME = '2026-12-29 11-00 Team meeting.md';

test('a finished talk becomes one event and one Doc, however often it runs; one still going does not', () => {
  const g = google(), going = g.note('Team meeting', NAME, page('# Launch\n\n- Thursday', false)); g.note('Biology (example)', '2026-12-27 10-00 Biology.md', page('# Made up')); g.note('Team meeting', 'Team meeting.md', '# Team meeting');
  g.world.setUp(); assert.equal(g.triggers.length, 1); assert.equal(g.events.size, 0);
  going.setContent(page('# Launch\n\n- Thursday')); for (let i = 0; i < 4; i++) { g.later(10); g.world.sync(); } g.world.setUp(); assert.equal(g.triggers.length, 1); assert.equal(g.made, 1);
  assert.deepEqual([g.events.size, g.docs().length, g.log], [1, 1, []]); const [e] = g.events.values(); assert.deepEqual([e.title, e.from.toISOString(), e.to - e.from], ['Team meeting', '2026-12-29T11:00:00.000Z', 30 * 60_000]); assert.match(e.about, /docs\.google\.com[\s\S]*- Thursday/); assert.equal(g.docs()[0].text, '# Launch\n\n- Thursday');
});
test('a fix in the Doc reaches the event and Obsidian, and Obsidian keeps its links; a fix in Obsidian reaches the Doc', () => {
  const g = google(), f = g.note('Team meeting', NAME, page('# Launch\n\n- Thursday')); g.world.sync(); g.later(20);
  const [doc] = g.docs(), [e] = g.events.values(); doc.text = '# Launch\n\n- Friday, fixed by another AI'; g.later(1); doc.at = Date.parse('2026-12-29T12:21:00Z'); g.world.sync();
  assert.match(f.text, /^---\ndate[\s\S]*finished: yes\n---\n# Launch\n\n- Friday, fixed by another AI\n\nLabel: \[\[Team meeting\]\]/); assert.match(e.about, /Friday, fixed/); const same = f.text; g.later(10); g.world.sync(); assert.equal(f.text, same);
  f.setContent(f.text.replace('Friday', 'Monday')); g.later(10); g.world.sync(); assert.match(doc.text, /Monday/); assert.match(e.about, /Monday/); assert.equal(g.events.size, 1);
  doc.text = ''; doc.at += 3e6; g.later(10); g.world.sync(); assert.match(f.text, /Monday/, 'an emptied Doc never empties the note');
});
test('when Google is busy it is finished next time, once; what you threw away stays away; a long note fits', () => {
  const g = google(); g.note('Team meeting', NAME, page(`# Long\n\n${'- a point worth keeping\n'.repeat(900)}`)); g.down = true; g.world.sync(); assert.equal(g.events.size, 0); assert.match(g.log[0], /busy/);
  g.down = false; g.later(10); g.world.sync(); assert.deepEqual([g.events.size, g.docs().length], [1, 1]); assert.ok([...g.events.values()][0].about.length < 8000);
  g.events.clear(); g.docs()[0].trashed = true; g.later(10); g.world.sync(); assert.equal(g.events.size, 0);
});
test('when nothing changed it reads no note, so it stays far inside the time Google allows a day', () => {
  const g = google(); for (let i = 10; i < 30; i++) g.note('Team meeting', `2026-12-${i} 11-00 Team meeting.md`, page(`# Day ${i}`)); g.world.sync(); assert.equal(g.events.size, 20);
  g.later(120); g.world.sync(); g.later(10); g.world.sync(); const before = g.reads; g.later(10); g.world.sync(); assert.ok(g.reads - before <= 1, `${g.reads - before} files read`); assert.equal(g.events.size, 20);
});
test('a note that reaches Drive hours late is still found, and one bad note does not hold up the others', () => {
  const g = google(); g.note('Team meeting', NAME, page('# On time')); g.world.sync(); g.later(300); g.world.sync();
  const late = g.note('Biology', '2026-12-29 10-00 Biology.md', page('# Late')); late.at = Date.parse('2026-12-29T10:50:00Z'); const bad = g.note('Biology', '2026-12-29 09-00 Biology.md', page('# Bad')), read = bad.getBlob; bad.getBlob = () => { throw new Error('unreadable'); };
  g.later(10); g.world.sync(); assert.equal(g.events.size, 2); assert.match(g.log.join(), /unreadable/); bad.getBlob = read; g.later(600); g.world.sync(); assert.equal(g.events.size, 3);
});
test('in the wrong Google account it says so and leaves nothing running', () => { const g = google(); [...g.files.values()].find((f) => f.name === 'vault_g2glasses').name = 'other'; assert.throws(() => g.world.setUp(), /right Google account/); assert.equal(g.triggers.length, 0); assert.equal(g.made, undefined); });
test('a fix made in the calendar event reaches Obsidian and the Doc; a stray word there does not', () => {
  const g = google(), f = g.note('Team meeting', NAME, page('# Launch\n\n- Thursday & Friday')); g.world.sync(); g.later(30); const [doc] = g.docs(), [e] = g.events.values(), edit = (t) => { e.about = t; g.later(1); e.at = Date.parse('2026-12-29T12:00:00Z') + Math.random() * 1e6; g.later(10); g.world.sync(); };
  g.world.sync(); const same = f.text; edit(e.about.replace(/\n/g, '<br>').replace('&', '&amp;')); assert.equal(f.text, same, 'only written another way by Google');
  edit(e.about.replace('Thursday', 'Monday')); assert.match(f.text, /- Monday & Friday\n\nLabel: \[\[Team meeting/); assert.equal(doc.text, '# Launch\n\n- Monday & Friday'); assert.match(e.about, /docs\.google\.com[\s\S]*----------\n# Launch/);
  edit('ok'); assert.match(f.text, /Monday/); assert.match(e.about, /Monday/, 'the note is put back'); edit(''); assert.match(f.text, /Monday/); assert.equal(g.log.length, 0);
});
test("today's meetings are written for the laptop: titles, times and names, no addresses", () => {
  const g = google(), at = (h) => new Date(Date.parse('2026-12-29T00:00:00Z') + h * 3.6e6), guest = (name, mail) => ({ getName: () => name, getEmail: () => mail });
  g.mine = [{ isAllDayEvent: () => true }, { isAllDayEvent: () => false, getTitle: () => 'Budget', getStartTime: () => at(13), getEndTime: () => at(14), getGuestList: () => [guest('Priya', 'p@x.com'), guest('', 'tom@x.com')] }];
  g.world.sync(); assert.deepEqual(JSON.parse(g.today().text), [{ title: 'Budget', start: at(13).toISOString(), end: at(14).toISOString(), people: ['Priya', 'tom'] }]);
});
