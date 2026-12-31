import test from 'node:test';
import assert from 'node:assert/strict';
import { createTalk } from './talking.mjs';
import { createRelay } from './relay.mjs';

function fake({ connected = true } = {}) {
  const ear = { heard: [], finished: 0 };
  const makeEar = (on) => { ear.on = on; if (connected) on.onProblem(''); return { send: (p) => ear.heard.push(p), finish: async () => { ear.finished++; ear.last?.(); } }; };
  return { ear, makeEar };
}
const two = Buffer.alloc(2);

test('words come back as you speak, and the last ones are waited for', async () => {
  const { ear, makeEar } = fake(); const talk = createTalk({ makeEar });
  talk.start({ client: 'a' }); ear.on.onPartial('run the'); assert.equal(talk.audio({ client: 'a', seq: 0 }, two).text, 'run the');
  talk.audio({ client: 'a', seq: 0 }, two); assert.equal(ear.heard.length, 1, 'a repeated piece is heard once');
  ear.last = () => { ear.on.onFinal('Run the'); ear.on.onFinal('tests.'); };
  assert.equal((await talk.finish({ client: 'a' })).text, 'Run the tests.');
  assert.throws(() => talk.audio({ client: 'a', seq: 1 }, two), /Not listening/);
});
test('a quick message waits for the line to open; no line gives a clear error', async () => {
  const { ear, makeEar } = fake({ connected: false }); const talk = createTalk({ makeEar, connectMs: 300 });
  talk.start({ client: 'a' }); ear.last = () => ear.on.onFinal('Hi.');
  setTimeout(() => ear.on.onProblem(''), 60);
  assert.equal((await talk.finish({ client: 'a' })).text, 'Hi.');
  ear.last = null; talk.start({ client: 'a' }); await assert.rejects(talk.finish({ client: 'a' }), /Hearing did not start/);
});
test('cancel, a forgotten screen, a new start and closing all hang up', async () => {
  const { ear, makeEar } = fake(); const talk = createTalk({ makeEar, maxMs: 20 });
  talk.start({ client: 'a' }); talk.cancel({ client: 'a' }); assert.equal(ear.finished, 1);
  talk.start({ client: 'a' }); await new Promise((r) => setTimeout(r, 50)); assert.equal(ear.finished, 2);
  talk.start({ client: 'a' }); talk.start({ client: 'b' }); assert.equal(ear.finished, 3);
  assert.throws(() => talk.audio({ client: 'a', seq: 0 }, two), /Not listening/); talk.close(); assert.equal(ear.finished, 4);
});
test('no key: it says so and never opens the line', () => {
  const talk = createTalk({ makeEar: () => assert.fail('opened'), ready: () => 'Add your key.' });
  assert.throws(() => talk.start({ client: 'a' }), /Add your key/);
});
test('the relay passes sound on only with the token and for this device', async (t) => {
  const { ear, makeEar } = fake();
  const relay = createRelay({ deviceId: 'laptop', deviceName: 'Laptop', token: 'secret', cwd: 'C:/work', terminalUrl: 'http://127.0.0.1:1', terminalToken: 'x', agents: [], talk: createTalk({ makeEar }) });
  await new Promise((r) => relay.server.listen(0, '127.0.0.1', r)); t.after(() => relay.close());
  const url = `http://127.0.0.1:${relay.server.address().port}/api`;
  const post = (path, body, token = 'secret') => fetch(url + path, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body });
  const who = JSON.stringify({ deviceId: 'laptop', client: 'a' });
  assert.equal((await post('/talk/start', who, 'wrong')).status, 401);
  assert.equal((await post('/talk/start', JSON.stringify({ deviceId: 'other', client: 'a' }))).status, 409);
  assert.equal((await post('/talk/start', who)).status, 200);
  assert.equal((await post('/talk/audio?deviceId=laptop&client=a&seq=0', two, 'wrong')).status, 401);
  assert.equal((await post('/talk/audio?deviceId=laptop&client=a&seq=0', two)).status, 200); assert.equal(ear.heard.length, 1);
  ear.last = () => ear.on.onFinal('Hello.');
  assert.deepEqual(await (await post('/talk/finish', who)).json(), { text: 'Hello.' });
  assert.equal((await (await fetch(url + '/state', { headers: { Authorization: 'Bearer secret' } })).json()).voice, '');
});
test('the reply with your words got lost: asked again, the same words come back', async () => {
  let on; const talk = createTalk({ makeEar: (o) => { on = o; o.onProblem(''); return { send() {}, async finish() {} }; } });
  talk.start({ client: 'a' }); on.onFinal('Hello there.'); assert.equal((await talk.finish({ client: 'a' })).text, 'Hello there.'); assert.equal((await talk.finish({ client: 'a' })).text, 'Hello there.');
  await assert.rejects(talk.finish({ client: 'b' }), /Not listening/); talk.start({ client: 'a' }); on.onFinal('New.'); assert.equal((await talk.finish({ client: 'a' })).text, 'New.'); talk.cancel({ client: 'a' }); await assert.rejects(talk.finish({ client: 'a' }), /Not listening/);
});
