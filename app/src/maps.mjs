// Maps on the glasses: say a place, pick it, follow it. Screens and rules only; the drawing of the street map
// is in minimap.mjs, and places and routes come from mapsource.mjs.
import { placeWords } from './address.mjs';
import { apart, cameraAhead, distance, exitOf, follow, lasting, legRoute, limitAt, lost, prepare, soonM, speed } from './nav.mjs';
import { isHome, PAGES, savedDo, savedPage, savedRows } from './saved.mjs';

export const WAYS = ['walk', 'bike', 'drive', 'transit'], AVOID = ['nothing', 'tolls', 'highways'], SIDES = ['both sides', 'left', 'right'], WORDS = ['all', 'short', 'none'], CARS = ['streets', 'arrow'];
// In a car a still arrow (sign.mjs) stands in for the gliding streets, unless you want those. How many words go with it is up to you;
// until you choose, few with the arrow and all with the streets. On a train the words are the whole message.
export const arrows = (s) => s.nav?.by === 'drive' && !s.nav.trip && s.carView === 'arrow';
export const wordsOf = (s) => (s.nav?.trip ? 'all' : s.mapWords || (s.nav?.by === 'drive' ? 'short' : 'all'));
const ARROWS = { left: '\u2190', right: '\u2192', 'slight-left': '\u2196', 'slight-right': '\u2197', back: '\u2193', there: '\u25cf', straight: '\u2191', round: '\u2191' };
const KINDS = ['Coffee', 'Food', 'Fast food', 'Groceries', 'Pharmacy', 'Toilets', 'Gas station', 'Charging', 'Parking', 'Cash machine', 'Hospital'];
export const ZOOMS = [0.5, 0.9, 1.8, 3.6, 8], AGAIN_MS = 15_000, LIST_MS = 15_000;
// The pretend trips: landmarks only, never a real position of yours.
const PRETEND = { walk: { from: { lat: 52.5163, lon: 13.3777 }, to: { name: 'Reichstag', lat: 52.5178401, lon: 13.3729562 }, city: 'Berlin' }, drive: { from: { lat: 41.8786, lon: -87.6394 }, to: { name: 'Field Museum', lat: 41.8663, lon: -87.6170 }, city: 'Chicago' } };
const firstZoom = { walk: 1, bike: 1, drive: 2, ride: 3 }, HOW = { walk: 'Walking', bike: 'By bike', drive: 'Driving', transit: 'Train and bus' };
const go = (name, more) => ({ do: 'go', to: { name, ...more } });
const clock = (ms) => { const t = new Date(ms); return `${t.getHours()}:${String(t.getMinutes()).padStart(2, '0')}`; };
const next = (list, x) => list[(list.indexOf(x) + 1) % list.length];
const rides = (trip) => trip.legs.filter((l) => l.ride), lateness = (l) => (l.cancelled ? ' CANCELLED' : l.late === null ? '' : l.late > 0 ? ` +${l.late} min` : ' on time');
const named = (p) => (p.tag || p.name).slice(0, 64);

// Only speaking a place needs a computer, to turn sound into words: the one of this page, or any other that is on.
// Undefined: none can. Before the first answer nobody knows, so the usual one is tried.
export const ears = (s, at) => { const list = s.devices.filter((d) => d.url); return [at.device, ...list.map((d) => d.id)].find((id) => s.status[id]?.online && !s.status[id].voice) ?? (list.some((d) => !s.status[d.id]) ? at.device : undefined); };
const TYPE = 'No computer on: type it on the phone', SAYS = ['maps', 'web', 'label', 'notes', 'note']; // pages where you say what you want
// Private: what it is doing now, in a few words. bare: no computer could pass the question on, so the phone asked by itself.
const helps = (s) => s.devices.some((d) => s.status[d.id]?.online && s.status[d.id].can?.private), homes = (s) => s.places.filter(isHome);
const secrecy = (s) => (!s.priv ? { about: 'Tap to turn on', body: 'Map services then see neither your phone nor where Home is. A little slower.' }
  : { about: s.bare || !helps(s) ? 'Phone route: they see your phone' : 'On, through Tor', body: homes(s).some((p) => p.open) ? `${homes(s).find((p) => p.open).tag} is too far from any street to hide.` : homes(s).length ? 'Places with a name stay hidden.' : 'Home is not hidden yet: at home, open Homes and tap Home is here.' });

