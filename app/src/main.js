import { AppLocationAccuracy, AudioInputSource, ImageRawDataUpdate, waitForEvenAppBridge, CreateStartUpPageContainer, RebuildPageContainer, TextContainerUpgrade } from '@evenrealities/even_hub_sdk';
import { bad, best, start, view, update, screen, peek } from './core.mjs';
import { draw } from './draw.mjs';
import { tilesOf, tilesOfPage } from './picture.js';
import { apart, pointAt, prepare } from './nav.mjs';
import { MAP, PARTS, drawMap, mapOf, steps } from './minimap.mjs';
import { arrows } from './maps.mjs';
import { drawSign, signOf } from './sign.mjs';
import { corner, differs, evenly, glide, paceMs } from './glide.mjs';
import { LOW } from './minimap.mjs';
import { createMaps } from './mapsource.mjs'; import { browser, createWeb } from './browse.mjs';
import { hidden } from './place.mjs';
import { byPrivate, cornered } from './private.mjs';
import { LIMITS, createAgain, firm, persist } from './firm.mjs';
import { createSender } from './sound.mjs';
import { createSpeed, createSteady, deaf, placeAgain, placeNow } from './steady.mjs';
import settings from '../settings.json';

const KEY = 'g2hub';
const bridge = await waitForEvenAppBridge();
// Only for the checks and the film: be as slow as real glasses are over Bluetooth (?bluetooth). Not in the packed app.
if (import.meta.env.DEV && new URLSearchParams(location.search).has('bluetooth')) { const { detail } = await import('./detail.mjs'); for (const [name, ms] of [['updateImageRawData', 150], ['textContainerUpgrade', 59], ['rebuildPageContainer', 165]]) { const real = bridge[name].bind(bridge); bridge[name] = async (x) => { const more = x.containerName?.startsWith('map') ? detail(steps()) * 0.15 : 0; await new Promise((r) => setTimeout(r, ms + more)); const ok = await real(x); (window.g2writes ??= []).push([Date.now(), name, x.containerName ?? '', x.content ?? x.textObject?.map((t) => [t.containerName, t.content])]); return ok; }; } }
// A Bluetooth link that loses every seventh map picture (?bluetooth=losing).
if (import.meta.env.DEV && new URLSearchParams(location.search).get('bluetooth') === 'losing') { const real = bridge.updateImageRawData.bind(bridge); let n = 0; bridge.updateImageRawData = async (x) => (++n % 7 ? real(x) : 'sendFailed'); }
// The same for a microphone that takes a second to start (?slowmic).
if (import.meta.env.DEV && new URLSearchParams(location.search).has('slowmic')) { const real = bridge.audioControl.bind(bridge); bridge.audioControl = async (on, from) => { if (on) await new Promise((r) => setTimeout(r, 1000)); return real(on, from); }; }
// For check-stuck: words that get lost (lost), writes that hang (hang), a microphone that hangs (mic), all until it is switched off again.
if (import.meta.env.DEV) { globalThis.g2break = {}; const words = bridge.textContainerUpgrade.bind(bridge), sound = bridge.audioControl.bind(bridge); bridge.textContainerUpgrade = async (x) => (g2break.lost ? false : g2break.hang ? new Promise(() => {}) : words(x)); bridge.audioControl = async (...x) => (g2break.mic ? new Promise(() => {}) : sound(...x)); }
firm(bridge, LIMITS, (t) => console.info('glasses:', t));
const load = async () => { try { return JSON.parse(await bridge.getLocalStorage(KEY)) ?? {}; } catch { return {}; } };
const saved = await load();
if (import.meta.env.DEV && new URLSearchParams(location.search).has('hey')) { saved.hey = true; saved.browse = new URLSearchParams(location.search).has('browse'); } // for the voice checks: it is off until you turn it on
// On this computer the test server hands out the addresses. Installed on the phone, you fill them in once.
const setup = saved.devices ? {} : await fetch('setup.json', { cache: 'no-store' }).then((r) => r.json()).catch(() => ({}));
const devices = saved.devices ?? setup.devices ?? [];
let state = start({ ...settings, miles: /-(US|GB)$/.test(navigator.language), ...saved, devices: devices.length ? devices : [{ id: 'none', name: 'No computer' }] }, Date.now());
// For the checks: which picture to drive with (?car=streets), whatever the simulator still remembers.
if (import.meta.env.DEV && new URLSearchParams(location.search).has('car')) state = { ...state, carView: new URLSearchParams(location.search).get('car'), mapWords: '' };
let shown = null, swiped = 0;

// Screen updates run one at a time; only the newest one matters.
let queue = Promise.resolve(), waiting = false, later = null, read = {}, fading = null;
const READ_MS = 60_000, words = createAgain();
// Something did not arrive on the glasses: draw again, soon.
const redo = () => { const ms = words.lost(); if (ms) { clearTimeout(later); later = null; again(ms); } };
const NUMBERS = ['then', 'foot'], NUMBERS_MS = 3000, numbers = {};
// In a talk subtitles change at most three times a second and a growing answer less often: each change is sent over Bluetooth, and nobody
// reads faster. Subtitles go first, so they never wait behind an answer.
const PACE = { subtitles: 300, answer: 600 }, paced = {};
// Draw again after this long, or sooner if something else already asked for that.
let laterAt = 0; const again = (ms) => { const at = Date.now() + ms; if (later && laterAt <= at) return; clearTimeout(later); laterAt = at; later = setTimeout(() => { later = null; render(); }, ms); };
const render = () => { if (waiting) return; waiting = true; queue = queue.then(async () => { waiting = false; await paint(); }).catch((e) => console.error('draw failed', e?.message)); };
async function paint() {
  const t = new Date();
  state = { ...state, clock: `${t.getHours()}:${String(t.getMinutes()).padStart(2, '0')}` };
  const v = view(state);
  // An answer you have had time to read goes dim, so it does not glow in your view. Any touch or news lights it again.
  if (v.chat && !v.chat.said) { if (read.body !== v.body) read = { body: v.body, at: Date.now() }; const left = Math.max(read.at, state.since ?? 0) + READ_MS - Date.now(); v.quiet = left <= 0; clearTimeout(fading); if (left > 0) fading = setTimeout(render, left + 50); }
  const page = draw(v, state.layout);
  if (v.menu.length) page.menuObject = { menuItems: v.menu.map((m, i) => ({ itemName: m.label, itemID: i + 1 })) };
  let wrote = false, more = false, lostOne = false;
  // Only a different set of boxes needs a new page. Anything else just changes the words.
  const shape = JSON.stringify([v.menu.map((i) => i.label), page.textObject.map(({ content, textColor, ...t }) => t), page.imageObject]);
  if (!shown || shown.shape !== shape) {
    // After a reload the glasses still show our old page, so creating fails: take that page over.
    const ok = (!shown && await bridge.createStartUpPageContainer(new CreateStartUpPageContainer(page)) === 0) || await bridge.rebuildPageContainer(new RebuildPageContainer(page));
    if (v.map) tally.pages++;
    if (!ok) { console.warn('page refused', screen(state).name, page.containerTotalNum); redo(); return; }
  } else {
    for (const t of v.now ? page.textObject.toSorted((a, b) => (b.containerName === 'subtitles') - (a.containerName === 'subtitles')) : page.textObject) {
      const old = shown.page.textObject.find((o) => o.containerID === t.containerID);
      if (old.content === t.content && old.textColor === t.textColor) continue;
      if (lostOne) { Object.assign(t, { content: old.content, textColor: old.textColor }); continue; }
      // Only words that grow wait their turn: another answer, or a swipe, shows at once.
      const pace = v.now && PACE[t.containerName], early = pace ? (paced[t.containerName] ?? 0) + pace - Date.now() : 0;
      if (early > 0 && (t.containerName === 'subtitles' || t.content.startsWith(old.content.trimEnd().slice(0, 40)))) { Object.assign(t, { content: old.content, textColor: old.textColor }); again(early); continue; }
      if (pace) paced[t.containerName] = Date.now();
      // A new speed or time left can wait: only the numbers changed, and each change costs the map half a picture.
      const due = (numbers[t.containerID] ?? 0) + NUMBERS_MS - Date.now();
      if (v.map && NUMBERS.includes(t.containerName) && due > 0 && old.textColor === t.textColor && old.content.replace(/\d+/g, '0') === t.content.replace(/\d+/g, '0')) { t.content = old.content; again(due); continue; }
      // While the map moves, words go one at a time between two pictures: at a corner they all change, and the map would stand still for them.
      if (v.map && wrote) { Object.assign(t, { content: old.content, textColor: old.textColor }); more = true; continue; }
      wrote = true; numbers[t.containerID] = Date.now(); const sent = await bridge.textContainerUpgrade(new TextContainerUpgrade({ containerID: t.containerID, containerName: t.containerName, contentOffset: 0, contentLength: 0, content: t.content, textColor: t.textColor ?? 4 })).catch(() => false);
      // It did not arrive: remember that we do not know what is there now, so it is sent again. -1 is never a real brightness.
      if (sent === false) { t.textColor = -1; lostOne = true; }
    }
  }
  // A new page starts with an empty map.
  if (shown?.shape !== shape || !v.map) blank();
  if (shown?.shape !== shape) art.up = false;
  shown = { shape, page };
  if (lostOne) redo(); else words.fine();
  if (v.map) await paintMap();
  if (v.drawing) await paintDrawing(v.drawing, shape);
  if (more) soon(0);
  mirror(v);
}

