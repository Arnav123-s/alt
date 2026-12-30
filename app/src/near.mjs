// The streets close to one point, worked out on the phone: one-way streets, who may use them and forbidden turns.
// They come from the route service's own road squares, so its routes and ours meet at exactly the same corners.
import { shapes } from './mapsource.mjs';
import { flat } from './nav.mjs';
export const Z = 14; const N = 2 ** Z, BIT = { walk: 2, bike: 4, drive: 1 };
const tileAt = ([lat, lon]) => [(lon + 180) / 360 * N, (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * N];
export const roadUrl = (x, y) => `https://valhalla1.openstreetmap.de/tile?json=${encodeURIComponent(JSON.stringify({ tile: { z: Z, x, y }, generalize: 1, tile_options: { exclude_layers: ['shortcuts', 'incidents', 'nodes', 'access_restrictions'] }, filters: { action: 'include', attributes: ['edge.access_forward', 'edge.access_backward', 'edge.speed_forward', 'edge.speed_backward', 'edge.use', 'edge.destination_only_forward', 'edge.destination_only_backward'] } }))}`;
export function squaresAround(p, metres) {
  const [x, y] = tileAt(p), w = metres * N / (40_075_017 * Math.cos(p[0] * Math.PI / 180)), out = [];
  for (let a = Math.floor(x - w); a <= Math.floor(x + w); a++) for (let b = Math.floor(y - w); b <= Math.floor(y + w); b++) if (Math.hypot(Math.max(a - x, 0, x - a - 1), Math.max(b - y, 0, y - b - 1)) <= w) out.push([a, b]);
  return out;
}
const lengths = (l) => { const s = [0]; for (let i = 1; i < l.length; i++) s.push(s[i - 1] + Math.hypot(l[i][0] - l[i - 1][0], l[i][1] - l[i - 1][1])); return s; };
const dir = (a, b) => Math.atan2(b[1] - a[1], b[0] - a[0]), off = (x, y) => Math.abs(((x - y + 3 * Math.PI) % (2 * Math.PI)) - Math.PI);

// squares: [{ x, y, data }]. Everything is in metres from "middle"; only roads within "metres" of it are kept.
export function network(squares, middle, by, metres) {
  const to = flat(...middle), k = Math.cos(middle[0] * Math.PI / 180), M = 6_371_000 * Math.PI / 180, back = ([x, y]) => [middle[0] - y / M, middle[1] + x / (M * k)];
  const roads = [], bans = [], ends = new Map(), key = (p) => `${Math.round(p[0] / 3)},${Math.round(p[1] / 3)}`;
  squares.forEach(({ x, y, data }, square) => { for (const f of shapes(data, x, y, Z, ['edges', 'turn_restrictions'])) {
    if (f.kind !== 2) continue; const t = f.tags;
    if (f.layer === 'turn_restrictions') { if (by !== 'walk' && (t.modes & BIT[by]) && !t.via_edge_ids) for (const p of f.parts) bans.push(p.map(to)); continue; }
    const fwd = (t['access:fwd'] & BIT[by]) > 0, bwd = (t['access:bwd'] & BIT[by]) > 0; if (!fwd && !bwd) continue;
    for (const p of f.parts) { const line = p.map(to); if (line.some((q) => Math.hypot(...q) < metres)) roads.push({ line, t, fwd, bwd, square, cuts: [0, line.length - 1] }); }
  } });
  // A road that crosses the border of a square comes as two overlapping pieces: cut each where the other one ends.
  if (squares.length > 1) for (const r of roads) for (const p of [r.line[0], r.line.at(-1)]) (ends.get(key(p)) ?? ends.set(key(p), []).get(key(p))).push({ p, square: r.square });
  if (squares.length > 1) for (const r of roads) for (let i = 1; i < r.line.length; i++) {
    const [a, b] = [r.line[i - 1], r.line[i]], dx = b[0] - a[0], dy = b[1] - a[1], long = dx * dx + dy * dy; if (!long) continue; const hit = [];
    const seen = new Set(), far = Math.sqrt(long); for (let d = 0; d <= far + 3; d += 3) { const c = [a[0] + dx * Math.min(1, d / far), a[1] + dy * Math.min(1, d / far)]; for (let u = -1; u <= 1; u++) for (let v = -1; v <= 1; v++) seen.add(`${Math.round(c[0] / 3) + u},${Math.round(c[1] / 3) + v}`); }
    for (const s of seen) for (const e of ends.get(s) ?? []) if (e.square !== r.square) { const t = ((e.p[0] - a[0]) * dx + (e.p[1] - a[1]) * dy) / long; if (t > 0 && t < 1 && Math.hypot(a[0] + t * dx - e.p[0], a[1] + t * dy - e.p[1]) < 0.9 && Math.hypot(e.p[0] - a[0], e.p[1] - a[1]) > 0.9 && Math.hypot(e.p[0] - b[0], e.p[1] - b[1]) > 0.9) hit.push([t, e.p]); }
    if (hit.length) { hit.sort((p, q) => p[0] - q[0]); r.line.splice(i, 0, ...hit.map((h) => h[1])); r.cuts = r.cuts.map((c) => (c >= i ? c + hit.length : c)).concat(hit.map((_, n) => i + n)); i += hit.length; }
  }
  const nodes = [], out = [], into = [], cells = new Map(), arcs = [], known = new Set();
  const near = (p, r) => { const X = Math.floor(p[0] / 2), Y = Math.floor(p[1] / 2); let best = -1, d = r; for (let a = X - 1; a <= X + 1; a++) for (let b = Y - 1; b <= Y + 1; b++) for (const i of cells.get(`${a},${b}`) ?? []) { const e = Math.hypot(nodes[i][0] - p[0], nodes[i][1] - p[1]); if (e < d) { d = e; best = i; } } return best; };
  const node = (p) => { const n = near(p, 0.9); if (n >= 0) return n; const c = `${Math.floor(p[0] / 2)},${Math.floor(p[1] / 2)}`; (cells.get(c) ?? cells.set(c, []).get(c)).push(nodes.length); out.push([]); into.push([]); return nodes.push(p) - 1; };
  const arc = (a, b, pts, m, d, t) => { const id = `${a},${b},${Math.round(m)}`; if (known.has(id)) return; known.add(id); const pace = by === 'walk' ? 1.4 : by === 'bike' ? 4.5 : Math.max(5, t[`speed:${d}`] || 20) / 3.6, i = arcs.push({ a, b, pts, m, s: m / pace, extra: by === 'drive' && t[`destonly:${d}`] ? 60 : 0, t }) - 1; out[a].push(i); into[b].push(i); };
  for (const r of roads) { const cut = [...new Set(r.cuts)].sort((a, b) => a - b), len = lengths(r.line); for (let i = 1; i < cut.length; i++) { const pts = r.line.slice(cut[i - 1], cut[i] + 1), m = len[cut[i]] - len[cut[i - 1]]; if (m < 0.05) continue; const a = node(pts[0]), b = node(pts.at(-1)); if (r.fwd) arc(a, b, pts, m, 'fwd', r.t); if (r.bwd) arc(b, a, [...pts].reverse(), m, 'bwd', r.t); } }
  // A forbidden turn is drawn from one road, over the corner, into the other.
  const no = new Set();
  for (const l of bans) for (let i = 1; i < l.length - 1; i++) { const v = near(l[i], 1.2); if (v < 0) continue; const f = into[v].filter((n) => off(dir(arcs[n].pts.at(-2), arcs[n].pts.at(-1)), dir(l[i - 1], l[i])) < 0.35), t = out[v].filter((n) => off(dir(arcs[n].pts[0], arcs[n].pts[1]), dir(l[i], l[i + 1])) < 0.35); if (f.length && t.length) { for (const a of f) for (const b of t) no.add(`${a},${b}`); break; } }
  return { nodes, arcs, out, into, no, near, to, back, by };
}
// Where a point sits on the roads: the closest road, and from there on to both of its ends.
function* stands(g, p, end) {
  const list = g.arcs.map((x, i) => { let best = null, sofar = 0; for (let n = 1; n < x.pts.length; n++) { const [a, b] = [x.pts[n - 1], x.pts[n]], dx = b[0] - a[0], dy = b[1] - a[1], long = dx * dx + dy * dy, t = long ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / long)) : 0, q = [a[0] + t * dx, a[1] + t * dy], d = Math.hypot(q[0] - p[0], q[1] - p[1]), l = Math.sqrt(long); if (!best || d < best.d - 1e-6) best = { d, n, q, m: sofar + t * l }; sofar += l; } return { i, ...best }; }).sort((a, b) => a.d - b.d);
  for (let k = 0; k < Math.min(list.length, 80);) { const d = list[k].d, same = []; while (k < list.length && list[k].d < d + 0.05) same.push(list[k++]); yield { d, seeds: same.map(({ i, n, q, m }) => { const x = g.arcs[i], pts = end ? [...x.pts.slice(0, n), q] : [q, ...x.pts.slice(n)], long = end ? m : x.m - m; return { i, pts, m: long, s: x.m ? x.s * long / x.m : 0, at: m }; }) }; }
}
// The quickest way along the roads from a point to every corner (end: from every corner to it), road by road, so a forbidden turn can be refused.
function spread(g, seeds, end) {
  const { arcs, no } = g, next = end ? g.into : g.out, s = arcs.map(() => Infinity), prev = arcs.map(() => -1), first = new Map(), heap = [];
  const push = (t, i) => { heap.push([t, i]); let k = heap.length - 1; while (k && heap[(k - 1) >> 1][0] > heap[k][0]) { const p = (k - 1) >> 1; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p; } };
  const pop = () => { const top = heap[0], x = heap.pop(); if (heap.length) { heap[0] = x; let k = 0; for (;;) { let c = 2 * k + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++; if (heap[c][0] >= heap[k][0]) break; [heap[c], heap[k]] = [heap[k], heap[c]]; k = c; } } return top; };
  for (const x of seeds) { s[x.i] = x.s; first.set(x.i, x); push(x.s, x.i); }
  while (heap.length) { const [t, i] = pop(); if (t > s[i]) continue; const v = end ? arcs[i].a : arcs[i].b; for (const j of next[v]) { const x = arcs[j], y = arcs[i]; if (x.a === y.b && x.b === y.a && next[v].length > 1) continue; if (no.has(end ? `${j},${i}` : `${i},${j}`)) continue; const c = t + x.s + (x.extra && !y.extra ? x.extra : 0); if (c < s[j]) { s[j] = c; prev[j] = i; push(c, j); } } }
  const best = g.nodes.map(() => null); arcs.forEach((x, i) => { const v = end ? x.a : x.b; if (Number.isFinite(s[i]) && (!best[v] || s[i] < best[v].s)) best[v] = { s: s[i], i }; });
  // The way as a line in metres, in the direction you go.
  const way = (v) => { const list = []; for (let i = best[v].i; i >= 0; i = prev[i]) list.push(prev[i] < 0 && first.has(i) ? first.get(i) : arcs[i]); if (!end) list.reverse(); return { s: best[v].s, m: list.reduce((n, x) => n + x.m, 0), pts: list.flatMap((x, n) => (n ? x.pts.slice(1) : x.pts)) }; };
  return { best, way, count: best.filter(Boolean).length };
}
// Skips roads that lead nowhere, such as a fenced yard.
export function reach(g, p, end = false) { let most = null; for (const { d, seeds } of stands(g, g.to(p), end)) { if (d > 150 && most) break; const r = spread(g, seeds, end); r.seeds = seeds; r.gap = d; if (!most || r.count > most.count) most = r; if (r.count > g.nodes.length / 4) return r; } return most; }
// Both ends close by: the whole way, without asking anybody.
export function between(g, from, to) {
  const a = reach(g, from), b = reach(g, to, true); if (!a || !b) return null; let best = null;
  g.nodes.forEach((_, v) => { if (a.best[v] && b.best[v]) { const s = a.best[v].s + b.best[v].s; if (!best || s < best.s) best = { s, v }; } });
  for (const x of a.seeds) for (const y of b.seeds) if (x.i === y.i && y.at >= x.at) { const m = y.at - x.at, r = g.arcs[x.i], s = r.m ? r.s * m / r.m : 0; if (!best || s < best.s) { const len = lengths(r.pts); best = { s, m, pts: [x.pts[0], ...r.pts.filter((_, n) => len[n] > x.at && len[n] < y.at), y.pts.at(-1)] }; } }
  if (!best) return null; if (best.pts) return best; const p = a.way(best.v), q = b.way(best.v); return { s: best.s, m: p.m + q.m, pts: [...p.pts, ...q.pts.slice(1)] };
}
// Corners that can stand in for a home: a normal street, by car and on foot, not across a river or a motorway.
export function corners(walk, drive, home, least = 120, most = 250) {
  const on = reach(walk, home); if (!on) return []; const h = walk.to(home), out = [];
  walk.nodes.forEach((p, v) => {
    const d = Math.hypot(p[0] - h[0], p[1] - h[1]); if (d < least || d > most || !on.best[v] || on.way(v).m > d * 1.8 + 60) return;
    const c = drive.near(p, 1.2); if (c < 0) return; const normal = (i) => drive.arcs[i].t.road_class >= 3 && drive.arcs[i].t.road_class <= 6 && !drive.arcs[i].extra && !drive.arcs[i].t.use;
    if (drive.out[c].filter(normal).length >= 2 && drive.into[c].filter(normal).length >= 2 && walk.out[v].length >= 3) out.push(walk.back(p));
  });
  return out;
}
// May you go from our bit (road i, which ends or starts at corner v) on to the service's line, or the other way round?
export function meets(g, i, v, before, after, end) {
  const next = end ? before : after; if (!next) return true; const here = g.nodes[v], way = dir(here, next), list = (end ? g.into[v] : g.out[v]).filter((n) => off(end ? dir(here, g.arcs[n].pts.at(-2)) : dir(here, g.arcs[n].pts[1]), way) < 0.35);
  if (g.by === 'walk' || !list.length) return true; const a = g.arcs[i];
  return list.some((n) => { const b = g.arcs[n], turnsBack = a.a === b.b && a.b === b.a; return !turnsBack && !g.no.has(end ? `${n},${i}` : `${i},${n}`); });
}
// Of the corners that could stand in, those that cost a car no detour. Tried out on the phone's own streets, in all directions, there and back.
export function detours(g, home, list) {
  const rim = []; g.nodes.forEach((p, v) => { const d = Math.hypot(p[0] - g.to(home)[0], p[1] - g.to(home)[1]); if (d > 550 && d < 900) rim.push([Math.floor((Math.atan2(p[1], p[0]) + Math.PI) / (Math.PI / 6)), v]); });
  const goals = [...new Map(rim.sort((a, b) => a[1] - b[1])).values()], from = reach(g, home), to = reach(g, home, true); if (!from || !to || !goals.length) return list;
  const costs = list.map((c) => { let sum = 0, n = 0; for (const [own, end] of [[from, false], [to, true]]) { const r = reach(g, c, end); if (!r) continue; for (const v of goals) { if (!own.best[v] || !r.best[v]) continue; const w = r.way(v), all = r.best[v].s; let at = 0, best = Infinity; const pts = end ? [...w.pts].reverse() : w.pts, long = w.m || 1; pts.forEach((p, i) => { if (i) at += Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]); const k = g.near(p, 1); if (k >= 0 && own.best[k]) best = Math.min(best, own.best[k].s + all * (1 - at / long)); }); sum += Math.min(300, best - own.best[v].s); n++; } } return n ? sum / n : 300; });
  // Never fewer than a third of them: a choice out of very few would say something about the home.
  const order = costs.map((c, i) => [c, i]).sort((a, b) => a[0] - b[0]), least = Math.min(list.length, Math.max(3, Math.ceil(list.length / 3))); return order.filter(([c], n) => n < least || c < 10).map(([, i]) => list[i]);
}
