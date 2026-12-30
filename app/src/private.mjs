// Private Maps: who asks the map services. First your computers, through Tor; when none of them works, the phone itself, by
// itself. Your Home and Work are never in a question, whoever asks (place.mjs).
export const REST_MS = 30_000, FIRST_MS = 25_000, WARM_MS = 18_000, OWN_MS = 12_000, SHAKY_MS = 5000;
// The service said no to Tor, or is having trouble: another way may still work.
const refused = (status) => status === 403 || status === 429 || status >= 500;
// met(): resolves once every computer has said whether it is on; before that nobody can say that none works.
// computers(): [{ id, shaky }], best first; shaky: it did not answer just now, but did a moment ago. send(computer, question, ms): a Response, or it throws. ready(computer, ms): starts Tor there.
// told(bare): true when the phone had to ask by itself.
export function byPrivate({ met = async () => {}, computers, send, ready, direct = (u, o) => fetch(u, o), told = () => {}, now = Date.now }) {
  const known = new Map(); // id: { warm, down, asking }
  const of = (d) => { let k = known.get(d.id); if (!k) known.set(d.id, k = { warm: false, down: 0, asking: null }); return k; };
  const wake = (d) => { const k = of(d); return (k.asking ??= ready(d, FIRST_MS).then(() => { k.warm = true; k.down = 0; }, () => { k.warm = false; k.down = now(); }).finally(() => { k.asking = null; })); };
  const get = async (url, { method = 'GET', headers = {}, body } = {}) => {
    const question = { url, method, ...(body !== undefined && { type: headers['Content-Type'], body }) };
    await met();
    for (const d of computers()) {
      const k = of(d);
      // One that failed is tried again on the side, so no question waits for it.
      if (k.down) { if (now() - k.down > REST_MS) wake(d); continue; }
      const began = now();
      try { const r = await send(d, question, d.shaky ? SHAKY_MS : k.warm ? WARM_MS : FIRST_MS); k.warm = true; k.down = 0; if (refused(r.status)) continue; told(false); return r; } catch (x) {
        if (x.once) continue; // Tor works there, only this one question got no answer
        if (!k.down || k.down < began) { k.warm = false; k.down = now(); } }
    }
    told(true);
    return direct(url, { method, headers, ...(body !== undefined && { body }), signal: AbortSignal.timeout(OWN_MS) });
  };
  // Maps was opened: get Tor going, so the first question need not wait.
  return Object.assign(get, { warm: () => { const d = computers().find((x) => !of(x).down || now() - of(x).down > REST_MS); if (d) return wake(d); } });
}
// Every place with a name of its own needs its corner before a question with a position in it may leave the phone.
// save(place, { corner, zone } or { open: true }): open means there is no corner that could stand in for it (far from any street).
export function cornered({ places, choose, save }) {
  let busy = null;
  const all = async () => { for (const p of places().filter((x) => x.tag && !x.corner && !x.open)) { let c; try { const { corner, zone } = await choose(p); c = { corner, zone }; } catch (x) { if (!x.none) throw new Error(`${p.tag} could not be hidden yet. Try again.`); c = { open: true }; } save(p, c); } };
  return () => (busy ??= all().finally(() => { busy = null; }));
}