// The drawing of the strong AI, sent once each time its page opens.
let art = { key: '', tiles: null, done: 0, page: '' }, sight = { n: 0, tiles: null };
const alike = (a, b) => a && a.length === b.length && a.every((x, i) => x === b[i]);
async function paintDrawing(d, page) {
  // The next part of a web page: what is still waiting of the last one is dropped, and a quarter that stays the same is not sent again.
  if (d.look && art.key !== `look ${d.look}`) { if (sight.n !== d.look) return; art = { key: `look ${d.look}`, tiles: sight.tiles, done: 0, page: art.page, up: art.up, on: art.on ?? [] }; }
  const key = d.look ? art.key : `${d.device} ${d.agent} ${d.talk ?? ''} ${d.n}`, say = (text) => { state = update(state, { type: 'note', text }).state; render(); };
  if (art.key !== key) {
    art = { key, tiles: null, done: 0, page };
    const mine = art, device = state.devices.find((x) => x.id === d.device);
    call(device, d.agent === 'live' ? `/api/live/drawing?${new URLSearchParams({ deviceId: d.device, n: d.n })}` : `/api/drawing?${new URLSearchParams({ deviceId: d.device, agent: d.agent })}`, null, 20_000).then(async ({ svg }) => { mine.tiles = await tilesOf(svg); if (art === mine) render(); }).catch((x) => { console.info('drawing', x?.message); if (art === mine) { art = { key: '', tiles: null, done: 0, page: '' }; if (view(state).drawing) { act({ type: 'swipe', by: -1 }); say('The drawing did not come'); } } });
    return;
  }
  if (art.page !== page || !art.up) { art.page = page; art.done = 0; art.up = true; art.on = []; }
  while (art.tiles && art.done < 4 && alike(art.on?.[art.done], art.tiles[art.done])) art.done++;
  // One picture at a time, and between two of them a tap still counts.
  if (!art.tiles || art.done >= 4) return;
  const mine = art, i = art.done, ok = /success/i.test(String(await limit(bridge.updateImageRawData(new ImageRawDataUpdate({ containerID: 30 + i, containerName: `draw${i}`, imageData: art.tiles[i] })), 6000)));
  if (ok) mine.on[i] = mine.tiles[i];
  if (mine !== art) return void setTimeout(render, 0);
  if (ok) { art.done++; art.tries = 0; } else if ((art.tries = (art.tries ?? 0) + 1) > 5) { art.done = 4; return; }
  setTimeout(render, ok ? 0 : 400);
}

// The street map: it glides on by itself between two positions (glide.mjs). On real glasses a picture takes about
// 0.15 s plus 0.15 ms for each byte left after packing (measured by g2-engine), so one picture with few edges in it moves best.
const canvas = Object.assign(document.createElement('canvas'), MAP), pen = canvas.getContext('2d', { willReadFrequently: true }), piece = Object.assign(document.createElement('canvas'), { width: MAP.width, height: MAP.height / PARTS }), TURNING = 3;
let sent = [], todo = [], late = 0, land = null, landing = 0, misses = 0, motion = null, names = new Map(), bending = false, beat = null, began = 0, fails = 0, hold = 0, lately = [];
// How the map really does on your glasses: only times and counts, never where you are. The computer writes one line a minute.
const none = () => ({ from: Date.now(), took: [], failed: 0, pages: 0, fixes: 0, off: 0 });
let tally = none();
function report() {
  const { from, took, ...n } = tally, s = Math.round((Date.now() - from) / 1000), device = state.devices.find((d) => state.status[d.id]?.online && state.status[d.id].can?.maps);
  if (s < 60) return;
  tally = none(); took.sort((a, b) => a - b);
  if (device && took.length) call(device, '/api/maps/smooth', { deviceId: device.id, seconds: s, pictures: took.length, middle: took[took.length >> 1], worst: took.at(-1), battery: state.battery ?? -1, ...n }).catch(() => {});
}
const blank = () => { sent = []; todo = []; clearTimeout(beat); };
const soon = (ms) => { clearTimeout(beat); beat = setTimeout(render, ms); };
const limit = (work, ms) => { let timer; return Promise.race([work, new Promise((r) => { timer = setTimeout(r, ms, 'no answer'); })]).finally(() => clearTimeout(timer)); };
const half = async (i) => { piece.getContext('2d').drawImage(canvas, 0, -i * piece.height); return new Uint8Array(await (await new Promise((r) => piece.toBlob(r, 'image/png'))).arrayBuffer()); };
// The still arrow of a drive: a new picture only when it looks different, and after a lost one the arrow of now, never an old one.
let sign = null;
async function paintSign() {
  sign = signOf(state, sign); const key = JSON.stringify(sign.look); if (sent[0]?.key === key) return;
  drawSign(pen, sign.look);
  const result = await limit(bridge.updateImageRawData(new ImageRawDataUpdate({ containerID: 20, containerName: 'map0', imageData: await half(0) })), 6000);
  if (/success/i.test(String(result))) { sent[0] = { key }; fails = 0; return; }
  console.info('map picture', String(result)); fails++; hold = Date.now() + (fails < 3 ? 150 : Math.min(30_000, 1000 * 2 ** (fails - 3))); soon(hold - Date.now());
}
async function paintMap() {
  const { nav, here } = state, t = Date.now();
  if (!nav?.route || !here) return;
  if (t < hold) return soon(hold - t);
  if (arrows(state)) return paintSign();
  if (!land) explore();
  const every = paceMs({ nav, battery: state.battery, mic: !!mic, bending });
  if (!todo.length) {
    const key = [nav.n, nav.zoom, nav.swiped, nav.route.total, nav.leg, nav.route.cameras?.length, nav.route.signs?.length, land?.lat, land?.lon, land?.part].join(), other = sent.length < PARTS || sent.some((x) => x.key !== key);
    if (!other && t - began < every) return soon(every - (t - began));
    if (motion?.id !== glide(null, state, t).id) names = new Map();
    motion = glide(motion, state, t, late);
    const old = [...sent.keys()].filter((i) => other || differs(motion, sent[i].motion)).sort((x, y) => sent[x].at - sent[y].at), turning = !other && sent.some((x) => Math.abs(((motion.heading - x.motion.heading + 540) % 360) - 180) > TURNING);
    bending = turning;
    if (!other && !old.length) { if (!motion.rest) soon(every); return; }
    names = drawMap(pen, mapOf(state, land, motion, names));
    // The half with your arrow first.
    for (const i of other || turning ? [...Array(PARTS).keys()].reverse() : old.slice(0, 1)) todo.push({ i, key, motion, png: await half(i) });
  }
  began = Date.now();
  const next = todo.shift(), { i, png, ...what } = next, result = await limit(bridge.updateImageRawData(new ImageRawDataUpdate({ containerID: 20 + i, containerName: `map${i}`, imageData: png })), 6000), took = Date.now() - began;
  if (!/success/i.test(String(result))) {
    // One picture that gets lost is sent again at once, and the old map stays. Only when it keeps failing, start over and wait longer each time.
    console.info('map picture', String(result)); tally.failed++;
    if (++fails < 3) todo.unshift(next); else blank();
    hold = Date.now() + (fails < 3 ? 150 : Math.min(30_000, 1000 * 2 ** (fails - 3)));
    return soon(hold - Date.now());
  }
  sent[i] = { ...what, at: Date.now() }; fails = 0; late = took / 1000; if (!tally.took.length) tally.from = Date.now(); tally.took.push(took); lately = [...lately.slice(-7), took]; report();
  // Words that changed go in between.
  soon(todo.length ? 0 : Math.max(5, every - took, evenly(lately) - took));
}
// The streets around you, a new piece every 300 metres.
async function explore() {
  const { nav, here } = state;
  if (!nav || !here || arrows(state) || Date.now() < landing || (land && !land.part && apart([here.lat, here.lon], [land.lat, land.lon]) < 300)) return;
  landing = Infinity; let again = 0;
  try { land = await askMaps('around', { lat: here.lat, lon: here.lon, by: nav.by }, 25000); again = land.part ? 3000 : 0; misses = 0; render(); } catch (x) { console.warn('streets', x.message); again = Math.min(20_000, 1500 * 2 ** misses++); }
  // Also when you stand still and no new position comes in.
  landing = again && Date.now() + again; if (again) setTimeout(explore, again + 20);
}
// Where you are. The phone is asked only while Maps is open or guiding you.
let watching = false, walking = null, fixed = 0;
const NO_PLACE = 'The phone did not say where you are. Allow location for the Even app.';
const position = (l) => (l && Number.isFinite(l.latitude) && Number.isFinite(l.longitude) ? { lat: l.latitude, lon: l.longitude, accuracy: l.accuracy, speed: l.speed, heading: l.heading } : null);
const arrive = (here) => { if (!here) return; fixed = Date.now(); tally.fixes++; tally.off = Math.max(tally.off, Math.round(here.accuracy ?? 0)); act({ type: 'here', here }); explore(); };
bridge.onAppLocationChanged((l) => { if (!walking) arrive(position(l)); });
async function watch(on) {
  if (on === watching) return;
  watching = on;
  if (on) { if (!await Promise.resolve(bridge.startAppLocationUpdates({ accuracy: AppLocationAccuracy.High, distanceFilter: 3, intervalMs: 1000 })).catch(() => false)) watching = false; } else await bridge.stopAppLocationUpdates();
}
// fresh: for saving a place. Twenty seconds ago you may have been round the corner.
async function whereNow(fresh = false) {
  if (!fresh && state.here && Date.now() - fixed < 20_000 && !walking) return state.here;
  const here = position(await bridge.getAppLocation({ accuracy: AppLocationAccuracy.High, timeoutMs: 12_000 }));
  if (!here) throw new Error(NO_PLACE);
  state = update(state, { type: 'here', here, now: Date.now() }).state; fixed = Date.now();
  return here;
}
// The pretend walk is over: forget Berlin, or the next real search would start there.
function wake() { if (!walking) return; clearInterval(walking); walking = null; fixed = 0; land = null; state = { ...state, here: null, hereOld: false }; }
function halt() { wake(); watch(false).catch(() => {}); }
async function way(e) {
  let route = null, why = '';
  wake();
  // Only for check-maps: a pretend drive on a motorway (?bluetooth=fast). Not in the packed app.
  const fast = import.meta.env.DEV && e.demo && new URLSearchParams(location.search).get('bluetooth') === 'fast';
  if (fast) e = { ...e, demo: { lat: 41.9190, lon: -87.6660 }, to: { ...e.to, lat: 41.9786, lon: -87.9048 } };
  try {
    if (!e.demo) await watch(true);
    const from = e.demo || await whereNow(), pace = fast ? 30 : e.by === 'drive' ? 13 : 5;
    route = await askMaps('route', { from, to: e.to, by: e.by, avoid: e.avoid, ...(e.by === 'drive' && from.speed > 3 && from.heading >= 0 && { heading: from.heading }) }, 25000);
    if (e.demo && state.nav?.n === e.n) {
      const path = prepare(route); let along = 0;
      clearInterval(walking); arrive(from);
      walking = setInterval(() => { const v = e.by === 'drive' && corner(path, along) - along < 35 ? 7 : pace; along += v; if (state.nav?.n !== e.n) return wake(); along = Math.min(along, path.total); arrive({ ...pointAt(path, along), speed: v }); }, 1000);
    }
  } catch (x) { why = x.message; }
  act({ type: 'way', n: e.n, route, why }); explore(); extras();
}
// Speed limits and cameras come after the directions are already there. Without them the way still works.
async function extras() {
  const route = state.nav?.route;
  // A way that was asked for openly is not asked about again once Private is on.
  if (state.nav?.by !== 'drive' || !route?.id || route.limits || (state.priv && route.via !== 'private')) return;
  try { act({ type: 'extras', id: route.id, ...await (route.via === 'private' ? quiet.extras(route) : route.via === 'phone' ? maps.extras(route) : call(state.devices.find((d) => d.id === route.via), '/api/maps/extras', { deviceId: route.via, id: route.id }, 25000)) }); } catch (x) { console.info('limits', x.message); }
}

