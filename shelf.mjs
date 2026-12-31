// Your notes, to look at on the glasses: what Listen wrote, sorted by its label, and the Ask chats you saved. Only reads, only from
// these two folders, and only pages from its own list: the glasses name a note by a code, never by a file.
import { createHash } from 'node:crypto';
import { readdir, readFile, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { day, wordsOf } from './store.mjs';
import { Refuse } from './refuse.mjs';

export const ASKS = 'Ask chats';
const NAME = /^(\d{4}-\d\d-\d\d) (\d\d)-(\d\d) (.+)\.md$/, code = (t) => createHash('sha1').update(t).digest('hex').slice(0, 12);
const plain = (t) => t.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
// What the page is without its first and last lines, which are for Obsidian.
export const readable = (page) => page.replace(/\r/g, '').replace(/^---\n[\s\S]*?\n---\n/, '').replace(/^(?:Label|Word for word|Clean note): \[\[.*\]\]$/gm, '').replace(/^!\[\[.*\]\]$/gm, '(A drawing: see it in Obsidian.)').replace(/\[\[|\]\]/g, '').replace(/\n{3,}/g, '\n\n').trim();

const WEEK = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'], TIMES = /\b(?:weeks?|weekend|months?|days?|years?|ago|morning|afternoon|evening|tonight|night|january|february|march|april|june|july|august|september|october|november|december|first|before|after|since)\b/;
// The days you mean, as our notes write them, and your words without them. "Monday" is the last one that was.
export function daysIn(text, now) {
  const at = (back) => { const d = new Date(now); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - back); return day(d); }, today = new Date(now).getDay(), since = (today + 6) % 7;
  const m = /\b(?:on |from )?(?:(today|yesterday)|(this|last) week|(?:(last|this|past) )?(sunday|monday|tuesday|wednesday|thursday|friday|saturday)s?)\b/.exec(text); if (!m) return { days: null, rest: text };
  const some = (from, n) => Array.from({ length: n }, (_, i) => at(from + i)), back = m[4] && (today - WEEK.indexOf(m[4]) + 7) % 7;
  return { days: m[1] ? [at(m[1] === 'today' ? 0 : 1)] : m[2] ? (m[2] === 'this' ? some(0, since + 1) : some(since + 1, 7)) : [at(back || (m[3] && m[3] !== 'this' ? 7 : 0))], rest: text.replace(m[0], ' ').replace(/\s+/g, ' ').trim() };
}

