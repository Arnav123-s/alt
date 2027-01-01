// Sets up this computer, one part at a time: "Set up.cmd" (Windows), or node setup.mjs. Run it again whenever you like:
// it only offers what is missing, asks before every change and download, and never touches settings that are already there.
// node setup.mjs check     only looks
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, hostname, userInfo } from 'node:os';
import { dirname, isAbsolute, join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { pathToFileURL } from 'node:url';
import { hasModel, MODELS } from './hear.mjs';
import { hermesCommand, hermesProfiles } from './hermes.mjs';
import { hubHome, makeSettings, readTailscale, tailscale } from './setup-hub.mjs';

const here = import.meta.dirname, win = process.platform === 'win32', read = (f, or = '') => { try { return readFileSync(f, 'utf8'); } catch { return or; } };

// ---- The line to the phone -------------------------------------------------------------------------------------
// Who has this port on the private address: this hub ("ready"), nobody ("free"), or something else ("taken"), which is then left alone.
export function lineState(text, name, port, hub) {
  let s; try { s = JSON.parse(text || '{}'); } catch { return 'unknown'; }
  const at = s.Web?.[`${name}:${port}`]?.Handlers, other = s.TCP?.[port];
  if (!at && !other) return 'free';
  return at && Object.keys(at).length === 1 && at['/']?.Proxy === `http://127.0.0.1:${hub}` ? 'ready' : 'taken';
}

// ---- The helpers in Hermes -------------------------------------------------------------------------------------
const MAY = { answer: ['web'], notes: [] }; // all a helper may use. Everything else Hermes has is switched off by name.
export const toolsIn = (list) => [...String(list).matchAll(/\b(enabled|disabled)\s+([a-z][a-z0-9_-]*)/g)].map((m) => ({ name: m[2], on: m[1] === 'enabled' }));
const block = (yaml, key) => new RegExp(`^${key}:.*(?:\\r?\\n(?:[ \\t-].*|[ \\t]*(?=\\r?\\n[ \\t-])))*`, 'm').exec(yaml)?.[0].trimEnd() ?? '';
export const modelIn = (yaml) => { const b = block(yaml, 'model'), of = (k) => new RegExp(`^\\s+${k}:\\s*["']?([^"'#\\r\\n]+?)["']?\\s*$`, 'm').exec(b)?.[1] ?? ''; return { provider: of('provider'), name: of('default') }; };
// Hermes adds its own add-ons to a new helper and switches on each one it does not find listed, so they are listed: off.
const items = (b) => [...b.matchAll(/^\s+- "?([\w-]+)"?\s*$/gm)].map((m) => m[1]).concat([...b.matchAll(/\[([^\]]*)\]/g)].flatMap((m) => m[1].split(',').map((x) => x.trim()))).filter(Boolean);
export const addons = (yaml) => [...new Set([...items(block(yaml, 'plugins')), ...items(block(yaml, '_default_plugins_installed'))])];
const addonsOn = (yaml) => items(/^\s+enabled:.*(?:\r?\n\s+- .*)*/m.exec(block(yaml, 'plugins'))?.[0] ?? '');
// Keeps only which AI it is and where that lives; all the rest is ours.
export function helperSettings(yaml, kind, tools, swap = {}) {
  const extras = addons(yaml);
  const may = MAY[kind], off = [...new Set(tools.map((t) => t.name))].filter((t) => !may.includes(t)), version = block(yaml, '_config_version');
  const model = swap.model ? `model:\n  provider: ${swap.provider}\n  default: ${swap.model}` : block(yaml, 'model');
  return `${[version, model, block(yaml, 'providers'), block(yaml, 'custom_providers')].filter(Boolean).join('\n')}
agent:
  reasoning_effort: "${swap.effort ?? 'low'}"
  disabled_toolsets: [${off.join(', ')}]
platform_toolsets:
  cli: [${may.join(', ')}]
  acp: [${may.join(', ')}]
  api_server: []
memory:
  memory_enabled: false
  user_profile_enabled: false
session_search:
  allow_cross_profile: false
plugins:
  enabled: []
  disabled: [${extras.join(', ')}]
_default_plugins_installed: [${extras.join(', ')}]
auxiliary:
  title_generation:
    enabled: false
`;
}
// A helper reads what strangers say and what web pages say, so it must not be able to open files or run programs.
export function helperSafe(yaml, list, kind) {
  const may = MAY[kind], tools = toolsIn(list), off = /disabled_toolsets:\s*\[([^\]]*)\]/.exec(yaml)?.[1].split(',').map((x) => x.trim()) ?? [];
  const acp = /^\s+acp:\s*\[([^\]]*)\]/m.exec(yaml)?.[1].split(',').map((x) => x.trim()).filter(Boolean) ?? [];
  return tools.length > 5 && tools.every((t) => may.includes(t.name) || (!t.on && off.includes(t.name))) && acp.every((t) => may.includes(t)) && !addonsOn(yaml).length;
}
// On an OpenCode Go plan: the two that were measured to work best here. On anything else: your own choice in Hermes.
const MEASURED = { answer: { provider: 'opencode-go', model: 'muse-ember-1.1', effort: 'none' }, notes: { provider: 'opencode-go', model: 'deepseek-v4.1-flash', effort: 'low' } };
export function makeHelper({ run, profiles, name, kind, measured }) {
  const folder = join(profiles, name), file = join(folder, 'config.yaml'), list = () => run(['-p', name, 'tools', 'list']).out;
  // One that is finished is used again; half of one, from a set-up that was closed too early, is for you to remove.
  if (existsSync(folder)) return read(join(folder, 'SOUL.md')) === read(join(here, 'prompts', `${kind}.md`)) && helperSafe(read(file), list(), kind) ? { ok: true } : { ok: false, why: `Hermes already has a helper called ${name}, not made or not finished by this set-up. It was left as it is. Remove it with "hermes profile delete ${name}" and start this again.` };
  run(['profile', 'create', name, '--no-alias', '--no-skills']);
  const fail = (why) => { run(['profile', 'delete', name, '--yes']); return { ok: false, why }; }; // only the one made a moment ago
  if (!existsSync(folder)) return { ok: false, why: 'Hermes did not make the helper.' };
  const made = read(file), from = modelIn(made).provider ? made : `${made}\n${block(read(join(dirname(profiles), 'config.yaml')), 'model')}`;
  const tools = toolsIn(list()), write = (y) => writeFileSync(file, helperSettings(y, kind, tools, measured ? MEASURED[kind] : {}));
  write(from);
  list(); if (addonsOn(read(file)).length) write(read(file)); // the first start added some: now they are known by name
  writeFileSync(join(folder, 'SOUL.md'), read(join(here, 'prompts', `${kind}.md`)));
  return helperSafe(read(file), list(), kind) ? { ok: true } : fail('This Hermes did not switch off its other tools, so the helper was removed again.');
}

