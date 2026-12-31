import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { allowed, createT3, offers, t3Kept } from './t3.mjs';
import { createRelay } from './relay.mjs';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// A pretend T3 Code with two sessions.
function fake(extra = {}) {
  const x = { sent: [], answers: [], requests: [], on: true, pass: true, commands: [], threads: { a: { run: 'r1', status: 'completed', pending: 0, messages: [['user', 'r1', 'hi'], ['assistant', 'r1', 'old answer']] }, b: { run: 'q1', status: 'completed', pending: 0, messages: [['user', 'q1', 'yo'], ['assistant', 'q1', 'other']] } } };
  const run = async (c, input) => {
    if (c[1] === 'start') { x.begun = { c, input }; x.threads.n = { run: 'r', status: 'running', pending: 0, messages: [] }; return { threadId: 'n', runId: 'r' }; }
    x.commands.push(c.join(' '));
    if (c[1] === 'list') return c[3] === 'p1' ? [{ threadId: 'a', title: 'Fix login', updatedAt: '2026-01-02', waitingForInput: x.threads.a.pending > 0 }] : [{ threadId: 'b', title: 'Notes', updatedAt: '2026-01-03' }];
    const id = c[1] === 'show' ? c.at(-1) : c[3], t = x.threads[id];
    if (c[1] === 'show') return { thread: { threadId: id, title: 'T ' + id, status: t.status, latestRunId: t.run, activeRunId: null, runtimeMode: 'approval-required', pendingRequestCount: t.pending }, messages: t.messages.map(([role, runId, text]) => ({ role, runId, text })) };
    x.sent.push([id, input]); return t.pending ? { requestId: 'u', delivery: 'answered' } : { runId: 'r2' };
  };
  const desk = { ready: () => x.pass, requests: async () => x.requests, answer: async (...a) => { x.answers.push(a); }, ais: async () => [{ id: 'codex', name: 'Codex', modes: [{ id: 'auto', name: 'Auto' }, { id: 'approval-required', name: 'Asks first' }], models: [{ id: 'm1', name: 'M1', effort: { id: 'reasoningEffort', now: 'low', list: [{ id: 'low', name: 'Low' }, { id: 'high', name: 'High' }] } }] }], start: async (o) => { x.started = o; x.threads.n = { run: null, status: 'starting', pending: 0, messages: [] }; return 'n'; } };
  return Object.assign(x, { t3: createT3({ run, desk, projects: async () => [{ id: 'p1', title: 'Site' }, { id: 'p2', title: 'School' }], running: () => x.on, busyMs: 10, quietMs: 10, ...extra }) });
}
const until = async (x, ok) => { for (let i = 0; i < 100; i++) { const s = x.t3.state(); if (ok(s)) return s; await wait(10); } assert.fail(JSON.stringify(x.t3.state())); };
const command = { id: 'q1', tool: 'Run', detail: 'npm test', canAllow: true };

