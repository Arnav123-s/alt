// T3 Code on this computer: list its sessions, read one, and reply to it.
// Reading and replying use T3 Code's own command program, so they need no key.
// Allow, Deny and starting a new chat need a pass the user made (see docs/PLAN.md). It never changes a T3 setting.
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { Refuse } from './refuse.mjs';

const MAX_REPLY = 8000;
const NEEDS_YOU = 'It needs your OK. Open T3 Code on your phone or laptop.';

// The message goes in as plain input, never as part of a command line, so no character in it can run anything.
export function t3Program({ home, folder = join(process.env.LOCALAPPDATA ?? '', 'Programs', 't3code'), waitMs = 20_000 }) {
  const args = [join(folder, 'resources', 'server.asar', 'apps', 'server', 'dist', 'bin.mjs')];
  return (command, input = '') => new Promise((resolve, reject) => {
    const child = spawn(join(folder, 'T3 Code (Beta).exe'), [...args, ...command, '--base-dir', home], {
      windowsHide: true, timeout: waitMs, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', T3CODE_HOME: home },
    });
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.resume();
    child.on('error', () => reject(new Refuse(503, 'T3 Code is not installed on this computer.')));
    child.on('close', (code) => {
      try { if (code === 0) return resolve(JSON.parse(out)); } catch { /* said below */ }
      reject(new Refuse(502, 'T3 Code did not answer. Check that it is open.'));
    });
    child.stdin.on('error', () => {});
    child.stdin.end(input);
  });
}

// T3 Code has no command that lists projects, so read its own list. Look only, never write.
export async function t3Projects(home) {
  try {
    const { DatabaseSync } = await import('node:sqlite');
    const db = new DatabaseSync(join(home, 'userdata', 'statev2.sqlite'), { readOnly: true });
    try { return db.prepare('select project_id as id, title from projection_projects where deleted_at is null and archived_at is null order by updated_at desc limit 12').all(); } finally { db.close(); }
  } catch { throw new Refuse(502, 'Could not read the T3 Code projects. An update may have changed them.'); }
}

// The AIs, models and efforts, best first. Every AI has its own name for how hard it thinks.
const EFFORTS = ['reasoningEffort', 'effort', 'variant', 'thought_level', 'reasoning_effort', 'reasoning'];
// How freely a new chat may act. Never "full access" from the glasses; an AI that has no auto asks first.
const HOW = [{ id: 'auto', name: 'Auto' }, { id: 'approval-required', name: 'Asks first' }];
export function offers(providers, favorites = []) {
  const liked = new Set((favorites ?? []).map((f) => `${f.provider ?? f.instanceId}:${f.model}`));
  return providers.filter((p) => p.enabled && p.installed && p.auth?.status !== 'unauthenticated' && p.models?.length).map((p) => {
    const rank = (m) => (liked.has(`${p.instanceId}:${m.slug}`) ? 0 : m.isDefault ? 1 : /\bgo$/i.test(m.subProvider ?? '') ? 2 : 3); // the paid OpenCode plan before the others
    return {
      id: p.instanceId, name: p.displayName || p.instanceId, modes: HOW.filter((h) => !p.supportedRuntimeModes || p.supportedRuntimeModes.includes(h.id)),
      models: p.models.filter((m) => !m.isHidden).map((m, i) => ({ m, at: rank(m) * 1000 + i })).sort((x, y) => x.at - y.at).slice(0, 90).map(({ m }) => {
        const all = (m.capabilities?.optionDescriptors ?? []).filter((o) => o.type === 'select'), e = EFFORTS.map((id) => all.find((o) => o.id === id)).find(Boolean);
        return { id: m.slug, name: m.name || m.slug, effort: e?.options?.length ? { id: e.id, now: e.currentValue ?? e.options.find((o) => o.isDefault)?.id ?? '', list: e.options.slice(0, 12).map((o) => ({ id: o.id, name: o.label || o.id })) } : null };
      }),
    };
  }).filter((p) => p.modes.length);
}
// Without the pass: the same list from the files T3 Code keeps, and the way of working it gives every new chat.
// Its start command cannot be told one, and with nothing set T3 Code takes "full access" (ran on 2026-12-31, 0.1.16).
export function t3Kept(home) {
  const read = (...f) => { try { return JSON.parse(readFileSync(join(home, ...f), 'utf8')); } catch { return {}; } };
  const set = read('userdata', 'settings.json');
  let files = []; try { files = readdirSync(join(home, 'caches')).filter((f) => f.endsWith('.json')); } catch { /* none yet */ }
  const list = files.map((f) => ({ ...read('caches', f), instanceId: f.slice(0, -5) })).filter((p) => Array.isArray(p.models) && set.providerInstances?.[p.instanceId]?.enabled !== false);
  // T3 Code looks at all of them together. One it has not looked at for a day longer than the rest was removed.
  const seen = (p) => Date.parse(p.checkedAt) || 0, last = Math.max(0, ...list.map(seen));
  return { ais: offers(list.filter((p) => last - seen(p) < 86_400_000), read('userdata', 'client-settings.json').favorites), modeIn: (project) => set.projectSettingsOverrides?.[project]?.defaultRuntimeMode ?? set.defaultRuntimeMode ?? 'full-access' };
}

