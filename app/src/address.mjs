// A place as it is said, made into what a map can find. "Can you take me to twenty two, King Drive?" is "22 King Drive":
// the listener writes numbers as words, with a comma where you take a breath, and people talk in whole sentences.
const ONES = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' '), TENS = '- - twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
const TH = Object.fromEntries('first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth thirteenth fourteenth fifteenth sixteenth seventeenth eighteenth nineteenth'.split(' ').map((w, i) => [w, i + 1])), TENTHS = Object.fromEntries('twentieth thirtieth fortieth fiftieth sixtieth seventieth eightieth ninetieth'.split(' ').map((w, i) => [w, 20 + 10 * i]));
const STREET = 'street|st|avenue|ave|road|rd|drive|dr|lane|ln|way|court|ct|boulevard|blvd|place|pl|parkway|highway|circle|terrace|trail|square|close|crescent|alley|loop|row|walk|pike|route';
const LEAD = /^(?:(?:please|okay|ok|so|um|uh|hey|now|just|can you|could you|would you|will you|i want you to|i want to|i wanna|i need to|i have to|i'd like to|i would like to|we need to|let's)[\s,]+)*(?:(?:(?:take|bring|get|guide|navigate|drive|walk|bike) (?:me |us )?to|(?:give me |show me |get me |find )?(?:the )?(?:directions|route|way) to|go to|how do i get to|search for|look for|find me|find|where is|where's|show me|the address is|address)[\s,:]+)?/i;
const POLITE = /[\s,]+(?:please|thanks|thank you|right now|for me)$/i, NEAREST = /^(?:the nearest|the closest|nearest|closest|the|a|an) /i;
const bare = (w) => w.toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
const nth = (n) => `${n}${n % 100 > 10 && n % 100 < 14 ? 'th' : { 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] ?? 'th'}`;

// The number at the start, said in any of the usual ways, and how many words it took.
function lead(w) {
  let i = /^(?:number|no)$/.test(w[0]) && w.length > 1 ? 1 : 0, sum = 0, now = '', big = false, any = false; const from = i;
  // After "hundred" the next words are added; otherwise people read a house number in groups: two, twenty two is 222.
  const add = (t) => { now = big && Number(now) % 100 === 0 ? String(Number(now) + Number(t)) : now + t; any = true; };
  for (; i < w.length; i++) {
    const one = ONES.indexOf(w[i]), ten = TENS.indexOf(w[i]), next = ONES.indexOf(w[i + 1]);
    if (ten > 1 && TH[w[i + 1]] < 10) break; // twenty second Street
    if (ten > 1) { if (next > 0 && next < 10) { add(String(ten * 10 + next)); i++; } else add(String(ten * 10)); }
    else if (one >= 0) add(String(one));
    else if (/^\d{1,5}$/.test(w[i])) add(w[i]);
    else if (/^(?:oh|o)$/.test(w[i]) && any) { if (!big) now += '0'; }
    else if (w[i] === 'hundred' && Number(now) > 0) { now = String(Number(now) * 100); big = true; }
    else if (w[i] === 'thousand' && Number(now) > 0) { sum += Number(now) * 1000; now = '0'; big = true; }
    else if (w[i] === 'and' && big && (ONES.includes(w[i + 1]) || TENS.includes(w[i + 1]))) continue;
    else break;
  }
  return any && i > from ? { n: sum ? String(sum + Number(now)) : now, took: i } : null;
}
// "Twenty two": the street is still to come.
export const onlyNumber = (text) => { const w = String(text).split(/[\s-]+/).map(bare).filter(Boolean); return !!w.length && lead(w)?.took === w.length; };

// any: also without a word like Street. Only worth a try when nothing was found, for "Five Guys" is a place to eat.
export function numbered(text, any = false) {
  const own = String(text).split(/\s+|(?<=\p{L})-(?=\p{L})/u).filter((x) => bare(x)), w = own.map(bare), at = lead(w); let out = own;
  if (at && at.took < w.length) {
    const rest = w.slice(at.took).join(' '), street = new RegExp(`\\b(?:${STREET})\\b`).exec(rest);
    // "The one on King Street" and "Five Guys on King Street" are no house numbers.
    if (any || (street && !/\b(?:in|on|at|near|by|around)\b/.test(rest.slice(0, street.index)))) out = [at.n, ...own.slice(at.took)];
  }
  // Streets with a number for a name: twenty second Street is on the map as 22nd Street.
  for (let i = 0; i < out.length; i++) {
    const ten = TENS.indexOf(bare(out[i])), th = TH[bare(out[i + 1] ?? '')], alone = TENTHS[bare(out[i])] ?? (TH[bare(out[i])] > 10 ? TH[bare(out[i])] : 0), after = bare(out[i + (ten > 1 ? 2 : 1)] ?? '');
    if (!new RegExp(`^(?:${STREET})$`).test(after)) continue;
    if (ten > 1 && th < 10) out = [...out.slice(0, i), nth(ten * 10 + th), ...out.slice(i + 2)]; else if (alone) out = [...out.slice(0, i), nth(alone), ...out.slice(i + 1)];
  }
  return out.join(' ');
}
// What you want to find, without the sentence around it.
export const placeWords = (text) => { const t = String(text ?? '').replace(/[\u2019`]/g, "'").replace(/\s+/g, ' ').trim().replace(/[.?!,]+$/, ''); return numbered(t.replace(LEAD, '').replace(POLITE, '').replace(NEAREST, '').trim()).slice(0, 120); };
