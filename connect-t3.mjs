// Makes the pass that lets the glasses answer approvals and start chats in T3 Code on this computer, and keeps it
// in ~/.g2-hub/t3-token.txt. You run this yourself (Connect T3.cmd). It lasts 90 days; run it again to renew.
// The pass can read chats and act in them. It cannot change T3 settings or read files.
import { spawnSync } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
const app = join(process.env.LOCALAPPDATA ?? '', 'Programs', 't3code'), t3 = process.env.G2_T3_HOME ?? join(homedir(), '.t3'), hub = process.env.G2_HUB_HOME ?? join(homedir(), '.g2-hub');
if (!existsSync(join(app, 'T3 Code (Beta).exe'))) { console.log('T3 Code is not installed on this computer.'); process.exit(1); }
const r = spawnSync(join(app, 'T3 Code (Beta).exe'), [join(app, 'resources', 'server.asar', 'apps', 'server', 'dist', 'bin.mjs'), 'auth', 'session', 'issue', '--scope', 'orchestration:read', '--scope', 'orchestration:operate', '--ttl', '90d', '--label', 'G2 glasses', '--token-only', '--base-dir', t3],
  { encoding: 'utf8', windowsHide: true, timeout: 40_000, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', T3CODE_HOME: t3 } });
const pass = (r.stdout ?? '').trim();
if (r.status !== 0 || !/^\S{20,}$/.test(pass)) { console.log('T3 Code did not make a pass. Open T3 Code once, then try again.'); process.exit(1); }
writeFileSync(join(hub, 't3-token.txt'), pass, { mode: 0o600 });
console.log('Done. The glasses can now answer approvals and start chats in T3 Code on this computer, for 90 days.');
