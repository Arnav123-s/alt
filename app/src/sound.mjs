// Sends microphone sound in order, one piece at a time. If the link is slow, sound
// waits here for a while; after that the oldest is dropped and counted. In a talk that is
// 15 seconds: a dead spot on the way costs no words, and a phone that was held up for longer never floods the computer with old sound.
const PER_SECOND = 32_000, PIECE = 60_000, SMALLEST = 6400;

export function createSender(post, { mostS = 30, smallest = SMALLEST, retryMs = 700, now = Date.now, wait = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  let since = 0; // when the oldest sound that still waits was heard
  let voices = { self: 0, other: 0 }, parts = [], size = 0, dropped = 0, seq = 0, busy = false, stopped = false, ending = false;
  function take() {
    const out = new Uint8Array(Math.min(size, PIECE));
    let at = 0;
    while (at < out.length) {
      const first = parts[0], n = Math.min(first.length, out.length - at);
      out.set(first.subarray(0, n), at);
      at += n; size -= n;
      if (n === first.length) parts.shift(); else parts[0] = first.subarray(n);
    }
    return out;
  }
  async function pump() {
    if (busy) return;
    busy = true;
    while (!stopped && size >= (ending ? 1 : smallest)) {
      const missed = dropped / PER_SECOND;
      dropped = 0;
      const from = since, pcm = take(); since += pcm.length / PER_SECOND * 1000;
      const piece = { pcm, seq: seq++, missed, since: from, you: Math.round(voices.self), them: Math.round(voices.other) };
      voices = { self: 0, other: 0 };
      // Same number on every retry, so the computer never hears a piece twice.
      while (!stopped) { try { await post(piece); break; } catch { await wait(retryMs); } }
    }
    busy = false;
  }
  return {
    // The phone guesses for each bit of sound whether it was you or someone else. It is counted in milliseconds.
    add(pcm, voice) {
      if (stopped || ending || !pcm?.length) return;
      if (!size) since = now(); parts.push(Uint8Array.from(pcm)); size += pcm.length;
      if (voice in voices) voices[voice] += pcm.length * 1000 / PER_SECOND;
      while (size > mostS * PER_SECOND) { const gone = parts.shift().length; size -= gone; dropped += gone; since += gone / PER_SECOND * 1000; }
      pump();
    },
    // Send what is left, even a very short piece, so the last word is not lost.
    async finish(waitMs = 5000) {
      ending = true;
      pump();
      for (const end = Date.now() + waitMs; (busy || size) && !stopped && Date.now() < end;) await wait(20);
      this.stop();
    },
    stop() { stopped = true; parts = []; size = 0; },
  };
}