// ---- Hearing ---------------------------------------------------------------------------------------------------
export const SPEECH = {
  kroko: { say: 'light', mb: 57, sha: 'c8676e5ff9ac2a85296e53ee0fd4d5fb1db6770e7a7647166eeafe349ade6834' },
  nemotron: { say: 'better with names and hard words', mb: 464, sha: '78e2b79fcf7271553a74402a76b771b09ea40117a39566a79f52235b23db6358' },
};
const ENGINE = 'sherpa-onnx-node@2.0.4';
const shaOf = async (file) => { const h = createHash('sha256'); await pipeline(createReadStream(file), h); return h.digest('hex'); };
export async function getSpeech({ dir, which, run, get = (url) => fetch(url), sha = SPEECH[which].sha }) {
  const [group, name] = MODELS[which].folder.split('/'), to = join(dir, group), file = join(dir, `${name}.tar.bz2`);
  mkdirSync(to, { recursive: true });
  try {
    const r = await get(`https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/${name}.tar.bz2`);
    if (!r.ok) throw new Error(`The download did not start (${r.status}).`);
    await pipeline(Readable.fromWeb(r.body), createWriteStream(file));
    if (await shaOf(file) !== sha) throw new Error('What came in is not the file it should be, so it was thrown away.');
    const tar = run(win ? join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : 'tar', ['-xjf', file, '-C', to]);
    // A small Linux server has no bzip2, which tar needs; Python can do it alone.
    if (!win && !tar.ok) run('python3', ['-c', 'import sys, tarfile; tarfile.open(sys.argv[1]).extractall(sys.argv[2], filter="data")', file, to]);
  } finally { rmSync(file, { force: true }); }
  if (!existsSync(join(dir, 'engine', 'node_modules', 'sherpa-onnx-node'))) { mkdirSync(join(dir, 'engine'), { recursive: true }); writeFileSync(join(dir, 'engine', 'package.json'), '{ "private": true }'); run('npm', ['install', ENGINE, '--no-audit', '--no-fund'], { cwd: join(dir, 'engine') }); }
  if (!hasModel(dir, which)) throw new Error('It was not unpacked properly.');
}

