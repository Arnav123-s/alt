// "Hey Alt, ...": finds the name in what was heard, and turns an order into something the app can do.
// Plain rules, no AI: instant and free. No name, no order: a teacher who says "stop listening" does nothing.
import { onlyNumber } from './address.mjs';
export const NAMES = ['Alt', 'Jarvis', 'Iris', 'Atlas'];
// As the listener really writes them. "Hey Alt" said fast comes out as "Kalt".
const HEARD = { Alt: 'alt|ault', Jarvis: "jarvis|jervis|jarvas|jarvis's", Iris: 'iris|irises', Atlas: 'atlas' }, FAST = { Alt: '|kalt' };

// What was said before the name, and the order after it. '' means only the name so far.
export function called(text, name) {
  const m = HEARD[name] && new RegExp(`^(.*?)(?:^|[\\s,.!?])(?:(?:hey|hay|hi|okay|ok)[\\s,.]+(?:${HEARD[name]})${FAST[name] ?? ''})\\b[\\s,.:;!?]*(.*)$`, 'is').exec(text);
  return m && { before: /[\p{L}\p{N}]/u.test(m[1]) ? m[1].trim() : '', order: m[2].trim() };
}
const NOSAVE = "(?:don't|without|never|no need to) (?:save|saving|keep|keeping|store|storing)(?: (?:it|this|that|anything|the notes?|this note|the talk|this talk|the recording|any of it|any of this))?";
// People pause after the name, and before "don't save": the listener then gives two pieces. This puts them together.
export function createCaller({ name, now = Date.now, waitMs = 6000, moreMs = 5000 }) {
  let until = 0, more = 0, skip = false, held = '';
  // "New chat on the", "take me to twenty two": the rest is still coming.
  const half = (order) => { if (!/\b(?:the|my|a|an|to)$/.test(tidy(order)) && !onlyNumber(command(order)?.place ?? '')) return false; held = order.replace(/[\s.,!?;:]+$/, ''); until = now() + waitMs; more = 0; return true; };
  const hear = (text) => {
    if (skip) { skip = false; return { before: text, order: null }; }
    // The listener can lose the "Hey": the name, alone, counts too.
    const c = called(text, name) ?? (HEARD[name] && new RegExp(`^\\W*(?:${HEARD[name]})\\W*$`, 'i').test(text) ? { before: '', order: '' } : null);
    if (c) { held = ''; if (c.order && half(c.order)) return { before: c.before, order: '' }; until = c.order ? 0 : now() + waitMs; more = c.order ? now() + moreMs : 0; return c; }
    const order = now() < until || (now() < more && new RegExp(`^(?:and |but )?${NOSAVE}$`).test(tidy(text)));
    if (order && /\p{L}/u.test(text)) { const all = `${now() < until && held ? `${held} ` : ''}${text.trim()}`; held = ''; if (half(all)) return { before: '', order: '' }; until = 0; more = now() + moreMs; return { before: '', order: all }; }
    return { before: text, order: null };
  };
  // What to show while you are still speaking: null when it is not about the app.
  hear.peek = (partial) => { const c = !skip && called(partial, name); return c ? c.order : !skip && now() < until ? partial : null; };
  // You tapped it away: the words still being said are ordinary words.
  hear.cancel = (partial) => { until = more = 0; held = ''; skip = !!partial; };
  return hear;
}