// Maps needs no computer: the phone asks the free map services itself. When one of them does not answer the phone,
// a computer that is on asks it instead, for it is on another connection.
// With Private on it is another matter: see private.mjs.
const able = {}, SHAKY_FOR = 120_000; // which computers can pass a question to Tor, and when they last said so
// Right after the app starts nobody knows yet which computers are on. Wait for that, or the phone would ask openly.
async function met() { const end = Date.now() + 7000; while (Date.now() < end && state.devices.some((d) => d.url && !state.status[d.id])) await new Promise((r) => setTimeout(r, 50)); }
const readers = () => state.devices.filter((d) => able[d.id]?.first && (state.status[d.id]?.online || Date.now() - able[d.id].at < SHAKY_FOR)).map((d) => ({ ...d, shaky: !state.status[d.id]?.online })).sort((a, b) => a.shaky - b.shaky || able[b.id].first - able[a.id].first);
const secret = byPrivate({
  met, computers: readers,
  ready: (d, ms) => call(d, '/api/private/ready', { deviceId: d.id }, ms),
  async send(d, question, ms) {
    const r = await fetch(`${d.url}/api/private/ask`, { method: 'POST', signal: AbortSignal.timeout(ms), headers: { Authorization: `Bearer ${d.token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ deviceId: d.id, ...question }) }), status = Number(r.headers.get('X-Service'));
    if (!status) throw Object.assign(new Error((await r.json()).error), { once: r.status === 504 }); // the computer could not ask
    return new Response([204, 304].includes(status) ? null : await r.arrayBuffer(), { status });
  },
  told: (bare) => { if (bare !== state.bare) act({ type: 'bare', bare }); },
});
const secretMaps = createMaps({ fetch: secret, keep: 20, houses: false, patience: 10 }), quiet = hidden({ maps: secretMaps, get: secret, places: () => state.places });
const corners = cornered({ places: () => state.places, choose: quiet.choose, save: (place, more) => act({ type: 'corner', place, more }) });
// An app for everybody has to say who it is to the route service, which asks for that.
const maps = createMaps({ keep: 20, houses: false }), NAMED = { find: 'places', nearby: 'places', transit: 'trips' };
// Web: the search and Wikipedia by the phone itself (through Tor when Private is on). Another site does not let an app read it,
// so a computer does, always through Tor: the site sees neither the phone nor the house.
const web = createWeb({ ask: (url) => (state.priv ? secret(url) : fetch(url, { signal: AbortSignal.timeout(12000) })), async page(url) {
  await met(); let why = new Error('Only Wikipedia opens without a computer. This page needs one that is on.');
  for (const d of readers()) try { return await call(d, '/api/private/page', { deviceId: d.id, url }, 60_000); } catch (x) { why = x instanceof TypeError || x.name === 'TimeoutError' ? new Error('The computer did not answer. Try again.') : x; if (x.status && x.status < 503) throw x; }
  throw why;
} });
// A real page, with pictures: a computer opens it, through Tor, and only while you look at it. Sites that refused stay words until the app closes.
const refusing = new Set(), hostOf = (u) => new URL(u).hostname; let looking = null, looked = 0;
async function lookAt({ url, y = 0, press }) {
  const mine = ++looked, busy = () => mine !== looked; await met(); let why = new Error('This needs a computer that is on.');
  const can = readers().filter((d) => state.status[d.id]?.can?.look), order = [...can.filter((d) => d.id === looking?.id), ...can.filter((d) => d.id !== looking?.id)];
  for (const d of order) try {
    looking = d; const { png, ...look } = await call(d, '/api/private/look', { deviceId: d.id, url, y, press }, 60_000); if (busy()) return true;
    const tiles = await tilesOfPage(png); if (busy()) return true; sight = { n: sight.n + 1, tiles }; act({ type: 'looked', at: url, look: { ...look, n: sight.n } }); return true;
  } catch (x) { if (busy()) return true; why = x instanceof TypeError || x.name === 'TimeoutError' ? new Error('The computer did not answer. Try again.') : x; if (x.status && x.status < 502) break; }
  throw why;
}
// You left the page: the browser on the computer closes at once.
function leavePage() { if (!looking || state.stack.some((x) => x.name === 'webpage')) return; const d = looking; looking = null; looked++; call(d, '/api/private/leave', { deviceId: d.id }).catch(() => {}); }
async function askMaps(what, body, wait) {
  // Each way remembers who made it: only they can look up its speed limits.
  const by = (via, r) => ({ ...r, via, ...(r.others && { others: r.others.map((o) => ({ ...o, via })) }) });
  let why;
  if (state.priv) {
    try { if (['route', 'transit'].includes(what)) await corners(); const r = await quiet[what](body); return by('private', NAMED[what] ? { [NAMED[what]]: r } : r); } catch (x) { throw x.status || /hidden/.test(x.message) ? x : new Error('The map services did not answer. Try again.'); }
  }
  try { const r = await maps[what](body); return by('phone', NAMED[what] ? { [NAMED[what]]: r } : r); } catch (x) { why = x.status ? x : new Error('The map services did not answer. Try again.'); }
  if ([400, 404].includes(why.status)) throw why;
  for (const d of state.devices.filter((x) => state.status[x.id]?.online && state.status[x.id].can?.maps)) try { return by(d.id, await call(d, `/api/maps/${what}`, { ...body, deviceId: d.id }, wait)); } catch (x) { console.info('maps', d.id, x.message); }
  throw why;
}
async function call(device, path, body, wait = body ? 45000 : 6000) {
  const r = await fetch(device.url + path, { method: body ? 'POST' : 'GET', signal: AbortSignal.timeout(wait), headers: { ...(device.token && { Authorization: `Bearer ${device.token}` }), ...(body && { 'Content-Type': 'application/json' }) }, body: body && JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error);
  return j;
}
// Every second while something can change under your eyes; otherwise every 5 seconds, so the phone can rest in between.
const BUSY = ['chat', 'chatmenu', 'sessions', 'newchat', 'approvals', 'approve', 'tools', 'code'], SLOW_MS = 5000;
let polled = 0, told = {}; const AWAKE_MS = 9 * 60_000;
const steady = createSteady(), speed = createSpeed();
// The computer in use is remembered, so a page that starts again goes on with the same one.
function keepUsing() { if (JSON.stringify(state.using) === JSON.stringify(saved.using ?? {})) return; saved.using = state.using; bridge.setLocalStorage(KEY, JSON.stringify(saved)); }
const eager = () => BUSY.includes(screen(state).name) || Date.now() - touched < 10_000 || (mic && Date.now() - mic.reached > 2000) || state.devices.some((d) => state.status[d.id]?.agents?.some((a) => a.status === 'busy' || a.approval));
const asking = new Map(), rested = {}, known = () => state.devices.every((d) => !d.url || state.status[d.id]) || !!state.status[saved.using?.ask]?.online;
// Each computer is asked on its own: one that is off takes six seconds to say nothing, and must not hold up the one you use.
async function poll() {
  polled = Date.now();
  await Promise.all(state.devices.filter((d) => d.url && !asking.has(d.id) && !(rested[d.id] > Date.now())).map(async (d) => {
    asking.set(d.id, true);
    try { await askState(d); } finally { asking.delete(d.id); }
    if (known()) opened();
  }));
}
async function askState(d) {
  let value = { online: false };
  const asked = performance.now();
  try { const j = await call(d, '/api/state'); if (j.deviceId === d.id) able[d.id] = { first: j.can?.private ?? 0, at: Date.now() };
    if (j.deviceId === d.id) value = { online: true, ...j, took: performance.now() - asked, ms: speed(d.id, performance.now() - asked) }; } catch { /* shown as off */ }
  state = update(state, { type: 'status', device: d.id, value: steady(d.id, value, state.status[d.id]) }).state;
  // One that is really off is looked for every ten seconds.
  rested[d.id] = value.online || state.status[d.id]?.online ? 0 : Date.now() + 10_000;
  render();
}
function opened() {
  keepUsing();
  // The computer in use writes down that the page was opened (one that keeps being closed can be found), and wakes its AIs. After a
  // long break they sleep again, so your first tap wakes them once more.
  const use = best(state, 'ask'), at = screen(state).name, before = told[use.id];
  if (!state.status[use.id]?.online || (before && (at === 'map' || Date.now() - before < AWAKE_MS || Date.now() - touched > 10_000))) return;
  told[use.id] = at === 'map' ? 1 : Date.now(); // on a map nothing was woken yet
  call(use, '/api/page', { deviceId: use.id, model: state.model, again: !!before, at: at === 'chat' ? 'ask' : at === 'map' ? 'map' : /^live/.test(at) ? 'listen' : '' }).catch(() => {});
}
// A question gets a number of its own, so it can be sent again when the line drops without being asked twice.
const sendOnce = (device, what) => { const once = crypto.randomUUID(); return persist(() => call(device, '/api/send', { ...what, once }, what.pictures ? 45_000 : 15_000)); };
// Live listening. Each reply to a piece of sound also brings the newest words.
const me = crypto.randomUUID();
let mic = null; // { device, sender } while this page is feeding sound
const showLive = (device, value) => { state = update(state, { type: 'data', key: `live:${device.id}`, value, now: Date.now() }).state; render(); restMic(device, value?.live); };
// Paused, and no name to listen for: the microphone really goes off, which is what saves the battery.
function restMic(device, l) {
  const rest = !!l?.paused && !heyName();
  if (mic?.kind !== 'live' || mic.device.id !== device.id || !l?.on || rest === !!mic.rest) return;
  mic.rest = rest; mic.heard = Date.now(); bridge.audioControl(!rest, AudioInputSource.Glasses);
}
// ready: the computer's yes. Until then the sound waits here, so the microphone need not wait for it. on: it is on already.
async function micOn(device, kind = 'live', { ready, on } = {}) {
  if (mic?.kind === 'wake') await hush();
  if (mic) { if (kind === 'live' && mic.kind === 'live') return; throw new Error('The microphone is already in use'); }
  const post = async ({ pcm, seq, missed, since, you, them }) => {
    await ready;
    const q = new URLSearchParams({ deviceId: device.id, client: me, seq, missed, late: ((Date.now() - since) / 1000).toFixed(1), you, them });
    const r = await fetch(`${device.url}/api/${kind}/audio?${q}`, { method: 'POST', signal: AbortSignal.timeout(5000), headers: { Authorization: `Bearer ${device.token}`, 'Content-Type': 'application/octet-stream' }, body: pcm });
    const j = await r.json();
    // Another copy of this page feeds the talk now, as when the phone locks. It uses the same microphone, so leave that on.
    if (r.status === 409 && kind === 'live' && /^Another screen/.test(j.error)) { if (mic === own) { mic.sender.stop(); mic = null; lost = device; } return; }
    // Leave the microphone itself on: the other copy of this page uses the same one.
    if (r.status === 409 && kind === 'wake') { if (mic === own) { own.sender.stop(); mic = null; hears(null); awake(false); if (/^Another screen/.test(j.error)) away = true; } return; }
    if (r.status === 409 && mic !== own) return; // an old piece of sound, of a question that is over
    // The program on the computer started again in the middle of the talk, and knows nothing of it. You did not stop it, so it goes on.
    if (r.status === 409 && kind === 'live' && /^Not listening/.test(j.error) && await goOn(own)) throw new Error('once more'); // the same sound, now for the new talk
    if (r.status === 409) { micOff(own); if (kind === 'talk') state = update(state, { type: 'talk', value: null }).state; state = update(state, { type: 'note', text: j.error }).state; render(); return; }
    if (!r.ok) throw new Error(j.error);
    own.reached = Date.now();
    if (mic !== own && kind !== 'talk') return; // a late reply must not bring back what is over
    const heard = kind === 'live' ? j.live : j;
    if (kind === 'live') showLive(device, j);
    if (kind !== 'talk' && state.hey) { hears(heard?.hears ?? null); if (heard?.order && heard.order.n > own.order) { own.order = heard.order.n; touched = Date.now(); act({ type: 'order', text: heard.order.text }).then(() => console.info('order:', screen(state).name)).catch((x) => console.error('order', x?.message)); } }
    else if (state.talk?.phase === 'listening') { state = update(state, { type: 'talk', value: { ...state.talk, text: j.text } }).state; render(); }
  };
  const own = mic = { device, kind, sender: createSender(post, { mostS: kind === 'live' ? 15 : 30, ...(kind === 'talk' && { smallest: 3200 }) }), heard: Date.now(), reached: Date.now(), order: kind === 'live' ? state.data[`live:${device.id}`]?.live?.order?.n ?? -1 : -1 };
  if (!on && !await bridge.audioControl(true, AudioInputSource.Glasses)) { micOff(own); throw new Error('The microphone did not start'); }
  return own;
}
// Only when the computer has never heard of a talk: one that ended, here or in another copy of this page, stays ended.
async function goOn(own) {
  const { device } = own, was = state.data[`live:${device.id}`]?.live;
  if (!was?.on || (await call(device, '/api/live')).live || mic !== own) return false;
  const value = await call(device, '/api/live/start', { deviceId: device.id, client: me, name: heyName(), keep: was.kept !== false }, 8000);
  if (was.cues === false) await call(device, '/api/live/cues', { deviceId: device.id, client: me, on: false }).catch(() => {});
  if (mic === own) { own.order = -1; showLive(device, value); } else await call(device, '/api/live/stop', { deviceId: device.id, client: me }).catch(() => {}); // you stopped it meanwhile
  return true;
}
// Reopen a microphone that went quiet. The talk goes on.
async function micAgain() {
  if (!mic || mic.opening || mic.rest) return;
  const m = mic; m.opening = true; m.heard = Date.now();
  try { await bridge.audioControl(false); if (mic === m) await bridge.audioControl(true, AudioInputSource.Glasses); } catch (e) { console.error('microphone', e?.message); }
  m.opening = false;
}
// This page lost the talk to another copy. Take it back when that copy is gone (no sound arrives), or when the phone
// says this page is in front again. Never otherwise, or two copies would keep stealing it from each other.
let lost = null, joining = false, joinAt = 0, healAt = 0, untouched = true; // joinAt, healAt: not before then, so a microphone that will not start is not hammered
// The talk is on and hears nobody, and this page does not know why: the first try after a restart failed, or the microphone did not start.
function heal() {
  if (mic || lost || lent || joining || moving || state.talk || Date.now() < healAt) return;
  const d = deaf(state); if (!d) return;
  healAt = Date.now() + 4000; lost = d; rejoin(false);
}
async function rejoin(front) {
  if (!lost || mic || joining || (!front && Date.now() < joinAt)) return;
  const device = lost; joining = true;
  try {
    const now = await call(device, '/api/live');
    if (!now.live?.on) lost = null;
    else if (front || (!now.live.hearing && !now.live.paused)) { const value = await call(device, '/api/live/attach', { deviceId: device.id, client: me, name: heyName() }); lost = null; showLive(device, value); if (untouched && screen(state).name === 'home') { state = update(state, { type: 'resume', device: device.id, now: Date.now() }).state; render(); } await micOn(device); }
  } catch (x) { if (mic?.kind !== 'live') { lost = device; joinAt = Date.now() + 2000; } console.info('coming back', x.message); } finally { joining = false; }
}
// Only the one that opened the microphone may close it: a question you cancelled can end late, when the talk has it back.
function micOff(own = mic) { if (!own || mic !== own) return; const { kind } = own; own.sender.stop(); mic = null; hears(null); if (kind === 'wake') awake(false); bridge.audioControl(false); if (kind === 'talk') giveBack(); }
// "Hey Jarvis" while no talk is on. It keeps the microphone open, so it rests when it is not worth the battery: nearly empty,
// 15 minutes untouched, or on a route (the map needs the same Bluetooth). In a talk the talk itself listens for the name.
const REST_MS = 15 * 60_000, heyName = () => (state.hey ? state.name : undefined);
let waking = false, away = false, wakeAgain = 0, touched = Date.now();
function wakeBrowser() { if (state.browse && (screen(state).name === 'web' || /\b(?:brows|search|look (?:it |this |that )?up)/i.test(state.hears ?? '')) && Date.now() - woken > 240_000) { const on = browser(state, best); if (on) { woken = Date.now(); call(state.devices.find((d) => d.id === on.device), '/api/browse/ready', { deviceId: on.device }).catch(() => { woken = 0; }); } } }
const hears = (text) => { if (state.hears === text) return; state = update(state, { type: 'hears', text }).state; render(); wakeBrowser(); };
const awake = (on) => { if (state.awake === on) return; state = update(state, { type: 'awake', on }).state; render(); };
const mayWake = () => state.hey && !away && !state.talk && !lent && !lost && !joining && !moving && !(state.nav?.route && !state.nav.done) && !(state.battery !== null && state.battery <= LOW) && Date.now() - touched < REST_MS && !state.devices.some((d) => state.data[`live:${d.id}`]?.live?.on);
async function hush(keep) { const own = mic; own.sender.stop(); mic = null; hears(null); awake(false); call(own.device, '/api/wake/stop', { deviceId: own.device.id, client: me }).catch(() => {}); if (!keep) await bridge.audioControl(false); }
async function waitForName() {
  if (waking) return;
  if (mic) { if (mic.kind === 'wake' && (!mayWake() || mic.name !== state.name)) await hush(); return; }
  const device = state.devices.find((d) => d.id === best(state, 'talk').id && state.status[d.id]?.online && state.status[d.id].can?.wake);
  // Not before we know whether a talk is on: its microphone must stay its own.
  if (!device || !state.data[`live:${device.id}`] || !mayWake() || Date.now() < wakeAgain) return;
  waking = true;
  try {
    const name = state.name;
    await call(device, '/api/wake/start', { deviceId: device.id, client: me, name });
    if (mic || !mayWake()) return;
    const own = await micOn(device, 'wake'); own.name = name; if (mic === own) awake(true);
  } catch (x) {
    // A talk began in another copy of this page: show it, and take it over if that copy is gone.
    if (/^A talk is on/.test(x.message)) { lost = device; return showLive(device, await call(device, '/api/live')); }
    wakeAgain = Date.now() + 30_000; console.info('not waiting for the name:', x.message); } finally { waking = false; }
}
// One question to an AI, or a place for Maps, in the middle of a talk: Listen lends its microphone and gets it
// back right after. What you say to the other one stays out of the talk, which shows a short gap.
let lent = null;
// Waiting for the name had it on already: then it stays on, which saves the second it takes to start.
async function lend() { if (mic.kind === 'wake') { await hush(true); return true; } lent = mic.device; mic.sender.stop(); mic = null; await bridge.audioControl(false); }
function giveBack() { if (!lent) return; lost = lent; lent = null; rejoin(true); }
// Talking to one AI: words appear as you speak. They are sent when you lift your finger, or after you tap again.
let talkTimer = null, ranOut = false;
const setTalk = (value) => { state = update(state, { type: 'talk', value, settle: true, now: Date.now() }).state; render(); };
async function talk(device, e) {
  let own = null;
  const say = (what) => call(device, `/api/talk/${what}`, { deviceId: device.id, client: me }, what === 'finish' ? 30_000 : 12_000); // a listener that still has to wake takes its time, and your words are worth the wait
  clearTimeout(talkTimer);
  try {
    if (e.what === 'cancel') { if (mic?.kind === 'talk') micOff(); return void await say('cancel'); }
    if (e.what === 'start') {
      if (mic?.kind === 'talk') throw new Error('The microphone is already in use');
      // Both at once: one after the other took the way to the computer and the start of the microphone together.
      const from = Date.now(), ready = say('start'); ready.catch(() => {}); ranOut = false;
      own = await micOn(device, 'talk', { ready, on: mic ? await lend() : false });
      await ready;
      if (mic !== own) return;
      if (!state.talk) { micOff(own); return void await say('cancel'); }
      console.info(`microphone after ${Date.now() - from} ms`);
      talkTimer = setTimeout(() => {
        if (state.talk?.phase === 'starting') { act({ type: 'back' }); state = update(state, { type: 'note', text: 'The microphone did not start' }).state; render(); return; }
        talkTimer = setTimeout(() => { if (state.talk?.phase === 'listening') { ranOut = true; act({ type: 'tap' }); } }, 55_000);
      }, 5000);
      return;
    }
    if (mic?.kind === 'talk') { own = mic; bridge.audioControl(false); await own.sender.finish(); if (mic === own) { mic = null; giveBack(); } }
    if (state.talk?.phase !== 'checking') return;
    const { text } = await persist(() => say('finish'));
    if (state.talk?.phase !== 'checking') return;
    // A tap before you said anything is not the end of it: go on listening. After a minute of silence it does stop.
    if (!text && state.talk.send && !ranOut) { setTalk({ phase: 'starting', text: '' }); return void await talk(device, { ...e, what: 'start' }); }
    if (!text) throw new Error('I did not hear any words');
    // You lifted your finger on a question AI: that was your "send".
    if (state.talk.send) { setTalk(null); return void act({ type: 'send', device: e.device, agent: e.agent, text }); }
    setTalk({ phase: 'ready', text });
  } catch (x) {
    micOff(own); giveBack();
    if (state.talk) setTalk(null);
    throw x;
  }
}
async function live(device, e) {
  if (!e.what) return showLive(device, await call(device, '/api/live'));
  // While this page rested, a locked phone may have run a second copy that took over: take it back, so the first words count.
  if (e.what === 'pause' && !e.on && mic?.rest) await call(device, '/api/live/attach', { deviceId: device.id, client: me, name: heyName() });
  const had = e.what === 'stop' && mic?.kind === 'live';
  if (e.what === 'stop') micOff();
  try { showLive(device, await call(device, `/api/live/${e.what}`, { deviceId: device.id, client: me, name: heyName(), demo: e.demo, keep: e.keep, on: e.on, text: e.text, strong: e.strong, ...(e.what === 'help' && along()) })); }
  // It could not stop, as when the note cannot be removed: then the talk is still on, and must still hear.
  catch (x) { if (had) { lost = device; rejoin(true); } throw x; }
  if (e.what === 'start' && !e.demo) await micOn(device);
}
// The computer that was listening is gone (off, asleep, no line) for a while, and another can listen: carry on there.
// The first one keeps what it heard and finishes its own note, so a talk can end up as two notes, but nothing is lost.
const GONE_MS = 15_000;
let moving = false, left = null;
async function moveTalk() {
  // The one we left is back: let it finish its part of the note now.
  if (left && state.status[left.id]?.online && mic?.device !== left) { const back = left; left = null; call(back, '/api/live/stop', { deviceId: back.id, client: me }).catch(() => {}); }
  if (moving || mic?.kind !== 'live' || mic.rest || (state.status[mic.device.id]?.online !== false && !bad(state, mic.device)) || Date.now() - mic.reached < GONE_MS) return;
  const from = mic.device, was = state.data[`live:${from.id}`]?.live, to = state.devices.find((d) => d.id !== from.id && state.status[d.id]?.online && state.status[d.id].can?.talk);
  if (!to) return;
  moving = true;
  try {
    const value = await call(to, '/api/live/start', { deviceId: to.id, client: me, name: heyName(), keep: was?.kept !== false }, 8000);
    // It may have come back, or been stopped by you, while the other one was starting.
    if (mic?.device !== from || Date.now() - mic.reached < GONE_MS) { await call(to, '/api/live/keep', { deviceId: to.id, client: me, on: false }); return void await call(to, '/api/live/stop', { deviceId: to.id, client: me }); }
    if (was?.cues === false) await call(to, '/api/live/cues', { deviceId: to.id, client: me, on: false }).catch(() => {});
    left = from; micOff(); state = update(state, { type: 'moved', from: from.id, to: to.id, value }).state;
    state = update(state, { type: 'note', text: `${from.name} is gone. Now on ${to.name}` }).state; render();
    setTimeout(() => { state = update(state, { type: 'note', text: '' }).state; render(); }, 4000);
    await micOn(to);
  } catch (x) { console.info('moving', x.message); } finally { moving = false; }
}
// The page may be reloaded in the middle of a class: carry on with it.
async function resumeLive() {
  // Two can be on if the talk moved from one to the other: the one that heard you last is the right one.
  const found = await Promise.all(state.devices.filter((x) => x.url).map(async (d) => ({ d, now: await call(d, '/api/live').catch(() => null) })));
  for (const { d, now } of found.filter((x) => x.now?.live?.on).toSorted((a, b) => b.now.live.hearing - a.now.live.hearing || b.now.live.id.localeCompare(a.now.live.id))) {
    try {
      showLive(d, await call(d, '/api/live/attach', { deviceId: d.id, client: me, name: heyName() }));
      if (screen(state).name !== 'chat') state = update(state, { type: 'resume', device: d.id, now: Date.now() }).state; // you were in Ask: stay there
      render();
      if (!now.live.demo) await micOn(d);
      return;
    } catch { /* that computer is off */ }
  }
}
let livePolling = false;
async function pollLive() {
  // On the first screen, look once, so that opening Listen can go straight to listening.
  const at = screen(state), does = best(state, 'talk'), first = at.name === 'home' && state.status[does.id]?.online && !state.data[`live:${does.id}`];
  // A talk without our microphone (the demo, or a note being finished) can end by itself while you are elsewhere.
  const going = state.devices.find((d) => { const l = state.data[`live:${d.id}`]?.live; return l?.on || l?.finishing; });
  const on = first || ['live', 'liveview', 'livenotes', 'livedo'].includes(at.name) ? state.devices.find((d) => d.id === (first ? does.id : at.device)) : going;
  if (!on || !on.url || (mic && mic.kind !== 'wake' && !mic.rest) || livePolling) return;
  livePolling = true;
  try { const now = await call(on, '/api/live'); if (mic?.rest) mic.reached = Date.now(); showLive(on, now); } catch { /* shown as off by the normal check */ }
  livePolling = false;
}
// Rest on a chat in the list for a moment, and its last words are fetched for the right side.
let resting;
function look() { clearTimeout(resting); if (peek(state)) resting = setTimeout(() => { const e = peek(state); if (e) run(e); }, 500); }
// Where you are going is kept on the phone, so a restart of the app in the middle does not lose the way.
let kept = '';
function keepRoute() {
  const { nav } = state, on = nav && !nav.demo && !nav.done, now = on ? `${nav.n} ${nav.leg}` : '';
  if (now === kept) return;
  kept = now; saved.nav = on ? { to: nav.to, by: nav.by, device: nav.device, trip: nav.trip, leg: nav.leg, since: Date.now() } : null;
  bridge.setLocalStorage(KEY, JSON.stringify(saved));
}
// The same for a chat with Ask. Every five minutes is enough: it only has to be younger than half an hour.
let place = saved.at ? '-' : '';
function keepPlace() {
  const at = placeNow(state.stack, Date.now()), now = at ? `${at.device} ${at.agent} ${Math.floor(at.since / 300_000)}` : '';
  if (now === place) return;
  place = now; saved.at = at; bridge.setLocalStorage(KEY, JSON.stringify(saved));
}
let dueTimer = null;
let warmed = 0, woken = 0;
async function act(event) {
  const r = update(state, { now: Date.now(), ...event });
  state = r.state;
  keepRoute(); keepPlace(); render(); leavePage();
  // Maps is open with Private on: Tor gets going now and stays, so no question waits for it.
  if (((state.priv && ['maps', 'nearby', 'places', 'trips', 'map', 'mapdo', 'saved', 'placedo', 'label', 'web', 'webfound', 'webpage'].includes(screen(state).name)) || (!state.plain && ['web', 'webfound'].includes(screen(state).name))) && Date.now() - warmed > 240_000) { warmed = Date.now(); secret.warm(); }
  // The same for the AI that browses: it needs a moment to start, so it starts when you open Web, or when you begin to ask for it.
  wakeBrowser();
  // What is about to happen, unless you tap it away first.
  clearTimeout(dueTimer); if (state.due) dueTimer = setTimeout(() => act({ type: 'due' }).catch((x) => console.error('due', x?.message)), Math.max(0, state.due.at - Date.now()));
  if (event.type === 'swipe') look();
  if (r.effect) return run(r.effect);
}
async function run(e) {
  if (e.keep && typeof e.keep === 'object') { Object.assign(saved, e.keep); bridge.setLocalStorage(KEY, JSON.stringify(saved)); }
  if (e.do === 'exit') return void bridge.shutDownPageContainer(e.now ? 0 : 1);
  if (e.do === 'save') { const { do: _, ...what } = e; Object.assign(saved, what); if (('hey' in what || 'name' in what) && mic?.kind === 'live') { const on = mic.device; call(on, '/api/live/attach', { deviceId: on.id, client: me, name: heyName() }).then((v) => showLive(on, v)).catch(() => {}); } return void bridge.setLocalStorage(KEY, JSON.stringify(saved)); }
  if (e.do === 'arrived') { halt(); return; }
  if (e.do === 'watch') { wake(); await watch(true); return explore(); }
  if (e.do === 'unhear') { const own = mic; if (own && own.kind !== 'talk') call(own.device, `/api/${own.kind}/cancel`, { deviceId: own.device.id, client: me }).catch(() => {}); return; }
  const device = state.devices.find((d) => d.id === e.device);
  // You said it in other words: an AI picks the order it means, or it is a question.
  if (e.do === 'order') { let say = ''; try { ({ say } = await call(device, '/api/order', { deviceId: e.device, text: e.text }, 28_000)); } catch (x) { console.info('order', x.message); } return act({ type: 'order', text: say || e.text, sure: true, n: e.n }); }
  if (e.do === 'way') return way(e);
  if (e.do === 'extras') return extras();
  // The place is where the phone is now. Not from a rough position.
  if (e.do === 'spot') {
    try { const here = await whereNow(true); if (here.accuracy > 60) throw new Error('Your position is too rough here. Try near a window.'); act({ type: 'spot', here, home: e.home, tag: e.tag }); if (state.priv) await corners(); } catch (x) { act({ type: 'said', note: x.message }); }
    return;
  }
  if (e.do === 'trips') {
    let value;
    try { value = (await askMaps('transit', { from: await whereNow(), to: e.to }, 30000)).trips; } catch (x) { value = x.message; }
    state = update(state, { type: 'data', key: `trips:${e.device}`, value }).state;
    return render();
  }
  if (e.do === 'webfind' || e.do === 'webopen') {
    const find = e.do === 'webfind', plain = (x) => (x instanceof TypeError || x.name === 'TimeoutError' ? 'No answer. Check the internet and try again.' : x.message);
    // The page as it looks, if a computer can. If not, its words.
    let less = '';
    if (!find && !(e.plain ?? state.plain) && !refusing.has(hostOf(e.url)) && readers().some((d) => state.status[d.id]?.can?.look)) try { if (await lookAt(e)) return; } catch (x) { if (/let Tor in/.test(x.message)) refusing.add(hostOf(e.url)); less = 'Only the words this time'; }
    let got; try { got = find ? { list: await web.find(e.text) } : await web.open(e.url); } catch (x) { got = { why: plain(x) }; }
    return void act(find ? { type: 'webfound', text: e.text, ...got } : { type: 'webread', page: { ...got, url: e.url } }).then(() => { if (less && !got.why) act({ type: 'said', note: less }); });
  }
  // Your notes, from the computer that has them. Finding one in other words may first have to wake an AI.
  if (e.do === 'notes') {
    const { what, id, text } = e, d = state.devices.find((x) => x.id === e.device); let got;
    try { got = { value: await persist(() => (what === 'find' ? call(d, '/api/notes/find', { deviceId: d.id, text }, 60_000) : call(d, what === 'read' ? `/api/note?deviceId=${encodeURIComponent(d.id)}&id=${encodeURIComponent(id)}` : `/api/notes?deviceId=${encodeURIComponent(d.id)}`, undefined, 25_000)), { tries: 2 }) }; }
    catch (x) { got = { why: x instanceof TypeError || x.name === 'TimeoutError' ? `${d.name} does not answer. Try again.` : x.message }; }
    return void act({ type: 'notes', what, id, text, ...got });
  }
  if (e.do === 'look') { try { await lookAt(e); } catch (x) { act({ type: 'said', note: x.message }); } return; }
  if (e.do === 'places') {
    let value;
    try { value = (await askMaps(e.kind ? 'nearby' : 'find', { text: e.text, kind: e.kind, ...await whereNow() }, 25000)).places; } catch (x) { value = x.message; }
    state = update(state, { type: 'data', key: `places:${e.device}`, value }).state;
    return render();
  }
  // What was said earlier in this chat, once it has grown. Without an answer nothing is lost: the next turn asks again.
  if (e.do === 'thread') {
    let list = []; try { list = (await call(device, `/api/chat/thread?${new URLSearchParams({ deviceId: e.device, agent: e.agent })}`, null, 10_000)).turns; } catch {}
    state = update(state, { type: 'data', key: `thread:${e.device}:${e.agent}`, value: { of: e.of, list } }).state;
    return render();
  }
  if (e.do === 'sessions' || e.do === 'history') {
    const key = [e.do, e.device, e.agent, e.id].filter(Boolean).join(':');
    let value;
    try {
      const q = new URLSearchParams({ agent: e.agent, ...(e.id && { id: e.id }) });
      const j = await call(device, `/api/${e.do}?${q}`, null, 25000);
      value = e.do === 'sessions' ? j.sessions : j.history.reverse().map((m) => `${m.role === 'user' ? 'You' : 'AI'}: ${m.text}`).join('\n\n') || 'Nothing to show.';
    } catch (x) { value = x instanceof TypeError || x.name === 'TimeoutError' ? `${device.name} is not answering.` : x.message; }
    state = update(state, { type: 'data', key, value }).state;
    look();
    return render();
  }
  if (e.do === 'choices') {
    let value;
    try { value = (await call(device, '/api/choices', null, 25000)).choices; } catch (x) { value = x instanceof TypeError || x.name === 'TimeoutError' ? `${device.name} is not answering.` : x.message; }
    state = update(state, { type: 'data', key: `choices:${e.device}`, value, now: Date.now() }).state;
    return render();
  }
  let note;
  try {
    note = e.do === 'send' ? 'Sending...' : e.do === 'live' && e.what === 'help' ? 'Asking...' : e.do === 'talk' ? e.say ?? '' : 'One moment...';
    state = update(state, { type: 'note', text: note }).state; render();
    if (e.do === 'talk') { await talk(device, e); note = e.say ?? ''; }
    if (e.do === 'live') { await live(device, e); note = ''; }
    if (e.do === 'send') note = (await sendOnce(device, { deviceId: e.device, agent: e.agent, from: e.from, ...(e.agent === 'ask' && { model: e.model ?? state.model, better: e.better, note: e.note, ...along() }), text: e.text, fresh: e.fresh, sessionId: e.session })).fresh ? 'Started a new chat' : '';
    if (e.do === 'start') { const { do: _, device: deviceId, ...what } = e; const { session } = await call(device, '/api/start', { ...what, deviceId }); state = update(state, { type: 'started', session, now: Date.now() }).state; note = ''; }
    if (e.do === 'new') { await call(device, '/api/new', { deviceId: e.device, agent: e.agent, model: state.model, stay: e.stay }); note = e.stay ? '' : 'New chat'; }
    if (e.do === 'chat') { await call(device, `/api/chat/${e.what}`, { deviceId: e.device, agent: e.agent }); note = { save: 'Saved in Obsidian', halt: 'Stopped' }[e.what] ?? 'Deleted'; }
    if (e.do === 'open') { await call(device, '/api/open', { deviceId: e.device, agent: e.agent, sessionId: e.id }); note = 'Session opened'; }
    if (e.do === 'answer') { await call(device, '/api/answer', { deviceId: e.device, agent: e.agent, requestId: e.requestId, choice: e.choice }); note = { allow: 'Allowed once', always: 'Allowed', deny: 'Denied' }[e.choice]; }
  } catch (x) {
    note = x instanceof TypeError || x.name === 'TimeoutError' ? `${device.name} is not answering` : x.message;
    if (e.do === 'start') state = update(state, { type: 'notstarted', now: Date.now() }).state;
  }
  state = update(state, { type: 'note', text: note }).state;
  render(); poll();
  if (note) setTimeout(() => { if (state.note === note) { state = update(state, { type: 'note', text: '' }).state; render(); } }, 3000);
}

bridge.onEvenHubEvent((e) => {
  if (e.audioEvent) {
    if (mic) { mic.heard = Date.now(); mic.sender.add(e.audioEvent.audioPcm, e.audioEvent.speakerRole); }
    // The microphone takes about a second to start: say "Listening" only once it hears.
    if (mic?.kind === 'talk' && state.talk?.phase === 'starting' && e.audioEvent.audioPcm?.length) { state = update(state, { type: 'talk', value: { ...state.talk, phase: 'listening' } }).state; render(); }
    return;
  }
  touched = Date.now(); if (e.sysEvent?.eventType !== 5) away = false; if (![4, 5].includes(e.sysEvent?.eventType)) untouched = false;
  if (e.menuItemClickEvent) { const item = view(state).menu[(e.menuItemClickEvent.itemID ?? 0) - 1]; return void (item && act({ type: 'menu', label: item.label })); }
  const type = e.sysEvent?.eventType ?? e.textEvent?.eventType ?? e.listEvent?.eventType ?? 0;
  // Even's own popups, a phone notification and maybe the lock also say "enter" and "exit": look, and carry on.
  if (type === 4 || type === 5) { if (mic && Date.now() - mic.heard > 2000) micAgain(); if (type === 4) rejoin(true); return void poll(); }
  // You really closed the app: finish the note now, and do not open on the old route next time.
  if (type === 7) { const at = mic?.kind === 'live' ? mic.device : lent; lent = null; micOff(); if (saved.nav || saved.at) { saved.nav = saved.at = null; bridge.setLocalStorage(KEY, JSON.stringify(saved)); } if (at) call(at, '/api/live/stop', { deviceId: at.id, client: me }).catch(() => {}); return; }
  if (type === 3) return void act({ type: 'back' });
  if (type === 9 || type === 10) return void act({ type: type === 9 ? 'hold' : 'lift' });
  if (type > 3) return; // anything else is not a tap
  // On real glasses one long swipe can count twice, and end in a stray tap.
  const since = Date.now() - swiped;
  if (type === 1 || type === 2) { if (since < 200) return; swiped = Date.now(); } else if (since < 350) return;
  act(type === 1 || type === 2 ? { type: 'swipe', by: type === 2 ? 1 : -1 } : { type: 'tap' });
});

// The phone page: type a message to the AI that is open on the glasses, or the place you want to go in Maps.
const $ = (id) => document.getElementById(id);
function mirror(v) { if (document.hidden) return; $('where').textContent = `${v.title}`; $('text').textContent = v.chat?.asked ? `You: ${v.chat.asked}\n\n${v.body}` : v.now ? [v.now.cue, v.now.title, v.now.answer, v.now.subs?.join('\n')].filter(Boolean).join('\n') : v.map ? [v.map.when, v.map.step, late ? `One map picture takes ${late.toFixed(2)} s` : ''].filter(Boolean).join('\n') : [v.about, v.body].filter(Boolean).join('\n'); const at = screen(state).name; $('ask').hidden = !(['chat', 'maps', 'web', 'label', 'notes', 'note'].includes(at) || inTalk()); $('pictures').hidden = !takesPictures(); $('message').placeholder = { maps: 'Type a place or an address', web: 'Type what to find, or an address', notes: 'Type which note you want', note: 'Ask about this note', liveview: 'Type a question', livedo: 'Type a question' }[at] ?? 'Type a message'; }
// Pictures from the phone go with what you type, in Ask and in Listen. They are made small here, which also takes the place where they were made out of them.
const inTalk = () => { const at = screen(state); return ['liveview', 'livedo'].includes(at.name) && !!state.data[`live:${at.device}`]?.live?.on; };
const takesPictures = () => inTalk() || (screen(state).name === 'chat' && screen(state).agent === 'ask');
const SIDE = 1280, MOST = 3; let chosen = [], leaving = [];
const along = () => { const pictures = leaving; leaving = []; return pictures.length ? { pictures } : {}; };
function showChosen() {
  $('chosen').replaceChildren(...chosen.map((data, i) => { const b = document.createElement('button'), img = new Image(); b.type = 'button'; b.title = 'Take it away'; img.src = `data:image/jpeg;base64,${data}`; img.alt = `Picture ${i + 1}`; b.append(img, '\u00d7'); b.addEventListener('click', () => { chosen.splice(i, 1); showChosen(); }); return b; }));
  $('told').textContent = chosen.length ? 'They go to the AI you ask. This app does not keep them.' : '';
}
async function addPicture(url) {
  try {
    if (chosen.length >= MOST) throw new Error(`At most ${MOST} pictures at once.`);
    const img = new Image(); img.src = url; await img.decode();
    const k = Math.min(1, SIDE / Math.max(img.naturalWidth, img.naturalHeight)), c = Object.assign(document.createElement('canvas'), { width: Math.round(img.naturalWidth * k), height: Math.round(img.naturalHeight * k) }), pen = c.getContext('2d');
    pen.fillStyle = '#fff'; pen.fillRect(0, 0, c.width, c.height); pen.drawImage(img, 0, 0, c.width, c.height);
    chosen.push(c.toDataURL('image/jpeg', 0.8).split(',')[1]); showChosen();
  } catch (x) { $('told').textContent = /At most/.test(x.message) ? x.message : 'That picture could not be read.'; }
}
// The Even app has its own way to the photos and the camera. Where it is missing, the one of the browser.
const pick = (how) => async () => {
  let got; try { got = await bridge[how](); } catch { return $('file').click(); }
  if (got?.base64) await addPicture(/^data:/.test(got.base64) ? got.base64 : `data:${got.mimeType || 'image/jpeg'};base64,${got.base64}`);
};
$('photo').addEventListener('click', pick('pickImageFromAlbum')); $('camera').addEventListener('click', pick('captureImageFromCamera'));
$('file').addEventListener('change', async (ev) => { for (const f of ev.target.files) { const url = URL.createObjectURL(f); await addPicture(url); URL.revokeObjectURL(url); } ev.target.value = ''; });
$('ask').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const at = screen(state), box = $('message'), talking = inTalk(), pictures = takesPictures() ? chosen : [], message = box.value.trim() || (pictures.length ? 'What is on this picture?' : '');
  if (!(['chat', 'maps', 'web', 'label', 'notes', 'note'].includes(at.name) || talking) || !message) return;
  box.value = '';
  // Typing instead of speaking: the microphone goes off first.
  if (state.talk) await act({ type: 'back' });
  leaving = pictures; if (pictures.length) { chosen = []; showChosen(); }
  await act({ type: 'send', device: at.device, agent: talking ? 'live' : at.name === 'chat' ? at.agent : at.name, text: message }); leaving = [];
});
// First time on the phone: the address and pass of your computer, kept only in this app.
$('setup').hidden = !!devices.length;
$('change').hidden = !devices.length || !saved.devices;
$('change').addEventListener('click', () => { $('setup').hidden = false; });
// Opened from the computer itself, its address is already known.
const home = /^https?:$/.test(location.protocol) && await fetch('/health').then((r) => r.ok && r.headers.get('content-type')?.includes('json'), () => false) ? location.origin : setup.address ?? '';
$('address').value = home; $('address').hidden = $('where-label').hidden = !!home;
$('setup').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const url = $('address').value.trim().replace(/\/+$/, '');
  $('said').textContent = 'Checking...';
  try {
    const j = await call({ url }, '/api/pair', { code: $('code').value.trim() }, 12000);
    if (!j.devices?.length) throw new Error('That computer has no private address yet.');
    const all = [...j.devices, ...(saved.devices ?? []).filter((d) => !j.devices.some((x) => x.id === d.id))];
    if (!await bridge.setLocalStorage(KEY, JSON.stringify({ ...saved, devices: all }))) throw new Error('The phone could not save it.');
    location.reload();
  } catch (x) { $('said').textContent = x instanceof TypeError || x.name === 'TimeoutError' ? 'No answer from that address. Is Tailscale on?' : x.message; }
});
// The battery of the glasses, top right.
const battery = (d) => { if (Number.isFinite(d?.batteryLevel) && d.batteryLevel !== state.battery) { state = { ...state, battery: d.batteryLevel }; render(); } };
// What each use costs: how far the battery went down while it was on. Goes to the log on your computer, nothing else.
const SPENT_MS = 15 * 60_000;
let spent = null;
const using = () => (state.nav?.route && !state.nav.done ? 'maps' : mic?.kind === 'live' ? 'listen' : mic?.kind === 'wake' ? 'hey' : 'nothing');
function measure() {
  if (state.battery === null) return;
  const mode = using(), t = Date.now();
  if (spent && spent.mode === mode && t - spent.at < SPENT_MS) return;
  const was = spent; spent = { mode, at: t, from: state.battery };
  const device = was && state.devices.find((d) => d.id === best(state, 'talk').id && state.status[d.id]?.online);
  if (device && t - was.at > 60_000) call(device, '/api/battery', { deviceId: device.id, mode: was.mode, minutes: (t - was.at) / 60_000, from: was.from, to: state.battery }).catch(() => {});
}
bridge.onDeviceStatusChanged(battery);
bridge.getDeviceInfo().then((d) => battery(d?.status), () => {});
// No new position for a while, on the way: say so instead of showing an old one as true.
setInterval(() => { const old = Date.now() - fixed > 30_000; if (state.nav?.route && !walking && !state.nav.done && (old || state.nav.trip) && (!state.hereOld || state.nav.trip)) { state = update(state, { type: 'nowhere', old, now: Date.now() }).state; keepRoute(); render(); } }, 5000);
render();
// Also without any computer: Maps and Web work from the phone alone.
{
  poll(); setInterval(() => { if (eager() || Date.now() - polled >= SLOW_MS) poll(); }, 1000); setInterval(pollLive, 700);
  const nav = saved.nav, good = nav && state.devices.some((d) => d.id === nav.device) && Date.now() < (nav.trip ? nav.trip.end + 1_800_000 : nav.since + 6 * 3_600_000);
  const again = placeAgain(saved.at, state.devices, Date.now());
  if (good) act({ type: 'guide', nav }); else if (again) act({ type: 'reopen', stack: again });
  resumeLive();
  // A microphone sends sound all the time, even in a silent room. None for 5 seconds means it stopped.
  setInterval(() => { if (mic && mic.kind !== 'talk' && Date.now() - mic.heard > 5000) micAgain(); moveTalk(); measure(); rejoin(false); heal(); waitForName().catch((x) => console.error('wake', x?.message)); }, 1000);
}
console.log('G2 Hub ready');
