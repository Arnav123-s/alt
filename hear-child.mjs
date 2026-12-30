// The listener itself, in its own program so slow hearing never freezes the relay.
// It gets sound from hear.mjs and gives words back. Nothing leaves this computer.
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { MODELS, createSplitter } from './hear.mjs';

const [dir, name, threads] = process.argv.slice(2);
const sherpa = createRequire(join(dir, 'engine', 'package.json'))('sherpa-onnx-node');
const m = MODELS[name], at = (f) => join(dir, m.folder, f);
const recognizer = new sherpa.OnlineRecognizer({
  featConfig: { sampleRate: 16000, featureDim: 80 },
  modelConfig: { transducer: { encoder: at(m.encoder), decoder: at(m.decoder), joiner: at(m.joiner) }, tokens: at('tokens.txt'), numThreads: Number(threads) || m.threads, provider: 'cpu', debug: 0 },
  decodingMethod: 'greedy_search', enableEndpoint: false,
});
const lines = new Map();
const say = (x) => process.send?.(x);
const RATE = 16000, LONG = 600, KEEP = 2 * RATE;

function open(id) {
  const x = { stream: recognizer.createStream(), cut: createSplitter(m), heard: 0, streamAt: 0, recent: [], recentSize: 0 };
  lines.set(id, x);
  return x;
}
function feed(x, samples) {
  x.stream.acceptWaveform({ sampleRate: RATE, samples });
  while (recognizer.isReady(x.stream)) recognizer.decode(x.stream);
  return recognizer.getResult(x.stream).text;
}
process.on('message', (msg) => {
  if (msg.do === 'open') return void open(msg.id);
  const x = lines.get(msg.id);
  if (!x) return;
  if (msg.do === 'end') {
    // A little silence pushes the last word out.
    const { finals } = x.cut.push(feed(x, new Float32Array(RATE)), x.heard + 1, true);
    for (const text of finals) say({ id: msg.id, final: text });
    lines.delete(msg.id);
    return say({ id: msg.id, ended: true });
  }
  const pcm = Buffer.from(msg.pcm), samples = new Float32Array(pcm.length / 2);
  for (let i = 0; i < samples.length; i++) samples[i] = pcm.readInt16LE(i * 2) / 32768;
  x.heard += samples.length / RATE;
  x.recent.push(samples); x.recentSize += samples.length;
  while (x.recentSize - x.recent[0].length >= KEEP) x.recentSize -= x.recent.shift().length;
  const { finals, partial, quiet } = x.cut.push(feed(x, samples), x.heard);
  for (const text of finals) say({ id: msg.id, final: text });
  say({ id: msg.id, partial, heard: x.heard });
  // Never clear the memory at an ordinary pause: that loses the next word. Only after a long time,
  // in a real silence, start a new one that first hears the last two quiet seconds.
  if (!partial && quiet >= 2.5 && x.heard - x.streamAt > LONG) {
    x.stream = recognizer.createStream(); x.streamAt = x.heard; x.cut = createSplitter(m);
    x.cut.push(x.recent.map((r) => feed(x, r)).at(-1) ?? '', x.heard);
  }
});
process.on('disconnect', () => process.exit(0));
say({ ready: true });
