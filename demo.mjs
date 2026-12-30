// A made-up lecture for trying the screens. Nothing here is heard, saved or sent to an AI.
const LECTURE = [
  'Good morning everyone. Today we are looking at how plants make food.',
  'The process is called photosynthesis, and it happens inside chloroplasts.',
  'Light, water and carbon dioxide go in. Sugar and oxygen come out.',
  'So who can tell me why leaves look green?',
  'Right. Remember that the lab report is due on Friday.',
  'Next week we will compare this with how animals release energy.',
];
const CARDS = [
  ['chloroplasts', 'KIND: cue\nTITLE: Chloroplast\nTEXT: The part of a plant cell that turns light into sugar.\nMORE: none\nSOURCE: none\nPICTURE: none'],
  ['green', 'KIND: answer\nTITLE: Why do leaves look green?\nTEXT: Chlorophyll absorbs mostly red and blue light, and reflects more green light to your eyes.\nMORE: In autumn chlorophyll breaks down, so yellow and orange colours that were there all along can show.\nSOURCE: none\nPICTURE: none'],
];
export const makeDemo = ({ stepMs = 2500 } = {}) => () => ({
  makeEar({ onFinal, onPartial }) {
    let i = 0;
    const timer = setInterval(() => {
      const line = LECTURE[Math.floor(i / 2)];
      if (!line) return clearInterval(timer);
      if (i++ % 2) onFinal(line); else onPartial(line.slice(0, line.length / 2));
    }, stepMs / 2);
    return { send() {}, finish: async () => clearInterval(timer) };
  },
  answerer: { free: () => true, async ask(text, { onText } = {}) {
    const latest = /Latest words: (.*)/.exec(text)?.[1] ?? '', asked = text.includes('asks you for help');
    const said = CARDS.find(([w]) => latest.includes(w))?.[1] ?? (asked ? CARDS[1][1] : 'none');
    onText?.(said);
    return said;
  } },
  strong: { busy: () => false, async ask(text, { onText } = {}) {
    await new Promise((r) => setTimeout(r, stepMs));
    const said = 'KIND: answer\nTITLE: Why do leaves look green?\nTEXT: Chlorophyll takes in red and blue light well and green light badly, so more green reaches your eyes.\nMORE: Leaves still use most of the green light they catch.\nThe light bounces around inside the leaf, so much of it is used in the end.\nSOURCE: none\nPICTURE: none';
    onText?.(said);
    return said;
  } },
  noter: { ask: async () => 'label: Biology\n# How plants make food\n\n## Summary\nPlants use light, water and carbon dioxide to make sugar and oxygen.\n\n## Key points\n- It happens inside chloroplasts.\n\n## To do\n- Lab report, due Friday' },
});