const tidy = (t) => String(t).toLowerCase().replace(/[\u2019`]/g, "'").replace(/[.,!?;:"](?!\d)/g, ' ').replace(/\s+/g, ' ').trim()
  .replace(/\bdo not\b|\bdont\b/g, "don't").replace(/\blisting\b/g, 'listening').replace(/\bsub titles?\b/g, 'subtitles').replace(/\b(the|my) (?:root|rout)\b/g, '$1 route')
  .replace(/^(?:(?:please|can you|could you|would you|will you|okay|ok|um|uh|so|now|just|i want to|i wanna|i want you to|i need to|i have to|i gotta|i'd like to|i would like to|we need to|let's|go ahead and)\s+)+/, '')
  .replace(/(?:\s+(?:please|now|right now|for me|thanks|thank you|okay))+$/, '');
const TALK = '(?:(?:the |this |my )?(?:listening|recording|talk|class|lecture|meeting)|taking notes|transcribing|listen)', END = '(?:stop|end|close|finish|quit|exit|turn off|shut off|shut down|cancel)';
const IT = '(?:it|this|that|the note|the notes|this note|the talk|this talk|the recording|everything)', SAVE = `(?:save|keep)(?: ${IT})?`, GONE = `(?:delete|discard|forget|trash|erase|throw away|drop)`;
const CODE = '(?:(?:t ?3|t three|tea three|tee three|t-3)(?: code)?|code|coding)';
const ON = '(?:show|turn on|enable|bring back)', OFF = '(?:hide|turn off|disable|remove|no|stop|close)', OPEN = '(?:open|show|show me|go to|go back to|back to|switch to|start)';
const SUBS = '(?:the )?(?:subtitles?|captions?)', CUES = '(?:the )?(?:word cards?|words cards?|cue cards?|cues)';
const BY = { car: 'drive', drive: 'drive', foot: 'walk', walk: 'walk', bike: 'bike', cycle: 'bike', bicycle: 'bike', train: 'transit', bus: 'transit', transit: 'transit', 'public transport': 'transit' };
const NEAR = { Coffee: 'coffee(?: shop)?|cafe', 'Fast food': 'fast food|burger|burgers', Food: 'food|restaurants?|something to eat|place to eat|lunch|dinner', Groceries: 'groceries|grocery(?: store)?|supermarket', Pharmacy: 'pharmacy|drug ?store|chemist', Toilets: 'toilets?|bathroom|restroom|washroom', 'Gas station': 'gas(?: station)?|petrol(?: station)?|fuel', Charging: 'charger|charging(?: station)?|ev charger', Parking: 'parking(?: lot| garage| spot)?|place to park', 'Cash machine': 'atm|cash machine|cash', Hospital: 'hospital|emergency room' };
const NTH = { first: 1, one: 1, second: 2, two: 2, third: 3, three: 3, fourth: 4, four: 4, fifth: 5, five: 5, sixth: 6, six: 6 };
// The AIs in Ask, as they are said and as the listener writes them: Kimi often comes as "Kimmy", and after "use" it loses "Muse".
// Two of them are there free and on the plan: "paid DeepSeek" is the second.
const MINDS = '(?:paid )?(?:muse(?: ember)?|deep ?seek)|kim+(?:y|i|ie|ey)|chat ?gpt|chat g ?p ?t|gpt', mindName = (t) => { const paid = /^paid /i.test(t); return ({ m: 'muse', d: 'deepseek', k: 'kimi' }[t.replace(/^paid /i, '')[0].toLowerCase()] ?? 'chatgpt') + (paid ? '-paid' : ''); };
const LOOK = '(?:open|show|show me|read|read me|go to|find|find me|get|get me|bring up|pull up|look for|search(?: for)?|search in)';
const RULES = [
  [`${END} ${TALK}(?: and| but)?(?: just)? ${NOSAVE}|${NOSAVE}(?: and| just)* ${END}(?: ${TALK})?|${END} ${TALK} and ${GONE} ${IT}|${GONE} (?:this|the) (?:talk|recording|note|class|meeting|lecture)|${END} ${NOSAVE}`, () => ({ talk: 'stop', keep: false })],
  [`${END} ${TALK} (?:and |but |then )?${SAVE}|${SAVE} and ${END}(?: ${TALK})?|${END} and ${SAVE}`, () => ({ talk: 'stop', keep: true })],
  [`${END} ${TALK}`, () => ({ talk: 'stop' })],
  [`(?:start|begin|turn on)(?: (?:a )?(?:new )?)?${TALK}(?: and| but)? ${NOSAVE}`, () => ({ talk: 'start', keep: false })],
  [`(?:start|begin|turn on|open) (?:a )?(?:new )?${TALK}|listen|take notes|start(?: a)? new talk|${OPEN} (?:listen|listening)`, () => ({ talk: 'start' })],
  [NOSAVE, () => ({ talk: 'nosave' })], [SAVE, () => ({ talk: 'save' })],
  [`(?:pause|mute|hold on)(?: ${TALK})?|stop for a (?:moment|second|minute)`, () => ({ talk: 'pause' })],
  [`(?:resume|unpause|unmute|continue|go on|carry on|keep)(?: ${TALK})?|listen again|start again`, () => ({ talk: 'resume' })],
  [`${OFF} ${SUBS}|turn ${SUBS} off`, () => ({ subs: false })], [`${ON} ${SUBS}|turn ${SUBS} on`, () => ({ subs: true })],
  [`${OFF} ${CUES}|turn ${CUES} off`, () => ({ talk: 'cues', on: false })], [`${ON} ${CUES}|turn ${CUES} on`, () => ({ talk: 'cues', on: true })],
  ['help(?: me)?|answer(?: that| this| the question)?|explain(?: that| this| it)', () => ({ talk: 'help' })],
  [`${END} (?:the |my )?(?:route|directions?|navigation|navigating|guiding(?: me)?|trip|maps?)`, () => ({ route: 'stop' })],
  ['stop|cancel', () => ({ stop: true })],
  [`${ON} private(?: maps?| mode)?|(?:make )?maps? private|private(?: maps?| mode)?(?: on)?`, () => ({ priv: true })], [`${OFF} private(?: maps?| mode)?|private(?: maps?| mode)? off`, () => ({ priv: false })],
  [`${OPEN} (?:the |my )?(?:maps?|route|directions)|maps?`, () => ({ go: 'maps' })],
  [`${OPEN} (?:the |my )?(?:web|browser|internet)|browser|web`, () => ({ go: 'web' })],
  // Only opens the page of a new chat. What the coding AI should do is said there, after a tap of your own.
  [`(?:(?:open|start|make|create|begin|show me) )?(?:(?:a |an |another |the )?new (?:${CODE} )?(?:chat|session)|(?<=^(?:open|start|make|create|begin|show me) )(?:a |an |another )(?:${CODE} )?(?:chat|session))(?: (?:in|with) ${CODE})?(?: (?:on|at|in) (?:the |my )?((?!the\\b)[a-z0-9]+(?: [a-z0-9]+)??)(?: laptop| computer)?)?(?: (?:in|with) ${CODE})?`, (m) => ({ fresh: m[1] ?? '' })],
  [`${OPEN} (?:t ?3|t three|tea three|tee three|t-3)(?: code)?|${OPEN} (?:my )?(?:coding|code)(?: chats?)?`, () => ({ go: 't3' })],
  [`${OPEN} (?:the )?(?:ask strong|strong ask|strong(?: one| ai| model)?)`, () => ({ go: 'strong' })],
  [`(?:use|switch to|change to|take|pick) (?:the )?(${MINDS})( paid)?(?: model| ai)?(?: (?:for|in) ask)?`, (m) => ({ mind: mindName(m[2] && !/^paid /i.test(m[1]) ? `paid ${m[1]}` : m[1]) })],
  ['use|(?:use|switch to|change to|take|pick|choose) (?:an|the|another|a different|other)? ?(?:ai|model)|(?:change|switch|choose|pick) (?:the )?(?:ai|model)s?|which (?:ai|model)s?', () => ({ mind: 'list' })],
  [`${OPEN} (?:the )?ask`, () => ({ go: 'ask' })],
  ['(?:give me |get |get me )?(?:a |the )?(?:strong|stronger|better) answer|(?:ask|use) (?:the )?strong(?: one| ai| model)?|think harder', () => ({ strong: true })],
  [`${GONE} (?:this |the |my )?(?:chat|question|answer|conversation)`, () => ({ chat: 'delete' })], ['(?:save|keep) (?:this |the |my )?(?:chat|question|answer|conversation)', () => ({ talk: 'save' })],
  // An order never answers an approval. It only opens the list; your finger decides.
  [`${OPEN} (?:the |my )?approvals?|(?:allow|approve|accept|deny|reject)(?: .{1,30})?`, () => ({ go: 'approvals' })],
  [`${OPEN} (?:the |my )?(?:settings|options)`, () => ({ go: 'settings' })],
  [`(?:${LOOK} )?(?:the |my |all my )?notes`, () => ({ go: 'notes' })], [`${LOOK} (?:the |my )?(?:(?:last|latest|newest) )?note(?:s)?|${LOOK} (?:the |my )?(?:last|latest|newest) notes?`, () => ({ notes: 'last' })],
  [`${LOOK} (?:the |my |all my |any )?notes? (?:about|on|from|for|of|in|with) (.{2,80})`, (m) => ({ notes: m[1] })], [`${LOOK} (?:the |my |all my )?(.{2,60}?) notes?(?: (?:about|on|from|for|of|in|with) (.{2,60}))?`, (m) => ({ notes: [m[1], m[2]].filter(Boolean).join(' ') })],
  [`(?:go |back |go back |open |show |go to )?(?:to )?(?:the )?home(?: screen| page)?`, () => ({ go: 'home' })],
  ['go back|back|leave|never mind|nevermind', () => ({ back: true })],
  ['(?:close|exit|quit|turn off) (?:the |this )?(?:app|g ?2 hub|hub|everything)', () => ({ close: true })],
  ['(?:save|remember|name|call) (?:this|the|my) (?:place|spot|location|address) (?:as |under )?(?:my |the )?(.{2,30})', (m) => ({ keep: m[1] })],
  ['zoom in|closer', () => ({ zoom: -1 })], ['zoom out|further|farther', () => ({ zoom: 1 })],
  [`(?:pick |take |choose |open |select )?(?:the |number )?(${Object.keys(NTH).join('|')}|[1-6])(?: one)?`, (m) => ({ pick: NTH[m[1]] ?? Number(m[1]) })],
  ...Object.entries(NEAR).map(([kind, x]) => [`(?:(?:find|show|where's|where is|is there|look for|i need|get|take me to|navigate to)(?: me)? )?(?:the |a |an |some |any )?(?:nearest |closest |nearby )?(?:${x})(?: (?:near me|nearby|around here|close by|near here))?`, () => ({ near: kind })]),
  [`(?:(?:take|bring|get|guide|navigate|(drive|walk|bike|cycle)) (?:me )?(?:to |(?=home|work))|(?:give me |show me |get me |find )?(?:the |me a )?(?:directions|route|way) to |go to |go (?=the )|how do i get to )(.+?)(?: (?:by|on|with the) (${Object.keys(BY).join('|')}))?`, (m) => ({ place: m[2].replace(/^my /, ''), ...((m[3] || m[1]) && { by: BY[m[3] || m[1]] }) })],
].map(([rule, make]) => [new RegExp(`^(?:${rule})$`), make]);

// The whole order has to fit a rule. "Don't stop listening" fits none.
export function command(text) {
  const said = tidy(text), strong = /^\W*ask (?:the )?strong(?:er)?(?: one| ai| model)?[\s,.:;]+(.+)$/is.exec(String(text)), ask = /^\W*ask (?!is\b)(.+)$/is.exec(String(text));
  const other = new RegExp(`^\\W*ask (${MINDS})[\\s,.:;]+(.+)$`, 'is').exec(String(text)); if (other) return { ask: other[2].trim(), who: mindName(other[1]) };
  // An address loses its dots when it is tidied, so this looks at the words as they were said.
  const find = /^\W*(?:please )?(?:(?:search|browse) (?:the )?(?:web|internet|online)(?: for)?|(?:open|go to) (?:the )?(?:website|web page)|browse(?: to| for)?)[\s,:]+(.+?)[\s.?!]*$/is.exec(String(text)); if (find) return { find: find[1] };
  // Only an order when the AI browses for you (soft). Otherwise it stays what it was: a question.
  if (/^(?:please )?look (?:it|this|that) up$/.test(said)) return { find: 'it', soft: true };
  const look = /^\W*(?:please )?(?:look up|find out)[\s,:]+(.+?)[\s.?!]*$/is.exec(String(text)); if (look) return { find: look[1], soft: true };
  for (const [rule, make] of RULES) { const m = rule.exec(said); if (m) return make(m); }
  return strong ? { ask: strong[1].trim(), who: 'strong' } : ask ? { ask: ask[1].trim() } : null;
}
export const isQuestion = (text) => /^(?:what|who|whose|why|how|when|where|which|is|are|was|were|do|does|did|should|will|explain|tell me|define|translate|summari[sz]e|give me|remind me what)\b/.test(tidy(text));
// What an AI may choose from, when you say it in other words. Every line is an order the rules above know.
export const ORDERS = ['start listening', "start listening, don't save", 'stop listening and save', "stop listening, don't save", 'pause', 'go on', 'hide subtitles', 'show subtitles', 'hide word cards', 'show word cards',
  'take me to PLACE', 'drive me to PLACE', 'walk me to PLACE', ...Object.keys(NEAR).map((k) => `find ${k.toLowerCase()}`), 'save this place as NAME', 'stop the route', 'zoom in', 'zoom out', 'new code chat', 'new code chat on COMPUTER', 'open my notes', 'show my last note', 'show my notes about WORDS', 'open maps', 'open web', 'search the web for WORDS', 'open ask', 'stronger answer', 'switch to muse', 'switch to deepseek', 'switch to kimi', 'choose the ai', 'delete this chat', 'open T3 code', 'open approvals', 'open settings', 'show my last note', 'go home', 'go back', 'close the app'];
