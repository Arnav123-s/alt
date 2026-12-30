// Asks through Tor, which runs on this computer (a SOCKS5 door on 127.0.0.1). Works like fetch. The name of the service is looked up
// by Tor too, never here. If Tor is not there the question fails: there is no other way out in this file.
import { spawn } from 'node:child_process'; import { existsSync, mkdirSync, writeFileSync } from 'node:fs'; import { join } from 'node:path';
import { Refuse } from './refuse.mjs'; import { address, reader } from './app/src/reader.mjs';
import net from 'node:net'; import tls from 'node:tls'; import https from 'node:https'; import { gunzipSync } from 'node:zlib';
const LIMIT = 20_000_000;
// "circle": questions with the same word share one path through Tor, others get a path of their own.
function through({ host, port, circle, tor, wait }) {
  return new Promise((ok, no) => {
    const s = net.connect(tor.port, tor.host ?? '127.0.0.1'); let step = 0, got = Buffer.alloc(0); const fail = (why) => { s.destroy(); no(new Error(why)); };
    s.setTimeout(wait, () => fail('Tor took too long.')); s.once('error', () => fail('Tor is not running.')); s.once('close', () => no(new Error('Tor closed the line.')));
    s.on('connect', () => s.write(Buffer.from([5, 1, 2])));
    s.on('data', function read(b) {
      got = Buffer.concat([got, b]);
      if (step === 0 && got.length >= 2) { if (got[0] !== 5 || got[1] !== 2) return fail('That is not Tor.'); got = got.subarray(2); step = 1; const u = Buffer.from(circle); s.write(Buffer.concat([Buffer.from([1, u.length]), u, Buffer.from([1, 120])])); }
      if (step === 1 && got.length >= 2) { if (got[1]) return fail('Tor said no.'); got = got.subarray(2); step = 2; const h = Buffer.from(host); s.write(Buffer.concat([Buffer.from([5, 1, 0, 3, h.length]), h, Buffer.from([port >> 8, port & 255])])); }
      if (step === 2 && got.length >= 5) { if (got[1]) return fail(`Tor could not reach the service (${got[1]}).`); const n = got[3] === 1 ? 10 : got[3] === 4 ? 22 : 7 + got[4]; if (got.length < n) return; s.off('data', read); s.setTimeout(0); s.removeAllListeners('close'); s.removeAllListeners('error'); ok(s); }
    });
  });
}
export function byTor({ port = 9250, host = '127.0.0.1', wait = 20_000 } = {}) {
  const kept = new Map();
  const agent = (name, circle) => { const id = `${name} ${circle}`; let a = kept.get(id); if (!a) { a = new https.Agent({ keepAlive: true, maxSockets: 8 }); a.createConnection = (o, done) => { through({ host: name, port: 443, circle, tor: { port, host }, wait }).then((socket) => { const t = tls.connect({ socket, servername: name }); t.once('secureConnect', () => done(null, t)); t.once('error', done); }, done); }; kept.set(id, a); } return a; };
  const get = (url, { method = 'GET', headers = {}, body, signal, circle, packed } = {}) => new Promise((ok, no) => {
    const u = new URL(url); if (u.protocol !== 'https:' || (u.port && u.port !== '443')) return no(new Error('Only locked connections (https).'));
    const data = body === undefined || body === null || body.length === 0 ? null : Buffer.from(body), type = headers['Content-Type'];
    const q = https.request(u, { method, agent: agent(u.hostname, circle ?? u.hostname), signal, headers: { 'User-Agent': headers['User-Agent'] ?? 'maps-for-glasses/1', Accept: '*/*', 'Accept-Encoding': 'gzip', ...(type && { 'Content-Type': type }), ...(data && { 'Content-Length': data.length }) } }, async (r) => {
      try { const parts = []; let n = 0; for await (const c of r) { if ((n += c.length) > LIMIT) throw new Error('Too much.'); parts.push(c); } let b = Buffer.concat(parts); if (!packed && r.headers['content-encoding'] === 'gzip') b = gunzipSync(b, { maxOutputLength: LIMIT * 4 }); ok(new Response([204, 304].includes(r.statusCode) ? null : b, { status: r.statusCode, headers: { 'Content-Type': r.headers['content-type'] ?? '', ...(r.headers.location && { Location: r.headers.location }), ...(packed && r.headers['content-encoding'] && { 'Content-Encoding': r.headers['content-encoding'] }) } })); } catch (x) { no(x); }
    });
    q.setTimeout(wait, () => q.destroy(new Error('The service took too long.'))); q.once('error', no); q.end(data);
  });
  return Object.assign(get, { stop: () => { for (const a of kept.values()) a.destroy(); kept.clear(); } });
}

// Only these questions, at the map services and the two places the web is searched. Any other page goes through page() below.
export const MAY = [['GET', 'https://photon.komoot.io', /^\/(api\/?|reverse)$/], ['GET', 'https://valhalla1.openstreetmap.de', /^\/(route|tile)$/], ['POST', 'https://valhalla1.openstreetmap.de', /^\/trace_attributes$/],
  ['GET', 'https://tiles.openfreemap.org', /^\/planet(\/[\w.-]+\/\d+\/\d+\/\d+\.pbf)?$/], ['POST', 'https://overpass-api.de', /^\/api\/interpreter$/], ['GET', 'https://api.transitous.org', /^\/api\/v\d+\/plan$/],
  ['GET', 'https://api.mwmbl.org', /^\/api\/v1\/search\/$/], ['GET', 'https://en.wikipedia.org', /^\/w\/api\.php$/]];
