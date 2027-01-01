import test from 'node:test';
import assert from 'node:assert/strict';
import { start, update, view, screen } from './core.mjs';
import { called, homely, keep, label } from './saved.mjs';
const A = { lat: 10, lon: 20 }, B = { lat: 10.1, lon: 20 }, near = { lat: 10.0005, lon: 20 }, corner = { lat: 10.004, lon: 20 };
const HOME = { tag: 'Home', name: '12 Oak Street', area: '', ...A, corner, zone: 400 }, MOM = { tag: 'Mom', name: '8 Elm Street', area: '', home: true, ...B, corner: { lat: 10.104, lon: 20 }, zone: 400 }, WORK = { tag: 'Work', name: 'Office', area: '', lat: 10.2, lon: 20 };
let now = 0; const does = (s, e) => update(s, { now: now += 2000, ...e }), on = { online: true, agents: [] };
const at = (places, more) => ({ ...does(start({ devices: [{ id: 'hp', name: 'HP', url: 'x' }], prompts: [], places, ...more }), { type: 'status', device: 'hp', value: on }).state, stack: [{ name: 'home', key: 'Maps' }, { name: 'maps', device: 'hp' }] });
const rows = (s) => view(s).items.map((i) => i.label), pick = (s, name) => { const index = rows(s).indexOf(name); assert.ok(index >= 0, `${name} in ${rows(s)}`); return does(s, { type: 'tap', index }); };
const said = (s, text) => does(s, { type: 'order', text, sure: true });

test('places you only went to are gone, the ones with a name stay, corners too; the list never grows', () => {
  const s = at([HOME, WORK, { name: 'Cafe', lat: 1, lon: 2 }, { name: 'Shop', lat: 3, lon: 4 }]); assert.deepEqual(s.places, [HOME, WORK]);
  const many = [HOME, ...Array.from({ length: 15 }, (_, i) => ({ tag: `H${i}`, name: 'x', home: i < 8, lat: 30 + i, lon: 5 }))]; assert.deepEqual(rows(at(many)), rows(at([]))); assert.equal(rows(at(many)).length, 7);
  assert.equal(at('broken').places.length, 0); assert.equal(at([null, { tag: 'X' }]).places.length, 0);
});
test('the first home needs one tap at the door; the next one gets a name; both are under Homes', () => {
  let r = pick(pick(at([]), 'Homes').state, 'Home is here'); assert.deepEqual([r.effect.do, r.effect.home], ['spot', true]); r = does(r.state, { type: 'spot', here: A, home: true }); assert.equal(r.effect.do, 'save'); assert.deepEqual(rows(r.state), ['Home', 'Home is here', 'Rename or remove']);
  r = does(pick(r.state, 'Home is here').state, { type: 'spot', here: B, home: true }); assert.equal(screen(r.state).name, 'label'); assert.equal(r.effect, null); r = pick(r.state, 'Parents');
  assert.deepEqual(r.effect.places.map((p) => [p.tag, p.home]), [['Home', true], ['Parents', true]]); assert.deepEqual(rows(r.state).slice(0, 2), ['Home', 'Parents']); assert.equal(pick(r.state, 'Parents').effect.do, 'way');
  r = does(pick(at([HOME]), 'Homes').state, { type: 'spot', here: near, home: true }); assert.equal(r.effect.places.length, 1); assert.deepEqual(r.effect.places[0].corner, corner, 'the same door keeps its corner');
});
test('a name of your own, by voice or typed; rename and remove', () => {
  let s = does(pick(at([HOME]), 'Places').state, { type: 'spot', here: B, home: false }).state; let r = pick(s, 'Say a name'); assert.deepEqual([r.effect.do, r.effect.what, r.effect.agent], ['talk', 'start', 'label']); assert.equal(view(r.state).title, 'Which name?');
  r = does({ ...r.state, talk: null }, { type: 'send', device: 'hp', agent: 'label', text: ' room 214. ' }); assert.equal(r.effect.places[1].tag, 'Room 214'); assert.ok(!r.effect.places[1].home); assert.deepEqual(rows(r.state)[0], 'Room 214');
  assert.match(does(s, { type: 'send', device: 'hp', agent: 'label', text: ' . ' }).state.note, /No name heard/);
  s = pick(pick(pick(at([HOME, MOM]), 'Homes').state, 'Rename or remove').state, 'Mom').state; assert.deepEqual(rows(s), ['Rename', 'Remove']);
  r = pick(pick(s, 'Rename').state, 'Family'); assert.deepEqual(r.effect.places, [HOME, { ...MOM, tag: 'Family' }], 'only the name changes'); assert.equal(screen(r.state).name, 'saved');
  r = pick(s, 'Remove'); assert.deepEqual(r.effect.places, [HOME]); assert.deepEqual(rows(r.state).slice(0, 1), ['Home']); assert.match(view({ ...s, places: [HOME] }).body, /gone/);
});
test('by voice: by its name, one home, several homes, and saving', () => {
  const to = (s, t) => said(s, t).effect?.to?.name, three = at([HOME, MOM, WORK]);
  assert.deepEqual([to(three, 'take me home'), to(three, "take me to mom's house"), to(three, 'drive me to mom'), to(three, 'take me to work')], ['12 Oak Street', '8 Elm Street', '8 Elm Street', 'Office']);
  assert.equal(to(at([MOM]), 'take me home'), '8 Elm Street'); const two = said(at([MOM, { ...MOM, tag: 'Dad', lat: 11 }]), 'take me home').state; assert.deepEqual(rows(two).slice(0, 2), ['Mom', 'Dad']); assert.match(said(at([WORK]), 'take me home').state.note, /No Home saved/);
  let r = said(at([HOME]), "save this place as mom's house"); assert.deepEqual([r.effect.do, r.effect.tag, r.effect.home], ['spot', "Mom's house", true]); r = does(r.state, { type: 'spot', here: B, tag: r.effect.tag, home: r.effect.home }); assert.deepEqual([r.effect.places[1].tag, r.effect.places[1].home], ["Mom's house", true]);
  assert.equal(said(at([]), 'save this place as my gym').effect.home, false);
});
test('names: nothing is lost, nothing is broken', () => {
  assert.deepEqual(keep([HOME], { name: '', ...B }, 'Home', true).map((p) => p.tag), ['Home', 'Home 2']); assert.equal(keep([WORK], { name: 'Gate', lat: 10.2003, lon: 20 }, 'work').length, 1);
  assert.equal(label('  x'.repeat(40)).length <= 24, true); assert.equal(label('...'), ''); assert.equal(called([MOM], 'the zoo'), undefined);
  assert.deepEqual(['Second home', "Mom's house", 'Home Depot', 'Opera house', 'Home 2'].map(homely), [true, true, false, false, true]);
});
test('the position comes late: tapped twice, or already somewhere else, and no page opens over it', () => {
  const s = pick(pick(at([HOME]), 'Places').state, 'Save this spot').state, once = does(s, { type: 'spot', here: B, home: false }).state; assert.equal(screen(once).name, 'label');
  assert.equal(does(once, { type: 'spot', here: B, home: false }).state.stack.length, once.stack.length, 'twice'); const away = does(s, { type: 'back' }).state; assert.equal(screen(does(away, { type: 'spot', here: B, home: false }).state).name, 'maps');
});
