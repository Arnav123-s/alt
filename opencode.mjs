// Asks an AI straight through OpenCode, without Hermes. OpenCode speaks the same language over the same private pipe (ACP), so hermes.mjs
// does the talking; only what differs is here.
// It is a program for coding, so it gets settings of its own that allow looking things up on the web and nothing else: no files, no
// commands, no opening of pages. Your own OpenCode settings are not read and not changed; only your sign-ins are shared.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { delimiter, join, relative } from 'node:path';
import { createHermes, plainKill } from './hermes.mjs';
import { createShared } from './shared.mjs';

export function opencodeCommand(env = process.env, windows = process.platform === 'win32') {
  if (!windows) return [join(env.HOME ?? '', '.opencode', 'bin'), ...(env.PATH ?? '').split(delimiter)].map((d) => join(d, 'opencode')).find((p) => existsSync(p)) ?? '';
  const own = [join(env.LOCALAPPDATA ?? '', 'OpenCodeCLI', 'opencode.exe'), join(env.APPDATA ?? '', 'npm', 'node_modules', 'opencode-ai', 'bin', 'opencode.exe')];
  return own.find((p) => existsSync(p)) ?? '';
}

// The last rule that fits wins. No title: making one is an extra question to another AI.
// Its free AIs ("...-free") are only for OpenCode as it is: with its tools taken away they say "Free usage limit reached", whatever was used
// (2027-01-01). So there it keeps its tools and its own assistant, but has to ask before each one, and hermes.mjs answers every such question
// with no. On a plan the tools are gone altogether, which also saves about 10,000 words of its own explaining with every question.
export const isFree = (model) => /-free$/.test(model);
// Jobs: more sets of instructions in the same program, by name. One program has room for all of them, and each chat picks its own.
export const opencodeSettings = (model, prompt, jobs = {}) => ({
  $schema: 'https://opencode.ai/config.json', model, update: 'disable', share: 'disabled', snapshots: false, automations: false, lsp: false, formatter: false, websearch: { provider: 'random' },
  permissions: [{ action: '*', resource: '*', effect: isFree(model) ? 'ask' : 'deny' }, { action: 'websearch', resource: '*', effect: 'allow' }],
  ...(isFree(model) ? { agents: { title: { disabled: true } } } : { default_agent: 'answer', agents: { answer: { mode: 'primary', description: 'Answers one person', system: prompt }, ...Object.fromEntries(Object.entries(jobs).map(([name, system]) => [name, { mode: 'primary', description: name, system }])), title: { disabled: true }, build: { disabled: true }, plan: { disabled: true } } }),
});

// One refused tool ends the whole answer, so it has to know beforehand.
export const ONLY_SEARCH = 'The only tool you may use here is websearch, as often as you need. Never call any other one, also not to open a page: it is refused, and then your whole answer is lost. This is not a coding job: there are no files to look at.';

// One program for all the free ones, and one for those on your plan (shared.mjs): each job has a folder, an AI and chats of its own in it.
function program({ settings, model, prompt, jobs, command, cwd }) {
  mkdirSync(join(settings, 'opencode'), { recursive: true }); mkdirSync(cwd, { recursive: true });
  writeFileSync(join(settings, 'opencode', 'opencode.json'), JSON.stringify(opencodeSettings(model, prompt, jobs), null, 2));
  return spawn(command || 'opencode', ['acp'], { cwd, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'], env: { ...process.env, XDG_CONFIG_HOME: settings } });
}
export const oneOpenCode = ({ dir, model, prompt = '', jobs = {}, command = opencodeCommand() }) => createShared(() => program({ settings: join(dir, 'settings'), cwd: join(dir, 'room'), model, prompt, jobs, command }), plainKill);

// job: the name of its own instructions in a shared program on your plan (without it a note came back as an answer card).
// dir: a folder of our own for this AI. Its chats are found and removed by that folder, so never anybody else's.
export function createOpenCode({ dir, model, effort = '', prompt, command = opencodeCommand(), share = null, job = '', ...more }) {
  const cwd = join(dir, 'room'), settings = join(dir, 'settings');
  return createHermes({
    profile: '', cwd, effort, name: 'OpenCode', signs: true,
    run: () => {
      // Its own way of being told how to work in a folder.
      if (isFree(model)) writeFileSync(join(cwd, 'AGENTS.md'), `${prompt}\n\n${ONLY_SEARCH}\n`);
      return share ? share() : program({ settings, model, prompt, command, cwd });
    },
    setModel: async (call, sessionId) => { await call('session/set_config_option', { sessionId, configId: 'model', value: model }); if (job) await call('session/set_config_option', { sessionId, configId: 'mode', value: job }); },
    setEffort: (call, sessionId, value) => call('session/set_config_option', { sessionId, configId: 'effort', value }),
    // What a hard stop left behind goes first; what was asked now goes when it closes.
    sweep: async (call) => { for (const s of (await call('session/list', { cwd })).sessions ?? []) if (relative(s.cwd ?? '', cwd) === '') await call('session/delete', { sessionId: s.sessionId }); },
    drop: (call, sessionId) => call('session/delete', { sessionId }),
    ...more,
  });
}