// ---- Going through the parts -----------------------------------------------------------------------------------
// run(program, arguments, { cwd, show }) gives { ok, out }. Tests give their own, so they never touch this computer.
export function createSetup({ home = hubHome(), profiles = hermesProfiles(), run, ask, say, only = false, node = process.versions.node, os = process.platform, root = here, notes = join(homedir(), 'Alt notes'), get, answers = (port) => fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(3000) }).then((r) => r.ok, () => false), wait = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  const file = join(home, 'config.json'), settings = () => JSON.parse(read(file, 'null')), change = (x) => writeFileSync(file, JSON.stringify({ ...settings(), ...x }, null, 2), { mode: 0o600 });
  const yes = async (q) => !only && /^(y|yes|)$/i.test((await ask(`   ${q} [Y/n] `)).trim()), net = () => readTailscale(run(tailscale, ['status', '--json']).out), hermes = (a) => run(hermesCommand(), a);
  const names = () => ({ answer: 'answer', notes: 'notes', ...settings()?.hermes });
  const done = (t = 'Ready.') => ({ ok: true, say: t }), not = (t) => ({ ok: false, say: t });

  const parts = [
    { name: 'Node.js, which runs the programs', must: true, do: () => (Number(node.split('.')[0]) >= 26 ? done() : not(`This is version ${node}. Install 26 or newer from https://nodejs.org and start this again.`)) },
    { name: 'Tailscale, the private line between phone and computer', must: true, do: async () => {
      let me = net();
      if (!me && os === 'win32' && !run(tailscale, ['version']).ok && await yes('Let Windows install it (from Tailscale Inc., free for personal use)?')) {
        run('winget', ['install', '--id', 'Tailscale.Tailscale', '-e', '--source', 'winget'], { show: true });
        await ask('   Now sign in: the Tailscale icon is at the right of the taskbar. Use the same account on your phone. Then press Enter here. '); me = net();
      }
      if (!me) return not('Install it from https://tailscale.com/download on this computer and on your phone, sign in to both with the same account, and start this again. It is free for personal use.');
      return me.secure ? done() : not('One switch is still off: open https://login.tailscale.com/admin/dns, press "Enable HTTPS" at the bottom, and start this again.');
    } },
    { name: 'Settings of this computer', must: true, do: async () => {
      if (settings()) return settings().address ? done() : not(`There are settings in ${file}, but without "address". Add it: "https://${net().name}:8443".`);
      if (only) return not('Not made yet.');
      const me = net().name, lines = run(tailscale, ['serve', 'status', '--json']).out, free = [8443, 8444, 8445].find((p) => lineState(lines, me, p, 3458) !== 'taken');
      if (!free) return not('Ports 8443 to 8445 of your private address are all used by something else.');
      const own = hostname().slice(0, 14), name = (await ask(`   What shall the glasses call this computer? [${own}] `)).trim().slice(0, 14) || own;
      // Plain text pages in a folder of theirs. An Obsidian folder works too; whatever is in it already stays as it is.
      const said = (await ask(`   Where shall your notes go? A folder, for example in Obsidian. [${notes}] `)).trim().replace(/^"(.*)"$/, '$1'), vault = said || notes;
      if (!isAbsolute(vault)) return not('Give the whole path of the folder, like the one in the brackets. Start this again.');
      try { mkdirSync(vault, { recursive: true }); } catch { return not(`The folder ${vault} could not be made. Start this again with another one.`); }
      makeSettings({ home, more: { vault }, id: name.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 20).padEnd(2, '1'), name, address: `https://${me}:${free}` });
      return done(`Made, with a key of its own, in ${home}. Nothing in that folder is for anyone else.`);
    } },
    { name: 'The app for the glasses', must: true, do: async () => {
      if (existsSync(join(root, 'app', 'dist', 'index.html'))) return done();
      if (!await yes('Build it now? This gets its parts from npm, about 60 MB.')) return not('Not built yet.');
      const app = join(root, 'app'), ok = (existsSync(join(app, 'node_modules')) || run('npm', ['ci', '--no-audit', '--no-fund'], { cwd: app, show: true }).ok) && run('npx', ['vite', 'build'], { cwd: app }).ok;
      return ok ? done('Built.') : not('It could not be built. Is there internet?');
    } },
    { name: 'The address your phone uses', must: true, do: async () => {
      const c = settings(), port = Number(new URL(c.address).port || 443), state = () => lineState(run(tailscale, ['serve', 'status', '--json']).out, new URL(c.address).hostname, port, c.port), now = state();
      if (now === 'ready') return done();
      if (now !== 'free') return not(`Something else uses port ${port} of your private address. It was left alone. Choose another port in "address" in ${file}.`);
      if (!await yes('Open it? Only your own devices on Tailscale can reach it, never the internet.')) return not('Not open yet.');
      const open = () => run(tailscale, ['serve', '--bg', `--https=${port}`, `http://127.0.0.1:${c.port}`]);
      open();
      // On Linux only the person Tailscale was told about may do this.
      if (os !== 'win32' && state() !== 'ready' && await yes('Tailscale wants to know that you may do this. Tell it, once? It asks for your password (sudo).')) { run('sudo', [tailscale, 'set', `--operator=${userInfo().username}`], { show: true }); open(); }
      return state() === 'ready' ? done('Open, for your own devices only.') : not('Tailscale did not open it.');
    } },
    { name: 'Running, and again after every start', must: true, do: async () => {
      const c = settings();
      if (await answers(c.port)) return done('It runs.');
      if (!await yes(os === 'win32' ? 'Let Windows start it when you sign in?' : 'Let this computer start it by itself? It asks for your password (sudo).')) return not('Not running. By hand: node hub.mjs');
      if (os === 'win32') run('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(root, 'install-hub.ps1')], { show: true }); else run('sh', [join(root, 'install-hub.sh')], { show: true });
      for (let i = 0; i < 10; i++) { if (await answers(c.port)) return done('It runs. From now on by itself.'); await wait(1500); }
      return not(`It did not start. Look in ${join(home, 'hub.log')}.`);
    } },
    { name: 'An AI of your own, for Ask and Listen', do: async () => {
      const next = 'Open Hermes, sign in to the AI you have (or paste its key there), choose a model, and start this again.';
      if (!hermes(['--version']).ok) {
        if (os !== 'win32' || !await yes('This part is optional. Let Windows install Hermes Agent (from Nous Research, in the Microsoft Store)?')) return not(`Optional. Install Hermes Agent: https://github.com/NousResearch/hermes-agent. ${next}`);
        run('winget', ['install', '--id', '9PMXK8CZC7KR', '-e', '--source', 'msstore'], { show: true }); return not(next);
      }
      const n = names(), there = ['answer', 'notes'].map((k) => existsSync(join(profiles, n[k])));
      if (there.every(Boolean)) return ['answer', 'notes'].every((k) => helperSafe(read(join(profiles, n[k], 'config.yaml')), hermes(['-p', n[k], 'tools', 'list']).out, k)) ? done('Ready: two helpers that can search the web and nothing else.') : not(`The helpers ${n.answer} and ${n.notes} can use more than they need: files, programs or more. Switch that off in Hermes ("hermes -p ${n.answer} tools").`);
      const ai = modelIn(read(join(dirname(profiles), 'config.yaml'))), measured = ai.provider === 'opencode-go';
      if (!ai.provider || !ai.name) return not(`Hermes is here, but no AI is chosen in it yet. ${next}`);
      if (!await yes(`Make two small helpers in Hermes, on ${measured ? 'your OpenCode Go plan' : `${ai.name} (${ai.provider})`}? Questions then use your own plan or money there.`)) return not('Not made.');
      const own = { answer: 'g2answer', notes: 'g2notes' };
      say('   Hermes takes a few minutes for this, the first time. Leave this window open.');
      for (const kind of ['answer', 'notes']) { const r = makeHelper({ run: hermes, profiles, name: own[kind], kind, measured }); if (!r.ok) { if (kind === 'notes') hermes(['profile', 'delete', own.answer, '--yes']); return not(r.why); } }
      change({ hermes: own, ...(!measured && { ai: 'own', aiName: ai.name.split(/[/:]/).at(-1).slice(0, 18).replace(/[-._]+$/, '') }) });
      return { ...done('Made. They can search the web and nothing else: no files, no programs.'), again: true };
    } },
    { name: 'Hearing, for Listen and for speaking', do: async () => {
      const dir = settings().speech ?? join(home, 'speech');
      if (Object.keys(MODELS).some((m) => hasModel(dir, m))) return done('Ready. Sound never leaves this computer.');
      if (only) return not('Not here yet.');
      const a = (await ask(`   Free, and sound never leaves this computer. English only. Download from the sherpa-onnx project on GitHub, plus its engine from npm:\n   1  ${SPEECH.kroko.say} (${SPEECH.kroko.mb} MB)\n   2  ${SPEECH.nemotron.say} (${SPEECH.nemotron.mb} MB, uses about 1 GB of memory)\n   Enter: not now\n   Your choice: `)).trim(), which = { 1: 'kroko', 2: 'nemotron' }[a];
      if (!which) return not('Not now.');
      say('   Downloading...');
      try { await getSpeech({ dir, which, run, get }); } catch (e) { return not(e.message); }
      return { ...done('Here.'), again: true };
    } },
    { name: 'Private and web pages (Tor and Chrome)', do: () => {
      const tor = existsSync(win ? join(home, 'tor', 'tor.exe') : '/usr/bin/tor');
      return tor ? done() : not(`Optional. Get the Tor Expert Bundle from https://www.torproject.org/download/tor/, check its signature, and put ${win ? `tor.exe in ${join(home, 'tor')}` : 'tor on this computer with your package manager'}. Real pages also need Chrome.`);
    } },
    { name: 'Even\'s own tool, which shows the code to scan', do: async () => {
      if (run('evenhub', ['--version']).ok) return done();
      if (!await yes('Get it from npm (@evenrealities/evenhub-cli)?')) return not('Without it you type the address on the phone yourself.');
      return run('npm', ['install', '-g', '@evenrealities/evenhub-cli'], { show: true }).ok ? done('Here.') : not('npm could not install it.');
    } },
  ];

  return async () => {
    let again = false; const missing = [];
    for (const [i, p] of parts.entries()) {
      say(`\n${i + 1}/${parts.length}  ${p.name}`);
      const r = await p.do(); say(`   ${r.ok ? 'OK ' : p.must ? '!! ' : '-- '} ${r.say}`);
      again ||= !!r.again; if (!r.ok) missing.push(p.name);
      if (!r.ok && p.must) { say(only ? '\nThis part comes first. Start "Set up" to do it.' : '\nDo this first, then start "Set up" again. What is done stays done.'); return { ok: false, missing }; }
    }
    if (again && await answers(settings().port)) {
      say('\nStarting it again, so that it sees what is new...'); run(process.execPath, [join(root, 'hub.mjs'), 'stop']);
      if (os === 'win32') run('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(root, 'install-hub.ps1')]); else run('sh', [join(root, 'install-hub.sh')], { show: true });
    }
    say(`\nThis computer is ready. Maps works now${missing.some((m) => /AI/.test(m)) ? '. Ask and Listen need an AI of your own' : ', and so does Ask'}${missing.some((m) => /Hearing/.test(m)) ? '. Speaking and Listen need the hearing part' : ''}.`);
    if (!only && await yes('Join your phone now?')) run(process.execPath, [join(root, 'pair.mjs')], { show: true });
    return { ok: true, missing };
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const only = process.argv[2] === 'check', line = createInterface({ input: process.stdin, output: process.stdout });
  // npm, npx and evenhub are scripts on Windows and only start through a shell. Nothing typed in here ever reaches it.
  const run = (cmd, args, { cwd, show } = {}) => {
    const shell = win && ['npm', 'npx', 'evenhub'].includes(cmd), r = spawnSync(shell ? [cmd, ...args].join(' ') : cmd, shell ? [] : args, { cwd, shell, windowsHide: true, encoding: 'utf8', timeout: 600_000, stdio: show ? 'inherit' : ['ignore', 'pipe', 'pipe'], env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
    return { ok: r.status === 0, out: r.stdout ?? '' };
  };
  console.log(only ? 'Looking, without changing anything.' : 'Setting up this computer for the glasses. Nothing is changed or downloaded without asking.');
  const r = await createSetup({ run, ask: (q) => line.question(q), say: console.log, only })();
  line.close(); process.exitCode = r.ok ? 0 : 1;
}
