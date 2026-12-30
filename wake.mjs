// Waits for "Hey Alt" while no talk is on. Everything else it hears is dropped at once on this computer:
// not kept, not written down, not sent to any AI.
import { createCaller } from './app/src/say.mjs';
import { Refuse } from './refuse.mjs';

export function createWake({ makeEar, ready = () => '', now = Date.now, quietMs = 60_000, onName = () => {} }) {
  let s = null;
  const end = () => { const x = s; s = null; clearTimeout(x?.timer); x?.ear.finish(); };
  const mine = (client) => {
    if (!s) throw new Refuse(409, 'Not waiting for the name.');
    if (s.client !== client) throw new Refuse(409, 'Another screen is listening now.');
    return s;
  };
  // If the glasses vanish, do not keep listening.
  const alive = (x) => { clearTimeout(x.timer); x.timer = setTimeout(() => { if (s === x) end(); }, quietMs); x.timer.unref?.(); };
  const view = (x) => ({ order: x.order, hears: x.call.peek(x.partial) });
  return {
    start({ client, name }) {
      if (!client) throw new Refuse(400, 'Missing screen name.');
      if (ready()) throw new Refuse(409, ready());
      end();
      const x = s = { client: String(client), seq: -1, n: 0, order: null, partial: '', call: createCaller({ name, now }) };
      x.ear = makeEar({
        onFinal: (t) => { x.partial = ''; const { order } = x.call(t); if (order) x.order = { n: x.n++, text: order.slice(0, 400) }; },
        onPartial: (t) => { x.partial = t; if (x.call.peek(t) !== null) onName(); }, onProblem() {},
      });
      alive(x);
      return view(x);
    },
    audio({ client, seq }, pcm) {
      const x = mine(client);
      if (pcm.length % 2) throw new Refuse(400, 'Bad sound.');
      if (seq > x.seq) { x.seq = seq; x.ear.send(pcm); }
      alive(x);
      return view(x);
    },
    cancel({ client }) { const x = mine(client); x.call.cancel(x.partial); return view(x); },
    stop({ client }) { if (s?.client === client) end(); return {}; },
    close: end,
  };
}
