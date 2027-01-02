// Where you are on the route: pure sums, no drawing and no network.
const R = 6_371_000, rad = Math.PI / 180;
// A flat little map around one point, in metres: good enough for a few kilometres.
export const flat = (lat, lon) => { const k = Math.cos(lat * rad); return ([a, b]) => [(b - lon) * rad * R * k, (lat - a) * rad * R]; };
export const apart = (a, b) => Math.hypot(...flat(a[0], a[1])(b));
export const LOST_M = { walk: 45, bike: 55, drive: 70, ride: Infinity }, LOST_TIMES = 3, THERE_M = { walk: 20, bike: 25, drive: 40, ride: 120 };

export function prepare(route) {
  const sofar = [0]; for (let i = 1; i < route.line.length; i++) sofar.push(sofar[i - 1] + apart(route.line[i - 1], route.line[i]));
  return { ...route, sofar, total: sofar.at(-1) };
}
// In a car a wrong turn shows sooner than by distance alone: you are beside the line, you drive another way than it goes
// from here, and you get further from it. A poor position wanders too, but it comes back: that last part keeps false alarms out.
// Inside a mall or a campus the next road is often only 30 metres away, and 70 metres beside the line never came.
const BESIDE_M = 25, TRAIL_M = 40, OTHER_WAY = 50, AWAY_M = 12;
function astray(route, here, best, last) {
  if (route.by !== 'drive') return {};
  const spot = [here.lat, here.lon], trail = [...(last?.trail ?? []), { spot, off: best.off }]; while (trail.length > 2 && apart(trail[1].spot, spot) > TRAIL_M) trail.shift();
  // Only once you have been on the line: from a parking place you first have to get there.
  const met = last?.met || best.off < 15, from = trail[0].spot, turn = (a, b) => { const [x, y] = flat(...a)(b); return Math.atan2(x, -y) / rad; };
  if (!met || apart(from, spot) < 15 || best.off - trail[0].off < AWAY_M || best.off < Math.max(BESIDE_M, 20 + 1.5 * (here.accuracy ?? 0))) return { met, trail };
  const a = pointAt(route, best.along), b = pointAt(route, Math.min(route.total, best.along + 30)); if (apart([a.lat, a.lon], [b.lat, b.lon]) < 5) return { met, trail };
  const other = Math.abs(((turn(from, spot) - turn([a.lat, a.lon], [b.lat, b.lon]) + 540) % 360) - 180);
  return { met, trail, other: other > OTHER_WAY };
}
// The nearest point of the route. Looking a little ahead of last time first keeps you from jumping to a
// part of the route that passes close by later on.
export function follow(route, here, last = null) {
  const to = flat(here.lat, here.lon); let best = null;
  const look = (from, until) => { for (let i = 0; i < route.line.length - 1; i++) {
    if (route.sofar[i + 1] < from || route.sofar[i] > until) continue;
    const a = to(route.line[i]), b = to(route.line[i + 1]), dx = b[0] - a[0], dy = b[1] - a[1], long = dx * dx + dy * dy, t = long ? Math.max(0, Math.min(1, -(a[0] * dx + a[1] * dy) / long)) : 0;
    const off = Math.hypot(a[0] + t * dx, a[1] + t * dy); if (!best || off < best.off) best = { off, along: route.sofar[i] + t * (route.sofar[i + 1] - route.sofar[i]), heading: Math.atan2(dx, -dy) / rad };
  } };
  // A bad fix can only move you so far; within reach, the near part of the route wins.
  if (last) look(last.along - 40, last.along + 250);
  if (!best || best.off > LOST_M[route.by]) look(-1, Infinity);
  const slack = Math.min(here.accuracy ?? 0, 60), way = astray(route, here, best, last), off = best.off > LOST_M[route.by] + slack || !!way.other;
  const next = route.steps.findIndex((s, i) => i > 0 && route.sofar[s.at] > best.along + 3), step = next < 0 ? route.steps.length - 1 : next;
  const togo = Math.max(0, route.sofar[route.steps[step].at] - best.along), left = route.total - best.along;
  // Time left: the steps still to come, and what is left of this one.
  const now = route.steps[Math.max(0, step - 1)], length = route.sofar[route.steps[step].at] - route.sofar[now.at];
  const seconds = route.steps.slice(step).reduce((sum, s) => sum + s.seconds, 0) + (length ? now.seconds * togo / length : 0);
  return { along: best.along, off: best.off, heading: best.heading, step, togo, left, seconds, misses: off ? (last?.misses ?? 0) + 1 : 0, met: way.met, trail: way.trail,
    // The last turn is often only a few metres before the end: first that turn, then you are there.
    there: left < (route.steps.slice(step).some((s) => !['there', 'straight'].includes(s.turn)) ? Math.min(12, THERE_M[route.by]) : THERE_M[route.by]) && best.off < 60 + slack };
}
export const lost = (f) => f.misses >= LOST_TIMES;

