// G2 notes: puts every finished talk of Listen into your own Google Calendar, with its note as a Google Doc.
// Runs in YOUR Google account, every 10 minutes. No key and no open address is made.
// It also writes the titles, times and names of today's meetings to System/Today.json in your notes folder. During a talk,
// Listen gives the title and names of that one meeting to the AI that writes your answers and notes (OpenCode Go).
// Once: script.google.com, New project, paste all of this, Save, pick "setUp" at the top, Run, and allow it.
// To stop it: run "stop". Your notes, Docs and events stay.
const VAULT = 'vault_g2glasses', NAME = 'G2 talks', DOCS = 'G2 notes';

function setUp() {
  if (!DriveApp.getFoldersByName(VAULT).hasNext()) throw new Error('The folder "' + VAULT + '" is not in this Google Drive. Is this the right Google account?');
  stop();
  calendar();
  ScriptApp.newTrigger('sync').timeBased().everyMinutes(10).create();
  sync();
  console.log('It works. Look for the calendar "' + NAME + '" in Google Calendar.');
}
function stop() { ScriptApp.getProjectTriggers().filter((t) => t.getHandlerFunction() === 'sync').forEach((t) => ScriptApp.deleteTrigger(t)); }

// A calendar of its own, so a note never lands in a meeting other people can open.
function calendar() {
  const own = PropertiesService.getUserProperties(), id = own.getProperty('calendar'), old = id && CalendarApp.getCalendarById(id);
  if (old) return old;
  const made = CalendarApp.createCalendar(NAME, { description: 'Notes from Listen on the glasses. Fix a note in its event or its Google Doc.' });
  own.setProperty('calendar', made.getId());
  return made;
}
const inside = (folder, name) => { const all = folder.getFoldersByName(name); return all.hasNext() ? all.next() : null; };
const parts = (text) => { const m = /^---\n([\s\S]*?)\n---\n([\s\S]*?)(\n\nLabel: \[\[[\s\S]*)?$/.exec(text.replace(/\r\n/g, '\n')); return m && { head: m[1], note: m[2].trim(), foot: m[3] || '\n' }; };
const field = (head, name) => ((new RegExp('^' + name + ': *(.+)$', 'm').exec(head) || [])[1] || '').trim();

function sync() {
  const lock = LockService.getUserLock();
  if (!lock.tryLock(1000)) return;
  try {
    const own = PropertiesService.getUserProperties(), began = Date.now(), found = DriveApp.getFoldersByName(VAULT);
    if (!found.hasNext()) throw new Error('The folder "' + VAULT + '" is not in your Google Drive.');
    const vault = found.next(), talks = inside(vault, 'Talks'), docs = inside(DriveApp.getRootFolder(), DOCS), todo = {};
    try { today(vault); } catch (e) { console.warn('Today: ' + e.message); }
    // Only what changed: Google gives a script limited time a day. A note keeps the time the laptop wrote it, and can reach
    // Drive hours later, so each note of the last 30 days is compared with what is remembered of it.
    const since = began - 30 * 86400000, known = own.getProperties();
    // Google's search is documented for whole days only, so it asks from the day before.
    const changed = 'modifiedDate > "' + new Date(since - 86400000).toISOString().slice(0, 10) + '"', seen = (id) => JSON.parse(known['talk:' + id] || '{}');
    for (const labels = talks && talks.getFolders(); labels && labels.hasNext();) {
      const label = labels.next();
      if (label.getName().includes('(example)')) continue;
      for (const files = label.searchFiles(changed); files.hasNext();) { const f = files.next(); if (seen(f.getId()).at !== f.getLastUpdated().getTime() && /^\d{4}-\d\d-\d\d \d\d-\d\d .+\.md$/.test(f.getName())) todo[f.getId()] = f; }
    }
    for (const files = docs && docs.searchFiles(changed); files && files.hasNext();) { const d = files.next(), id = known['doc:' + d.getId()]; if (id && !todo[id] && seen(id).docAt !== d.getLastUpdated().getTime()) todo[id] = DriveApp.getFileById(id); }
    // A note can also be fixed in its event: some helpers only reach the calendar.
    const mine = {}, cal = known.calendar && CalendarApp.getCalendarById(known.calendar);
    for (const key of Object.keys(known)) if (key.startsWith('talk:')) { const k = JSON.parse(known[key]); if (k.event) mine[k.event] = { id: key.slice(5), at: k.eventAt }; }
    if (cal) for (const e of cal.getEvents(new Date(since), new Date(began + 86400000))) { const k = mine[e.getId()]; if (k && !todo[k.id] && k.at !== e.getLastUpdated().getTime()) todo[k.id] = DriveApp.getFileById(k.id); }
    // One bad note never holds up the others, and is tried again next time.
    for (const f of Object.values(todo)) try { talk(f, own); } catch (e) { console.warn(f.getName() + ': ' + e.message); }
  } finally { lock.releaseLock(); }
}
// A short fingerprint: Google lets a script remember only a little.
const print = (text) => { let h = 5381; for (let i = 0; i < text.length; i++) h = (h * 33 + text.charCodeAt(i)) >>> 0; return text.length + '-' + h; };

// The calendar may keep line breaks and signs its own way.
const plain = (t) => (t || '').replace(/\r\n/g, '\n').replace(/<br\s*\/?>|<\/(p|div|li)>/gi, '\n').replace(/<[a-z\/][^>]*>/gi, '').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
const LINE = '----------', MOST = 7000;
const inEvent = (event) => { const t = plain(event.getDescription()), i = t.indexOf(LINE); return (i < 0 ? t : t.slice(i + LINE.length)).trim(); };

function talk(f, own) {
  const key = 'talk:' + f.getId(), k = JSON.parse(own.getProperty(key) || 'null'), p = parts(f.getBlob().getDataAsString('UTF-8'));
  const done = () => { if (now.event) remember({ at: DriveApp.getFileById(f.getId()).getLastUpdated().getTime(), docAt: DriveApp.getFileById(now.doc).getLastUpdated().getTime(), eventAt: eventAt() }); };
  const eventAt = () => { const e = calendar().getEventById(now.event); return e ? e.getLastUpdated().getTime() : 0; };
  // Only finished talks: while you are still talking, the laptop rewrites the note every two minutes.
  if (f.isTrashed() || !p || field(p.head, 'finished') !== 'yes') return;
  const title = f.getName().slice(17, -3), began = new Date(field(p.head, 'began')), minutes = Math.max(5, Number(field(p.head, 'minutes')) || 0);
  if (isNaN(began)) return;
  const remember = (more) => own.setProperty(key, JSON.stringify(Object.assign(now, more))), now = k || {};
  const write = (doc, text) => { doc.getBody().setText(text); const as = doc.getBody().getText().trim(); doc.saveAndClose(); return print(as); };
  let note = p.note;
  if (!k) {
    const doc = DocumentApp.create(f.getName().slice(0, -3)), id = doc.getId();
    DriveApp.getFileById(id).moveTo(inside(DriveApp.getRootFolder(), DOCS) || DriveApp.createFolder(DOCS));
    own.setProperty('doc:' + id, f.getId());
    remember({ doc: id, docWas: write(doc, note), was: print(note) });
  } else {
    if (DriveApp.getFileById(k.doc).isTrashed()) return; // you threw the note away: leave it alone
    const event = k.event && calendar().getEventById(k.event), told = event ? inEvent(event) : '';
    const doc = DocumentApp.openById(k.doc), text = doc.getBody().getText().trim();
    // Fixed in the Doc: that wins, and goes back to Obsidian. An emptied Doc never empties the note.
    if (text && print(text) !== k.docWas) { note = text; f.setContent('---\n' + p.head + '\n---\n' + note + p.foot); remember({ docWas: print(text), was: print(note), told: '' }); }
    // Fixed in the event: only a whole note counts, not a word someone left there; and never one that was too long to fit.
    else if (told && k.eventWas && print(told) !== k.eventWas && note.length <= MOST && told.length > note.length / 2) { note = told; f.setContent('---\n' + p.head + '\n---\n' + note + p.foot); remember({ docWas: write(doc, note), was: print(note), told: '' }); }
    else if (event && print(told) !== k.eventWas) remember({ told: '' });
    else if (print(note) !== k.was) remember({ docWas: write(doc, note), was: print(note), told: '' });
  }
  if (now.told === now.was) return done();
  const about = (note.length > MOST ? 'Too long to fix here. Fix it in its Google Doc: ' : 'Fix this note below the line, or in its Google Doc: ') + 'https://docs.google.com/document/d/' + now.doc + '/edit\nA fix reaches the other places within 10 minutes.\n' + LINE + '\n' + note.slice(0, MOST), cal = calendar();
  let event = now.event && cal.getEventById(now.event);
  if (!now.event) { event = cal.createEvent(title, began, new Date(began.getTime() + minutes * 60000), { description: about }); remember({ event: event.getId() }); }
  else if (event) event.setDescription(about);
  remember({ told: now.was, eventWas: event ? print(inEvent(event)) : '' });
  done();
}

// Your meetings of today, for the laptop: so Listen knows which one it is in. Titles, times and names, nothing else.
function today(vault) {
  const system = inside(vault, 'System') || vault.createFolder('System'), from = new Date(Date.now() - 3 * 3600000), to = new Date(Date.now() + 24 * 3600000);
  const list = CalendarApp.getDefaultCalendar().getEvents(from, to).filter((e) => !e.isAllDayEvent()).slice(0, 40).map((e) => ({
    title: e.getTitle().slice(0, 80), start: e.getStartTime().toISOString(), end: e.getEndTime().toISOString(),
    people: e.getGuestList().slice(0, 12).map((g) => (g.getName() || g.getEmail().split('@')[0]).slice(0, 40)),
  }));
  const text = JSON.stringify(list, null, 1), files = system.getFilesByName('Today.json');
  if (!files.hasNext()) return void system.createFile('Today.json', text, 'application/json');
  const f = files.next();
  if (f.getBlob().getDataAsString('UTF-8') !== text) f.setContent(text);
}
