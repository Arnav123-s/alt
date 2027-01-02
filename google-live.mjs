// Google's live speech model (Gemini Transcribe Live 1), through the user's own free key. On trial since 2027-01-01: nothing in the app uses it.
// On the free version Google may use the sound and people may hear it: made-up sound only, never a class or a real talk.
// node google-live.mjs key    asks for the key (invisible), checks it, keeps it in ~/.g2-hub/google-live.txt on this computer
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { cleanKey, hidden } from './add-key.mjs';

const HOST = 'generativelanguage.googleapis.com', MODEL = 'gemini-transcribe-live-1';
const LIVE = `wss://${HOST}/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent`;
export const keyFile = (home = process.env.G2_HUB_HOME ?? join(homedir(), '.g2-hub')) => join(home, 'google-live.txt');
export const readKey = (file = keyFile()) => (existsSync(file) ? cleanKey(readFileSync(file, 'utf8')) : '');

// One live line, used like an ear of hear.mjs: send(sound), then finish(). Sound: 16-bit, one channel, 16,000 a second.
// The key goes in a header, not in the address, so it cannot end up in an error text.
export async function googleEar({ key, onPartial = () => {}, onFinal = () => {}, onGoAway = () => {}, language = 'en-US', names = [], open = (url, o) => new WebSocket(url, o), ms = 15_000 }) {
  const ws = open(LIVE, { headers: { 'x-goog-api-key': key } }); ws.binaryType = 'arraybuffer';
  let heardAt = Date.now(), over = false, why = '', ready, refuse;
  const started = new Promise((yes, no) => { ready = yes; refuse = no; }), closed = new Promise((r) => ws.addEventListener('close', (e) => { over = true; why = `${e.code ?? ''} ${e.reason ?? ''}`.trim(); refuse(new Error(`Google closed the line: ${why}`)); r(); }));
  ws.addEventListener('error', () => refuse(new Error('Google could not be reached, or refused')));
  ws.addEventListener('open', () => ws.send(JSON.stringify({ setup: { model: `models/${MODEL}`, generationConfig: { responseModalities: ['TEXT'] }, inputAudioTranscription: { languageCodes: [language], ...(names.length && { customVocabulary: names }) } } })));
  ws.addEventListener('message', (e) => {
    let m; try { m = JSON.parse(typeof e.data === 'string' ? e.data : Buffer.from(e.data).toString('utf8')); } catch { return; }
    if (m.setupComplete) ready(); if (m.goAway) onGoAway(m.goAway.timeLeft);
    const c = m.serverContent; if (!c) return;
    if (c.interimInputTranscription?.text) { heardAt = Date.now(); onPartial(c.interimInputTranscription.text); }
    if (c.inputTranscription?.text) { heardAt = Date.now(); onFinal(c.inputTranscription.text); }
  });
  const late = setTimeout(() => refuse(new Error('Google did not answer in time')), ms);
  try { await started; } catch (e) { ws.close(); throw e; } finally { clearTimeout(late); }
  return {
    get over() { return over; }, get why() { return why; },
    send(pcm) { if (!over) ws.send(JSON.stringify({ realtimeInput: { audio: { data: Buffer.from(pcm).toString('base64'), mimeType: 'audio/pcm;rate=16000' } } })); },
    // Waits until nothing new has come for `quiet`, at most `most`.
    async finish({ quiet = 2_500, most = 15_000 } = {}) { const t = Date.now(); heardAt = t; if (!over) ws.send(JSON.stringify({ realtimeInput: { audioStreamEnd: true } })); while (!over && Date.now() - heardAt < quiet && Date.now() - t < most) await new Promise((r) => setTimeout(r, 50)); if (!over) { ws.close(1000); await Promise.race([closed, new Promise((r) => setTimeout(r, 1_000))]); } },
  };
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href && process.argv[2] === 'key') {
  const key = cleanKey(await hidden('Paste your Google AI Studio key (it stays invisible) and press Enter: '));
  if (!key) console.log('That does not look like a key. Nothing changed.');
  else {
    console.log('Checking it with Google...');
    const r = await fetch(`https://${HOST}/v1beta/models/${MODEL}`, { headers: { 'x-goog-api-key': key }, signal: AbortSignal.timeout(20_000) }).catch(() => null);
    if (r?.ok) { writeFileSync(keyFile(), key, { mode: 0o600 }); console.log('It works. The key is saved on this computer only. Go back to Claude and say "done".'); } else console.log(r ? `Google did not accept it (${r.status}). Nothing changed.` : 'Google could not be reached. Nothing changed.');
  }
}
