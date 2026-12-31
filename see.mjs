// For the checks: is a route really drawn on this glasses picture? Only the way is this bright with solid
// 3 by 3 blocks. Your own arrow is too, so the place where it stands does not count.
import { inflateSync } from 'node:zlib';
import { MAP } from './app/src/minimap.mjs';
function pixels(png) {
  let w, h, kind; const data = [];
  for (let i = 8; i < png.length;) {
    const n = png.readUInt32BE(i), type = png.toString('latin1', i + 4, i + 8), b = png.subarray(i + 8, i + 8 + n);
    if (type === 'IHDR') { w = b.readUInt32BE(0); h = b.readUInt32BE(4); kind = b[9]; } else if (type === 'IDAT') data.push(b);
    i += n + 12;
  }
  const each = { 0: 1, 2: 3, 4: 2, 6: 4 }[kind], raw = inflateSync(Buffer.concat(data)), row = w * each, out = Buffer.alloc(row * h);
  for (let y = 0; y < h; y++) for (let x = 0, f = raw[y * (row + 1)]; x < row; x++) {
    const a = x >= each ? out[y * row + x - each] : 0, u = y ? out[(y - 1) * row + x] : 0, c = x >= each && y ? out[(y - 1) * row + x - each] : 0;
    const p = a + u - c, near = Math.abs(p - a) <= Math.abs(p - u) && Math.abs(p - a) <= Math.abs(p - c) ? a : Math.abs(p - u) <= Math.abs(p - c) ? u : c;
    out[y * row + x] = raw[y * (row + 1) + 1 + x] + [0, a, u, (a + u) >> 1, near][f];
  }
  return { w, h, each, row, out };
}
// How bright a dot is, 0 to 255, on the map only: the bottom right corner.
const FROM = MAP.width, END = 288, TOP = END - MAP.height, light = ({ each, row, out }) => (x, y) => out[y * row + x * each + (each > 2 ? 1 : 0)] * (each % 2 ? 1 : out[y * row + x * each + each - 1] / 255);
// Streets and names stay below this, your way lies above it (STEP in minimap.mjs, as the simulator shows it).
const WAY = 175;
// Only the map, without the words: to count how often the map itself changes.
export function mapOnly(png) { const { w, each, row, out } = pixels(png), parts = []; for (let y = TOP; y < END; y++) parts.push(out.subarray(y * row + (w - FROM) * each, (y + 1) * row)); return Buffer.concat(parts); }
// Are there streets under the route? The share of the map that is lit, but fainter than your way.
export function dim(png) { const p = pixels(png), at = light(p); let n = 0, all = 0; for (let y = TOP; y < END; y++) for (let x = p.w - FROM + 2; x < p.w; x++) { all++; if (at(x, y) > 20 && at(x, y) < WAY) n++; } return n / all; }
// How many dots glow in each quarter of a drawing (DRAWING in draw.mjs).
export function quarters(png, { x: left, y: top, width, height }) {
  const at = light(pixels(png)), n = [0, 0, 0, 0];
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (at(left + x, top + y) > 100) n[(x >= width / 2 ? 1 : 0) + (y >= height / 2 ? 2 : 0)]++;
  return n;
}
// The map is in the right corner, or in the left one.
export function route(png, left = false) {
  const p = pixels(png), at = light(p), x0 = left ? 0 : p.w - FROM, mid = x0 + FROM / 2, arrow = (x, y) => Math.abs(x - mid) < 20 && Math.abs(y - TOP - MAP.height * 0.8) < 22; let solid = 0;
  for (let y = TOP + 1; y < END - 1; y++) for (let x = x0 + 1; x < x0 + FROM - 1; x++) { let all = !arrow(x, y); for (let j = -1; j < 2 && all; j++) for (let i = -1; i < 2 && all; i++) all = at(x + i, y + j) > WAY; solid += all; }
  return solid;
}
// How many dots glow below the top line between two columns: is a side really empty?
export function lit(png, from, to, top = 40) { const at = light(pixels(png)); let n = 0; for (let y = top; y < END; y++) for (let x = from; x < to; x++) if (at(x, y) > 60) n++; return n; }