export function mapsPage(s, at, base) {
  const nav = s.nav, miles = s.miles, far = (p) => (s.here ? distance(apart([s.here.lat, s.here.lon], [p.lat, p.lon]), miles) : ''), device = at.device;
  const place = (p) => ({ label: named(p), key: `${p.lat},${p.lon}`, act: { do: 'route', device, to: { name: p.name, area: p.area ?? '', lat: p.lat, lon: p.lon }, by: s.by }, tell: { about: [far(p), HOW[s.by]].filter(Boolean).join('   '), body: [(p.tag || p.name.length > 18) && p.name !== p.tag ? p.name : '', p.area].filter(Boolean).join('\n') } });
  if (PAGES.includes(at.name)) return savedPage(s, at, base, { place, canSay: !!ears(s, at) });
  if (at.name === 'maps') {
    if (s.talk) return { ...base, title: 'Where to?', body: '', chat: { asked: '', said: s.talk.text || ' ', bar: { starting: 'Starting microphone...', listening: s.talk.hold ? 'Say a place. Lift your finger when done' : 'Say a place, then tap', checking: 'One moment...' }[s.talk.phase] ?? '' } };
    return { ...base, title: s.priv ? (s.bare || !helps(s) ? 'Maps   not private now' : 'Maps   private') : 'Maps', about: 'Say a place, or pick one', items: [
      ...(nav ? [{ label: 'Show the route', act: go('map', { device }), tell: { about: nav.to.name, body: 'Still guiding you.' } }, { label: 'Stop the route', act: { do: 'unroute', device }, tell: { about: nav.to.name, body: 'Ends the directions.' } }] : []),
      !s.devices.some((x) => x.url) ? { label: 'Type a place', act: { do: 'where' }, tell: { about: 'A place or an address', body: 'In G2 Hub on your phone. Leave this page open.' } } :
      { label: 'Say where', act: { do: 'where' }, tell: ears(s, at) ? { about: 'Say a place or an address', body: 'Then pick the right one.' } : { about: 'Needs a computer', body: 'None is on. Type the place in G2 Hub on your phone instead.' } },
      { label: `By: ${s.by}`, key: 'by', act: { do: 'by' }, tell: { about: 'Tap to change', body: { drive: 'Speed, limits and fixed cameras. No live traffic. Keep your eyes on the road.', transit: 'Trains, buses and trams.' }[s.by] ?? 'Walk, bike, drive or transit.' } },
      ...(s.by === 'drive' ? [{ label: `Avoid: ${s.avoid}`, key: 'avoid', act: { do: 'avoid' }, tell: { about: 'Tap to change', body: 'Nothing, tolls or highways.' } }] : []),
      { label: 'Nearby', act: go('nearby', { device }), tell: { about: 'Food, toilets, parking...', body: 'The closest ones first.' } },
      ...savedRows(s, device),
      { label: `Private: ${s.priv ? 'on' : 'off'}`, key: 'priv', act: { do: 'priv' }, tell: secrecy(s) },
      ...(nav ? [] : [{ label: `Try a pretend ${s.by === 'drive' ? 'drive' : 'walk'}`, key: 'pretend', act: { do: 'pretend', device }, tell: { about: `In ${PRETEND[s.by === 'drive' ? 'drive' : 'walk'].city}`, body: 'Shows how it looks, without moving.' } }]),
    ] };
  }
  if (at.name === 'nearby') return { ...base, title: 'Nearby', about: 'What do you need?', items: KINDS.map((kind) => ({ label: kind, act: { do: 'nearby', device, kind } })) };
  if (at.name === 'places') {
    const list = s.data[`places:${device}`];
    if (!Array.isArray(list)) return { ...base, title: 'Maps', about: at.text, body: list ?? 'Looking...' };
    return { ...base, title: 'Maps', about: list.length ? '' : at.text, body: list.length ? '' : 'Nothing found. Double tap and try another way.', items: list.map(place) };
  }
  if (at.name === 'trips') {
    const list = s.data[`trips:${device}`];
    if (!Array.isArray(list)) return { ...base, title: at.to.name, about: 'Train and bus', body: list ?? 'Looking up times...' };
    return { ...base, title: at.to.name, about: 'Train and bus', body: list.length ? '' : 'No trip found. Try walking or driving.', items: list.map((t, i) => ({ label: `${clock(t.start)} - ${clock(t.end)}`, key: `${t.start}${i}`, act: { do: 'ride', device, to: at.to, index: i }, tell: { about: `${lasting((t.end - t.start) / 1000)}   ${rides(t).map((l) => l.line || l.mode).join(' > ') || 'walk'}`, body: rides(t).slice(0, 3).map((l) => `${clock(l.start)} ${l.from}${lateness(l)}`).join('\n') } })) };
  }
  if (!nav) return { ...base, title: 'Maps', body: 'No route. Double tap: Home.' };
  // One tap on the map: the few things you can do on the way, the harmless one first.
  if (at.name === 'mapdo') return { ...base, title: nav.to.name, items: nav.done ? [{ label: 'Done', act: { do: 'unroute', device }, tell: { about: 'You are there' } }] : [
    { label: 'Go on', act: { do: 'return' }, tell: { about: 'Still guiding you', body: 'The map comes back by itself.' } }, { label: 'Stop the route', act: { do: 'unroute', device }, tell: { about: 'Ends the directions', body: nav.to.name } },
    ...(nav.route ? [{ label: 'Next turns', act: { do: 'turns' }, tell: { about: nav.trip ? 'The parts of the trip' : 'The next four', body: 'As a list.' } }] : []), ...(nav.others?.length ? [{ label: 'Another way', act: { do: 'other', device }, tell: { about: 'Same place, other roads', body: '' } }] : []),
    { label: 'Another place', act: { do: 'elsewhere', device }, tell: { about: 'Search on the way', body: 'The directions go on until you pick a new place.' } },
    { label: `Map: ${s.side}`, key: 'side', act: { do: 'side' }, tell: { about: 'Tap to change', body: 'Both sides, only left or only right.' } },
    ...(nav.trip ? [] : [{ label: `Words: ${wordsOf(s)}`, key: 'words', act: { do: 'words' }, tell: { about: 'Tap to change', body: 'All, only the distance, or none. Warnings always show.' } }]),
    ...(nav.by === 'drive' ? [{ label: `Driving: ${arrows(s) ? 'arrow' : 'map'}`, key: 'car', act: { do: 'car' }, tell: { about: 'Tap to change', body: 'A small map that moves along, or a still arrow that fills up until the turn.' } }] : [])] };
  const title = nav.to.name, f = nav.at, route = nav.route, trip = nav.trip;
  const menu = [{ label: 'Stop the route', act: { do: 'unroute', device } },
    ...(trip ? [{ label: 'Newer times', act: { do: 'route', device, to: nav.to, by: 'transit' } }] : nav.demo ? [] : [{ label: 'Find the way again', act: { do: 'route', device, to: nav.to, by: nav.by } }]),
    ...(nav.others?.length ? [{ label: 'Another way', act: { do: 'other', device } }] : []),
    ...(nav.demo ? [] : [{ label: 'Save this place', act: go('label', { device, spot: nav.to }) }])];
  if (!route) return { ...base, title, menu, body: nav.why ? `${nav.why}\n\nDouble tap to pick another place.` : 'Finding the way...' };
  if (nav.done) return { ...base, title, menu, about: 'You are there', body: 'Double tap: Home.' };
  if (trip) {
    const leg = trip.legs[nav.leg], later = trip.legs[nav.leg + 1], t = s.mapNow || s.hereAt || leg.start, until = (ms) => lasting(Math.max(0, ms - t) / 1000);
    if (at.steps) return { ...base, title, menu, about: `Arrive ${clock(trip.end)}`, body: trip.legs.slice(nav.leg, nav.leg + 5).map((l) => (l.ride ? `${clock(l.start)} ${l.line} to ${l.off}` : `Walk ${lasting(l.seconds)}`)).join('\n') };
    const foot = `Arrive ${clock(trip.end)}   ${until(trip.end)}   part ${nav.leg + 1}/${trip.legs.length}`;
    if (leg.ride) {
      const on = t >= leg.start, map = on ? { when: `Get off in ${until(leg.end)} (${clock(leg.end)})`, step: leg.off, then: `${leg.line}, ${leg.stops} stop${leg.stops > 1 ? 's' : ''}` } : { when: `Leaves in ${until(leg.start)} (${clock(leg.start)})${lateness(leg)}`, step: `${leg.line}${leg.to ? ` to ${leg.to}` : ''}`, then: [leg.track && `Track ${leg.track}`, leg.from].filter(Boolean).join(', ') };
      return { ...base, title, menu, map: { ...map, foot } };
    }
    const step = route.steps[f?.step ?? 1];
    return { ...base, title, menu, map: { when: f && !f.misses ? `In ${distance(f.togo, miles)}` : f ? 'Off the route?' : 'Walk', step: `${ARROWS[step.turn]} ${step.say}`, then: later?.ride ? `Then ${later.line} at ${clock(later.start)}${lateness(later)}` : '', foot } };
  }
  const step = route.steps[f?.step ?? 1] ?? route.steps[0], after = route.steps[(f?.step ?? 1) + 1];
  if (at.steps) return { ...base, title, menu, about: 'Next', body: route.steps.slice(f?.step ?? 1, (f?.step ?? 1) + 4).map((x) => `${ARROWS[x.turn]} ${x.say}`).join('\n') };
  const foot = (f ? `${lasting(f.seconds)}   ${distance(f.left, miles)}   ${clock(s.hereAt + f.seconds * 1000)}` : `${lasting(route.seconds)}   ${distance(route.metres, miles)}`) + (s.priv && s.bare ? '   not private' : '');
  // How fast you go, the limit where the map knows it, and a fixed camera that is coming up.
  const fast = f && nav.by !== 'walk' && !s.hereOld ? speed(s.here?.speed, miles) : null, limit = f && nav.by === 'drive' ? limitAt(route, f.along, miles) : null, camera = f && nav.by === 'drive' ? cameraAhead(route, f.along) : null, unit = miles ? 'mph' : 'km/h';
  const over = fast !== null && limit && fast > limit, pace = [fast === null ? '' : `${fast} ${unit}`, limit ? `limit ${limit}` : ''].filter(Boolean).join('  ');
  const arrow = arrows(s), words = wordsOf(s), near = !f || f.togo < (arrow ? soonM(s.here?.speed) : nav.by === 'drive' ? 400 : 120), soon = after && f && near ? (after.turn !== 'round' ? `Then ${ARROWS[after.turn]}` : after.exit ? `Then exit ${after.exit}` : '') : '';
  // One line, the most pressing thing only: you should be looking at the road.
  const warn = camera !== null ? `Camera ${distance(camera, miles)}${over ? `  SLOW DOWN to ${limit}` : ''}` : over ? (words === 'all' ? `${pace}  SLOW DOWN` : `SLOW DOWN to ${limit}`) : '';
  // What is wrong is always said. Of the rest only as much as you want, but a roundabout without a number is nothing without its words.
  const open = s.priv && s.bare ? 'not private' : '', wrong = !f ? 'Waiting for your position' : nav.asking ? 'Finding a new way...' : f.misses ? 'Off the route?' : s.hereOld ? `No position${words === 'all' ? '. Last known:' : ''}` : '';
  const round = step.turn === 'round', exit = exitOf(route, f?.step ?? 1), sign = arrow ? '' : round ? (exit ? `Exit ${exit}` : '') : ARROWS[step.turn], few = wrong || (arrow && round && !exit ? step.say : words === 'none' ? '' : [sign, distance(f.togo, miles)].filter(Boolean).join(' '));
  return { ...base, title, menu, map: { arrow, beside: arrow || words !== 'all', far: !near && !f.misses && !nav.asking, ...(words === 'all' ? { when: wrong || `In ${distance(f.togo, miles)}`, step: arrow ? step.say : `${ARROWS[step.turn]} ${step.say}`, then: warn || soon || pace, foot } : { when: '', step: few, then: warn || (words === 'short' ? soon : ''), foot: open }) } };
}

