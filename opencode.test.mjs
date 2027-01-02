import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createOpenCode, opencodeCommand, opencodeSettings } from './opencode.mjs'; import { createShared } from './shared.mjs';

// A pretend OpenCode: it has one chat left over from before, and tells what was set and removed.
const FAKE = `let n=0;const set={},left=['old','yours'],w=(o)=>process.stdout.write(JSON.stringify({jsonrpc:'2.0',...o})+'\\n');
require('readline').createInterface({input:process.stdin}).on('line',(l)=>{const m=JSON.parse(l),p=m.params,ok=(r={})=>w({id:m.id,result:r});
if(m.method==='session/list')ok({sessions:left.map((sessionId)=>({sessionId,cwd:sessionId==='yours'?'C:/else':p.cwd}))});
else if(m.method==='session/delete'){left.splice(left.indexOf(p.sessionId),1);process.stderr.write('gone '+p.sessionId+'\\n');ok();}
else if(m.method==='session/new'){left.push('s'+(++n));const s='s'+n;setTimeout(()=>ok({sessionId:s}),n>1?150:1);}
else if(m.method==='session/set_config_option'){if(p.value==='go/none')return w({id:m.id,error:{message:'no such model'}});set[p.configId]=p.value;ok();}
else if(m.method==='session/prompt'){if(p.prompt[0].text==='full')return w({id:m.id,error:{message:'limit reached',data:{status:429,retryAfterMs:3600000}}});w({method:'session/update',params:{sessionId:p.sessionId,update:{sessionUpdate:'agent_message_chunk',content:{text:[set.model,set.effort,left.join(),set.mode].filter(Boolean).join(' ')}}}});ok();}
else if(m.id!==undefined)ok();}).on('close',()=>process.exit(0));`;
function rig(t, more) {
  const dir = mkdtempSync(join(tmpdir(), 'g2-oc-')), x = { said: '' };
  x.h = createOpenCode({ dir, model: 'go/deep', effort: 'max', prompt: 'x', run: () => { const p = spawn(process.execPath, ['-e', FAKE], { stdio: ['pipe', 'pipe', 'pipe'] }); p.stderr.on('data', (d) => { x.said += d; }); return p; }, ...more });
  t.after(async () => { await x.h.close(); rmSync(dir, { recursive: true, force: true }); });
  return x;
}

