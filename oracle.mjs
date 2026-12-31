// Asks Oracle for the two free servers until it has room. It can only ask for these two, one of each:
// both are "Always Free", and nothing here can upgrade the account or ask for anything else.
// "Connect Oracle.cmd" sets it up (you run it once). After that Windows runs one round every five minutes.
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const FREE = Object.freeze([
  Object.freeze({ name: 'g2-hub', shape: 'VM.Standard.A1.Flex', shapeConfig: Object.freeze({ ocpus: 2, memoryInGBs: 12 }) }),
  Object.freeze({ name: 'g2-small', shape: 'VM.Standard.E2.1.Micro' }),
]);
const SUBNET = 'g2-subnet', IMAGE = /^Canonical-Ubuntu-24\.04-Minimal-/, TASK = 'G2 Oracle', REST_MS = 15 * 60_000, KEY_TRIES = 12;

export const fingerprint = (key) => createHash('md5').update(createPublicKey(key).export({ type: 'spki', format: 'der' })).digest('hex').match(/../g).join(':');

// Oracle's own way of signing a question (its "Request Signatures" page).
export function signed({ method, url, body, key, keyId, now = new Date() }) {
  const u = new URL(url), h = { 'x-date': now.toUTCString() }, names = ['x-date', '(request-target)', 'host'];
  if (body !== undefined) {
    Object.assign(h, { 'content-type': 'application/json', 'content-length': String(Buffer.byteLength(body)), 'x-content-sha256': createHash('sha256').update(body).digest('base64') });
    names.push('content-length', 'content-type', 'x-content-sha256');
  }
  const value = (n) => (n === '(request-target)' ? `${method.toLowerCase()} ${u.pathname}${u.search}` : n === 'host' ? u.host : h[n]);
  const text = names.map((n) => `${n}: ${value(n)}`).join('\n');
  const signature = sign('sha256', Buffer.from(text), key).toString('base64');
  return { ...h, authorization: `Signature version="1",keyId="${keyId}",algorithm="rsa-sha256",headers="${names.join(' ')}",signature="${signature}"` };
}

// kind: full = no room; busy = asked too often; lost = no clear answer; key = the key was not taken; bad = asking again cannot help.
export function kindOf(status, code = '', message = '') {
  if (/out of (host )?capacity/i.test(message)) return 'full';
  if (status === 429) return 'busy';
  if (status === 401) return 'key';
  if (status === 0 || status === 409 || status >= 500) return 'lost';
  return 'bad';
}
class Refused extends Error { constructor(kind, text) { super(text); this.kind = kind; } }

