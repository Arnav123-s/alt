// Your notes between home and a server of yours: new talks come home, and the server gets a copy to read.
// Only home reaches out (over ssh), so the server never holds a way into your computers. Home is where the notes live:
// the server can add a page, and change one that home did not touch. It can never delete one here.
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

const hash = (t) => createHash('sha1').update(t).digest('hex');
// The only pages it touches. Word-for-word pages come home, and are not sent out. Everything else in the folder stays where it is.
const PAGE = /^(?:Talks\/[^/\\:]+|Asks|Asks\/Drawings|Raw)\/[^/\\:]+\.(?:md|svg)$/, TOLD = /^(?:Me\.md|System\/Today\.json)$/;
const proper = (p) => typeof p === 'string' && !p.split('/').some((x) => x.startsWith('.') || x.endsWith('.') || x.endsWith(' ')) && !/[\u0000-\u001f<>"|?*]/.test(p);
export const comes = (p) => proper(p) && PAGE.test(p), goes = (p) => proper(p) && ((PAGE.test(p) && !p.startsWith('Raw/')) || TOLD.test(p));
const isList = (p) => { const m = /^Talks\/([^/]+)\/([^/]+)\.md$/.exec(p); return !!m && m[1] === m[2]; }; // the page of a label, with its links: both sides add to it

export function pages(vault) {
  const all = {}, look = (dir, deep) => { for (const d of readdirSync(join(vault, dir), { withFileTypes: true })) { const p = `${dir}/${d.name}`; if (d.isDirectory()) { if (deep) look(p, false); } else if (d.isFile() && comes(p)) all[p] = readFileSync(join(vault, p), 'utf8'); } };
  for (const dir of ['Talks', 'Asks', 'Raw']) if (existsSync(join(vault, dir))) look(dir, true);
  for (const p of ['Me.md', 'System/Today.json']) if (existsSync(join(vault, p))) all[p] = readFileSync(join(vault, p), 'utf8');
  return all;
}
// Writes only where nothing changed since it was looked at: `was` is what was there then ('' = nothing). Says which were done.
export function put(vault, files, may) {
  const done = [];
  for (const { p, text, was } of files) {
    if (!may(p)) continue;
    const to = join(vault, p), now = existsSync(to) ? hash(readFileSync(to, 'utf8')) : '';
    if (now !== was) continue;
    if (text === null) rmSync(to, { force: true });
    else { mkdirSync(dirname(to), { recursive: true }); writeFileSync(`${to}.new`, text, { mode: 0o600 }); renameSync(`${to}.new`, to); }
    done.push(p);
  }
  return done;
}
// What to do, from both sides and what they last agreed on. No files here, so it can be tried on paper.
export function decide(here, there, agreed) {
  const home = [], far = [], same = {}, h = (x, p) => (x[p] === undefined ? '' : hash(x[p]));
  for (const p of new Set([...Object.keys(here), ...Object.keys(there)])) {
    const a = h(here, p), b = h(there, p), last = agreed[p];
    if (a === b) same[p] = a;
    else if (!a) { if (last === b && goes(p)) far.push({ p, text: null, was: b }); else if (last !== b && comes(p)) home.push({ p, text: there[p], was: '' }); } // deleted at home, or new on the server
    else if (!b) { if (goes(p)) far.push({ p, text: here[p], was: '' }); } // also when the server was emptied
    else if (!comes(p) || b === last) { if (goes(p)) far.push({ p, text: here[p], was: b }); }
    else if (a === last) home.push({ p, text: there[p], was: a });
    else if (isList(p)) {
      const mine = new Set(here[p].split(/\r?\n/)), more = there[p].split(/\r?\n/).filter((l) => l.startsWith('- [[') && !mine.has(l)), text = more.length ? `${here[p].trimEnd()}\n${more.join('\n')}\n` : here[p];
      if (more.length) home.push({ p, text, was: a });
      far.push({ p, text, was: b });
    } else { // both changed: keep both
      const other = p.replace(/(\.\w+)$/, ' (from the server)$1');
      if (here[other] !== there[p]) home.push({ p: other, text: there[p], was: h(here, other) });
      if (goes(p)) far.push({ p, text: here[p], was: b });
    }
  }
  return { home, far, same };
}

// far(request): asks the server. One round; it can be cut off anywhere and the next one goes on.
export async function round({ vault, far, file }) {
  if (!vault || !existsSync(vault)) throw new Error('The notes folder is missing');
  const there = await far({ op: 'look' });
  if (there.busy) return { busy: true, home: 0, far: 0 };
  let agreed = {}; try { agreed = JSON.parse(readFileSync(file, 'utf8')); } catch {}
  const keep = () => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(`${file}.new`, JSON.stringify(agreed)); renameSync(`${file}.new`, file); };
  const plan = decide(pages(vault), there.pages ?? {}, agreed), got = new Set(put(vault, plan.home, comes));
  Object.assign(agreed, plan.same);
  for (const x of plan.home) if (got.has(x.p) && there.pages[x.p] === x.text) agreed[x.p] = hash(x.text);
  keep();
  const sent = plan.far.length ? new Set((await far({ op: 'put', files: plan.far })).done) : new Set();
  for (const x of plan.far) if (sent.has(x.p)) { if (x.text === null) delete agreed[x.p]; else agreed[x.p] = hash(x.text); }
  keep();
  return { busy: false, home: got.size, far: sent.size };
}

// The server's half: one request in, one answer out. It touches only its own notes folder.
export function answer(request, { vault, live }) {
  if (request.op === 'look') return { busy: existsSync(live) && readdirSync(live).some((f) => f.endsWith('.json')), pages: existsSync(vault) ? pages(vault) : {} }; // busy: a talk is still being written
  if (request.op === 'put') { mkdirSync(vault, { recursive: true }); return { done: put(vault, request.files, goes) }; }
  throw new Error('What?');
}
const text = async (s) => { s.setEncoding('utf8'); let t = ''; for await (const d of s) t += d; return t; };
export const over = (command, args, ms = 60_000) => async (request) => {
  const p = spawn(command, args, { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
  // Our own clock: Node's keeps running for its full minute when the program does not exist (seen on Linux, 2027-01-01).
  const clock = setTimeout(() => p.kill(), ms); for (const end of ['close', 'error']) p.once(end, () => clearTimeout(clock));
  p.stdin.on('error', () => {}); p.stdin.end(JSON.stringify(request));
  const [out, code] = await Promise.all([text(p.stdout), new Promise((r) => { p.on('error', () => r(-1)); p.on('close', (c) => r(c ?? -1)); })]);
  if (code !== 0) throw new Error('The server did not answer.');
  return JSON.parse(out);
};
// `to`: the server's name in this computer's own ssh settings. It is never asked for a password.
export const overSsh = (to, folder = 'g2-hub') => over('ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', '--', to, `node ${folder}/bridge.mjs far`]);

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href && process.argv[2] === 'far') {
  const home = process.env.G2_HUB_HOME ?? join(homedir(), '.g2-hub'), { vault } = JSON.parse(readFileSync(join(home, 'config.json'), 'utf8'));
  if (!vault) throw new Error('No notes folder in the private settings.');
  process.stdout.write(JSON.stringify(answer(JSON.parse(await text(process.stdin)), { vault, live: join(home, 'live') })));
}
