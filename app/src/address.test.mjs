import test from 'node:test';
import assert from 'node:assert/strict';
import { numbered, onlyNumber, placeWords } from './address.mjs';
import { command, createCaller } from './say.mjs';

test('an address said out loud is the one you would type', () => {
  const same = { '22 King Drive': ['Twenty two King Drive', 'Twenty two, King Drive.', 'Twenty-two, King Drive', '22, King Drive.', 'Take me to twenty two, King Drive.', 'I want to go to twenty two King Drive', 'Can you take me to 22 King Drive please?', 'navigate to number twenty two King Drive', 'Um, twenty, two King Drive', 'twenty two king drive'],
    '222 King Street': ['two twenty two King Street', 'two hundred twenty two King Street', 'two hundred and twenty two King Street', 'two two two King Street'], '2205 King Road': ['twenty two oh five King Road', 'two thousand two hundred five King Road'], '1200 King Road': ['one thousand two hundred King Road', 'twelve hundred King Road'],
    '1600 Pennsylvania Avenue': ['sixteen hundred Pennsylvania Avenue'], '105 King Lane': ['one oh five King Lane', 'one hundred five King Lane'], '125 West 52nd Street': ['one twenty five West Fifty Second Street'], '22nd Street': ['Twenty second Street'], '9 King Court': ['nine King Court'] };
  for (const [want, all] of Object.entries(same)) for (const t of all) assert.equal(placeWords(t).toLowerCase(), want.toLowerCase(), t);
});
test('a name with a number in it stays a name', () => {
  for (const t of ['Five Guys', 'Five Guys on King Street', 'one on King Drive', 'Fifth Avenue', 'Seven Eleven', 'Forty Second', 'King Street', 'Studio 54', 'coffee shop on King Street', 'Walk in clinic', 'Drive in cinema']) assert.equal(placeWords(t), t);
  assert.equal(placeWords('Take me to the nearest zoo.'), 'zoo'); assert.equal(placeWords(' '), ''); assert.equal(placeWords(undefined), ''); assert.equal(numbered('twenty two King', true), '22 King');
});
test('"Take me to twenty two" waits for the street', () => {
  assert.ok(onlyNumber('twenty two') && onlyNumber('22') && !onlyNumber('twenty two King Drive') && !onlyNumber('home') && !onlyNumber(''));
  let t = 0; const hear = createCaller({ name: 'Alt', now: () => t }); assert.equal(hear('Hey Alt, take me to twenty two.').order, ''); t = 1500;
  const { order } = hear('King Drive.'); assert.equal(placeWords(command(order).place), '22 king drive');
  assert.equal(hear('Then he left.').order, null); t = 60_000; assert.equal(hear('Hey Alt, take me home.').order, 'take me home.');
});
