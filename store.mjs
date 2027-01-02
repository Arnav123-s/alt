// Saving and finding notes. Our own code writes the files; no AI ever touches the folder.
// Every session is first kept on this computer, then written to the Obsidian vault.
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync, existsSync } from 'node:fs';
import { readdir, readFile, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';

const two = (n) => String(n).padStart(2, '0');
export const day = (t) => { const d = new Date(t); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`; };
const clock = (t) => { const d = new Date(t); return `${two(d.getHours())}:${two(d.getMinutes())}`; };
// Safe as a file name on Windows, and never able to point at another folder.
export const cleanLabel = (s) => String(s ?? '').replace(/[^\p{L}\p{N} &'-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 40).trim();
const stamp = (x) => `${day(x.started)} ${clock(x.started).replace(':', '-')}`;
export const noteName = (x) => `${stamp(x)} ${cleanLabel(x.label) || 'Talk'}`;

function write(to, text) {
  mkdirSync(dirname(to), { recursive: true });
  writeFileSync(`${to}.new`, text, { mode: 0o600 });
  renameSync(`${to}.new`, to);
}
export function cleanPage(x, finished) {
  const label = cleanLabel(x.label) || 'Talk';
  // The last lines are for the Calendar link (calendar/g2-notes.gs).
  const minutes = Math.max(1, Math.round(((x.lines.at(-1)?.at ?? x.started) - x.started) / 60_000));
  return `---\ndate: ${day(x.started)}\nlabel: ${label}\nbegan: ${new Date(x.started).toISOString()}\nminutes: ${minutes}${finished ? '\nfinished: yes' : ''}\n---\n${x.note.trim() || `# ${label}\n\nNo clean note was made.`}\n\nLabel: [[${label}]]\nWord for word: [[${stamp(x)} raw]]\n`;
}
const drawingName = (x, c) => `${stamp(x)} drawing ${c.n}.svg`;
// The lens draws in white, so on paper a drawing needs its black.
const onBlack = (svg) => svg.replace(/^<svg[^>]*>/, (s) => `${s}<rect width="100%" height="100%" fill="black"/>`);
export function rawPage(x) {
  const said = [
    ...x.lines.map((l) => ({ at: l.at, text: `${clock(l.at)} ${{ me: 'Me: ', other: 'Someone else: ' }[l.who] ?? ''}${l.text}` })),
    ...x.cards.map((c) => ({ at: c.at, text: c.kind === 'cue' ? `> **Cue:** ${c.title}: ${c.text}` : `> **Question:** ${c.title} **Answer:** ${c.text}${c.more ? ` ${c.more.replace(/\s*\n\s*/g, ' ')}` : ''}${c.source ? ` (${c.source})` : ''}${c.svg ? `\n\n![[${drawingName(x, c)}]]` : ''}` })),
  ].sort((a, b) => a.at - b.at);
  return `# ${noteName(x)}, raw\n\n${said.map((s) => s.text).join('\n\n') || 'Nothing was heard.'}\n\nClean note: [[${noteName(x)}]]\n`;
}

export function createStore({ local, vault = '', copy }) {
  const file = (x) => join(local, `${x.id}.json`);
  const plain = ({ id, started, label, note, lines, cards }) => ({ id, started, label, note, lines, cards });
  const written = new Map(); // session -> the clean page we last wrote, so a new label moves it
  function toVault(x, finished) {
    if (!vault) return false;
    if (!existsSync(vault)) throw new Error('The Obsidian folder is missing');
    const label = cleanLabel(x.label) || 'Talk', page = join(vault, 'Talks', label, `${noteName(x)}.md`), before = written.get(x.id);
    for (const c of x.cards) if (c.svg) write(join(vault, 'Raw', drawingName(x, c)), onBlack(c.svg));
    write(join(vault, 'Raw', `${stamp(x)} raw.md`), rawPage(x));
    write(page, cleanPage(x, finished));
    if (before && before !== page) rmSync(before, { force: true });
    written.set(x.id, page);
    const card = join(vault, 'Talks', label, `${label}.md`), link = `- [[${noteName(x)}]]`;
    const old = existsSync(card) ? readFileSync(card, 'utf8') : `# ${label}\n\n## Notes\n`;
    return { card, old, link };
  }
  return {
    ready: () => !!vault && existsSync(vault),
    // A chat with one of the Ask agents, only when you say so. Saved again, it is the same page with more in it.
    keepChat(c) {
      if (!this.ready()) throw new Error('The Obsidian folder is missing');
      const name = `${stamp(c)} ${cleanLabel(c.turns[0].asked) || 'Question'}`, pictures = c.turns.map((t, i) => t.drawing && `${name} ${i + 1}.svg`);
      c.turns.forEach((t, i) => { if (t.drawing) write(join(vault, 'Asks', 'Drawings', pictures[i]), onBlack(t.drawing)); });
      write(join(vault, 'Asks', `${name}.md`), `---\ndate: ${day(c.started)}\nfrom: ${c.by}\n---\n${c.turns.map((t, i) => `## ${t.asked}\n\n${t.reply}${t.drawing ? `\n\n![[${pictures[i]}]]` : ''}`).join('\n\n')}\n`);
    },
    // Cheap and often: this computer only.
    keep(x) { write(file(x), JSON.stringify(plain(x))); },
    // After each new clean note.
    publish(x) { toVault(x); },
    // At the end: link it from its label's page, then drop the copy on this computer.
    finish(x) {
      const done = toVault(x, true);
      if (!done) return;
      if (!done.old.includes(done.link)) write(done.card, `${done.old.trimEnd()}\n${done.link}\n`);
      copy?.(x);
      written.delete(x.id);
      rmSync(file(x), { force: true });
    },
    // Removes only the files this very session wrote.
    forget(x) {
      rmSync(file(x), { force: true });
      const page = written.get(x.id);
      if (!page) return;
      rmSync(page, { force: true });
      rmSync(join(vault, 'Raw', `${stamp(x)} raw.md`), { force: true });
      for (const c of x.cards) if (c.svg) rmSync(join(vault, 'Raw', drawingName(x, c)), { force: true });
      written.delete(x.id);
    },
    labels() { try { return readdirSync(join(vault, 'Talks'), { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.includes('(example)')).map((d) => d.name); } catch { return []; } },
    // A talk cut off by a crash or a missing folder is still here: finish writing it.
    recover() {
      if (!vault || !existsSync(vault)) return 0;
      let n = 0;
      for (const f of existsSync(local) ? readdirSync(local).filter((f) => f.endsWith('.json')) : []) {
        try { this.finish(JSON.parse(readFileSync(join(local, f), 'utf8'))); n++; } catch (e) { console.error('could not recover', f, e.code ?? e.message); }
      }
      return n;
    },
    // The folder may come later than we do: Drive is only there once someone has signed in to Windows. Never while a talk runs.
    later({ busy, log = () => {}, everyMs = 60_000 }) {
      const t = setInterval(() => { if (busy()) return; const n = this.recover(); if (n) log(`${n} unfinished talk(s) from before are now in Obsidian.`); }, everyMs);
      t.unref(); return () => clearInterval(t);
    },
  };
}

// Finds lines in earlier clean notes that share unusual words with what was just said.
const EVERYDAY = new Set(`about above actually after again against almost along already also although always another anybody anyone anything around away back because been before began being below best better between both bring call called came cannot come comes coming could days didn does doesn doing done down during each either else enough even ever every everybody everyone everything explain find first from full gets getting give gives goes going gone good great hard have having hear heard help here high himself into just keep kind knew know known knows last later least leave left less like likely little long look looking lots made main make makes making many matter maybe mean means might more most much must myself name need needs never next nice nothing okay once only onto open other others over part people perhaps place please point probably question quite rather really right said same says seem seems shall should show side since some somebody someone something sometimes soon still such sure take takes taking talk talked talking tell than thank thanks that their them themselves then there these they thing things think this those though thought through time times today together told tomorrow took toward tried true trying turn under understand until upon used uses using usually very want wanted wants week well went were what whatever when where whether which while whole whose will with within without word words work works would year years yesterday your yours yourself`.split(' '));
export const wordsOf = (t) => new Set((t.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? []).filter((w) => !EVERYDAY.has(w)));
export function createMemory({ vault = '', most = 300 }) {
  let lines = [], seen = new Map(), me = '', meetings = [];
  return {
    async load() {
      if (!vault) return;
      // Today's meetings, written there by the user's own Google script. Invitations come from anyone, so: short, and one line each.
      const line = (t, n) => String(t ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
      try { meetings = JSON.parse(await readFile(join(vault, 'System', 'Today.json'), 'utf8')).map((m) => ({ from: Date.parse(m.start), to: Date.parse(m.end), text: `${line(m.title, 80)}${m.people?.length ? `, with ${m.people.slice(0, 12).map((p) => line(p, 40)).join(', ')}` : ''}` })); } catch { meetings = []; }
      const pages = [];
      const walk = async (dir) => {
        for (const d of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
          if (d.name.includes('(example)') || d.name.startsWith('.')) continue;
          const at = join(dir, d.name);
          if (d.isDirectory()) await walk(at);
          else if (d.name.endsWith('.md')) pages.push({ at, name: d.name.slice(0, -3), time: (await stat(at).catch(() => ({ mtimeMs: 0 }))).mtimeMs });
        }
      };
      await walk(join(vault, 'Talks'));
      await walk(join(vault, 'Asks'));
      const next = [], count = new Map();
      for (const p of pages.sort((a, b) => b.time - a.time).slice(0, most)) {
        for (const l of (await readFile(p.at, 'utf8').catch(() => '')).split('\n')) {
          const text = l.replace(/^[\s#>*-]+|\*\*|\[\[|\]\]/g, '').trim();
          if (text.length < 20 || /^(label|date|from|word for word|tags?):/i.test(text)) continue;
          const words = wordsOf(text);
          for (const w of words) count.set(w, (count.get(w) ?? 0) + 1);
          next.push({ page: p.name, text: text.slice(0, 300), words });
        }
      }
      lines = next; seen = count;
      me = (await readFile(join(vault, 'Me.md'), 'utf8').catch(() => '')).split('\n').filter((l) => l.startsWith('- ')).join('\n').slice(0, 600);
    },
    me: () => me,
    // The meeting you are in: the one that began last, from 10 minutes before it starts.
    meeting: (now) => meetings.filter((m) => m.from - 600_000 <= now && now <= m.to).sort((a, b) => b.from - a.from)[0]?.text ?? '',
    // Two words in common, or the only one there is to look for ("What is osmosis?"). Much weaker matches than the best one are left out.
    find(text, n = 6) {
      const all = wordsOf(text), want = [...all].filter((w) => seen.has(w)), need = Math.min(2, all.size);
      if (!want.length) return [];
      const worth = (w) => Math.log(1 + lines.length / seen.get(w));
      const found = lines.map((l) => { const hit = want.filter((w) => l.words.has(w)); return { l, hit: hit.length, score: hit.reduce((s, w) => s + worth(w), 0) }; })
        .filter((x) => x.hit >= need).sort((a, b) => b.score - a.score);
      return found.filter((x) => x.score >= found[0].score / 2).slice(0, n).map((x) => `${x.l.page}: ${x.l.text}`);
    },
  };
}