const runtime = (home) => JSON.parse(readFileSync(join(home, 'userdata', 'server-runtime.json'), 'utf8'));

// What is waiting, in full, and the user's Allow once or Deny. This speaks the same language as
// T3 Code's own apps. It is not a published one, so an update can break it; then only the approve
// screen goes away and T3 Code itself still works.
// "Always" is only offered when T3 Code offers it for this very request, and it says how long always is.
// When T3 Code sends no choices it means its standard ones, as its own app does (read in 0.1.16, ran with Codex).
const STANDARD = [{ decision: 'decline' }, { decision: 'acceptForSession' }, { decision: 'accept' }];
export function allowed(options = STANDARD) {
  const has = (d) => options.some((o) => o.decision === d);
  return { canAllow: has('accept'), always: !has('accept') ? null : has('acceptAlways') ? 'acceptAlways' : has('acceptForSession') ? 'acceptForSession' : null };
}
export function t3Desk({ home, pass, waitMs = 8000 }) {
  const base = () => `http://127.0.0.1:${Number(runtime(home).port)}`;
  const get = async (path, method = 'GET') => {
    const r = await fetch(base() + path, { method, signal: AbortSignal.timeout(waitMs), headers: { Authorization: `Bearer ${pass()}`, 'x-t3-orchestration-protocol': '2' } });
    if (!r.ok) throw new Refuse(502, r.status === 401 || r.status === 403 ? 'The T3 Code pass has run out. Make a new one.' : 'T3 Code did not answer. Check that it is open.');
    return r.json();
  };
  // One question over the line T3 Code's own apps use.
  async function ask(tag, payload) {
    const { ticket } = await get('/api/auth/websocket-ticket', 'POST');
    const exit = await new Promise((resolve, reject) => {
      const ws = new WebSocket(`${base().replace('http', 'ws')}/ws?${new URLSearchParams({ orchestrationProtocol: 2, wsTicket: ticket })}`);
      const lost = () => { clearTimeout(timer); ws.close(); reject(new Refuse(502, 'T3 Code did not confirm it. Check there.')); };
      const timer = setTimeout(lost, waitMs);
      ws.onerror = lost;
      ws.onopen = () => ws.send(JSON.stringify({ _tag: 'Request', id: '1', tag, headers: [], payload }));
      ws.onmessage = (m) => { let x; try { x = JSON.parse(m.data); } catch { return; } if (x._tag === 'Defect') lost(); if (x._tag === 'Exit' && x.requestId === '1') { clearTimeout(timer); ws.close(); resolve(x.exit); } };
    });
    if (exit._tag !== 'Success') { console.error('T3 Code refused', tag, payload.type ?? '', JSON.stringify(exit).slice(0, 300)); throw new Refuse(409, 'T3 Code did not accept that. It may be closed already.'); }
    return exit.value;
  }
  const command = (payload) => ask('orchestration.dispatchCommand', { commandId: `command:g2-hub:${randomUUID()}`, ...payload });
  return {
    ready: () => !!pass(),
    async requests(id) {
      const { projection: p } = await get(`/api/orchestration/threads/${encodeURIComponent(id)}`);
      return p.runtimeRequests.filter((q) => q.status === 'pending').map((q) => {
        const about = p.turnItems.findLast((x) => x.requestId === q.id);
        if (q.kind === 'user_input') return { id: q.id, question: (about?.questions ?? []).map((x) => `${x.question}${x.options?.length ? ` (${x.options.map((o) => o.label).join(' / ')})` : ''}`).join('\n') };
        const file = q.kind === 'file-change' || q.kind === 'file-read', what = String(about?.prompt ?? '').trim();
        return { id: q.id, tool: { command: 'Run', 'file-change': 'Change file', 'file-read': 'Read file' }[q.kind] ?? about?.title ?? 'Action',
          detail: what ? `${what}${q.kind === 'file-change' ? '\nT3 Code does not send the new text here.' : ''}${(about.options ?? []).filter((o) => o.warning).map((o) => `\nWarning, ${o.label}: ${o.warning}`).join('')}` : 'T3 Code did not say what this is. Look there before allowing it.',
          ...allowed(!!what && (file || q.kind === 'command' || q.kind === 'permission') ? about.options : []) };
      });
    },
    answer: (id, requestId, decision) => command({ type: 'runtime-request.respond', threadId: id, requestId, decision }),
    // The AIs, models and efforts T3 Code itself offers right now.
    async ais() {
      const { providers = [], settings = {} } = await ask('server.getConfig', {});
      return offers(providers, settings.favorites);
    },
    async start({ project, ai, model, effort, text, mode }) {
      const threadId = `thread:${randomUUID()}`, modelSelection = { instanceId: ai, model, ...(effort && { options: [effort] }) };
      await command({ type: 'thread.create', createdBy: 'user', creationSource: 'mobile', threadId, projectId: project, title: text.replace(/\s+/g, ' ').slice(0, 60), modelSelection, runtimeMode: mode, interactionMode: 'default', branch: null, worktreePath: null });
      await command({ type: 'message.dispatch', createdBy: 'user', creationSource: 'mobile', threadId, messageId: `message:${randomUUID()}`, text, attachments: [], modelSelection, dispatchMode: { type: 'start_immediately' } });
      return threadId;
    },
  };
}

