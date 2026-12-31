// The still arrow for driving, a choice in place of the small street map (the user, 2026-12-31: the map "removes your sense of distance").
// A picture in the glasses always floats a few metres away, and the road is much further. So nothing here pretends to be a road:
// it is flat, it never slides, leans or zooms, and it changes about seven times from one turn to the next. Far from a turn there
// is only a faint "straight on"; near one the arrow lights up and its stem fills, step by step, until it is full at the turn.
import { exitOf, soonM } from './nav.mjs';
import { MAP, clean, ink, show } from './minimap.mjs';
export const FILL = 5;
// The phone is about a second late, and at the last metres it is already full. Nobody can read a change after the turn.
const LATE_S = 1.2, FULL_M = 15, NONE = { kind: 'none' };
// What to show now. "was" is the answer before: near stays near, and a wobbling position never empties the arrow.
export function signOf({ nav, here, hereOld }, was) {
  const f = nav.at, step = f && nav.route.steps[f.step];
  if (!step || hereOld || f.misses || nav.asking) return { ...was, look: NONE };
  const id = [nav.n, nav.route.total, f.step].join(), same = was?.id === id ? was : null, speed = here?.speed > 0 ? here.speed : 0, from = same?.from ?? (f.togo < soonM(speed) ? soonM(speed) : null);
  if (from === null || step.turn === 'straight') return { id, from, part: 0, look: { kind: 'ahead' } };
  const togo = f.togo - speed * LATE_S - FULL_M, part = Math.max(same?.part ?? 0, Math.min(FILL, Math.max(0, Math.floor(FILL * (1 - togo / from)))));
  return { id, from, part, look: { kind: step.turn, ...(step.turn === 'round' && { exit: exitOf(nav.route, f.step) }), part } };
}
// The way of each arrow, on a sheet of 200 dots that is made as small as the map: first the stem that fills, from below. The last point is the tip.
const PATHS = { left: [[118, 112], [118, 42], [62, 42]], 'slight-left': [[116, 112], [116, 66], [78, 28]], back: [[128, 112], [128, 32], [80, 32], [80, 80]], straight: [[100, 112], [100, 26]], there: [[100, 112], [100, 66]], round: [[100, 112], [100, 84]] };
const SHEET = 200, K = MAP.width / SHEET;
const mirror = (path) => path.map(([x, y]) => [SHEET - x, y]); PATHS.right = mirror(PATHS.left); PATHS['slight-right'] = mirror(PATHS['slight-left']);
// Steps of the lens, as on the street map: never full brightness, and what is still to come is faint.
const DIM = 2, FAINT = 3, LIT = 6, WIDE = 12;
export function drawSign(c, { kind, part = 0, exit }) {
  clean(c);
  const lines = (list, width, step) => ink(c, step, () => { c.lineWidth = width * K; for (const [a, b] of list) { c.beginPath(); c.moveTo(a[0] * K, a[1] * K); c.lineTo(b[0] * K, b[1] * K); c.stroke(); } }), pairs = (path) => path.slice(1).map((p, i) => [path[i], p]);
  const ring = (x, y, r) => pairs([...Array(33)].map((_, i) => [x + r * Math.cos(i * Math.PI / 16), y + r * Math.sin(i * Math.PI / 16)]));
  // The two short lines of the tip, back from where it points.
  const tip = ([[x0, y0], [x, y]], size) => { const l = Math.hypot(x - x0, y - y0), dx = (x - x0) / l, dy = (y - y0) / l; return [1, -1].map((k) => [[x, y], [x - size * (dx + k * dy), y - size * (dy - k * dx)]]); };
  if (kind === 'ahead') { const path = [[100, 108], [100, 74]]; lines([path, ...tip(path, 12)], 5, FAINT); }
  const path = PATHS[kind]; if (!path) return show(c);
  const [stem, ...rest] = pairs(path), up = [stem[0], stem[0].map((v, i) => v + (stem[1][i] - v) * part / FILL)];
  lines([stem], WIDE, DIM); if (part) lines([up], WIDE, LIT);
  if (kind === 'there') lines([...ring(100, 40, 20), [[99, 40], [101, 40]]], 7, LIT);
  else if (kind === 'round') {
    lines(ring(100, 46, 34), 8, LIT);
    if (exit) { c.font = `700 ${Math.round(40 * K)}px system-ui, sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; ink(c, LIT, () => c.fillText(`${exit}`, 100 * K, 48 * K)); }
  } else lines([...rest, ...tip(pairs(path).at(-1), 20)], WIDE, LIT);
  show(c);
}
