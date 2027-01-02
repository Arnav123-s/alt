// Directions for the glasses, from free map data (OpenStreetMap). No key, no account, no computer: the phone asks
// these services itself, and a computer can do the same for it (maps.mjs in the main folder).
// What they get: the place you search for, your position, and where you are going, only while you use Maps. Photon finds places, Valhalla makes the route, OpenFreeMap has the streets for the small map,
// Overpass knows speed cameras and what is nearby, Transitous has trains and buses.
import { Refuse } from './refuse.mjs';
import { apart, flat } from './nav.mjs';
import { numbered, placeWords } from './address.mjs';

// The app may only reach these (pack-app.mjs puts them in its list).
export const HOSTS = ['https://photon.komoot.io', 'https://valhalla1.openstreetmap.de', 'https://tiles.openfreemap.org', 'https://overpass-api.de', 'https://api.transitous.org'];
const ZOOM = 14, CALM_MS = 1100;
const COSTING = { walk: 'pedestrian', bike: 'bicycle', drive: 'auto' };
const place = (p) => { const lat = Number(p?.lat), lon = Number(p?.lon); if (!(Math.abs(lat) <= 85 && Math.abs(lon) <= 180) || p.lat === null || p.lon === null) throw new Refuse(400, 'Where are you? The phone did not say.'); return { lat, lon }; };

// Valhalla packs the line of a route into text: six decimals, five bits at a time.
export function unpack(text, digits = 6) {
  const out = []; let i = 0, lat = 0, lon = 0;
  const next = () => { let shift = 0, value = 0, b; do { b = text.charCodeAt(i++) - 63; value |= (b & 31) << shift; shift += 5; } while (b >= 32); return value & 1 ? ~(value >> 1) : value >> 1; };
  while (i < text.length) { lat += next(); lon += next(); out.push([lat / 10 ** digits, lon / 10 ** digits]); }
  return out;
}
// Which way a step turns, from Valhalla's list of kinds.
const turnOf = (type) => (type >= 4 && type <= 6 ? 'there' : [9, 18, 20, 23, 37].includes(type) ? 'slight-right' : [10, 11].includes(type) ? 'right' : [12, 13].includes(type) ? 'back' : [14, 15].includes(type) ? 'left' : [16, 19, 21, 24, 38].includes(type) ? 'slight-left' : [26, 27].includes(type) ? 'round' : 'straight');

