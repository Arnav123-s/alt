// What the glasses app shows and does. No drawing or network code in here.
import { getTextWidth, measureTextWrap, pxTruncate } from '@evenrealities/pretext';

import { findNotes, noteOpen, NOTES, notesAct, notesPage, notesUpdate, openNotes, shelfOf } from './notes.mjs';
import { browser, goesTo, source, WEB, webAct, webPage, webUpdate } from './browse.mjs';
import { AVOID, LIST_MS, CARS, SIDES, WORDS, WAYS, ears, mapsAct, mapsPage, mapsUpdate } from './maps.mjs';
import { PAGES, called as placeCalled, homely, isHome, label, named } from './saved.mjs';
import { LOW } from './minimap.mjs';
import { command, isQuestion, NAMES } from './say.mjs';

// The text area inside each style's box: width in pixels, and how many lines fit.
// The lens breaks a line up to 4 points sooner than the measure says (568 lost the last word of a page, 2027-01-01), so a little less than the box.
export const ROOM = { laptop: { width: 356, rows: 7 }, phone: { width: 568, rows: 3 }, full: { width: 560, rows: 7, spare: 0 }, approve: { width: 568, rows: 6 }, chat: { width: 556, rows: 5, spare: 0 }, said: { width: 440, rows: 5 }, answer: { width: 560, rows: 4, spare: 0 }, answerTall: { width: 560, rows: 7, spare: 0 }, cue: { width: 560, rows: 2, spare: 0 }, words: { width: 420, rows: 2 } };
export const GRACE_MS = 700, HALT_MS = 3000, ALLOW_MS = 1500, FRESH_S = 30, CUE_S = 12, LOOK_MS = 20_000, DRAWN_MS = 90_000, DUE_MS = 5000;

export const start = (settings, now = 0) => ({
  layout: settings.layout === 'phone' ? 'phone' : 'laptop',
  devices: settings.devices, prompts: settings.prompts,
  device: settings.devices.some((d) => d.id === settings.device) ? settings.device : '', using: settings.using && typeof settings.using === 'object' ? settings.using : {}, slow: {}, // '' picks a computer by itself
  hey: settings.hey === true, dark: null, name: NAMES.includes(settings.name) ? settings.name : NAMES[0], awake: false, hears: null, due: null, wait: null, waits: 0,
  subs: true, choice: settings.choice ?? {}, by: WAYS.includes(settings.by) ? settings.by : 'walk', avoid: AVOID.includes(settings.avoid) ? settings.avoid : 'nothing', side: SIDES.includes(settings.side) ? settings.side : SIDES[0], mapWords: WORDS.includes(settings.mapWords) ? settings.mapWords : '', carView: CARS.includes(settings.carView) ? settings.carView : CARS[0], places: named(settings.places), priv: settings.priv === true, bare: false, browse: settings.browse === true, plain: settings.plain === true, model: typeof settings.model === 'string' ? settings.model : undefined, miles: !!settings.miles, nav: null, here: null, hereAt: 0, hereOld: false, clock: '', battery: null, status: {}, data: {}, seen: {}, talk: null, stack: [{ name: 'home' }], note: '', since: now, revision: 0,
});
export const screen = (s) => s.stack[s.stack.length - 1];
const deviceOf = (s, id) => s.devices.find((d) => d.id === id);
const agentOf = (s, deviceId, id) => s.status[deviceId]?.agents?.find((a) => a.id === id);
export const approvals = (s) => s.devices.flatMap((d) => (s.status[d.id]?.online ? s.status[d.id].agents : [])
  .filter((a) => a.approval).map((a) => ({ device: d, agent: a, ...a.approval })));

export const lineCount = (text, room) => measureTextWrap(text || ' ', room.width).lineCount;

