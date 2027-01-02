// Your own server, from this computer over the private line: how fast the line is, how well it hears, and how fast it answers.
// node check-server.mjs (line and hearing, no AI)   node check-server.mjs ai (also Ask, a photo, and a short talk with its note; only free AIs)
// The voices are Windows' own and the words are made up. It needs the server in devices.json (id "server").
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
const id = process.argv.slice(2).find((a) => a.startsWith('to='))?.slice(3) ?? 'server', ai = process.argv.includes('ai');
const d = JSON.parse(readFileSync(join(homedir(), '.g2-hub', 'devices.json'), 'utf8')).find((x) => x.id === id), home = mkdtempSync(join(tmpdir(), 'g2-srv-')), wait = (ms) => new Promise((r) => setTimeout(r, ms)), client = `check-${Date.now()}`;
let good = true; const report = (what, ok, more = '') => { good &&= !!ok; console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${more && `: ${more}`}`); };
const call = async (path, body, raw) => { const r = await fetch(`${d.url}${path}`, { method: body || raw ? 'POST' : 'GET', signal: AbortSignal.timeout(30_000), headers: { Authorization: `Bearer ${d.token}`, 'Content-Type': raw ? 'application/octet-stream' : 'application/json' }, body: raw ?? (body && JSON.stringify({ deviceId: d.id, client, ...body })) }); const j = await r.json(); if (!r.ok) throw new Error(`${r.status} ${j.error}`); return j; };
const SAY = { q1: 'How far is the moon from the earth?', q2: 'What is the difference between mitosis and meiosis?', q3: 'Explain why the sky looks blue during the day.', talk: 'Today we look at how plants make sugar. They take in light, water and carbon dioxide. The green part of the leaf is called chlorophyll. Does anyone know why leaves look green? We will also see what happens at night. Please read chapter four before Monday.' };
const wrong = (said, heard) => { const w = (t) => t.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean), a = w(said), b = w(heard); let row = b.map((_, i) => i + 1); row.unshift(0); for (let i = 1; i <= a.length; i++) { let up = row[0]; row[0] = i; for (let j = 1; j <= b.length; j++) { const was = row[j]; row[j] = Math.min(row[j] + 1, row[j - 1] + 1, up + (a[i - 1] !== b[j - 1])); up = was; } } return [row[b.length], a.length]; };
// At the speed of speaking, in the pieces the phone sends.
async function speak(kind, pcm, piece = 3200) { let first = 0; const from = Date.now(); for (let i = 0, n = 0; i < pcm.length; i += piece, n++) { await wait(from + (i + piece) / 32 - Date.now()); const j = await call(`/api/${kind}/audio?${new URLSearchParams({ deviceId: d.id, client, seq: n, missed: 0, late: 0, you: 0, them: 0 })}`, null, pcm.subarray(i, i + piece)); if (!first && (j.text || j.live?.partial || j.live?.lines?.length)) first = Date.now() - from; } return first; }
try {
  writeFileSync(join(home, 'phrases.json'), JSON.stringify(SAY));
  writeFileSync(join(home, 'speak.ps1'), `param($d); Add-Type -AssemblyName System.Speech; $f = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(16000, 'Sixteen', 'Mono'); $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; (Get-Content "$d\\phrases.json" | ConvertFrom-Json).PSObject.Properties | ForEach-Object { $s.SetOutputToWaveFile("$d\\$($_.Name).wav", $f); $s.Speak($_.Value) }; $s.Dispose()`);
  spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(home, 'speak.ps1'), home], { windowsHide: true });
  const sound = (name) => { const wav = readFileSync(join(home, `${name}.wav`)); return wav.subarray(wav.indexOf('data') + 8); };
  const times = []; for (let i = 0; i < 12; i++) { const from = Date.now(); await call('/api/live'); times.push(Date.now() - from); } times.sort((a, b) => a - b); report('The line', true, `${times[6]} ms there and back in the middle, ${times.at(-1)} ms at worst`);
  let bad = 0, all = 0; for (const q of ['q1', 'q2', 'q3']) { let from = Date.now(); await call('/api/talk/start', {}); const began = Date.now() - from, first = await speak('talk', sound(q)); from = Date.now(); const { text } = await call('/api/talk/finish', {}), [w, n] = wrong(SAY[q], text); bad += w; all += n; report(`Speaking in Ask: "${text}"`, text && w <= 2, `ready after ${began} ms, first words ${first} ms after you begin, all there ${Date.now() - from} ms after your tap`); }
  report('Words heard wrong', bad / all < 0.15, `${bad} of ${all}`);
  // Sent before any word can be there.
  await call('/api/talk/start', {}); for (let i = 0, n = 0, all = sound('q1'); i < all.length; i += 48_000, n++) await call(`/api/talk/audio?${new URLSearchParams({ deviceId: d.id, client, seq: n })}`, null, all.subarray(i, i + 48_000)); const early = await call('/api/talk/finish', {}); report('Tapped before any word was on the lens: nothing is lost', /moon/i.test(early.text), early.text);
  if (ai) await (await import('./check-server-ai.mjs')).default({ call, speak, sound, wait, report, SAY, d });
} catch (e) { report(e.stack, false); } finally { rmSync(home, { recursive: true, force: true }); }
console.log(good ? 'ALL GOOD' : 'NOT GOOD'); process.exit(good ? 0 : 1);
