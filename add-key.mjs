// Gives the two helpers (answers and notes) on this computer their OpenCode Go key. You run it: "Add AI key.cmd".
// The key is typed here only: never shown, never sent anywhere but OpenCode, and your own Hermes agent is not touched.
import { execFile } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { hermesCommand } from './hermes.mjs';
import { readUsage } from './plan.mjs';

const NAME = 'OPENCODE_GO_API_KEY';
export const cleanKey = (s) => { const k = String(s ?? '').replace(/\x1b\[20[01]~/g, '').trim().replace(/^["']|["']$/g, ''); return /^[\x21-\x7e]{20,300}$/.test(k) && !/["'=#]/.test(k) ? k : ''; };
// Changes only this one line; whatever else is in the file stays.
export function saveKey(folder, key) {
  const file = join(folder, '.env'), before = existsSync(file) ? readFileSync(file, 'utf8') : '';
  const rest = before.split(/\r?\n/).filter((l) => l.trim() && !l.startsWith(`${NAME}=`));
  writeFileSync(file, `${[...rest, `${NAME}=${key}`].join('\n')}\n`, { mode: 0o600 });
  return () => writeFileSync(file, before, { mode: 0o600 });
}
function hidden(ask) {
  return new Promise((yes) => {
    const i = process.stdin; let text = '';
    process.stdout.write(ask); i.setRawMode?.(true); i.setEncoding('utf8'); i.resume();
    const end = (v) => { i.off('data', on); i.setRawMode?.(false); i.pause(); process.stdout.write('\n'); yes(v); };
    const on = (d) => { for (const c of d) { if (c === '\r' || c === '\n') return end(text); if (c === '\u0003') return end(''); text = c === '\b' || c === '\u007f' ? text.slice(0, -1) : text + c; } };
    i.on('data', on);
  });
}
export async function addKey({ profiles, ask, check, say = console.log }) {
  const folders = ['answer', 'notes'].map((p) => join(profiles, p));
  if (!folders.every((f) => existsSync(f))) { say('The two helpers are not on this computer yet. Nothing changed.'); return false; }
  const key = cleanKey(await ask());
  if (!key) { say('That does not look like a key. Nothing changed.'); return false; }
  const undo = folders.map((f) => saveKey(f, key));
  say('Checking it with OpenCode...');
  if (await check()) { say('It works. The key is saved for the two helpers on this computer.'); return true; }
  for (const u of undo) u();
  say('OpenCode did not accept it, or could not be reached. Nothing changed.');
  return false;
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  // Asks how much of the plan is used: that needs a good key and costs nothing.
  const check = () => new Promise((r) => execFile(hermesCommand(), ['-p', 'answer', 'usage', '--json'], { windowsHide: true, timeout: 60_000 }, (e, out) => { try { r(!e && !!readUsage(out)); } catch { r(false); } }));
  const ok = await addKey({ profiles: join(process.env.LOCALAPPDATA ?? '', 'hermes', 'profiles'), ask: () => hidden('Paste your OpenCode Go key (it stays invisible) and press Enter: '), check });
  process.exitCode = ok ? 0 : 1;
}
