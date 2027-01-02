// The relay: the only thing the glasses app talks to on this computer.
// It passes messages to Terminal Mode, which runs the coding agents.
import { monitorEventLoopDelay } from 'node:perf_hooks';
import http from 'node:http';
import { timingSafeEqual, createHash, randomBytes, randomInt } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { homedir, uptime } from 'node:os';
import { join, dirname, extname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { pickName, lensText } from './names.mjs';
import { Refuse } from './refuse.mjs';
import { createLive, SEEN } from './live.mjs';
import { createStore, createMemory, noteName } from './store.mjs';
import { overSsh, round } from './bridge.mjs';
import { createShelf } from './shelf.mjs';
import { createEars } from './hear.mjs';
import { createHermes, hermesProfiles } from './hermes.mjs';
import { createAsk } from './ask.mjs';
import { minds } from './minds.mjs';
import { createOpenCode, isFree, oneOpenCode, opencodeCommand } from './opencode.mjs';
import { createPlan } from './plan.mjs';
import { asDocx } from './docx.mjs';
import { createMaps } from './maps.mjs';
import { createLook } from './look.mjs';
import { createTor } from './tor.mjs';
import { createTalk } from './talking.mjs';
import { createWake } from './wake.mjs';
import { createT3 } from './t3.mjs';
import { makeDemo } from './demo.mjs';

const MAX_BODY = 64 * 1024, MAX_PICTURES = 3, PICTURE_BODY = 6 * 1024 * 1024; // pictures only where a question takes them
const MAX_TEXT = 4000;
const hash = (s) => createHash('sha256').update(String(s)).digest();
const same = (a, b) => timingSafeEqual(hash(a), hash(b));

// What you sent along from the phone: small pictures only, known by how they begin, not by what they are called. Never kept on this computer.
const KINDS = [['image/jpeg', /^\/9j\//], ['image/png', /^iVBORw0KGgo/], ['image/webp', /^UklGR/]];
export function picturesOf({ pictures } = {}) {
  if (pictures === undefined) return [];
  if (!Array.isArray(pictures) || pictures.length > MAX_PICTURES) throw new Refuse(400, `At most ${MAX_PICTURES} pictures at once.`);
  return pictures.map((data) => { const type = typeof data === 'string' && /^[A-Za-z0-9+/]+={0,2}$/.test(data) && KINDS.find(([, begins]) => begins.test(data))?.[0]; if (!type) throw new Refuse(400, 'That is no picture.'); return { type, data }; });
}
export function createRelay({
  deviceId, deviceName, token, cwd, terminalUrl, terminalToken, agents, live, talk, wake, t3, ask, strong, browse, maps, tor, look, shelf, torFirst = false, main = false,
  site = '', phoneDevices = () => [], codeMs = 600_000,
  loadSessions = () => ({}), saveSessions = () => {},
  approvalMs = 60_000, quietMs = 20_000, retryMs = 1500, providersMs = 60_000, answerMs = 22_000,
}) {
  if (!token) throw new Error('The relay needs a token');
  const folderOf = (agent) => (agent.folder ? `${cwd.replaceAll('\\', '/')}/${agent.folder}` : cwd);
  const sessions = loadSessions();
  const chats = new Map();
  let closed = false;
  let providers = { at: 0, ids: null };

  const terminal = async (path, body, signal = AbortSignal.timeout(20_000)) => {
    try {
      return await fetch(terminalUrl + path, {
        method: body ? 'POST' : 'GET', signal,
        headers: { Authorization: `Bearer ${terminalToken}`, 'Content-Type': 'application/json' },
        body: body && JSON.stringify(body),
      });
    } catch { throw new Refuse(503, 'Terminal Mode is not answering on this computer.'); }
  };

  async function readyProviders() {
    if (providers.ids && Date.now() - providers.at < providersMs) return providers.ids;
    try {
      const r = await terminal('/api/providers');
      if (!r.ok) throw new Error();
      providers = { at: Date.now(), ids: new Set((await r.json()).providers.map((p) => p.id)) };
    } catch { providers = { at: 0, ids: null }; }
    return providers.ids;
  }

  // The glasses app itself (no secrets in it), so the phone can open it from this computer.
  const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };
  const pageFile = (path) => { const name = path === '/' ? 'index.html' : path.match(/^\/((?:assets\/)?[\w-][\w.-]*\.(?:html|js|css))$/)?.[1]; return site && name && existsSync(join(site, name)) ? join(site, name) : null; };
  // Joining a phone: this computer shows six digits, the phone sends them once within ten minutes.
  let code = null;
  const pair = (said) => {
    if (code && Date.now() > code.until) code = null;
    if (!code) throw new Refuse(403, 'No code is waiting. Open "Add phone" on the computer first.');
    if (!same(String(said ?? '').replace(/\s/g, ''), code.digits)) { if (--code.tries <= 0) code = null; throw new Refuse(403, code ? 'That code is not right.' : 'Too many tries. Get a new code on the computer.'); }
    code = null;
    return { devices: phoneDevices() };
  };

  const blank = () => ({ status: 'idle', asked: '', reply: '', error: '', tool: '', approval: null });

  // Every message is applied from the start of the replay, so a reconnect
  // rebuilds the same view. A new question always clears the old answer.
  function apply(chat, m, eventId) {
    const v = chat.view;
    chat.heard = Date.now();
    if (m.type === 'user_prompt') chat.view = { ...blank(), status: 'busy', asked: m.text };
    else if (m.type === 'text_delta') { v.reply += m.text; v.tool = ''; }
    else if (m.type === 'tool_start') v.tool = m.name;
    else if (m.type === 'tool_end') v.tool = '';
    else if (m.type === 'error') v.error = m.message;
    else if (m.type === 'user_question') {
      v.reply += `${v.reply ? '\n' : ''}Question: ${(m.questions ?? []).map((q) => q.question ?? q.text ?? '').join(' ')} (answer on the computer)`;
    } else if (m.type === 'permission_request') {
      // Agents reuse request numbers (Codex restarts at 0), so add the message number.
      const id = `${eventId}:${m.requestId}`;
      if (chat.answered.has(id)) return;
      if (!chat.firstSeen.has(id)) chat.firstSeen.set(id, Date.now());
      const keys = (m.options ?? []).map((o) => o.key);
      v.approval = {
        id, requestId: m.requestId, tool: m.toolName ?? 'Action',
        detail: typeof m.detail === 'string' ? m.detail : JSON.stringify(m.detail ?? ''),
        keys, until: chat.firstSeen.get(id) + approvalMs,
      };
    } else if (m.type === 'permission_result') {
      if (v.approval?.requestId === m.requestId) v.approval = null;
    } else if (m.type === 'result') {
      Object.assign(v, { status: 'done', reply: m.text || v.reply, approval: null, tool: '' });
      if (m.success === false && !v.reply && !v.error) v.error = 'Stopped without an answer.';
    } else if (m.type === 'status' && m.state === 'idle' && v.status === 'busy') {
      Object.assign(v, { status: 'done', approval: null, tool: '' });
    }
  }

  async function follow(agent, chat) {
    while (!closed && !chat.stop.signal.aborted) {
      try {
        const q = new URLSearchParams({ sessionId: chat.sessionId, provider: agent.provider, needReplay: 'true' });
        const r = await terminal(`/api/events?${q}`, null, chat.stop.signal);
        if (!r.ok) throw new Error();
        const before = chat.view;
        chat.view = { ...blank(), status: before.status === 'busy' ? 'busy' : 'idle', asked: before.asked };
        const decoder = new TextDecoder();
        let buffer = '';
        for await (const part of r.body) {
          buffer += decoder.decode(part, { stream: true });
          let end;
          while ((end = buffer.indexOf('\n\n')) >= 0) {
            const lines = buffer.slice(0, end).split('\n');
            const data = lines.find((l) => l.startsWith('data:'));
            const eventId = lines.find((l) => l.startsWith('id:'))?.slice(3).trim();
            buffer = buffer.slice(end + 2);
            if (data) apply(chat, JSON.parse(data.slice(5)), eventId);
          }
        }
      } catch { /* reconnect below */ }
      if (!chat.stop.signal.aborted) await new Promise((r) => setTimeout(r, retryMs));
    }
  }

  function open(agent, sessionId) {
    chats.get(agent.id)?.stop.abort();
    const chat = { sessionId, view: blank(), stop: new AbortController(), heard: Date.now(), answered: new Set(), firstSeen: new Map() };
    chats.set(agent.id, chat);
    follow(agent, chat);
    return chat;
  }

  // Some agents finish without sending a final message, so ask when it goes quiet.
  const watchdog = setInterval(async () => {
    for (const agent of agents) {
      const chat = chats.get(agent.id);
      if (!chat || chat.view.status !== 'busy' || chat.view.approval || Date.now() - chat.heard < quietMs) continue;
      chat.heard = Date.now();
      const view = chat.view;
      try {
        const q = new URLSearchParams({ sessionId: chat.sessionId, provider: agent.provider });
        const r = await terminal(`/api/status?${q}`);
        if (r.ok && (await r.json()).state === 'idle' && chat.view === view) view.status = 'done';
      } catch { /* try again later */ }
    }
  }, Math.min(quietMs, 5000));

  function current(chat) {
    const a = chat?.view.approval;
    if (a && Date.now() >= a.until) chat.view.approval = null;
    return chat?.view.approval ?? null;
  }

  const plain = (p) => String(p ?? '').replaceAll('\\', '/').replace(/\/+$/, '').toLowerCase();
  async function listSessions(agent) {
    const r = await terminal(`/api/sessions?${new URLSearchParams({ provider: agent.provider, limit: '20' })}`);
    if (!r.ok) throw new Refuse(502, 'Could not load the sessions.');
    return ((await r.json()).sessions ?? []).slice(0, 20).map((s) => ({
      id: s.id, title: String(s.title || 'Untitled').replace(/\s+/g, ' ').trim().slice(0, 200),
      folder: String(s.cwd ?? '').split(/[\\/]/).filter(Boolean).at(-1) ?? '', when: s.timestamp ?? '',
      // Other sessions may be open in a desktop app, and two writers could mix up one chat.
      mine: plain(s.cwd) === plain(folderOf(agent)),
    }));
  }
  function readable(query) {
    const agent = agents.find((a) => a.id === query.get('agent'));
    if (!agent) throw new Refuse(404, 'Unknown AI.');
    if (!agent.provider) throw new Refuse(409, agent.how || 'Not set up yet.');
    return agent;
  }

  // T3 Code is kept out of the AI list on purpose, so a spoken name can never reach it by accident.
  const isT3 = (id) => !!t3 && id === 't3', askers = { ask, strong, browse }, isAsk = (id) => Object.hasOwn(askers, id) && !!askers[id];

  function find(body) {
    if (body.deviceId !== deviceId) throw new Refuse(409, `This is ${deviceName}, not the device you picked.`);
    const agent = agents.find((a) => a.id === body.agent);
    if (!agent) throw new Refuse(404, 'Unknown AI.');
    return agent;
  }

  const routes = {
    async 'GET /api/state'() {
      const ids = await readyProviders();
      return {
        deviceId, deviceName, ...(main && { main: true }), can: { talk: !!live && !live.view().setup, wake: !!wake && !!talk && !talk.ready(), ask: !!ask?.state().ready && !ask.state().out, browse: !!browse?.state().ready, maps: !!maps, notes: !!shelf?.ready(), look: !!(tor?.can() && look?.can()), private: tor?.can() ? (torFirst ? 2 : 1) : 0 }, terminal: !!ids, voice: talk ? talk.ready() : 'It is not set up on this computer.',
        agents: [...(t3 ? [t3.state()] : []), ...[ask, strong, browse].filter(Boolean).map((a) => a.state()), ...agents.map((a) => {
          const chat = chats.get(a.id);
          const p = current(chat);
          const v = chat?.view ?? blank();
          return {
            id: a.id, name: a.name, chat: !!a.chat, ready: !!(a.provider && ids?.has(a.provider)), how: a.how ?? '',
            status: p ? 'awaiting' : v.status, asked: v.asked, reply: v.reply, error: v.error, tool: v.tool,
            approval: p && { requestId: p.id, tool: p.tool, detail: p.detail, folder: folderOf(a), canAllow: p.keys.includes('allow'), secondsLeft: Math.ceil((p.until - Date.now()) / 1000) },
          };
        })],
      };
    },
    async 'GET /api/sessions'(body, query) {
      return { sessions: await (isT3(query.get('agent')) ? t3.sessions() : listSessions(readable(query))) };
    },
    async 'GET /api/choices'() {
      if (!t3) throw new Refuse(404, 'T3 Code is not set up here.');
      return { choices: await t3.choices() };
    },
    async 'POST /api/start'(body) {
      if (!t3) throw new Refuse(404, 'T3 Code is not set up here.');
      here(body.deviceId);
      const text = typeof body.text === 'string' ? body.text.trim() : '';
      if (!text || text.length > MAX_TEXT) throw new Refuse(400, 'Say what it should do first.');
      return { session: await t3.start({ ...body, text }) };
    },
    async 'GET /api/history'(body, query) {
      if (isT3(query.get('agent'))) return { history: await t3.history(query.get('id')) };
      const agent = readable(query);
      const q = new URLSearchParams({ provider: agent.provider, limit: '6' });
      const r = await terminal(`/api/sessions/${encodeURIComponent(query.get('id') ?? '')}/history?${q}`);
      if (!r.ok) throw new Refuse(502, 'Could not load this session.');
      return { history: ((await r.json()).history ?? []).map((m) => ({ role: m.role, text: String(m.text ?? '').slice(0, 3000) })) };
    },
    async 'POST /api/open'(body) {
      if (isT3(body.agent)) { here(body.deviceId); await t3.open(body.sessionId); return { ok: true }; }
      const agent = find(body);
      if (!agent.provider) throw new Refuse(409, agent.how || 'Not set up yet.');
      const session = (await listSessions(agent)).find((s) => s.id === body.sessionId);
      if (!session?.mine) throw new Refuse(409, 'Continue this one on the computer.');
      sessions[agent.id] = session.id;
      saveSessions(sessions);
      open(agent, session.id);
      return { ok: true };
    },
    async 'POST /api/send'(body) {
      const agent = isT3(body.agent) || isAsk(body.agent) ? null : find(body);
      const pictures = picturesOf(body), text = (typeof body.text === 'string' ? body.text.trim() : '') || (pictures.length ? SEEN : '');
      if (!text || text.length > MAX_TEXT) throw new Refuse(400, 'Write a message first.');
      if (pictures.length && body.agent !== 'ask') throw new Refuse(409, 'Pictures work in Ask and in Listen.');
      if (isAsk(body.agent)) { here(body.deviceId); const a = askers[body.agent]; if (body.fresh === true) a.fresh(); const note = shelf && body.agent === 'ask' && typeof body.note === 'string' && body.note ? await shelf.read(body.note) : null; await a.send(text, { ...(note && { note }), ...(body.from === 'ask' && a === strong && { before: ask.thread() }), ...(typeof body.model === 'string' && { model: body.model }), better: body.better === true, ...(pictures.length && { pictures }) }); return { status: 202, ok: true, fresh: false }; }
      if (!agent) { here(body.deviceId); await t3.send(body.sessionId, text); return { status: 202, ok: true, fresh: false }; }
      if (!agent.provider) throw new Refuse(409, agent.how || 'Not set up yet.');
      const ids = await readyProviders();
      if (!ids) throw new Refuse(503, 'Terminal Mode is not answering on this computer.');
      if (!ids.has(agent.provider)) throw new Refuse(409, agent.how || 'Not installed on this computer.');
      const known = body.fresh === true ? '' : sessions[agent.id];
      let r = await terminal('/api/prompt', { text, provider: agent.provider, cwd: folderOf(agent), ...(known && { sessionId: known }) });
      const fresh = known && r.status === 404;
      if (fresh) r = await terminal('/api/prompt', { text, provider: agent.provider, cwd: folderOf(agent) });
      const reply = await r.json().catch(() => ({}));
      if (r.status !== 202) throw new Refuse(r.status === 409 || r.status === 429 ? 409 : 502, typeof reply.error === 'string' ? reply.error : 'The AI did not accept the message.');
      const chat = chats.get(agent.id);
      if (chat?.sessionId !== reply.sessionId) {
        sessions[agent.id] = reply.sessionId;
        saveSessions(sessions);
        Object.assign(open(agent, reply.sessionId).view, { status: 'busy', asked: text });
      } else if (chat.view.status !== 'busy') {
        chat.view = { ...blank(), status: 'busy', asked: text };
      }
      return { status: 202, ok: true, fresh: !!fresh };
    },
    async 'POST /api/answer'(body) {
      if (isT3(body.agent)) { here(body.deviceId); await t3.answer(body.requestId, body.choice); return { ok: true }; }
      const agent = find(body);
      const chat = chats.get(agent.id);
      const p = current(chat);
      if (!p || p.id !== body.requestId) throw new Refuse(409, 'That request has expired or was already answered.');
      if (body.choice !== 'allow' && body.choice !== 'deny') throw new Refuse(400, 'Choose allow or deny.');
      if (!p.keys.includes(body.choice)) throw new Refuse(400, 'Answer this one on the computer.');
      chat.answered.add(p.id);
      chat.view.approval = null;
      const r = await terminal('/api/permission-response', { sessionId: chat.sessionId, provider: agent.provider, requestId: p.requestId, decision: body.choice });
      if (!r.ok) throw new Refuse(409, 'That request has expired or was already answered.');
      return { ok: true };
    },
    async 'POST /api/new'(body) {
      if (isAsk(body.agent)) { here(body.deviceId); if (body.stay !== true) askers[body.agent].fresh(); askers[body.agent].warm(body.model); talk?.warm?.(); return { ok: true }; } // you speak next: the listener needs a moment too
      const agent = find(body);
      chats.get(agent.id)?.stop.abort();
      chats.delete(agent.id);
      delete sessions[agent.id];
      saveSessions(sessions);
      return { ok: true };
    },
  };

  // Live listening. Sound arrives as raw bytes, so its details are in the address.
  const here = (id) => { if (id !== deviceId) throw new Refuse(409, `This is ${deviceName}, not the device you picked.`); };
  if (live) {
    routes['GET /api/live'] = async () => live.view();
    routes['GET /api/live/drawing'] = async (body, query) => { here(query.get('deviceId')); return { svg: live.drawing(Number(query.get('n'))) }; };
    for (const name of ['start', 'attach', 'cancel', 'help', 'pause', 'keep', 'cues', 'stop']) routes[`POST /api/live/${name}`] = async (body) => { here(body.deviceId); return live[name](name === 'help' ? { ...body, pictures: picturesOf(body) } : body); };
    routes['POST /api/live/audio'] = async (pcm, query) => {
      here(query.get('deviceId'));
      if (!Buffer.isBuffer(pcm)) throw new Refuse(400, 'Bad sound.');
      return live.audio({ client: query.get('client'), seq: Number(query.get('seq')), missed: Number(query.get('missed') ?? 0), late: Number(query.get('late')) || 0, you: Number(query.get('you')) || 0, them: Number(query.get('them')) || 0 }, pcm);
    };
  }

  // The line can drop before our "yes" is back. The phone then sends the same question with the same number: it counts once.
  const sendIt = routes['POST /api/send'], sentOnce = new Map();
  routes['POST /api/send'] = (body) => {
    const once = typeof body.once === 'string' && body.once.length < 80 ? body.once : '';
    if (once && sentOnce.has(once)) return sentOnce.get(once);
    const work = sendIt(body);
    if (once) { sentOnce.set(once, work); if (sentOnce.size > 50) sentOnce.delete(sentOnce.keys().next().value); work.catch(() => {}); }
    return work;
  };

  // Talking to one AI: sound in, your words out. Nothing is sent to the AI from here.
  if (talk) {
    for (const name of ['start', 'finish', 'cancel']) routes[`POST /api/talk/${name}`] = async (body) => { here(body.deviceId); return talk[name](body); };
    routes['POST /api/talk/audio'] = async (pcm, query) => {
      here(query.get('deviceId'));
      if (!Buffer.isBuffer(pcm)) throw new Refuse(400, 'Bad sound.');
      return talk.audio({ client: query.get('client'), seq: Number(query.get('seq')) }, pcm);
    };
  }

  // Waiting for "Hey Jarvis" while no talk is on.
  if (wake) {
    for (const name of ['start', 'cancel', 'stop']) routes[`POST /api/wake/${name}`] = async (body) => { here(body.deviceId); if (name === 'start' && live?.view().live?.on) throw new Refuse(409, 'A talk is on.'); return wake[name](body); };
    routes['POST /api/wake/audio'] = async (pcm, query) => {
      here(query.get('deviceId'));
      if (!Buffer.isBuffer(pcm)) throw new Refuse(400, 'Bad sound.');
      return wake.audio({ client: query.get('client'), seq: Number(query.get('seq')) }, pcm);
    };
  }
  if (ask) {
    // Keep a chat, or throw it away. Nothing is kept unless you say so.
    const which = (body) => { here(body.deviceId); if (!isAsk(body.agent)) throw new Refuse(404, 'Unknown AI.'); return askers[body.agent]; };
    routes['POST /api/chat/save'] = async (body) => { await which(body).save(); return { ok: true }; };
    routes['POST /api/chat/halt'] = async (body) => { which(body).halt(); return { ok: true }; };
    routes['POST /api/chat/delete'] = async (body) => { which(body).fresh(); return { ok: true }; };
    routes['GET /api/chat/thread'] = async (body, query) => ({ turns: which({ deviceId: query.get('deviceId'), agent: query.get('agent') }).thread() });
    routes['GET /api/drawing'] = async (body, query) => ({ svg: which({ deviceId: query.get('deviceId'), agent: query.get('agent') }).drawing() });
  }
  // Your notes, only to look at.
  if (shelf) {
    routes['GET /api/notes'] = async (body, query) => { here(query.get('deviceId')); return shelf.list(); };
    routes['GET /api/note'] = async (body, query) => { here(query.get('deviceId')); return shelf.read(query.get('id')); };
    routes['POST /api/notes/find'] = async (body) => { here(body.deviceId); if (typeof body.text !== 'string' || !body.text.trim()) throw new Refuse(400, 'Say what to find.'); return shelf.find(body.text, ask?.pick); };
  }
  // The phone (re)started the page, and where it went on. Never what was on it.
  routes['POST /api/page'] = async (body) => { here(body.deviceId); if (!body.again) console.log(`page: opened${['ask', 'listen', 'map'].includes(body.at) ? `, back in ${body.at}` : ''}`);
    // Waking an AI takes 15 to 30 seconds, so it starts now, one after the other. Coming back to a map needs none.
    shelf?.list().catch(() => {}); // reading them the first time takes a moment
    if (body.at !== 'map' && !live?.view().live?.on) Promise.resolve(ask?.warm(body.model)).then(() => live?.warm?.()).catch(() => {});
    return {};
  };
  // What each use costs the glasses: only times and percentages.
  routes['POST /api/battery'] = async (body) => {
    here(body.deviceId);
    const n = (k) => Math.round(Number(body[k]) || 0), mode = ['hey', 'listen', 'maps', 'nothing'].includes(body.mode) ? body.mode : 'other';
    console.log(`battery: ${mode}, ${n('minutes')} min, ${n('from')}% to ${n('to')}%`);
    return {};
  };
  if (ask?.order) routes['POST /api/order'] = async (body) => { here(body.deviceId); return ask.order(String(body.text ?? '').slice(0, 400)); };

  routes['POST /api/pair/new'] = async () => { code = { digits: String(randomInt(1_000_000)).padStart(6, '0'), until: Date.now() + codeMs, tries: 5 }; return { code: code.digits }; };
  if (maps) {
    routes['POST /api/maps/find'] = async (body) => { here(body.deviceId); return { places: await maps.find(body) }; };
    routes['POST /api/maps/route'] = async (body) => { here(body.deviceId); return maps.route(body); };
    routes['POST /api/maps/extras'] = async (body) => { here(body.deviceId); return maps.extras(body); };
    routes['POST /api/maps/nearby'] = async (body) => { here(body.deviceId); return { places: await maps.nearby(body) }; };
    routes['POST /api/maps/transit'] = async (body) => { here(body.deviceId); return { trips: await maps.transit(body) }; };
    // How smooth the map was on the real glasses. Numbers only, never a place.
    routes['POST /api/maps/smooth'] = async (body) => {
      here(body.deviceId);
      const n = (k) => Math.round(Number(body[k]) || 0);
      console.log(`map: ${n('pictures')} pictures in ${n('seconds')} s, ${n('middle')} ms each, worst ${n('worst')} ms, ${n('failed')} lost, ${n('pages')} redraws, ${n('fixes')} positions, at worst ${n('off')} m off${n('battery') > 0 ? `, glasses at ${n('battery')}%` : ''}`);
      return {};
    };
    routes['POST /api/maps/around'] = async (body) => { here(body.deviceId); return maps.around(body); };
  }

  // Private Maps: the phone's question to a map service, passed on through Tor. An older program does not know these addresses.
  if (browse) routes['POST /api/browse/ready'] = async (body) => { here(body.deviceId); browse.warm(); return { ok: true }; };
  if (tor) {
    routes['POST /api/private/ready'] = async (body) => { here(body.deviceId); return tor.ready(); };
    routes['POST /api/private/ask'] = async (body) => { here(body.deviceId); return tor.ask(body); };
    routes['POST /api/private/page'] = async (body) => { here(body.deviceId); return tor.page(body); };
    // A page as it looks. It opens when you ask for it and is closed when you leave it.
    if (look?.can()) {
      routes['POST /api/private/look'] = async (body) => { here(body.deviceId); return look.see({ url: body.url, y: body.y, press: body.press }); };
      routes['POST /api/private/leave'] = async (body) => { here(body.deviceId); return look.leave(); };
    }
  }

  // Even AI's "Custom Agent" talks to this address. One agent there reaches every
  // AI here: the name you say first picks who gets the words.
  let lastNamed = null;
  const nameOf = (agent) => agent.called?.[0] ? agent.called[0][0].toUpperCase() + agent.called[0].slice(1) : agent.name;
  function approvalText(agent, p) {
    return `${agent.name} wants to use ${p.tool}: ${lensText(p.detail, 200)}. Open G2 Hub to approve or deny.`;
  }
  async function askByName(said) {
    const until = Date.now() + answerMs;
    const picked = pickName(said, agents);
    const agent = picked.agent ?? lastNamed ?? agents.find((a) => a.isDefault);
    if (!agent) return 'Say a name first, like "Codex".';
    if (!agent.provider) return `${agent.name}: ${agent.how || 'Not set up yet.'}`;
    if (picked.agent) lastNamed = agent;
    const waiting = current(chats.get(agent.id));
    if (waiting) return approvalText(agent, waiting);
    const slow = `${agent.name}: Still working. Say "${nameOf(agent)}" to check again.`;
    const answer = (v) => `${agent.name}: ${lensText(v.reply || v.error || 'Finished without an answer.')}`;
    if (!picked.text) {
      const v = chats.get(agent.id)?.view;
      if (v?.status === 'busy') return slow;
      return v?.status === 'done' ? answer(v) : `${agent.name} is listening.`;
    }
    try {
      await routes['POST /api/send']({ deviceId, agent: agent.id, text: picked.text });
    } catch (e) {
      if (e instanceof Refuse) return `${agent.name}: ${e.message}`;
      throw e;
    }
    // Even AI stops waiting after about 30 seconds, so answer before that.
    // Reopening a chat replays old answers first: only accept one for this question.
    let ready = false;
    while (Date.now() < until && !closed) {
      await new Promise((r) => setTimeout(r, 50));
      const chat = chats.get(agent.id);
      const p = current(chat);
      if (p) return approvalText(agent, p);
      const done = chat?.view.status === 'done' && chat.view.asked.trim() === picked.text;
      if (done && ready) return answer(chat.view);
      ready = done;
    }
    return slow;
  }
  routes['GET /v1/models'] = async () => ({ object: 'list', data: [{ id: 'openclaw', object: 'model', created: 0, owned_by: 'g2-hub' }] });
  routes['POST /v1/chat/completions'] = async (body) => {
    const content = (Array.isArray(body.messages) ? body.messages : []).findLast((m) => m?.role === 'user')?.content;
    const said = (Array.isArray(content) ? content.map((c) => c?.text ?? '').join(' ') : String(content ?? '')).trim();
    if (!said || said.length > MAX_TEXT) throw new Refuse(400, 'Say something first.');
    const text = await askByName(said);
    const base = { id: `chatcmpl-${randomBytes(8).toString('hex')}`, created: Math.floor(Date.now() / 1000), model: 'openclaw' };
    if (body.stream === true) {
      const piece = (delta, finish_reason) => `data: ${JSON.stringify({ ...base, object: 'chat.completion.chunk', choices: [{ index: 0, delta, finish_reason }] })}\n\n`;
      return { events: `${piece({ role: 'assistant', content: text }, null)}${piece({}, 'stop')}data: [DONE]\n\n` };
    }
    return { ...base, object: 'chat.completion', choices: [{ index: 0, message: { role: 'assistant', content: text }, finish_reason: 'stop' }] };
  };

  const server = http.createServer(async (req, res) => {
    const send = (status, value) => {
      res.writeHead(status, {
        'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Max-Age': '7200',
      });
      res.end(status === 204 ? undefined : JSON.stringify(value));
    };
    try {
      const { pathname: path, searchParams } = new URL(req.url, 'http://relay');
      if (req.method === 'OPTIONS') return send(204);
      if (path === '/health') return send(200, { status: 'ok' });
      if (req.method === 'GET' && pageFile(path)) {
        const file = pageFile(path);
        res.writeHead(200, { 'Content-Type': TYPES[extname(file)], 'Cache-Control': path.startsWith('/assets/') ? 'max-age=31536000, immutable' : 'no-cache', 'X-Content-Type-Options': 'nosniff' });
        return res.end(readFileSync(file));
      }
      if (req.method === 'POST' && path === '/api/pair') {
        let raw = '';
        for await (const c of req) { raw += c; if (raw.length > 200) throw new Refuse(413, 'Too long.'); }
        let said; try { said = JSON.parse(raw).code; } catch { throw new Refuse(400, 'Bad request.'); }
        return send(200, pair(said));
      }
      if (!same(req.headers.authorization ?? '', `Bearer ${token}`)) return send(401, { error: 'Wrong token.' });
      const route = Object.hasOwn(routes, `${req.method} ${path}`) && routes[`${req.method} ${path}`];
      if (!route) return send(404, { error: 'Not found.' });
      const parts = [];
      let size = 0;
      for await (const c of req) {
        size += c.length;
        if (size > (['/api/send', '/api/live/help'].includes(path) ? PICTURE_BODY : MAX_BODY)) throw new Refuse(413, 'Too long.');
        parts.push(c);
      }
      let body = {};
      if (path.endsWith('/audio')) body = Buffer.concat(parts);
      else if (size) {
        try { body = JSON.parse(Buffer.concat(parts).toString('utf8')); } catch { throw new Refuse(400, 'Bad request.'); }
        if (typeof body !== 'object' || body === null) throw new Refuse(400, 'Bad request.');
      }
      const { status = 200, events, raw, ...value } = await route(body, searchParams);
      // A map service's own answer, as it came. X-Service tells it from an answer of this program.
      if (raw) { res.writeHead(200, { 'Content-Type': value.type, ...(value.packing && { 'Content-Encoding': value.packing }), 'X-Service': String(value.service), 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': 'sandbox', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*', 'Access-Control-Expose-Headers': 'X-Service' }); return res.end(raw); }
      if (events) {
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' });
        return res.end(events);
      }
      send(status, value);
    } catch (e) {
      if (!(e instanceof Refuse)) console.error('relay error:', e.message);
      send(e.status ?? 500, { error: e instanceof Refuse ? e.message : 'Something went wrong in the relay.' });
    }
  });

  return {
    server,
    async close() {
      closed = true;
      const ending = Promise.all([live?.close(), ask?.close(), strong?.close(), browse?.close()]);
      talk?.close();
      wake?.close();
      look?.close();
      tor?.close();
      clearInterval(watchdog);
      for (const c of chats.values()) c.stop.abort();
      server.closeAllConnections();
      server.close();
      await ending;
    },
  };
}

// Started directly: read the private settings in ~/.g2-hub (never in git).
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const here = dirname(fileURLToPath(import.meta.url));
  const home = process.env.G2_HUB_HOME ?? join(homedir(), '.g2-hub');
  mkdirSync(home, { recursive: true });
  const file = join(home, 'config.json');
  if (!existsSync(file)) {
    writeFileSync(file, JSON.stringify({
      deviceId: 'laptop', deviceName: 'Laptop', port: 3458, token: randomBytes(32).toString('hex'),
      cwd: join(homedir(), 'projects', 'g2-work'), terminalUrl: 'http://127.0.0.1:3456',
    }, null, 2), { mode: 0o600 });
  }
  const config = JSON.parse(readFileSync(file, 'utf8'));
  const chatFile = join(home, 'chats.json');
  const agents = JSON.parse(readFileSync(join(here, 'agents.json'), 'utf8'));
  // One folder per AI. Codex may edit its own folder freely, so it must not
  // share one with OpenCode, whose "ask first" rules are a file in its folder.
  for (const a of agents) if (a.folder) mkdirSync(join(config.cwd, a.folder), { recursive: true });
  // The chats use the coding tools, so tell them to just talk. Your own edits are kept.
  const chatRules = `You are NAME, chatting with someone who reads your answer on small smart glasses.
Answer in plain text under 60 words, answer first, no markdown. Just talk: do not create, change or run anything unless asked to.
`;
  for (const a of agents.filter((x) => x.chat)) for (const f of ['AGENTS.md', 'CLAUDE.md', 'GEMINI.md']) {
    const to = join(config.cwd, a.folder, f);
    if (!existsSync(to)) writeFileSync(to, chatRules.replace('NAME', a.name));
  }
  writeFileSync(join(config.cwd, 'opencode', 'opencode.json'), readFileSync(join(here, 'opencode-rules.json')));
  const secret = (id) => { try { return readFileSync(join(home, `${id}-token.txt`), 'utf8').replace(/^\uFEFF/, '').trim(); } catch { return ''; } };
  // Hearing runs on this computer. Answers and notes come from two small Hermes agents.
  const log = (who) => (what) => console.log(`${who}: ${what}`); // times and reasons, never words
  const ears = createEars({ log: log('listener'), dir: config.speech ?? join(home, 'speech'), prefer: config.listener, threads: config.threads, far: config.voice, ...(config.awake && { restMs: 12 * 3600_000 }) });
  const { answer = 'answer', notes = 'notes' } = config.hermes || {};
  const hermesHome = hermesProfiles();
  // A helper of its own for each job, so that one that hangs or tidies up never touches the others. Without it, the answering one does the job too.
  const helper = (job) => (existsSync(join(hermesHome, `g2${job}`)) ? `g2${job}` : answer);
  const noHermes = () => (config.hermes === false || !existsSync(join(hermesHome, answer)) || !existsSync(join(hermesHome, notes)) ? 'Hermes is not set up on this computer.' : '');
  const room = (name) => join(home, 'hermes', name); // our own folders, so cleaning up can only touch our own chats
  const hermesAnswers = () => createHermes({ log: log('hermes for answers'), profile: answer, cwd: room('class'), model: first.model, effort: first.model ? 'low' : undefined, conversations: 4, quick: 2, hedgeMs: 5000, warmUp: 'Latest words: Okay, so.' });
  // Without Hermes, as on a server, the free AI that answers writes the note too.
  const notesPrompt = () => readFileSync(join(here, 'prompts', 'notes.md'), 'utf8'), hermesNotes = () => createHermes({ log: log('hermes for notes'), profile: notes, cwd: room('notes'), conversations: config.fixWords ? 2 : 1 });
  const FIX = 'This is a cleaning job, not a note. Below are numbered subtitle lines from a live microphone. Fix only words that were clearly misheard, plus capitals and punctuation. Do not reword, shorten, add or answer anything. Reply only with the lines you changed, as: number: fixed line\n\n';
  const vault = config.vault ?? '', memory = createMemory({ vault });
  const store = createStore({ local: join(home, 'live'), vault, copy: config.notesCopy ? (x) => {
    // One Word copy for Google Drive. Never the word-for-word part, and never over an earlier one.
    if (!x.note) return;
    mkdirSync(config.notesCopy, { recursive: true });
    let name = noteName(x);
    for (let i = 2; existsSync(join(config.notesCopy, `${name}.docx`)); i++) name = `${noteName(x)} (${i})`;
    writeFileSync(join(config.notesCopy, `${name}.docx`), asDocx(x.note));
  } : undefined });
  const saved = store.recover();
  if (saved) console.log(`${saved} unfinished talk(s) from before are now in Obsidian.`);
  // The strong one: its own agent and its own folder, shared by "Ask strong" and a strong answer in Listen. Every question is a new conversation.
  const { first, more, strong: best } = minds(config);
  const direct = first.via === 'opencode', noAsk = () => (direct ? (opencodeCommand() ? '' : 'OpenCode is not on this computer.') : noHermes());
  const openCode = (m, more) => createOpenCode({ log: log(`opencode for ${m.id}`), dir: join(home, 'opencode', m.id), model: m.model, effort: m.effort, share: isFree(m.model) ? program : onPlan, restMs: isFree(m.model) ? awake : undefined, prompt: readFileSync(join(here, 'prompts', 'answer.md'), 'utf8'), ...more });
  const awake = config.awake ? 12 * 3600_000 : undefined; // a server does nothing else: what you ask first in the morning should not wait
  const program = direct ? oneOpenCode({ dir: join(home, 'opencode', 'free'), model: first.model }) : null, onPlan = direct && best ? oneOpenCode({ dir: join(home, 'opencode', 'plan'), model: best.model, prompt: readFileSync(join(here, 'prompts', 'answer.md'), 'utf8'), jobs: { notes: notesPrompt() } }) : null;
  const thinker = best && (direct ? openCode(best, { freshAfter: 1 }) : createHermes({ log: log(`hermes for ${best.id}`), profile: helper('strong'), cwd: room('strong'), model: best.model, effort: best.effort, freshAfter: 1 }));
  const plan = best && createPlan({ file: join(home, 'strong.json'), profile: answer, perDay: best.perDay });
  // Listen asks the same free AI as Ask, in a folder of its own; while that one is full, the same one on the plan answers (the user, 2027-01-01).
  const answerer = direct ? openCode({ ...first, id: 'listen' }, { conversations: 4 }) : hermesAnswers(), spare = direct && best ? openCode({ ...best, id: 'listen-spare' }, { conversations: 2 }) : null;
  const noter = direct && noHermes() ? openCode({ ...first, id: 'notes' }, { prompt: notesPrompt(), conversations: 1 }) : hermesNotes(), noteSpare = direct && best && noHermes() ? openCode({ ...best, id: 'notes-spare' }, { job: 'notes', prompt: notesPrompt(), conversations: 1 }) : null;
  const live = createLive({
    log: log('listen'), spare, noteSpare, strong: noAsk() ? null : thinker, plan, ...config.live, makeEar: ears.makeEar, answerer, noter, demo: makeDemo(), memory, store, ready: () => ears.ready() || noAsk(),
    fixer: config.fixWords ? { ask: (t, o) => noter.ask(FIX + t, o), warm() {} } : null,
  });
  store.later({ busy: () => { const x = live.view().live; return !!(x?.on || x?.finishing); }, log: console.log });
  const talk = createTalk({ ready: ears.ready, makeEar: ears.makeEar, warm: ears.warm, log: log('speaking') });
  const tor = config.tor === false ? null : createTor({ exe: process.platform === 'win32' ? join(home, 'tor', 'tor.exe') : '/usr/bin/tor', dir: join(home, 'tor') });
  // Browses the web for you, on the cheapest model that did it well. It reads pages through Tor, and gets nothing of yours but the question.
  const browse = createAsk({ log: log('browse'), id: 'browse', name: 'Browse', hermes: createHermes({ log: log('hermes for browse'), profile: helper('browse'), cwd: room('browse'), conversations: 2, ...config.browse }), ready: () => noHermes() || (tor?.can() ? '' : 'Tor is not on this computer yet.'), open: (q) => tor.page(q), prepare: () => tor.ready().catch(() => {}), ms: 180_000, callMs: 75_000 });
  const strong = best && createAsk({ log: log('ask'), id: 'strong', name: 'Ask strong', helper: browse, hermes: thinker, plan, store, memory, ready: noAsk, ms: 300_000 });
  // One chat, and you pick the AI. Another one (ChatGPT, once Hermes is signed in to it) is one more line in "models" in the private settings.
  const models = [{ ...first, hermes: direct ? openCode(first) : createHermes({ log: log(`hermes for ${first.id}`), profile: helper('ask'), cwd: room('ask'), model: first.model, effort: first.effort, hedgeMs: 0, ...config.ask }), ms: 90_000 },
    ...more.map((m) => ({ id: m.id, name: m.name, about: m.about, free: m.free, extra: m.extra, ms: 300_000, hermes: m.via ? openCode(m) : createHermes({ log: log(`hermes for ${m.id}`), profile: helper('ask'), cwd: room(`ask-${m.id}`), model: m.model, effort: m.effort ?? '' }) })),
    ...(best ? [{ id: best.id, name: best.name, about: best.about, hermes: thinker, plan, ms: 300_000 }] : [])].sort((a, b) => !!a.extra - !!b.extra); // the ones behind "More" last
  const ask = createAsk({ log: log('ask'), models, usage: plan, helper: browse, store, memory, ready: noAsk, near: () => (live.view().live?.on && !live.view().live.demo && answerer.free() ? answerer : null) });
  // The first time Hermes wakes after the computer itself started took 104 s, later 22 (HP, 2027-01-01). So do that one before anyone asks.
  if (uptime() < 600 && !config.awake) Promise.resolve(ask.warm()).catch(() => {});
  setInterval(() => ask.daily(), 10 * 60_000).unref();
  // A server has nothing else to do: its listener and its AI never sleep, so the first question of the day is as quick as the next.
  if (config.awake) { const stay = () => { if (!ears.ready()) ears.warm(); if (!noAsk()) Promise.resolve(ask.warm()).catch(() => {}); }; stay(); setInterval(stay, 3600_000).unref(); }
  // Hearing its name already wakes the helper, for an order in words our own rules do not know.
  let warmed = 0;
  const wake = createWake({ ready: ears.ready, makeEar: ears.makeEar, onName: () => { if (noAsk() || Date.now() - warmed < 60_000) return; warmed = Date.now(); ask.warm(); } });
  const relay = createRelay({
    ...config, live, talk, wake, ask, strong, browse, shelf: createShelf({ vault }), maps: createMaps(), tor, look: tor && createLook({ ready: () => tor.ready() }), torFirst: config.tor === 'first', site: join(here, 'app', 'dist'),
    // What a phone gets when it joins: this computer, and any other in devices.json with an address of its own.
    phoneDevices: () => [...(config.address ? [{ id: config.deviceId, name: config.deviceName, url: config.address, token: config.token }] : []),
      ...JSON.parse(existsSync(join(home, 'devices.json')) ? readFileSync(join(home, 'devices.json'), 'utf8') : '[]').filter((d) => d.id !== config.deviceId && d.token && /^https:/.test(d.url ?? ''))],
    // Off unless the private settings say so: true, or a T3 Code folder.
    t3: config.t3 ? createT3({ ...(typeof config.t3 === 'string' && { home: config.t3 }), pass: () => secret('t3') }) : null,
    terminalToken: (() => { try { return readFileSync(join(homedir(), '.even-terminal', 'token'), 'utf8').trim(); } catch { return ''; } })(), // optional: only for the older direct tools
    agents,
    loadSessions: () => (existsSync(chatFile) ? JSON.parse(readFileSync(chatFile, 'utf8')) : {}),
    saveSessions: (s) => writeFileSync(chatFile, JSON.stringify(s, null, 2)),
  });
  // Notes to and from a server of yours: { "to": "its name in ssh" } in the private settings of ONE computer at home. Off without it.
  if (config.bridge?.to) {
    let busy = false, last = ''; const far = overSsh(config.bridge.to, config.bridge.folder);
    const go = async () => {
      if (busy || live.view().live?.on || live.view().live?.finishing) return;
      busy = true; let said;
      try { const r = await round({ vault, far, file: join(home, 'bridge.json') }); said = r.home || r.far ? `${r.home} page(s) came home, ${r.far} went to the server` : ''; } catch (e) { said = e.message; }
      if (said && said !== last) log('notes bridge')(said);
      last = said; busy = false;
    };
    setTimeout(go, 30_000).unref(); setInterval(go, 5 * 60_000).unref();
  }
  // Stopping it politely also closes the listener and Hermes, and removes their chats.
  let leaving = false;
  const leave = async () => { if (leaving) return; leaving = true; ears.close(); await Promise.race([relay.close(), new Promise((r) => setTimeout(r, 20_000))]); process.exit(0); };
  for (const why of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) process.on(why, leave);
  if (process.send) process.on('message', (m) => { if (m === 'leave') leave(); });
  // Its keeper (hub.mjs) is gone: stop too, so Windows can start both again.
  if (process.send) process.on('disconnect', leave);
  // This program does one thing at a time. When something held it up for long (a full computer, a slow folder), the log says so.
  const lag = monitorEventLoopDelay({ resolution: 50 }); lag.enable();
  setInterval(() => { if (lag.max > 2e9) console.log(`held up for ${(lag.max / 1e9).toFixed(1)} s`); lag.reset(); }, 60_000).unref();
  relay.server.listen(config.port, '127.0.0.1', () => console.log(`${config.deviceName} relay is ready on port ${config.port} (this computer only).`));
}