const onLeg = (nav, leg, here) => { const route = legRoute(nav.trip.legs[leg]); return { ...nav, leg, route, zoom: firstZoom[route.by], at: here ? follow(route, here) : null }; };
// What a tap, swipe, position or answer does. Null means: not about maps.
export function mapsUpdate(s, e, { at, moved }) {
  // The short list goes away by itself, so the map is back when you need it.
  if ((e.type === 'here' || e.type === 'nowhere') && at.name === 'mapdo' && e.now - Math.max(at.looked ?? 0, s.since) > LIST_MS) { s = { ...s, stack: s.stack.slice(0, -1), revision: s.revision + 1 }; at = s.stack.at(-1); }
  const same = { state: s, effect: null }, top = (change) => [...s.stack.slice(0, -1), { ...at, ...change }];
  if (e.type === 'here') {
    const here = e.here, now = { ...s, here, hereAt: e.now, mapNow: e.now, hereOld: false }; let nav = s.nav;
    if (!nav?.route || nav.done) return { state: now, effect: null };
    const f = follow(nav.route, here, nav.at);
    if (nav.trip) {
      // At the end of a walk, or at your stop after the train left: on to the next part.
      const leg = nav.trip.legs[nav.leg];
      if (f.there && (!leg.ride || e.now >= leg.start + 30_000)) return nav.leg + 1 < nav.trip.legs.length ? { state: { ...now, nav: onLeg(nav, nav.leg + 1, here) }, effect: null } : { state: { ...now, nav: { ...nav, at: f, done: true } }, effect: { do: 'arrived' } };
      return { state: { ...now, nav: { ...nav, at: f } }, effect: null };
    }
    if (f.there) return { state: { ...now, nav: { ...nav, at: f, done: true } }, effect: { do: 'arrived' } };
    if (lost(f) && !nav.asking && !nav.demo && e.now - (nav.asked ?? 0) > AGAIN_MS) return { state: { ...now, nav: { ...nav, at: f, asking: true, asked: e.now } }, effect: { do: 'way', device: nav.device, to: nav.to, by: nav.by, n: nav.n, avoid: s.avoid, again: true } };
    nav = { ...nav, at: f };
    return { state: { ...now, nav }, effect: null };
  }
  // The phone started the app again on the way: carry on to the same place.
  if (e.type === 'guide') {
    const { to, by, device, trip, leg = 0 } = e.nav, n = (s.navs ?? 0) + 1, stack = [{ name: 'home', key: 'Maps' }, { name: 'maps', device }, { name: 'map', device }];
    if (trip) return { state: { ...s, navs: n, stack, mapNow: e.now, nav: onLeg({ n, device, to, by, trip }, Math.min(leg, trip.legs.length - 1), null) }, effect: { do: 'watch' } };
    return { state: { ...s, navs: n, stack, nav: { n, device, to, by, zoom: firstZoom[by], route: null, at: null, asking: true, asked: e.now, why: '' } }, effect: { do: 'way', device, to, by, n, avoid: s.avoid } };
  }
  if (e.type === 'nowhere') {
    // Under the ground there is no position. Then the timetable moves the trip on.
    const nav = s.nav, leg = nav?.trip?.legs[nav.leg], on = leg?.ride && !nav.done && e.now > leg.end + 60_000 && nav.leg + 1 < nav.trip.legs.length;
    return { state: { ...s, hereOld: e.old ?? true, mapNow: e.now, nav: on ? onLeg(nav, nav.leg + 1, null) : nav }, effect: null };
  }
  // The answer to a route we asked for. An answer to an older question is thrown away.
  if (e.type === 'way') {
    if (!s.nav || s.nav.n !== e.n) return same;
    if (!e.route) return { state: { ...s, nav: { ...s.nav, asking: false, asked: e.now, why: e.why } }, effect: null };
    const { others = [], ...first } = e.route, route = prepare(first);
    return { state: { ...s, nav: { ...s.nav, route, others, asking: false, why: '', at: s.here ? follow(route, s.here) : null } }, effect: null };
  }
  if (e.type === 'bare') return { state: { ...s, bare: e.bare }, effect: null };
  if (e.type === 'said') return { state: { ...s, note: e.note, since: e.now, revision: s.revision + 1 }, effect: null };
  // The corner that stands in for Home or Work, chosen once and kept.
  if (e.type === 'corner') { const places = s.places.map((p) => (p.tag === e.place.tag && p.lat === e.place.lat && p.lon === e.place.lon ? { ...p, ...e.more } : p)); return { state: { ...s, places }, effect: { do: 'save', places } }; }
  const kept = savedDo(s, e, { at, moved }); if (kept) return kept;
  if (e.type === 'extras') return s.nav?.route?.id === e.id ? { state: { ...s, nav: { ...s.nav, route: { ...s.nav.route, limits: e.limits, cameras: e.cameras } } }, effect: null } : same;
  if (e.type === 'send' && e.agent === 'maps') return { ...moved({ talk: null, data: { ...s.data, [`places:${e.device}`]: undefined }, stack: [...(s.stack.some((x) => x.name === 'maps') ? s.stack.slice(0, s.stack.findIndex((x) => x.name === 'maps') + 1) : s.stack), { name: 'places', device: e.device, text: placeWords(e.text) || e.text }] }), effect: { do: 'places', device: e.device, text: e.text } };
  if (SAYS.includes(at.name) && ['hold', 'lift'].includes(e.type)) {
    const device = ears(s, at); if (e.type === 'hold' && !s.talk && !device) return { state: { ...s, note: TYPE, since: e.now }, effect: null };
    const to = { do: 'talk', device: s.talk ? at.device : device, agent: at.name };
    if (e.type === 'hold') return s.talk ? { state: { ...s, talk: { ...s.talk, hold: true } }, effect: null } : { state: { ...s, note: '', since: e.now, stack: top({ device }), talk: { phase: 'starting', text: '', hold: true } }, effect: { ...to, what: 'start' } };
    if (!s.talk?.hold) return same;
    if (s.talk.phase === 'starting') return { state: { ...s, talk: null, since: e.now }, effect: { ...to, what: 'cancel', say: `Keep holding until it says Say ${{ maps: 'a place', label: 'a name' }[at.name] ?? 'it'}` } };
    return s.talk.phase === 'listening' ? { state: { ...s, since: e.now, talk: { ...s.talk, phase: 'checking', send: true } }, effect: { ...to, what: 'finish' } } : same;
  }
  if (at.name === 'map' && e.type === 'swipe') {
    const nav = s.nav; if (at.steps || !nav?.route || arrows(s)) return same;
    // On a trip a swipe goes to the next or the last part; otherwise it zooms.
    if (nav.trip) { const leg = Math.max(0, Math.min(nav.trip.legs.length - 1, nav.leg + e.by)); return leg === nav.leg ? same : { state: { ...s, nav: { ...onLeg(nav, leg, s.here), done: false } }, effect: null }; }
    return { state: { ...s, nav: { ...nav, swiped: true, zoom: Math.max(0, Math.min(ZOOMS.length - 1, nav.zoom + e.by)) } }, effect: null };
  }
  if (e.type !== 'tap') return null;
  if (SAYS.includes(at.name) && s.talk) return s.talk.phase === 'listening' ? { state: { ...s, note: '', since: e.now, talk: { ...s.talk, phase: 'checking', send: true } }, effect: { do: 'talk', what: 'finish', device: at.device, agent: at.name } } : same;
  if (at.name === 'map') return !s.nav ? same : s.nav.done ? moved({ nav: null, stack: [{ name: 'home', key: 'Maps' }] }) : at.steps ? moved({ stack: top({ steps: false }) }) : moved({ stack: [...s.stack, { name: 'mapdo', device: at.device }] });
  return null;
}
export function mapsAct(s, a, e, { at, moved }) {
  const spot = s.stack.findIndex((x) => x.name === 'maps'), root = () => (spot < 0 ? [{ name: 'home', key: 'Maps' }] : s.stack.slice(0, spot + 1));
  if (a.do === 'where') { const device = ears(s, at); return !device ? moved({ note: s.devices.some((x) => x.url) ? TYPE : 'Type it in G2 Hub on your phone' }) : { ...moved({ stack: [...s.stack.slice(0, -1), { ...at, device }], talk: { phase: 'starting', text: '' } }), effect: { do: 'talk', what: 'start', device, agent: at.name } }; }
  if (a.do === 'by') { const by = next(WAYS, s.by); return { ...moved({ by }), effect: { do: 'save', by } }; }
  if (a.do === 'priv') { const priv = !s.priv; return { ...moved({ priv, bare: false }), effect: { do: 'save', priv } }; }
  const kept = savedDo(s, a, { at, moved }); if (kept) return kept;
  if (a.do === 'side') { const side = next(SIDES, s.side); return { ...moved({ side, stack: s.stack.slice(0, -1) }), effect: { do: 'save', side } }; }
  if (a.do === 'words') { const mapWords = next(WORDS, wordsOf(s)); return { ...moved({ mapWords, stack: s.stack.slice(0, -1) }), effect: { do: 'save', mapWords } }; }
  if (a.do === 'car') { const carView = arrows(s) ? 'streets' : 'arrow'; return { ...moved({ carView, stack: s.stack.slice(0, -1) }), effect: { do: 'save', carView } }; }
  if (a.do === 'avoid') { const avoid = next(AVOID, s.avoid); return { ...moved({ avoid }), effect: { do: 'save', avoid } }; }
  if (a.do === 'unroute') return { ...moved({ nav: null, stack: [{ name: 'home', key: 'Maps' }] }), effect: { do: 'arrived', stop: true } };
  if (a.do === 'turns') return moved({ stack: [...s.stack.slice(0, -2), { ...s.stack.at(-2), steps: true }] });
  if (a.do === 'elsewhere') return moved({ stack: [{ name: 'home', key: 'Maps' }, { name: 'maps', device: a.device }] });
  if (a.do === 'nearby') return { ...moved({ data: { ...s.data, [`places:${a.device}`]: undefined }, stack: [...s.stack, { name: 'places', device: a.device, text: a.kind }] }), effect: { do: 'places', device: a.device, kind: a.kind } };
  if (a.do === 'other') {
    const nav = s.nav, [first, ...rest] = nav.others, { sofar: _, total: __, ...now } = nav.route, route = prepare(first);
    return { ...moved({ ...(at.name === 'mapdo' && { stack: s.stack.slice(0, -1) }), nav: { ...nav, route, others: [...rest, now], at: s.here ? follow(route, s.here) : null } }), effect: { do: 'extras', device: nav.device } };
  }
  if (a.do === 'ride') {
    const n = (s.navs ?? 0) + 1, trip = s.data[`trips:${a.device}`]?.[a.index]; if (!trip) return { state: s, effect: null };
    return { ...moved({ navs: n, mapNow: e.now, nav: onLeg({ n, device: a.device, to: a.to, by: 'transit', trip }, 0, s.here), stack: [...root(), { name: 'map', device: a.device }] }), effect: { do: 'watch' } };
  }
  if (a.do !== 'route' && a.do !== 'pretend') return null;
  const n = (s.navs ?? 0) + 1, demo = a.do === 'pretend' && PRETEND[s.by === 'drive' ? 'drive' : 'walk'], by = demo ? (s.by === 'drive' ? 'drive' : 'walk') : a.by, to = demo ? demo.to : a.to;
  if (by === 'transit') return { ...moved({ data: { ...s.data, [`trips:${a.device}`]: undefined }, stack: [...root(), { name: 'trips', device: a.device, to }] }), effect: { do: 'trips', device: a.device, to } };
  // The way there replaces the search, so a new place starts from the Maps page again.
  return { ...moved({ navs: n, stack: [...root(), { name: 'map', device: a.device }], nav: { n, device: a.device, to, by, demo: !!demo, zoom: firstZoom[by], route: null, at: null, asking: true, asked: e.now, why: '' } }), effect: { do: 'way', device: a.device, to, by, n, demo: demo ? demo.from : false, avoid: s.avoid } };
}
