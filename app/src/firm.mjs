// The link to the glasses, made firm. One write over Bluetooth can hang for half a minute, or say that it failed. Everything on the
// lens waits in one line, so without an end to it the whole screen stood still, and a lost word was never sent again.
export const LIMITS = { textContainerUpgrade: 4000, rebuildPageContainer: 6000, createStartUpPageContainer: 10_000, audioControl: 6000 };
export function firm(bridge, limits = LIMITS, log = () => {}) {
  for (const [name, ms] of Object.entries(limits)) {
    const real = bridge[name].bind(bridge);
    bridge[name] = (...x) => { let timer; return Promise.race([Promise.resolve().then(() => real(...x)), new Promise((r) => { timer = setTimeout(() => { log(`${name}: no answer in ${ms / 1000} s`); r(false); }, ms); })]).finally(() => clearTimeout(timer)); };
  }
  return bridge;
}
// How long to wait before sending again what did not arrive: soon at first, then slower. After eight tries it rests until something changes.
export function createAgain() { let n = 0; return { lost: () => (++n > 8 ? 0 : Math.min(10_000, 250 * 2 ** (n - 1))), fine: () => { n = 0; } }; }
// Asks once more when the line drops. Only for what the computer recognises as the same thing (`once`), so nothing is done twice.
export async function persist(work, { tries = 3, waitMs = 600, wait = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  for (let i = 1; ; i++) try { return await work(); } catch (x) { if (i >= tries || !(x instanceof TypeError || x.name === 'TimeoutError')) throw x; await wait(waitMs); }
}