export function createShelf({ vault = '', most = 300, now = Date.now, freshMs = 5000 }) {
  let books = new Map(), at = -Infinity, reading = null; const kept = new Map();
  async function look() {
    const found = [], folder = async (dir, group) => {
      for (const d of await readdir(dir, { withFileTypes: true }).catch(() => [])) { const m = d.isFile() && !d.name.includes('(example)') && NAME.exec(d.name); if (m) found.push({ path: join(dir, d.name), group, day: m[1], time: `${m[2]}:${m[3]}`, name: m[4] }); }
    };
    for (const d of await readdir(join(vault, 'Talks'), { withFileTypes: true }).catch(() => [])) if (d.isDirectory() && !d.name.startsWith('.') && !d.name.includes('(example)')) await folder(join(vault, 'Talks', d.name), d.name);
    await folder(join(vault, 'Asks'), ASKS);
    const next = new Map();
    await Promise.all(found.sort((a, b) => `${b.day}${b.time}`.localeCompare(`${a.day}${a.time}`)).slice(0, most).map(async (f) => {
      const { mtimeMs = 0 } = await stat(f.path).catch(() => ({})), old = kept.get(f.path);
      if (old?.mtimeMs !== mtimeMs) { const text = readable(await readFile(f.path, 'utf8').catch(() => '')); kept.set(f.path, { mtimeMs, text, words: wordsOf(text) }); }
      const { text, words } = kept.get(f.path), title = (f.group === ASKS ? f.name : /^# (.+)$/m.exec(text)?.[1] ?? f.name).trim().slice(0, 80);
      next.set(code(f.path), { ...f, title, text, words, names: wordsOf(`${title} ${f.group}`) });
    }));
    for (const p of kept.keys()) if (!found.some((f) => f.path === p)) kept.delete(p);
    books = new Map([...next].sort(([, a], [, b]) => `${b.day}${b.time}`.localeCompare(`${a.day}${a.time}`))); at = now();
  }
  const load = () => (now() - at < freshMs ? Promise.resolve() : (reading ??= look().finally(() => { reading = null; })));
  const tell = ([id, b]) => ({ id, group: b.group, title: b.title, day: b.day, time: b.time });
  return {
    ready: () => !!vault && existsSync(vault),
    async list() { await load(); return { notes: [...books].map(tell) }; },
    async read(id) { await load(); const b = books.get(id); if (!b) throw new Refuse(404, 'That note is not there any more.'); return { ...tell([id, b]), text: b.text || 'This note is empty.' }; },
    // One group, or notes: by its label, by clear words, and only then with the help of the AI (pick), which sees titles and dates only.
    async find(text, pick = null) {
      await load();
      const said = String(text ?? '').slice(0, 200), { days, rest } = daysIn(plain(said), now()), then = days && [...books].filter(([, b]) => days.includes(b.day)), all = then?.length ? then : [...books], asked = (then?.length ? rest : plain(said)).replace(/\b(?:my|the|all|class|classes|lecture|lectures|meeting|meetings|talks?|notes?|from|about|saved)\b/g, ' ').replace(/\s+/g, ' ').trim();
      if (!all.length) return { notes: [] };
      const group = [...new Set(all.map(([, b]) => b.group))].find((g) => plain(g) === asked || plain(g) === plain(said)); if (group) return { group, notes: all.filter(([, b]) => b.group === group).map(tell) };
      if (/^(?:last|latest|newest|most recent)(?: one)?$/.test(asked)) return { notes: all.slice(0, 1).map(tell) };
      const vague = TIMES.test(asked) || (days && !then.length), want = [...wordsOf(asked)], scored = all.map((x) => ({ x, hit: want.filter((w) => x[1].words.has(w) || x[1].names.has(w)).length, score: want.reduce((n, w) => n + (x[1].names.has(w) ? 3 : x[1].words.has(w) ? 1 : 0), 0) })).filter((r) => r.hit).sort((a, b) => b.score - a.score), best = scored[0];
      // You named a day: its notes, or those of them your other words are in.
      if (then?.length && !vague) return { notes: (scored.length ? scored.map((r) => r.x) : all).slice(0, 8).map(tell) };
      // Every word is in it, and no other note comes near: that is the one.
      if (!vague && best && best.hit === want.length && !(scored[1]?.score * 2 > best.score)) return { notes: [tell(best.x)] };
      const some = [...new Set([...scored.map((r) => r.x), ...all])].slice(0, 80), week = (d) => new Date(`${d}T12:00`).toLocaleDateString('en-US', { weekday: 'long' }), today = new Date(now());
      const answer = pick && await pick(`This is a sorting job, not a question. Do not answer it, do not search, and do not use your card form. Which of these notes does the user want to see? Reply only with their numbers, the best one first, at most 8, such as: 4, 2. If none fits, reply only: none\nNow it is ${today.toLocaleString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}.\n\n${some.map(([, b], i) => `${i + 1}. ${week(b.day)} ${b.day} ${b.time} | ${b.group} | ${b.title}`).join('\n')}\n\nThe user said: ${said}`).catch(() => null);
      const numbers = [...new Set((/^\W*(?:TEXT:)?\W*(\d{1,2}(?:\D{1,6}\d{1,2})*)\W*$/m.exec(answer ?? '')?.[1].match(/\d+/g) ?? []).map(Number))].filter((n) => n > 0 && n <= some.length).slice(0, 8);
      return { notes: (numbers.length ? numbers.map((n) => some[n - 1]) : /^\W*none\W*$/i.test(answer ?? '') ? [] : scored.slice(0, 8).map((r) => r.x)).map(tell), ...(numbers.length && { ai: true }) };
    },
  };
}
