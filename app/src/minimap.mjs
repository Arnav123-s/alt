// The street map: like a phone map at night, but quiet (the user, 2026-12-29: "more subtle ... easier to follow", "no need to make it
// too bright, just if the route is distinguishable"). Thin faint streets, two names, and your way in a soft middle tone up to
// an arrowhead just round your next turn; after that it is fainter. It lies flat and small in the corner: until 0.1.12 it leaned back
// like a road and zoomed in on every turn, and that confused the sense of distance (the user, 2026-12-31).
// One small picture: every dot costs time on the way to the glasses, and two pictures made each step of a turn twice as slow.
import { flat, pointAt, stretch } from './nav.mjs';
import { ZOOMS, wordsOf } from './maps.mjs';
export const MAP = { width: 144, height: 88 }, PARTS = 1;
// From here on the battery of the glasses is nearly empty, in percent.
export const LOW = 20;
// At most this many signs at once, and only the next ones.
const SIGNS = 2, SIGN = { stop: [11, 6], yield: [7, 6], light: [3, 8] };
// Dot by dot, for a font is a blur at this size.
const STOP = ['111011101110111', '100001001010101', '111001001010111', '001001001010100', '111001001110100'];
const YIELD = ['1111111111111', '0110000000110', '0110000000110', '0011000001100', '0011000001100', '0001100011000', '0001100011000', '0000110110000', '0000110110000', '0000011100000', '0000001000000'];
const ROOM = 1500;
// The lens has 16 steps and the middle ones already look strong, so streets stay in the lowest three and nothing is at full brightness.
const STEP = { water: 1, 1: 1, 2: 1, 3: 2, name: 3, way: 5, later: 3, turn: 7, me: 8 }, METRES = { 1: 2, 2: 5, 3: 9 }, LEAST = { 1: 1, 2: 2, 3: 4 }, MOST = { 1: 1, 2: 3, 3: 6 }, WAY = 6, NAMES = 2;
const SHORT = [[/\bStreet\b/, 'St'], [/\bAvenue\b/, 'Ave'], [/\bBoulevard\b/, 'Blvd'], [/\bRoad\b/, 'Rd'], [/\bDrive\b/, 'Dr'], [/\bExpressway\b/, 'Expy'], [/\bParkway\b/, 'Pkwy'], [/\bHighway\b/, 'Hwy'], [/\bNorth\b/, 'N'], [/\bSouth\b/, 'S'], [/\bEast\b/, 'E'], [/\bWest\b/, 'W'], [/stra(ß|ss)e\b/, 'str.']];
export const short = (name) => { const s = SHORT.reduce((t, [from, to]) => t.replace(from, to), name); return s.length > 17 ? `${s.slice(0, 15).trim()}..` : s; };
// In a car it shows about the next ten seconds: wider when fast. Never closer because a turn comes: things that grow look as if they
// come at you. After a swipe your own choice stays.
export function zoomOf({ nav, here }) {
  if (nav.by !== 'drive' || nav.swiped || !nav.at) return ZOOMS[nav.zoom];
  return ZOOMS[nav.zoom] + (3.6 - ZOOMS[nav.zoom]) * Math.max(0, Math.min(1, ((here?.speed ?? 0) - 16) / 12));
}
// What to draw for one picture of the glide (glide.mjs). "kept" is where the names stood in the picture before.
export function mapOf(s, land, { along, here, heading, scale, fix }, kept) {
  const { nav } = s, cameras = (nav.route.cameras ?? []).filter((c) => c > along).map((c) => { const p = pointAt(nav.route, c); return [p.lat, p.lon]; }), step = nav.route.steps[nav.at?.step ?? 1];
  // The way up to a little past your next turn, and the rest. Nothing to mark where the route ends.
  const at = nav.at && step ? nav.route.sofar[step.at] : 0, bend = at > along && at < nav.route.total - 1 ? Math.min(nav.route.total, at + 20 * scale) : nav.route.total;
  const signs = (nav.route.signs ?? []).filter((x) => x.m > along + 2).slice(0, SIGNS).map((x) => ({ m: x.m, kind: x.kind, at: pointAt(nav.route, x.m), from: pointAt(nav.route, Math.max(0, x.m - 8)) }));
  return { here, heading, signs, metresPerPixel: scale, kept, way: stretch(nav.route, along, bend), later: stretch(nav.route, bend, nav.route.total), turning: bend < nav.route.total, land, to: nav.to, cameras, car: nav.by !== 'walk', fast: Math.max(0, Math.min(1, ((fix?.pace ?? 0) - 10) / 12)), next: step?.say ?? '', named: wordsOf(s) !== 'none' };
}
// Every tone is drawn alone and then set as one solid step of the lens. With soft edges a thin faint street that fell between
// two rows of dots became two halves too dark to show, so it blinked with every picture. Brighter things get an edge of half
// their brightness, chosen here and not by the lens, so they are not jagged.
const picture = new Uint8Array(MAP.width * MAP.height), EVERYWHERE = [0, 0, MAP.width, MAP.height];
export const steps = () => picture;
// Only the part that was drawn on ("box") is read back: reading everything for each tone made a slow phone fall behind.
export function ink(c, step, draw, box = EVERYWHERE, onto = picture) {
  const w = MAP.width, x0 = Math.max(0, Math.floor(box[0])), y0 = Math.max(0, Math.floor(box[1])), x1 = Math.min(w, Math.ceil(box[2])), y1 = Math.min(MAP.height, Math.ceil(box[3])), wide = x1 - x0; if (wide < 1 || y1 - y0 < 1) return;
  c.clearRect(0, 0, w, MAP.height); c.fillStyle = c.strokeStyle = '#fff'; draw(); const { data } = c.getImageData(x0, y0, wide, y1 - y0), soft = step > 2 ? Math.ceil(step / 2) : 0, full = soft ? 153 : 115;
  for (let y = y0, k = 3; y < y1; y++) for (let i = y * w + x0, end = i + wide; i < end; i++, k += 4) { const a = data[k]; if (a >= full) onto[i] = step; else if (soft && a > 50 && onto[i] < soft) onto[i] = soft; }
}
export const clean = (c) => { picture.fill(0); c.lineCap = c.lineJoin = 'round'; };
export const show = (c) => { const all = c.createImageData(MAP.width, MAP.height), dots = new Uint32Array(all.data.buffer); for (let i = 0; i < dots.length; i++) dots[i] = 0xff000000 | picture[i] * 0x111111; c.putImageData(all, 0, 0); };
// Which roads matter most. A slanted line costs the way to the glasses about 5 bytes for every row it crosses, and time with them: a
// motorway with every side street around it came once a second. So in a car there is room for a number of rows, less the faster you go.
const RANK = { motorway: 0, trunk: 0, primary: 1, secondary: 2, tertiary: 3 }, rankOf = (s) => RANK[s.kind] ?? (s.width > 2 ? 2 : s.width > 1 ? 4 : 5), ALL = 5, FULL_ROOM = 370, FAST_ROOM = 165, SHEETS = [...Array(ALL + 1)].map(() => new Uint8Array(MAP.width * MAP.height));
export function drawMap(c, { here, heading = 0, metresPerPixel: scale, way, later = [], turning = false, land, to, cameras = [], signs = [], car = false, fast = 0, next = '', named = true, kept = new Map() }) {
  const { width: w, height: h } = MAP, on = flat(here.lat, here.lon), a = -heading * Math.PI / 180, cx = w / 2, cy = h * 0.8, cos = Math.cos(a), sin = Math.sin(a);
  // Across and ahead, in dots.
  const lay = (p) => { const [x, y] = on(p), u = x / scale, v = y / scale; return [u * cos - v * sin, -(u * sin + v * cos)]; };
  const put = ([u, v]) => [cx + u, cy - v], BACK = -210, cut = (p, q) => { const t = (BACK - p[1]) / (q[1] - p[1]); return [p[0] + t * (q[0] - p[0]), BACK]; };
  // Every piece of a line that can be seen, as [from, to] on the picture.
  const pieces = (line) => { const out = []; let last = null; for (const p of line) { const now = lay(p); if (last && (last[1] > BACK || now[1] > BACK)) { const f = last[1] < BACK ? cut(last, now) : last, t = now[1] < BACK ? cut(now, last) : now, A = put(f), B = put(t); if (Math.max(A[0], B[0]) > -30 && Math.min(A[0], B[0]) < w + 30 && Math.max(A[1], B[1]) > -30 && Math.min(A[1], B[1]) < h + 30 && Math.min(f[1], t[1]) < ROOM) out.push([A, B]); } last = now; } return out; };
  const line = (list, width, step, onto) => {
    if (!list.length) return; const box = [w, h, 0, 0], r = width * 2 + 2; for (const [A, B] of list) { box[0] = Math.min(box[0], A[0] - r, B[0] - r); box[1] = Math.min(box[1], A[1] - r, B[1] - r); box[2] = Math.max(box[2], A[0] + r, B[0] + r); box[3] = Math.max(box[3], A[1] + r, B[1] + r); }
    ink(c, step, () => { c.lineWidth = Math.max(1, width); for (const [A, B] of list) { c.beginPath(); c.moveTo(...A); c.lineTo(...B); c.stroke(); } }, box, onto);
  };
  const shape = (points) => { const p = new Path2D(); points.forEach((q, i) => (i ? p.lineTo(...q) : p.moveTo(...q))); p.closePath(); return p; }, round = ([x, y], r) => [x - r, y - r, x + r, y + r], solid = (points, step, edge, box) => { const p = shape(points); ink(c, 0, () => { c.lineWidth = edge; c.stroke(p); }, box); ink(c, step, () => c.fill(p), box); };
  const area = (rings) => { c.beginPath(); for (const ring of rings) { const pts = ring.map(lay).map(([u, v]) => put([u, Math.max(v, BACK)])); pts.forEach((p, i) => (i ? c.lineTo(...p) : c.moveTo(...p))); c.closePath(); } c.fill('evenodd'); };
  clean(c);
  // Not in a car: a river is large, and its edges cost a fifth of the speed.
  if (!car && land?.water?.length) ink(c, STEP.water, () => { for (const x of land.water) area(x); });
  const roads = (land?.streets ?? []).filter((s) => s.width > 1 || scale < 1 || (car && s.kind === 'service')).map((s) => ({ ...s, list: pieces(s.line) })).filter((s) => s.list.length);
  const wide = (k) => Math.min(MOST[k], Math.max(LEAST[k], METRES[k] / scale)), room = FULL_ROOM + (FAST_ROOM - FULL_ROOM) * fast, was = kept.rank ?? ALL; let rank = 0, sum = 0;
  // Each kind of road on a sheet of its own, the biggest first: how many edges does it add? Overlapping lines count once.
  for (let k = 0; k <= ALL; k++) {
    const sheet = SHEETS[k].fill(0), mine = roads.filter((s) => rankOf(s) === k); for (const n of [1, 2, 3]) line(mine.filter((s) => s.width === n).flatMap((s) => s.list), wide(n), STEP[n], sheet);
    if (car && mine.length) for (let i = 1; i < sheet.length; i++) if (sheet[i] > sheet[i - 1]) sum++;
    // Streets that are gone come back only when there is clearly room for them, or they would come and go.
    if (!car || sum <= room * (k > was ? 0.7 : 1)) rank = k; else break;
  }
  // Small roads first, big ones over them. Far away, paths only clutter it.
  for (let k = rank; k >= 0; k--) { const sheet = SHEETS[k]; for (let i = 0; i < sheet.length; i++) if (sheet[i]) picture[i] = sheet[i]; }
  const now = way?.length > 1 ? pieces(way) : [], after = later.length > 1 ? pieces(later) : [], path = [...now, ...after];
  line(path, WAY + 6, 0); line(after, WAY - 3, STEP.later); line(now, WAY, STEP.way);
  // The arrowhead of the next turn points where you go after it.
  if (turning && way.length > 1 && lay(way.at(-1))[1] > BACK) {
    const [x, y] = put(lay(way.at(-1))), [fx, fy] = put(lay(way.at(-2))), d = Math.hypot(x - fx, y - fy) || 1, dx = (x - fx) / d, dy = (y - fy) / d, k = 0.8;
    solid([[x + dx * 11 * k, y + dy * 11 * k], [x - dx * 4 * k - dy * 10 * k, y - dy * 4 * k + dx * 10 * k], [x - dx * 4 * k + dy * 10 * k, y - dy * 4 * k - dx * 10 * k]], STEP.turn, 5, round([x, y], 11 * k + 6));
  }
  const marks = []; for (const p of cameras) { const v = lay(p); if (v[1] < BACK) continue; const [x, y] = put(v); marks.push(round([x, y], 9)); ink(c, 0, () => c.fillRect(x - 7, y - 7, 14, 14), round([x, y], 9)); ink(c, STEP.me, () => { c.lineWidth = 2; c.strokeRect(x - 5, y - 5, 10, 10); }, round([x, y], 9)); }
  if (to && lay([to.lat, to.lon])[1] > BACK) { const [x, y] = put(lay([to.lat, to.lon])); const ring = new Path2D(); ring.arc(x, y, 9, 0, 7); ink(c, 0, () => c.fill(ring), round([x, y], 13)); ink(c, STEP.me, () => { c.lineWidth = 4; c.stroke(ring); }, round([x, y], 13)); }
  // Names stand upright and never cover the way or each other. The street of your next turn comes first, then big roads.
  // A name stays at its own spot on the street and moves along with it, until it leaves the map or gets in the way.
  const spotOf = ([x, y]) => { const d = cy - y, v = d, u = x - cx, k = Math.PI / 180 * 6_371_000; return [here.lat + (v * cos + u * sin) * scale / k, here.lon + (u * cos - v * sin) * scale / (k * Math.cos(here.lat * Math.PI / 180))]; }, stay = new Map();
  const taken = [[cx - 14, cy - 16, cx + 14, cy + 14], ...marks], hits = (b) => taken.some((t) => b[0] < t[2] && b[2] > t[0] && b[1] < t[3] && b[3] > t[1]);
  for (const [A, B] of path) { const n = Math.ceil(Math.hypot(B[0] - A[0], B[1] - A[1]) / 6); if (n < 200) for (let i = 0; i <= n; i++) { const x = A[0] + (B[0] - A[0]) * i / n, y = A[1] + (B[1] - A[1]) * i / n, r = 6; if (x > 0 && x < w && y > 0 && y < h) taken.push([x - r, y - r, x + r, y + r]); } }
  // A sign stands beside your way, on the right if there is room, and never on the turn or the way itself: no room, no sign.
  const sides = new Map(), tip = turning && way.length > 1 ? round(put(lay(way.at(-1))), 13) : null, goal = to ? round(put(lay([to.lat, to.lon])), 13) : null; if (tip) taken.push(tip); if (goal) taken.push(goal);
  for (const { m, kind, at, from } of signs) {
    const v = lay([at.lat, at.lon]), u = lay([from.lat, from.lon]), l = Math.hypot(v[0] - u[0], v[1] - u[1]); if (v[1] < BACK || !l) continue;
    const [px, py] = put(v), [W, H] = SIGN[kind], rx = (v[1] - u[1]) / l, ry = (v[0] - u[0]) / l, out = 9 + Math.abs(rx) * W + Math.abs(ry) * H, was = kept.sides?.get(m) ?? 1;
    // It stays on the side where it was, or it would jump across the road while you drive.
    const side = [was, -was].find((k) => { const x = px + rx * out * k, y = py + ry * out * k; return x > W && x < w - W && y > H && y < h - H && !taken.slice(1).some((t) => x - W < t[2] && x + W > t[0] && y - H < t[3] && y + H > t[1]); }); if (!side) continue;
    const x = Math.round(px + rx * out * side), y = Math.round(py + ry * out * side), box = [x - W - 3, y - H - 3, x + W + 3, y + H + 3], dots = (rows, left, top) => rows.forEach((row, j) => [...row].forEach((d, i) => d === '1' && c.fillRect(left + i, top + j, 1, 1)));
    ink(c, 0, () => c.fillRect(x - W - 1, y - H - 1, W * 2 + 2, H * 2 + 2), box);
    if (kind === 'light') ink(c, STEP.turn, () => { for (const d of [-5, 0, 5]) c.fillRect(x - 1, y + d - 1, 3, 3); }, box);
    else if (kind === 'stop') { ink(c, STEP.later, () => { c.fillRect(x - 8, y - 5, 17, 1); c.fillRect(x - 8, y + 5, 17, 1); c.fillRect(x - 10, y - 3, 1, 7); c.fillRect(x + 10, y - 3, 1, 7); for (const [a, b] of [[-9, -4], [9, -4], [-9, 4], [9, 4]]) c.fillRect(x + a, y + b, 1, 1); }, box); ink(c, STEP.me, () => dots(STOP, x - 7, y - 2), box); }
    else ink(c, STEP.turn, () => dots(YIELD, x - 6, y - 5), box);
    sides.set(m, side); taken.push([x - W - 2, y - H - 2, x + W + 2, y + H + 2]);
  }
  const names = new Map(); for (const n of (named && land?.names) || []) { const x = names.get(n.name) ?? { width: 0, lines: [] }; x.width = Math.max(x.width, n.width); x.lines.push(n.line); names.set(n.name, x); }
  const shown = (x) => x.width > (rank > 3 ? 1 : rank > 1 ? 2 : 3), order = [...names].filter(([name, x]) => shown(x) || next.includes(name)).map(([name, x]) => ({ name, rank: next.includes(name) ? 9 : x.width + (kept.has(name) ? 4 : 0), spots: x.lines.flatMap(pieces).flatMap(([A, B]) => { const n = Math.min(40, Math.ceil(Math.hypot(B[0] - A[0], B[1] - A[1]) / 14)); return [...Array(n + 1)].map((_, i) => [A[0] + (B[0] - A[0]) * i / (n || 1), A[1] + (B[1] - A[1]) * i / (n || 1)]); }).filter(([x, y]) => x > 0 && x < w && y > 10 && y < h - 10) })).filter((x) => x.spots.length > 1).sort((x, y) => y.rank - x.rank || y.spots.length - x.spots.length);
  c.font = '600 15px system-ui, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; let count = 0;
  // In a car one name at a time, and at speed only that of your next street: a long name costs as much time as a street.
  const quick = car && fast > (kept.quick ? 0.5 : 0.7);
  for (const n of order) {
    if (count === (car ? 1 : NAMES)) break;
    if (quick && n.rank !== 9) continue;
    const t = short(n.name), half = c.measureText(t).width / 2 + 3;
    const from = ([x, y]) => Math.hypot(x - cx, y - h * 0.4), old = kept.has(n.name) && lay(kept.get(n.name)), fits = (list) => list.filter(([x, y]) => x > 0 && x < w && y > 10 && y < h - 10).map(([x, y]) => [Math.max(half, Math.min(w - half, x)), y, x]).filter(([x, , was]) => Math.abs(x - was) < half * 0.7).sort((x, y) => from(x) - from(y)).find(([x, y]) => !hits([x - half, y - 10, x + half, y + 10])), spot = (old && old[1] > BACK && fits([put(old)])) || fits(n.spots);
    if (!spot) continue;
    const [x, y, was] = spot; stay.set(n.name, spotOf([was, y])); taken.push([x - half - 4, y - 14, x + half + 4, y + 14]); count++;
    const X = Math.round(x), Y = Math.round(y); const box = [X - half - 5, Y - 15, X + half + 5, Y + 15]; ink(c, 0, () => { c.lineWidth = 5; c.strokeText(t, X, Y); }, box); ink(c, n.rank === 9 ? STEP.way : STEP.name, () => c.fillText(t, X, Y), box);
  }
  solid([[cx, cy - 12], [cx + 9, cy + 9], [cx, cy + 4], [cx - 9, cy + 9]], STEP.me, 5, round([cx, cy], 18));
  show(c);
  stay.rank = rank; stay.quick = quick; stay.sides = sides;
  return stay;
}