// The few parts of a vector map tile we need: the lines of the streets, paths and water edges.
function* fields(buf, at = 0, end = buf.length) {
  const number = () => { let value = 0, shift = 1, b; do { b = buf[at++]; value += (b & 127) * shift; shift *= 128; } while (b > 127); return value; };
  while (at < end) {
    const key = number(), kind = key & 7, tag = Math.floor(key / 8);
    if (kind === 0) yield [tag, number()];
    else if (kind === 2) { const size = number(); yield [tag, buf.subarray(at, at + size)]; at += size; } else if (kind === 5 || kind === 1) { at += kind === 5 ? 4 : 8; yield [tag, null]; } else throw new Error('Odd map tile');
  }
}
const numbers = (buf) => { const out = []; let value = 0, shift = 1; for (const b of buf) { value += (b & 127) * shift; shift *= 128; if (b < 128) { out.push(value); value = 0; shift = 1; } } return out; };
// Everything in the named layers of a tile, as { layer, kind (2 line, 3 area), tags, parts }.
export function* shapes(tile, x, y, zoom, want) {
  const size = 2 ** zoom, text = new TextDecoder(), five = (v) => Math.round(v * 1e5) / 1e5;
  for (const [tag, layer] of fields(tile)) {
    if (tag !== 3) continue;
    const keys = [], values = [], features = []; let name = '', extent = 4096;
    for (const [t, v] of fields(layer)) { if (t === 1) name = text.decode(v); else if (t === 2) features.push(v); else if (t === 3) keys.push(text.decode(v)); else if (t === 4) { let s = ''; for (const [k, w] of fields(v)) s = k === 1 ? text.decode(w) : typeof w === 'number' ? w : ''; values.push(s); } else if (t === 5) extent = v; }
    if (!want.includes(name)) continue;
    for (const f of features) {
      let list = [], kind = 0, shape = [];
      for (const [t, v] of fields(f)) { if (t === 2) list = numbers(v); else if (t === 3) kind = v; else if (t === 4) shape = numbers(v); }
      const tags = {}, parts = []; for (let i = 0; i < list.length; i += 2) tags[keys[list[i]]] = values[list[i + 1]];
      let cx = 0, cy = 0;
      for (let i = 0; i < shape.length;) {
        const op = shape[i] & 7, count = shape[i++] >> 3;
        for (let n = 0; n < count && op !== 7; n++) {
          cx += (shape[i] >> 1) ^ -(shape[i] & 1); cy += (shape[i + 1] >> 1) ^ -(shape[i + 1] & 1); i += 2;
          if (op === 1) parts.push([]);
          parts.at(-1).push([five(Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + cy / extent) / size))) * 180 / Math.PI), five((x + cx / extent) / size * 360 - 180)]);
        }
      }
      yield { layer: name, kind, tags, parts: parts.filter((p) => p.length > 1) };
    }
  }
}
const BIG = ['motorway', 'trunk', 'primary', 'secondary'], SMALL = ['path', 'track', 'service'], LANE = /^(parking_aisle|driveway|alley|drive-through|emergency_access)$/, SKIP = /^(rail|transit|ferry|pier|aerialway|busway|bus_guideway)$|_construction$/;
// What a street map shows: roads by size, their names, water and buildings.
export function streets(tile, x, y, zoom = ZOOM, houses = true) {
  const out = { streets: [], names: [], water: [], buildings: [] };
  for (const { layer, kind, tags, parts } of shapes(tile, x, y, zoom, ['transportation', 'transportation_name', 'water', ...(houses ? ['building'] : [])])) {
    const what = tags.class ?? '', width = BIG.includes(what) ? 3 : SMALL.includes(what) ? 1 : 2;
    if (layer === 'water') { if (kind === 3 && tags.brunnel !== 'tunnel') out.water.push(parts); } else if (layer === 'building') { if (kind === 3) out.buildings.push(parts); } else if (kind !== 2 || SKIP.test(what) || tags.brunnel === 'tunnel') continue;
    else if (layer === 'transportation') for (const line of parts) out.streets.push({ width, line, kind: what, ...(LANE.test(tags.service) && { lane: true }) });
    else { const name = tags['name:latin'] || tags.name; if (name && width > 1 && !/\bbus (lane|way)\b/i.test(name)) for (const line of parts) out.names.push({ name, width, line }); }
  }
  return out;
}

