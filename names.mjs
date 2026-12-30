// Works out which AI you are talking to from the name you say first.
// Plain rules, no AI: instant, and it uses none of your plans.
const HEY = String.raw`(?:(?:hey|hi|ok|okay|ask|tell)[\s,]+)`;
const END = String.raw`(?:\s*[,:;.!?]+\s*|\s+|$)`;
const MARK = String.raw`(?:\s*[,:;.!?]+\s*|$)`;
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '[\\s-]+');

// `called` names always count. `calledCarefully` names are ordinary words
// ("dot", "muse"), so they need "hey" before them or a comma after them.
export function pickName(text, agents) {
  const said = String(text).trim();
  const words = said.replace(/^hey[\s,]+even[\s,.!?]+/i, '');
  const names = agents.flatMap((agent) => [
    ...(agent.called ?? []).map((name) => ({ agent, name, careful: false })),
    ...(agent.calledCarefully ?? []).map((name) => ({ agent, name, careful: true })),
  ]).sort((a, b) => b.name.length - a.name.length);
  for (const { agent, name, careful } of names) {
    const n = escape(name);
    const rule = careful ? `^(?:${HEY}${n}${END}|${n}${MARK})` : `^${HEY}?${n}${END}`;
    const found = words.match(new RegExp(rule, 'i'));
    if (found) return { agent, text: words.slice(found[0].length).trim() };
  }
  return { agent: null, text: said };
}

// Short, plain text for a small green screen.
export function lensText(text, max = 600) {
  const clean = String(text).replace(/[*`]|^#+\s*/gm, '').replace(/\n{3,}/g, '\n\n').trim();
  return clean.length <= max ? clean : `${clean.slice(0, max).replace(/\s+\S*$/, '')}... (rest is in G2 Hub)`;
}
