import assert from 'node:assert/strict'; import test from 'node:test';
import { createWeb, goesTo } from './browse.mjs'; import { start, update, view } from './core.mjs'; import { reader } from './reader.mjs'; import { command } from './say.mjs';

const from = 'https://news.example/a/b';
test('a page becomes its title, its words and its links; menus and scripts are left out', () => {
  const p = reader(`<!DOCTYPE html><html><head><title>Hello &amp; you</title><script>if (a < b) document.write("<p>bad</p>")</script></head><body><nav><a href="/menu">Menu</a></nav><article><h1>Big news</h1><p>${'Some words here. '.repeat(30)}</p><ul><li>One</li><li>Two &#8211; more</li></ul><a href="../c?x=1&amp;y=2">The next <b>story</b></a> <a href="javascript:alert(1)">no</a><a href="mailto:a@b.c">no</a></article><footer>Small print</footer></body></html>`, from);
  assert.equal(p.title, 'Hello & you'); assert.match(p.text, /^Big news\n+Some words here\./); assert.match(p.text, /- One\n- Two \u2013 more\nThe next/); assert.doesNotMatch(p.text, /bad|Menu|Small print|DOCTYPE/);
  assert.deepEqual(p.links, [{ label: 'The next story', url: 'https://news.example/c?x=1&y=2' }]);
});
test('the main part can also be marked on a plain box', () => { const p = reader(`<div>Navigation</div><div role="main"><div><p>${'Real words. '.repeat(50)}</p></div></div><div>After it</div>`, from); assert.match(p.text, /^Real words/); assert.doesNotMatch(p.text, /After it|Navigation/); });
test('a page without a closing head, or with all its words in a menu, still has words', () => {
  assert.match(reader('<head><title>T</title><body><p>Short page', from).text, /Short page/);
  assert.match(reader('<nav><p>Everything is in the menu here</p></nav>', from).text, /Everything/);
});
test('a page made to be slow does not hold up the computer', () => {
  for (const bit of ['<a ', '<a "', '<title>', '<!--', '<', '<div>', '<a href="https://a.b/">x']) { const t = performance.now(); reader(bit.repeat(100_000), from); assert.ok(performance.now() - t < 2000, `${bit}: ${performance.now() - t} ms`); }
});
test('an address said or typed is a place to go to; a question is not', () => {
  assert.equal(goesTo('bbc dot com'), 'https://bbc.com/'); assert.equal(goesTo('http://news.ycombinator.com/item?id=1'), 'https://news.ycombinator.com/item?id=1');
  for (const x of ['field museum opening hours', 'what is 3.5 plus 2', 'localhost', 'localhost:3458', '192.168.1.1', 'http://127.0.0.1/', 'file:///c:/x']) assert.equal(goesTo(x), '', x);
});
const answer = (o) => new Response(JSON.stringify(o));
test('the search asks two places, and one of them is enough', async () => {
  const wiki = { query: { search: [{ title: 'Field Museum', snippet: 'A <span>museum</span> &amp; more' }] } }, mw = [{ url: 'http://fieldmuseum.org/x', title: [{ value: 'Field ' }, { value: 'Hours' }], extract: [{ value: 'Open 9 to 5' }] }, { url: 'javascript:1', title: [], extract: [] }];
  const both = await createWeb({ ask: async (u) => answer(/mwmbl/.test(u) ? mw : wiki) }).find('field museum');
  assert.deepEqual(both.map((x) => [x.title, x.site, x.words]), [['Field Museum', 'en.wikipedia.org', 'A museum & more'], ['Field Hours', 'fieldmuseum.org', 'Open 9 to 5']]);
  assert.equal((await createWeb({ ask: async (u) => { if (/mwmbl/.test(u)) throw new Error('x'); return answer(wiki); } }).find('a')).length, 1);
  await assert.rejects(createWeb({ ask: async () => { throw new Error('x'); } }).find('a'), /did not answer/);
});
test('Wikipedia is read by the phone, any other site by a computer', async () => {
  const asked = [], w = createWeb({ ask: async (u) => { asked.push(new URL(u).hostname); return answer({ query: { pages: { 1: { title: 'Chicago', extract: 'A city.\n\n== History ==\nOld.' } } } }); }, page: async (u) => { asked.push(`computer ${new URL(u).hostname}`); return { title: 't', text: 'x', links: [], url: u }; } });
  assert.match((await w.open('https://en.wikipedia.org/wiki/Chicago')).text, /A city\.\n\nHistory\nOld\./); await w.open('https://bbc.com/news'); assert.deepEqual(asked, ['en.wikipedia.org', 'computer bbc.com']);
});

