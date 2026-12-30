import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pickName, lensText } from './names.mjs';

const agents = JSON.parse(readFileSync(new URL('./agents.json', import.meta.url), 'utf8'));
const pick = (text) => { const p = pickName(text, agents); return [p.agent?.id ?? null, p.text]; };

test('the name at the start picks the AI, however it is said', () => {
  assert.deepEqual(pick('Alfred, move my meeting to Friday.'), ['dot', 'move my meeting to Friday.']);
  assert.deepEqual(pick('hey alfred move my meeting'), ['dot', 'move my meeting']);
  assert.deepEqual(pick('Hey, Even. Hey Codex: run the tests'), ['codex', 'run the tests']);
  assert.deepEqual(pick('ask Vice Prez what is new'), ['grokbot', 'what is new']);
  assert.deepEqual(pick('Vice President, what is new?'), ['grokbot', 'what is new?']);
  assert.deepEqual(pick('hey Muse, hello'), ['muse', 'hello']);
  assert.deepEqual(pick('Open code, hi'), ['opencode', 'hi']);
});
test('the longest name wins', () => {
  assert.deepEqual(pick('Claude Duet, hi'), ['duet', 'hi']);
  assert.deepEqual(pick('Duet hi'), ['duet', 'hi']);
  assert.deepEqual(pick('Claude Code, hi'), ['claude', 'hi']);
  assert.deepEqual(pick('Claude hi'), ['claude', 'hi']);
  assert.deepEqual(pick('hey Gemini, hi'), ['geminichat', 'hi']);
  assert.deepEqual(pick('Chat GPT, hi'), ['chatgpt', 'hi']);
});
test('ordinary sentences are not mistaken for a name', () => {
  for (const s of ['Dot product formula please', 'muse about life', 'what did Alfred say?', "Claude's birthday is when?", 'Codexes are old books', 'ask me a question', 'hey, what time is it'])
    assert.deepEqual(pick(s), [null, s]);
  assert.deepEqual(pick('hey Dot, hi'), ['dot', 'hi']);
  assert.deepEqual(pick('Dot, hi'), ['dot', 'hi']);
});
test('a name alone has no message', () => {
  assert.deepEqual(pick('Alfred'), ['dot', '']);
  assert.deepEqual(pick('Hey Codex.'), ['codex', '']);
  assert.deepEqual(pick('Dot?'), ['dot', '']);
});
test('no two AIs share a work folder', () => {
  const all = agents.map((a) => a.folder).filter(Boolean);
  assert.equal(new Set(all).size, all.length);
});
test('no two AIs share a name', () => {
  const all = agents.flatMap((a) => [...(a.called ?? []), ...(a.calledCarefully ?? [])]);
  assert.equal(new Set(all).size, all.length);
});
test('lens text is short and has no formatting marks', () => {
  assert.equal(lensText('**Hi** `there`\n\n\n# Title'), 'Hi there\n\nTitle');
  const long = lensText('word '.repeat(400)); assert.ok(long.length <= 640); assert.match(long, /rest is in G2 Hub/);
});
