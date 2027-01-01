// First settings of the hub on a computer: makes its own key, once. Never changes existing settings.
// node setup-hub.mjs <id> <name>     for example: node setup-hub.mjs laptop2 HP        ("Set up.cmd" does this and everything else)
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const hubHome = () => process.env.G2_HUB_HOME ?? join(homedir(), '.g2-hub');
export const tailscale = process.platform === 'win32' ? 'C:\\Program Files\\Tailscale\\tailscale.exe' : 'tailscale';
// This computer's own private name, and whether it may have a secure address. Null: no Tailscale, or not signed in.
export function readTailscale(text) {
  try {
    const t = JSON.parse(text), name = t.Self?.DNSName?.replace(/\.$/, '');
    return t.BackendState === 'Running' && name ? { name, secure: !!t.CertDomains?.length } : null;
  } catch { return null; }
}
export const goodId = (id) => /^[a-z0-9]{2,20}$/.test(id ?? '');
export function makeSettings({ home = hubHome(), id, name, address, port = 3458, more = {} }) {
  const file = join(home, 'config.json');
  if (existsSync(file)) return false;
  mkdirSync(join(home, 'work'), { recursive: true });
  writeFileSync(file, JSON.stringify({ deviceId: id, deviceName: name, port, token: randomBytes(32).toString('hex'), cwd: join(home, 'work'), terminalUrl: 'http://127.0.0.1:3456', t3: process.platform === 'win32', address, ...more }, null, 2), { mode: 0o600 });
  return true;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [id, name] = process.argv.slice(2);
  if (!goodId(id) || !name) { console.log('Say an id and a name, like: node setup-hub.mjs laptop2 HP'); process.exit(1); }
  if (existsSync(join(hubHome(), 'config.json'))) { console.log('This computer is already set up. Nothing changed.'); process.exit(0); }
  const me = readTailscale(spawnSync(tailscale, ['status', '--json'], { encoding: 'utf8', windowsHide: true }).stdout);
  if (!me) { console.log('Tailscale is not on this computer, or not signed in. Get it from https://tailscale.com/download, sign in, and try again.'); process.exit(1); }
  makeSettings({ id, name, address: `https://${me.name}:8443` });
  console.log(`${name} is set up at https://${me.name}:8443.`);
}
