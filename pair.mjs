// Shows the QR code and the six digits that join a phone to this computer: node pair.mjs
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
const c = JSON.parse(readFileSync(join(process.env.G2_HUB_HOME ?? join(homedir(), '.g2-hub'), 'config.json'), 'utf8'));
const r = await fetch(`http://127.0.0.1:${c.port}/api/pair/new`, { method: 'POST', headers: { Authorization: `Bearer ${c.token}` } }).catch(() => null);
if (!r?.ok) { console.log('The hub is not running on this computer. Start "Start G2 Hub" first.'); process.exit(1); }
const { code } = await r.json();
if (!c.address) { console.log('This computer has no private address yet.'); process.exit(1); }
if (/^https:\/\/[\w.:-]+$/.test(c.address)) spawnSync(`evenhub qr --url ${c.address}/`, { stdio: 'inherit', shell: true });
console.log(`\n  1. On the phone: Tailscale on. Even app > Even Hub > your profile > Developer hub > scan the code above.\n  2. Type this code on the phone:   ${code.slice(0, 3)} ${code.slice(3)}\n\n  It works once, for ten minutes. Address: ${c.address}\n`);
