// Every kind of screen with made-up content, one per tap, for looking at the layout: node gallery.mjs
import { waitForEvenAppBridge, CreateStartUpPageContainer, ImageRawDataUpdate, RebuildPageContainer } from '@evenrealities/even_hub_sdk';
import { view } from './core.mjs';
import { draw } from './draw.mjs';
import { glide } from './glide.mjs';
import { MAP, PARTS, drawMap, mapOf } from './minimap.mjs';
import { arrows } from './maps.mjs';
import { drawSign, signOf } from './sign.mjs';
import { tilesOf } from './picture.js';
import { SKETCH, land, scenes } from './scenes.mjs';

const bridge = await waitForEvenAppBridge();
let at = 0;
const page = () => draw(view(scenes[at][1]), scenes[at][1].layout);
await bridge.createStartUpPageContainer(new CreateStartUpPageContainer(page()));
async function paint() {
  const [, s] = scenes[at];
  if (view(s).drawing) { for (const [i, imageData] of (await tilesOf(SKETCH)).entries()) await bridge.updateImageRawData(new ImageRawDataUpdate({ containerID: 30 + i, containerName: `draw${i}`, imageData })); return; }
  if (!view(s).map || !s.nav?.at) return;
  const canvas = Object.assign(document.createElement('canvas'), MAP); if (arrows(s)) drawSign(canvas.getContext('2d'), signOf(s, null).look); else drawMap(canvas.getContext('2d'), mapOf(s, land, glide(null, s, s.hereAt ?? 0)));
  for (let i = 0; i < PARTS; i++) {
    const piece = Object.assign(document.createElement('canvas'), { width: MAP.width, height: MAP.height / PARTS }); piece.getContext('2d').drawImage(canvas, 0, -i * piece.height);
    const png = new Uint8Array(await (await new Promise((r) => piece.toBlob(r, 'image/png'))).arrayBuffer());
    await bridge.updateImageRawData(new ImageRawDataUpdate({ containerID: 20 + i, containerName: `map${i}`, imageData: png }));
  }
}
bridge.onEvenHubEvent(async (e) => {
  if ((e.sysEvent?.eventType ?? 0) !== 0 || !e.sysEvent || at >= scenes.length - 1) return;
  at++; await bridge.rebuildPageContainer(new RebuildPageContainer(page())); await paint();
});
