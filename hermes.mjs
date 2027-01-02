// Talks to one Hermes agent through its own link for editors (ACP): a private pipe on this
// computer, with no key and no open port. Several conversations stay open and take turns.
import { spawn, spawnSync, execFile } from 'node:child_process';
import { lstatSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

// The command that belongs to the Hermes app. An older install can come first on PATH and no longer start (the HP, 2026-12-30).
// It is a Windows app alias: existsSync says no to it, lstat finds it.
export function hermesCommand(local = process.env.LOCALAPPDATA ?? '') {
  const own = join(local, 'Microsoft', 'WindowsApps', 'hermes.exe');
  try { lstatSync(own); return own; } catch { return 'hermes'; }
}

// Where Hermes keeps its helpers: on Windows in the app folder, on Linux in the home folder.
export const hermesProfiles = (win = process.platform === 'win32') => (win ? join(process.env.LOCALAPPDATA ?? homedir(), 'hermes', 'profiles') : join(homedir(), '.hermes', 'profiles'));

const FULL_MS = 10 * 60_000;
// "for 40 minutes", to be read on the lens.
export const forLong = (ms) => { const m = Math.max(1, Math.ceil(ms / 60_000)); return m < 90 ? `for ${m} minute${m > 1 ? 's' : ''}` : m < 36 * 60 ? `for ${Math.round(m / 60)} hours` : `for ${Math.round(m / 1440)} days`; };
export const plainKill = (p) => { if (p.exitCode === null) { if (p.shared) return p.kill(); if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(p.pid), '/T', '/F'], { windowsHide: true }); else p.kill(); } };

// Everything that was ever asked in our own folder, also what a hard stop left behind. Never by kind: Hermes calls ours "local" or "acp", and only
// asking for "local" left 50 empty ones lying around (2027-01-01).
export const tidyUp = (profile, cwd) => ['-p', profile, 'sessions', 'prune', '--cwd', cwd, '--yes'];

