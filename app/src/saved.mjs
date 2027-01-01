// The places you named: Homes (as many as you like) and Places. Each is one row on the Maps page, however many you save.
// A place you only went to is not kept. Private Maps hides every place that has a name.
import { apart } from './nav.mjs';

export const PAGES = ['saved', 'placedo', 'label'];
const HOMES = ['Second home', 'Parents', 'Family', 'Partner', 'Friend', 'Dorm'], OTHERS = ['Work', 'School', 'Library', 'Gym', 'Family', 'Friend', 'Shop', 'Station'];
const metres = (a, b) => apart([a.lat, a.lon], [b.lat, b.lon]), same = (a, b) => a.lat === b.lat && a.lon === b.lon;
export const isHome = (p) => p.home === true || p.tag === 'Home';
export const named = (list) => (Array.isArray(list) ? list : []).filter((p) => p?.tag && Number.isFinite(p.lat) && Number.isFinite(p.lon));
// "Mom's house." and "mom" are the same name when you say it.
const key = (t) => { const w = String(t).toLowerCase().replace(/[\u2019'`]s\b/g, '').replace(/[^\p{L}\p{N} ]/gu, '').replace(/\s+/g, ' ').trim().replace(/^(?:the|my) /, ''); return w.replace(/ (?:house|place|home)$/, '') || w; };
export const called = (places, said) => places.find((p) => p.tag.toLowerCase() === said) ?? places.find((p) => key(p.tag) === key(said));
// "Mom's house", "second home": belongs under Homes. "Home Depot" does not.
export const homely = (t) => /(?:\bhome(?: \d)?|'s (?:house|place)|\bmy (?:house|place))$/i.test(String(t).replace(/\u2019/g, "'"));
export const label = (t) => { const w = String(t ?? '').replace(/\s+/g, ' ').replace(/[\s.,!?;:]+$/, '').trim().slice(0, 24).trim(); return w && w[0].toUpperCase() + w.slice(1); };

// Saves or renames. The same name close by is the same place moved a little; far away it becomes "Friend 2", so nothing is lost.
export function keep(places, spot, tag, home) {
  const at = places.findIndex((p) => same(p, spot)), old = places[at], others = places.filter((_, i) => i !== at), taken = (t) => others.find((p) => p.tag.toLowerCase() === t.toLowerCase());
  const moved = taken(tag), again = moved && metres(moved, spot) < 150 ? moved : null; let name = tag;
  if (!again) for (let i = 2; taken(name); i++) name = `${tag} ${i}`;
  // Close to the old spot: the same corner. A new one each time would give the real place away.
  const from = old ?? again, { name: real, area = '', lat, lon } = spot;
  const now = { name: real || name, area, lat, lon, tag: name, ...((home ?? (from && isHome(from))) && { home: true }), ...(from?.corner && { corner: from.corner, zone: from.zone }) };
  const first = from ? places.indexOf(from) : -1, rest = places.filter((p) => p !== old && p !== again);
  return first < 0 ? [...rest, now] : rest.toSpliced(Math.min(first, rest.length), 0, now);
}

const go = (name, more) => ({ do: 'go', to: { name, ...more } }), group = (s, home) => s.places.filter((p) => isHome(p) === !!home);
export function savedRows(s, device) {
  return [true, false].map((home) => { const list = group(s, home); return { label: home ? 'Homes' : 'Places', key: home ? 'homes' : 'kept', act: go('saved', { device, home }), tell: list.length ? { about: `${list.length} saved`, body: list.slice(0, 4).map((p) => p.tag).join('\n') } : { about: 'None saved yet', body: home ? 'At home, open this and tap Home is here.' : 'Work, school, gym... under a name you choose.' } }; });
}
// place: how a place looks as a row that starts the way there. canSay: a computer is on to hear a name.
export function savedPage(s, at, base, { place, canSay }) {
  const { device, home } = at, p = at.spot && s.places.find((x) => same(x, at.spot));
  if (at.name === 'saved') {
    const list = group(s, home), title = home ? 'Homes' : 'Places';
    if (at.edit) return { ...base, title, about: 'Which one?', body: list.length ? '' : 'Nothing is saved here.', items: list.map((x) => ({ ...place(x), act: go('placedo', { device, home, spot: { lat: x.lat, lon: x.lon } }) })) };
    return { ...base, title, about: list.length ? 'Tap to go there' : 'None saved yet', items: [...list.map(place),
      { label: home ? 'Home is here' : 'Save this spot', key: 'spot', act: { do: 'spot', device, home: !!home }, tell: { about: home ? 'Tap when you are there' : 'Where you are now', body: list.length || !home ? 'Then you give it a name.' : 'Saves this spot as Home, without searching for the address.' } },
      ...(list.length ? [{ label: 'Rename or remove', key: 'edit', act: { do: 'edit' }, tell: { about: 'Pick one first', body: '' } }] : [])] };
  }
  if (at.name === 'placedo') return !p ? { ...base, title: 'Places', body: 'It is gone. Double tap to go back.' } : { ...base, title: p.tag, items: [
    { label: 'Rename', act: { do: 'rename' }, tell: { about: `Now: ${p.tag}`, body: 'Pick a name or say one.' } },
    { label: 'Remove', act: { do: 'unsave', spot: at.spot }, tell: { about: p.tag, body: 'Forgets this place.' } }] };
  if (s.talk) return { ...base, title: 'Which name?', body: '', chat: { asked: '', said: s.talk.text || ' ', bar: { starting: 'Starting microphone...', listening: s.talk.hold ? 'Say a name. Lift your finger when done' : 'Say a name, then tap', checking: 'One moment...' }[s.talk.phase] ?? '' } };
  const tag = (t, h = home) => ({ label: t, act: { do: 'tag', tag: t, home: !!h, spot: at.spot }, tell: { about: 'Saves it under this name', body: at.spot.name && at.spot.name !== t ? at.spot.name : '' } }), free = !group(s, true).length;
  return { ...base, title: 'Which name?', about: 'Pick one, or say your own', items: [
    ...(p ? [] : home ? (free ? [tag('Home')] : []) : [free ? tag('Home', true) : { label: 'Another home', act: go('label', { device, home: true, spot: at.spot }), tell: { about: 'Goes under Homes', body: '' } }]),
    ...(home ? HOMES : OTHERS).map((t) => tag(t)),
    { label: s.devices.some((x) => x.url) ? 'Say a name' : 'Type a name', key: 'say', act: { do: 'where' }, tell: canSay ? { about: 'Your own words', body: 'Like: Mom, or Room 214.' } : s.devices.some((x) => x.url) ? { about: 'Needs a computer', body: 'None is on. Type the name in G2 Hub on your phone instead.' } : { about: 'Your own words', body: 'In G2 Hub on your phone. Leave this page open.' } }] };
}
// Null: not about saved places.
export function savedDo(s, e, { at, moved }) {
  const root = [{ name: 'home', key: 'Maps' }];
  const store = (places, note) => { const i = s.stack.findLastIndex((x) => ['map', 'maps', 'saved'].includes(x.name)); return { ...moved({ talk: null, places, note, stack: i < 0 ? root : s.stack.slice(0, i + 1).map((x) => (x.edit ? { ...x, edit: false } : x)) }), effect: { do: 'save', places } }; };
  const saveAs = (spot, tag, home) => { const old = s.places.find((p) => same(p, spot)), places = keep(s.places, spot.name || !old ? spot : { ...old, ...spot }, tag, home); return store(places, `Saved as ${places.find((p) => same(p, spot)).tag}`); };
  if (e.do === 'tag') return saveAs(e.spot, e.tag, e.home);
  // On the same step, so going back is never more than three double taps.
  if (e.do === 'edit') return moved({ stack: [...s.stack.slice(0, -1), { ...at, edit: true, pick: 0 }] });
  if (e.do === 'rename') return moved({ stack: [...s.stack.slice(0, -1), { name: 'label', device: at.device, home: at.home, spot: at.spot }] });
  if (e.do === 'unsave') return store(s.places.filter((p) => !same(p, e.spot)), 'Removed');
  if (e.do === 'spot') return { ...moved({ note: 'Finding where you are...' }), effect: { do: 'spot', home: e.home, tag: e.tag } };
  if (e.type === 'send' && e.agent === 'label') { const tag = label(e.text); return at.name !== 'label' ? { state: { ...s, talk: null }, effect: null } : tag ? saveAs(at.spot, tag, at.home || homely(tag)) : moved({ talk: null, note: 'No name heard. Try again' }); }
  // Where you are now, to be saved. A first home needs no question; anything else gets a name.
  if (e.type === 'spot') {
    const spot = { name: '', lat: e.here.lat, lon: e.here.lon }, home = s.places.find((p) => p.tag === 'Home');
    if (e.tag) return saveAs(spot, e.tag, e.home);
    if (e.home && (!group(s, true).length || (home && metres(home, spot) < 150))) return saveAs(spot, 'Home', true);
    // The phone may need seconds to find you. If you went on meanwhile, or tapped twice, no page opens over what you look at now.
    return at.name === 'saved' ? moved({ stack: [...s.stack, { name: 'label', device: at.device, home: !!e.home, spot }] }) : { state: { ...s, note: '' }, effect: null };
  }
  return null;
}
