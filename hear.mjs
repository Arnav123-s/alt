// Hearing on this computer: free, no key, and the sound never leaves it.
// One listener program serves both Listen and talking to one AI.
import { fork } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

export const MODELS = {
  // Best on names and terms. Needs about 0.85 GB of memory.
  nemotron: { folder: 'nemotron-560/sherpa-onnx-nemotron-speech-streaming-en-0.6b-560ms-int8-2026-04-25', encoder: 'encoder.int8.onnx', decoder: 'decoder.int8.onnx', joiner: 'joiner.int8.onnx', threads: 4, pause: 0.7 },
  // The light spare. It gives half words, so a sentence ends at its full stop or a longer pause.
  kroko: { folder: 'kroko/sherpa-onnx-streaming-zipformer-en-kroko-2025-08-06', encoder: 'encoder.onnx', decoder: 'decoder.onnx', joiner: 'joiner.onnx', threads: 2, pause: 1.8, stopPause: 0.4 },
};
const MAX_PIECE = 12; // seconds of talk without a pause before a piece is cut anyway

// The listener gives one growing text. This cuts it into pieces at pauses, never inside a word.
export function createSplitter({ pause, stopPause }) {
  let done = 0, last = '', newAt = 0, began = 0;
  return {
    push(text, at, end = false) {
      if (text !== last) { if (last.length <= done) began = at; newAt = at; last = text; }
      const finals = [], rest = () => last.slice(done);
      const quiet = at - newAt, stopped = stopPause !== undefined && /[.!?]\s*$/.test(rest()) && quiet >= stopPause;
      let to = 0;
      if (rest().trim()) {
        if (end || quiet >= pause || stopped) to = last.length;
        else if (at - began >= MAX_PIECE) {
          const r = rest(), stop = Math.max(...['. ', '? ', '! '].map((s) => r.lastIndexOf(s))), space = r.lastIndexOf(' ');
          to = done + (stop > 0 ? stop + 1 : Math.max(space, 0));
        }
      }
      if (to > done) { finals.push(last.slice(done, to).trim()); done = to; began = at; }
      return { finals: finals.filter(Boolean), partial: rest().trim(), quiet };
    },
  };
}

export const hasModel = (dir, name) => existsSync(join(dir, MODELS[name].folder, 'tokens.txt')) && existsSync(join(dir, 'engine', 'node_modules', 'sherpa-onnx-node'));

export function createEars({
  dir, prefer = 'nemotron', threads = 0, restMs = 10 * 60_000, behindS = 6, behindMs = 8000, retryMs = 1000, log = () => {},
  has = (name) => hasModel(dir, name),
  run = (name) => fork(join(import.meta.dirname, 'hear-child.mjs'), [dir, name, String(threads)], { serialization: 'advanced', execArgv: ['--max-old-space-size=200'], stdio: ['ignore', 'ignore', 'inherit', 'ipc'], windowsHide: true }),
}) {
  let child = null, up = false, name = null, next = 1, resting = null, closed = false, fails = 0;
  const open = new Map();
  const order = [prefer, ...Object.keys(MODELS).filter((n) => n !== prefer)];
  const ready = () => (order.some(has) ? '' : 'The speech program is not on this computer yet.');
  const tell = (x) => { if (child?.connected) child.send(x, () => {}); };
  const all = (text) => { for (const l of open.values()) l.on.onProblem(text); };

  function start(pick = order.find(has)) {
    if (child || closed || !pick) return;
    name = pick; up = false; const from = Date.now();
    const c = child = run(pick);
    for (const id of open.keys()) tell({ do: 'open', id });
    c.on('message', (m) => {
      if (c !== child) return;
      if (m.ready) { up = true; fails = 0; log(`${pick} ready after ${((Date.now() - from) / 1000).toFixed(1)} s`); return all(''); }
      const l = open.get(m.id);
      if (!l) return;
      if (m.final) l.on.onFinal(m.final);
      if (m.partial !== undefined) l.on.onPartial(m.partial);
      if (m.heard !== undefined) { l.heard = m.heard; watch(l); }
      if (m.ended) l.ended();
    });
    const lost = () => {
      if (c !== child) return;
      child = null; up = false;
      for (const l of open.values()) { l.sent = 0; l.heard = 0; if (l.ending) l.ended(); }
      if (closed || !open.size) return;
      log(`${pick} stopped by itself`);
      all('Hearing stopped. Starting it again.');
      // A listener that keeps failing gives way to the lighter one.
      const spare = order.find((n) => n !== pick && has(n));
      if (++fails > 5) return all('Hearing does not start on this computer.');
      setTimeout(() => start(fails > 1 && spare ? spare : pick), retryMs);
    };
    c.on('error', lost); c.on('exit', lost);
  }
  // Too slow for this computer: change to the light listener and carry on from now.
  function watch(l) {
    if (l.sent - l.heard < behindS || name === 'kroko' || !has('kroko')) { l.late = 0; return; }
    // After a dead spot the phone sends many seconds at once. That is a burst, not a slow computer: only when it stays behind.
    if (Date.now() - (l.late ||= Date.now()) < behindMs) return;
    const old = child;
    child = null;
    for (const o of open.values()) { o.sent = 0; o.heard = 0; }
    start('kroko');
    old?.kill();
    log('too slow for this computer, changed to the light one'); all('Changed to the lighter listener.');
    setTimeout(() => { if (up) all(''); }, 5000);
  }
  function rest() {
    clearTimeout(resting);
    if (!open.size) resting = setTimeout(() => { const c = child; child = null; c?.kill(); }, restMs);
    resting?.unref?.();
  }
  return {
    ready, warm: () => { start(); rest(); }, using: () => (up ? name : null),
    makeEar(on) {
      const id = next++;
      let ended;
      const over = new Promise((r) => { ended = r; });
      const l = { on, sent: 0, heard: 0, ended, ending: false };
      open.set(id, l);
      clearTimeout(resting);
      if (child) tell({ do: 'open', id }); else start();
      if (up) queueMicrotask(() => on.onProblem(''));
      return {
        send(pcm) { l.sent += up ? pcm.length / 32_000 : 0; tell({ do: 'sound', id, pcm }); },
        async finish(waitMs = 15_000) {
          l.ending = true;
          tell({ do: 'end', id });
          let timer;
          if (child) await Promise.race([over, new Promise((r) => { timer = setTimeout(r, waitMs); })]);
          clearTimeout(timer);
          open.delete(id);
          rest();
        },
      };
    },
    close() { closed = true; clearTimeout(resting); const c = child; child = null; c?.kill(); },
  };
}