// Big steps far away: a number that keeps changing makes the map wait.
const round = (v, near, far) => { const step = v < near ? 10 : v < far ? 50 : 100; return Math.round(v / step) * step; };
export function distance(m, miles) {
  if (miles) { const ft = m * 3.28084; return ft < 1000 ? `${round(ft, 100, 500)} ft` : `${(m / 1609.34).toFixed(m < 16093 ? 1 : 0)} mi`; }
  return m < 950 ? `${round(m, 100, 300)} m` : `${(m / 1000).toFixed(m < 10_000 ? 1 : 0)} km`;
}
// From how far a turn in a car is near: 25 seconds before it, or 400 metres.
export const soonM = (speed) => Math.max(400, (speed > 0 ? speed : 0) * 25);
// Which exit of a roundabout. The way out of it is a step of its own and does not say the number again.
export const exitOf = (route, i) => { const one = route.steps[i], before = route.steps[i - 1]; return one?.turn !== 'round' ? undefined : one.exit ?? (before?.turn === 'round' ? before.exit : undefined); };
export const lasting = (s) => { const m = Math.max(1, Math.round(s / 60)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; };
// A point some way along the route, for the pretend walk.
export function pointAt(route, along) {
  const i = Math.max(0, Math.min(route.line.length - 2, route.sofar.findLastIndex((m) => m <= along))), long = route.sofar[i + 1] - route.sofar[i], t = long ? Math.min(1, (along - route.sofar[i]) / long) : 0;
  return { lat: route.line[i][0] + t * (route.line[i + 1][0] - route.line[i][0]), lon: route.line[i][1] + t * (route.line[i + 1][1] - route.line[i][1]) };
}
// The part of the way still to come: the only part the map lights up.
export const stretch = (route, from, to) => { const a = pointAt(route, from), b = pointAt(route, to); return [[a.lat, a.lon], ...route.line.filter((_, i) => route.sofar[i] > from + 0.5 && route.sofar[i] < to - 0.5), [b.lat, b.lon]]; };
// Speed as the signs say it. Phones report a missing speed as -1.
export const speed = (ms, miles) => (Number.isFinite(ms) && ms >= 0 ? Math.round(ms * (miles ? 2.23694 : 3.6)) : null);
export const limitAt = (route, along, miles) => { const l = route.limits?.find((x) => along >= x.from && along < x.to); return l ? (miles ? Math.round(l.kmh / 1.60934 / 5) * 5 : l.kmh) : null; };
export const cameraAhead = (route, along, within = 800) => { const c = route.cameras?.find((x) => x > along + 5); return c !== undefined && c - along < within ? c - along : null; };
// One part of a trip by train or bus, as a route of its own.
export const legRoute = (l) => prepare({ by: l.ride ? 'ride' : 'walk', metres: l.metres, seconds: l.seconds, line: l.way, steps: l.ride ? [{ turn: 'straight', say: l.line, at: 0, seconds: l.seconds }, { turn: 'there', say: l.off, at: l.way.length - 1, seconds: 0 }] : l.steps });
