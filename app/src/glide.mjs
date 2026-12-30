// The phone says where you are about once a second. In between, the map keeps gliding along the route.
// Only the drawing uses this guess: the turns, a new way and arriving go by the real positions alone.
import { LOST_M, pointAt } from './nav.mjs';
import { LOW, zoomOf } from './minimap.mjs';
const CHORD = { walk: [4, 8], bike: [8, 14], drive: [12, 22], ride: [20, 40] }, GUESS_S = 2.5, SETTLE_S = 0.7, PAST_S = 1.2, PAST_M = 8, ZOOM_S = 0.4, TURN_S = 50;
// Further from the line than this, the map believes your position and not the route. And a jump this big is no glide.
const NEAR_M = { walk: 14, bike: 16, drive: 20, ride: Infinity }, JUMP_M = { walk: 15, bike: 25, drive: 60, ride: 200 };
const M = 111_195, east = (lat) => M * Math.cos(lat * Math.PI / 180), turned = (a, b) => ((a - b + 540) % 360) - 180;
const between = (a, b) => { const x = (b.lon - a.lon) * east(a.lat), y = (b.lat - a.lat) * M; return { metres: Math.hypot(x, y), heading: Math.atan2(x, y) * 180 / Math.PI }; };
// Which way the map points: from a little behind you to a little ahead, so a corner turns it bit by bit.
export function headingAt(route, along, other = 0, until = route.total) {
  const [back, front] = CHORD[route.by] ?? CHORD.walk, way = between(pointAt(route, Math.max(0, along - back)), pointAt(route, Math.min(route.total, along + front, Math.max(along, until))));
  return way.metres < 3 ? other : way.heading;
}
// The next real corner. Until a position of yours lies past it, nobody knows whether you take it.
// On foot your own direction (mine) tells it sooner than a wobbling position.
export function corner(route, along, mine) {
  for (const s of route.steps) {
    const at = route.sofar[s.at]; if (at < along - 4 || at <= 0 || at >= route.total) continue;
    const then = between(pointAt(route, at), pointAt(route, at + 10)).heading, before = between(pointAt(route, Math.max(0, at - 10)), pointAt(route, at)).heading;
    if (Math.abs(turned(then, before)) > 30 && !(mine !== undefined && at - along < 8 && Math.abs(turned(mine, then)) < 40 && Math.abs(turned(mine, before)) > 40)) return at;
  }
  return Infinity;
}
const ease = (a, b, dt, jump) => { const far = between(a, b).metres; if (far > jump || far < 0.05) return b; const k = 1 - Math.exp(-dt / SETTLE_S); return { ...b, lat: a.lat + (b.lat - a.lat) * k, lon: a.lon + (b.lon - a.lon) * k }; };
// The next picture: where you are by now, which way is up, and how far it is zoomed. "last" is the picture before.
export function glide(last, { nav, here, hereAt = 0, hereOld }, t, late = 0) {
  const { route, at: f } = nav, by = route.by, id = [nav.n, nav.leg].join(), same = last?.id === id ? last : null, sameWay = same?.total === route.total, dt = same ? Math.max(0, t - same.t) / 1000 : 0;
  // A swipe zooms at once; the zoom that comes by itself takes its time.
  const want = zoomOf({ nav, here }), mine = `${nav.zoom}${!!nav.swiped}`, most = Math.exp(ZOOM_S * dt), scale = same?.mine === mine ? Math.max(same.scale / most, Math.min(same.scale * most, want)) : want;
  const base = { id, t, mine, scale, total: route.total }, face = (to) => (same ? same.heading + Math.max(-TURN_S * dt, Math.min(TURN_S * dt, turned(to, same.heading))) : to);
  if (!f) return { ...base, on: false, along: 0, here, heading: same?.heading ?? 0, rest: scale === want };
  // What the real positions say: how fast, which way, and whether you are going back.
  let fix = same?.fix;
  if (fix?.at !== hereAt || !sameWay) {
    const s = fix ? (hereAt - fix.at) / 1000 : 0, known = Number.isFinite(here.speed) && here.speed >= 0, gone = sameWay ? f.along - fix.along : 0;
    const step = between(fix?.from ?? here, here), far = step.metres > 8, trail = [...(sameWay || fix ? fix?.trail ?? [] : []), { at: hereAt, here }].filter((x) => hereAt - x.at <= 4000), moved = between(trail[0].here, here);
    // Even does not say whether "heading" is the way you go or the way the phone points: on foot it counts only once your own steps have agreed with it.
    const says = here.speed > (by === 'walk' ? 0.8 : 3) && Number.isFinite(here.heading) && here.heading >= 0, apart = says && moved.metres > 5 ? Math.abs(turned(here.heading, moved.heading)) : undefined;
    const trust = apart === undefined ? fix?.trust ?? 0 : apart < 50 ? 3 : apart > 75 ? Math.max(0, (fix?.trust ?? 0) - 1) : fix?.trust ?? 0, told = says && (by !== 'walk' || (trust > 0 && !(apart > 75)));
    // On foot you turn on the spot. Twice in a row another way than the street, here or just round the corner: then it follows you, not the route.
    const mine = by !== 'walk' ? undefined : told ? here.heading : moved.metres > 5 ? moved.heading : undefined, streets = [-15, 0, 15].map((d) => headingAt(route, Math.max(0, Math.min(route.total, f.along + d)), f.heading));
    const stray = mine === undefined ? fix?.stray ?? 0 : Math.min(...streets.map((w) => Math.abs(turned(mine, w)))) > 60 ? (fix?.stray ?? 0) + 1 : 0;
    fix = { at: hereAt, along: f.along, pace: known ? here.speed : s > 0.3 && s < 6 ? Math.max(0, Math.min(60, gone / s)) : 0, back: gone < -0.5 ? (fix.back ?? 0) + 1 : gone > 0.5 ? 0 : fix?.back ?? 0, from: !fix || far ? here : fix.from, trail, trust, stray, mine, course: told ? here.heading : far ? step.heading : fix?.course };
  }
  const pace = hereOld || fix.pace < 0.5 ? 0 : fix.pace, ahead = Math.min(GUESS_S, Math.max(0, t - hereAt) / 1000 + late), moving = ahead < GUESS_S ? pace : 0;
  const near = Math.min(LOST_M[by], Math.max(NEAR_M[by], 1.5 * (here.accuracy ?? 0))), on = fix.stray < 2 && !f.misses && f.off < near * (!same || same.on ? 1 : 0.7);
  if (!on) {
    const way = fix.course ?? same?.heading ?? f.heading, a = way * Math.PI / 180, on2 = fix.course === undefined ? 0 : pace * ahead;
    const spot = { lat: here.lat + Math.cos(a) * on2 / M, lon: here.lon + Math.sin(a) * on2 / east(here.lat) }, heading = face(way);
    // A new position moves the map over bit by bit, too.
    const was = same && { lat: same.here.lat + Math.cos(a) * moving * dt / M, lon: same.here.lon + Math.sin(a) * moving * dt / east(here.lat) }, now = was ? ease(was, spot, dt, JUMP_M[by]) : spot;
    return { ...base, on, along: f.along, fix, here: now, heading, rest: between(now, spot).metres < 1 && !moving && scale === want && Math.abs(turned(way, heading)) < 1 };
  }
  // The phone is about a second late, so at a corner you are already round it: go on for that second. Further on it waits for a real position.
  const turn = corner(route, f.along, fix.mine), past = Math.min(PAST_M, pace * PAST_S), back = fix.back >= 2, target = Math.min(route.total, Math.max(f.along, turn + past), f.along + (back ? 0 : pace * ahead));
  let along = target;
  if (same?.on && sameWay && Math.abs(target - same.along) < Math.max(JUMP_M[by], pace * 4)) {
    const guess = same.along + (back ? 0 : Math.min(moving * dt, Math.max(0, turn + past - same.along))); along = Math.min(route.total, guess + (target - guess) * (1 - Math.exp(-dt / SETTLE_S)));
    // On the way it waits for you and does not slide back, unless you really go back. Standing still, a few metres of noise do not move it.
    // On foot a wobbling position only slows it down: standing still for seconds looks stuck.
    const creep = by === 'walk' && same.along - target < 10 ? Math.min(0.4 * moving * dt, Math.max(0, turn + past - same.along)) : 0;
    if (moving > 0.7 && !back) along = Math.max(along, Math.min(route.total, same.along + creep)); else if (!moving && Math.abs(target - same.along) < 4) along = same.along;
  }
  const way = headingAt(route, Math.min(along, Math.max(f.along, turn + past / 2)), f.heading, turn + past / 2), heading = face(way);
  // Back on the route it slides over to it.
  const spot = pointAt(route, along), aside = same && (!same.on || same.aside), now = aside ? ease({ lat: same.here.lat + spot.lat - pointAt(route, same.along).lat, lon: same.here.lon + spot.lon - pointAt(route, same.along).lon }, spot, dt, JUMP_M[by]) : spot, beside = aside && between(now, spot).metres > 0.5;
  return { ...base, on, along, aside: beside, fix, here: now, heading, rest: !beside && !moving && scale === want && Math.abs(target - along) < 4 && Math.abs(turned(way, heading)) < 1 };
}
// How often a new picture may go out. Each one costs battery: quick where it helps (near a turn, in a bend, off the route),
// slower on a long straight, half as often when the glasses are nearly empty. The microphone needs the same Bluetooth.
const SOON_M = { walk: 120, bike: 200, drive: 400, ride: 400 };
export function paceMs({ nav, battery = null, mic = false, bending = false }) {
  if (mic) return 500;
  const quick = bending || !nav.at || nav.at.misses > 0 || nav.at.togo < SOON_M[nav.route.by];
  return (quick ? 130 : 200) * (battery !== null && battery <= LOW ? 2 : 1);
}
// Is it worth a new picture? Not for less than you can see.
// How long to keep between two map pictures, from how long the last ones took. Even steps look smoother than now a quick one and
// now a slow one. On a slow link it rests a little as well, so taps and words keep working.
export function evenly(took) { const last = took.slice(-8).sort((a, b) => a - b), usual = last[Math.floor((last.length - 1) * 0.75)] ?? 0; return usual > 500 ? usual * 4 / 3 : usual + 10; }
export const differs = (a, b) => Math.abs(turned(a.heading, b.heading)) > 1 || between(b.here, a.here).metres > b.scale || Math.abs(a.scale / b.scale - 1) > 0.01;
