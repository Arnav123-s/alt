// Web on the glasses: say what to find, pick a page, read it as words. Screens and rules, and the two free places that are searched.
// Nothing you looked up or read is kept: it is gone when the app closes.
import { address, reader } from './reader.mjs';
export const WEB = ['web', 'webfound', 'webpage', 'webdo', 'weblinks'], WEB_HOSTS = ['https://api.mwmbl.org', 'https://en.wikipedia.org'];
const WIKI = 'https://en.wikipedia.org', go = (name, more) => ({ do: 'go', to: { name, ...more } }), host = (u) => new URL(u).hostname.replace(/^www\./, '');
// "bbc dot com" or "bbc.com/news" is a place to go to; everything else is something to look for.
export function goesTo(text) { const t = text.trim().toLowerCase().replace(/ dot /g, '.').replace(/ slash /g, '/').replace(/^(?:https?:\/\/)?/, '').replace(/[.?!]$/, ''); return /^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}(?:\/\S*)?$/.test(t) ? address(`https://${t}`) : ''; }
const wiki = (url) => { const u = new URL(url); return u.origin === WIKI && u.pathname.startsWith('/wiki/') ? decodeURIComponent(u.pathname.slice(6)).replaceAll('_', ' ') : ''; };

// ask(url): a Response, asked by the phone or through Tor. page(url): any other site, read by one of your computers.
export function createWeb({ ask, page }) {
  const json = async (url) => { const r = await ask(url); if (!r.ok) throw new Error('No answer'); return r.json(); };
  return {
    // Two places at once; one of them is enough. Wikipedia's best answer comes first, then the web, then the rest.
    async find(text) {
      const q = encodeURIComponent(text), words = (list) => (list ?? []).map((x) => x.value).join('').replace(/\s+/g, ' ').trim();
      const [web, know] = await Promise.allSettled([json(`https://api.mwmbl.org/api/v1/search/?s=${q}`), json(`${WIKI}/w/api.php?action=query&list=search&srlimit=4&srsearch=${q}&format=json&origin=*`)]);
      if (web.status === 'rejected' && know.status === 'rejected') throw new Error('The search did not answer. Try again.');
      const a = (know.value?.query?.search ?? []).map((x) => ({ title: x.title, url: `${WIKI}/wiki/${encodeURIComponent(x.title.replaceAll(' ', '_'))}`, words: reader(`<p>${x.snippet}`, WIKI).text })), b = (Array.isArray(web.value) ? web.value : []).map((x) => ({ title: words(x.title) || x.url, url: address(x.url), words: words(x.extract) }));
      const seen = new Set(); return [...a.slice(0, 1), ...b.slice(0, 12), ...a.slice(1)].filter((x) => x.url && !seen.has(x.url) && seen.add(x.url)).map((x) => ({ ...x, site: host(x.url) }));
    },
    async open(url) {
      const title = wiki(url); if (!title) return page(url);
      const p = Object.values((await json(`${WIKI}/w/api.php?action=query&prop=extracts&explaintext=1&redirects=1&titles=${encodeURIComponent(title)}&format=json&origin=*`)).query?.pages ?? {})[0];
      if (!p?.extract) throw new Error('There is no such page.');
      return { title: p.title, url, text: p.extract.replace(/\n+/g, '\n').replace(/^=+ *(.*?) *=+$/gm, '\n$1').slice(0, 60_000), links: [] };
    },
  };
}

