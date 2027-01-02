import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { gzipSync } from 'node:zlib';
import { createRelay } from './relay.mjs';

// A stand-in for Terminal Mode that follows its documented message format.
async function fakeTerminal() {
  const sessions = new Map(), log = [], streams = new Set();
  let n = 0;
  const push = (sid, m) => {
    const s = sessions.get(sid); const id = s.msgs.length + 1;
    s.msgs.push(m);
    for (const r of streams) if (r.sid === sid) r.res.write(`id: ${id}\ndata: ${JSON.stringify(m)}\n\n`);
  };
  const server = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x'); let raw = ''; for await (const c of req) raw += c;
    const body = raw ? JSON.parse(raw) : {}; log.push({ path: u.pathname, body, auth: req.headers.authorization });
    const send = (c, o) => { res.writeHead(c, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (u.pathname === '/api/providers') return send(200, { providers: [{ id: 'codex' }, { id: 'claude' }] });
    if (u.pathname === '/api/prompt') {
      let sid = body.sessionId;
      if (sid && !sessions.has(sid)) return send(404, { error: 'not found' });
      if (!sid) { sid = `s${++n}`; sessions.set(sid, { msgs: [], state: 'idle' }); }
      sessions.get(sid).state = 'busy';
      push(sid, { type: 'user_prompt', text: body.text });
      return send(202, { ok: true, sessionId: sid });
    }
    if (u.pathname === '/api/events') {
      const sid = u.searchParams.get('sessionId');
      res.writeHead(200, { 'Content-Type': 'text/event-stream' }); res.write(':ok\n\n');
      sessions.get(sid)?.msgs.forEach((m, i) => res.write(`id: ${i + 1}\ndata: ${JSON.stringify(m)}\n\n`));
      const r = { sid, res }; streams.add(r); req.on('close', () => streams.delete(r)); return;
    }
    if (u.pathname === '/api/sessions') return send(200, { sessions: [
      { id: 'mine', title: 'From\nthe glasses', cwd: 'c:\\Work\\codex', timestamp: '2026-12-24T10:00:00Z' },
      { id: 'other', title: 'Desktop work', cwd: 'C:\\Work\\codex-secret', timestamp: '2026-12-24T09:00:00Z' }] });
    if (u.pathname.endsWith('/history')) return send(200, { history: [{ role: 'user', text: 'q' }, { role: 'assistant', text: 'a' }] });
    if (u.pathname === '/api/status') return send(200, { state: sessions.get(u.searchParams.get('sessionId'))?.state ?? 'idle' });
    if (u.pathname === '/api/permission-response') return send(200, { ok: true });
    send(404, {});
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${server.address().port}`, push, sessions, log,
    drop: () => { for (const r of streams) r.res.destroy(); },
    close: () => { server.closeAllConnections(); server.close(); } };
}
const agents = [{ id: 'codex', name: 'Codex', provider: 'codex' }, { id: 'claude', name: 'Claude', provider: 'claude' }, { id: 'dot', name: 'Dot', how: 'Slack first' }];
async function setup(t, extra = {}) {
  const term = await fakeTerminal();
  const saved = extra.saved ?? {};
  const relay = createRelay({ deviceId: 'laptop', deviceName: 'Laptop', token: 'good', cwd: 'C:/work', terminalUrl: term.url, terminalToken: 'tt', agents,
    loadSessions: () => ({ ...saved }), saveSessions: (s) => Object.assign(saved, s), quietMs: 150, retryMs: 20, ...extra });
  await new Promise((r) => relay.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${relay.server.address().port}`;
  t.after(() => { relay.close(); term.close(); });
  const call = async (path, body, token = 'good') => {
    const r = await fetch(base + path, { method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
    return { status: r.status, json: await r.json().catch(() => null) };
  };
  const agent = async (id) => (await call('/api/state')).json.agents.find((a) => a.id === id);
  const until = async (id, ok) => { for (let i = 0; i < 100; i++) { const a = await agent(id); if (ok(a)) return a; await new Promise((r) => setTimeout(r, 20)); } assert.fail(`never happened: ${JSON.stringify(await agent(id))}`); };
  return { term, call, agent, until, base, saved };
}
const ask = (call, agent, text, deviceId = 'laptop') => call('/api/send', { deviceId, agent, text });
const perm = (id, extra = {}) => ({ type: 'permission_request', requestId: id, toolName: 'Shell', detail: 'npm test', options: [{ key: 'allow' }, { key: 'allowAlways' }, { key: 'deny' }], ...extra });

test('wrong or missing token is refused, preflight is allowed', async (t) => {
  const { call, base } = await setup(t);
  assert.equal((await call('/api/state', null, 'bad')).status, 401);
  assert.equal((await fetch(base + '/api/state')).status, 401);
  const o = await fetch(base + '/api/state', { method: 'OPTIONS' });
  assert.equal(o.status, 204); assert.match(o.headers.get('access-control-allow-headers'), /authorization/i);
});
test('answers arrive, and the folder is chosen by the server', async (t) => {
  const { term, call, until } = await setup(t);
  assert.equal((await call('/api/send', { deviceId: 'laptop', agent: 'codex', text: 'hi', cwd: 'C:/Users' })).status, 202);
  assert.equal(term.log.find((l) => l.path === '/api/prompt').body.cwd, 'C:/work');
  term.push('s1', { type: 'text_delta', text: 'hel' }); term.push('s1', { type: 'text_delta', text: 'lo' });
  term.push('s1', { type: 'result', success: true, text: 'hello' });
  assert.equal((await until('codex', (a) => a.status === 'done')).reply, 'hello');
});
test('a follow-up uses the same chat and never shows the old answer as new', async (t) => {
  const { term, call, until, agent } = await setup(t);
  await ask(call, 'codex', 'one'); term.push('s1', { type: 'result', success: true, text: 'OLD' });
  await until('codex', (a) => a.reply === 'OLD');
  await ask(call, 'codex', 'two');
  assert.equal(term.log.filter((l) => l.path === '/api/prompt')[1].body.sessionId, 's1');
  const b = await until('codex', (a) => a.asked === 'two'); assert.equal(b.status, 'busy'); assert.equal(b.reply, '');
  term.drop(); await new Promise((r) => setTimeout(r, 100));
  const c = await agent('codex'); assert.equal(c.reply, ''); assert.equal(c.status, 'busy');
  term.push('s1', { type: 'result', success: true, text: 'NEW' });
  assert.equal((await until('codex', (a) => a.status === 'done')).reply, 'NEW');
});
test('each AI keeps its own chat', async (t) => {
  const { term, call, until } = await setup(t);
  await ask(call, 'codex', 'a'); await ask(call, 'claude', 'b');
  term.push('s2', { type: 'result', success: true, text: 'from claude' });
  assert.equal((await until('claude', (a) => a.status === 'done')).reply, 'from claude');
  assert.equal((await until('codex', () => true)).reply, '');
});
test('a chat is remembered after a restart', async (t) => {
  const saved = {}; const one = await setup(t, { saved });
  await ask(one.call, 'codex', 'a'); assert.equal(saved.codex, 's1');
  const two = await setup(t, { saved }); two.term.sessions.set('s1', { msgs: [], state: 'idle' });
  await ask(two.call, 'codex', 'b');
  assert.equal(two.term.log.find((l) => l.path === '/api/prompt').body.sessionId, 's1');
});
test('a message for another device is refused', async (t) => {
  const { term, call } = await setup(t);
  assert.equal((await ask(call, 'codex', 'x', 'desktop')).status, 409);
  assert.equal((await call('/api/answer', { deviceId: 'desktop', agent: 'codex', requestId: 'r', choice: 'allow' })).status, 409);
  assert.equal(term.log.filter((l) => l.path !== '/api/providers').length, 0);
});
test('AIs that are not set up say so', async (t) => {
  const { call, agent } = await setup(t);
  assert.equal((await agent('dot')).ready, false); assert.equal((await agent('dot')).how, 'Slack first');
  assert.equal((await ask(call, 'dot', 'x')).status, 409);
});
test('approve and deny send exactly the offered key, once', async (t) => {
  const { term, call, until } = await setup(t);
  await ask(call, 'codex', 'a'); term.push('s1', perm('r1'));
  const a = await until('codex', (x) => x.approval); assert.equal(a.status, 'awaiting');
  const id = a.approval.requestId; assert.deepEqual([a.approval.tool, a.approval.detail, a.approval.folder, a.approval.canAllow], ['Shell', 'npm test', 'C:/work', true]);
  assert.ok(a.approval.secondsLeft > 50 && a.approval.secondsLeft <= 60);
  const ans = (requestId, choice) => call('/api/answer', { deviceId: 'laptop', agent: 'codex', requestId, choice });
  assert.equal((await ans('old', 'allow')).status, 409);
  assert.equal((await ans(id, 'allowAlways')).status, 400);
  assert.equal((await ans(id, 'deny')).status, 200);
  assert.equal((await ans(id, 'allow')).status, 409);
  const sent = term.log.filter((l) => l.path === '/api/permission-response');
  assert.deepEqual(sent.map((l) => l.body.decision), ['deny']);
});
test('an approval disappears when it is closed elsewhere, and allow needs a plain allow key', async (t) => {
  const { term, call, until } = await setup(t);
  await ask(call, 'codex', 'a'); term.push('s1', perm('r1', { options: [{ key: 'option-1' }, { key: 'deny' }] }));
  assert.equal((await until('codex', (x) => x.approval)).approval.canAllow, false);
  assert.equal((await call('/api/answer', { deviceId: 'laptop', agent: 'codex', requestId: (await until('codex', (x) => x.approval)).approval.requestId, choice: 'allow' })).status, 400);
  term.push('s1', { type: 'permission_result', requestId: 'r1', decision: 'resolved' });
  await until('codex', (x) => !x.approval);
});
test('an expired approval cannot be approved', async (t) => {
  const { term, call, until } = await setup(t, { approvalMs: 80 });
  await ask(call, 'codex', 'a'); term.push('s1', perm('r1')); await until('codex', (x) => x.approval);
  await until('codex', (x) => !x.approval);
  assert.equal((await call('/api/answer', { deviceId: 'laptop', agent: 'codex', requestId: 'r1', choice: 'allow' })).status, 409);
});
test('a turn that ends without a result message still finishes', async (t) => {
  const { term, call, until } = await setup(t);
  await ask(call, 'codex', 'a'); term.push('s1', { type: 'text_delta', text: 'done it' }); term.sessions.get('s1').state = 'idle';
  assert.equal((await until('codex', (a) => a.status === 'done')).reply, 'done it');
});
test('Terminal Mode being off gives a clear message', async (t) => {
  const { call } = await setup(t, { terminalUrl: 'http://127.0.0.1:9' });
  const s = await call('/api/state'); assert.equal(s.status, 200); assert.equal(s.json.terminal, false);
  const r = await ask(call, 'codex', 'x'); assert.equal(r.status, 503); assert.match(r.json.error, /Terminal Mode/);
});
test('new chat starts fresh, bad input is refused', async (t) => {
  const { term, call } = await setup(t);
  await ask(call, 'codex', 'a'); assert.equal((await call('/api/new', { deviceId: 'laptop', agent: 'codex' })).status, 200);
  await ask(call, 'codex', 'b'); assert.equal(term.log.filter((l) => l.path === '/api/prompt')[1].body.sessionId, undefined);
  await call('/api/send', { deviceId: 'laptop', agent: 'codex', text: 'c', fresh: true }); assert.equal(term.log.filter((l) => l.path === '/api/prompt')[2].body.sessionId, undefined, 'a hard class question gets its own chat');
  assert.equal((await ask(call, 'codex', '  ')).status, 400); assert.equal((await ask(call, 'nobody', 'x')).status, 404);
});
test('a reused request number is a new request, and an old screen cannot answer it', async (t) => {
  const { term, call, until } = await setup(t);
  const answer = (requestId) => call('/api/answer', { deviceId: 'laptop', agent: 'codex', requestId, choice: 'deny' });
  await ask(call, 'codex', 'a'); term.push('s1', perm(0));
  const first = (await until('codex', (x) => x.approval)).approval.requestId;
  assert.equal((await answer(first)).status, 200);
  term.push('s1', { type: 'permission_result', requestId: 0, decision: 'denied' }); term.push('s1', { type: 'result', success: true, text: 'ok' });
  await ask(call, 'codex', 'b'); term.push('s1', perm(0, { detail: 'delete all' }));
  const second = (await until('codex', (x) => x.approval)).approval.requestId;
  assert.notEqual(second, first);
  assert.equal((await answer(first)).status, 409);
  assert.equal((await answer(second)).status, 200);
  assert.deepEqual(term.log.filter((l) => l.path === '/api/permission-response').map((l) => l.body.requestId), [0, 0]);
});
test('each AI works in its own folder, and approvals show that folder', async (t) => {
  const own = [{ id: 'codex', name: 'Codex', provider: 'codex', folder: 'codex' }, { id: 'claude', name: 'Claude', provider: 'claude', folder: 'claude' }];
  const { term, call, until } = await setup(t, { agents: own });
  await ask(call, 'codex', 'a'); await ask(call, 'claude', 'b');
  assert.deepEqual(term.log.filter((l) => l.path === '/api/prompt').map((l) => l.body.cwd), ['C:/work/codex', 'C:/work/claude']);
  term.push('s2', perm(0)); assert.equal((await until('claude', (x) => x.approval)).approval.folder, 'C:/work/claude');
});
test('sessions can all be read, but only ones from the glasses can be continued', async (t) => {
  const own = [{ id: 'codex', name: 'Codex', provider: 'codex', folder: 'codex' }, { id: 'dot', name: 'Dot' }];
  const { term, call } = await setup(t, { agents: own });
  const list = (await call('/api/sessions?agent=codex')).json.sessions;
  assert.deepEqual(list.map((x) => [x.id, x.title, x.folder, x.mine]), [['mine', 'From the glasses', 'codex', true], ['other', 'Desktop work', 'codex-secret', false]]);
  assert.deepEqual((await call('/api/history?agent=codex&id=other')).json.history, [{ role: 'user', text: 'q' }, { role: 'assistant', text: 'a' }]);
  assert.equal((await call('/api/sessions?agent=dot')).status, 409);
  assert.equal((await call('/api/sessions?agent=codex', null, 'bad')).status, 401);
  const open = (sessionId, deviceId = 'laptop') => call('/api/open', { deviceId, agent: 'codex', sessionId });
  assert.equal((await open('other')).status, 409);
  assert.equal((await open('missing')).status, 409);
  assert.equal((await open('mine', 'desktop')).status, 409);
  term.sessions.set('mine', { msgs: [], state: 'idle' });
  assert.equal((await open('mine')).status, 200);
  await ask(call, 'codex', 'more');
  assert.equal(term.log.find((l) => l.path === '/api/prompt').body.sessionId, 'mine');
});

const named = [{ id: 'codex', name: 'Codex', provider: 'codex', called: ['codex'] }, { id: 'claude', name: 'Claude', provider: 'claude', called: ['claude'], isDefault: true }, { id: 'dot', name: 'Alfred', how: 'Not connected yet.', called: ['alfred'] }];
const say = (call, text, extra = {}, token = 'good') => call('/v1/chat/completions', { model: 'openclaw', messages: [{ role: 'user', content: text }], ...extra }, token);
const words = (r) => r.json.choices[0].message.content;
const prompts = (term) => term.log.filter((l) => l.path === '/api/prompt').map((l) => [l.body.provider, l.body.text]);
const started = async (term, n) => { for (let i = 0; i < 100 && prompts(term).length < n; i++) await new Promise((r) => setTimeout(r, 10)); assert.equal(prompts(term).length, n); };
test('saying a name sends the words to that AI and returns its answer', async (t) => {
  const { term, call } = await setup(t, { agents: named });
  assert.equal((await say(call, 'Codex, hi', {}, 'bad')).status, 401);
  assert.equal((await call('/v1/models')).json.data[0].id, 'openclaw');
  const one = say(call, 'Hey Codex, two plus two?'); await started(term, 1);
  assert.deepEqual(prompts(term), [['codex', 'two plus two?']]);
  term.push('s1', { type: 'result', success: true, text: '**4**' });
  assert.equal(words(await one), 'Codex: 4');
});
test('no name means the default AI, then whoever was named last', async (t) => {
  const { term, call } = await setup(t, { agents: named });
  const a = say(call, 'hello'); await started(term, 1); term.push('s1', { type: 'result', success: true, text: 'A' });
  assert.equal(words(await a), 'Claude: A');
  const b = say(call, 'Codex, hello'); await started(term, 2); term.push('s2', { type: 'result', success: true, text: 'B' }); await b;
  const c = say(call, 'and again'); await started(term, 3); term.push('s2', { type: 'result', success: true, text: 'C' });
  assert.equal(words(await c), 'Codex: C');
  assert.deepEqual(prompts(term).map((p) => p[0]), ['claude', 'codex', 'codex']);
});
test('an AI that is not connected says so, sends nothing, and does not take over', async (t) => {
  const { term, call } = await setup(t, { agents: named });
  assert.equal(words(await say(call, 'Alfred, pay my rent')), 'Alfred: Not connected yet.');
  assert.deepEqual(prompts(term), []);
  const a = say(call, 'hello'); await started(term, 1); term.push('s1', { type: 'result', success: true, text: 'A' });
  assert.equal(words(await a), 'Claude: A');
});
test('a slow answer is collected later by saying the name', async (t) => {
  const { term, call, until } = await setup(t, { agents: named, answerMs: 80 });
  assert.match(words(await say(call, 'Codex, long job')), /^Codex: Still working\. Say "Codex"/);
  assert.match(words(await say(call, 'Codex')), /Still working/);
  term.push('s1', { type: 'result', success: true, text: 'finished' }); await until('codex', (a) => a.status === 'done');
  assert.equal(words(await say(call, 'Codex')), 'Codex: finished');
  assert.equal(prompts(term).length, 1);
});
test('a spoken yes never approves; it points to the approve screen', async (t) => {
  const { term, call } = await setup(t, { agents: named, answerMs: 500 });
  const a = say(call, 'Codex, run tests'); await started(term, 1); term.push('s1', perm('r1'));
  assert.match(words(await a), /^Codex wants to use Shell: npm test\. Open G2 Hub/);
  assert.match(words(await say(call, 'yes, approve')), /Open G2 Hub/);
  assert.equal(prompts(term).length, 1);
  assert.equal(term.log.filter((l) => l.path === '/api/permission-response').length, 0);
});
test('after a restart, an old answer is never given for a new question', async (t) => {
  const saved = { codex: 's1' };
  const { term, call } = await setup(t, { agents: named, saved, answerMs: 300 });
  term.sessions.set('s1', { state: 'idle', msgs: [{ type: 'user_prompt', text: 'old' }, { type: 'result', success: true, text: 'OLD' }] });
  assert.match(words(await say(call, 'Codex, new question')), /Still working/);
});
test('streamed replies and message parts work too', async (t) => {
  const { term, base } = await setup(t, { agents: named });
  const r = fetch(base + '/v1/chat/completions', { method: 'POST', headers: { Authorization: 'Bearer good' }, body: JSON.stringify({ stream: true, messages: [{ role: 'user', content: [{ type: 'text', text: 'Codex, hi' }] }] }) });
  await started(term, 1); term.push('s1', { type: 'result', success: true, text: 'yo' });
  const res = await r; assert.match(res.headers.get('content-type'), /event-stream/);
  const raw = await res.text(); assert.match(raw, /"content":"Codex: yo"/); assert.match(raw, /data: \[DONE\]\n\n$/);
});

test('live listening: raw sound reaches the engine, only with the token and for this device', async (t) => {
  const got = [];
  const live = { view: () => ({ live: null, setup: '' }), start: (b) => ({ live: { client: b.client }, setup: '' }), audio: (q, pcm) => { got.push({ ...q, pcm }); return { live: {}, setup: '' }; }, close() {} };
  const relay = createRelay({ deviceId: 'laptop', deviceName: 'Laptop', token: 'secret', cwd: 'C:/work', terminalUrl: 'http://127.0.0.1:1', terminalToken: 'x', agents: [], live });
  await new Promise((r) => relay.server.listen(0, '127.0.0.1', r)); t.after(() => relay.close());
  const url = `http://127.0.0.1:${relay.server.address().port}/api/live`;
  const post = (path, body, token = 'secret') => fetch(url + path, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body });
  const sound = Buffer.from([1, 0, 255, 127]);
  assert.equal((await post('/audio?deviceId=laptop&client=a&seq=3&missed=2', sound)).status, 200);
  assert.deepEqual(got, [{ client: 'a', seq: 3, missed: 2, late: 0, you: 0, them: 0, pcm: sound }]);
  assert.equal((await post('/audio?deviceId=laptop&client=a&seq=4', sound, 'wrong')).status, 401);
  assert.equal((await post('/audio?deviceId=other&client=a&seq=4', sound)).status, 409);
  assert.equal((await post('/start', JSON.stringify({ deviceId: 'laptop', client: 'a' }))).status, 200);
  assert.equal(got.length, 1);
});

test('a phone joins with six digits: once, for ten minutes, five tries; the app page needs no pass', async () => {
  const { mkdtempSync, mkdirSync, writeFileSync } = await import('node:fs'), { tmpdir } = await import('node:os'), { join } = await import('node:path');
  const site = mkdtempSync(join(tmpdir(), 'g2-site-')); mkdirSync(join(site, 'assets')); writeFileSync(join(site, 'index.html'), 'hello'); writeFileSync(join(site, 'assets', 'a-1.js'), '1'); writeFileSync(join(site, 'secret.txt'), 'no');
  const relay = createRelay({ deviceId: 'laptop', deviceName: 'Laptop', token: 'secret', cwd: 'C:/work', terminalUrl: 'http://127.0.0.1:1', terminalToken: 'x', agents: [], site, phoneDevices: () => [{ id: 'laptop', token: 'secret' }], codeMs: 400 });
  await new Promise((r) => relay.server.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${relay.server.address().port}`;
  const join_ = async (code) => { const r = await fetch(`${base}/api/pair`, { method: 'POST', body: JSON.stringify({ code }) }); return [r.status, await r.json()]; };
  const fresh = async () => (await (await fetch(`${base}/api/pair/new`, { method: 'POST', headers: { Authorization: 'Bearer secret' } })).json()).code;
  try {
    assert.equal(await (await fetch(`${base}/`)).text(), 'hello'); assert.equal((await fetch(`${base}/assets/a-1.js`)).status, 200);
    for (const bad of ['/secret.txt', '/..%2Fsecret.txt', '/assets/..%2Findex.html', '/api/state']) assert.equal((await fetch(base + bad)).status, 401, bad);
    assert.equal((await fetch(`${base}/api/pair/new`, { method: 'POST' })).status, 401); assert.equal((await join_('000000'))[0], 403);
    const code = await fresh(); assert.match(code, /^\d{6}$/); assert.deepEqual(await join_(` ${code.slice(0, 3)} ${code.slice(3)}`), [200, { devices: [{ id: 'laptop', token: 'secret' }] }]); assert.equal((await join_(code))[0], 403, 'works once');
    const next = await fresh(); for (let i = 0; i < 5; i++) assert.equal((await join_('x'))[0], 403); assert.equal((await join_(next))[0], 403, 'five wrong tries end it');
    const late = await fresh(); await new Promise((r) => setTimeout(r, 450)); assert.equal((await join_(late))[0], 403, 'too late');
  } finally { await relay.close(); (await import('node:fs')).rmSync(site, { recursive: true, force: true }); }
});

test('Private Maps: the answer comes back untouched and marked; a stranger gets nothing', async (t) => {
  const zip = gzipSync('streets'), asked = [], tor = { can: () => true, ready: async () => ({ ready: true }), ask: async (q) => { asked.push(q.url); return { raw: zip, service: 200, type: 'text/html', packing: 'gzip' }; }, close() { asked.push('closed'); } };
  const relay = createRelay({ deviceId: 'laptop', deviceName: 'Laptop', token: 'secret', cwd: 'C:/work', terminalUrl: 'http://127.0.0.1:1', terminalToken: 'x', agents: [], tor, torFirst: true }); await new Promise((r) => relay.server.listen(0, '127.0.0.1', r)); t.after(() => relay.close());
  const at = `http://127.0.0.1:${relay.server.address().port}/api/`, post = (path, token, body = { deviceId: 'laptop', url: 'u' }) => fetch(at + path, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const r = await post('private/ask', 'secret'); assert.equal(r.headers.get('x-service'), '200'); assert.equal(await r.text(), 'streets'); assert.match(r.headers.get('access-control-expose-headers'), /X-Service/); assert.equal(r.headers.get('content-security-policy'), 'sandbox');
  assert.equal((await post('private/ask', 'wrong')).status, 401); assert.ok((await post('private/ask', 'secret', { deviceId: 'other', url: 'u' })).status >= 400); assert.deepEqual(asked, ['u']);
  assert.equal((await (await fetch(at + 'state', { headers: { Authorization: 'Bearer secret' } })).json()).can.private, 2); await relay.close(); assert.equal(asked.at(-1), 'closed');
});
test('notes: only with the pass, for this computer, and by code', async (t) => {
  const asked = [], shelf = { ready: () => true, list: async () => ({ notes: [{ id: 'a' }] }), read: async (id) => ({ id, text: 'x' }), find: async (text, pick) => { asked.push([text, typeof pick]); return { notes: [] }; } };
  const relay = createRelay({ deviceId: 'laptop', deviceName: 'Laptop', token: 'secret', cwd: 'C:/work', terminalUrl: 'http://127.0.0.1:1', terminalToken: 'x', agents: [], shelf }); await new Promise((r) => relay.server.listen(0, '127.0.0.1', r)); t.after(() => relay.close());
  const at = `http://127.0.0.1:${relay.server.address().port}`, go = (path, body, pass = 'secret') => fetch(at + path, { method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${pass}`, ...(body && { 'Content-Type': 'application/json' }) }, body: body && JSON.stringify(body) });
  for (const path of ['/api/notes?deviceId=laptop', '/api/note?deviceId=laptop&id=a']) assert.equal((await go(path, null, 'wrong')).status, 401);
  assert.equal((await go('/api/notes?deviceId=other')).status, 409); assert.equal((await (await go('/api/notes?deviceId=laptop')).json()).notes[0].id, 'a'); assert.equal((await (await go('/api/note?deviceId=laptop&id=a')).json()).text, 'x');
  assert.equal((await go('/api/notes/find', { deviceId: 'laptop', text: ' ' })).status, 400); assert.equal((await go('/api/notes/find', { deviceId: 'laptop', text: 'biology' })).status, 200); assert.deepEqual(asked, [['biology', 'undefined']]);
  assert.equal((await (await go('/api/state')).json()).can.notes, true);
});
test('a question about a note: this computer looks the note up itself; one that is gone is refused', async (t) => {
  const sent = [], ask = { state: () => ({ id: 'ask', ready: true }), send: async (text, how) => { sent.push([text, how.note]); }, fresh() {}, warm: async () => {}, close: async () => {} }, shelf = { ready: () => true, list: async () => ({ notes: [] }), read: async (id) => { if (id !== 'a') throw Object.assign(new Error('That note is not there any more.'), { status: 404 }); return { id, text: 'x' }; } };
  const relay = createRelay({ deviceId: 'laptop', deviceName: 'Laptop', token: 'secret', cwd: 'C:/work', terminalUrl: 'http://127.0.0.1:1', terminalToken: 'x', agents: [], ask, shelf }); await new Promise((r) => relay.server.listen(0, '127.0.0.1', r)); t.after(() => relay.close());
  const send = (more) => fetch(`http://127.0.0.1:${relay.server.address().port}/api/send`, { method: 'POST', headers: { Authorization: 'Bearer secret', 'Content-Type': 'application/json' }, body: JSON.stringify({ deviceId: 'laptop', agent: 'ask', text: 'why?', ...more }) });
  await send({ note: 'a' }); await send({}); assert.deepEqual(sent, [['why?', { id: 'a', text: 'x' }], ['why?', undefined]]); assert.ok((await send({ note: '../x' })).status >= 400); assert.equal(sent.length, 2);
});
test('pictures from the phone: only real ones, at most three, and only where a question takes them', async (t) => {
  const jpg = `/9j/${'A'.repeat(200_000)}`, got = [], live = { view: () => ({ live: null }), help: async (b) => { got.push(b); return {}; }, drawing: (n) => (n === 2 ? '<svg/>' : ''), close: async () => {} };
  const { call } = await setup(t, { live }), help = (pictures) => call('/api/live/help', { deviceId: 'laptop', text: 'x?', pictures });
  assert.equal((await help([jpg])).status, 200, 'larger than any message may be'); assert.deepEqual(got[0].pictures, [{ type: 'image/jpeg', data: jpg }]);
  for (const bad of [['hello'], [`PHN2Zz${'A'.repeat(20)}`], 'x', [jpg, jpg, jpg, jpg], [{}], [`${jpg}<script>`]]) assert.equal((await help(bad)).status, 400, JSON.stringify(bad).slice(0, 40));
  assert.equal(got.length, 1); assert.equal((await call('/api/send', { deviceId: 'laptop', agent: 'codex', text: 'x', pictures: [jpg] })).status, 409, 'never to a coding session');
  assert.equal((await call('/api/open', { deviceId: 'laptop', agent: 'codex', sessionId: 'x'.repeat(65_536) })).status, 413, 'everything else stays small');
  assert.equal((await call('/api/live/drawing?deviceId=laptop&n=2')).json.svg, '<svg/>'); assert.equal((await call('/api/live/drawing?deviceId=laptop&n=3')).json.svg, '');
});