// Splits text using Even's own font measurements. The pages joined together are
// exactly the original text, and one line is kept free for "(1 of 2)" unless the
// screen shows that somewhere else.
export function pages(text, room) {
  const spare = room.spare ?? 1;
  let rest = String(text);
  if (lineCount(rest, room) <= room.rows) return [rest];
  const out = [];
  while (lineCount(rest, room) > room.rows - spare) {
    let low = 1, high = Math.min(rest.length, 1000);
    while (low < high) {
      const mid = Math.ceil((low + high) / 2);
      if (lineCount(rest.slice(0, mid), room) <= room.rows - spare) low = mid; else high = mid - 1;
    }
    const space = Math.max(rest.lastIndexOf(' ', low - 1), rest.lastIndexOf('\n', low - 1)) + 1;
    // Between two lines if that leaves the page at least half full: a sum cut in two is hard to read.
    const line = rest[low] === '\n' ? low : rest.lastIndexOf('\n', low - 1) + 1;
    const cut = line > low * 0.5 ? line : space > low * 0.6 ? space : low;
    out.push(rest.slice(0, cut));
    rest = rest.slice(cut);
  }
  return rest ? [...out, rest] : out;
}
function deviceState(s, d) {
  if (d.kind === 'phone') return 'messages only';
  if (!d.url) return 'not set up';
  const st = s.status[d.id];
  if (!st) return 'checking';
  return st.online ? 'on' : 'off';
}
const BAR = { width: 535, rows: 1 }; // the line in Ask where your words appear
// The newest words matter most, so keep the end of the text and drop the start.
export function tail(text, room) {
  if (lineCount(text, room) <= room.rows) return text;
  let low = 1, high = text.length;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (lineCount(text.slice(mid), room) <= room.rows) high = mid; else low = mid + 1;
  }
  const space = text.slice(low).search(/\s/);
  return text.slice(low + (space >= 0 && space < 30 ? space + 1 : 0));
}
// The first part of a text that fits, with dots if there is more.
const fit = (text, room) => { const all = pages(text, room); return all.length > 1 ? `${all[0].trimEnd().slice(0, -2)}...` : all[0]; };
// Film subtitles: the two newest rows, about 40 letters wide as in films, so your eyes hardly travel. Rows never move once they are there. Each thing said starts
// its own row, except after the short end of a longer one: a word alone on a row reads badly.
export function subtitles(l) {
  const rows = [];
  for (const text of [...l.lines.map((x) => x.text), l.partial]) {
    let row = '', count = 0;
    if (rows.short) { row = rows.pop(); count = 1; }
    rows.short = false;
    for (const word of text.split(/\s+/).filter(Boolean)) {
      const next = row ? `${row} ${word}` : word;
      if (row && getTextWidth(next) > ROOM.words.width) { rows.push(row); count++; row = word; } else row = next;
    }
    if (row) rows.push(row);
    rows.short = count > 0 && getTextWidth(row) < ROOM.words.width * 0.3;
  }
  return [rows.at(-2) ?? '', rows.at(-1) ?? ''];
}
// Older cards stay where you are reading, because every card has its own number that never changes.
// The title has its own dim line. One too long for it is repeated in full.
const whole = (c) => [getTextWidth(c.title) > ROOM.full.width && c.title, c.text, c.more, c.source && `From: ${c.source}`].filter(Boolean).join('\n');
const entries = (l, subs) => l.cards.filter((c) => c.kind === 'answer').flatMap((c) => pages(whole(c), subs ? ROOM.answer : ROOM.answerTall).map((text, part) => ({ spot: `${c.n}.${part}`, n: c.n, title: c.title, text: text.replace(/^\n+/, ''), drawn: !!c.drawing })).concat(c.drawing ? { spot: `${c.n}.drawing`, n: c.n, title: c.title, text: '', drawing: true } : []));
// Following the newest answer means its first page, not its last.
const placeOf = (all, spot) => { const i = all.findIndex((e) => e.spot === spot); return i >= 0 ? i : Math.max(0, all.findLastIndex((e) => e.spot.endsWith('.0'))); };
const lastAnswer = (l) => l.cards.findLast((c) => c.kind === 'answer');
const minutes = (l) => `${Math.floor(l.seconds / 60)} min`;
function livePage(s, at) {
  const l = s.data[`live:${at.device}`]?.live, post = (what, more) => ({ do: 'live', device: at.device, what, ...more });
  if (!l) return { title: 'Listen', body: 'Connecting...' };
  const off = !s.status[at.device]?.online && s.status[at.device] !== undefined;
  const mode = off ? 'NOT CONNECTED' : l.finishing ? 'Finishing the note' : !l.on ? 'STOPPED' : l.paused ? 'PAUSED' : !l.hearing ? 'NO SOUND' : `Listening${l.kept ? '' : ', not kept'}`;
  // The dot means it hears. A problem takes the whole line, so it can be read to the end.
  const title = l.problem && !off ? l.problem : `${l.on && l.hearing && !l.paused && !off ? '\u25cf ' : ''}${mode}${l.demo ? ' DEMO' : ''}${l.strong ? '   strong is thinking' : l.thinking && at.focus ? '   thinking' : ''}`, right = l.problem && !off ? '' : minutes(l);
  const menu = l.on ? [{ label: 'Ask about this', act: post('help') }] : [];
  if (at.focus) return { title, right, about: 'What was said', body: tail([...l.lines.map((x) => x.text), l.partial].filter(Boolean).join('\n'), ROOM.full), menu, focus: true };
  // Resting: nothing but a dot, or what is wrong. A new answer lights it for a while.
  const a = lastAnswer(l);
  if (s.dark && l.on && !(a && a.n > s.dark.n && a.age * 1000 < LOOK_MS)) return { title: off || l.problem ? title : l.hearing || l.paused ? '\u25cf' : mode, menu, dark: true, now: { title: '', answer: '', cue: '', subs: null }, body: '' };
  // Answers stay and grow, and a swipe goes through all of them. One that comes while you read an older one only says so.
  const all = entries(l, s.subs), i = placeOf(all, at.spot), e = all[i], c = l.cards.findLast((x) => x.kind === 'cue');
  const mark = [at.spot && a && a.n > at.newest && '\u25bc new', e?.drawn && '\u25bc drawing', all.length > 1 && `${i + 1}/${all.length}`].filter(Boolean).join('  ');
  // The drawing of an answer is its last page, as large as it can be. Only your own swipe opens it, for it needs a page of its own.
  if (e?.drawing) return { title: e.title, right: mark, menu, drawing: { device: at.device, agent: 'live', n: e.n, talk: l.id }, body: e.title };
  // A word card is a short message in the top line, and then gone. What is wrong comes before it.
  const cue = c && l.on && l.cues !== false && c.age < CUE_S && !l.problem && !off ? fit(`${c.title}: ${c.text}`, ROOM.cue) : '';
  return { title, right, menu, now: { title: e ? e.title : l.on ? 'Answers show up here' : 'Nothing came up.', mark, answer: e ? e.text : l.on ? 'Tap: stop, delete or pause. Double tap: Home, it keeps listening.' : '',
    old: !!e && l.on && (at.spot ? !!at.read : l.cards.find((x) => x.n === e.n).age >= FRESH_S), cue, subs: s.subs ? subtitles(l) : null }, body: e ? `${e.title}\n${e.text}` : '' };
}
const notesPages = (l) => pages(l?.note ? plain(l.note) : l?.on ? 'The note starts after about two minutes.' : 'No note yet.', ROOM.full);
// Marks like ** and long drawn lines only clutter a small screen.
const plain = (text) => text.replace(/\*\*|`/g, '').replace(/^#+ /gm, '').replace(/[─━═]{4,}/g, '').replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim();
// A chat that has not begun yet: T3 Code may still have another session open, and none of that belongs here.
// One chat you can scroll through: what was said before the answer on the lens, as pages.
const threadOf = (a) => `${a.began}/${a.turns}`;
function older(s, at, a) {
  const t = a?.turns && s.data[`thread:${at.device}:${at.agent}`]; if (!t) return [];
  return t.list.slice(0, t.of === threadOf(a) && a.status === 'done' && a.reply ? a.turns - 1 : undefined).filter((x) => t.of.startsWith(`${a.began}/`) && !(x.asked === a.asked && x.reply === a.reply)).flatMap((x) => pages(plain(x.reply), ROOM.chat).map((text) => ({ asked: x.asked, text })));
}
const seenAs = (s, at) => { const a = agentOf(s, at.device, at.agent); return a && at.draft ? { ...a, session: at.session, title: `New: ${at.draft.label}`, mode: 'auto', status: at.asked ? 'busy' : 'idle', asked: at.asked ?? '', reply: '', error: '', waiting: '', tool: '', approval: null } : a; };
// One look for every AI: its name on top, your words in a bubble on the right,
// the answer on the left, and a bar at the bottom that says what a tap does.
function chatPage(s, at) {
  // While you speak to a question AI the chat stays as it is, and the bar below hears you (the user, 2027-01-01: "a small bar ... in chat itself").
  // A coding agent can change files: there your words get the whole page, to read before you send them.
  const a = seenAs(s, at), where = deviceOf(s, at.device), talk = a?.quick ? null : s.talk, mine = a?.quick ? s.talk : null;
  if (!s.status[at.device]) return { title: where.name, body: 'Connecting...', chat: { asked: '', bar: 'Double tap: Home' } }; // not looked yet
  if (!s.status[at.device].online || !a) return { title: where.name, body: `${where.name} is off. Your message was not sent.`, chat: { asked: '', bar: 'Double tap to go back' } };
  if (a.sessions && a.session !== at.session) return { title: a.name, body: 'Opening the session...', chat: { asked: '', bar: 'Double tap for sessions' } };
  const state = a.approval ? (a.sessions ? `Wants to: ${a.approval.tool.toLowerCase()}` : `Wants to use ${a.approval.tool}.`) : a.waiting || a.error || (a.status === 'busy' ? (a.doing ? a.doing : a.tool ? `Using ${a.tool}...` : 'Working...') : a.status === 'done' && !a.reply ? 'Finished without an answer.' : '');
  const reply = plain(a.reply);
  const drawn = !s.talk && a.status === 'done' && a.drawing;
  const answer = talk ? '' : reply + (state ? `${reply ? '\n' : ''}${state}` : '');
  // A drawing is one more page, after the words.
  const before = talk ? [] : older(s, at, a), all = [...pages(answer, ROOM.chat), ...(drawn ? [''] : [])], page = Math.max(0, Math.min(at.page, all.length - 1)), drawing = drawn && page === all.length - 1 ? { device: at.device, agent: at.agent, n: a.drawing } : undefined;
  const asked = talk ? '' : a.asked;
  const voice = s.status[at.device].voice;
  const words = mine && tail((mine.text ?? '').trim(), BAR);
  const bar = mine ? { starting: 'Starting microphone...', listening: words ? `\u25cf ${words}` : `\u25cf Listening... ${mine.hold ? 'lift your finger to send' : 'tap to send'}`, checking: words || 'One moment...', ready: words }[mine.phase] : talk ? { starting: 'Starting microphone...', listening: talk.hold ? 'Listening... lift your finger when done' : 'Listening... tap when you are done', checking: 'One moment...', ready: 'Tap to send. Double tap to cancel' }[talk.phase]
    : a.approval ? 'Needs your OK. Tap to look' : a.waiting ? 'Waiting for you in T3 Code' : a.status === 'busy' ? (a.quick ? `${a.name} is working. Tap: stop` : `${a.name} is working`) : voice ? `Double tap for ${a.sessions ? 'sessions' : 'messages'}` : a.quick ? (a.status === 'done' && a.reply ? `Tap: ask on. ${page < all.length - 1 ? `Swipe down: ${drawn && page === all.length - 2 ? 'drawing' : 'next page'}` : 'Swipe down: more'}` : others(a) ? 'Tap: ask another AI' : a.models?.length > 1 && a.status === 'idle' ? 'Tap to talk. Swipe: other AI' : a.strong ? 'Tap to talk. It takes its time' : 'Tap to talk. Double tap: Home') : `Tap to talk to ${a.name}, or tap then hold`;
  const how = mine && { box: true, hears: true }, sends = mine?.phase === 'listening' && words ? (mine.hold ? 'Lift: send' : 'Tap: send') : '';
  const was = at.page < 0 && before.length ? before[Math.max(0, before.length + at.page)] : null;
  if (was) return { title: a.models ? mindTitle(s, a) : a.name, right: sends || 'earlier \u25bc', count: all.length, before: before.length, body: was.text.replace(/^\n+/, ''), chat: { asked: was.asked.replace(/\s+/g, ' ').trim(), bar: s.due ? 'Tap: cancel' : mine ? bar : a.status === 'busy' ? `${a.name} is working` : 'Tap: ask on. Swipe down: newer', box: true, ...how } };
  return { title: a.sessions ? `${pxTruncate(a.title, 210)}   ${MODES[a.mode] ?? 'mode unknown'}` : a.strong ? `${a.name}   ${usedShort(a.strong)}` : a.models ? mindTitle(s, a) : a.name, drawing, right: sends || [before.length && '\u25b2', all.length > 1 && `${page + 1}/${all.length}`].filter(Boolean).join(' '), count: all.length, before: before.length,
    body: all[page].replace(/^\n+/, '') || (talk || asked ? '' : voice ? `Voice is off. ${voice}` : a.models ? `${mindOf(s, a).name}. ${mindOf(s, a).about}.\n${planUsed(a.usage)}` : ''), chat: { asked: asked.replace(/\s+/g, ' ').trim(), bar: s.due ? 'Tap: cancel' : bar, ...(a.quick && { box: true }), ...how, said: talk && (tail(talk.text, ROOM.said) || ' ') } };
}
// What you picked last time, as far as T3 Code still offers it; otherwise its own first choice.
function chosen(c, last) {
  const of = (all, id) => all.find((x) => x.id === id) ?? all[0], project = of(c.projects, last.folder), ai = of(c.ais.filter((x) => x.models.length), last.ai), model = ai && of(ai.models, last.model), levels = model?.effort;
  const mode = ai?.modes?.find((x) => x.id === last.mode) ?? ai?.modes?.[0];
  return { project, ai, model, mode, effort: levels && (levels.list.find((x) => x.id === last.effort) ?? levels.list.find((x) => x.id === levels.now) ?? levels.list[0]) };
}
// How freely a T3 Code session may act, as set in T3 Code.
const MODES = { 'approval-required': 'asks first', 'auto-accept-edits': 'edits freely', auto: 'auto', 'full-access': 'never asks' };
const words = { idle: 'ready', busy: 'working', awaiting: 'needs your OK', done: 'answered' }, big = (t) => t[0].toUpperCase() + t.slice(1);
const stateOf = (a) => (a.waiting ? words.awaiting : words[a.status]);
const approveScreen = (d, a) => ({ name: 'approve', device: d.id, deviceName: d.name, agent: a.id, agentName: a.name, requestId: a.approval.requestId, tool: a.approval.tool, detail: a.approval.detail, folder: a.approval.folder, canAllow: a.approval.canAllow, always: a.approval.always ?? null, page: 0 });
const go = (name, more) => ({ do: 'go', to: { name, ...more } });
// How much of the strong AI and of your plan is used. Unknown is said as unknown.
const usedShort = (x) => `${x.used}/${x.of} today${x.plan ? `, plan ${Math.max(...Object.values(x.plan))}%` : ''}`;
const usedLong = (x) => [`Strong answers today: ${x.used} of ${x.of}.`, x.plan ? `Your plan used: ${[['hours', '5 hours'], ['week', 'week'], ['month', 'month']].filter(([k]) => k in x.plan).map(([k, name]) => `${name} ${x.plan[k]}%`).join(', ')}.` : 'Plan used: not known right now.'].join('\n');

// Ask is one chat with several AIs. Yours is the one you picked; the strong one answers best, but only so often a day.
const others = (a) => !!a.down && a.status === 'done' && !a.reply && a.models?.length > 1;
const mindOf = (s, a, which = s.model) => a?.models?.find((m) => m.id === which) ?? a?.models?.[0], strongMind = (a) => a?.models?.find((m) => m.strong), part = (x) => (x?.plan ? `plan ${Math.max(...Object.values(x.plan))}%` : '');
const mindTitle = (s, a) => { const m = mindOf(s, a, a.status === 'busy' ? a.by : s.model); return m ? [a.name, m.name, m.strong && a.usage ? usedShort(a.usage) : part(a.usage)].filter(Boolean).join('   ') : a.name; };
const planUsed = (x) => (x ? usedLong({ used: 0, of: 0, ...x }).split('\n')[1] : ''); // null: an AI of your own, whose use is not known here

// Opening a chat AI starts a new chat, like opening an app. It never throws away
// an answer you have not seen, or one still coming. Coding agents always keep their thread.
const lastSaid = (a) => JSON.stringify([a.asked, a.reply, a.error]);
const startsNew = (s, device, a) => a.chat && a.status !== 'busy' && !a.approval && (a.status === 'idle' || s.seen[`${device}:${a.id}`] === lastSaid(a));

// The coding tools of a computer, for when you want one directly instead of through T3 Code.
const TOOLS = ['t3', 'claude', 'codex', 'gemini'];
const openChat = (s, device, a) => ({ do: 'go', to: [...(a.quick ? [] : [{ name: 'chatmenu', device, agent: a.id }]), { name: 'chat', device, agent: a.id, page: 0 }], ...(startsNew(s, device, a) && { load: { do: 'new', device, agent: a.id, ...(a.id === 'ask' && { stay: true }) } }) }); // stay: one chat goes on until you start a new one; opening it only wakes its AI
const openSessions = (device, a) => ({ ...go('sessions', { device, agent: a.id, agentName: a.name, live: true }), load: { do: 'sessions', device, agent: a.id } });
function openListen(s, d) {
  const known = s.data[`live:${d.id}`], l = known?.live, look = { do: 'live', device: d.id };
  const straight = (load) => ({ do: 'go', to: [{ name: 'live', device: d.id }, { name: 'liveview', device: d.id }], load });
  if (l?.on) return straight(look);
  return known && !known.setup && s.status[d.id]?.online ? straight({ ...look, what: 'start' }) : { ...go('live', { device: d.id }), load: look };
}

// The current screen as plain data: a title, a list to choose from, and text.
// Which computer does a job (talk, ask or maps): the one already listening, then the one you chose, then the quickest
// that can do it. From then on that one keeps the job, also after the phone started the page again (the user, 2026-12-31: "only switch
// on unreachability or bad connection"): the other one would have to wake its listener and its AI first. It moves only when this one is
// off, cannot do it, or answered really slowly five times in a row while another does not.
const able = (s, d, job) => !!s.status[d.id]?.online && s.status[d.id].can?.[job] !== false;
const BAD_MS = 1500, BAD_TIMES = 5; export const bad = (s, d) => (s.slow[d.id] ?? 0) >= BAD_TIMES;
export function best(s, job) {
  const busy = job === 'talk' && s.devices.find((d) => s.status[d.id]?.online && s.data[`live:${d.id}`]?.live?.on), yours = deviceOf(s, s.device);
  if (busy) return busy;
  if (yours && (!s.status[yours.id] || able(s, yours, job))) return yours;
  const real = s.devices.filter((d) => d.url), can = real.filter((d) => able(s, d, job)), on = real.filter((d) => s.status[d.id]?.online);
  // One computer for everything: Ask and Maps go where Listen is, unless that one cannot do them.
  // Your main computer, if you named one ("main" in its settings): everything new starts there while it can. A talk that is going on stays where it is.
  const main = can.find((d) => s.status[d.id].main && !bad(s, d)); if (main) return main;
  const holds = (d) => d && (!s.status[d.id] || (able(s, d, job) && (!bad(s, d) || !can.some((x) => !bad(s, x))))), kept = [s.using.talk, s.using[job]].map((id) => real.find((d) => d.id === id)).find(holds);
  if (kept) return kept;
  const late = (d) => (s.status[d.id].ms ?? 0) + (bad(s, d) ? 1e6 : 0);
  return (can.length ? can : yours && on.includes(yours) ? [yours] : on).toSorted((a, b) => late(a) - late(b))[0] ?? yours ?? real[0] ?? s.devices[0];
}
export function view(s) {
  const d = best(s, 'talk'), at = screen(s), n = approvals(s).length;
  const page = { about: '', right: '', items: [], ...pageOf(s, d) };
  // Your place follows the thing itself, not its row, so a list that changes under your finger cannot fool you.
  const same = at.key === undefined ? -1 : page.items.findIndex((i) => keyOf(i) === at.key);
  // These two pages become a different list while you are away, so an old row number would point at the wrong thing.
  const pick = Math.max(0, same >= 0 ? same : ['live', 'maps'].includes(at.name) && at.key ? 0 : Math.min(at.pick ?? 0, page.items.length - 1));
  // A row can say more about itself on the right side.
  const tell = page.items[pick]?.tell;
  const note = spoken(s) || s.note, menu = canHold(s) ? [...page.menu, { label: 'Say a command', act: { do: 'say' } }] : page.menu;
  return { ...page, ...(page.map && { map: { ...page.map, side: s.side } }), ...tell, menu, pick, ...(page.now && note && { now: { ...page.now, cue: '' } }), header: page.map || (page.dark && note) ? note : page.dark ? page.title : [s.clock, note || page.title].filter(Boolean).join('   '),
    right: [n && at.name !== 'approve' ? `${n} approval${n > 1 ? 's' : ''}` : '', behind(s), page.right, s.battery === null || ((page.map || page.dark) && s.battery > LOW) ? '' : `${s.battery}%`].filter(Boolean).join('   ') };
}
const keyOf = (i) => i.key ?? i.label;
// What it heard after its name, or is about to do. One tap takes it back.
function spoken(s) {
  const said = (text) => tail(text.replace(/\s+/g, ' '), { width: 210, rows: 1 });
  if (s.due) return `${s.due.say}   Tap: cancel`;
  if (s.wait) return 'One moment...   Tap: cancel';
  if (s.talk?.order) return s.talk.phase === 'listening' ? said(s.talk.text) || (s.talk.hold ? 'Say it, then lift your finger' : 'Say it, then tap') : s.talk.phase === 'starting' ? 'Starting microphone...' : 'One moment...';
  return s.hears === null ? '' : `${s.name}: ${said(s.hears) || '...'}   Tap: cancel`;
}
// Where a hold is not already used for speaking to something else.
const canHold = (s) => !['chat', 'liveview', 'maps', 'web', 'notes', 'note', 'approve'].includes(screen(s).name) && !!s.devices.some((d) => s.status[d.id]?.can?.talk);
function behind(s) {
  const at = screen(s), d = s.devices.find((x) => s.data[`live:${x.id}`]?.live?.on), l = d && s.data[`live:${d.id}`].live;
  if (!l || s.talk || /^live/.test(at.name)) return '';
  return s.status[d.id]?.online === false ? 'Listen cut off' : l.paused ? 'Listen paused' : l.hearing ? '\u25cf Listening' : 'Listen: no sound';
}
// The chat you stopped on in the list, if its words still have to be fetched for the right side.
export function peek(s) {
  { const at = screen(s), a = at.name === 'chat' && agentOf(s, at.device, at.agent); if (a?.turns && !a.sessions && s.data[`thread:${at.device}:${at.agent}`]?.of !== threadOf(a)) return { do: 'thread', device: at.device, agent: at.agent, of: threadOf(a) }; }
  const at = screen(s), v = at.name === 'sessions' && at.live && view(s), id = v && v.items[v.pick]?.act.id;
  return id && s.data[`history:${at.device}:${at.agent}:${id}`] === undefined ? { do: 'history', device: at.device, agent: at.agent, id } : null;
}
const fits = (text, s) => fit(text, { ...ROOM[s.layout], spare: 0 });
function pageOf(s, d) {
  const at = screen(s);
  const n = approvals(s).length;
  const base = { title: '', items: [], body: '', menu: [] };
  const agents = s.status[d.id]?.online ? s.status[d.id].agents : [];
  if (at.name === 'home' && !s.devices.some((x) => x.url)) {
    // No computer was ever joined: what the phone does by itself, and nothing that cannot work.
    const map = s.nav ? { do: 'go', to: [{ name: 'maps', device: s.nav.device }, { name: 'map', device: s.nav.device }] } : go('maps', { device: d.id });
    return { ...base, title: 'G2 Hub', items: [
      { label: 'Maps', act: map, tell: { about: s.nav?.done ? 'You are there' : s.nav ? (s.nav.route ? 'Guiding you' : 'Finding the way') : 'Directions', body: s.nav ? `${s.nav.to.name}\n\nTap to go back to it.` : 'Type a place on your phone, then follow the way here.' } },
      ...(s.nav ? [{ label: 'Stop the route', act: { do: 'unroute', device: s.nav.device }, tell: { about: 'Ends the directions', body: s.nav.to.name } }] : []),
      { label: 'Web', act: go('web', { device: d.id }), tell: { about: 'Search and Wikipedia', body: 'Type on your phone what to find. Pages come as words.' } },
      { label: 'More', act: go('info', { title: 'With your computer', text: 'Listen, Ask, Notes and T3 Code use your own computer and your own AI.\n\nOpen G2 Hub on your phone: it says how to join one. Maps then also takes spoken places.' }), tell: { about: 'Listen, Ask, Notes, T3 Code', body: 'These need your own computer. Your phone says how.' } },
      { label: 'Close G2 Hub', act: { do: 'close' }, tell: { about: 'Or double tap on this page', body: s.nav && !s.nav.done ? 'The directions stop.' : 'Nothing is running.' } },
    ] };
  }
  if (at.name === 'home') {
    // T3 Code may live on another computer than the one that listens.
    const ready = (x) => s.status[x.id]?.online && s.status[x.id].agents.find((a) => a.id === 't3')?.ready, desk = [d, ...s.devices].find(ready) ?? d;
    const t3 = agentOf(s, desk.id, 't3'), asks = best(s, 'ask'), ask = agentOf(s, asks.id, 'ask'), l = s.data[`live:${d.id}`]?.live, on = s.status[d.id]?.online;
    const doing = (a) => (!a?.ready ? 'Not set up yet.' : a.status === 'idle' ? '' : a.title);
    const tell = (about, ...lines) => ({ tell: { about: on ? about : `${d.name} is ${deviceState(s, d)}`, body: fits((on ? lines : [on === false && 'Turn it on, and check Tailscale on your phone.']).filter(Boolean).join('\n'), s) } });
    return { ...base, title: 'G2 Hub', right: s.awake && !s.talk ? `Say "Hey ${s.name}"` : on === false ? `${d.name} off` : d.id !== s.device && s.devices.filter((x) => x.url).length > 1 ? `on ${d.name}` : '', items: [
      // Whatever is running has its Stop right below it, never on the first row.
      { label: 'Listen', act: openListen(s, d), ...tell(l?.on ? `${l.paused ? 'Paused' : '\u25cf Listening'}, ${minutes(l)}` : l?.finishing ? 'Finishing the note' : 'Ready', !l?.on && 'Subtitles, answers and a note for a class, a meeting or your own presentation.', !l?.on && l?.label && `\nLast: ${l.label}`, l?.on && 'Tap to go back to it.') },
      ...(on && l?.on ? [{ label: 'Stop or delete', act: go('livedo', { device: d.id, key: 'stop' }), tell: { about: 'Ends this session', body: 'Save the note, or throw it away.' } }] : []),
      { label: 'T3 Code', act: t3?.ready ? openSessions(desk.id, t3) : go('code'), ...tell(t3?.ready && t3.status !== 'idle' ? big(stateOf(t3)) : 'Your coding chats', doing(t3) || 'Pick a chat and talk to it, or start a new one.') },
      { label: 'Ask', act: ask?.ready ? openChat(s, asks.id, ask) : go('info', { title: 'Ask', text: on ? ask?.how || 'Ask is not set up on this computer.' : `${d.name} is ${deviceState(s, d)}.` }), ...tell(ask?.ready && ask.status !== 'idle' ? big(stateOf(ask)) : 'One quick question', ask?.ready && ask.status !== 'idle' ? ask.asked : 'It can look in your notes and on the web.', ask?.ready ? ask.models && `\nAI: ${mindOf(s, ask).name}. ${planUsed(ask.usage)}` : 'Not set up yet.') },
      { label: 'Maps', act: s.nav ? { do: 'go', to: [{ name: 'maps', device: s.nav.device }, { name: 'map', device: s.nav.device }] } : go('maps', { device: best(s, 'maps').id }), ...tell(s.nav?.done ? 'You are there' : s.nav && !s.nav.route ? (s.nav.why ? 'No way found' : 'Finding the way') : s.nav ? 'Guiding you' : 'Directions', s.nav ? `${s.nav.to.name}\n\nTap to go back to it.` : 'Say a place and follow the way.') },
      ...(s.nav ? [{ label: 'Stop the route', act: { do: 'unroute', device: s.nav.device }, tell: { about: 'Ends the directions', body: s.nav.to.name } }] : []),
      { label: 'Notes', act: openNotes(s, best), tell: { about: 'From Listen and Ask', body: `Sorted by class or meeting. Say which one you want, and it opens.${shelfOf(s, best) ? '' : '\n\nThis needs a computer that is on.'}` } },
      { label: 'Options', act: { ...go('live', { device: d.id }), load: { do: 'live', device: d.id } }, tell: { about: 'Settings and more', body: `Hey ${s.name} is ${s.hey ? 'on' : 'off'}. The microphone, Web, and more.` } },
      { label: 'Close G2 Hub', act: { do: 'close' }, tell: { about: 'Or double tap on this page', body: [l?.on && 'Listen stops.', s.nav && !s.nav.done && 'The directions stop.'].filter(Boolean).join('\n') || 'Nothing is running.' } },
    ] };
  }
  if (['maps', 'nearby', 'places', 'trips', 'map', 'mapdo', ...PAGES].includes(at.name)) return mapsPage(s, at, base);
  if (NOTES.includes(at.name)) return notesPage(s, at, base, { ears, pages: (text) => pages(plain(text), ROOM.full) });
  if (WEB.includes(at.name)) return webPage(s, at, base, ears, best);
  if (at.name === 'code') return { ...base, title: 'T3 Code', about: 'Choose a computer', items: [...s.devices.filter((x) => x.kind !== 'phone').map((x) => ({ label: x.name, act: go('tools', { device: x.id }) })), { label: 'Approvals', act: go('approvals') }, { label: 'Settings', act: go('settings') }],
    body: [...s.devices.filter((x) => x.kind !== 'phone').map((x) => `${x.name}: ${deviceState(s, x)}`), n ? `${n} waiting for your OK` : ''].filter(Boolean).join('\n') };
  if (at.name === 'tools') {
    const where = deviceOf(s, at.device), st = s.status[at.device];
    const tools = st?.online ? TOOLS.map((id) => st.agents.find((a) => a.id === id)).filter(Boolean) : [];
    return { ...base, title: `T3 Code   ${where.name}`, about: 'Use one AI directly', items: tools.map((a) => ({ label: a.name, act: !a.ready ? go('info', { title: a.name, text: a.how || `${a.name} is not running on ${where.name}.` }) : a.sessions ? openSessions(at.device, a) : openChat(s, at.device, a) })),
      body: tools.length ? tools.map((a) => `${a.name}: ${a.ready ? stateOf(a) : 'not running'}`).join('\n') : `${where.name} is ${deviceState(s, where)}.` };
  }
  if (at.name === 'live') {
    const { live: l, setup } = s.data[`live:${at.device}`] ?? {}, where = deviceOf(s, at.device), title = 'Options';
    const post = (what, more) => ({ do: 'live', device: at.device, what, ...more }), to = { device: at.device };
    const web = { label: 'Web', key: 'web', act: go('web', { device: best(s, 'maps').id }), tell: { about: `AI browsing is ${s.browse ? 'on' : 'off'}`, body: `Search, or say "Hey ${s.name}, browse for ...". Pages open as they look, with a computer.` } };
    if (!s.status[at.device]?.online) return { ...base, title, items: [web, { label: 'Settings', act: go('settings') }], body: `${where.name} is ${deviceState(s, where)}.` };
    const hey = { label: `Hey ${s.name}: ${s.hey ? 'on' : 'off'}`, key: 'hey', act: { do: 'hey' }, tell: { about: 'Control it by voice', body: `Say "Hey ${s.name}, open maps". One tap cancels.\nOff saves battery: outside Listen it keeps the microphone on.` } };
    const note = { label: l?.on ? 'Note so far' : 'Last note', act: go('livenotes', { ...to, page: 0 }) };
    if (l?.on) return { ...base, title, items: [hey, note, { label: `Subtitles: ${s.subs ? 'on' : 'off'}`, key: 'subs', act: { do: 'subs' } }, { label: `Word cards: ${l.cues ? 'on' : 'off'}`, key: 'cues', act: post('cues', { on: !l.cues }) }, web, { label: 'Settings', act: go('settings') }],
      right: minutes(l), about: l.demo ? 'Demo, nothing real is heard' : l.paused ? 'Paused' : '\u25cf Still listening', body: [l.demo ? '' : l.kept ? 'It will be saved in Obsidian.' : 'Nothing is being saved.', l.problem].filter(Boolean).join('\n') };
    const begin = (more) => (setup ? go('info', { title, text: `${setup}\n\nThe demo works without it.` }) : { ...go('liveview', to), load: post('start', more) });
    return { ...base, title, items: [{ label: 'Start listening', act: begin() }, hey, ...(l ? [note] : []), { label: 'Try the demo', act: { ...go('liveview', to), load: post('start', { demo: true }) } }, web, { label: 'Settings', act: go('settings') }],
      about: setup ? 'Not ready yet' : l?.finishing ? 'One moment' : 'Ready', body: l?.finishing ? 'Finishing the note...' : l?.problem || setup || 'Subtitles, answers and a note.\n\nTell people you are using it.' };
  }
  // One tap in a talk: everything you can do with it, the harmless one first.
  if (at.name === 'livedo') {
    const l = s.data[`live:${at.device}`]?.live, post = (what, more) => ({ do: 'live', device: at.device, what, ...more }), saves = l?.kept && !l.demo, strong = agentOf(s, at.device, 'strong')?.strong;
    if (!l?.on) return { ...base, title: 'Listen', items: [{ label: 'Back', act: { do: 'return' } }], body: 'It has stopped.' };
    return { ...base, title: 'Listen', right: minutes(l), items: [l.paused ? { label: 'Go on listening', key: 'on', act: post('pause', { on: false }), tell: { about: 'Paused', body: s.hey ? `Or say "Hey ${s.name}, go on".` : 'The microphone is off.' } } : { label: 'Go on', key: 'on', act: { do: 'return' }, tell: { about: '\u25cf Still listening', body: 'Nothing changes.' } },
      ...(l.demo || strong ? [{ label: 'Strong answer', act: post('help', { strong: true }), tell: { about: 'Asks the strong AI', body: ['About what was just said. It can take a minute; everything else goes on.', strong && usedLong(strong)].filter(Boolean).join('\n') } }] : []),
      { label: saves ? 'Stop and save' : 'Stop', key: 'stop', act: post('stop'), tell: { about: 'Ends this session', body: saves ? 'The note is finished and saved in Obsidian.' : 'Nothing is saved.' } },
      ...(saves ? [{ label: 'Stop and delete', act: { do: 'drop', device: at.device }, tell: { about: 'Ends this session', body: 'Its note and words are thrown away. For 5 seconds one tap takes it back.' } }] : []),
      ...(l.paused ? [] : [{ label: 'Pause', act: post('pause', { on: true }), tell: { about: 'A break', body: s.hey ? 'It only listens for its name.' : 'The microphone goes off, which saves battery.' } },
        { label: 'Rest the lens', act: { do: 'dark', device: at.device }, tell: { about: 'Saves battery', body: 'The lens goes dark, and it keeps listening and writing. A new answer or any touch lights it.' } }])] };
  }
  // One tap on an answer: what you can do with it, the harmless one first.
  if (at.name === 'askdo') {
    const a = agentOf(s, at.device, at.agent), strong = strongMind(a), to = { device: at.device, agent: at.agent };
    if (!s.status[at.device]?.online || !a || a.status !== 'done') return { ...base, title: a?.name ?? 'Ask', items: [{ label: 'Back', act: { do: 'return' } }], body: 'Nothing to do here now.' };
    return { ...base, title: a.name, items: [
      { label: 'Ask more', act: { do: 'more' }, tell: { about: 'Go on with this chat', body: 'It remembers what was said here.' } },
      ...(at.agent === 'browse' && source(a.reply) ? [{ label: 'Open the page', act: { do: 'webopen', url: source(a.reply) }, tell: { about: 'Read it yourself', body: new URL(source(a.reply)).hostname.replace(/^www\./, '') } }] : []),
      ...(a.drawing ? [{ label: 'See the drawing', act: { do: 'draw' }, tell: { about: 'Made for this answer', body: 'Or swipe down in the answer.' } }] : []),
      ...(strong && a.by !== strong.id ? [{ label: 'Stronger answer', act: { do: 'send', ...to, model: strong.id, better: true, text: a.asked }, tell: { about: `Asks ${strong.name} the same`, body: `It checks this answer. It can take a minute.\n${a.usage ? usedLong(a.usage) : ''}` } }] : []),
      ...(a.models?.length > 1 ? [{ label: `AI: ${mindOf(s, a).name}`, key: 'model', act: go('models', to), tell: { about: 'Tap to change', body: 'For the next question, in the same chat.' } }] : []),
      ...(at.agent !== 'browse' && s.browse && browser(s, best) ? [{ label: 'Browse for it', act: { do: 'send', device: browser(s, best).device, agent: 'browse', text: a.asked }, tell: { about: 'Reads pages on the web', body: `The same question again. Only the question goes along, not your notes.${s.hey ? `\nOr say "Hey ${s.name}, look it up".` : ''}` } }] : []),
      ...(a.canSave ? [a.saved ? { label: 'Saved', key: 'save', act: { do: 'return' }, tell: { about: 'It is in Obsidian', body: 'Ask can find it again.' } } : { label: 'Save', key: 'save', act: { do: 'keepchat', ...to }, tell: { about: 'Keeps it in Obsidian', body: 'In the folder Asks. Ask can find it again.' } }] : []),
      { label: 'New chat', key: 'fresh', act: { do: 'dropchat', ...to }, tell: { about: 'Starts over', body: `This chat is deleted${a.saved ? '; what you saved in Obsidian stays' : ''}.\nFor 5 seconds one tap takes it back.` } },
    ] };
  }
  if (at.name === 'models') {
    const a = agentOf(s, at.device, at.agent), all = a?.models ?? [], now = mindOf(s, a), extra = all.filter((m) => m.extra), onIt = extra.find((m) => m.id === (at.key ?? now.id));
    const row = (m) => ({ label: m.name, key: m.id, mark: m.id === now.id ? 'now' : '', act: { do: 'model', model: m.id, ...(at.again && { text: at.again }) }, tell: { about: m.about, body: at.again ? 'Gets the same question now.' : `${m.strong ? usedLong(a.usage) : m.free ? 'Uses nothing of your plan.' : planUsed(a.usage)}${s.hey ? `\nOr say "Hey ${s.name}, switch to ${m.name}".` : ''}` } });
    // The short list first; the other AIs are one tap further, in the same place, so the way back stays as short.
    const more = extra.length && !at.more ? [{ label: 'More', key: onIt?.id ?? 'more', mark: now.extra ? 'now' : '', act: { do: 'moreais', key: (onIt ?? extra[0]).id }, tell: { about: 'Other AIs', body: extra.map((m) => m.name).join('\n') } }] : [];
    return { ...base, title: 'Which AI', items: [...(at.more ? extra : all.filter((m) => !m.extra)).map(row), ...more], body: a?.models ? '' : 'Nothing to choose here now.' };
  }
  // A new T3 Code chat on one screen: your last choices are already there. Tap a line to change it.
  if (at.name === 'newchat') {
    const c = s.data[`choices:${at.device}`], title = 'New chat', to = { device: at.device, agent: at.agent };
    if (!c || typeof c === 'string') return { ...base, title, body: c || 'Loading...' };
    const { project, ai, model, effort, mode } = chosen(c, s.choice);
    if (!project || !model) return { ...base, title, body: project ? 'No AI is signed in, in T3 Code.' : 'No folders yet. Add one in T3 Code.' };
    const list = (kind, all, now, hint, name = (x) => x.name) => ({ title: kind, hint, rows: all.map((x) => ({ label: name(x), key: x.id, mark: x.id === now?.id ? 'now' : '', act: { do: 'choose', choice: { [kind.toLowerCase()]: x.id } } })) });
    // A long list starts short: the first ones and yours, then all of them.
    const few = ai.models.length > 14 && !at.all, models = list('Model', few ? ai.models.filter((m, i) => i < 11 || m === model) : ai.models, model, 'Your favourites in T3 Code come first.');
    if (few) models.rows.push({ label: `All ${ai.models.length} models`, act: { do: 'all' } });
    const desks = s.devices.filter((x) => s.status[x.id]?.online && agentOf(s, x.id, 't3')?.ready), here = deviceOf(s, at.device);
    const fields = [...(desks.length > 1 ? [{ title: 'Computer', hint: 'Its own folders and AIs.', rows: desks.map((x) => ({ label: x.name, key: x.id, mark: x.id === here.id ? 'now' : '', act: { do: 'desk', device: x.id } })), now: here }] : []),
      list('AI', c.ais, ai, 'Each uses your own plan.'), models,
      ...(effort ? [list('Effort', model.effort.list, effort, 'More effort is slower and uses more of your plan.')] : []), list('Folder', c.projects, project, 'The AI works in this folder.'),
      ...(ai.modes?.length > 1 ? [list('Mode', ai.modes, mode, 'Auto asks you only when it is unsure.')] : [])];
    const field = fields.find((f) => f.title === at.field);
    if (field) return { ...base, title, about: field.title, items: field.rows, body: field.hint };
    const draft = { project: project.id, ai: ai.id, model: model.id, ...(effort && { effort: effort.id }), ...(mode && { mode: mode.id }), label: [model.name, effort?.name].filter(Boolean).join(', ') };
    // Each choice stands on the same line as its name.
    return { ...base, title: `New chat   ${mode ? MODES[mode.id] : 'auto'}`, about: 'Tap, then say what to do', body: [desks.length > 1 && here, ai, model, effort, project, ai.modes?.length > 1 && mode].filter(Boolean).map((x) => pxTruncate(x.name, ROOM[s.layout].width)).join('\n'),
      items: [{ label: 'Talk', act: { ...go('chat', { ...to, page: 0, draft }), talk: true } }, ...fields.map((f) => ({ label: f.title, act: go('newchat', { ...to, field: f.title, key: f.rows.find((r) => r.mark)?.key }) }))] };
  }
  if (at.name === 'liveview') return { ...base, ...livePage(s, at) };
  if (at.name === 'livenotes') { const all = notesPages(s.data[`live:${at.device}`]?.live), i = Math.min(at.page, all.length - 1); return { ...base, title: 'Listen', right: all.length > 1 ? `${i + 1}/${all.length}` : '', about: s.data[`live:${at.device}`]?.live?.on ? 'Note so far' : 'Last note', body: all[i], count: all.length }; }
  if (at.name === 'settings') return { ...base, title: 'Settings', items: [...(s.hey ? [{ label: `Name: ${s.name}`, key: 'name', act: { do: 'name' }, tell: { about: 'Tap for another name', body: `${NAMES.join(', ')}.\nThese were heard best in our test.` } }] : []), { label: s.layout === 'laptop' ? 'Use phone style' : 'Use laptop style', act: { do: 'layout' } }, { label: s.device ? `Runs on: ${d.name}` : 'Runs on: automatic', act: go('devices') }, { label: 'Help', act: go('info', { title: 'Help', text: 'Swipe to move, tap to choose.\nDouble tap to leave. Home shows what is still running, and how to stop it.\nIn Listen and on the map, one tap shows Stop and the rest.\nIn Listen: swipe up for the answers, down for the words, hold to ask.' }) }], about: `Screen style: ${s.layout}`, body: `Listen runs on ${d.name}.` };
  if (at.name === 'chat') return { ...base, ...chatPage(s, at) };
  if (at.name === 'chatmenu') {
    const a = agentOf(s, at.device, at.agent);
    const where = deviceOf(s, at.device);
    if (!s.status[at.device]?.online || !a) return { ...base, title: where.name, body: `${where.name} is off.` };
    const to = { device: at.device, agent: at.agent };
    return { ...base, title: `${a.name}   ${where.name}`, about: big(stateOf(a)), body: `Open the chat, or pick a ready-made message.`,
      items: [{ label: 'Open chat', act: go('chat', { ...to, page: 0 }) }, { label: 'Sessions', act: { ...go('sessions', { ...to, agentName: a.name }), load: { do: 'sessions', ...to } } },
        { label: 'Approvals', act: go('approvals') }, ...s.prompts.map((p) => ({ label: p.label, act: { do: 'send', ...to, text: p.text } })),
        { label: 'New chat', act: { do: 'new', ...to } }] };
  }
  if (at.name === 'sessions') {
    const list = s.data[`sessions:${at.device}:${at.agent}`];
    const title = `${at.agentName} sessions`;
    if (!Array.isArray(list)) return { ...base, title: at.live ? 'T3 Code' : title, body: list ?? 'Loading...' };
    // T3 Code sessions open straight away, on the latest answer.
    if (at.live) {
      const open = agentOf(s, at.device, at.agent), said = (x) => (x.id === open?.session && open.reply ? open.reply : s.data[`history:${at.device}:${at.agent}:${x.id}`]);
      return { ...base, title: 'T3 Code', items: [
        { label: '+ New chat', act: { ...go('newchat', { device: at.device, agent: at.agent }), load: { do: 'choices', device: at.device } }, tell: { about: 'Start something new', body: 'With the AI, model and effort you used last.' } },
        // The right side shows that chat straight away. ! needs you, ... is working.
        ...list.slice(0, 18).map((x) => { const working = x.id === open?.session && open.status === 'busy', words = said(x);
          return { label: x.title.slice(0, 64), key: x.id, mark: x.waiting ? '!' : working ? '...' : '', act: { do: 'open', device: at.device, agent: at.agent, id: x.id, session: x.id }, tell: { about: x.waiting ? 'Needs you' : working ? 'Working' : x.folder, body: fits(words ? plain(words).replace(/^AI: /, '') : `${x.title}\n...`, s) } }; }),
        { label: 'Computers', act: go('code'), tell: { about: 'And more', body: 'Other computers, approvals and settings.' } }] };
    }
    return { ...base, title, about: 'Newest first', body: list.length ? 'Tap one to read it.\n\nYou can continue the ones you started from the glasses.' : 'No sessions yet.',
      items: list.map((x) => ({ label: pxTruncate(x.title, s.layout === 'laptop' ? 150 : 500).slice(0, 64),
        act: { ...go('session', { device: at.device, agent: at.agent, id: x.id, title: x.title, folder: x.folder, mine: x.mine, page: 0 }), load: { do: 'history', device: at.device, agent: at.agent, id: x.id } } })) };
  }
  if (at.name === 'session') {
    const text = s.data[`history:${at.device}:${at.agent}:${at.id}`] ?? 'Loading...';
    const all = pages(text, ROOM[s.layout]);
    const page = Math.min(at.page, all.length - 1);
    return { ...base, title: at.title, about: at.folder, body: all[page] + (all.length > 1 ? `\n(${page + 1} of ${all.length})` : ''),
      items: [{ label: 'Next page', act: { do: 'page', count: all.length } }, ...(at.mine ? [{ label: 'Continue', act: { do: 'open', device: at.device, agent: at.agent, id: at.id } }] : [])] };
  }
  if (at.name === 'approvals') {
    const list = approvals(s);
    return { ...base, title: 'Approvals', about: list.length ? 'Tap one to read it' : '', items: list.map((p) => ({ label: p.agent.name, key: p.requestId, act: { do: 'go', to: approveScreen(p.device, p.agent) } })),
      body: list.length ? list.map((p) => `${p.agent.name} on ${p.device.name}: ${p.tool}`).join('\n') : 'Nothing is waiting for you.' };
  }
  if (at.name === 'approve') {
    const live = approvals(s).find((p) => p.requestId === at.requestId && p.device.id === at.device && p.agent.id === at.agent);
    const title = 'Needs your OK', about = `${at.agentName} on ${at.deviceName}`;
    if (!live) return { ...base, title, about, items: [], body: 'This request is closed.\nIt expired or was already answered.' };
    const all = pages(`${at.tool}: ${at.detail}\nFolder: ${at.folder}`, ROOM.approve);
    const last = at.page >= all.length - 1;
    const answer = (choice) => ({ do: 'answer', device: at.device, agent: at.agent, requestId: at.requestId, choice });
    return { ...base, title, about, buttons: true, right: live.secondsLeft === null ? '' : `${Math.ceil(live.secondsLeft / 5) * 5}s left`, body: `${all[Math.min(at.page, all.length - 1)]}${all.length > 1 ? `\n(${at.page + 1} of ${all.length})` : ''}`,
      items: [{ label: 'Deny', act: answer('deny') }, ...(!last ? [{ label: 'Read more', act: { do: 'page', count: all.length } }] : at.canAllow ? [{ label: 'Allow once', act: answer('allow') }, ...(at.always ? [{ label: at.always === 'acceptAlways' ? 'Allow always' : 'Allow this session', act: answer('always') }] : [])] : [])] };
  }
  if (at.name === 'devices') return { ...base, title: 'Settings', about: 'Which computer does the work?', items: [{ label: 'Automatic', key: 'auto', tell: { body: `The quickest one that can.\nIf it goes off, another takes over.\n${s.devices.filter((x) => x.kind !== 'phone').map((x) => `${x.name}: ${deviceState(s, x)}`).join('\n')}` }, act: { do: 'device', id: '' } }, ...s.devices.filter((x) => x.kind !== 'phone').map((x) => ({ label: x.name, key: x.id, act: { do: 'device', id: x.id } }))], body: s.devices.filter((x) => x.kind !== 'phone').map((x) => `${x.name}: ${deviceState(s, x)}`).join('\n') };
  return { ...base, title: 'G2 Hub', about: at.title, body: at.text };
}

// After sending, starting or opening a chat, show that chat from its first page.
function toChat(s, { device, agent, session = screen(s).session }) {
  const list = s.stack.findIndex((x) => x.name === 'sessions' && x.live && x.device === device && x.agent === agent);
  if (agent === 'browse') return [{ name: 'home', key: 'Ask' }, { name: 'chat', device, agent, page: 0 }];
  // About the note you have open: its answer lies on top of it, and going back shows the note.
  if (agent === 'ask' && noteOpen(s)) return [...s.stack.slice(0, s.stack.indexOf(noteOpen(s)) + 1).filter((x) => x.name !== 'noteslist'), { name: 'chat', device, agent, page: 0 }];
  if (agent === 'ask') return [{ name: 'home', key: 'Ask' }, { name: 'chat', device, agent, page: 0 }];
  if (list >= 0) return [...s.stack.slice(0, list + 1), { name: 'chat', device, agent, session, page: 0 }];
  const i = s.stack.findIndex((x) => x.name === 'chatmenu' && x.device === device && x.agent === agent);
  return i < 0 ? s.stack : [...s.stack.slice(0, i + 1), { name: 'chat', device, agent, page: 0 }];
}
// The computer has another T3 Code session open than the one on this screen: nothing may be sent.
const elsewhere = (a, at) => !!a.sessions && a.session !== at.session;
// Your words go out: into this chat, or as the first message of a new one.
function sendWords(s, to, text, now) {
  const at = screen(s), next = { ...s, note: '', talk: null, since: now };
  if (at.name === 'chat' && at.draft) return at.asked ? { state: s, effect: null } : { state: { ...next, stack: [...s.stack.slice(0, -1), { ...at, asked: text }] }, effect: { do: 'start', device: at.device, agent: at.agent, text, ...at.draft } };
  return { state: { ...next, stack: toChat(s, to) }, effect: { do: 'send', device: to.device, agent: to.agent, text, ...(to.agent === 'ask' && noteOpen(s) && { note: noteOpen(s).id }), ...(at.session && { session: at.session }) } };
}
const speak = (s, next, to) => ({ state: { ...next, talk: { phase: 'starting', text: '' } }, effect: { do: 'talk', what: 'start', ...to } });
// A tap in a chat does what the bar says. It can open an approval, never answer one.
function tapChat(s, e) {
  const at = screen(s), to = { device: at.device, agent: at.agent, ...(at.session && { session: at.session }) }, a = seenAs(s, at), st = s.status[at.device];
  const next = { ...s, note: '', since: e.now };
  if (s.talk?.phase === 'listening') return { state: { ...next, talk: { ...s.talk, phase: 'checking', send: !!a?.quick } }, effect: { do: 'talk', what: 'finish', ...to } };
  if (s.talk?.phase === 'ready') return sendWords(s, to, s.talk.text, e.now);
  if (s.talk || !st?.online || !a || elsewhere(a, at)) return { state: s, effect: null };
  if (a.approval) return { state: { ...next, revision: s.revision + 1, stack: [...s.stack, approveScreen(deviceOf(s, at.device), a)] }, effect: null };
  if (a.quick && a.status === 'busy' && e.now - s.since >= HALT_MS) return { state: next, effect: { do: 'chat', what: 'halt', device: at.device, agent: at.agent } };
  if (a.status === 'busy' || st.voice) return { state: s, effect: null };
  // This AI is not to be had now: a tap offers the others, and the one you pick gets the same question.
  if (others(a)) return { state: { ...next, revision: s.revision + 1, stack: [...s.stack, { name: 'models', device: at.device, agent: at.agent, again: a.asked, key: a.models.find((m) => m.id !== a.by && !m.full)?.id }] }, effect: null };
  return speak(s, next, to);
}

// Tap, then hold: speak while holding, and lifting your finger ends it. A question AI gets the words
// at once. A coding agent can change files, so its words are shown first and need one more tap.
function holdChat(s, e) {
  const at = screen(s), a = seenAs(s, at), st = s.status[at.device], same = { state: s, effect: null };
  if (at.name === 'liveview') return s.data[`live:${at.device}`]?.live?.on ? { state: { ...s, note: '', since: e.now }, effect: { do: 'live', device: at.device, what: 'help' } } : same;
  if (at.name !== 'chat') return same;
  // The tap that begins the hold may already have started the microphone.
  if (s.talk) return ['starting', 'listening'].includes(s.talk.phase) ? { state: { ...s, talk: { ...s.talk, hold: true } }, effect: null } : same;
  if (!st?.online || !a || elsewhere(a, at) || a.approval || a.status === 'busy' || st.voice) return same;
  return { state: { ...s, note: '', since: e.now, talk: { phase: 'starting', text: '', hold: true } }, effect: { do: 'talk', what: 'start', device: at.device, agent: at.agent } };
}
function liftChat(s, e) {
  const at = screen(s), to = { do: 'talk', device: at.device, agent: at.agent };
  if (!s.talk?.hold || !['starting', 'listening'].includes(s.talk.phase)) return { state: s, effect: null };
  // Let go before the microphone was on: nothing was heard yet, so it just goes on listening, and a tap sends.
  if (s.talk.phase === 'starting') return { state: { ...s, talk: { ...s.talk, hold: false } }, effect: null };
  return { state: { ...s, since: e.now, talk: { ...s.talk, phase: 'checking', send: !!agentOf(s, at.device, at.agent)?.chat && !at.draft } }, effect: { ...to, what: 'finish' } };
}

// Speaking an order without its name: hold, or Even's own menu.
function sayIt(s, e, hold) {
  const d = best(s, 'talk'), v = s.status[d.id];
  if (s.talk || !v?.online || v.voice) return { state: s, effect: null };
  return { state: { ...s, note: '', hears: null, since: e.now, talk: { phase: 'starting', text: '', hold, order: true, device: d.id } }, effect: { do: 'talk', what: 'start', device: d.id, agent: 'hub' } };
}
function sayingIt(s, e) {
  const to = { do: 'talk', device: s.talk.device, agent: 'hub' }, same = { state: s, effect: null };
  if (e.type === 'back') return { state: { ...s, talk: null, note: '', since: e.now }, effect: { ...to, what: 'cancel' } };
  if (e.type === 'lift' && s.talk.phase === 'starting') return { state: { ...s, talk: { ...s.talk, hold: false } }, effect: null }; // let go too early: it goes on, and a tap ends it
  if (s.talk.phase === 'starting' && e.type === 'hold') return { state: { ...s, talk: { ...s.talk, hold: true } }, effect: null };
  if (s.talk.phase !== 'listening' || !(e.type === 'tap' || (e.type === 'lift' && s.talk.hold))) return same;
  return { state: { ...s, since: e.now, talk: { ...s.talk, phase: 'checking', send: true } }, effect: { ...to, what: 'finish' } };
}
// Does what you said after "Hey Jarvis". It can only do what a tap could do, and it never answers an approval.
function order(s, e) {
  const now = { ...s, talk: null, hears: null, wait: null, dark: null, note: '', since: e.now }, on = s.devices.find((d) => s.data[`live:${d.id}`]?.live?.on), l = on && s.data[`live:${on.id}`].live, maps = best(s, 'maps').id, home = [{ name: 'home' }];
  const say = (note) => ({ state: { ...now, note }, effect: null }), act = (a, stack = s.stack) => (a ? update({ ...now, stack }, { type: 'act', act: a, now: e.now }) : say('That is not here'));
  const row = (label) => act(pageOf({ ...now, stack: home }, best(s, 'talk')).items.find((i) => i.label === label)?.act, home);
  const talk = (what, more) => ({ state: now, effect: { do: 'live', device: on.id, what, ...more } });
  const due = (what, more, words) => ({ state: { ...now, due: { act: { do: 'live', device: on.id, what, ...more }, at: e.now + DUE_MS, say: words } }, effect: null });
  const stop = (keep) => due('stop', keep === undefined ? {} : { keep }, (keep ?? l.kept) && !l.demo ? 'Stopping and saving' : 'Stopping, not saved');
  const asks = agentOf(s, best(s, 'ask').id, 'ask'), called = (who) => (who === 'strong' ? strongMind(asks) : asks?.models?.find((m) => m.id === who || (who === 'chatgpt' && /gpt/i.test(m.id + m.name)))), missing = (who) => say(`${{ chatgpt: 'ChatGPT', deepseek: 'DeepSeek', kimi: 'Kimi', muse: 'Muse', 'deepseek-paid': 'Paid DeepSeek', 'muse-paid': 'Paid Muse' }[who] ?? 'The strong one'} is not in Ask yet`);
  // "Ask Kimi ...": that one, for this question only.
  const ask = (text, who) => { if (on) return talk('help', { text, ...((who === 'strong' || (who && called(who)?.strong)) && { strong: true }) }); if (!asks?.ready) return say('Ask is not set up'); if (who && !called(who)) return missing(who); const to = { device: noteOpen(s)?.shelf ?? best(s, 'ask').id, agent: 'ask' }, r = sendWords({ ...now, stack: toChat(s, to) }, to, text, e.now); return who ? { ...r, effect: { ...r.effect, model: called(who).id } } : r; };
  const moveTo = (next) => ({ state: { ...now, ...next, revision: s.revision + 1 }, effect: null });
  // In front of an answer from Ask, "save it" and "delete this chat" are about that chat.
  const front = screen(s), shown = !on && ['chat', 'askdo'].includes(front.name) && ['ask', 'browse'].includes(front.agent) && agentOf(s, front.device, front.agent), chatTo = { device: front.device, agent: front.agent };
  const known = command(e.text), c = known?.soft && !s.browse ? null : known;
  if (!c) {
    if (e.sure && on && !isQuestion(e.text)) return say('That is not something I can do');
    if (e.sure || isQuestion(e.text) || !s.status[best(s, 'ask').id]?.can?.ask) return ask(e.text);
    return { state: { ...now, waits: s.waits + 1, wait: { n: s.waits + 1 } }, effect: { do: 'order', device: best(s, 'ask').id, text: e.text, n: s.waits + 1 } };
  }
  if (c.stop) return on ? stop() : s.nav ? act({ do: 'unroute', device: s.nav.device }) : say('Nothing is running');
  if (c.talk === 'start') return on || c.keep !== false ? row('Listen') : act({ do: 'go', to: [{ name: 'live', device: best(s, 'talk').id }, { name: 'liveview', device: best(s, 'talk').id }], load: { do: 'live', device: best(s, 'talk').id, what: 'start', keep: false } }, home);
  if (c.strong) return on ? talk('help', { strong: true }) : shown?.reply && shown.status === 'done' && front.agent === 'ask' ? (strongMind(shown) ? act({ do: 'send', ...chatTo, model: strongMind(shown).id, better: true, text: shown.asked }) : missing('strong')) : say('Ask something first');
  if (c.chat === 'delete' || (c.talk === 'save' && !on)) return !shown || shown.status !== 'done' ? say(on ? 'Say: stop, don\'t save' : 'There is no chat here') : c.chat ? act({ do: 'dropchat', ...chatTo }) : shown.canSave ? { state: now, effect: { do: 'chat', what: 'save', ...chatTo } } : say('No Obsidian on this computer');
  if (c.talk && !on) return say('Listen is not on');
  if (c.talk === 'stop') return stop(c.keep);
  // "Stop listening" ... "don't save": the second part changes what is about to happen.
  if (c.talk === 'nosave') return s.due?.act.what === 'stop' ? stop(false) : due('keep', { on: false }, 'This session will not be saved');
  if (c.talk === 'save') return s.due?.act.what === 'stop' ? stop(true) : talk('keep', { on: true });
  if (c.talk === 'pause' || c.talk === 'resume') return talk('pause', { on: c.talk === 'pause' });
  if (c.talk === 'cues') return talk('cues', { on: c.on });
  if (c.talk === 'help') return talk('help');
  if ('subs' in c) return { state: { ...now, subs: c.subs }, effect: null };
  if ('priv' in c) return s.priv === c.priv ? say(`Private is ${c.priv ? 'on' : 'off'} already`) : { state: { ...now, priv: c.priv, bare: false, note: `Private is ${c.priv ? 'on' : 'off'}`, revision: s.revision + 1 }, effect: { do: 'save', priv: c.priv } };
  if (c.route) return s.nav ? act({ do: 'unroute', device: s.nav.device }) : say('No route is running');
  if (c.go === 'home') return { state: { ...now, stack: home, revision: s.revision + 1 }, effect: null };
  // In a talk "my note" is the one being written. Otherwise your notes, all of them or the one you name.
  if (c.notes === 'last' && !on && shelfOf(s, best)) return findNotes(now, 'last', { best, moved: moveTo });
  if (c.notes && c.notes !== 'last') return findNotes(now, c.notes, { best, moved: moveTo });
  if (c.go === 'notes') return act(openNotes(s, best), home);
  if (c.notes) return act({ do: 'go', to: [{ name: 'live', device: best(s, 'talk').id }, { name: 'livenotes', device: best(s, 'talk').id, page: 0 }], load: { do: 'live', device: best(s, 'talk').id } }, home);
  if (c.mind === 'list') { const to = { device: best(s, 'ask').id, agent: 'ask' }; return !asks?.models ? say('Nothing to choose here now') : { state: { ...now, stack: [...toChat(s, to), { name: 'models', ...to, key: mindOf(s, asks).id }], revision: s.revision + 1 }, effect: null }; }
  if (c.mind || c.go === 'strong') { const m = called(c.mind ?? 'strong'); if (!m) return missing(c.mind); const next = { ...now, model: m.id, note: `${m.name} from now on`, revision: s.revision + 1 }; if (c.mind) return { state: next, effect: { do: 'save', model: m.id } }; const r = update({ ...next, stack: home }, { type: 'act', act: openChat(next, best(s, 'ask').id, asks), now: e.now }); return { ...r, effect: r.effect ? { ...r.effect, keep: { model: m.id } } : { do: 'save', model: m.id } }; }
  if (c.go === 'approvals' || c.go === 'settings') return act(go(c.go), home);
  if (c.go === 'web') return act(go('web', { device: maps }), [{ name: 'home', key: 'Options' }]);
  // The page of a new chat on that computer. Nothing is sent: Talk is a tap of your own.
  if (c.fresh === '' && shown && shown.turns) return act({ do: 'dropchat', ...chatTo }); // in front of Ask it is a new chat with Ask
  if (c.fresh !== undefined) {
    const short = (t) => t.toLowerCase().replace(/[^a-z0-9]/g, ''), desks = s.devices.filter((d) => d.kind !== 'phone'), ready = (d) => s.status[d.id]?.online && agentOf(s, d.id, 't3')?.ready;
    const d = c.fresh ? desks.find((x) => short(x.name) === short(c.fresh)) : [best(s, 'talk'), ...desks].find(ready) ?? desks[0];
    if (!d) return say(`No computer called ${big(c.fresh)}`.slice(0, 40));
    if (!s.status[d.id]?.online) return say(`${d.name} is off`);
    if (!ready(d)) return say(`Open T3 Code on ${d.name} first`);
    return act({ ...go('newchat', { device: d.id, agent: 't3' }), load: { do: 'choices', device: d.id } }, [{ name: 'home', key: 'T3 Code' }]);
  }
  if (c.go) return row({ maps: 'Maps', ask: 'Ask', t3: 'T3 Code' }[c.go]);
  if (c.back) return update(now, { type: 'back', now: e.now });
  if (c.close) return act({ do: 'close' }, home);
  // Turned on, the AI reads and answers. An address is still simply opened, and without a computer the search does it alone.
  // "Look it up", in front of an answer: the same question, this time with pages.
  const it = c.find && /^(?:it|this|that)$/i.test(c.find); if (it && !shown?.asked) return say('Say what to look for');
  if (it) c.find = shown.asked;
  const ai = c.find && s.browse && !goesTo(c.find) && browser(s, best);
  if (ai) return ai.agent.status === 'busy' ? say('It is still reading. One moment') : sendWords({ ...now, stack: toChat(s, { device: ai.device, agent: 'browse' }) }, { device: ai.device, agent: 'browse' }, c.find, e.now);
  if (c.find) { const r = update({ ...now, stack: [{ name: 'home', key: 'Options' }, { name: 'web', device: maps }] }, { type: 'send', agent: 'web', device: maps, text: c.find, now: e.now }); return s.browse && !goesTo(c.find) ? { ...r, state: { ...r.state, note: 'The AI is not there: only searching' } } : r; }
  if (c.pick) return ['places', 'trips', 'webfound', 'weblinks'].includes(screen(s).name) ? act(view(s).items[c.pick - 1]?.act) : say('Nothing to pick here');
  if (c.zoom) return s.nav?.route && !s.nav.trip ? update({ ...now, stack: [{ name: 'home', key: 'Maps' }, { name: 'maps', device: s.nav.device }, { name: 'map', device: s.nav.device }] }, { type: 'swipe', by: c.zoom, now: e.now }) : say('No map is open');
  const at = [{ name: 'home', key: 'Maps' }, { name: 'maps', device: maps }];
  if (c.near) return act({ do: 'nearby', device: maps, kind: c.near }, at);
  if (c.ask) return ask(c.ask, c.who);
  if (c.keep) { const tag = label(c.keep), home = homely(tag), to = s.nav && !s.nav.demo && s.nav.to; return act(to ? { do: 'tag', tag, home, spot: to } : { do: 'spot', tag, home }, s.nav ? [...at, { name: 'map', device: s.nav.device }] : at); }
  const by = c.by ?? s.by, homes = s.places.filter(isHome), tag = placeCalled(s.places, c.place) ?? (c.place === 'home' && homes.length === 1 ? homes[0] : null);
  if (tag) return act({ do: 'route', device: maps, by, to: { name: tag.name, area: tag.area ?? '', lat: tag.lat, lon: tag.lon } }, at);
  if (c.place === 'home' && homes.length) return act(go('saved', { device: maps, home: true }), at);
  if (c.place === 'home' || c.place === 'work') return say(`No ${big(c.place)} saved yet`);
  return update({ ...now, by, stack: at }, { type: 'send', agent: 'maps', device: maps, text: c.place, now: e.now });
}

// Returns the next state plus at most one thing for the outside to do.
export function update(s, e) {
  const moved = (next) => ({ state: { ...s, note: '', ...next, since: e.now, revision: s.revision + 1 }, effect: null });
  const same = { state: s, effect: null };
  if (e.type === 'status') {
    const late = e.value.online && (e.value.took ?? e.value.ms) > BAD_MS, next = { ...s, status: { ...s.status, [e.device]: e.value }, slow: { ...s.slow, [e.device]: late ? (s.slow[e.device] ?? 0) + 1 : 0 } };
    // The first choice waits until every computer was looked at once, so it is not just the one that spoke first.
    if (!Object.keys(s.using).length && s.devices.some((d) => d.url && !next.status[d.id])) return { state: next, effect: null };
    return { state: { ...next, using: ['talk', 'ask', 'maps'].reduce((using, job) => ({ ...using, [job]: best({ ...next, using }, job).id }), s.using) }, effect: null };
  }
  // The computer that was listening went away and another took over: every open page follows it.
  if (e.type === 'moved') return { state: { ...s, revision: s.revision + 1, stack: s.stack.map((x) => (/^live/.test(x.name) && x.device === e.from ? { ...x, device: e.to } : x)), data: { ...s.data, [`live:${e.from}`]: undefined, [`live:${e.to}`]: e.value } }, effect: null };
  // A fresh list of chats also means their words are fetched fresh.
  if (e.type === 'data' && e.key.startsWith('live:')) {
    // A closer look goes back to all three by itself, once you leave it alone for a while.
    const at = screen(s), over = at.name === 'liveview' && (at.focus || (at.spot && !at.read)) && e.value?.live?.on && e.key === `live:${at.device}` && e.now - at.looked > (/drawing$/.test(at.spot ?? '') ? DRAWN_MS : LOOK_MS);
    // Read long enough: a newer answer may take its place now. Without one it stays where you are, only dim.
    const newer = over && (lastAnswer(e.value.live)?.n ?? -1) > (at.newest ?? -1);
    const idle = at.name === 'livedo' && e.now - Math.max(at.looked ?? 0, s.since) > LIST_MS;
    return { state: { ...s, data: { ...s.data, [e.key]: e.value }, ...(idle && { stack: s.stack.slice(0, -1), revision: s.revision + 1 }), ...(over && { stack: [...s.stack.slice(0, -1), { ...at, focus: undefined, ...(at.spot && (newer || /drawing$/.test(at.spot)) ? { spot: undefined } : { read: true }) }] }) }, effect: null };
  }
  if (e.type === 'data') { const old = e.key.startsWith('sessions:') && e.key.replace('sessions:', 'history:'); return { state: { ...s, data: { ...(old ? Object.fromEntries(Object.entries(s.data).filter(([k]) => !k.startsWith(`${old}:`))) : s.data), [e.key]: e.value } }, effect: null }; }
  if (e.type === 'note') return { state: { ...s, note: e.text }, effect: null };
  if (e.type === 'awake') return { state: { ...s, awake: e.on, ...(!e.on && { hears: null }) }, effect: null };
  if (e.type === 'hears') return { state: { ...s, hears: e.text }, effect: null };
  // An order you took back, whose meaning comes in late, is dropped.
  if (e.type === 'order' && e.n !== undefined && e.n !== s.wait?.n) return same;
  if (e.type === 'order' || (e.type === 'send' && e.agent === 'hub')) return order(s, e);
  if (e.type === 'due') {
    if (!s.due || e.now < s.due.at) return same;
    const { act } = s.due;
    if (act.do === 'chat') { const here = screen(s), gone = (x) => ({ ...x, status: 'idle', asked: '', reply: '', error: '', tool: '', drawing: 0, saved: false, turns: 0 }), st = s.status[act.device];
      return { state: { ...s, due: null, note: '', since: e.now, revision: s.revision + 1, ...(st?.agents && { status: { ...s.status, [act.device]: { ...st, agents: st.agents.map((x) => (x.id === act.agent ? gone(x) : x)) } } }), ...(['chat', 'askdo'].includes(here.name) && here.agent === act.agent && { stack: [{ name: 'home', key: 'Ask' }] }) }, effect: act }; }
    return { state: { ...s, due: null, note: '', since: e.now, ...(act.what === 'stop' && /^(live|home)/.test(screen(s).name) && { stack: [{ name: 'home', key: 'Listen' }], revision: s.revision + 1 }) }, effect: act };
  }
  // Woken by accident, or changed your mind: one tap, and nothing happens.
  if ((e.type === 'tap' || e.type === 'back') && (s.due || s.wait || s.hears !== null)) {
    const on = s.devices.find((d) => s.data[`live:${d.id}`]?.live?.on);
    return { state: { ...s, due: null, wait: null, hears: null, note: s.due ? 'Cancelled. It goes on' : 'Cancelled', since: e.now }, effect: s.hears === null ? null : { do: 'unhear', live: on?.id } };
  }
  // The first touch on a resting lens only lights it.
  if (s.dark && screen(s).name === 'liveview' && ['tap', 'back', 'swipe'].includes(e.type)) return { state: { ...s, dark: null, note: '', since: e.now }, effect: null };
  if (s.talk?.order && ['tap', 'back', 'hold', 'lift', 'swipe'].includes(e.type)) return sayingIt(s, e);
  if (e.type === 'hold' && canHold(s)) return sayIt(s, e, true);
  if (e.type === 'menu' && e.label === 'Say a command') return sayIt(s, e, false);
  const maps = mapsUpdate(s, e, { at: screen(s), moved, item: null });
  if (maps) return maps;
  const notes = notesUpdate(s, e, { at: screen(s), moved, best,
    ask: (next, text) => { const n = screen(s), to = { device: n.shelf, agent: 'ask' }, a = agentOf(next, n.shelf, 'ask'); return !next.status[n.shelf]?.online || !a?.ready ? { state: { ...next, note: 'Ask is not there now' }, effect: null } : sendWords(next, to, text, e.now); },
    speak: () => mapsAct(s, { do: 'where' }, e, { at: screen(s), moved }) });
  if (notes) return notes;
  const web = webUpdate(s, e, { at: screen(s), moved, split: (text) => pages(text, ROOM.full) });
  if (web) return web;
  if (e.type === 'reopen') return moved({ stack: e.stack });
  if (e.type === 'resume') return moved({ stack: [{ name: 'home' }, { name: 'live', device: e.device }, { name: 'liveview', device: e.device }] });
  if (e.type === 'swipe' && screen(s).name === 'liveview') {
    const at = screen(s), l = s.data[`live:${at.device}`]?.live;
    const put = (more) => ({ state: { ...s, note: '', stack: [...s.stack.slice(0, -1), { ...at, looked: e.now, read: false, ...more }] }, effect: null });
    if (at.focus) return e.by < 0 ? put({ focus: undefined }) : same;
    // Down reads on, to the newest answer and at the very end to the words; up goes back to the start of this answer, then to older ones.
    const all = l ? entries(l, s.subs) : [], i = placeOf(all, at.spot);
    if (e.by > 0 && i >= all.length - 1) return l?.lines.length ? put({ focus: 'words' }) : same;
    let to = i + e.by; if (e.by < 0 && all[i]?.spot.endsWith('.0')) while (to > 0 && !all[to].spot.endsWith('.0')) to--;
    return to < 0 || !all.length ? same : put({ spot: to === placeOf(all) ? undefined : all[to].spot, newest: lastAnswer(l).n });
  }
  // An empty Ask: a swipe opens the list of AIs.
  if (e.type === 'swipe' && screen(s).name === 'chat' && !s.talk) { const at = screen(s), a = agentOf(s, at.device, at.agent); if (a?.models?.length > 1 && a.status === 'idle') return moved({ stack: [...s.stack, { name: 'models', device: at.device, agent: at.agent, key: mindOf(s, a).id }] }); }
  if (e.type === 'swipe' && ['chat', 'livenotes', 'note', 'webpage'].includes(screen(s).name)) {
    const at = screen(s), v = view(s), low = at.name === 'chat' ? -(v.before ?? 0) : 0, here = Math.max(low, Math.min(at.page, v.count - 1)), page = Math.max(low, Math.min(here + e.by, v.count - 1));
    // Past the end of an answer: what you can do with it.
    if (at.name === 'chat' && e.by > 0 && here === v.count - 1 && !s.talk) { const a = agentOf(s, at.device, at.agent); if (a?.quick && a.status === 'done' && a.reply) return moved({ stack: [...s.stack, { name: 'askdo', device: at.device, agent: at.agent }] }); }
    return { state: { ...s, note: '', stack: [...s.stack.slice(0, -1), { ...screen(s), page }] }, effect: null };
  }
  // In a list a swipe moves your place, and stops at the ends: past Deny there is nothing.
  if (e.type === 'swipe') {
    const v = view(s), pick = Math.max(0, Math.min(v.pick + e.by, v.items.length - 1));
    return pick === v.pick || !v.items.length ? same : { state: { ...s, note: '', stack: [...s.stack.slice(0, -1), { ...screen(s), pick, key: keyOf(v.items[pick]), looked: e.now }] }, effect: null };
  }
  if (e.type === 'talk') return { state: { ...s, talk: e.value, since: e.settle ? e.now : s.since }, effect: null };
  // Leaving in the middle of speaking only throws the words away; you stay in the chat.
  if (e.type === 'back' && s.talk) return { state: { ...s, talk: null, note: '', since: e.now }, effect: { do: 'talk', what: 'cancel', device: screen(s).device } };
  if (e.type === 'back' && screen(s).focus) return moved({ stack: [...s.stack.slice(0, -1), { ...screen(s), focus: undefined }] });
  // The talk and the map go straight to Home, with your place on them: one tap and you are back. Both go on.
  const home = (key, next) => moved({ stack: [{ name: 'home', key }], ...next });
  if (e.type === 'back' && screen(s).name === 'liveview') return home('Listen');
  if (e.type === 'back' && screen(s).name === 'map') {
    if (screen(s).steps) return moved({ stack: [...s.stack.slice(0, -1), { ...screen(s), steps: false }] });
    // No way was found: back to the places, to try another one.
    if (s.nav?.why && !s.nav.route) return { ...moved({ nav: null, stack: [{ name: 'home', key: 'Maps' }, { name: 'maps', device: screen(s).device }] }), effect: { do: 'arrived' } };
    return home('Maps', s.nav?.done && { nav: null });
  }
  if (e.type === 'back' && screen(s).name === 'chat') {
    const at = screen(s), a = agentOf(s, at.device, at.agent);
    return moved({ stack: s.stack.slice(0, -1), ...(a?.status === 'done' && { seen: { ...s.seen, [`${at.device}:${at.agent}`]: lastSaid(a) } }) });
  }
  if (e.type === 'back') return s.stack.length > 1 ? moved({ stack: s.stack.slice(0, -1) }) : { state: s, effect: { do: 'exit' } };
  // Typed on the phone during a talk: a question for its AI, and the answer comes like any other.
  if (e.type === 'send' && e.agent === 'live') { const at = screen(s); return s.data[`live:${e.device}`]?.live?.on ? { state: { ...s, note: '', since: e.now ?? s.since, ...(at.name === 'liveview' && { stack: [...s.stack.slice(0, -1), { ...at, spot: undefined, focus: undefined }] }) }, effect: { do: 'live', device: e.device, what: 'help', text: e.text } } : same; }
  if (e.type === 'send') return sendWords(s, { device: e.device, agent: e.agent }, e.text, e.now ?? s.since);
  // A new chat began, or could not: then your words are still there to send again.
  if (e.type === 'started' || e.type === 'notstarted') {
    const at = screen(s);
    if (at.name !== 'chat' || !at.draft) return same;
    if (e.type === 'notstarted') return { state: { ...s, talk: { phase: 'ready', text: at.asked ?? '' }, since: e.now, stack: [...s.stack.slice(0, -1), { ...at, asked: undefined }] }, effect: null };
    return { state: { ...s, stack: toChat(s, { device: at.device, agent: at.agent, session: e.session }) }, effect: null };
  }
  if (e.type === 'menu') { const item = view(s).menu?.find((i) => i.label === e.label); const mapped = item && mapsAct(s, item.act, e, { at: screen(s), moved }); return !item ? same : mapped ? mapped : item.act.do === 'go' ? moved({ stack: s.stack.concat(item.act.to) }) : { state: { ...s, note: '', since: e.now }, effect: item.act }; }
  if (e.type === 'hold') return holdChat(s, e);
  if (e.type === 'lift') return liftChat(s, e);
  if (e.type !== 'tap' && e.type !== 'act') return same;
  if (e.type === 'tap' && e.now - s.since < GRACE_MS) return same;
  // A tap in a talk opens its short list. From the words it goes back to everything.
  if (e.type === 'tap' && screen(s).name === 'liveview') {
    const at = screen(s);
    if (at.focus) return moved({ stack: [...s.stack.slice(0, -1), { ...at, focus: undefined }] });
    return s.data[`live:${at.device}`]?.live?.on ? moved({ stack: [...s.stack, { name: 'livedo', device: at.device }] }) : same;
  }
  if (e.type === 'tap' && screen(s).name === 'chat') return tapChat(s, e);
  const v = view(s), item = e.act ? e : v.items[e.index ?? v.pick];
  if (!item || (!e.act && e.label !== undefined && e.label !== item.label)) return same;
  const a = item.act, mapped = mapsAct(s, a, e, { at: screen(s), moved }) ?? webAct(s, a, { moved }) ?? notesAct(s, a, { moved });
  if (mapped) return mapped;
  const at = screen(s);
  const top = (change) => [...s.stack.slice(0, -1), { ...at, ...change }];
  // Clear the old words at once, so a new chat never shows the last one while the computer catches up.
  const emptied = (to) => ({ status: { ...s.status, [to.device]: { ...s.status[to.device], agents: s.status[to.device].agents.map((x) => (x.id === to.agent ? { ...x, status: 'idle', asked: '', reply: '', error: '', tool: '' } : x)) } } });
  // "Talk" opens the empty chat and listens at once.
  if (a.do === 'go' && a.talk && !s.status[at.device]?.voice) return { ...moved({ stack: s.stack.concat(a.to), talk: { phase: 'starting', text: '' } }), effect: { do: 'talk', what: 'start', device: at.device, agent: at.agent } };
  if (a.do === 'go') return { ...moved({ stack: s.stack.concat(a.to), ...(a.load?.do === 'new' && !a.load.stay && emptied(a.load)), ...(a.load?.what === 'start' && { subs: true, dark: null }) }), effect: a.load ?? null };
  if (a.do === 'moreais') return moved({ stack: top({ more: true, pick: undefined, key: a.key }) });
  if (a.do === 'model' && a.text) { const chat = { device: at.device, agent: at.agent }, r = sendWords({ ...s, model: a.model, stack: toChat(s, chat), revision: s.revision + 1 }, chat, a.text, e.now); return { ...r, effect: { ...r.effect, model: a.model } }; }
  if (a.do === 'model') return { ...moved({ model: a.model, stack: s.stack.slice(0, s.stack.findLastIndex((x) => x.name === 'chat') + 1 || -1) }), effect: { do: 'save', model: a.model } };
  if (a.do === 'all') return moved({ stack: top({ all: true, pick: undefined, key: chosen(s.data[`choices:${at.device}`], s.choice).model?.id }) });
  // Another computer: the same page, with what that one has.
  if (a.do === 'desk') return { ...moved({ stack: [...s.stack.slice(0, -2), { ...s.stack.at(-2), device: a.device }] }), effect: { do: 'choices', device: a.device } };
  if (a.do === 'choose') { const choice = { ...s.choice, ...a.choice }; return { ...moved({ choice, stack: s.stack.slice(0, -1) }), effect: { do: 'save', choice } }; }
  if (a.do === 'open' || a.do === 'send' || a.do === 'new') return { ...moved({ stack: toChat(s, a) }), effect: a.do === 'send' && a.agent === 'ask' && noteOpen(s) ? { ...a, note: noteOpen(s).id } : a };
  if (a.do === 'page') return moved({ stack: top({ pick: 0, key: undefined, page: at.name !== 'approve' ? (at.page + 1) % a.count : Math.min(at.page + 1, a.count - 1) }) });
  if (a.do === 'layout') { const layout = s.layout === 'laptop' ? 'phone' : 'laptop'; return { ...moved({ layout }), effect: { do: 'save', layout } }; }
  if (a.do === 'device') return { ...moved({ device: a.id, stack: [{ name: 'home' }] }), effect: { do: 'save', device: a.id } };
  if (a.do === 'answer' && a.choice !== 'deny' && e.now - s.since < ALLOW_MS) return same;
  if (a.do === 'hey') { const hey = !s.hey; return { ...moved({ hey }), effect: { do: 'save', hey } }; }
  if (a.do === 'name') { const name = NAMES[(NAMES.indexOf(s.name) + 1) % NAMES.length]; return { ...moved({ name }), effect: { do: 'save', name } }; }
  if (a.do === 'more') return s.status[at.device]?.voice ? { ...moved({ stack: s.stack.slice(0, -1) }), effect: null } : speak(s, moved({ stack: s.stack.slice(0, -1) }).state, { device: at.device, agent: at.agent });
  // Far past the end is the last page: the drawing.
  if (a.do === 'draw') return moved({ stack: [...s.stack.slice(0, -2), { ...s.stack.at(-2), page: 99 }] });
  if (a.do === 'keepchat') return { ...moved({ stack: s.stack.slice(0, -1) }), effect: { ...a, do: 'chat', what: 'save' } };
  if (a.do === 'dropchat') return moved({ stack: at.name === 'askdo' ? s.stack.slice(0, -1) : s.stack, due: { act: { do: 'chat', what: 'delete', device: a.device, agent: a.agent }, at: e.now + DUE_MS, say: 'Deleting this chat' } });
  if (a.do === 'return') return moved({ stack: s.stack.slice(0, -1) });
  if (a.do === 'subs') return moved({ subs: !s.subs });
  if (a.do === 'dark') return moved({ dark: { n: lastAnswer(s.data[`live:${a.device}`].live)?.n ?? -1 }, stack: [{ name: 'home' }, { name: 'live', device: a.device }, { name: 'liveview', device: a.device }] });
  // Throwing a talk away cannot be undone, so it waits a moment, and one tap takes it back.
  if (a.do === 'drop') return moved({ stack: s.stack.slice(0, -1), due: { act: { do: 'live', device: a.device, what: 'stop', keep: false }, at: e.now + DUE_MS, say: 'Deleting this session' } });
  if (a.do === 'answer') return { ...moved({ stack: s.stack.slice(0, -1) }), effect: a };
  if (a.do === 'live') return { state: { ...s, note: '', since: e.now, ...(at.name === 'livedo' && { stack: a.what === 'stop' ? [{ name: 'home', key: 'Listen' }] : s.stack.slice(0, -1), revision: s.revision + 1 }) }, effect: a };
  // Nothing running: close at once. Otherwise Even asks first.
  if (a.do === 'close') return { state: { ...s, since: e.now }, effect: { do: 'exit', now: !(s.nav && !s.nav.done) && !s.devices.some((d) => s.data[`live:${d.id}`]?.live?.on) } };
  return same;
}