const KINDS = ['application/json', 'application/x-www-form-urlencoded'];
const allowed = (url, method) => { let to; try { to = new URL(url); } catch { return false; } return !to.username && !to.password && MAY.some(([m, host, path]) => m === method && host === to.origin && path.test(to.pathname)); };

// Tor itself. It runs only while Private Maps is used, and stops after a while without questions: a school or an office may
// not like it. It never carries anything for others, and only this computer can reach it. It stops when the hub stops.
export function createTor({ exe, dir, port = 9250, idleMs = 20 * 60_000, startMs = 45_000, get = byTor({ port, wait: 8000 }), run = spawn, log = console.log }) {
  let child = null, up = null, rest = null, closed = false;
  const stop = () => { clearTimeout(rest); up = null; const c = child; child = null; c?.kill(); };
  const used = () => { clearTimeout(rest); rest = setTimeout(() => { log('tor: stopped, not needed'); stop(); }, idleMs); rest.unref?.(); };
  const once = () => new Promise((ok, no) => {
    mkdirSync(dir, { recursive: true }); const at = (p) => p.replaceAll('\\', '/'), file = join(dir, 'torrc');
    writeFileSync(file, `SocksPort 127.0.0.1:${port} IsolateSOCKSAuth\nClientOnly 1\nExitPolicy reject *:*\nSafeLogging 1\nDataDirectory "${at(join(dir, 'data'))}"\n__OwningControllerProcess ${process.pid}\nLog notice stdout\n`);
    const c = child = run(exe, ['-f', file], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }), fail = (why) => { clearTimeout(t); if (child === c) { child = null; up = null; } c.kill(); no(new Error(why)); };
    const t = setTimeout(() => fail('Tor did not start in time.'), startMs); c.once('error', () => fail('Tor could not be started.')); c.once('exit', () => fail('Tor stopped.'));
    c.stdout.on('data', (b) => { if (/Bootstrapped 100%/.test(b)) { clearTimeout(t); ok(); } });
  });
  // The last one may still be closing: then the new one ends at once, so try again.
  const start = () => (up ??= (async () => { const from = Date.now(); for (let i = 0; ; i++) try { await once(); log(`tor: ready after ${Date.now() - from} ms`); return; } catch (x) { if (closed || i >= 3 || Date.now() - from > startMs) { up = null; log(`tor: ${x.message}`); throw new Refuse(503, 'Tor does not work on this computer now.'); } await new Promise((r) => setTimeout(r, 1500)); } })());
  return {
    can: () => existsSync(exe), on: () => !!child,
    async ready() { if (!existsSync(exe)) throw new Refuse(503, 'Tor is not on this computer.'); used(); await start(); return { ready: true }; },
    // One question, through Tor or not at all. What was asked is never written down.
    async ask({ url, method = 'GET', type, body }) {
      if (!allowed(url, method)) throw new Refuse(403, 'Only the map services.');
      if (body !== undefined && typeof body !== 'string') throw new Refuse(400, 'Bad request.');
      await this.ready();
      // No answer: once more, over another path through Tor.
      const go = (more) => get(url, { method, packed: true, ...(method === 'POST' && { body: body ?? '', headers: { 'Content-Type': KINDS.includes(type) ? type : KINDS[0] } }), ...more });
      const r = await go().catch(() => go({ circle: String(Math.random()) })).catch(() => { throw new Refuse(504, 'No answer through Tor.'); });
      return { raw: Buffer.from(await r.arrayBuffer()), service: r.status, type: r.headers.get('content-type') || 'application/octet-stream', packing: r.headers.get('content-encoding') };
    },
    // Any web page, as words. Always through Tor: so it can never reach this computer, or anything else in the house.
    async page({ url }) {
      let at = address(url); if (!at) throw new Refuse(400, 'That is not a web address.');
      await this.ready();
      for (let i = 0; i < 6; i++) {
        let r; const go = (circle) => get(at, { circle, headers: { 'User-Agent': 'Mozilla/5.0 (compatible; text reader for glasses)' } }), site = new URL(at).hostname;
        try { r = await go(site).catch(() => go(String(Math.random()))); } catch { throw new Refuse(504, `${site} did not answer.`); }
        if (r.status >= 300 && r.status < 400) { at = address(r.headers.get('location') ?? '', at); if (!at) throw new Refuse(502, 'The page leads nowhere.'); continue; }
        if ([401, 403, 429, 503].includes(r.status)) throw new Refuse(403, `${site} does not let Tor in.`);
        if (!r.ok) throw new Refuse(r.status === 404 ? 404 : 502, r.status === 404 ? 'There is no such page.' : `${site} has a problem (${r.status}).`);
        if (!/html|text\/plain/.test(r.headers.get('content-type') ?? '')) throw new Refuse(415, 'That is a file, not a page.');
        const p = reader(await r.text(), at); return { ...p, url: at };
      }
      throw new Refuse(502, 'The page keeps sending us on.');
    },
    close() { closed = true; stop(); get.stop?.(); },
  };
}