// Fewer points for a long line, never more than `off` metres away from the real one.
export function thin(line, off) {
  const keep = new Set([0, line.length - 1]), todo = [[0, line.length - 1]];
  while (todo.length) {
    const [a, b] = todo.pop(), to = flat(...line[a]), end = to(line[b]), long = end[0] ** 2 + end[1] ** 2; let far = off, at = -1;
    for (let i = a + 1; i < b; i++) { const p = to(line[i]), t = long ? Math.max(0, Math.min(1, (p[0] * end[0] + p[1] * end[1]) / long)) : 0, d = Math.hypot(p[0] - t * end[0], p[1] - t * end[1]); if (d > far) { far = d; at = i; } }
    if (at > 0) { keep.add(at); todo.push([a, at], [at, b]); }
  }
  return [...keep].sort((a, b) => a - b).map((i) => line[i]);
}
// The timetable service only says "continue", so the turns of a walk come from the bends in its line.
export function bends(line, steps = []) {
  const out = [], sofar = [0]; for (let i = 1; i < line.length; i++) sofar.push(sofar[i - 1] + apart(line[i - 1], line[i]));
  const names = steps.filter((s) => s.streetName && s.polyline?.points).map((s) => ({ name: s.streetName, at: unpack(s.polyline.points, s.polyline.precision ?? 6)[0] }));
  const look = (i, way) => { let k = i; while (line[k + way] && Math.abs(sofar[k] - sofar[i]) < 12) k += way; const [x, y] = flat(...line[i])(line[k]); return Math.atan2(x * way, -y * way) * 180 / Math.PI; };
  for (let i = 1; i < line.length - 1; i++) {
    if (sofar[i] < 10 || sofar.at(-1) - sofar[i] < 10) continue;
    const by = ((look(i, 1) - look(i, -1) + 540) % 360) - 180, size = Math.abs(by), was = out.at(-1); if (size < 40) continue;
    // One corner is often drawn with several points: keep its sharpest one.
    if (was && sofar[i] - sofar[was.at] < 18) { if (size <= was.size) continue; out.pop(); }
    const side = by > 0 ? 'right' : 'left', street = names.find((n) => apart(n.at, line[i]) < 12)?.name;
    out.push({ turn: size > 150 ? 'back' : side, say: (size > 150 ? 'Turn around' : `Turn ${side}`) + (street ? ` onto ${street}` : ''), at: i, seconds: 0, size });
  }
  return out.map(({ size, ...x }) => x);
}
// Stop signs, yield signs and traffic lights that are meant for you: on your own road, and facing you. The map knows many, not all.
export function signsOn(line, elements) {
  const sofar = [0]; for (let i = 1; i < line.length; i++) sofar.push(sofar[i - 1] + apart(line[i - 1], line[i]));
  const roads = elements.filter((e) => e.type === 'way' && e.geometry), out = [];
  for (const n of elements) {
    const kind = { stop: 'stop', give_way: 'yield', traffic_signals: 'light' }[n.type === 'node' && n.tags?.highway]; if (!kind) continue;
    const to = flat(n.lat, n.lon), way = n.tags.direction;
    // Your way may pass the same corner twice, so every pass counts by itself.
    let near = null; const passes = [];
    for (let i = 1; i < line.length; i++) {
      const a = to(line[i - 1]), b = to(line[i]), dx = b[0] - a[0], dy = b[1] - a[1], long = dx * dx + dy * dy; if (!long) continue;
      const t = Math.max(0, Math.min(1, -(a[0] * dx + a[1] * dy) / long)), off = Math.hypot(a[0] + t * dx, a[1] + t * dy), m = sofar[i - 1] + t * Math.sqrt(long); if (off > 4) continue;
      if (near && m - near.m < 30) { if (off < near.off) Object.assign(near, { off, m, dx, dy }); } else passes.push(near = { off, m, dx, dy });
    }
    for (const { m, dx, dy } of passes) {
      if (kind !== 'light' && !['all', 'all_way'].includes(n.tags.stop)) {
        // Which way the sign looks is told by the direction its road was drawn in. Without that nobody knows, and a wrong sign is worse than none.
        const faces = ['forward', 'backward'].includes(way) && roads.some(({ geometry: g }) => {
          const i = g.findIndex((p) => Math.abs(p.lat - n.lat) < 1e-6 && Math.abs(p.lon - n.lon) < 1e-6); if (i < 0) return false;
          const a = to([g[Math.max(0, i - 1)].lat, g[Math.max(0, i - 1)].lon]), b = to([g[Math.min(g.length - 1, i + 1)].lat, g[Math.min(g.length - 1, i + 1)].lon]), x = b[0] - a[0], y = b[1] - a[1];
          return (x * dx + y * dy) / (Math.hypot(x, y) * Math.hypot(dx, dy) || 1) * (way === 'forward' ? 1 : -1) > 0.7;
        });
        if (!faces) continue;
      }
      out.push({ m: Math.round(m), kind });
    }
  }
  // A big crossing has a light for every lane: one is enough.
  return out.sort((a, b) => a.m - b.m).filter((x, i, all) => !all.slice(0, i).some((y) => y.kind === x.kind && x.m - y.m < 40));
}
const NEARBY = { Coffee: 'amenity=cafe', Food: 'amenity=restaurant', 'Fast food': 'amenity=fast_food', Groceries: 'shop=supermarket', Pharmacy: 'amenity=pharmacy', Toilets: 'amenity=toilets', 'Gas station': 'amenity=fuel', Charging: 'amenity=charging_station', Parking: 'amenity=parking', 'Cash machine': 'amenity=atm', Hospital: 'amenity=hospital' };

// Is this the town that was said? Heard words are often a letter off, and "walk in clinic" names no town.
const pairs = (t) => new Set([...t.slice(0, -1)].map((_, i) => t.slice(i, i + 2)));
const alike = (name, said) => { const plain = (t) => String(t ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''), n = plain(name), a = pairs(n), b = pairs(plain(said).slice(0, n.length)); return a.size > 0 && [...a].filter((x) => b.has(x)).length / Math.max(a.size, b.size) >= 0.6; };

const unzip = async (b) => new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());