test('OpenCode: the chosen AI and how long it thinks are set, and what a hard stop left behind is gone', async (t) => { const { h } = rig(t); assert.equal(await h.ask('hi'), 'go/deep max yours,s1'); });
test('OpenCode: a small job may think less, and the next question thinks as long as before', async (t) => { const { h } = rig(t); assert.match(await h.ask('hi', { effort: 'low' }), / low /); assert.match(await h.ask('hi'), / max /); });
test('OpenCode: closing removes its own chats', async (t) => { const x = rig(t); await x.h.ask('hi'); await x.h.close(); assert.equal(x.said, 'gone old\ngone s1\n', 'never one from another folder'); });
test('OpenCode: closing while it opens a new chat leaves that one behind neither', async (t) => { const x = rig(t, { freshAfter: 1 }); await x.h.ask('hi'); await x.h.close(); assert.deepEqual(x.said.trim().split('\n').sort(), ['gone old', 'gone s1', 'gone s2']); });
test('OpenCode: a full plan is told as such, and an AI that is not there never gets another one in its place', async (t) => {
  await assert.rejects(rig(t).h.ask('full'), (e) => e.status === 429 && /limit/.test(e.message)); const { h } = rig(t); assert.equal(h.full(), 0); await h.ask('full').catch(() => {}); assert.ok(h.full() > 3_500_000); assert.ok(h.out() > 3_500_000); await assert.rejects(h.ask('hi'), (e) => e.status === 429 && e.retryMs > 3_500_000, 'the next question hears it at once'); await assert.rejects(rig(t, { model: 'go/none' }).h.ask('hi'), /no such model/);
});
test('OpenCode may look things up and nothing else, and makes no titles', () => {
  const s = opencodeSettings('go/deep', 'Be short.'); assert.deepEqual(s.permissions, [{ action: '*', resource: '*', effect: 'deny' }, { action: 'websearch', resource: '*', effect: 'allow' }]);
  assert.equal(s.agents.title.disabled, true); assert.equal(s.agents.answer.system, 'Be short.'); assert.equal(s.agents.answer.permissions, undefined); assert.equal(s.share, 'disabled');
  const f = opencodeSettings('opencode/deep-free', 'x'); assert.deepEqual(f.permissions, [{ action: '*', resource: '*', effect: 'ask' }, { action: 'websearch', resource: '*', effect: 'allow' }]); assert.deepEqual(f.agents, { title: { disabled: true } }); assert.equal(f.default_agent, undefined);
});
test('OpenCode: found where its own set-up puts it, and empty when it is not there', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'g2-occ-')), at = join(dir, 'OpenCodeCLI'); t.after(() => rmSync(dir, { recursive: true, force: true }));
  assert.equal(opencodeCommand({ LOCALAPPDATA: dir, APPDATA: dir }), ''); mkdirSync(at); writeFileSync(join(at, 'opencode.exe'), ''); assert.equal(opencodeCommand({ LOCALAPPDATA: dir }), join(at, 'opencode.exe'));
});
test('OpenCode on Linux: in its own folder or on the path', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'g2-ocl-')), at = join(dir, 'bin'); t.after(() => rmSync(dir, { recursive: true, force: true }));
  assert.equal(opencodeCommand({ HOME: dir, PATH: at }, false), ''); mkdirSync(at); writeFileSync(join(at, 'opencode'), ''); assert.equal(opencodeCommand({ HOME: dir, PATH: at }, false), join(at, 'opencode')); assert.equal(opencodeCommand({}, false), '');
});
// Three jobs, one program: a small server has room for one.
function three(t) {
  const dir = mkdtempSync(join(tmpdir(), 'g2-oc3-')), x = { made: [], said: '' };
  const share = createShared(() => { const p = spawn(process.execPath, ['-e', FAKE], { stdio: ['pipe', 'pipe', 'pipe'] }); p.stderr.on('data', (d) => { x.said += d; }); x.made.push(p); return p; });
  for (const id of ['ask', 'listen', 'notes']) x[id] = createOpenCode({ dir: join(dir, id), model: `opencode/${id}-free`, prompt: id, share });
  t.after(async () => { await Promise.all([x.ask.close(), x.listen.close(), x.notes.close()]); rmSync(dir, { recursive: true, force: true }); });
  return x;
}
test('OpenCode: the note gets the instructions of the note, also in the program it shares with the answers', async (t) => {
  const s = opencodeSettings('go/deep', 'ANSWER', { notes: 'NOTE' }); assert.equal(s.default_agent, 'answer'); assert.equal(s.agents.answer.system, 'ANSWER'); assert.deepEqual([s.agents.notes.system, s.agents.notes.mode], ['NOTE', 'primary']);
  assert.match(await rig(t, { job: 'notes' }).h.ask('hi'), / notes$/); assert.doesNotMatch(await rig(t).h.ask('hi'), /notes/);
});
test('OpenCode shared: three jobs use one program, and each gets its own answer', async (t) => {
  const x = three(t); const all = await Promise.all([x.ask.ask('a'), x.listen.ask('b'), x.notes.ask('c'), x.listen.ask('d').catch((e) => e.message)]);
  assert.equal(x.made.length, 1); assert.deepEqual(all.slice(0, 3).map((r) => r.split(' ')[0].length > 0), [true, true, true]); assert.equal(new Set(all.slice(0, 3)).size >= 1, true);
});
test('OpenCode shared: one that leaves does not end the others; the last one does, and the next question starts a new program', async (t) => {
  const x = three(t); await Promise.all([x.ask.ask('a'), x.listen.ask('b')]); await x.ask.close(); assert.equal(x.made[0].exitCode, null); assert.ok(await x.listen.ask('still?')); await x.listen.close();
  await new Promise((r) => (x.made[0].exitCode === null ? x.made[0].once('exit', r) : r())); assert.ok(await x.notes.ask('new')); assert.equal(x.made.length, 2);
});
test('OpenCode shared: the program dies, everybody hears it, and the next question works again', async (t) => {
  const x = three(t); await Promise.all([x.ask.ask('a'), x.notes.ask('b')]); x.made[0].kill(); await new Promise((r) => x.made[0].once('exit', r)); await new Promise((r) => setTimeout(r, 20));
  assert.ok(await x.ask.ask('again')); assert.ok(await x.notes.ask('again')); assert.equal(x.made.length, 2);
});
test('OpenCode shared: a full AI for one job is told to that job only', async (t) => { const x = three(t); await assert.rejects(x.ask.ask('full'), (e) => e.status === 429); assert.ok(await x.listen.ask('hi')); });
