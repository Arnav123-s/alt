// A drawing the strong AI made comes as line art (SVG) and becomes four plain pictures here.
// Loaded as a picture, nothing in it can run or fetch anything.
import { DRAWING } from './draw.mjs';
// A part of a web page as four pictures in 8 greys: more greys look hardly better and take longer to send. Nearly black is off.
export async function tilesOfPage(png) {
  const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob()), w = img.width / 2, h = img.height / 2, tile = Object.assign(document.createElement('canvas'), { width: w, height: h }), pen = tile.getContext('2d', { willReadFrequently: true }), out = [];
  for (let i = 0; i < 4; i++) {
    pen.drawImage(img, -(i % 2) * w, -(i >> 1) * h); const all = pen.getImageData(0, 0, w, h), b = all.data;
    for (let k = 0; k < b.length; k += 4) { const v = 0.299 * b[k] + 0.587 * b[k + 1] + 0.114 * b[k + 2]; b[k] = b[k + 1] = b[k + 2] = v < 44 ? 0 : Math.max(1, Math.round(v / 255 * 7)) * 34 + (v > 240 ? 17 : 0); }
    pen.putImageData(all, 0, 0); out.push(new Uint8Array(await (await new Promise((r) => tile.toBlob(r, 'image/png'))).arrayBuffer()));
  }
  return out;
}
export async function tilesOf(svg) {
  const img = new Image(); img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`; await img.decode();
  const w = DRAWING.width / 2, h = DRAWING.height / 2, tile = Object.assign(document.createElement('canvas'), { width: w, height: h }), pen = tile.getContext('2d'), out = [];
  for (let i = 0; i < 4; i++) { pen.fillStyle = '#000'; pen.fillRect(0, 0, w, h); pen.drawImage(img, -(i % 2) * w, -(i >> 1) * h, DRAWING.width, DRAWING.height); out.push(new Uint8Array(await (await new Promise((r) => tile.toBlob(r, 'image/png'))).arrayBuffer())); }
  return out;
}