// headers: only for a computer. A browser would first have to ask each service whether they are welcome.
// keep and houses: how many squares of the map stay in memory, and whether with their buildings (large, and not drawn).
export function createMaps({ fetch: get = fetch, now = Date.now, wait = (ms) => new Promise((r) => setTimeout(r, ms)), headers = {}, keep = 60, houses = true, patience = 1 } = {}) {
  const tiles = new Map(), found = new Map(), routes = new Map(); let count = 0, source = null, sourceAt = 0, last = 0, turn = Promise.resolve();
  async function ask(url, what, more = {}, ms = 12_000) {
    let r;
    try { r = await get(url, { ...more, headers: { ...headers, ...more.headers }, signal: AbortSignal.timeout(ms * patience) }); } catch { throw new Refuse(502, `${what} did not answer. Try again.`); }
    if (r.status === 429) throw new Refuse(502, `${what} is busy. Try again in a minute.`);
    return r;
  }
  // These servers are run by volunteers: at most one question a second, one at a time.
  const calm = (job) => { const mine = turn.then(async () => { const left = last + CALM_MS - now(); if (left > 0) await wait(left); last = now(); return job(); }); turn = mine.catch(() => {}); return mine; };
  return {
    async find({ text, lat, lon }) {
      const words = placeWords(text), near = place({ lat, lon });
      if (!words) throw new Refuse(400, 'Say where you want to go.');
      const key = `${words.toLowerCase()} ${near.lat.toFixed(2)} ${near.lon.toFixed(2)}`;
      if (found.has(key)) return found.get(key);
      const photon = async (o) => { const r = await calm(() => ask(`https://photon.komoot.io/api/?${new URLSearchParams(o)}`, 'The place search')); if (!r.ok) throw new Refuse(502, 'The place search failed. Try again.'); return (await r.json()).features ?? []; };
      // "X in a town": first the town, then X inside it. Asked in one go, places on other continents come up.
      const split = /^(.+) (?:in|near|around|at) (.+)$/i.exec(words); let hits = [];
      // The town of that name near you; if the place is not there, the best known one.
      if (split) for (const by of [[['lat', near.lat], ['lon', near.lon], ['zoom', 8]], []]) {
        if (hits.length) break;
        const [t] = await photon([['q', split[2]], ...by, ['limit', 1], ...['city', 'district', 'locality', 'county', 'state'].map((l) => ['layer', l])]);
        if (t && alike(t.properties.name, split[2])) {
          const [x, y] = t.geometry.coordinates, [w, n, e, s] = t.properties.extent ?? [x, y, x, y], room = t.properties.extent ? 0.03 : 0.1, box = [w - room, s - room, e + room, n + room];
          const inside = near.lon > box[0] && near.lon < box[2] && near.lat > box[1] && near.lat < box[3];
          hits = await photon({ q: split[1], lat: inside ? near.lat : y, lon: inside ? near.lon : x, zoom: 12, limit: 8, bbox: box.map((v) => v.toFixed(4)).join(',') });
        }
      }
      const close = (q) => photon({ q, lat: near.lat, lon: near.lon, zoom: 14, location_bias_scale: 0.3, limit: 8 });
      if (!hits.length) hits = await close(words);
      // "Twenty two Broadway" has no word like Street in it. Only when nothing was found, for "Five Guys" is a place to eat.
      if (!hits.length && numbered(words, true) !== words) hits = await close(numbered(words, true));
      const seen = new Set(), list = [];
      for (const f of hits) {
        const p = f.properties, street = [p.housenumber, p.street].filter(Boolean).join(' '), name = p.name || street || p.city, [x, y] = f.geometry.coordinates;
        const area = [p.name && street, p.district ?? p.locality, p.city, p.state].filter((a) => a && a !== name).slice(0, 3).join(', ');
        if (!name || seen.has(`${name}|${area}`)) continue;
        seen.add(`${name}|${area}`); list.push({ name: String(name).slice(0, 80), area, lat: y, lon: x });
      }
      if (found.size > 200) found.clear();
      found.set(key, list);
      return list;
    },
    async route({ from, to, by = 'walk', heading, avoid }) {
      if (!COSTING[by]) throw new Refuse(400, 'Pick walk, bike or drive.');
      // Which way the car is going, so a new route does not start with a turn you cannot make.
      const start = { ...place(from), ...(Number.isFinite(heading) && heading >= 0 && { heading: Math.round(heading) % 360, heading_tolerance: 60 }) };
      const q = { locations: [start, place(to)], costing: COSTING[by], units: 'kilometers', language: 'en-US', alternates: 2,
        ...(by === 'drive' && avoid && avoid !== 'nothing' && { costing_options: { auto: avoid === 'tolls' ? { use_tolls: 0 } : { use_highways: 0 } } }) };
      const r = await calm(() => ask(`https://valhalla1.openstreetmap.de/route?json=${encodeURIComponent(JSON.stringify(q))}`, 'The route service'));
      const j = await r.json().catch(() => null);
      if (!r.ok || !j?.trip?.legs?.length) throw r.status === 400 ? new Refuse(404, 'No way there was found.') : new Refuse(502, 'The route service failed. Try again.');
      const one = (trip) => { const leg = trip.legs[0], id = `r${++count}`; if (routes.size > 30) routes.delete(routes.keys().next().value); routes.set(id, leg.shape); return { id, by, tolls: !!leg.summary.has_toll, metres: Math.round(leg.summary.length * 1000), seconds: Math.round(leg.summary.time), cost: leg.summary.cost, line: unpack(leg.shape),
        steps: leg.maneuvers.map((m) => ({ turn: turnOf(m.type), say: m.instruction.replace(/\.$/, ''), street: m.street_names?.[0] ?? '', ...(m.roundabout_exit_count > 0 && { exit: m.roundabout_exit_count }), at: m.begin_shape_index, seconds: Math.round(m.time) })) }; };
      return { ...one(j.trip), others: (j.alternates ?? []).filter((a) => a.trip?.legs?.length).map((a) => one(a.trip)) };
    },
    // Speed limits and fixed cameras along a route we made. Extra: each may be missing, and that is no error.
    async extras({ id }) {
      const shape = routes.get(id); if (!shape) throw new Refuse(404, 'That route is gone.');
      const line = unpack(shape), sofar = [0]; for (let i = 1; i < line.length; i++) sofar.push(sofar[i - 1] + apart(line[i - 1], line[i]));
      const limits = calm(async () => {
        const r = await ask('https://valhalla1.openstreetmap.de/trace_attributes', 'Speed limits', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ encoded_polyline: shape, costing: 'auto', shape_match: 'edge_walk', units: 'kilometers', filters: { attributes: ['edge.speed_limit', 'edge.begin_shape_index', 'edge.end_shape_index'], action: 'include' } }) });
        const out = [];
        for (const e of (await r.json()).edges ?? []) { const kmh = e.speed_limit > 0 && e.speed_limit < 200 ? e.speed_limit : 0, was = out.at(-1), to = Math.round(sofar[e.end_shape_index]); if (was?.kmh === kmh) was.to = to; else out.push({ from: Math.round(sofar[e.begin_shape_index]), to, kmh }); }
        return out.filter((x) => x.kmh);
      });
      const cameras = (async () => {
        const few = thin(line, 25); if (few.length > 600) return null;
        const r = await ask('https://overpass-api.de/api/interpreter', 'Cameras', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: `data=${encodeURIComponent(`[out:json][timeout:10];node(around:60,${few.map((p) => p.map((v) => v.toFixed(5)).join()).join()})["highway"="speed_camera"];out;`)}` });
        const out = [];
        for (const c of (await r.json()).elements ?? []) { let best = 35, at = null; const to = flat(c.lat, c.lon); for (let i = 1; i < line.length; i++) { const a = to(line[i - 1]), b = to(line[i]), dx = b[0] - a[0], dy = b[1] - a[1], long = dx * dx + dy * dy, t = long ? Math.max(0, Math.min(1, -(a[0] * dx + a[1] * dy) / long)) : 0, d = Math.hypot(a[0] + t * dx, a[1] + t * dy); if (d < best) { best = d; at = Math.round(sofar[i - 1] + t * (sofar[i] - sofar[i - 1])); } } if (at !== null) out.push(at); }
        return out.sort((a, b) => a - b).filter((x, i, all) => !i || x - all[i - 1] > 40);
      })();
      // Asked apart from the cameras, so that one failing never costs the other. Of a very long way only the first part.
      const signs = (async () => {
        const few = thin(line, 4).slice(0, 500), ON = '"highway"~"^(stop|give_way|traffic_signals)$"';
        const r = await ask('https://overpass-api.de/api/interpreter', 'Signs', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: `data=${encodeURIComponent(`[out:json][timeout:10];node(around:9,${few.map((p) => p.map((v) => v.toFixed(5)).join()).join()})[${ON}]->.n;.n out;node.n["direction"~"^(forward|backward)$"]->.s;way(bn.s)["highway"];out geom;`)}` });
        return r.ok ? signsOn(line, (await r.json()).elements ?? []) : [];
      })();
      const [l, c, s] = await Promise.allSettled([limits, cameras, signs]);
      return { limits: l.value ?? [], cameras: c.value ?? null, signs: s.value ?? [] };
    },
    async nearby({ kind, lat, lon, ask: about = { lat, lon } }) {
      const tag = Object.hasOwn(NEARBY, kind) && NEARBY[kind], at = place({ lat, lon }); if (!tag) throw new Refuse(400, 'Pick a kind of place.');
      const [k, v] = tag.split('='), sort = (list) => list.filter((p) => Number.isFinite(p.lat)).sort((a, b) => apart([at.lat, at.lon], [a.lat, a.lon]) - apart([at.lat, at.lon], [b.lat, b.lon])).slice(0, 12);
      try {
        const r = await ask('https://overpass-api.de/api/interpreter', 'The place search', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: `data=${encodeURIComponent(`[out:json][timeout:8];nwr(around:2500,${place(about).lat},${place(about).lon})["${k}"="${v}"]["access"!~"private|no"];out center tags 150;`)}` });
        if (!r.ok) throw new Error();
        const list = sort(((await r.json()).elements ?? []).map(({ tags: t = {}, center, ...e }) => ({ name: String(t.name || t.brand || t.operator || kind).slice(0, 80), area: [[t['addr:housenumber'], t['addr:street']].filter(Boolean).join(' '), t.opening_hours && `Hours: ${t.opening_hours.slice(0, 80)}`, t.fee === 'yes' && 'Costs money', t.fee === 'no' && 'Free'].filter(Boolean).join('\n'), lat: e.lat ?? center?.lat, lon: e.lon ?? center?.lon })));
        if (list.length) return list;
      } catch { /* the other map service knows it too, only without opening hours */ }
      const r = await calm(() => ask(`https://photon.komoot.io/reverse?${new URLSearchParams({ ...place(about), radius: 5, limit: 12, osm_tag: tag.replace('=', ':'), lang: 'en' })}`, 'The place search'));
      if (!r.ok) throw new Refuse(502, 'The place search failed. Try again.');
      return sort(((await r.json()).features ?? []).map((f) => ({ name: String(f.properties.name || kind).slice(0, 80), area: [f.properties.housenumber, f.properties.street].filter(Boolean).join(' '), lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0] })));
    },
    // Trains, buses and trams, with the walks between them.
    async transit({ from, to }) {
      const spot = (p) => { const { lat, lon } = place(p); return `${lat},${lon}`; };
      const r = await calm(() => ask(`https://api.transitous.org/api/v5/plan?${new URLSearchParams({ fromPlace: spot(from), toPlace: spot(to), numItineraries: 4, detailedTransfers: true })}`, 'The timetable service'));
      const j = await r.json().catch(() => null);
      if (!r.ok || !j) throw new Refuse(502, 'The timetable service failed. Try again.');
      const ms = (t) => Date.parse(t);
      return (j.itineraries ?? []).slice(0, 5).map((i) => ({ start: ms(i.startTime), end: ms(i.endTime), seconds: i.duration, legs: i.legs.map((l, n) => {
        const ride = l.mode !== 'WALK', name = (p) => ({ START: 'Start', END: 'Your stop' }[p.name] ?? String(p.name ?? '')).slice(0, 70), last = n === i.legs.length - 1;
        let line = l.legGeometry?.points ? unpack(l.legGeometry.points, l.legGeometry.precision ?? 6) : [];
        if (line.length < 2) line = [[l.from.lat, l.from.lon], [l.to.lat, l.to.lon]];
        if (line.length > 400) line = thin(line, 4);
        const goal = last ? 'the end' : name(l.to), steps = [{ turn: 'straight', say: `Walk to ${goal}`, at: 0, seconds: l.duration }];
        if (!ride) steps.push(...bends(line, l.steps));
        steps.push({ turn: 'there', say: last ? 'Where you are going' : goal, at: line.length - 1, seconds: 0 });
        return { ride, mode: String(l.mode).toLowerCase().replaceAll('_', ' '), line: String(l.routeShortName || l.displayName || l.routeLongName || '').slice(0, 30), to: String(l.headsign ?? '').slice(0, 60), from: name(l.from), off: name(l.to), track: l.from.track ?? '', start: ms(l.startTime), end: ms(l.endTime), late: l.realTime ? Math.round((ms(l.startTime) - ms(l.scheduledStartTime)) / 60_000) : null, stops: (l.intermediateStops?.length ?? 0) + 1, cancelled: !!l.cancelled,
          metres: Math.round(l.distance ?? 0), seconds: l.duration, way: line, steps };
      }) }));
    },
    // The street map around a point. Each square of the map is fetched once and kept.
    async around(where) {
      const { lat, lon } = place(where), size = 2 ** ZOOM, fx = (lon + 180) / 360 * size, fy = (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * size;
      // Big roads are wanted far ahead, small things only close by. In a car, footpaths, parking lanes, driveways and houses are left out, but not the
      // roads inside a mall, a campus or a block of homes: without them the map was empty just where the turns come fast.
      const car = where.by === 'drive', FAR = 1500, INNER = 600, reach = { 3: FAR, 2: car ? 1200 : 700, 1: car ? 0 : 450 }, wide = FAR * size / (40_075_017 * Math.cos(lat * Math.PI / 180));
      const near = (v) => { const out = []; for (let i = Math.floor(v - wide); i <= Math.floor(v + wide); i++) out.push(i); return out; };
      const close = (line, metres) => { const a = metres / 111_320, b = a / Math.cos(lat * Math.PI / 180); let s = 90, n = -90, w = 180, e = -180; for (const [p, q] of line) { s = Math.min(s, p); n = Math.max(n, p); w = Math.min(w, q); e = Math.max(e, q); } return s < lat + a && n > lat - a && w < lon + b && e > lon - b; };
      if (!source || now() - sourceAt > 86_400_000) {
        const r = await ask('https://tiles.openfreemap.org/planet', 'The map', {}, 4000).catch(() => ask('https://tiles.openfreemap.org/planet', 'The map', {}, 6000));
        if (!r.ok) throw new Refuse(502, 'The map failed. Directions still work.');
        source = (await r.json()).tiles[0]; sourceAt = now(); tiles.clear();
      }
      const squares = near(fx).flatMap((x) => near(fy).map((y) => [x, y]));
      // One square that fails is tried once more. If it still fails, the others are shown and "part" says to ask again.
      const got = await Promise.allSettled(squares.map(async ([x, y]) => {
        const key = `${x}/${y}`;
        if (!tiles.has(key)) {
          if (tiles.size > keep) tiles.delete(tiles.keys().next().value);
          const load = async (ms) => { const r = await ask(source.replace('{z}', ZOOM).replace('{x}', x).replace('{y}', y), 'The map', {}, ms); if (r.status === 404 || r.status === 204) return { streets: [], names: [], water: [], buildings: [] }; if (!r.ok) throw new Refuse(502, 'The map failed. Directions still work.'); let b = new Uint8Array(await r.arrayBuffer()); if (b[0] === 0x1f && b[1] === 0x8b) b = await unzip(b); await wait(0); return streets(b, x, y, ZOOM, houses); }, job = load(4000).catch(() => load(6000));
          tiles.set(key, job); job.catch(() => tiles.delete(key));
        }
        return tiles.get(key);
      }));
      const all = got.filter((g) => g.status === 'fulfilled').map((g) => g.value), part = all.length < got.length;
      if (!all.length) throw got[0].reason;
      const pick = (what, test) => all.flatMap((t) => t[what]).filter(test);
      return { lat, lon, ...(part && { part }), streets: pick('streets', (s) => { const m = car && s.kind === 'service' && !s.lane ? INNER : reach[s.width]; return m && close(s.line, m); }), names: pick('names', (s) => close(s.line, reach[s.width])), water: pick('water', (w) => w.length && close(w[0], FAR)), buildings: car || !houses ? [] : pick('buildings', (b) => b.length && close(b[0], 260)) };
    },
  };
}
