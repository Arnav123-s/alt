// The part of check-server.mjs that asks the free AIs: Ask (one chat), a photo, and a short talk with its answers and its note.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
export default async function ({ call, speak, sound, wait, report, SAY, d }) {
  const chat = async () => (await call('/api/state')).agents.find((a) => a.id === 'ask');
  const ask = async (text, more = {}) => {
    const from = Date.now(); await call('/api/send', { agent: 'ask', text, ...more }); let first = 0, a;
    for (; Date.now() - from < 90_000; await wait(150)) { a = await chat(); if (!first && a.reply) first = Date.now() - from; if (a.status !== 'busy') break; }
    return { a, first: (first / 1000).toFixed(1), ms: ((Date.now() - from) / 1000).toFixed(1) };
  };
  if (!process.argv.includes('talk')) { // "talk": only the talk, also when the free AIs are full
  await call('/api/new', { agent: 'ask', model: 'deepseek' }); // a check starts with an empty chat
  for (const [q, want] of [['How far is the moon from the earth, in kilometres?', /38[0-9]/], ['And how long does light need for that?', /1[.,][23]/]]) { const { a, first, ms } = await ask(q); report(`Ask: ${q}`, want.test(a.reply), `first words ${first} s, done ${ms} s: ${(a.reply || a.error).replace(/\s+/g, ' ').slice(0, 110)}`); if (!a.reply) return; }
  const pic = readFileSync(join(import.meta.dirname, 'shots', 'tri.jpg')), p = await ask('How long is the slanted side?', { pictures: [pic.toString('base64')] }); report('Ask: a photo of a made-up triangle', /13/.test(p.a.reply), `${p.ms} s: ${(p.a.reply || p.a.error).replace(/\s+/g, ' ').slice(0, 110)}`);
  }
  if (process.argv.includes('short')) return;
  // The note is a real one on the server: with the notes bridge it also comes home. Its name is printed, so it can be removed at both ends.
  const notes = async () => (await call(`/api/notes?deviceId=${d.id}`)).notes ?? [], old = new Set((await notes()).map((n) => n.id));
  await call('/api/live/start', { keep: true }); await speak('live', Buffer.concat([sound('talk'), Buffer.alloc(96_000)]), 6400); // the glasses go on sending the quiet room
  let l, from = Date.now(); while (Date.now() - from < 45_000) { l = (await call('/api/live')).live; if (l.cards.some((c) => c.kind === 'answer')) break; await wait(200); }
  const card = l.cards.find((c) => c.kind === 'answer'); report('Listen: the question in the talk gets its answer', /green/i.test(JSON.stringify(card ?? '')), `${((Date.now() - from) / 1000).toFixed(1)} s after the last word: ${card?.text?.slice(0, 110)}`);
  await call('/api/live/stop', {}); from = Date.now(); let done = false; while (!done && Date.now() - from < 90_000) { done = !(await call('/api/live')).live?.finishing; if (!done) await wait(500); }
  const made = (await notes()).find((n) => !old.has(n.id)), page = made && JSON.stringify(await call(`/api/note?${new URLSearchParams({ deviceId: d.id, id: made.id })}`));
  report('Listen: the note is written, and it is about this talk', done && /chlorophyll/i.test(page ?? ''), `${((Date.now() - from) / 1000).toFixed(1)} s, ${made ? `${made.day} ${made.time} in ${made.group}: ${JSON.parse(page).text.replace(/\s+/g, ' ').slice(0, 260)}` : 'no new note'}`);
}