export function createHermes({
  profile, cwd, model = '', effort = '', conversations = 1, quick = 0, toldMs = 200, freshAfter = 20, hedgeMs = 0, warmUp = '', restMs = 10 * 60_000, startMs = 150_000, hungMs = 40_000, cancelMs = 5000, log = () => {}, onPermission,
  run = () => spawn(hermesCommand(), ['-p', profile, 'acp'], { cwd, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] }),
  // Our conversations are only a tool: remove exactly the ones made in our own folder.
  remove = (id) => new Promise((r) => execFile(hermesCommand(), ['-p', profile, 'sessions', 'delete', '--yes', id], { windowsHide: true, timeout: 60_000 }, () => r())),
  tidy = () => new Promise((r) => execFile(hermesCommand(), tidyUp(profile, cwd), { windowsHide: true, timeout: 60_000 }, () => r())),
  // What another program with the same kind of link does its own way (opencode.mjs): choosing the AI, and removing chats over the link itself.
  // signs: it says something every few seconds while it thinks.
  name = 'Hermes', signs = false, setModel = (call, sessionId) => call('session/set_model', { sessionId, modelId: model }), setEffort = (call, sessionId, value) => call('session/set_config_option', { sessionId, configId: 'reasoning_effort', value }), sweep = null, drop = null,
}) {
  // quick: how many may answer at the same time; the others are spares. One that looks something up on the web does not count, nor one whose
  // words are all here: Hermes keeps it about 2.3 s longer (measured 2026-12-30), and closes one at a time, so more at once is slower, not faster.
  let link = null, starting = null, resting = null, closed = false;
  const fail = (text) => new Error(text);
  // Its limit is used up, and it says for how long: the next question hears that at once instead of waiting. Now and then it is tried all the same.
  let fullUntil = 0, askAgain = 0;
  const left = () => (Date.now() < askAgain ? fullUntil - Date.now() : 0), full = () => Object.assign(fail(`${name}: this AI is full.`), { status: 429, retryMs: left() });

  function connect() {
    mkdirSync(cwd, { recursive: true });
    const p = run(), waits = new Map(), hears = new Map();
    let id = 0, buffer = '';
    const me = { p, talks: [], old: [], gone: false, last: 0 }; // last: when it said anything at all
    const write = (o) => { if (!me.gone) p.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...o })}\n`); };
    me.call = (method, params) => new Promise((yes, no) => { if (me.gone) return no(fail(`${name} stopped.`)); waits.set(++id, { yes, no }); write({ id, method, params }); });
    me.drop = (id) => Promise.race([drop(me.call, id).catch(() => {}), new Promise((r) => setTimeout(r, 3000))]);
    me.tell = (method, params) => write({ method, params });
    me.hear = (session, f) => { if (f) hears.set(session, f); else hears.delete(session); };
    const over = () => {
      if (me.gone) return;
      me.gone = true;
      if (link === me) link = null;
      for (const w of waits.values()) w.no(fail(`${name} stopped.`));
      waits.clear();
    };
    p.on('error', over); p.on('exit', over); p.stdin.on('error', () => {});
    p.stdout.setEncoding('utf8');
    p.stdout.on('data', (d) => {
      me.last = Date.now();
      buffer += d;
      for (let i; (i = buffer.indexOf('\n')) >= 0;) {
        const line = buffer.slice(0, i);
        buffer = buffer.slice(i + 1);
        let m;
        try { m = JSON.parse(line); } catch { continue; }
        if (m.method && m.id !== undefined) ask(m);
        else if (m.method === 'session/update') hears.get(m.params?.sessionId)?.(m.params.update ?? {});
        else if (waits.has(m.id)) { const w = waits.get(m.id); waits.delete(m.id); if (m.error) w.no(Object.assign(fail(m.error.message ?? `${name} refused.`), { status: m.error.data?.status, retryMs: m.error.data?.retryAfterMs })); else w.yes(m.result); }
      }
    });
    // Hermes asks before an action. Without someone to ask, the answer is always no.
    async function ask(m) {
      if (m.method !== 'session/request_permission') return write({ id: m.id, error: { code: -32601, message: 'not here' } });
      const pick = onPermission ? await onPermission(m.params).catch(() => null) : null;
      write({ id: m.id, result: { outcome: pick ? { outcome: 'selected', optionId: pick } : { outcome: 'cancelled' } } });
    }
    // again: Hermes was awake before. Then silence on so small a question means it is frozen (a laptop that slept): end it,
    // and the next question starts a fresh one. Slow is not frozen: as long as anything arrives, it lives.
    me.open = async (again) => {
      const from = Date.now(), look = again && setInterval(() => { if (Date.now() - Math.max(from, me.last) > hungMs) { clearInterval(look); log('frozen, ended'); plainKill(p); } }, hungMs / 8);
      let sessionId; try { sessionId = await fresh(); } finally { clearInterval(look); }
      const t = { id: sessionId, busy: false, used: 0, effort };
      if (warmUp) await turn(me, t, warmUp, {}).catch(() => {});
      t.used = 0;
      return t;
    };
    const fresh = async () => {
      const { sessionId } = await me.call('session/new', { cwd, mcpServers: [] });
      // Another model for this agent only. If it cannot be had, say so: never answer with a different one unnoticed.
      if (model || drop) await setModel(me.call, sessionId);
      if (effort) await setEffort(me.call, sessionId, effort);
      return sessionId;
    };
    return me;
  }
  // One question in one conversation. Always frees it afterwards, whatever happened.
  async function turn(l, t, text, { onText, onTool, onLife, signal, ms = 60_000, effort: how = effort, pictures = [] }) {
    t.busy = true; t.away = t.told = false; t.used++;
    let said = '', timer, still;
    l.hear(t.id, (u) => { if (/^(agent_|tool_call|plan)/.test(u.sessionUpdate)) onLife?.(u.sessionUpdate); if (u.sessionUpdate === 'agent_message_chunk') { said += u.content?.text ?? ''; t.told = false; clearTimeout(still); still = setTimeout(() => { t.told = true; }, toldMs); onText?.(said); } else if (u.sessionUpdate === 'tool_call') { t.away = true; clearTimeout(still); t.told = false; onTool?.(); } });
    let over = false, quit;
    const stop = () => { if (!over) l.tell('session/cancel', { sessionId: t.id }); };
    // A small job may think less than a question does.
    const go = () => l.call('session/prompt', { sessionId: t.id, prompt: [...pictures.map((p) => ({ type: 'image', mimeType: p.type, data: p.data })), { type: 'text', text }] }), job = how && how !== t.effort ? setEffort(l.call, t.id, how).then(() => { t.effort = how; if (signal?.aborted) throw fail('Not needed any more.'); return go(); }) : go();
    // The pages it read would slow down every later answer in it.
    job.catch(() => {}).then(() => { over = true; clearTimeout(still); t.busy = false; if (quick && t.away) t.used = Math.max(t.used, freshAfter); l.hear(t.id, null); renew(l, t); });
    try {
      return await Promise.race([
        job.then(() => said),
        new Promise((_, no) => {
          // A stuck conversation may stay stuck: a new one takes its place at once.
          timer = setTimeout(() => { stop(); t.used = Math.max(t.used, freshAfter); renew(l, t); no(fail(`${name} took too long.`)); }, ms);
          // Told to stop, but it does not: the same.
          quit = () => { stop(); setTimeout(() => { if (!over) { t.used = Math.max(t.used, freshAfter); renew(l, t); } }, cancelMs).unref?.(); no(fail('Not needed any more.')); };
          signal?.addEventListener('abort', quit, { once: true });
          if (signal?.aborted) quit();
        }),
      ]);
    } finally { clearTimeout(timer); signal?.removeEventListener('abort', quit); }
  }
  // Long conversations get slow, so open a new one behind the scenes and swap.
  function renew(l, t) {
    if (l.gone || closed || t.used < freshAfter || t.renewing) return;
    t.renewing = true;
    l.coming = l.open(true).then((n) => { const i = l.talks.indexOf(t); if (i >= 0) l.talks[i] = n; l.old.push(t.id); }, () => { t.renewing = false; });
  }
  function ready() {
    if (closed) return Promise.reject(fail('Closed.'));
    clearTimeout(resting);
    if (link && !link.gone && link.talks.length) return Promise.resolve(link);
    starting ??= (async () => {
      const l = connect(), from = Date.now();
      let timer;
      link = l;
      const open = async () => {
        l.sees = (await l.call('initialize', { protocolVersion: 1, clientCapabilities: {} }))?.agentCapabilities?.promptCapabilities?.image === true;
        await sweep?.(l.call).catch(() => {});
        // Ready as soon as one is open; the others follow.
        const all = Array.from({ length: conversations }, () => l.open().then((t) => { l.talks.push(t); return t; }));
        all.forEach((x) => x.catch(() => {}));
        await Promise.any(all);
      };
      try {
        // A start can hang on a full computer. Everyone waits for the same one, so without an end nothing would ever be answered again.
        await Promise.race([open(), new Promise((_, no) => { timer = setTimeout(() => no(fail(`${name} took too long to start.`)), startMs); })]);
        log(`awake after ${((Date.now() - from) / 1000).toFixed(1)} s`);
        return l;
      } catch (e) { if (link === l) link = null; plainKill(l.p); log(`did not start (${((Date.now() - from) / 1000).toFixed(1)} s)`); throw e instanceof AggregateError ? e.errors[0] : e; } finally { clearTimeout(timer); }
    })().finally(() => { starting = null; });
    return starting;
  }
  const free = () => (quick && link?.talks.filter((t) => t.busy && !t.away && !t.told).length >= quick ? undefined : idle());
  const idle = () => link?.talks.find((t) => !t.busy && !t.renewing) ?? link?.talks.find((t) => !t.busy);
  async function shut() {
    const l = link;
    link = null;
    if (!l) return;
    // One that is just being opened would be left behind: wait for it, then remove them all.
    if (drop && !l.gone) await Promise.race([l.coming, new Promise((r) => setTimeout(r, 3000))]);
    if (drop && !l.gone) await Promise.all([...l.talks.map((t) => t.id), ...l.old].map(l.drop));
    l.p.stdin.end();
    await new Promise((r) => { if (l.gone) return r(); l.p.once('exit', r); setTimeout(r, 2500); });
    plainKill(l.p);
    if (!drop) await tidy();
  }
  return {
    called: name, signs,
    // How long its limit is still used up, in ms; 0 when it can be asked.
    full: left,
    // The same, without trying again in between: for choosing another computer.
    out: () => Math.max(0, fullUntil - Date.now()),
    warm: () => ready().then(() => true, () => false),
    awake: () => !!link && !link.gone && link.talks.length > 0,
    // Not running counts as free: the next question starts it.
    free: () => !link || !!free(),
    // Really answering something. Still starting does not count: a question then waits for it.
    busy: () => !!link?.talks.length && !free(),
    // Null means every conversation is busy. A slow start is asked again in a free one; the first to finish wins.
    // `wait`: how long to wait for one that is just finishing. Listen does not wait: people are talking.
    // pictures: [{ type: 'image/jpeg', data: base64 }], what you sent along from the phone.
    async ask(text, { onText, onTool, onSent, onLife, signal, ms, wait = 0, effort, pictures = [] } = {}) {
      if (left()) throw full();
      let away;
      const l = await Promise.race([ready().then(async (x) => { await x.swap; return x; }), // never into a conversation that is being thrown away
        new Promise((_, no) => { away = () => no(fail('Not needed any more.')); if (signal?.aborted) away(); else signal?.addEventListener('abort', away, { once: true }); })]).finally(() => signal?.removeEventListener('abort', away));
      // Never answer as if it had seen it.
      if (pictures.length && !l.sees) throw Object.assign(fail(`${name} cannot take pictures.`), { status: 415 });
      let first = free();
      for (const until = Date.now() + wait; !first && !l.gone && !signal?.aborted && Date.now() < until; first = free()) await new Promise((r) => setTimeout(r, 50));
      if (!first) return null;
      onSent?.();
      return new Promise((yes, no) => {
        const ends = new Set();
        let winner = null, open = 0, timer;
        const over = (f, v) => { clearTimeout(timer); signal?.removeEventListener('abort', quit); for (const e of ends) e.abort(); f(v); };
        const quit = () => over(no, fail('Not needed any more.'));
        const go = (t) => {
          const end = new AbortController();
          ends.add(end); open++;
          const heard = (said) => {
            if (!winner) { winner = end; for (const e of ends) if (e !== end) e.abort(); }
            if (winner === end) onText?.(said);
          };
          turn(l, t, text, { ms, signal: end.signal, onText: heard, onTool, onLife, effort, pictures }).then(
            (said) => { ends.delete(end); fullUntil = 0; if (!winner || winner === end) over(yes, said); },
            (e) => { ends.delete(end); if (e.status === 429) { fullUntil = Date.now() + (e.retryMs ?? 60_000); askAgain = Math.min(fullUntil, Date.now() + FULL_MS); } if (!--open) over(no, e); });
        };
        signal?.addEventListener('abort', quit, { once: true });
        go(first);
        if (hedgeMs) timer = setTimeout(() => { const t = !winner && free(); if (t) go(t); }, hedgeMs);
        if (signal?.aborted) quit();
      });
    },
    // What was asked so far is removed from Hermes itself. New questions go to a new conversation.
    async forget() {
      const l = link;
      if (!l || l.gone) return;
      for (const t of l.talks.filter((x) => x.used)) { t.used = Math.max(t.used, freshAfter); if (!t.busy) renew(l, t); }
      l.swap = (async () => { for (const until = Date.now() + 20_000; !l.gone && l.talks.some((t) => t.used) && Date.now() < until;) await new Promise((r) => setTimeout(r, 50)); })();
      await l.swap;
      // Each removal starts a program of several seconds, so an answer goes first.
      for (const id of l.old.splice(0)) { for (const until = Date.now() + 60_000; !l.gone && l.talks.some((t) => t.busy) && Date.now() < until;) await new Promise((r) => setTimeout(r, 100)); await (drop ? l.drop(id) : remove(id)); }
    },
    rest() { clearTimeout(resting); resting = setTimeout(shut, restMs); resting.unref?.(); },
    async close() { closed = true; clearTimeout(resting); await shut(); },
  };
}
