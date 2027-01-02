// What leaves the phone about the places you want kept private. The services hear a street corner in place of your home,
// always the same one, and a rough square when you search. The phone works out the bit between the corner and your door.
import { apart, prepare } from './nav.mjs';
import { bends } from './mapsource.mjs';
import { between, corners, detours, meets, network, reach, roadUrl, squaresAround } from './near.mjs';
export const HOME_M = 80, CELL = 0.01, PACE = { walk: 1.4, bike: 4.5, drive: 6 };
// A fixed square of about 1 km. Fixed on purpose: a new random point each time would, on average, show the real one.
export const rough = ({ lat, lon }) => { const wide = CELL / Math.cos((Math.floor(lat / CELL) + 0.5) * CELL * Math.PI / 180), five = (v) => Math.round(v * 1e5) / 1e5; return { lat: five((Math.floor(lat / CELL) + 0.5) * CELL), lon: five((Math.floor(lon / wide) + 0.5) * wide) }; };
const spot = (p) => [p.lat, p.lon], point = ([lat, lon]) => ({ lat: Math.round(lat * 1e6) / 1e6, lon: Math.round(lon * 1e6) / 1e6 });

// places(): [{ name, lat, lon, corner: { lat, lon }, zone }], asked anew each time. maps: the five services. get: a fetch for the road squares.
export function hidden({ maps, get, places = () => [], random = (n) => crypto.getRandomValues(new Uint32Array(1))[0] % n }) {
  const squares = new Map(), nets = new Map(), cuts = new Map(); let made = 0;
  async function net(middle, by, metres) {
    const id = [middle.lat, middle.lon, by, metres].join(); if (nets.has(id)) return nets.get(id);
    const list = []; for (const [x, y] of squaresAround(spot(middle), metres)) { const k = `${x}/${y}`; if (!squares.has(k)) { const r = await get(roadUrl(x, y), {}); if (!r.ok) throw new Error('No streets'); squares.set(k, new Uint8Array(await r.arrayBuffer())); } list.push({ x, y, data: squares.get(k) }); }
    const g = network(list, spot(middle), by, metres); if (nets.size > 8) nets.delete(nets.keys().next().value); nets.set(id, g); return g;
  }
  // The zone lies around the corner and not around your home: whatever the services learn of its edge, its middle is the corner.
  const zoneOf = (p) => places().find((h) => h.corner && apart(spot(p), spot(h.corner)) < h.zone), homeOf = (p) => places().find((h) => h.corner && apart(spot(p), spot(h)) < HOME_M);
  // Chosen once, by chance, and then kept for good.
  async function choose(home) {
    const middle = rough(home), metres = apart(spot(middle), spot(home)) + 700, [walk, drive] = [await net(middle, 'walk', metres), await net(middle, 'drive', metres)];
    for (const most of [250, 400, 600]) { const list = corners(walk, drive, spot(home), 120, most); if (list.length >= 3 || (list.length && most === 600)) { const good = detours(drive, spot(home), list), corner = point(good[random(good.length)]); return { ...home, corner, zone: Math.max(400, Math.round(apart(spot(corner), spot(home)) + 150)), from: good.length }; } }
    throw Object.assign(new Error('No corner nearby can stand in for this place.'), { none: true });
  }
  const wide = (h) => h.zone + 350;
  const line = (g, w) => w.pts.map(g.back), turns = (l) => bends(l).map((s) => ({ ...s, street: '' }));
  const straight = (a, b, by) => ({ pts: null, line: [a, b], s: apart(a, b) * 1.3 / PACE[by], rough: true });

  // Our own bit in front of (or behind) the service's route, joined at the corner where the two together are quickest.
  function join(route, g, real, end) {
    const r = g && reach(g, real, end), L = route.line, p = prepare(route), clock = [0]; route.steps.forEach((s, k) => { const to = route.steps[k + 1]?.at ?? L.length - 1, long = p.sofar[to] - p.sofar[s.at]; for (let i = s.at + 1; i <= to; i++) clock[i] = clock[s.at] + s.seconds * (long ? (p.sofar[i] - p.sofar[s.at]) / long : 1); });
    const total = clock[L.length - 1]; let best = null;
    if (r) L.forEach((q, i) => { const v = g.near(g.to(q), 1.6); if (v < 0 || !r.best[v]) return; const s = r.best[v].s + (end ? clock[i] : total - clock[i]); if ((!best || s < best.s) && meets(g, r.best[v].i, v, L[i - 1] && g.to(L[i - 1]), L[i + 1] && g.to(L[i + 1]), end)) best = { s, i, v }; });
    let own, at;
    if (best) { const w = r.way(best.v); own = { line: line(g, w), s: w.s }; at = best.i; if (r.gap > 3) { if (end) own.line.push(real); else own.line.unshift(real); } }
    else { let far = Infinity; at = end ? L.length - 1 : 0; L.forEach((q, i) => { if ((end ? p.total - p.sofar[i] : p.sofar[i]) > 1500) return; const c = apart(q, real) * 1.3 / PACE[route.by] + (end ? clock[i] : total - clock[i]); if (c < far) { far = c; at = i; } }); own = end ? straight(L[at], real, route.by) : straight(real, L[at], route.by); }
    const m = own.line.reduce((n, q, i) => (i ? n + apart(own.line[i - 1], q) : 0), 0);
    if (!end) {
      const all = [...own.line, ...L.slice(at + 1)], shift = own.line.length - 1 - at, live = route.steps.findLast((s) => s.at <= at), rest = route.steps.filter((s) => s.at > at), until = rest[0]?.at ?? L.length - 1;
      const mine = turns(all.slice(0, own.line.length + 6)).filter((s) => s.at < own.line.length), join = mine.find((s) => s.at === own.line.length - 1);
      if (join && live?.street && !/ onto /.test(join.say)) join.say += ` onto ${live.street}`;
      const steps = [{ turn: 'straight', say: 'Start', street: '', at: 0, seconds: 0 }, ...mine]; if (!join && live) steps.push({ turn: 'straight', say: live.street ? `Continue on ${live.street}` : 'Continue', street: live.street, at: own.line.length - 1, seconds: 0 });
      time(steps, all, own.line.length - 1, own.s); steps.at(-1).seconds = Math.round(clock[until] - clock[at]);
      return { ...route, line: all, steps: [...steps, ...rest.map((s) => ({ ...s, at: s.at + shift }))], metres: Math.round(m + p.total - p.sofar[at]), seconds: Math.round(own.s + total - clock[at]), rough: own.rough || route.rough, moved: m - p.sofar[at], from: m, to: route.to ?? Infinity };
    }
    const all = [...L.slice(0, at + 1), ...own.line.slice(1)], kept = route.steps.filter((s) => s.at < at && s.turn !== 'there'), last = kept.at(-1), mine = turns(all.slice(Math.max(0, at - 6))).map((s) => ({ ...s, at: s.at + Math.max(0, at - 6) })).filter((s) => s.at >= at);
    if (last) last.seconds = Math.round(clock[at] - clock[last.at]); const steps = mine[0]?.at === at ? mine : [{ turn: 'straight', say: 'Continue', street: '', at, seconds: 0 }, ...mine]; steps.push({ turn: 'there', say: 'You are there', street: '', at: all.length - 1, seconds: 0 }); time(steps, all, all.length - 1, own.s);
    return { ...route, line: all, steps: [...kept, ...steps], metres: Math.round(p.sofar[at] + m), seconds: Math.round(clock[at] + own.s), rough: own.rough || route.rough, cutTo: p.sofar[at] };
  }
  // The seconds of our own bit, shared out over its steps by length.
  function time(steps, l, until, s) { const far = [0]; for (let i = 1; i < l.length; i++) far.push(far[i - 1] + apart(l[i - 1], l[i])); const first = far[steps[0].at], long = far[until] - first; steps.forEach((x, i) => { const b = Math.min(steps[i + 1]?.at ?? until, until); if (x.turn !== 'there') x.seconds = Math.round(long ? s * Math.max(0, far[b] - far[x.at]) / long : 0); }); }
  const streets = async (h, by) => net(h.corner, by, wide(h)).catch(() => null);
  async function inside(h, from, to, by) {
    const g = await streets(h, by), w = g && between(g, spot(from), spot(to)), l = w ? [spot(from), ...line(g, w), spot(to)].filter((p, i, all) => !i || apart(p, all[i - 1]) > 0.5) : [spot(from), spot(to)]; if (l.length < 2) l.push(spot(to));
    const own = w ? w.s : straight(...l, by).s, steps = [{ turn: 'straight', say: 'Start', street: '', at: 0, seconds: 0 }, ...(w ? turns(l) : []), { turn: 'there', say: 'You are there', street: '', at: l.length - 1, seconds: 0 }]; time(steps, l, l.length - 1, own);
    return { id: `p${++made}`, by, tolls: false, line: l, steps, metres: Math.round(prepare({ line: l }).total), seconds: Math.round(own), others: [], ...(!w && { rough: true }) };
  }
  return {
    choose,
    around: (q) => maps.around(q),
    find: ({ text, ...at }) => maps.find({ text, ...rough(at) }),
    nearby: ({ kind, lat, lon }) => maps.nearby({ kind, lat, lon, ask: rough({ lat, lon }) }),
    async route({ from, to, by = 'walk', heading, avoid }) {
      const a = zoneOf(from), b = homeOf(to); if (a && apart(spot(to), spot(a.corner)) < a.zone) return inside(a, from, to, by); if (!a && b && zoneOf(from) === b) return inside(b, from, to, by);
      const r = await maps.route({ from: a ? a.corner : { lat: from.lat, lon: from.lon }, to: b ? b.corner : { lat: to.lat, lon: to.lon }, by, avoid, ...(!a && { heading }) }); if (!a && !b) return r;
      const [ga, gb] = [a && await streets(a, by), b && await streets(b, by)], { others, ...main } = r, rate = main.cost > 0 && main.seconds ? main.cost / main.seconds : 1;
      const all = [main, ...others].map((x) => { let y = { ...x, steps: x.steps.map((s) => ({ ...s })) }; if (b) y = join(y, gb, spot(to), true); const until = y.cutTo ?? Infinity; if (a) y = join(y, ga, spot(from), false); cuts.set(x.id, { moved: y.moved ?? 0, from: y.from ?? 0, to: until + (y.moved ?? 0) }); if (cuts.size > 40) cuts.delete(cuts.keys().next().value); const { moved, from: f, to: t, cutTo, ...clean } = y; if (!clean.rough) delete clean.rough; if (x.cost > 0) clean.cost = x.cost + (clean.seconds - x.seconds) * rate; return clean; })
        // With our bit added, another of the service's ways can be the best one. Judged as the service does (its cost counts awkward
        // turns too, not only minutes), or you would get another way than without Private for no reason.
        .sort((x, y) => (x.cost > 0 && y.cost > 0 ? x.cost - y.cost : x.seconds - y.seconds));
      return { ...all[0], others: all.slice(1) };
    },
    // Asked with the line the service made itself. Its limits and cameras are then moved to where they lie on our line.
    async extras({ id }) {
      if (id.startsWith('p')) return { limits: [], cameras: null, signs: [] }; const x = await maps.extras({ id }), c = cuts.get(id); if (!c) return x;
      return { limits: x.limits.map((l) => ({ ...l, from: Math.round(Math.max(c.from, l.from + c.moved)), to: Math.round(Math.min(c.to, l.to + c.moved)) })).filter((l) => l.to > l.from), cameras: x.cameras && x.cameras.map((m) => Math.round(m + c.moved)).filter((m) => m > c.from && m < c.to), signs: (x.signs ?? []).map((s) => ({ ...s, m: Math.round(s.m + c.moved) })).filter((s) => s.m > c.from && s.m < c.to) };
    },
    // Trains and buses: the first and the last walk are ours.
    async transit({ from, to }) {
      const a = zoneOf(from), b = homeOf(to), trips = await maps.transit({ from: a ? a.corner : from, to: b ? b.corner : to }); if (!a && !b) return trips;
      const [ga, gb] = [a && await streets(a, 'walk'), b && await streets(b, 'walk')];
      const walk = (g, p, q) => { const w = g && between(g, spot(p), spot(q)), l = w ? line(g, w) : [spot(p), spot(q)]; if (l.length < 2 || apart(l[0], spot(p)) > 1) l.unshift(spot(p)); if (apart(l.at(-1), spot(q)) > 1) l.push(spot(q)); const m = prepare({ line: l }).total; return { line: l, m: Math.round(m), s: Math.round((w ? 1 : 1.3) * m / PACE.walk) }; };
      return trips.map((t) => {
        const legs = t.legs.map((l) => ({ ...l })), leg = (w, old, start, goal) => ({ ride: false, mode: 'walk', line: '', to: '', from: old.from, off: old.off, track: '', start, end: start + w.s * 1000, late: null, stops: 1, cancelled: false, metres: w.m, seconds: w.s, way: w.line, steps: [{ turn: 'straight', say: `Walk to ${goal}`, at: 0, seconds: w.s }, ...bends(w.line), { turn: 'there', say: goal, at: w.line.length - 1, seconds: 0 }] });
        if (a && legs.length) { const f = legs[0], on = f.ride ? f.way[0] : f.way.at(-1), w = walk(ga, from, point(on)), until = f.ride ? f.start : f.end, n = leg(w, { from: 'Start', off: f.ride ? f.from : f.off }, until - w.s * 1000, f.ride ? f.from : f.off); if (f.ride) legs.unshift(n); else legs[0] = n; }
        if (b && legs.length) { const z = legs.at(-1), on = z.ride ? z.way.at(-1) : z.way[0], w = walk(gb, point(on), to), n = leg(w, { from: z.ride ? z.off : z.from, off: 'Your stop' }, z.ride ? z.end : z.start, 'Where you are going'); if (z.ride) legs.push(n); else legs[legs.length - 1] = n; }
        const start = legs[0]?.start ?? t.start, end = legs.at(-1)?.end ?? t.end; return { ...t, legs, start, end, seconds: Math.round((end - start) / 1000) };
      });
    },
  };
}
