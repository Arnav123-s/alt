// One missed look is not "off": on the way a phone loses a moment now and then, and a full computer can be late once.
// Until it has missed three in a row, what was known last stays on the lens.
export function createSteady(misses = 3) {
  const missed = {};
  return (id, value, was) => {
    if (value.online) { missed[id] = 0; return value; }
    missed[id] = (missed[id] ?? 0) + 1;
    return was?.online && missed[id] < misses ? { ...was, took: Infinity } : value; // took: this look, for noticing a bad line
  };
}
// How fast each computer answers from where you are now: the best of its last eight answers, so one slow moment changes nothing.
export function createSpeed() { const times = {}; return (id, ms) => { times[id] = [...(times[id] ?? []).slice(-7), Math.round(ms)]; return Math.min(...times[id]); }; }
// Where to go on when the phone starts the page again: only a chat with Ask, and only for half an hour.
export const KEEP_MS = 30 * 60_000;
export function placeNow(stack, now) { const at = stack.findLast((x) => x.name === 'chat'); return at && ['ask', 'browse'].includes(at.agent) ? { device: at.device, agent: at.agent, since: now } : null; }
export const placeAgain = (kept, devices, now) => (kept && now - kept.since < KEEP_MS && ['ask', 'browse'].includes(kept.agent) && devices.some((d) => d.id === kept.device) ? [{ name: 'home', key: 'Ask' }, { name: 'chat', device: kept.device, agent: kept.agent, page: 0 }] : null);
// A talk that is on, but this phone sends it no sound and nobody else does: it has to be picked up again.
export const deaf = (s) => s.devices.find((d) => { const l = s.data[`live:${d.id}`]?.live; return !!s.status[d.id]?.online && !!l?.on && !l.demo && !l.paused && !l.hearing; });