export function createAsker({ config, key, sshKey, state = {}, save = () => {}, now = Date.now, base = (part) => `https://${part}.${config.region}.oraclecloud.com`, waitMs = 60_000 }) {
  const keyId = `${config.tenancy}/${config.user}/${config.fingerprint}`, home = config.tenancy;
  async function call(part, method, path, data, extra = {}) {
    const url = base(part) + path, body = data === undefined ? undefined : JSON.stringify(data);
    let r, text;
    try {
      r = await fetch(url, { method, body, redirect: 'error', signal: AbortSignal.timeout(waitMs), headers: { ...signed({ method, url, body, key, keyId, now: new Date(now()) }), ...extra } });
      text = await r.text();
    } catch (e) { throw new Refused('lost', `no answer (${e.cause?.code ?? e.name})`); }
    let json; try { json = JSON.parse(text); } catch { json = undefined; }
    if (r.ok && json !== undefined) return { json, next: r.headers.get('opc-next-page') };
    if (r.ok) throw new Refused('lost', 'an answer that could not be read');
    throw new Refused(kindOf(r.status, json?.code, json?.message), `${r.status} ${json?.code ?? ''} ${json?.message ?? ''}`.trim().slice(0, 300));
  }
  const q = (o) => new URLSearchParams(o).toString().replaceAll('+', '%20');
  async function list(part, path, args) {
    const all = [];
    for (let page; ;) {
      const { json, next } = await call(part, 'GET', `${path}?${q({ ...args, ...(page && { page }) })}`);
      all.push(...json);
      if (!next) return all;
      page = next;
    }
  }
  // Stopped servers count too: anything not fully gone.
  const servers = async () => (await list('iaas', '/20160918/instances', { compartmentId: home, limit: '100' })).filter((x) => x.lifecycleState !== 'TERMINATED');

  // One round. Returns { done, stop, lines }: done = both are there, stop = needs a person.
  async function round() {
    const lines = [], made = [];
    if (state.restUntil > now()) return { lines: ['Resting: Oracle asked for fewer questions.'], made };
    try {
      const have = await servers(); if (state.refused) { delete state.refused; save(state); }
      const missing = FREE.filter((w) => !have.some((x) => x.shape === w.shape));
      if (!missing.length) return { done: true, lines: ['Both free servers are there.'], made };
      const places = await list('identity', '/20160918/availabilityDomains', { compartmentId: home });
      const nets = (await list('iaas', '/20160918/subnets', { compartmentId: home, displayName: SUBNET })).filter((x) => x.lifecycleState === 'AVAILABLE');
      if (!places.length || nets.length !== 1) return { stop: true, lines: [`The network "${SUBNET}" was not found.`], made };
      // One question a round: a second one right after it gets "too many requests". The big one can do the work, so it gets five of six.
      const turn = state.turn = ((state.turn ?? -1) + 1) % 6; save(state);
      for (const w of [missing[turn === 5 ? missing.length - 1 : 0]]) {
        const image = (await list('iaas', '/20160918/images', { compartmentId: home, operatingSystem: 'Canonical Ubuntu', shape: w.shape, sortBy: 'TIMECREATED', sortOrder: 'DESC' })).find((x) => IMAGE.test(x.displayName));
        if (!image) return { stop: true, lines: [...lines, `No Ubuntu found for ${w.name}.`], made };
        // The same ticket goes along again when the last try had no clear answer, so Oracle knows it is one question.
        const ticket = (state.tickets ??= {})[w.shape] ??= randomUUID();
        save(state);
        try {
          const { json } = await call('iaas', 'POST', '/20160918/instances', {
            availabilityDomain: places[0].name, compartmentId: home, displayName: w.name, shape: w.shape, ...(w.shapeConfig && { shapeConfig: w.shapeConfig }),
            sourceDetails: { sourceType: 'image', imageId: image.id }, createVnicDetails: { subnetId: nets[0].id, assignPublicIp: true }, metadata: { ssh_authorized_keys: sshKey },
          }, { 'opc-retry-token': ticket });
          delete state.tickets[w.shape]; save(state);
          made.push(w.name); lines.push(`GOT IT: ${w.name} (${json.lifecycleState}).`);
        } catch (e) {
          if (!(e instanceof Refused)) throw e;
          if (e.kind !== 'lost') { delete state.tickets[w.shape]; save(state); }
          if (e.kind !== 'full') { e.name = w.name; throw e; }
          lines.push(`${w.name}: no room yet.`);
        }
      }
      return { done: made.length === missing.length, lines, made };
    } catch (e) {
      if (!(e instanceof Refused)) throw e;
      if (e.kind === 'busy') { state.restUntil = now() + REST_MS; save(state); return { lines: [...lines, 'Oracle asked for fewer questions. Resting 15 minutes.'], made }; }
      // A new key is not known everywhere at Oracle at once: some questions are refused at first. Only refusals for an hour mean a wrong key.
      if (e.kind === 'key') { state.refused = (state.refused ?? 0) + 1; save(state); }
      return { stop: e.kind === 'bad' || (e.kind === 'key' && state.refused >= KEY_TRIES), lines: [...lines, `Oracle: ${e.message}`], made };
    }
  }
  return { round, servers };
}

// What Oracle shows after you add the key ("Configuration file preview").
export function readPreview(text) {
  const get = (name, form) => text.match(new RegExp(`^\\s*${name}\\s*=\\s*(${form})\\s*$`, 'm'))?.[1];
  const c = { user: get('user', 'ocid1\\.user\\.\\S+'), fingerprint: get('fingerprint', '[0-9a-f:]{47}'), tenancy: get('tenancy', 'ocid1\\.tenancy\\.\\S+'), region: get('region', '[a-z0-9-]+') };
  return Object.values(c).every(Boolean) ? c : null;
}

