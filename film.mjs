// Films the app in Even's glasses simulator: node film.mjs   (about 2 minutes) -> docs/film.mp4
// Listen's demo talk and the pretend drive are the real app running. T3 Code and Ask are real screens with made-up words.
// No AI, no microphone, no notes, none of your places. Chrome turns the pictures into a video, hidden, with an empty profile.
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { route } from './see.mjs';
import { scenes } from './app/src/scenes.mjs';
const here = import.meta.dirname, RELAY = 3468, SCREENS = 5178, SIM = 9894, WEB = 5179, sim = `http://127.0.0.1:${SIM}/api`, token = 'check-only-'.padEnd(64, '0'), home = mkdtempSync(join(tmpdir(), 'g2-film-')), all = [], wait = (ms) => new Promise((r) => setTimeout(r, ms));
const run = (command, cwd) => { const c = spawn(command, { cwd, shell: true, windowsHide: true, stdio: 'ignore', env: { ...process.env, G2_HUB_HOME: home } }); all.push(c); return c; }, end = (c) => spawnSync('taskkill', ['/pid', String(c.pid), '/T', '/F'], { windowsHide: true });
const up = async (url, options) => { for (let i = 0; i < 100; i++) { if (await fetch(url, options).then((r) => r.ok, () => false)) return; await wait(250); } throw new Error(`${url} did not start`); };
const picture = async () => Buffer.from(await (await fetch(`${sim}/screenshot/glasses`)).arrayBuffer()), press = (action) => fetch(`${sim}/input`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action }) });
const film = []; let caption = '';
const roll = async (seconds) => { for (const stop = Date.now() + seconds * 1000; Date.now() < stop;) { const at = Date.now(), png = await picture(), old = film.at(-1), same = old?.caption === caption && old.png.equals(png) ? old : film[film.push({ png, caption, ms: 0 }) - 1]; await wait(Math.max(0, 50 - (Date.now() - at))); same.ms += Date.now() - at; } };
const tap = async (action, seconds = 1.3) => { await press(action); await roll(seconds); };
try {
  mkdirSync(join(home, 'work'));
  writeFileSync(join(home, 'config.json'), JSON.stringify({ deviceId: 'laptop', deviceName: 'Laptop', port: RELAY, token, cwd: join(home, 'work'), terminalUrl: 'http://127.0.0.1:9', hermes: false }));
  writeFileSync(join(home, 'devices.json'), JSON.stringify([{ id: 'laptop', name: 'Laptop', url: `http://127.0.0.1:${RELAY}`, token }]));
  run('node relay.mjs', here); run(`npx vite --port ${SCREENS} --bypass-lock`, join(here, 'app')); await up(`http://127.0.0.1:${RELAY}/api/live`, { headers: { Authorization: `Bearer ${token}` } }); await up(`http://127.0.0.1:${SCREENS}/setup.json`);
  const glasses = run(`evenhub-simulator --aid no-such-microphone --automation-port ${SIM} "http://127.0.0.1:${SCREENS}/?bluetooth&car=streets"`, here); await up(`${sim}/screenshot/glasses`); await wait(4500);
  caption = 'Test copy, nothing set up. Home: swipe to move, tap to choose'; await roll(1.5); for (let i = 0; i < 3; i++) await tap('down', 0.9);
  caption = 'Maps: a pretend drive in Chicago, on the real street map'; await tap('click', 1.4); await tap('down', 1.4); await tap('click', 1.4); await tap('click', 1.4); for (let i = 0; i < 6; i++) await tap('down', 1); // By: walk, bike, drive
 
  await press('click'); for (let i = 0; i < 60 && !route(await picture()); i++) await wait(400); await roll(20); await tap('down', 2.5); await tap('click', 2.5);
  await press('double_click'); await wait(500); caption = 'Double tap: Home. The way goes on, and one tap goes back to it'; await tap('double_click', 3); await tap('click', 3); await tap('double_click', 1); await tap('down', 2.5);
  end(glasses); await wait(800);
  run(`evenhub-simulator --aid no-such-microphone --automation-port ${SIM} http://127.0.0.1:${SCREENS}/?bluetooth`, here); await up(`${sim}/screenshot/glasses`); await wait(4500);
  caption = 'Listen, demo talk: subtitles, answers and word cards'; await tap('click', 1.2);
  for (let i = 0; i < 2; i++) await tap('down', 0.6); await tap('click', 16); // the third row: Try the demo
  end(all.pop()); await wait(800);
  run(`evenhub-simulator --automation-port ${SIM} http://127.0.0.1:${SCREENS}/gallery.html`, here); await up(`${sim}/screenshot/glasses`); await wait(3500);
  const say = { talk: '', note: 'Listen: the note it writes while you listen', chats: 'T3 Code: your chats (made-up words)', chat: 'T3 Code: read one, then tap and talk (made-up words)', approve: 'T3 Code: allow or deny (made-up words)', 'new-chat': 'T3 Code: new chat, with AI, model and effort', ask: 'Ask: a quick question (made-up words)', drive: 'Maps: driving, with speed, limit and cameras (made-up road)', 'trip-board': 'Maps: trains and buses (made-up trip)' };
  for (const [name, s] of scenes) { if (say[name]) { caption = say[name]; if (s.nav?.at) for (let i = 0; i < 20 && !route(await picture()); i++) await wait(150); await wait(500); await roll(2.8); } await press('click'); await wait(500); }
  for (const c of all.splice(0)) end(c);
  // Pictures to video, in a hidden Chrome.
  const page = `<canvas id=c width=1280 height=760></canvas><script>(async()=>{const f=await(await fetch('/list')).json(),c=document.getElementById('c'),p=c.getContext('2d'),get=async i=>i<f.length?createImageBitmap(await(await fetch('/'+i)).blob()):null;let next=await get(0),due=0;
  const type=['video/mp4;codecs=avc1.42E01F','video/mp4','video/webm'].find(t=>MediaRecorder.isTypeSupported(t)),r=new MediaRecorder(c.captureStream(30),{mimeType:type,videoBitsPerSecond:3500000}),got=[];r.ondataavailable=e=>got.push(e.data);r.start();due=performance.now();
  for(let i=0;i<f.length;i++){const im=next,more=get(i+1);p.fillStyle='#101312';p.fillRect(0,0,1280,760);p.fillStyle='#000';p.fillRect(64,40,1152,576);p.imageSmoothingEnabled=false;p.drawImage(im,64,40,1152,576);p.fillStyle='#e8efe9';p.font='30px Segoe UI';p.textAlign='center';p.fillText(f[i].caption,640,690);im.close();next=await more;due+=f[i].ms;await new Promise(x=>setTimeout(x,Math.max(0,due-performance.now())))}
  r.onstop=()=>fetch('/done?'+encodeURIComponent(type),{method:'POST',body:new Blob(got)});r.stop()})()</script>`;
  let done; const finished = new Promise((r) => { done = r; });
  const web = createServer(async (q, r) => {
    if (q.url.startsWith('/done')) { const b = []; for await (const x of q) b.push(x); r.end(); return done({ type: decodeURIComponent(q.url.split('?')[1]), data: Buffer.concat(b) }); }
    if (q.url === '/') return r.setHeader('Content-Type', 'text/html; charset=utf-8').end(page);
    if (q.url === '/list') return r.end(JSON.stringify(film.map(({ caption, ms }) => ({ caption, ms })))); r.end(film[Number(q.url.slice(1))]?.png ?? '');
  }); await new Promise((r) => web.listen(WEB, '127.0.0.1', r));
  const chrome = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
  all.push(spawn(chrome, ['--headless=new', '--no-first-run', `--user-data-dir=${join(home, 'chrome')}`, `http://127.0.0.1:${WEB}/`], { stdio: 'ignore', windowsHide: true }));
  const { type, data } = await Promise.race([finished, wait(180_000).then(() => { throw new Error('The video was not made.'); })]), out = join(here, 'docs', type.includes('mp4') ? 'film.mp4' : 'film.webm');
  writeFileSync(out, data); web.close(); web.closeAllConnections();
  console.log(`${out}: ${(film.reduce((n, f) => n + f.ms, 0) / 1000).toFixed(0)} s, ${film.length} pictures, ${(data.length / 1e6).toFixed(1)} MB, ${type}`);
} catch (e) { console.log('NOT GOOD', e.message); process.exitCode = 1; } finally { for (const c of all) end(c); await wait(800); rmSync(home, { recursive: true, force: true, maxRetries: 8, retryDelay: 400 }); }
process.exit();
