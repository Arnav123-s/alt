// A drawing the strong AI made comes as line art (SVG) and becomes four plain pictures here.
// Loaded as a picture, nothing in it can run or fetch anything.
import { DRAWING } from './draw.mjs';
export async function tilesOf(svg) {
  const img = new Image(); img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`; await img.decode();
  const w = DRAWING.width / 2, h = DRAWING.height / 2, tile = Object.assign(document.createElement('canvas'), { width: w, height: h }), pen = tile.getContext('2d'), out = [];
  for (let i = 0; i < 4; i++) { pen.fillStyle = '#000'; pen.fillRect(0, 0, w, h); pen.drawImage(img, -(i % 2) * w, -(i >> 1) * h, DRAWING.width, DRAWING.height); out.push(new Uint8Array(await (await new Promise((r) => tile.toBlob(r, 'image/png'))).arrayBuffer())); }
  return out;
}
