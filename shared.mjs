// One OpenCode program for several jobs (Ask, the answers in Listen, its notes). Each program takes about 400 MB, and a small server has
// room for one. To hermes.mjs every job still seems to have a program of its own: here each question gets a number of its own on the one
// pipe, and every answer goes back to the job that asked. Nobody left: the program ends.
import { EventEmitter } from 'node:events';

export function createShared(run, kill = (p) => p.kill()) {
  let now = null;
  function open() {
    const p = run(), seats = new Set(), waits = new Map(), owner = new Map(), hello = { asked: false, reply: null, waiting: [] };
    let next = 0, buffer = '', over = false;
    const send = (o) => { if (!over) p.stdin.write(`${JSON.stringify(o)}\n`); };
    const left = (s) => { if (s.exitCode === null) { s.exitCode = 0; s.emit('exit'); } }; // gone for this job: then nobody may end the program in its name any more
    const gone = () => { if (over) return; over = true; if (now === me) now = null; for (const s of seats) left(s); seats.clear(); };
    p.on('error', gone); p.on('exit', gone); p.stdin.on('error', () => {}); p.stdout.setEncoding('utf8');
    p.stdout.on('data', (d) => {
      buffer += d;
      for (let i; (i = buffer.indexOf('\n')) >= 0;) {
        const line = buffer.slice(0, i); buffer = buffer.slice(i + 1);
        let m; try { m = JSON.parse(line); } catch { continue; }
        if (m.method) { const to = owner.get(m.params?.sessionId); if (to && seats.has(to)) to.give(m); else if (m.id !== undefined) send({ jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'not here' } }); continue; }
        const w = waits.get(m.id); if (!w) continue; waits.delete(m.id);
        if (w.method === 'initialize') { hello.asked = !m.error; if (!m.error) hello.reply = m; for (const x of hello.waiting.splice(0)) x.seat.give({ ...m, id: x.id }); }
        if (w.method === 'session/new' && m.result?.sessionId) owner.set(m.result.sessionId, w.seat);
        if (w.method === 'session/delete') owner.delete(w.session);
        if (seats.has(w.seat)) w.seat.give({ ...m, id: w.id });
      }
    });
    const me = {
      seat() {
        const seat = new EventEmitter(), out = new EventEmitter(); let part = '';
        out.setEncoding = () => {};
        Object.assign(seat, { shared: true, exitCode: null, stdout: out, give: (m) => out.emit('data', `${JSON.stringify(m)}\n`), kill: () => kill(p) });
        seat.stdin = Object.assign(new EventEmitter(), {
          write(text) {
            part += text;
            for (let i; (i = part.indexOf('\n')) >= 0;) {
              const m = JSON.parse(part.slice(0, i)); part = part.slice(i + 1);
              if (!m.method || m.id === undefined) { send(m); continue; } // an answer to the program, or something it need not answer
              if (m.method === 'initialize' && hello.reply) { const { id } = m; queueMicrotask(() => seat.give({ ...hello.reply, id })); continue; }
              if (m.method === 'initialize' && hello.asked) { hello.waiting.push({ seat, id: m.id }); continue; }
              if (m.method === 'initialize') hello.asked = true;
              waits.set(++next, { seat, id: m.id, method: m.method, session: m.params?.sessionId }); send({ ...m, id: next });
            }
          },
          end() {
            if (!seats.delete(seat)) return;
            for (const [id, s] of owner) if (s === seat) owner.delete(id);
            if (seats.size) return queueMicrotask(() => left(seat));
            if (now === me) now = null; // who comes now gets a new program, not one that is leaving
            p.once('exit', () => left(seat)); p.stdin.end();
          },
        });
        seats.add(seat); return seat;
      },
    };
    return me;
  }
  return () => (now ??= open()).seat();
}
