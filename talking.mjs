// Talking to one AI: turns one spoken message into words. It keeps nothing, and it
// never sends the words anywhere: the glasses show them first, and you tap to send.
import { Refuse } from './refuse.mjs';

export function createTalk({ makeEar, ready = () => '', warm = () => {}, log = () => {}, maxMs = 90_000, connectMs = 20_000 }) {
  let s = null, last = null; // last: the words of a moment ago, for a phone that never got them
  const end = () => { const x = s; s = null; clearTimeout(x?.timer); return x; };
  const mine = (client) => { if (!s || s.client !== client) throw new Refuse(409, 'Not listening any more.'); return s; };
  const words = (x) => `${x.text} ${x.partial}`.replace(/\s+/g, ' ').trim();

  async function written(x) {
    const from = Date.now();
    // A quick message can be over before the listener has started.
    for (const until = Date.now() + connectMs; x.problem === null && Date.now() < until;) await new Promise((r) => setTimeout(r, 20));
    await x.ear.finish();
    if (!words(x) && x.problem !== '') throw new Refuse(502, x.problem || 'Hearing did not start. Try again.');
    log(`${words(x) ? 'words' : 'no words'} after ${((Date.now() - from) / 1000).toFixed(1)} s`);
    return { text: words(x).slice(0, 4000) };
  }

  return {
    ready, warm: () => { if (!ready()) warm(); },
    start({ client }) {
      if (!client) throw new Refuse(400, 'Missing screen name.');
      if (ready()) throw new Refuse(409, ready());
      end()?.ear.finish();
      last = null;
      const x = { client: String(client), text: '', partial: '', problem: null, seq: -1 };
      s = x;
      x.ear = makeEar({
        onFinal: (t) => { x.text += (x.text && !/^[\s.,!?;:'’)]/.test(t) && !/\s$/.test(x.text) ? ' ' : '') + t; x.partial = ''; },
        onPartial: (t) => { x.partial = t; },
        onProblem: (t) => { x.problem = t; }, // '' means connected
      });
      // If the glasses vanish, do not keep listening.
      x.timer = setTimeout(() => { if (s === x) end().ear.finish(); }, maxMs);
      return { text: '' };
    },
    audio({ client, seq }, pcm) {
      const x = mine(client);
      if (pcm.length % 2) throw new Refuse(400, 'Bad sound.');
      if (seq > x.seq) { x.seq = seq; x.ear.send(pcm); }
      return { text: words(x) };
    },
    async finish({ client }) {
      if (!s && last?.client === client && Date.now() - last.at < 60_000) return last.words;
      const x = mine(client); end();
      last = { client, at: Date.now(), words: written(x) }; last.words.catch(() => {});
      return last.words;
    },
    cancel({ client }) { last = null; if (s?.client === client) end().ear.finish(); return { text: '' }; },
    close() { end()?.ear.finish(); },
  };
}
