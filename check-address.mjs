// Spoken addresses for real: Windows' voice says them, this computer's own listener writes them down, and the map search gets them.
// node check-address.mjs (half a minute; nothing leaves the computer), node check-address.mjs look (also finds two famous places on the map).
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { command, createCaller } from './app/src/say.mjs';
import { placeWords } from './app/src/address.mjs';
import { createEars } from './hear.mjs';
import { createMaps } from './maps.mjs';
import { createTalk } from './talking.mjs';
const home = mkdtempSync(join(tmpdir(), 'g2-address-')), breath = (ms) => `<break time="${ms}ms"/>`;
// hey: through "Hey Alt", which hears it in pieces. The others are said on the Maps page.
const SAY = [['22 Harbour Drive', 'twenty two Harbour Drive'], ['22 Harbour Drive', `twenty two ${breath(450)} Harbour Drive`], ['22 Harbour Drive', `Take me to twenty two ${breath(1100)} Harbour Drive`],
  ['1600 Pennsylvania Avenue', 'I want to go to sixteen hundred Pennsylvania Avenue'], ['221 Baker Street', 'two twenty one Baker Street'], ['22 Harbour Drive', `Hey Alt, take me to twenty two ${breath(1100)} Harbour Drive`, 'hey'], ['22 Harbour Drive', 'Hey Alt, take me to twenty two Harbour Drive', 'hey']];
writeFileSync(join(home, 'say.json'), JSON.stringify(SAY.map(([, t]) => `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="en-US">${t}${breath(300)}</speak>`)));
writeFileSync(join(home, 'speak.ps1'), "param($d); Add-Type -AssemblyName System.Speech; $f = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(16000, 'Sixteen', 'Mono'); $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; $i = 0; foreach ($t in (Get-Content \"$d\\say.json\" -Raw | ConvertFrom-Json)) { $s.SetOutputToWaveFile(\"$d\\$i.wav\", $f); $s.SpeakSsml($t); $i++ }; $s.Dispose()");
let good = true;
const ears = createEars({ dir: join(homedir(), '.g2-hub', 'speech') }), wait = (ms) => new Promise((r) => setTimeout(r, ms));
try {
  spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(home, 'speak.ps1'), home], { windowsHide: true });
  ears.warm(); for (let i = 0; i < 300 && !ears.using(); i++) await wait(100);
  for (const [i, [want, , how]] of SAY.entries()) {
    const wav = readFileSync(join(home, `${i}.wav`)), pcm = Buffer.concat([wav.subarray(wav.indexOf('data') + 8), Buffer.alloc(how ? 48_000 : 9600)]), finals = [];
    const makeEar = (on) => ears.makeEar({ ...on, onFinal: (t) => { finals.push(t); on.onFinal(t); } }), talk = createTalk({ makeEar }); let heard;
    talk.start({ client: 'c' });
    for (let at = 0, seq = 0; at < pcm.length; at += 8000) { talk.audio({ client: 'c', seq: seq++ }, pcm.subarray(at, at + 8000)); await wait(90); }
    heard = (await talk.finish({ client: 'c' })).text;
    let place = placeWords(heard);
    if (how) { const hear = createCaller({ name: 'Alt' }), orders = finals.map((t) => hear(t).order).filter(Boolean); place = orders.length === 1 ? placeWords(command(orders[0])?.place) : `${orders.length} orders: ${orders.join(' / ')}`; }
    const ok = place.toLowerCase().replace('harbor', 'harbour') === want.toLowerCase(); good &&= ok; console.log(`${ok ? 'PASS' : 'FAIL'}  heard ${JSON.stringify(finals)} -> "${place}"`);
  }
  if (process.argv.includes('look')) for (const [text, name, near] of [['Take me to sixteen hundred, Pennsylvania Avenue.', /White House|Pennsylvania/, { lat: 38.9, lon: -77.03 }], ['Two twenty one, Baker Street', /Baker Street|Sherlock/, { lat: 51.52, lon: -0.15 }]]) {
    const got = await createMaps().find({ text, ...near }), ok = got.slice(0, 3).some((p) => name.test(`${p.name} ${p.area}`)); good &&= ok; console.log(`${ok ? 'PASS' : 'FAIL'}  "${text}" on the real map: ${got.slice(0, 2).map((p) => `${p.name}, ${p.area}`).join(' | ') || 'nothing'}`);
  }
} finally { ears.close(); rmSync(home, { recursive: true, force: true }); }
console.log(good ? 'ALL GOOD' : 'NOT GOOD'); process.exit(good ? 0 : 1);
