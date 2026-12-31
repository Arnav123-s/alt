// A pretend Oracle that checks every signature, so no test ever touches the real account.
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, verify } from 'node:crypto';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { FREE, createAsker, fingerprint, kindOf, readPreview } from './oracle.mjs';

const { privateKey: key, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const config = { tenancy: 'ocid1.tenancy.oc1..t', user: 'ocid1.user.oc1..u', fingerprint: fingerprint(key), region: 'us-test-1' };
const ARM = FREE[0].shape, SMALL = FREE[1].shape;
const FULL = [500, { code: 'InternalError', message: 'Out of host capacity.' }];

async function oracle(t, { servers = [], launch = () => FULL, all, subnets = [{ id: 'net', lifecycleState: 'AVAILABLE' }] } = {}) {
  const asked = [], o = { all, servers, asked, launches: () => asked.filter((a) => a.method === 'POST') };
  const s = createServer(async (req, res) => {
    let body = ''; for await (const c of req) body += c;
    const auth = req.headers.authorization ?? '', part = (n) => auth.match(new RegExp(`${n}="([^"]*)"`))?.[1];
    const text = part('headers').split(' ').map((h) => `${h}: ${h === '(request-target)' ? `${req.method.toLowerCase()} ${req.url}` : req.headers[h]}`).join('\n');
    const good = verify('sha256', Buffer.from(text), publicKey, Buffer.from(part('signature'), 'base64')) && part('keyId') === `${config.tenancy}/${config.user}/${config.fingerprint}`
      && ['x-date', '(request-target)', 'host'].every((h) => part('headers').split(' ').includes(h))
      && (req.method === 'GET' || (part('headers').includes('content-length content-type x-content-sha256') && req.headers['x-content-sha256'] === createHash('sha256').update(body).digest('base64')));
    const url = new URL(req.url, 'http://x'), a = { method: req.method, path: url.pathname, args: Object.fromEntries(url.searchParams), body: body && JSON.parse(body), ticket: req.headers['opc-retry-token'] };
    asked.push(a);
    const say = ([status, json]) => (status ? res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(json)) : req.socket.destroy());
    if (!good) return say([401, { code: 'NotAuthenticated', message: 'bad signature' }]);
    if (o.all) return say(o.all);
    if (a.method === 'POST') return say(launch(a, o));
    if (a.path.endsWith('/instances')) return say([200, o.servers]);
    if (a.path.endsWith('/availabilityDomains')) return say([200, [{ name: 'x:AD-1' }]]);
    if (a.path.endsWith('/subnets')) return say([200, subnets]);
    if (a.path.endsWith('/images')) return say([200, [{ id: 'wrong', displayName: 'Canonical-Ubuntu-26.04-Minimal-1' }, { id: `image for ${a.args.shape}`, displayName: 'Canonical-Ubuntu-24.04-Minimal-2026.11.05-0' }]]);
    say([404, {}]);
  });
  await new Promise((r) => s.listen(0, '127.0.0.1', r)); t.after(() => { s.closeAllConnections(); s.close(); });
  const state = {}; let clock = Date.now();
  o.asker = createAsker({ config, key, sshKey: 'ssh-ed25519 AAAA test', state, now: () => clock, base: () => `http://127.0.0.1:${s.address().port}`, waitMs: 2000 });
  o.later = (ms) => { clock += ms; };
  return o;
}
const make = (a, o) => { const x = { shape: a.body.shape, lifecycleState: 'PROVISIONING' }; o.servers.push(x); return [200, x]; };