const boot = () => start({ devices: [{ id: 'hp', name: 'HP', kind: 'pc', url: 'https://hp' }], prompts: [] }), say = (s, text) => update(s, { type: 'send', agent: 'web', device: 'hp', text, now: 1e4 });
const later = () => (clock += 1e4), tapOn = (s, label) => update(s, { type: 'tap', index: view(s).items.findIndex((i) => i.label === label), now: later() });
let clock = 1e6;
test('search, pick, read, follow a link, and back again', () => {
  let r = say(boot(), 'Field Museum'); assert.deepEqual(r.effect, { do: 'webfind', text: 'Field Museum' }); assert.equal(view(r.state).body, 'Looking...');
  let s = update(r.state, { type: 'webfound', text: 'an older search', list: [] }).state; assert.equal(view(s).body, 'Looking...', 'a late answer to another search is not shown');
  s = update(s, { type: 'webfound', text: 'Field Museum', list: [{ title: 'Field Museum', url: 'https://a.org/1', site: 'a.org', words: 'Old bones' }] }).state; assert.equal(view(s).items[0].label, 'Field Museum');
  r = tapOn(s, 'Field Museum'); assert.deepEqual(r.effect, { do: 'webopen', url: 'https://a.org/1' }); assert.match(view(r.state).body, /Opening/);
  s = update(r.state, { type: 'webread', page: { url: 'https://a.org/1', title: 'Bones', text: 'Many words. '.repeat(200), links: [{ label: 'Next', url: 'https://b.org/2' }] } }).state;
  assert.match(view(s).right, /^1\/\d/); s = update(s, { type: 'swipe', by: 1, now: later() }).state; assert.match(view(s).right, /^2\//);
  s = update(s, { type: 'tap', now: later() }).state; assert.ok(view(s).items.some((i) => i.label === 'Links')); r = tapOn(tapOn(s, 'Links').state, 'Next'); assert.deepEqual(r.effect, { do: 'webopen', url: 'https://b.org/2' });
  s = update(r.state, { type: 'webread', page: { url: 'https://b.org/2', why: 'b.org does not let Tor in.' } }).state; assert.match(view(s).body, /does not let Tor in/);
  r = update(s, { type: 'back', now: later() }); assert.equal(r.effect, null); assert.match(view(r.state).right, /^2\//, 'the page before is still there, at the same place');
  r = update(update(r.state, { type: 'back', now: later() }).state, { type: 'back', now: later() }); assert.ok(view(r.state).items.some((i) => i.label === 'Last results'));
});
test('a page that did not come is asked for again when you pick it again', () => {
  let s = say(boot(), 'a.org').state; s = update(s, { type: 'webread', page: { url: 'https://a.org/', why: 'No answer.' } }).state; s = update(s, { type: 'back', now: later() }).state;
  assert.deepEqual(say(s, 'a.org').effect, { do: 'webopen', url: 'https://a.org/' });
});
test('spoken orders for the web', () => {
  assert.deepEqual(command('Search the web for Field Museum hours.'), { find: 'Field Museum hours' }); assert.deepEqual(command('open the browser'), { go: 'web' }); assert.deepEqual(command('open website bbc.com'), { find: 'bbc.com' });
  assert.deepEqual(command('open maps'), { go: 'maps' }); assert.equal(command('what is on the web today'), null);
});

const withAI = (s, more = {}) => ({ ...s, status: { hp: { online: true, ms: 5, can: { browse: true }, agents: [{ id: 'browse', name: 'Browse', chat: true, quick: true, ready: true, status: 'idle', asked: '', reply: '', error: '', tool: '', ...more }] } } }), hey = (s, text) => update(s, { type: 'order', text, now: later() });
const onWeb = (s) => update(s, { type: 'act', act: { do: 'go', to: { name: 'web', device: 'hp' } }, now: later() }).state;
test('AI browsing is off until you turn it on, and is remembered', () => {
  const s = onWeb(withAI(boot())); assert.equal(s.browse, false); assert.equal(view(s).items.some((i) => i.label === 'Browse for me'), false);
  const r = tapOn(s, 'AI browsing: off'); assert.deepEqual(r.effect, { do: 'save', browse: true }); assert.equal(view(r.state).items[0].label, 'Browse for me'); assert.equal(start({ devices: [], prompts: [], browse: true }).browse, true);
  assert.deepEqual(hey(withAI(boot()), 'browse for the Field Museum hours').effect, { do: 'webfind', text: 'the Field Museum hours' }, 'off: the plain search, without any AI');
});
test('turned on, "Hey Alt, browse for ..." goes to the AI; an address is just opened; without a computer it searches', () => {
  const s = { ...withAI(boot()), browse: true };
  for (const [said, text] of [['browse for the Field Museum hours', 'the Field Museum hours'], ['Search the web for train strikes.', 'train strikes'], ['look up who won the game', 'who won the game']]) { const r = hey(s, said); assert.deepEqual(r.effect, { do: 'send', device: 'hp', agent: 'browse', text }); assert.equal(view(r.state).title, 'Browse'); assert.deepEqual(r.state.stack.map((x) => x.name), ['home', 'chat']); }
  assert.deepEqual(hey(s, 'open website bbc.com').effect, { do: 'webopen', url: 'https://bbc.com/' });
  assert.match(hey({ ...withAI(boot(), { status: 'busy' }), browse: true }, 'browse for cats').state.note, /still reading/);
  const none = hey({ ...boot(), browse: true }, 'browse for cats'); assert.deepEqual(none.effect, { do: 'webfind', text: 'cats' }); assert.match(none.state.note, /only searching/);
  assert.notEqual(hey(withAI(boot()), 'look up cats').effect?.do, 'webfind', '"look up" stays a question while it is off');
});
test('from the answer, the page it used opens in the reader, and back leads to the answer', () => {
  let s = { ...withAI(boot()), browse: true }; s = hey(s, 'browse for cats').state; s = withAI(s, { status: 'done', asked: 'cats', reply: 'They purr.\n\nFrom: https://www.cats.org/a?b=1' });
  s = update(s, { type: 'swipe', by: 1, now: later() }).state; const r = tapOn(s, 'Open the page'); assert.deepEqual(r.effect, { do: 'webopen', url: 'https://www.cats.org/a?b=1' }); assert.deepEqual(r.state.stack.map((x) => x.name), ['home', 'chat', 'webpage']);
  assert.equal(view(update(r.state, { type: 'back', now: later() }).state).title, 'Browse');
  s = withAI(s, { status: 'done', asked: 'cats', reply: 'They purr.\n\nFrom: general knowledge' }); assert.equal(view(s).items.some((i) => i.label === 'Open the page'), false);
});
test('from an answer of Ask, its list or "look it up" reads the pages for the same question; not on Home, and only when it is on', () => {
  const base = withAI(boot()), a = { id: 'ask', name: 'Ask', chat: true, quick: true, ready: true, status: 'done', asked: 'When does the museum open?', reply: 'At nine, I think.', error: '', tool: '' }, hp = base.status.hp;
  const at = (browse) => ({ ...base, browse, status: { hp: { ...hp, can: { ask: true, browse: true }, agents: [a, ...hp.agents] } }, stack: [{ name: 'home', key: 'Ask' }, { name: 'chat', device: 'hp', agent: 'ask', page: 0 }] });
  const list = (s) => update(s, { type: 'swipe', by: 1, now: later() }).state, sent = { do: 'send', device: 'hp', agent: 'browse', text: 'When does the museum open?' };
  let r = tapOn(list(at(true)), 'Browse for it'); assert.deepEqual(r.effect, sent); assert.equal(view(r.state).title, 'Browse');
  for (const said of ['look it up', 'Look that up.', 'browse for it', 'search the web for this']) assert.deepEqual(hey(at(true), said).effect, sent, said);
  assert.equal(view(list(at(false))).items.some((i) => i.label === 'Browse for it'), false); assert.notEqual(hey(at(false), 'look it up').effect?.agent, 'browse');
  assert.match(hey({ ...base, browse: true }, 'look it up').state.note, /Say what/); assert.equal(view({ ...base, browse: true }).items.some((i) => i.label === 'Web'), false);
  assert.equal(view(hey(base, 'open web').state).title, 'Web');
});
test('a real page: a swipe asks for the next part, quick swipes add up, links open and buttons are pressed, and leaving forgets it', () => {
  const url = 'https://m.example/visit', base = boot(), s0 = { ...base, status: { hp: { ...base.status.hp, online: true, agents: [], can: { ...base.status.hp?.can, look: true } } }, stack: [{ name: 'home' }, { name: 'web', device: 'hp' }, { name: 'webpage', url, page: 0 }] };
  const look = (o) => ({ n: 1, title: 'Visit', url, y: 0, end: false, part: 3, things: [{ label: 'Tickets', url: 'https://m.example/tickets' }, { label: 'Close alert', url: '' }], ...o }), come = (s, o, at = url) => update(s, { type: 'looked', at, look: look(o), now: later() }).state, swipe = (s, by) => update(s, { type: 'swipe', by, now: later() });
  let s = come(s0); assert.deepEqual(view(s).drawing, { look: 1 }); assert.equal(view(s).right, '3%'); assert.equal(swipe(s, -1).effect, null);
  let r = swipe(s, 1); assert.deepEqual(r.effect, { do: 'look', url, y: 206 }); r = swipe(r.state, 1); assert.deepEqual(r.effect, { do: 'look', url, y: 412 }); s = come(r.state, { n: 2, y: 412, end: true }); assert.equal(swipe(s, 1).effect, null); assert.match(swipe(s, 1).state.note, /end/); assert.equal(swipe(s, -1).effect.y, 206);
  const list = update(s, { type: 'tap', now: later() }).state; assert.deepEqual(view(list).items.map((i) => i.label).slice(0, 5), ['Go on reading', 'Tickets', 'Close alert', 'To the top', 'Only the words']);
  assert.deepEqual(tapOn(list, 'Close alert').effect, { do: 'look', url, y: 412, press: 1 }); assert.deepEqual(tapOn(list, 'To the top').effect, { do: 'look', url, y: 0 }); r = tapOn(list, 'Tickets'); assert.deepEqual(r.effect, { do: 'webopen', url: 'https://m.example/tickets' });
  assert.equal(view(come(r.state)).drawing, undefined, 'a late picture of the page before is not shown'); const back = update(come(r.state, { n: 3 }, 'https://m.example/tickets'), { type: 'back', now: later() }); assert.deepEqual(back.effect, { do: 'webopen', url, y: 412 });
  r = tapOn(list, 'Only the words'); assert.deepEqual(r.effect, { do: 'webopen', url, plain: true, keep: { plain: true } }); assert.equal(start({ devices: base.devices, prompts: [], plain: true }).plain, true, 'remembered'); assert.equal(view(come(r.state)).drawing, undefined);
});
