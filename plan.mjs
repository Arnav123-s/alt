// Keeps the strong AI from using up your plan: counts its questions each day, and reads how much of OpenCode Go is used.
// Hermes asks OpenCode for that itself (`hermes usage`), so your key is never touched here.
import { execFile } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { hermesCommand } from './hermes.mjs';
import { Refuse } from './refuse.mjs';
import { day } from './store.mjs';

const NAMES = { 'Rolling window': 'hours', Weekly: 'week', Monthly: 'month' };
export function readUsage(text) {
  const out = {};
  for (const w of JSON.parse(text).windows ?? []) if (NAMES[w.label] && Number.isFinite(w.used_percent)) out[NAMES[w.label]] = Math.round(w.used_percent);
  return Object.keys(out).length ? out : null;
}
export function createPlan({
  file, profile, perDay = 30, stopAt = 80, freshMs = 120_000, oldMs = 15 * 60_000, waitMs = 10_000, now = Date.now,
  read = () => new Promise((yes, no) => execFile(hermesCommand(), ['-p', profile, 'usage', '--json'], { windowsHide: true, timeout: 40_000 }, (e, out) => (e ? no(e) : yes(out)))),
}) {
  let used = null, at = -Infinity, reading = null, ever = false;
  const count = () => { try { const x = JSON.parse(readFileSync(file, 'utf8')); return x.day === day(now()) ? x.count : 0; } catch { return 0; } };
  const keep = (n) => writeFileSync(file, JSON.stringify({ day: day(now()), count: Math.max(0, n) }));
  return {
    // null means unknown, never "nothing used". Shown often, read again behind the scenes when it is old.
    view() { if (now() - at > oldMs) this.look(); return { used: count(), of: perDay, plan: used }; },
    // Reading takes about 8 seconds, so only the very first question waits for it.
    known() { const p = this.look(); return ever ? Promise.resolve() : Promise.race([p, new Promise((r) => setTimeout(r, waitMs).unref())]); },
    look(again = false) {
      if (reading || (!again && now() - at < freshMs)) return reading ?? Promise.resolve();
      at = now();
      return reading = read().then((t) => { used = readUsage(t); }, (e) => { used = null; console.error('usage not read:', e.message.split('\n')[0]); }).finally(() => { reading = null; ever = true; });
    },
    // One strong question. It stops before Listen and quick questions, which use the same plan, would run dry.
    take() {
      const n = count(), full = used && ['hours', 'week', 'month'].find((k) => used[k] >= stopAt);
      if (n >= perDay) throw new Refuse(429, `All ${perDay} strong answers of today are used. Ask still works.`);
      if (full) throw new Refuse(429, `Your plan is at ${used[full]}% for ${full === 'hours' ? 'these 5 hours' : `this ${full}`}. The rest is kept for Listen and Ask.`);
      keep(n + 1);
      let back = false;
      return () => { if (!back) { back = true; keep(count() - 1); } };
    },
  };
}