// 2026-12-31: a second question right after the first got "too many requests", and then 15 minutes of rest.
test('Both full: one question a round, five of six for the big one', async (t) => {
  const o = await oracle(t);
  for (let i = 1; i <= 12; i++) { const r = await o.asker.round(); assert.ok(!r.done && !r.stop); assert.equal(r.lines.length, 1); assert.equal(o.launches().length, i); }
  assert.deepEqual(o.launches().map((a) => a.body.shape), [ARM, ARM, ARM, ARM, ARM, SMALL, ARM, ARM, ARM, ARM, ARM, SMALL]);
});
test('It asks for exactly the two free sizes, with the right system for each', async (t) => {
  const o = await oracle(t, { launch: make }), first = await o.asker.round(), r = await o.asker.round();
  assert.equal(first.done, false); assert.deepEqual(first.made, ['g2-hub']); assert.equal(r.done, true); assert.deepEqual(r.made, ['g2-small']);
  const [arm, small] = o.launches().map((a) => a.body);
  assert.deepEqual([arm.shape, arm.shapeConfig, arm.sourceDetails], [ARM, { ocpus: 2, memoryInGBs: 12 }, { sourceType: 'image', imageId: `image for ${ARM}` }]);
  assert.deepEqual([small.shape, small.shapeConfig, small.sourceDetails], [SMALL, undefined, { sourceType: 'image', imageId: `image for ${SMALL}` }]);
  assert.equal(small.createVnicDetails.subnetId, 'net');
  assert.equal((await o.asker.round()).done, true); assert.equal(o.launches().length, 2);
});
test('The small one came: from then on it only asks for the big one', async (t) => {
  const o = await oracle(t, { launch: (a, me) => (a.body.shape === SMALL ? make(a, me) : FULL) });
  for (let i = 0; i < 5; i++) assert.deepEqual((await o.asker.round()).made, []);
  assert.deepEqual((await o.asker.round()).made, ['g2-small']);
  for (let i = 0; i < 7; i++) await o.asker.round();
  assert.deepEqual(o.launches().slice(6).map((a) => a.body.shape), Array(7).fill(ARM));
});
test('Made, but the answer got lost: no second server', async (t) => {
  const o = await oracle(t, { launch: (a, me) => { make(a, me); return [0]; } }), r = await o.asker.round();
  assert.equal(r.stop, false); assert.equal(o.launches().length, 1);
  await o.asker.round();
  assert.deepEqual(o.launches().map((a) => a.body.shape), [ARM, SMALL]);
});
test('No clear answer: the same ticket goes again. A clear "no room": a new ticket', async (t) => {
  let n = 0;
  const o = await oracle(t, { launch: () => (++n === 1 ? [0] : FULL) });
  await o.asker.round(); await o.asker.round(); await o.asker.round();
  const [a, b, c] = o.launches().filter((x) => x.body.shape === ARM).map((x) => x.ticket);
  assert.equal(a, b); assert.notEqual(b, c);
});
test('A stopped server still counts, one that is gone does not', async (t) => {
  const o = await oracle(t, { servers: [{ shape: ARM, lifecycleState: 'STOPPED' }, { shape: SMALL, lifecycleState: 'TERMINATED' }] });
  await o.asker.round(); assert.deepEqual(o.launches().map((a) => a.body.shape), [SMALL]);
});
test('Asked too often: it rests 15 minutes', async (t) => {
  const o = await oracle(t, { launch: () => [429, { code: 'TooManyRequests', message: 'slow down' }] });
  assert.equal((await o.asker.round()).stop, undefined); assert.equal(o.launches().length, 1);
  const n = o.asked.length; await o.asker.round(); assert.equal(o.asked.length, n);
  o.later(16 * 60_000); await o.asker.round(); assert.ok(o.asked.length > n);
});
test('A limit or a missing network stops it', async (t) => {
  for (const setup of [{ launch: () => [400, { code: 'LimitExceeded', message: 'limit' }] }, { subnets: [] }]) {
    const o = await oracle(t, setup); assert.equal((await o.asker.round()).stop, true); assert.ok(o.launches().length <= 1);
  }
});
test('Which answers mean what', () => {
  assert.equal(kindOf(500, 'InternalError', 'Out of host capacity.'), 'full');
  assert.equal(kindOf(500, 'InternalError', 'Out of capacity for shape VM.Standard.A1.Flex in availability domain AD-1.'), 'full');
  assert.equal(kindOf(503, '', 'down'), 'lost'); assert.equal(kindOf(404, 'NotAuthorizedOrNotFound', ''), 'bad');
});
test('It reads what Oracle shows, and nothing half', () => {
  const text = `[DEFAULT]\r\nuser=${config.user}\r\nfingerprint=${config.fingerprint}\r\ntenancy=${config.tenancy}\r\nregion=us-sanjose-1\r\nkey_file=<path to your private keyfile> # TODO\r\n`;
  assert.deepEqual(readPreview(text), { ...config, region: 'us-sanjose-1' });
  assert.equal(readPreview(text.replace(/region.*/, '')), null); assert.equal(readPreview('hello'), null);
});

// 2026-12-31: a new key was refused 3 times out of 10 in its first minutes, and one refusal ended the asking for good.
test('A refused key is tried again; only an hour of nothing but refusals stops it', async (t) => {
  const no = [401, { code: 'NotAuthenticated' }], o = await oracle(t, { all: no });
  for (let i = 1; i < 12; i++) assert.ok(!(await o.asker.round()).stop, `round ${i}`);
  o.all = null; assert.ok(!(await o.asker.round()).stop);
  o.all = no;
  for (let i = 1; i < 12; i++) assert.ok(!(await o.asker.round()).stop, `after a good one, round ${i}`);
  assert.equal((await o.asker.round()).stop, true);
});