export function t3Running(home) {
  try { process.kill(runtime(home).pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}

export function createT3({
  home = join(homedir(), '.t3'), pass = () => '', run = t3Program({ home }), desk = t3Desk({ home, pass }), projects = () => t3Projects(home), kept = () => t3Kept(home), running = () => t3Running(home),
  busyMs = 2500, quietMs = 15_000, lostMs = 60_000,
} = {}) {
  const known = new Map(); // only sessions T3 Code listed can be opened
  let open = null, sending = false, offered = null;
  const blank = { status: 'idle', asked: '', reply: '', error: '', waiting: '', approval: null };
  const how = () => (running() ? '' : 'Open T3 Code on this computer first.');
  const needed = () => { if (how()) throw new Refuse(503, how()); };
  const listed = (id) => { if (!known.has(id)) throw new Refuse(404, 'Pick a session from the list first.'); return known.get(id); };
  const show = (id) => run(['thread', 'show', '--messages', '12', '--json', id]);
  // With the pass, also learn exactly what is waiting. Without it, only that something is.
  async function look(id) {
    const x = await show(id);
    if (!x.thread.pendingRequestCount || !desk.ready()) return x;
    try { return { ...x, requests: await desk.requests(id) }; } catch (e) { return { ...x, trouble: e.message }; }
  }

  function read(s, { thread, messages, requests = [], trouble }) {
    s.mode = thread.runtimeMode;
    s.title = thread.title;
    // Right after sending, T3 Code can still report the turn before. Never show that as the new answer.
    if (s.sent && (thread.latestRunId === s.sent.run || messages.some((m) => m.runId === s.sent.run || (s.sent.first && m.role === 'user')) || Date.now() - s.sent.at > lostMs)) s.sent = null;
    if (s.sent) return;
    const turn = messages.filter((m) => m.runId === thread.latestRunId);
    const action = requests.find((q) => !q.question), asking = !action && requests.find((q) => q.question);
    const waiting = thread.pendingRequestCount > 0 && !action && !asking;
    const busy = waiting || !!thread.activeRunId || /running|starting|queued|pending|waiting/.test(thread.status);
    const error = busy ? '' : /fail|error/.test(thread.status) ? 'It stopped with a problem. Look in T3 Code.' : /cancel|interrupt|stop/.test(thread.status) ? 'It was stopped.' : '';
    s.view = {
      status: action ? 'awaiting' : asking ? 'done' : busy ? 'busy' : messages.length ? 'done' : 'idle', error, waiting: waiting ? trouble || NEEDS_YOU : '',
      approval: action ? { requestId: action.id, tool: action.tool, detail: action.detail, folder: s.folder, canAllow: action.canAllow, always: action.always ?? null, secondsLeft: null } : null,
      asked: (turn.findLast((m) => m.role === 'user') ?? messages.findLast((m) => m.role === 'user'))?.text.slice(0, 2000) ?? '',
      reply: [...turn.filter((m) => m.role === 'assistant').map((m) => m.text), ...(asking ? [`Question: ${asking.question}`] : [])].join('\n\n').slice(-MAX_REPLY),
    };
  }
  // One look at a time. A look that began before a send must not overwrite what the send set.
  async function refresh(s) {
    if (s.looking) return s.looking;
    const turn = s.turn;
    s.looking = look(s.id).then((x) => { s.lost = ''; if (turn === s.turn) read(s, x); }).finally(() => { s.looking = null; s.at = Date.now(); });
    return s.looking;
  }

  return {
    // Asked about once a second while the glasses app is open, so it answers from memory.
    state() {
      const why = how(), s = open;
      if (s && !why && !s.looking && Date.now() - s.at > (['busy', 'awaiting'].includes(s.view.status) ? busyMs : quietMs)) refresh(s).catch((e) => { s.lost = e.message; });
      const v = s?.view ?? blank;
      return { id: 't3', name: 'T3 Code', chat: false, sessions: true, ready: !why, how: why, tool: '', ...v, error: s?.lost || v.error, session: s?.id ?? '', title: s?.title ?? '', mode: s?.mode ?? '' };
    },
    async sessions() {
      needed();
      const all = await projects(), found = [];
      let failed = null;
      const left = [...all];
      await Promise.all([1, 2, 3].map(async () => {
        for (let p; (p = left.shift());) try { for (const t of await run(['thread', 'list', '--project', p.id, '--json'])) found.push({ ...t, folder: p.title }); } catch (e) { failed = e; }
      }));
      if (failed && !found.length) throw failed;
      const newest = found.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))).slice(0, 20)
        .map((t) => ({ id: t.threadId, title: String(t.title || 'Untitled').replace(/\s+/g, ' ').trim().slice(0, 200), folder: t.folder, when: t.updatedAt, waiting: !!t.waitingForInput, mine: true }));
      for (const x of newest) known.set(x.id, x);
      return newest;
    },
    async history(id) {
      needed(); listed(id);
      return (await show(id)).messages.slice(-6).map((m) => ({ role: m.role, text: m.text.slice(0, 3000) }));
    },
    async open(id) {
      needed();
      const s = { id, title: listed(id).title, folder: listed(id).folder, mode: '', view: blank, sent: null, looking: null, lost: '', at: 0, turn: 0 };
      await refresh(s);
      open = s;
    },
    // What a new chat can be started with.
    async choices() {
      needed();
      const folders = await projects(), own = !desk.ready() && kept(), all = folders.map((p) => ({ id: p.id, name: p.title }));
      if (!own) { offered = { projects: all, ais: await desk.ais() }; return offered; }
      const ok = all.filter((p) => HOW.some((h) => h.id === own.modeIn(p.id)));
      if (all.length && !ok.length) throw new Refuse(409, 'In T3 Code on this computer, open Settings and set new chats to Auto. Now they would start with full access, without asking.');
      const mode = ok.length ? own.modeIn(ok[0].id) : 'auto';
      offered = { projects: ok.filter((p) => own.modeIn(p.id) === mode), ais: own.ais.map((a) => ({ ...a, modes: a.modes.filter((m) => m.id === mode) })).filter((a) => a.modes.length) };
      return offered;
    },
    // Only what was offered can be started. Auto unless you chose otherwise: it asks when it is unsure.
    async start({ project, ai, model, effort, mode, text }) {
      needed();
      if (sending) throw new Refuse(409, 'Your last message is still being sent.');
      const folder = offered?.projects.find((p) => p.id === project), who = offered?.ais.find((a) => a.id === ai), m = who?.models.find((x) => x.id === model), way = mode ? who?.modes.find((x) => x.id === mode)?.id : who?.modes?.[0]?.id;
      const level = effort && m?.effort?.list.find((e) => e.id === effort);
      if (!folder || !m || !way || (effort && !level)) throw new Refuse(400, 'Pick the folder and the AI again.');
      sending = true;
      try {
        const pick = level && { id: m.effort.id, value: level.id };
        let id;
        if (desk.ready()) id = await desk.start({ project, ai, model, text, mode: way, ...(pick && { effort: pick }) });
        else {
          // Looked at again right now: it may have been changed in T3 Code since the page opened.
          if (kept().modeIn(project) !== way) throw new Refuse(409, 'T3 Code was changed. Open New chat again.');
          id = (await run(['thread', 'start', '--provider', ai, '--model', model, ...(pick ? ['--option', `${pick.id}=${pick.value}`] : []), '--json', project, '-'], text)).threadId;
        }
        const title = text.replace(/\s+/g, ' ').slice(0, 60);
        known.set(id, { id, title, folder: folder.name });
        open = { id, title, folder: folder.name, mode: way, view: { ...blank, status: 'busy', asked: text }, sent: { first: true, at: Date.now() }, looking: null, lost: '', at: Date.now(), turn: 0 };
        return id;
      } finally { sending = false; }
    },
    async send(id, text) {
      needed();
      const s = open;
      if (!s || s.id !== id) throw new Refuse(409, 'Another session is open now. Pick yours again.');
      if (sending) throw new Refuse(409, 'Your last message is still being sent.');
      sending = true;
      try {
        // Look again right now: a "yes" must never reach a session that is waiting for an approval.
        await s.looking?.catch(() => {});
        await refresh(s);
        if (s.view.approval) throw new Refuse(409, 'It needs your OK first. Tap to look.');
        if (s.view.waiting) throw new Refuse(409, NEEDS_YOU);
        if (s.sent || s.view.status === 'busy') throw new Refuse(409, 'It is still working. Wait for it to finish.');
        const { runId } = await run(['thread', 'send', '--json', id, '-'], text);
        s.turn++;
        // Answering a question carries on the same turn, so then there is no new one to wait for.
        s.sent = runId ? { run: runId, at: Date.now() } : null;
        s.at = Date.now();
        s.view = { ...blank, status: 'busy', asked: text };
      } finally { sending = false; }
    },
    async answer(requestId, choice) {
      needed();
      const s = open;
      if (!['allow', 'always', 'deny'].includes(choice)) throw new Refuse(400, 'Choose allow or deny.');
      if (!s?.view.approval || s.view.approval.requestId !== requestId) throw new Refuse(409, 'That request is closed or was already answered.');
      const { canAllow, always } = s.view.approval;
      if ((choice === 'allow' && !canAllow) || (choice === 'always' && !always)) throw new Refuse(400, 'Answer this one in T3 Code.');
      const was = s.view;
      s.turn++;
      s.view = { ...was, status: 'busy', approval: null };
      try { await desk.answer(s.id, requestId, { allow: 'accept', always, deny: 'decline' }[choice]); } finally { s.at = 0; }
    },
  };
}