// The AI that browses for you, on a computer that is on. Only used when you turned it on.
export const browser = (s, best) => { const d = best(s, 'browse'), a = s.status[d?.id]?.online && s.status[d.id].agents.find((x) => x.id === 'browse'); return a?.ready ? { device: d.id, agent: a } : null; };
export const source = (reply) => address(/^From: (https?:\/\/\S+)/m.exec(reply ?? '')?.[1] ?? '');
export function webPage(s, at, base, ears, best) {
  const pass = s.devices.some((d) => s.status[d.id]?.online && s.status[d.id].can?.private), open = s.stack.findLast((x) => x.name === 'webpage');
  if (at.name === 'web') {
    const ai = browser(s, best);
    if (s.talk) return { ...base, title: 'Web', body: '', chat: { asked: '', said: s.talk.text || ' ', bar: { starting: 'Starting microphone...', listening: s.talk.hold ? 'Say it. Lift your finger when done' : 'Say it, then tap', checking: 'One moment...' }[s.talk.phase] ?? '' } };
    return { ...base, title: s.priv ? (s.bare || !pass ? 'Web   not private now' : 'Web   private') : 'Web', items: [
      ...(s.browse ? [{ label: 'Browse for me', act: ai ? go('chat', { device: ai.device, agent: 'browse', page: 0 }) : go('info', { title: 'Browse for me', text: 'This needs a computer that is on, with Hermes and Tor. Searching by yourself works without it.' }), tell: ai ? { about: ai.agent.status === 'busy' ? 'It is reading' : 'The AI reads and answers', body: ai.agent.status === 'idle' ? `Ask it anything.${s.hey ? ` Or say "Hey ${s.name}, browse for ..."` : ''}` : ai.agent.asked } : { about: 'Needs a computer', body: 'None that can do it is on.' } }] : []),
      { label: 'Say what to find', act: { do: 'where' }, tell: ears(s, at) ? { about: 'Words, or an address', body: 'Like "Field Museum opening hours", or "bbc dot com".' } : { about: 'Needs a computer', body: 'None is on. Type it in G2 Hub on your phone instead.' } },
      ...(s.data['web:found']?.list?.length ? [{ label: 'Last results', act: go('webfound', { text: s.data['web:found'].text }), tell: { about: s.data['web:found'].text, body: 'Until you close the app.' } }] : []),
      { label: `Private: ${s.priv ? 'on' : 'off'}`, key: 'priv', act: { do: 'priv' }, tell: s.priv ? { about: s.bare || !pass ? 'Phone route: they see your phone' : 'On, through Tor', body: 'For Web and Maps.' } : { about: 'Tap to turn on', body: 'The search then does not see your phone. Other sites never do. For Web and Maps.' } },
      { label: `AI browsing: ${s.browse ? 'on' : 'off'}`, key: 'browse', act: { do: 'browse' }, tell: s.browse ? { about: 'Tap to turn off', body: 'What you ask goes to the AI, also with Private on. It uses a little of your plan.' } : { about: 'Off: no AI is used here', body: `Turn it on, and "Hey ${s.name}, browse for ..." reads the pages and answers.` } },
    ] };
  }
  if (at.name === 'webfound') {
    const found = s.data['web:found'], list = found?.text === at.text && found.list;
    if (!list) return { ...base, title: 'Web', about: at.text, body: (found?.text === at.text && found.why) || 'Looking...' };
    return { ...base, title: 'Web', about: list.length ? '' : at.text, body: list.length ? '' : 'Nothing found. Double tap and try other words.', items: list.map((x) => ({ label: x.title, key: x.url, act: { do: 'webopen', url: x.url }, tell: { about: x.site, body: `${x.title.length > 18 ? `${x.title}\n` : ''}${x.words}`.slice(0, 260) } })) };
  }
  const shown = open && kept(s, open.url);
  if (at.name === 'webpage') {
    if (!shown || shown.why) return { ...base, title: host(at.url), body: shown?.why ?? 'Opening the page...', count: 1 };
    const all = shown.pages, i = Math.min(at.page, all.length - 1);
    return { ...base, title: shown.title.slice(0, 40), right: all.length > 1 ? `${i + 1}/${all.length}` : '', about: host(at.url), body: all[i].replace(/^\n+/, ''), count: all.length };
  }
  if (at.name === 'webdo') return { ...base, title: 'Web', items: [
    { label: 'Go on reading', act: { do: 'return' }, tell: { about: shown?.title ?? '', body: open ? host(open.url) : '' } },
    ...(shown?.links?.length ? [{ label: 'Links', act: go('weblinks'), tell: { about: `${shown.links.length} on this page`, body: 'Pick one to open it.' } }] : []),
    ...(open?.page > 0 ? [{ label: 'To the top', act: { do: 'webtop' }, tell: { about: 'The first page', body: '' } }] : []),
    { label: 'Find something else', act: { do: 'webnew' }, tell: { about: 'A new search', body: '' } }] };
  return { ...base, title: 'Links', items: (shown?.links ?? []).map((l) => ({ label: l.label, key: l.url, act: { do: 'webopen', url: l.url }, tell: { about: host(l.url), body: l.label.length > 18 ? l.label : '' } })) };
}
const HOME = { name: 'home', key: 'Options' }, MOST = 12, KEEP = 5;
const kept = (s, url) => s.data['web:pages']?.find((p) => p.url === url);
export function webUpdate(s, e, { at, moved, split }) {
  const quietly = (data) => ({ state: { ...s, data: { ...s.data, ...data } }, effect: null });
  if (e.type === 'webfound') return s.stack.some((x) => x.name === 'webfound' && x.text === e.text) ? quietly({ 'web:found': { text: e.text, list: e.list, why: e.why } }) : quietly({});
  // A page is cut into screens once, when it comes. The last few stay, for going back.
  if (e.type === 'webread') { const p = e.page; return quietly({ 'web:pages': [{ url: p.url, title: p.title, links: p.links, why: p.why, pages: p.why ? null : split(p.text || 'There are no words on this page.') }, ...(s.data['web:pages'] ?? []).filter((x) => x.url !== p.url)].slice(0, KEEP) }); }
  // Back to a page that is no longer here, or that did not come: it is read again.
  const before = s.stack.at(-2);
  if (e.type === 'back' && at.name === 'webpage' && before?.name === 'webpage' && !kept(s, before.url)?.pages) return { ...moved({ stack: s.stack.slice(0, -1) }), effect: { do: 'webopen', url: before.url } };
  if (e.type === 'send' && e.agent === 'web') { const url = goesTo(e.text); return url ? webAct(s, { do: 'webopen', url }, { moved }) : { ...moved({ talk: null, data: { ...s.data, 'web:found': undefined }, stack: [HOME, { name: 'web', device: e.device }, { name: 'webfound', text: e.text }] }), effect: { do: 'webfind', text: e.text } }; }
  if (e.type === 'tap' && at.name === 'webpage') return moved({ stack: [...s.stack, { name: 'webdo' }] });
  return null;
}
export function webAct(s, a, { moved }) {
  // A page opened from a page: going back shows the one before, and reads it again.
  if (a.do === 'browse') return { ...moved({ browse: !s.browse }), effect: { do: 'save', browse: !s.browse } };
  if (a.do === 'webopen') { const stack = s.stack.filter((x) => !['webdo', 'weblinks', 'askdo'].includes(x.name)); return { ...moved({ talk: null, data: { ...s.data, 'web:pages': s.data['web:pages']?.filter((p) => p.url !== a.url || p.pages) }, stack: [...(stack.some((x) => x.name === 'web' || x.agent === 'browse') ? stack.length > MOST ? [...stack.slice(0, 3), ...stack.slice(4)] : stack : [HOME, { name: 'web' }]), { name: 'webpage', url: a.url, page: 0 }] }), effect: kept(s, a.url)?.pages ? null : { do: 'webopen', url: a.url } }; }
  if (a.do === 'webtop') return moved({ stack: s.stack.slice(0, -1).map((x, i, all) => (i === all.length - 1 ? { ...x, page: 0 } : x)) });
  if (a.do === 'webnew') return moved({ stack: [HOME, { name: 'web', device: s.stack.find((x) => x.name === 'web')?.device }] });
  return null;
}
