// Real pages as pictures: Chrome on this computer, without a window, only through Tor. It starts when a page is opened and ends when
// you leave the page (or after a while without a touch). Each time it begins empty, and what it kept is thrown away.
// It is never signed in anywhere, types nothing, saves no file, and no address is written down.
import { spawn } from 'node:child_process'; import { existsSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import { Refuse } from './refuse.mjs'; import { address } from './app/src/reader.mjs'; import { SIZE } from './app/src/browse.mjs';
export const CHROME = [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA].filter(Boolean).map((d) => join(d, 'Google', 'Chrome', 'Application', 'chrome.exe'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// What an earlier Chrome could not throw away itself, because this program was killed in the middle.
const sweep = (dir = tmpdir()) => { for (const f of readdirSync(dir)) if (/^g2-look-\w{6}$/.test(f)) try { if (Date.now() - statSync(join(dir, f)).mtimeMs > 600_000) rmSync(join(dir, f), { recursive: true, force: true }); } catch {} };
// proxy: the only way out. Names are looked up there too, and this computer itself counts as "out": so a page cannot reach anything in the house.
// Spoken to over a private pipe, not a door on the network: when this program ends, the pipe closes and Chrome ends with it.
export async function chrome({ exe, proxy, run = spawn }) {
  const dir = mkdtempSync(join(tmpdir(), 'g2-look-')), waits = new Map(), hears = new Set(); let n = 0, rest = '', session, gone = false;
  const child = run(exe, ['--headless=new', '--remote-debugging-pipe', `--user-data-dir=${dir}`, ...(proxy ? [`--proxy-server=${proxy}`, '--proxy-bypass-list=<-loopback>', '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1', '--webrtc-ip-handling-policy=disable_non_proxied_udp', '--force-webrtc-ip-handling-policy=disable_non_proxied_udp', '--disable-quic'] : []),
    '--no-first-run', '--no-default-browser-check', '--no-pings', '--disable-sync', '--disable-extensions', '--disable-background-networking', '--disable-component-update', '--disable-default-apps', '--disable-gpu', '--mute-audio', '--hide-scrollbars', 'about:blank'], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'], windowsHide: true });
  const [, , , to, from] = child.stdio, ended = new Promise((r) => { const end = () => { if (gone) return r(); gone = true; for (const w of waits.values()) w.no(new Error('Chrome is gone.')); waits.clear(); r(); }; child.once('exit', end); child.once('error', end); });
  to.on('error', () => {}); from.on('error', () => {}); from.setEncoding('utf8');
  from.on('data', (t) => { const all = (rest + t).split('\0'); rest = all.pop(); for (const m of all) { const d = JSON.parse(m), w = waits.get(d.id); if (w) { waits.delete(d.id); d.error ? w.no(new Error(d.error.message)) : w.ok(d.result); } else for (const f of hears) f(d.method, d.params); } });
  const tell = (method, params = {}, own = false) => new Promise((ok, no) => { if (gone) return no(new Error('Chrome is gone.')); const id = ++n, t = setTimeout(() => { waits.delete(id); no(new Error('Chrome did not answer.')); }, 20_000); waits.set(id, { ok: (x) => { clearTimeout(t); ok(x); }, no: (x) => { clearTimeout(t); no(x); } }); to.write(`${JSON.stringify({ id, method, params, ...(!own && { sessionId: session }) })}\0`); });
  const close = async () => { if (!gone) { tell('Browser.close', {}, true).catch(() => {}); await Promise.race([ended, wait(3000)]); if (!gone) { child.kill(); await Promise.race([ended, wait(2000)]); } } for (let i = 0; i < 10; i++) try { rmSync(dir, { recursive: true, force: true }); return; } catch { await wait(300); } };
  try {
    const { targetInfos } = await tell('Target.getTargets', {}, true); session = (await tell('Target.attachToTarget', { targetId: targetInfos.find((x) => x.type === 'page').targetId, flatten: true }, true)).sessionId;
    await tell('Browser.setDownloadBehavior', { behavior: 'deny' }, true);
  } catch (x) { await close(); throw x; }
  return { tell, close, dir, pid: child.pid, hear: (f) => { hears.add(f); return () => hears.delete(f); }, gone: () => gone, run: async (expression) => { const r = await tell('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error('The page got in the way.'); return r.result.value; } };
}
// Run in the page. Bars that stick to the edge and boxes that lie over the text (cookies, "subscribe") are put away: nothing is accepted.
const TIDY = `(() => { const w = innerWidth, h = innerHeight, top = scrollY < 40; let hid = 0;
  for (const e of document.querySelectorAll('body *')) { const c = getComputedStyle(e); if (c.position !== 'fixed' && c.position !== 'sticky') continue; const r = e.getBoundingClientRect(), part = Math.max(0, Math.min(r.right, w) - Math.max(r.left, 0)) * Math.max(0, Math.min(r.bottom, h) - Math.max(r.top, 0)) / (w * h);
    if (c.position === 'fixed' ? part > 0.3 || (part > 0 && !top) || r.top > h / 2 : part > 0.02 && !top && r.top <= 1 && r.height < h) { c.position === 'fixed' ? e.style.setProperty('display', 'none', 'important') : e.style.setProperty('position', 'relative', 'important'); if (c.position !== 'fixed') e.style.setProperty('top', 'auto', 'important'); hid++; } }
  for (const e of [document.documentElement, document.body]) if (e && getComputedStyle(e).overflowY === 'hidden') e.style.setProperty('overflow-y', 'auto', 'important');
  return hid; })()`;
// Pictures that load when you get to them: wait for those, a moment at most.
const PICTURES = `(async () => { const until = Date.now() + 2500, waits = () => [...document.images].some((i) => { const r = i.getBoundingClientRect(); return r.width > 40 && r.bottom > 0 && r.top < innerHeight && (!i.complete || !i.naturalWidth) && (i.currentSrc || i.loading === 'lazy'); }); while (waits() && Date.now() < until) await new Promise((r) => setTimeout(r, 100)); await new Promise((r) => setTimeout(r, 120)); })()`;
const LOOK = `(() => { const seen = new Set(), things = [];
  for (const e of document.querySelectorAll('a[href],button,summary,[role=button],[role=tab]')) { if (things.length >= 18) break; const r = e.getBoundingClientRect(), x = r.left + r.width / 2, y = Math.max(1, r.top) + (Math.min(innerHeight - 1, r.bottom) - Math.max(1, r.top)) / 2; if (r.width < 4 || r.height < 4 || r.bottom < 4 || r.top > innerHeight - 4 || x < 0 || x > innerWidth) continue;
    const at = document.elementFromPoint(x, y); if (!at || !(e.contains(at) || at.contains(e))) continue;
    const label = (e.innerText || e.getAttribute('aria-label') || e.title || e.querySelector('img')?.alt || '').replace(/\\s+/g, ' ').trim().slice(0, 90), url = e.tagName === 'A' ? e.href : ''; if (!label || seen.has(label + url)) continue; seen.add(label + url); things.push({ label, url, x, y }); }
  return { title: document.title.slice(0, 120), url: location.href, y: Math.round(scrollY), end: scrollY + innerHeight >= document.documentElement.scrollHeight - 4, tall: document.documentElement.scrollHeight, words: document.body?.innerText.trim().length ?? 0, things }; })()`;
export function createLook({ exe = CHROME.find((f) => existsSync(f)), port = 9250, ready, idleMs = 3 * 60_000, make = chrome, log = console.log }) {
  let web = null, timer = null, asked = '', things = [], line = Promise.resolve(), status = 0, loading = false, want = 0, closed = false;
  const stop = async () => { clearTimeout(timer); const w = web; web = null; asked = ''; things = []; await w?.close(); };
  const used = () => { clearTimeout(timer); timer = setTimeout(() => { line = line.then(stop, stop); }, idleMs); timer.unref?.(); };
  const start = async () => {
    if (web && !web.gone()) return; await stop(); sweep(); await ready(); const w = await make({ exe, proxy: `socks5://127.0.0.1:${port}` });
    try {
      let main = ''; w.hear((m, p) => {
        if (m === 'Page.javascriptDialogOpening') w.tell('Page.handleJavaScriptDialog', { accept: false }).catch(() => {});
        else if (m === 'Page.frameNavigated' && !p.frame.parentId) main = p.frame.id;
        else if (m === 'Page.frameRequestedNavigation' || m === 'Page.loadEventFired') loading = m !== 'Page.loadEventFired';
        else if (m === 'Network.responseReceived' && p.type === 'Document' && (!main || p.frameId === main)) status = p.response.status;
      });
      for (const [m, p] of [['Page.enable'], ['Network.enable'], ['Emulation.setDeviceMetricsOverride', { ...SIZE, deviceScaleFactor: 1, mobile: true }], ['Emulation.setAutoDarkModeOverride', { enabled: true }], ['Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }, { name: 'prefers-reduced-motion', value: 'reduce' }] }],
        // A link that wants a new window stays in this one.
        ['Page.addScriptToEvaluateOnNewDocument', { source: `addEventListener('click', (e) => { const a = e.target.closest?.('a[target]'); if (a) a.target = '_self'; }, true); window.open = () => null;
          // Photos are made quieter: a bright one would dazzle, and costs battery.
          try { const s = new CSSStyleSheet(); s.replaceSync('img,video{filter:brightness(.55) contrast(1.3)!important}'); document.adoptedStyleSheets = [...document.adoptedStyleSheets, s]; } catch {}` }]]) await w.tell(m, p);
      if (closed) throw new Error('closed'); web = w;
    } catch (x) { await w.close(); throw x; }
  };
  const settle = async (ms) => { const until = Date.now() + ms; await wait(250); while (Date.now() < until) { const s = await web.run('document.readyState').catch(() => ''); if (s === 'complete' && !loading) break; await wait(150); } };
  const right = (now, site) => { if (address(now) && new URL(now).protocol === 'https:') return; throw new Refuse(502, `${site} has no locked connection.`); };
  // Everything about the page as it is now: one picture and what can be tapped on it.
  const see = async () => { await web.run(PICTURES).catch(() => {}); const s = await web.run(LOOK); things = s.things; const { data } = await web.tell('Page.captureScreenshot', { format: 'png' }); return { title: s.title, url: s.url, y: s.y, end: s.end, part: Math.min(100, Math.round(100 * (s.y + SIZE.height) / Math.max(1, s.tall))), things: things.map(({ label, url }) => ({ label, url: address(url) })), png: data }; };
  const goTo = async (url, y) => {
    const site = new URL(url).hostname.replace(/^www\./, ''); status = 0; loading = true; asked = '';
    const r = await web.tell('Page.navigate', { url }); if (r.errorText) throw new Refuse(504, r.errorText.includes('ABORTED') ? 'That is a file, not a page.' : `${site} did not answer.`);
    await settle(20_000); if ([401, 403, 429, 503].includes(status)) throw new Refuse(403, `${site} does not let Tor in.`); if (status >= 400) throw new Refuse(status === 404 ? 404 : 502, status === 404 ? 'There is no such page.' : `${site} has a problem (${status}).`);
    right(await web.run('location.href'), site); await wait(400); await web.run(TIDY); if (y) { await web.run(`scrollTo(0, ${y})`); await wait(250); await web.run(TIDY); } asked = url;
  };
  const work = async ({ url, y = 0, press }) => {
    const to = address(url); if (!to) throw new Refuse(400, 'That is not a web address.');
    y = Math.max(0, Math.min(200_000, Math.round(Number(y) || 0))); used(); await start();
    // It may have rested meanwhile, or show another page: then it goes there first.
    if (asked !== to) await goTo(to, y); else if (press === undefined) { await web.run(`scrollTo({ top: ${y}, behavior: 'instant' })`); await wait(250); await web.run(TIDY); await wait(80); }
    if (press !== undefined) { const t = things[press]; if (!t) throw new Refuse(409, 'That is not on the page any more.'); for (const type of ['mousePressed', 'mouseReleased']) await web.tell('Input.dispatchMouseEvent', { type, x: t.x, y: t.y, button: 'left', clickCount: 1 }); await wait(500); await settle(12_000); }
    const s = await see(); right(s.url, new URL(to).hostname); if (address(s.url) !== to && press !== undefined) asked = address(s.url); used(); return { ...s, url: asked || to };
  };
  return {
    can: () => !!exe && !closed, on: () => !!web, pid: () => web?.pid, tell: (...a) => web.tell(...a),
    // One at a time. When you swipe on before it is done, only the last wish counts.
    see(q) { const mine = ++want, r = line.then(async () => { if (mine !== want && q.press === undefined) throw new Refuse(409, 'Something newer was asked.'); try { return await work(q); } catch (x) { if (x instanceof Refuse) throw x; log(`look: ${x.message}`); await stop(); throw new Refuse(502, 'The page could not be shown.'); } }); line = r.catch(() => {}); return r; },
    leave() { want++; line = line.then(stop, stop); return line.then(() => ({ closed: true })); },
    async close() { closed = true; await stop(); },
  };
}
