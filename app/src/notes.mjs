// Notes: what Listen wrote, sorted by its label, and the Ask chats you saved. The computer finds and reads them (shelf.mjs);
// this only shows them. Ask for one in your own words and it opens by itself.
export const NOTES = ['notes', 'noteslist', 'note'];
const HOME = { name: 'home', key: 'Notes' }, NONE = 'No computer with your notes is on';
// The computer you use, if it has the notes; otherwise any that has.
export const shelfOf = (s, best) => [best(s, 'ask'), ...s.devices].find((d) => s.status[d?.id]?.online && s.status[d.id].can?.notes)?.id;
const count = (n) => `${n} ${n === 1 ? 'note' : 'notes'}`;
const when = (n) => new Date(`${n.day}T${n.time}`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
// The note you have open, also behind the chat about it.
export const noteOpen = (s) => { const n = s.stack.findLast((x) => x.name === 'note'); return n && s.stack.slice(s.stack.indexOf(n) + 1).every((x) => ['chat', 'askdo', 'models'].includes(x.name)) ? n : null; };
const BAR = (t) => ({ starting: 'Starting microphone...', listening: t.hold ? 'Say it. Lift your finger when done' : 'Say it, then tap', checking: 'One moment...' }[t.phase] ?? '');
export function openNotes(s, best) { const device = shelfOf(s, best); return device ? { do: 'go', to: [{ name: 'notes', device }], load: { do: 'notes', what: 'list', device } } : { do: 'go', to: [{ name: 'info', title: 'Notes', text: `${NONE}.\n\nThey are in Obsidian, in the G2 folder.` }] }; }

export function notesPage(s, at, base, { ears, pages }) {
  const shelf = s.data.notes, list = shelf?.list ?? [];
  const row = (n, about = when(n)) => ({ label: n.title, key: n.id, act: { do: 'note', id: n.id }, tell: { about, body: `${n.title}\n\n${n.group}, ${n.time}` } });
  if (at.name === 'notes') {
    if (s.talk) return { ...base, title: 'Notes', body: '', chat: { asked: '', said: s.talk.text || ' ', bar: BAR(s.talk) } };
    const groups = [...new Set(list.map((n) => n.group))].map((name) => ({ name, all: list.filter((n) => n.group === name) }));
    return { ...base, title: 'Notes', right: list.length ? count(list.length) : '', about: list.length ? '' : shelf?.why ? 'It did not work' : shelf ? 'No notes yet' : 'Looking...', body: list.length || !shelf ? '' : shelf.why ?? 'Listen writes one for each talk. In Ask, choose Save.', items: !list.length ? [] : [
      { label: 'Say what to find', act: { do: 'where' }, tell: { about: ears(s, at) ? 'In your own words' : 'Needs a computer', body: `Like "biology", or "what we did on Monday".${s.hey ? `\nOr "Hey ${s.name}, show my biology notes".` : ''}` } },
      row(list[0], 'The newest'),
      ...groups.map((g) => ({ label: g.name, key: `group ${g.name}`, act: { do: 'go', to: [{ name: 'noteslist', device: at.device, group: g.name }] }, tell: { about: `${count(g.all.length)}, last ${when(g.all[0])}`, body: g.all.slice(0, 4).map((n) => n.title).join('\n') } }))] };
  }
  if (at.name === 'noteslist') {
    const found = at.text === undefined ? null : s.data['notes:found']?.text === at.text ? s.data['notes:found'] : { wait: true }, some = found ? found.notes ?? [] : list.filter((n) => n.group === at.group);
    return { ...base, title: at.group ?? 'Notes', right: some.length ? count(some.length) : '', about: some.length ? '' : at.text ?? '', body: some.length ? '' : found?.wait ? 'Looking in your notes...' : found?.why ?? 'Nothing found. Double tap and say it another way.', items: some.map((n) => row(n)) };
  }
  if (s.talk) return { ...base, title: 'About this note', body: '', chat: { asked: '', said: s.talk.text || ' ', bar: BAR(s.talk) } };
  const one = s.data['notes:read'], here = one?.id === at.id && one;
  if (!here || here.why) return { ...base, title: 'Notes', body: here?.why ?? 'Opening the note...', count: 1 };
  const all = pages(here.text), i = Math.min(at.page, all.length - 1);
  return { ...base, title: `${here.group}, ${when(here)}`, right: all.length > 1 ? `${i + 1}/${all.length}` : '', about: ears(s, at) ? 'Tap: ask about this note' : '', body: all[i], count: all.length };
}
const read = (s, id, stack, moved) => { const device = stack.findLast((x) => x.device)?.device; return { ...moved({ talk: null, stack: [...stack, { name: 'note', device, shelf: device, id, page: 0 }] }), effect: { do: 'notes', what: 'read', device, id } }; };
// Say it in your own words: a label opens its list, one clear match opens the note itself.
export function findNotes(s, text, { best, moved }) {
  const device = shelfOf(s, best); if (!device) return { state: { ...s, talk: null, note: NONE }, effect: null };
  return { ...moved({ talk: null, data: { ...s.data, 'notes:found': undefined }, stack: [HOME, { name: 'notes', device }, { name: 'noteslist', device, text }] }), effect: { do: 'notes', what: 'find', device, text } };
}
export function notesUpdate(s, e, { at, moved, best, ask, speak }) {
  if (at.name === 'note' && e.type === 'send' && e.agent === 'note') return ask({ ...s, talk: null }, e.text);
  if (at.name === 'note' && e.type === 'tap' && !s.talk && s.data['notes:read']?.id === at.id && !s.data['notes:read'].why) return speak();
  if (e.type === 'send' && e.agent === 'notes') return findNotes(s, e.text, { best, moved });
  if (e.type !== 'notes') return null;
  const quietly = (data) => ({ state: { ...s, data: { ...s.data, ...data } }, effect: null });
  if (e.what === 'list') return quietly({ notes: e.why && s.data.notes?.list ? s.data.notes : { list: e.value?.notes, why: e.why } });
  if (e.what === 'read') return quietly({ 'notes:read': { ...e.value, id: e.id, why: e.why } });
  const found = { text: e.text, notes: e.value?.notes, why: e.why }, next = quietly({ 'notes:found': found }).state;
  if (at.name !== 'noteslist' || at.text !== e.text) return { state: next, effect: null }; // you went on to something else
  if (found.notes?.length === 1) return read(next, found.notes[0].id, s.stack.slice(0, -1), (x) => ({ state: { ...next, ...x, revision: s.revision + 1 }, effect: null }));
  return e.value?.group ? { state: { ...next, stack: [...s.stack.slice(0, -1), { ...at, group: e.value.group }] }, effect: null } : { state: next, effect: null };
}
export const notesAct = (s, a, { moved }) => (a.do === 'note' ? read(s, a.id, s.stack, moved) : null);