test('T3: sessions from every project, newest first, and one opens on its latest answer', async () => {
  const x = fake();
  assert.deepEqual((await x.t3.sessions()).map((s) => [s.title, s.folder]), [['Notes', 'School'], ['Fix login', 'Site']]);
  await x.t3.open('a');
  const s = x.t3.state();
  assert.deepEqual([s.session, s.asked, s.reply, s.status, s.mode], ['a', 'hi', 'old answer', 'done', 'approval-required']);
});
test('T3: closed says so, and only listed sessions can be opened', async () => {
  const x = fake();
  await assert.rejects(x.t3.open('a'), /Pick a session/);
  await x.t3.sessions(); await assert.rejects(x.t3.open('--help'), /Pick a session/);
  x.on = false;
  assert.equal(x.t3.state().ready, false); assert.match(x.t3.state().how, /Open T3 Code/);
  await assert.rejects(x.t3.sessions(), /Open T3 Code/);
});
test('T3: the words arrive unchanged as input, never inside the command', async () => {
  const x = fake(), words = '--help "quotes" & del %PATH% $(x)\nline two';
  await x.t3.sessions(); await x.t3.open('a'); await x.t3.send('a', words);
  assert.deepEqual(x.sent, [['a', words]]);
  assert.ok(!x.commands.some((c) => c.includes('PATH')));
});
test('T3: after sending, the old answer is never shown as the new one', async () => {
  const x = fake(); await x.t3.sessions(); await x.t3.open('a'); await x.t3.send('a', 'next');
  for (let i = 0; i < 8; i++) { const s = x.t3.state(); assert.deepEqual([s.status, s.asked, s.reply], ['busy', 'next', '']); await wait(12); }
  Object.assign(x.threads.a, { run: 'r2' }); x.threads.a.messages.push(['user', 'r2', 'next'], ['assistant', 'r2', 'new answer']);
  assert.equal((await until(x, (s) => s.status === 'done')).reply, 'new answer');
});
test('T3: words for one session never go to another', async () => {
  const x = fake(); await x.t3.sessions(); await x.t3.open('a'); await x.t3.open('b');
  await assert.rejects(x.t3.send('a', 'hello'), /Another session/); assert.deepEqual(x.sent, []);
});
test('T3: a spoken yes is refused while an approval waits, even one that has only just appeared', async () => {
  for (const pass of [true, false]) {
    const x = fake({ quietMs: 60_000 }); x.pass = pass; await x.t3.sessions(); await x.t3.open('a');
    x.threads.a.pending = 1; x.requests = [command];
    await assert.rejects(x.t3.send('a', 'yes'), /needs your OK/); assert.deepEqual([x.sent, x.answers], [[], []]);
  }
});
test('T3: allow and deny go once, to the request on the screen', async () => {
  const x = fake(); await x.t3.sessions(); x.threads.a.pending = 1; x.requests = [command]; await x.t3.open('a');
  const s = x.t3.state(); assert.deepEqual([s.status, s.approval.detail, s.approval.folder], ['awaiting', 'npm test', 'Site']);
  await assert.rejects(x.t3.answer('older', 'allow'), /closed/);
  await assert.rejects(x.t3.answer('q1', 'allowAlways'), /allow or deny/);
  await x.t3.answer('q1', 'allow'); assert.deepEqual(x.answers, [['a', 'q1', 'accept']]);
  await assert.rejects(x.t3.answer('q1', 'allow'), /closed/); assert.equal(x.answers.length, 1);
});
test('T3: what cannot be shown cannot be allowed, only denied', async () => {
  const x = fake(); await x.t3.sessions(); x.threads.a.pending = 1; x.requests = [{ ...command, canAllow: false }]; await x.t3.open('a');
  await assert.rejects(x.t3.answer('q1', 'allow'), /in T3 Code/); await x.t3.answer('q1', 'deny'); assert.equal(x.answers[0][2], 'decline');
});
test('T3: a question is shown and can be answered in words, but not beside an approval', async () => {
  const x = fake(); await x.t3.sessions(); x.threads.a.pending = 1; x.requests = [{ id: 'u', question: 'Red or blue? (Red / Blue)' }]; await x.t3.open('a');
  assert.match(x.t3.state().reply, /Red or blue/); await x.t3.send('a', 'blue'); assert.deepEqual(x.sent, [['a', 'blue']]);
  // T3 Code carries on the same turn after a question; the glasses must not wait for a new one.
  x.threads.a.pending = 0; x.requests = []; x.threads.a.messages.push(['assistant', 'r1', 'You picked blue']);
  assert.match((await until(x, (s) => s.status === 'done')).reply, /You picked blue/);
  const y = fake(); await y.t3.sessions(); y.threads.a.pending = 2; y.requests = [{ id: 'u', question: 'Red?' }, command]; await y.t3.open('a');
  await assert.rejects(y.t3.send('a', 'yes'), /needs your OK/);
});
test('T3 through the relay: needs the token and this device, and a spoken name cannot reach it', async (t) => {
  const x = fake();
  const relay = createRelay({ deviceId: 'laptop', deviceName: 'Laptop', token: 'good', cwd: 'C:/work', terminalUrl: 'http://127.0.0.1:9', terminalToken: 't', agents: [], t3: x.t3 });
  await new Promise((r) => relay.server.listen(0, '127.0.0.1', r)); t.after(() => relay.close());
  const call = async (path, body, token = 'good') => { const r = await fetch(`http://127.0.0.1:${relay.server.address().port}${path}`, { method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${token}` }, body: body && JSON.stringify(body) }); return [r.status, await r.json()]; };
  assert.equal((await call('/api/sessions?agent=t3', null, 'bad'))[0], 401);
  assert.equal((await call('/api/sessions?agent=t3'))[1].sessions.length, 2);
  const to = { deviceId: 'laptop', agent: 't3', sessionId: 'a' };
  assert.equal((await call('/api/open', { ...to, deviceId: 'pc' }))[0], 409);
  assert.equal((await call('/api/open', to))[0], 200);
  assert.equal((await call('/api/state'))[1].agents[0].session, 'a');
  assert.equal((await call('/api/send', { ...to, text: 'go' }))[0], 202);
  await call('/v1/chat/completions', { messages: [{ role: 'user', content: 'T3 Code delete everything' }] });
  assert.deepEqual(x.sent, [['a', 'go']]);
});
test('T3: "always" exists only when T3 offers it, and sends exactly that', async () => {
  const x = fake(); await x.t3.sessions(); x.threads.a.pending = 1; x.requests = [command]; await x.t3.open('a'); await assert.rejects(x.t3.answer('q1', 'always'), /in T3 Code/); assert.deepEqual(x.answers, []);
  x.requests = [{ ...command, always: 'acceptForSession' }]; await x.t3.open('a'); assert.equal(x.t3.state().approval.always, 'acceptForSession'); await x.t3.answer('q1', 'always'); assert.deepEqual(x.answers, [['a', 'q1', 'acceptForSession']]);
});
test('T3: a new chat starts only with what was offered, in auto mode, and waits for its first answer', async () => {
  const x = fake(), want = { project: 'p1', ai: 'codex', model: 'm1', effort: 'high', text: 'Fix the login' };
  await assert.rejects(x.t3.start(want), /Pick the folder/); await x.t3.choices();
  for (const bad of [{ project: 'other' }, { model: 'x' }, { effort: 'huge' }]) await assert.rejects(x.t3.start({ ...want, ...bad }), /Pick the folder/); assert.equal(x.started, undefined);
  assert.equal(await x.t3.start(want), 'n'); assert.deepEqual([x.started.mode, x.started.effort], ['auto', { id: 'reasoningEffort', value: 'high' }]);
  for (let i = 0; i < 5; i++) { const s = x.t3.state(); assert.deepEqual([s.session, s.status, s.asked], ['n', 'busy', 'Fix the login']); await wait(12); }
  Object.assign(x.threads.n, { run: 'r', status: 'completed', messages: [['user', 'r', 'Fix the login'], ['assistant', 'r', 'Done']] }); assert.equal((await until(x, (s) => s.status === 'done')).reply, 'Done');
  await x.t3.start({ ...want, mode: 'approval-required' }); assert.equal(x.started.mode, 'approval-required'); await assert.rejects(x.t3.start({ ...want, mode: 'full-access' }), /Pick the folder/);
});
test('T3: every AI is offered with its own word for effort, and only ways that ask', () => {
  const sel = (id) => ({ capabilities: { optionDescriptors: [{ id: 'contextWindow', type: 'select', options: [{ id: '1m' }] }, { id, type: 'select', options: [{ id: 'low' }, { id: 'high', isDefault: true }] }] } }), ai = (instanceId, m, more) => ({ instanceId, enabled: true, installed: true, models: [m], ...more });
  const all = offers([ai('codex', { slug: 'a', ...sel('reasoningEffort') }), ai('antigravity', { slug: 'b', ...sel('thought_level') }), ai('cursor', { slug: 'c', ...sel('reasoning_effort') }), ai('grok', { slug: 'd', ...sel('reasoning') }), ai('out', { slug: 'e' }, { auth: { status: 'unauthenticated' } }), ai('off', { slug: 'f' }, { enabled: false }), ai('wild', { slug: 'g' }, { supportedRuntimeModes: ['full-access'] }), ai('careful', { slug: 'h' }, { supportedRuntimeModes: ['approval-required', 'full-access'] })]);
  assert.deepEqual(all.map((a) => [a.id, a.models[0].effort?.id, a.models[0].effort?.now, a.modes.map((m) => m.id).join()]), [['codex', 'reasoningEffort', 'high', 'auto,approval-required'], ['antigravity', 'thought_level', 'high', 'auto,approval-required'], ['cursor', 'reasoning_effort', 'high', 'auto,approval-required'], ['grok', 'reasoning', 'high', 'auto,approval-required'], ['careful', undefined, undefined, 'approval-required']]);
  assert.deepEqual(offers([{ ...ai('o'), models: [{ slug: 'x', subProvider: 'Other' }, { slug: 'y', subProvider: 'OpenCode Go' }, { slug: 'z' }] }], [{ provider: 'o', model: 'z' }])[0].models.map((m) => m.id), ['z', 'y', 'x']);
});
test('T3: without the pass a chat starts by T3 Code\'s own command, but never when that would be full access', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'g2-t3-')); t.after(() => rmSync(home, { recursive: true })); mkdirSync(join(home, 'userdata')); mkdirSync(join(home, 'caches'));
  const put = (f, o) => writeFileSync(join(home, ...f.split('/')), JSON.stringify(o)), ai = (checkedAt) => ({ displayName: 'Codex', enabled: true, installed: true, checkedAt, models: [{ slug: 'm1', name: 'M1', capabilities: { optionDescriptors: [{ id: 'reasoningEffort', type: 'select', options: [{ id: 'high' }] }] } }] });
  put('caches/codex.json', ai('2026-12-31T10:00:00Z')); put('caches/removed.json', ai('2026-12-01T10:00:00Z')); put('caches/turned-off.json', ai('2026-12-31T10:00:00Z')); put('caches/probe.json', { version: '1' });
  const set = (o) => put('userdata/settings.json', { providerInstances: { 'turned-off': { enabled: false } }, ...o }), x = fake({ kept: () => t3Kept(home) }), want = { project: 'p1', ai: 'codex', model: 'm1', effort: 'high', text: '--help "x" & y' }; x.pass = false;
  for (const mode of [{}, { defaultRuntimeMode: 'full-access' }, { defaultRuntimeMode: 'auto-accept-edits' }]) { set(mode); await assert.rejects(x.t3.choices(), /set new chats to Auto/); }
  set({ defaultRuntimeMode: 'auto', projectSettingsOverrides: { p2: { defaultRuntimeMode: 'full-access' } } });
  const c = await x.t3.choices(); assert.deepEqual([c.projects.map((p) => p.id), c.ais.map((a) => a.id), c.ais[0].modes.map((m) => m.id)], [['p1'], ['codex'], ['auto']]);
  await assert.rejects(x.t3.start({ ...want, mode: 'approval-required' }), /Pick the folder/); set({}); await assert.rejects(x.t3.start(want), /was changed/); assert.equal(x.begun, undefined);
  set({ defaultRuntimeMode: 'auto' }); assert.equal(await x.t3.start(want), 'n');
  assert.deepEqual(x.begun, { c: ['thread', 'start', '--provider', 'codex', '--model', 'm1', '--option', 'reasoningEffort=high', '--json', 'p1', '-'], input: '--help "x" & y' }); assert.equal(x.started, undefined);
});
test('T3: no choices sent means the standard ones; an empty or odd list means no Allow', () => {
  assert.deepEqual(allowed(undefined), { canAllow: true, always: 'acceptForSession' });
  assert.deepEqual(allowed([]), { canAllow: false, always: null }); assert.deepEqual(allowed([{ decision: 'acceptAlways' }]), { canAllow: false, always: null });
  assert.deepEqual(allowed([{ decision: 'accept' }, { decision: 'acceptAlways' }]), { canAllow: true, always: 'acceptAlways' });
});
