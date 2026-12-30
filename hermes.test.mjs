import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHermes } from './hermes.mjs';

// A pretend Hermes that speaks the same language over the same kind of pipe.
const FAKE = `let n=0;const w=(o)=>process.stdout.write(JSON.stringify({jsonrpc:'2.0',...o})+'\\n');const off=new Map();let asked=null;
require('readline').createInterface({input:process.stdin}).on('line',(l)=>{const m=JSON.parse(l);
if(m.method==='initialize')w({id:m.id,result:{}});
else if(m.method==='session/new')w({id:m.id,result:{sessionId:'s'+(++n)}});
else if(m.method==='session/cancel'){const x=off.get(m.params.sessionId);if(x){clearTimeout(x.t);off.delete(m.params.sessionId);w({id:x.id,result:{stopReason:'cancelled'}});}}
else if(m.method==='session/prompt'){const s=m.params.sessionId,q=m.params.prompt[0].text,say=(text)=>w({method:'session/update',params:{sessionId:s,update:{sessionUpdate:'agent_message_chunk',content:{text}}}});
if(q==='die')process.exit(1);
if(q==='permit'){asked={id:m.id,say};return w({id:900,method:'session/request_permission',params:{sessionId:s,options:[{optionId:'yes',kind:'allow_once'}]}});}
const slow=q==='slow'||(q==='slow first'&&s==='s1');
off.set(s,{id:m.id,t:setTimeout(()=>{say('from ');say(s);off.delete(s);w({id:m.id,result:{stopReason:'end_turn'}});},slow?60000:5)});}
else if(m.id===900){asked.say(JSON.stringify(m.result.outcome));w({id:asked.id,result:{}});}
}).on('close',()=>process.exit(0));`;
function rig(t, more = {}) {
  const cwd = mkdtempSync(join(tmpdir(), 'g2-hermes-')), x = { kids: [], tidied: 0 };
  x.h = createHermes({ profile: 'x', cwd, run: () => { const p = spawn(process.execPath, ['-e', FAKE], { stdio: ['pipe', 'pipe', 'inherit'] }); x.kids.push(p); return p; }, tidy: async () => { x.tidied++; }, ...more });
  t.after(async () => { await x.h.close(); rmSync(cwd, { recursive: true, force: true }); });
  return x;
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('Hermes: an answer streams in, and when all are busy it says so instead of queueing', async (t) => {
  const { h } = rig(t), heard = []; assert.equal(await h.ask('hi', { onText: (s) => heard.push(s) }), 'from s1'); assert.deepEqual(heard, ['from ', 'from s1']);
  const first = h.ask('slow', { ms: 50 }); first.catch(() => {}); await wait(10); assert.equal(h.free(), false); assert.equal(await h.ask('hi'), null);
  await assert.rejects(first, /too long/); await wait(30); assert.equal(await h.ask('hi'), 'from s2', 'a new conversation took the place of the slow one');
});
test('Hermes: a stuck question is asked again in the other conversation', async (t) => {
  const { h } = rig(t, { conversations: 2, hedgeMs: 30 }); await h.ask('hi'); await wait(50);
  const at = Date.now(); assert.equal(await h.ask('slow first'), 'from s2'); assert.ok(Date.now() - at < 2000); await wait(50); assert.equal(await h.ask('hi'), 'from s1', 'the stuck one was cancelled');
});
test('Hermes: after it dies, the question fails and the next one starts it again', async (t) => {
  const x = rig(t); await x.h.ask('hi'); await assert.rejects(x.h.ask('die'), /stopped/); assert.equal(x.h.free(), true); assert.equal(await x.h.ask('hi'), 'from s1'); assert.equal(x.kids.length, 2);
});
test('Hermes: an action it asks for is refused, and long conversations are swapped', async (t) => {
  const { h } = rig(t, { freshAfter: 2 }); assert.match(await h.ask('permit'), /cancelled/); await h.ask('hi'); await wait(50); assert.equal(await h.ask('hi'), 'from s2');
});
test('Hermes: closing ends its program and cleans up its own chats once', async (t) => {
  const x = rig(t); await x.h.ask('hi'); await x.h.close(); assert.notEqual(x.kids[0].exitCode, null); assert.equal(x.tidied, 1); await assert.rejects(x.h.ask('hi'), /Closed/);
});
test('Hermes: not installed fails quickly and plainly', async () => { const h = createHermes({ profile: 'x', cwd: tmpdir(), run: () => spawn('no-such-program-g2'), tidy: async () => {} }); await assert.rejects(h.ask('hi'), /stopped/); await h.close(); });
test('Hermes: a chosen model is set before the first question, and if it cannot be had nothing answers in its place', async (t) => {
  const more = `else if(m.method==='session/set_model'){if(m.params.modelId==='bad')w({id:m.id,error:{message:'no such model'}});else{global.model=m.params.modelId;w({id:m.id,result:{}});}}else if(m.method==='session/set_config_option'){global.effort=m.params.value;w({id:m.id,result:{}});}`;
  const code = FAKE.replace("else if(m.method==='session/cancel')", `${more}\nelse if(m.method==='session/cancel')`).replace("say('from ')", "say(global.model+' '+global.effort+' ')"), run = () => spawn(process.execPath, ['-e', code], { stdio: ['pipe', 'pipe', 'inherit'] });
  assert.equal(await rig(t, { model: 'big', effort: 'high', run }).h.ask('hi'), 'big high s1'); await assert.rejects(rig(t, { model: 'bad', run }).h.ask('hi'), /no such model/);
});
test('Hermes: forgetting removes what was asked and never puts a new question into the old conversation', async (t) => {
  const gone = [], { h } = rig(t, { remove: async (id) => { gone.push(id); } }); await h.forget(); await h.ask('hi'); const f = h.forget(); assert.equal(await h.ask('hi'), 'from s2'); await f; assert.deepEqual(gone, ['s1']);
});
test('Hermes: when a question gets stuck for good, the next one still gets an answer', async (t) => {
  // This one does not even react to being cancelled, as a model that hangs does.
  const code = FAKE.replace("if(m.method==='initialize')", "if(m.method==='session/cancel')return;if(m.method==='initialize')"), { h } = rig(t, { run: () => spawn(process.execPath, ['-e', code], { stdio: ['pipe', 'pipe', 'inherit'] }) });
  await h.ask('hi'); await assert.rejects(h.ask('slow', { ms: 60 }), /too long/); assert.equal(await h.ask('hi', { wait: 3000 }), 'from s2');
});
