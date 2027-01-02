// Hearing on this computer, or on one other machine of yours: free, no key, and the sound goes nowhere else.
// One listener program serves both Listen and talking to one AI.
import { fork, spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

export const MODELS = {
  // Best on names and terms. Needs about 0.85 GB of memory.
  nemotron: { folder: 'nemotron-560/sherpa-onnx-nemotron-speech-streaming-en-0.6b-560ms-int8-2026-04-25', encoder: 'encoder.int8.onnx', decoder: 'decoder.int8.onnx', joiner: 'joiner.int8.onnx', threads: 4, pause: 0.7 },
  // The light spare. It gives half words, so a sentence ends at its full stop or a longer pause.
  kroko: { folder: 'kroko/sherpa-onnx-streaming-zipformer-en-kroko-2025-08-06', encoder: 'encoder.onnx', decoder: 'decoder.onnx', joiner: 'joiner.onnx', threads: 2, pause: 1.8, stopPause: 0.4 },
  // Lighter still, private use only: you fetch it yourself at Hugging Face (voxnexusai/VoxNexus-ASR-en-24M-v1, folder int8).
  // Read carefully (several guesses at once) it finds the questions it misses when read the quick way.
  vox: { folder: 'voxnexus', encoder: 'encoder.onnx', decoder: 'decoder.onnx', joiner: 'joiner.onnx', threads: 2, pause: 1.8, stopPause: 0.4, careful: true },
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

// The same listener, on another machine of yours: one line of text a message. That machine picks its own model.
// The sign of life lets a listener over there end when nobody talks to it any more.
export function farListener(command, args, lifeMs = 5000) {
  const p = spawn(command, args, { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] }), c = new EventEmitter();
  const write = (x) => { if (c.connected) p.stdin.write(`${JSON.stringify(x)}\n`); }, life = setInterval(() => write({ do: 'life' }), lifeMs);
  life.unref(); p.stdin.on('error', () => {});
  const gone = () => { if (!c.connected) return; c.connected = false; clearInterval(life); c.emit('exit'); };
  p.on('error', gone); p.on('exit', gone);
  createInterface({ input: p.stdout }).on('line', (l) => { try { c.emit('message', JSON.parse(l)); } catch (e) { if (!(e instanceof SyntaxError)) throw e; } });
  return Object.assign(c, { connected: true, send: (x) => write(x.pcm ? { ...x, pcm: Buffer.from(x.pcm).toString('base64') } : x), kill: () => p.kill() });
}
// A dead line must show within seconds, not minutes.
const overSsh = (to) => farListener('ssh', ['-T', '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=4', '-o', 'ServerAliveInterval=2', '-o', 'ServerAliveCountMax=2', '--', to]);

// far: the ssh name of a machine that only hears. It goes first, and the models on this computer are its spare.
export function createEars({
  dir, prefer = 'nemotron', threads = 0, restMs = 10 * 60_000, behindS = 6, behindMs = 8000, retryMs = 1000, far = '', farMs = 5 * 60_000, keepS = 30, log = () => {},
  has = (name) => name !== 'far' && hasModel(dir, name),
  run = (name) => name === 'far' ? overSsh(far) : fork(join(import.meta.dirname, 'hear-child.mjs'), [dir, name, String(threads)], { serialization: 'advanced', execArgv: ['--max-old-space-size=200'], stdio: ['ignore', 'ignore', 'inherit', 'ipc'], windowsHide: true }),
}) {
  let child = null, up = false, name = null, next = 1, resting = null, looking = null, probe = null, closed = false, fails = 0;
  const open = new Map();
  const order = [...(far ? ['far'] : []), prefer, ...Object.keys(MODELS).filter((n) => n !== prefer)];
  const can = (n) => n === 'far' || has(n);
  const ready = () => (order.some(can) ? '' : 'The speech program is not on this computer yet.');
  const tell = (x) => { if (child?.connected) child.send(x, () => {}); };
  const all = (text) => { for (const l of open.values()) l.on.onProblem(text); };

  function start(pick = order.find(can)) {
    if (child || closed || !pick) return;
    name = pick; up = false; const from = Date.now();
    const c = child = run(pick);
    for (const [id, l] of open) {
      tell({ do: 'open', id });
      // After a change nothing is lost: what was on the glasses stays, and sound nobody heard yet goes again.
      if (l.shown) { l.on.onFinal(l.shown); l.shown = ''; }
      l.base = l.given - l.kept.reduce((n, pcm) => n + pcm.length / 32_000, 0);
      for (const pcm of l.kept) tell({ do: 'sound', id, pcm });
    }
    c.on('message', (m) => {
      if (c !== child) return;
      if (m.ready) { up = true; fails = 0; log(`${pick} ready after ${((Date.now() - from) / 1000).toFixed(1)} s`); return all(''); }
      const l = open.get(m.id);
      if (!l) return;
      if (m.final) l.on.onFinal(m.final);
      if (m.partial !== undefined) l.on.onPartial(l.shown = m.partial);
      if (m.heard !== undefined) {
        let left = l.given - l.base - m.heard; // seconds not heard yet
        let n = l.kept.length; while (n && left > 0.001) left -= l.kept[--n].length / 32_000;
        l.kept.splice(0, n);
        l.heard = m.heard; watch(l);
      }
      if (m.ended) l.ended();
    });
    const lost = () => {
      if (c !== child) return;
      child = null; up = false;
      for (const l of open.values()) { l.sent = 0; l.heard = 0; if (l.ending) l.ended(); }
      if (closed || (!open.size && pick !== 'far')) return;
      log(`${pick} stopped by itself`);
      all('Hearing stopped. Starting it again.');
      // A listener that keeps failing gives way to the lighter one.
      const spare = order.find((n) => n !== pick && n !== 'far' && has(n));
      if (++fails > 5) return all('Hearing does not start on this computer.');
      if (pick === 'far' && spare) { comeBack(); return start(spare); }
      setTimeout(() => { if (!closed) start(fails > 1 && spare ? spare : pick); }, retryMs);
    };
    c.on('error', lost); c.on('exit', lost);
  }
  // While the spare hears, look now and then whether the other machine answers again. Never change during a talk.
  function comeBack() {
    clearInterval(looking);
    looking = setInterval(() => {
      if (open.size || closed || probe) return;
      const c = probe = run('far'), enough = setTimeout(() => c.kill(), 60_000);
      enough.unref(); c.once('exit', () => { clearTimeout(enough); probe = null; }); c.on('error', () => {});
      c.on('message', (m) => {
        if (!m.ready) return;
        c.kill();
        if (open.size || closed || name === 'far') return;
        clearInterval(looking); const old = child; child = null; old?.kill(); start('far');
      });
    }, farMs);
    looking.unref?.();
  }
  // Too slow for this computer: change to the light listener and carry on from now.
  function watch(l) {
    if (l.sent - l.heard < behindS || name === 'kroko' || !has('kroko')) { l.late = 0; return; }
    // After a dead spot the phone sends many seconds at once. That is a burst, not a slow computer: only when it stays behind.
    if (Date.now() - (l.late ||= Date.now()) < behindMs) return;
    const old = child;
    child = null;
    if (name === 'far') comeBack();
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
      const l = { on, sent: 0, heard: 0, given: 0, base: 0, kept: [], shown: '', ended, ending: false };
      open.set(id, l);
      clearTimeout(resting);
      if (child) tell({ do: 'open', id }); else start();
      if (up) queueMicrotask(() => on.onProblem(''));
      return {
        send(pcm) {
          l.given += pcm.length / 32_000; l.kept.push(pcm);
          while (l.kept.length > 1 && l.kept.reduce((n, x) => n + x.length / 32_000, 0) > keepS) l.kept.shift();
          l.sent += up ? pcm.length / 32_000 : 0; tell({ do: 'sound', id, pcm });
        },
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
    close() { closed = true; clearTimeout(resting); clearInterval(looking); probe?.kill(); const c = child; child = null; c?.kill(); },
  };
}
