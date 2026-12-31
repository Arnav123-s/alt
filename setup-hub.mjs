// First set-up of the hub on a computer: makes its own key and settings, once. Never changes existing settings.
// node setup-hub.mjs <id> <name>     for example: node setup-hub.mjs laptop2 HP
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
const [deviceId, deviceName] = process.argv.slice(2), home = join(homedir(), '.g2-hub'), file = join(home, 'config.json');
if (!/^[a-z0-9]{2,20}$/.test(deviceId ?? '') || !deviceName) { console.log('Say an id and a name, like: node setup-hub.mjs laptop2 HP'); process.exit(1); }
if (existsSync(file)) { console.log('This computer is already set up. Nothing changed.'); process.exit(0); }
const me = JSON.parse(spawnSync(process.platform === 'win32' ? 'C:\\Program Files\\Tailscale\\tailscale.exe' : 'tailscale', ['status', '--json'], { encoding: 'utf8', windowsHide: true }).stdout).Self.DNSName.replace(/\.$/, '');
mkdirSync(join(home, 'work'), { recursive: true });
writeFileSync(file, JSON.stringify({ deviceId, deviceName, port: 3458, token: randomBytes(32).toString('hex'), cwd: join(home, 'work'), terminalUrl: 'http://127.0.0.1:3456', t3: process.platform === 'win32', address: `https://${me}:8443` }, null, 2), { mode: 0o600 });
console.log(`${deviceName} is set up at https://${me}:8443.`);