if (import.meta.main) {
  const dir = join(process.env.G2_HUB_HOME ?? join(homedir(), '.g2-hub'), 'oracle'), at = (f) => join(dir, f), [what] = process.argv.slice(2);
  mkdirSync(dir, { recursive: true });
  const read = (f) => { try { return JSON.parse(readFileSync(at(f), 'utf8')); } catch { return null; } };
  const write = (f, x) => writeFileSync(at(f), JSON.stringify(x, null, 1), { mode: 0o600 });
  const ps = (command, env = {}) => spawnSync('powershell.exe', ['-NoProfile', '-Command', command], { encoding: 'utf8', windowsHide: true, timeout: 30_000, env: { ...process.env, ...env } });
  const note = (t) => { appendFileSync(at('oracle.log'), `${new Date().toISOString()} ${t}\n`); console.log(t); };
  const tell = (t) => ps(`[void][Windows.UI.Notifications.ToastNotificationManager,Windows.UI.Notifications,ContentType=WindowsRuntime]; $x=[Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent(1); $n=$x.GetElementsByTagName('text'); [void]$n.Item(0).AppendChild($x.CreateTextNode('G2 Hub and Oracle')); [void]$n.Item(1).AppendChild($x.CreateTextNode($env:G2_TEXT)); [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe').Show([Windows.UI.Notifications.ToastNotification]::new($x))`, { G2_TEXT: t });
  const stopTask = () => spawnSync('schtasks', ['/change', '/tn', TASK, '/disable'], { windowsHide: true });
  // Only for trying it out against a pretend Oracle on this computer.
  const pretend = /^http:\/\/127\.0\.0\.1:\d+$/.exec(process.env.G2_ORACLE_PRETEND ?? '')?.[0];
  const asker = (config) => createAsker({ ...(pretend && { base: () => pretend }), config, key: createPrivateKey(readFileSync(at('key.pem'))), sshKey: readFileSync(join(homedir(), '.ssh', 'g2_oracle.pub'), 'utf8').trim(), state: read('state.json') ?? {}, save: (s) => write('state.json', s) });

  if (what === 'test-message') tell('This is a test. Nothing happened.');
  else if (what === 'connect') {
    if (!existsSync(at('key.pem'))) writeFileSync(at('key.pem'), generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
    const key = createPrivateKey(readFileSync(at('key.pem'))), mine = fingerprint(key);
    spawnSync('clip', { input: createPublicKey(key).export({ type: 'spki', format: 'pem' }), windowsHide: true });
    console.log(`The public half of a new key is copied. The secret half stays on this computer.

In Oracle (cloud.oracle.com):
  1. Click the small purple person, top right, then "User settings".
  2. Open "Tokens and keys", then click "Add API key".
  3. Choose "Paste a public key", click in the box, press Ctrl+V, then "Add".
  4. Oracle shows a "Configuration file preview". Click "Copy" there.

This window notices the copy by itself. Waiting...`);
    let config = null;
    for (const end = Date.now() + 20 * 60_000; !config && Date.now() < end;) {
      await new Promise((r) => setTimeout(r, 1500));
      const c = readPreview(ps('Get-Clipboard -Raw').stdout ?? '');
      if (c && c.fingerprint === mine) config = c;
    }
    if (!config) { console.log('\nNothing came. Close this window and start again when you are ready.'); process.exit(1); }
    console.log('\nGot it. Asking Oracle one harmless question to see if the key works...');
    let ok = false, last = '';
    for (let i = 0; i < 12 && !ok; i++) {
      try { console.log(`It works. Servers you have now: ${(await asker(config).servers()).length}.`); ok = true; }
      catch (e) { last = e.message; await new Promise((r) => setTimeout(r, 10_000)); } // a new key takes a moment
    }
    if (!ok) { console.log(`Oracle does not take the key yet: ${last}`); process.exit(1); }
    write('config.json', config);
    const r = ps(`$a=New-ScheduledTaskAction -Execute 'conhost.exe' -Argument ('--headless "' + $env:G2_NODE + '" oracle.mjs') -WorkingDirectory $env:G2_DIR; $t=New-ScheduledTaskTrigger -Once -At (Get-Date) -RepetitionInterval (New-TimeSpan -Minutes 5); $s=New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Minutes 15); Register-ScheduledTask -TaskName '${TASK}' -Action $a -Trigger $t -Settings $s -Description 'Asks Oracle for the two free servers' -Force -ErrorAction Stop | Out-Null; 'made'`, { G2_NODE: process.execPath, G2_DIR: import.meta.dirname });
    console.log(r.stdout?.includes('made') ? '\nDone. This computer now asks every 5 minutes while it is on, and tells you when a server is there.' : `\nThe key works, but Windows did not take the timer: ${(r.stderr ?? '').trim().slice(0, 200)}`);
  } else {
    const config = read('config.json');
    if (!config) { console.log('Run "Connect Oracle.cmd" first.'); process.exit(1); }
    // Never two rounds at once: that could make two servers.
    const lock = at('lock');
    if (existsSync(lock) && Date.now() - statSync(lock).mtimeMs > 20 * 60_000) rmSync(lock, { force: true });
    try { writeFileSync(lock, String(process.pid), { flag: 'wx' }); } catch { console.log('A round is already running.'); process.exit(0); }
    try {
      const r = await asker(config).round();
      for (const l of r.lines) note(l);
      if (r.made.length) tell(`Oracle gave you a free server: ${r.made.join(' and ')}. Tell Claude to set it up.`);
      if (r.stop) tell('Oracle said no in a new way, so I stopped asking. Tell Claude.');
      if (r.done || r.stop) { stopTask(); note(r.done ? 'Finished: no more asking.' : 'Stopped asking.'); }
    } finally { rmSync(lock, { force: true }); }
  }
}
