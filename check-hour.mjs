// Does listening last? Plays the recorded class (made-up voices) into the listener at real speed, over and over,
// and watches memory, restarts, and whether it still hears as much as at the start. No AI, no microphone.
// node check-hour.mjs [minutes]
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createEars } from './hear.mjs';
const minutes = Number(process.argv[2] ?? 60), wav = readFileSync(join(import.meta.dirname, 'docs/history/tests/messy-class/room.wav')), pcm = wav.subarray(wav.indexOf('data') + 8), PIECE = 3200;
let words = 0, partials = 0, lastWord = Date.now(), quiet = 0, child = 0; const problems = [];
const ears = createEars({ dir: join(homedir(), '.g2-hub', 'speech') });
const began = Date.now(), at = () => ((Date.now() - began) / 60_000).toFixed(1);
const ear = ears.makeEar({ onFinal: (t) => { words += String(t.text ?? t).split(/\s+/).length; lastWord = Date.now(); }, onPartial: () => { partials++; quiet = Math.max(quiet, Date.now() - lastWord); lastWord = Date.now(); }, onProblem: (t) => { if (t) problems.push(`${at()} min: ${t}`); } });
const memory = () => { try { const all = execFileSync('powershell', ['-NoProfile', '-Command', `(Get-CimInstance Win32_Process -Filter "ParentProcessId=${process.pid}" | Where-Object CommandLine -match hear-child | Select-Object -First 1).WorkingSetSize`], { encoding: 'utf8' }); return Math.round(Number(all) / 1e6); } catch { return 0; } };
while (!ears.using()) await new Promise((r) => setTimeout(r, 200));
const t0 = Date.now(), loops = []; let sent = 0, mark = words, next = 0;
while (Date.now() - t0 < minutes * 60_000) {
  const due = (Date.now() - t0) / 100;
  for (; sent < due; sent++) { const i = (sent * PIECE) % (pcm.length - pcm.length % PIECE); if (sent && i === 0) { loops.push(words - mark); mark = words; } ear.send(Buffer.from(pcm.subarray(i, i + PIECE))); }
  if (Date.now() - t0 >= next * 60_000) { console.log(`${at()} min  memory ${memory()} MB  words ${words}  ear ${ears.using()}  longest gap ${(quiet / 1000).toFixed(1)} s`); quiet = 0; next += minutes > 10 ? 5 : 1; }
  await new Promise((r) => setTimeout(r, 50));
}
await ear.finish(); ears.close();
console.log(`words each time the class was played: ${loops.join(' ')}`); console.log(problems.length ? `PROBLEMS: ${problems.join(' | ')}` : 'No problem was shown in all that time.');
process.exit(problems.length ? 1 : 0);
