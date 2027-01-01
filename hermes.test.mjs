import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHermes, hermesCommand, tidyUp } from './hermes.mjs';

test('the command of the Hermes app wins over an older one on PATH', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'g2-cmd-')), apps = join(dir, 'Microsoft', 'WindowsApps'); t.after(() => rmSync(dir, { recursive: true, force: true }));
  assert.equal(hermesCommand(dir), 'hermes');
  mkdirSync(apps, { recursive: true }); writeFileSync(join(apps, 'hermes.exe'), '');
  assert.equal(hermesCommand(dir), join(apps, 'hermes.exe'));
});

// A pretend Hermes that speaks the same language over the same kind of pipe.
const FAKE = `let n=0;const w=(o)=>process.stdout.write(JSON.stringify({jsonrpc:'2.0',...o})+'\\n');const off=new Map();let asked=null;
require('readline').createInterface({input:process.stdin}).on('line',(l)=>{const m=JSON.parse(l);
if(m.method==='initialize')w({id:m.id,result:{}});
else if(m.method==='session/new')w({id:m.id,result:{sessionId:'s'+(++n)}});
else if(m.method==='session/cancel'){const x=off.get(m.params.sessionId);if(x){clearTimeout(x.t);off.delete(m.params.sessionId);w({id:x.id,result:{stopReason:'cancelled'}});}}
else if(m.method==='session/prompt'){const s=m.params.sessionId,q=m.params.prompt[0].text,say=(text)=>w({method:'session/update',params:{sessionId:s,update:{sessionUpdate:'agent_message_chunk',content:{text}}}});
if(q==='die')process.exit(1);
if(q==='permit'){asked={id:m.id,say};return w({id:900,method:'session/request_permission',params:{sessionId:s,options:[{optionId:'yes',kind:'allow_once'}]}});}
if(q==='web')w({method:'session/update',params:{sessionId:s,update:{sessionUpdate:'tool_call'}}});
if(q==='tail'){say('all of it');off.set(s,{id:m.id,t:setTimeout(()=>{off.delete(s);w({id:m.id,result:{stopReason:'end_turn'}});},400)});return;}
const slow=q==='slow'||q==='web'||(q==='slow first'&&s==='s1');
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
test('Hermes: looking something up does not take the place of a quick answer, and its pages are gone afterwards', async (t) => {
  const { h } = rig(t, { conversations: 4, quick: 2 }); let web = 0; await h.ask('hi'); await wait(30); const end = new AbortController(), on = { onTool: () => web++, signal: end.signal };
  const all = [h.ask('web', on), h.ask('web', on)]; all.forEach((x) => x.catch(() => {})); await wait(40); assert.equal(web, 2); assert.equal(h.free(), true, 'both are away, two spares are here');
  const quick = [h.ask('slow', { ms: 150 }), h.ask('slow', { ms: 150 })]; quick.forEach((x) => x.catch(() => {})); await wait(20); assert.equal(h.free(), false); assert.equal(await h.ask('hi'), null);
  await Promise.allSettled(quick); end.abort(); await Promise.allSettled(all); await wait(60); const said = []; for (let i = 0; i < 4; i++) said.push(await h.ask('hi')); assert.ok(said.every((x) => Number(x.slice(6)) > 4), said.join());
  const two = rig(t, { conversations: 4, quick: 2 }).h; await two.ask('hi'); await wait(30); const busy = [two.ask('slow', { ms: 80 }), two.ask('slow', { ms: 80 })]; busy.forEach((x) => x.catch(() => {})); await wait(20); assert.equal(two.free(), false, 'four are open, but only two work at once'); await Promise.allSettled(busy);
});
test('Hermes: once its words are all here a conversation makes room, though Hermes itself is not done with it yet', async (t) => {
  const { h } = rig(t, { conversations: 3, quick: 1, toldMs: 30 }); await h.ask('hi'); await wait(30); let ended = false; const first = h.ask('tail').then((s) => { ended = true; return s; }); await wait(10); assert.equal(h.free(), false);
  await wait(80); assert.equal(h.free(), true); assert.match(await h.ask('hi'), /^from s[23]$/); assert.equal(ended, false); assert.equal(await first, 'all of it');
});
// A start that hangs: it takes the question and never says a word (the Dell, evening of 2026-12-30).
const DEAF = "process.stdin.resume();process.stdin.on('end',()=>process.exit(0));";
test('Hermes: a start that hangs ends by itself, and the next question starts it afresh', async (t) => {
  let n = 0; const { h } = rig(t, { startMs: 900, run: () => spawn(process.execPath, ['-e', n++ ? FAKE : DEAF], { stdio: ['pipe', 'pipe', 'inherit'] }) });
  await assert.rejects(Promise.race([h.ask('hi'), wait(3000).then(() => 'still waiting')]).then((x) => { if (x === 'still waiting') return x; }), /too long/);
  assert.equal(await h.ask('hi'), 'from s1'); assert.equal(n, 2);
});
test('Hermes: a question you take back does not wait for a slow start', async (t) => {
  const { h } = rig(t, { startMs: 5000, run: () => spawn(process.execPath, ['-e', DEAF], { stdio: ['pipe', 'pipe', 'inherit'] }) }), end = new AbortController(), from = Date.now();
  const asked = h.ask('hi', { signal: end.signal }); asked.catch(() => {}); setTimeout(() => end.abort(), 50);
  await assert.rejects(Promise.race([asked, wait(2000)]), /Not needed/); assert.ok(Date.now() - from < 1500);
});
// A laptop that slept, or a full one: Hermes is still there, but says nothing any more, not even to "stop".
const FROZEN = FAKE.replace("const m=JSON.parse(l);", "const m=JSON.parse(l);if(globalThis.ice)return;if(m.params?.prompt?.[0].text==='freeze'){globalThis.ice=1;return;}");
test('Hermes: when it freezes after it was awake, the next questions get a fresh one', async (t) => {
  let n = 0; const run = () => spawn(process.execPath, ['-e', n++ ? FAKE : FROZEN], { stdio: ['pipe', 'pipe', 'inherit'] }), { h } = rig(t, { hungMs: 200, run });
  assert.equal(await h.ask('hi'), 'from s1'); await assert.rejects(h.ask('freeze', { ms: 60 }), /too long/);
  let said; for (let i = 0; i < 20 && !said; i++) { said = await h.ask('hi', { ms: 100 }).catch(() => null); await wait(50); } assert.equal(said, 'from s1'); assert.equal(n, 2);
});
test('Hermes: the same when you stop the question yourself', async (t) => {
  let n = 0; const run = () => spawn(process.execPath, ['-e', n++ ? FAKE : FROZEN], { stdio: ['pipe', 'pipe', 'inherit'] }), { h } = rig(t, { hungMs: 200, cancelMs: 100, run }), end = new AbortController();
  await h.ask('hi'); const asked = h.ask('freeze', { signal: end.signal }); setTimeout(() => end.abort(), 30); await assert.rejects(asked, /Not needed/);
  let said; for (let i = 0; i < 20 && !said; i++) { said = await h.ask('hi', { ms: 100 }).catch(() => null); await wait(50); } assert.equal(said, 'from s1'); assert.equal(n, 2);
});
// Slow is not frozen: opening a new conversation takes long, while the other one is still speaking.
const SLOWOPEN = FAKE.replace("w({id:m.id,result:{sessionId:'s'+(++n)}});", "{const s='s'+(++n);setTimeout(()=>w({id:m.id,result:{sessionId:s}}),n===3?700:1);}").replace("const slow=", "if(q==='talk'){let i=0;const e=setInterval(()=>{say('.');if(++i===15){clearInterval(e);w({id:m.id,result:{}});}},60);return;}const slow=");
test('Hermes: slow to open a new conversation while another is speaking is not frozen: nothing is cut off', async (t) => {
  let n = 0; const { h } = rig(t, { conversations: 2, freshAfter: 1, hungMs: 250, run: () => { n++; return spawn(process.execPath, ['-e', SLOWOPEN], { stdio: ['pipe', 'pipe', 'inherit'] }); } });
  await h.ask('hi'); assert.equal(await h.ask('talk'), '.'.repeat(15)); await wait(300); assert.match(await h.ask('hi'), /^from /); assert.equal(n, 1, 'still the same Hermes');
});
test('Hermes: warm says whether it is really awake', async (t) => {
  let n = 0; const { h } = rig(t, { startMs: 900, run: () => spawn(process.execPath, ['-e', n++ ? FAKE : DEAF], { stdio: ['pipe', 'pipe', 'inherit'] }) }); assert.equal(await h.warm(), false); assert.equal(await h.warm(), true);
});
test('woken early and then used: the timer to rest never ends a talk that began in between, and after a rest the next question still gets its answer', async (t) => {
  const { h, kids } = rig(t, { restMs: 80 }), wait = (ms) => new Promise((r) => setTimeout(r, ms));
  await h.warm(); h.rest(); await h.warm(); await wait(200); assert.equal(kids[0].exitCode, null, 'a quiet talk: still awake'); assert.match(await h.ask('hi'), /^from /); assert.equal(kids.length, 1);
  h.rest(); await wait(500); assert.equal(h.free(), true, 'resting counts as free'); assert.match(await h.ask('hi'), /^from /); assert.equal(kids.length, 2);
});
test('Hermes: the clean-up takes everything in our own folder, whatever Hermes calls it, and nothing outside', () => { const a = tidyUp('answer', 'C:/x/hermes/class'); assert.equal(a[a.indexOf('--cwd') + 1], 'C:/x/hermes/class'); assert.ok(!a.includes('--source')); });
