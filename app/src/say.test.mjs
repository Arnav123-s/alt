import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { called, command, createCaller, isQuestion, NAMES, ORDERS } from './say.mjs';

const is = (want, ...said) => { for (const x of said) assert.deepEqual(command(x), want, x); };
test('the name alone counts when "Hey" got lost; inside a sentence it does not', () => {
  let t = 0; const hear = createCaller({ name: 'Alt', now: () => t }); assert.equal(hear('alt').order, ''); assert.equal(hear('ask what is a prime number').order, 'ask what is a prime number'); t = 20000;
  for (const s of ['Press alt and tab.', 'Alt text is a caption.', 'the alt', 'salt', 'What is a prime number?']) assert.equal(hear(s).order, null, s); assert.equal(hear('Alt.').order, ''); t += 7000; assert.equal(hear('go home').order, null, 'too late');
});
test('an order cut in the middle waits for its other half', () => {
  let t = 0; const hear = createCaller({ name: 'Alt', now: () => t }); assert.equal(hear('Hey Alt, new chat on the.').order, ''); t = 1000; assert.equal(hear('Dell.').order, 'new chat on the Dell.'); assert.equal(hear('And then he left.').order, null);
  assert.equal(hear('Hey Alt, take me to the').order, ''); t += 9000; assert.equal(hear('zoo').order, null, 'too late: ordinary words'); assert.equal(hear('Hey Alt.').order, ''); assert.equal(hear('take me to').order, ''); assert.equal(hear('the zoo').order, 'take me to the zoo');
  assert.equal(hear('Hey Alt, go on').order, 'go on'); assert.equal(hear('Hey Alt, zoom in.').order, 'zoom in.'); hear('Hey Alt, open the'); hear.cancel(''); assert.equal(hear('door').order, null);
});
test('orders in everyday words', () => {
  is({ place: 'the planet fitness in tampa' }, 'I want to go to the planet fitness in Tampa', 'I want to go the planet fitness in Tampa.', 'I wanna go to the planet fitness in Tampa', 'I need to go to the planet fitness in Tampa', 'take me to the planet fitness in Tampa');
  is({ fresh: 'hp' }, 'New chat on the HP.', 'start a new T3 Code session on my HP', 'open a new chat on HP laptop', 'start a code session on the hp', 'new chat on the hp in t3 code'); is({ fresh: 'h p' }, 'new chat on the H P'); is({ fresh: 'dell' }, 'new code chat on the Dell', 'start a session on the Dell computer');
  is({ fresh: '' }, 'new chat', 'start a new chat', 'start a coding session', 'new T3 code chat'); is({ go: 't3' }, 'open T3 code'); is({ chat: 'delete' }, 'delete this chat'); is(null, 'the new session on cells was long', 'a session');
  is({ route: 'stop' }, 'stop the root', 'Stop the route.');
  is({ keep: "mom's house" }, "save this place as my mom's house", "Save this spot as mom's house."); is(null, 'I want to go over chapter two', 'save this for later');
  is({ talk: 'stop', keep: false }, "Close listening, don't save.", 'stop listening and don’t save it', 'Close listing dont save', 'please end the meeting without saving', "don't save it, just stop", 'stop recording and delete it', 'can you stop listening but do not keep it please');
  is({ talk: 'stop', keep: true }, 'Stop listening and save.', 'save it and stop', 'end the class and save the notes'); is({ talk: 'stop' }, 'Stop listening.', 'close the talk', 'turn off listening now');
  is({ talk: 'start' }, 'start listening', 'Listen.', 'take notes', 'open listen', 'start a new recording'); is({ talk: 'start', keep: false }, "start listening but don't save");
  is({ talk: 'pause' }, 'Pause.', 'pause listening'); is({ talk: 'resume' }, 'go on listening', 'continue', 'keep listening'); is({ subs: false }, 'hide the subtitles', 'turn captions off'); is({ talk: 'cues', on: true }, 'show word cards');
  is({ go: 'home' }, 'go home', 'home screen'); is({ go: 't3' }, 'open T3 code', 'open T three'); is({ notes: 'last' }, 'show me my last note', 'open the note', 'read my latest notes'); is({ go: 'notes' }, 'Notes.', 'open my notes', 'show me the notes');
  is({ notes: 'biology' }, 'show my biology notes', 'Find my notes about biology.', 'open the notes from biology'); is({ notes: 'photosynthesis from monday' }, 'pull up my notes on photosynthesis from Monday'); is({ notes: 'biology monday' }, 'Show my biology notes from Monday.'); is({ notes: 'physics friction' }, 'open my physics notes about friction'); is({ talk: 'start' }, 'take notes'); is({ close: true }, 'close the app'); is({ pick: 2 }, 'the second one', 'number two', 'pick 2');
  is({ place: 'the zoo' }, 'Take me to the zoo.', 'how do I get to the zoo?', 'directions to the zoo'); is({ place: 'home' }, 'take me home'); is({ place: 'home', by: 'walk' }, 'walk me home'); is({ place: '12 king street', by: 'transit' }, 'go to 12 King Street by train');
  is({ near: 'Coffee' }, 'find coffee', "where's the nearest coffee shop", 'I need some coffee'); is({ near: 'Gas station' }, 'find me a gas station near me'); is({ route: 'stop' }, 'stop the route', 'cancel navigation'); is({ zoom: -1 }, 'zoom in');
  is({ ask: 'what the capital of Peru is' }, 'ask what the capital of Peru is');
});
test('what is not an order does nothing, and an approval is never answered by voice', () => {
  is(null, "don't stop listening", 'he said stop listening', 'I did not save it yesterday', 'the class stops at five', 'what is mitosis', 'none', '');
  is({ go: 'approvals' }, 'allow it', 'approve', 'deny that', 'accept the request'); assert.ok(isQuestion('What is mitosis?')); assert.ok(!isQuestion('wrap this up'));
});
test('only the name makes it an order, wherever it stands', () => {
  for (const n of NAMES) assert.deepEqual(called(`Hey ${n}, stop listening.`, n), { before: '', order: 'stop listening.' });
  assert.deepEqual(called('so that was it. Hey Jarvis stop listening', 'Jarvis'), { before: 'so that was it.', order: 'stop listening' });
  assert.deepEqual(called(', Kalt open maps', 'Alt'), { before: '', order: 'open maps' }); for (const x of ['hey all, open your books', 'hey although it rains', 'halt, stop listening', 'the alt key']) assert.equal(called(x, 'Alt'), null, x);
  for (const x of ['stop listening', 'Jarvis stop listening', 'they jarvis', 'Hey Iris, stop']) assert.equal(called(x, 'Jarvis'), null, x);
});
test('a pause after the name or before "don\'t save" does not break the order', () => {
  let t = 0; const hear = createCaller({ name: 'Jarvis', now: () => t });
  assert.equal(hear('stop listening').order, null); assert.equal(hear('Hey Jarvis').order, ''); t += 2000; assert.equal(hear('Close listening').order, 'Close listening'); t += 2500; assert.equal(hear("don't save.").order, "don't save.");
  t += 1000; assert.equal(hear('stop the route').order, null, 'nothing else without the name'); t += 9000; assert.equal(hear("don't save").order, null); hear('Hey Jarvis'); t += 7000; assert.equal(hear('stop listening').order, null, 'too late');
  // Woken by accident: a tap makes it ordinary words again, also when the sentence is still going on.
  t += 9000; assert.equal(hear.peek('and then hey jarvis clo'), 'clo'); hear.cancel('and then hey jarvis clo'); assert.equal(hear.peek('and then hey jarvis close'), null); assert.deepEqual(hear('and then hey jarvis close listening'), { before: 'and then hey jarvis close listening', order: null });
  hear('hey jarvis'); assert.equal(hear.peek(''), ''); hear.cancel(''); assert.equal(hear.peek(''), null); assert.equal(hear('stop listening').order, null); assert.equal(hear('hey jarvis pause').order, 'pause');
});
const CLASS = new URL('../../docs/history/tests/messy-class/truth.json', import.meta.url);
test('a whole recorded class gives no order', { skip: !existsSync(CLASS) && 'the recording is not in the public copy' }, () => {
  const said = JSON.parse(readFileSync(CLASS, 'utf8')), hear = createCaller({ name: 'Jarvis' });
  assert.ok(said.length > 10); for (const { text } of said) assert.equal(hear(text).order, null, text);
});
test('every order an AI may choose is one the app knows', () => { for (const x of ORDERS) assert.ok(command(x.replace('PLACE', 'the zoo')), x); });
test('strong, and keeping or deleting a chat, by voice', () => {
  is({ go: 'strong' }, 'open ask strong', 'open the strong one'); is({ go: 'ask' }, 'open ask'); is({ strong: true }, 'stronger answer', 'give me a strong answer', 'think harder', 'ask strong');
  is({ ask: 'why the sky is blue', who: 'strong' }, 'ask strong why the sky is blue', 'Ask the strong one, why the sky is blue');
  is({ chat: 'delete' }, 'delete this chat', 'throw away the answer'); is({ talk: 'save' }, 'save this chat', 'save it');
});
