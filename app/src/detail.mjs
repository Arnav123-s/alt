// Only for the checks (?bluetooth): how much detail a map picture has, as the bytes left of it after packing (LZ4, 4 bits a dot),
// the way the kit sends it. On real glasses with an iPhone a picture took 150 ms and about 0.15 ms more for each such byte
// (measured by g2-engine, docs/g2-platform.md, 2026-10-09).
export function detail(steps) {
  const b = new Uint8Array(steps.length >> 1), seen = new Int32Array(65536).fill(-1), end = b.length; for (let i = 0; i < end; i++) b[i] = steps[2 * i] << 4 | steps[2 * i + 1];
  const more = (v) => (v >= 15 ? 1 + Math.floor((v - 15) / 255) : 0); let i = 0, from = 0, n = 0;
  while (i < end - 12) {
    const k = Math.imul(b[i] | b[i + 1] << 8 | b[i + 2] << 16 | b[i + 3] << 24, 2654435761) >>> 16, m = seen[k]; seen[k] = i;
    if (m < 0 || b[m] !== b[i] || b[m + 1] !== b[i + 1] || b[m + 2] !== b[i + 2] || b[m + 3] !== b[i + 3]) { i++; continue; }
    let l = 4; while (i + l < end - 5 && b[m + l] === b[i + l]) l++;
    n += 3 + more(i - from) + i - from + more(l - 4); i += l; from = i;
  }
  return n + 1 + more(end - from) + end - from;
}
