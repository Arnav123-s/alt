// Drawings an AI makes for an answer: what it is told, and what is let through.
export const LENS = `a small SVG. The lens is 560 wide and 280 high and shows one color on black: start with <svg viewBox="0 0 560 280">, use only white lines (stroke-width 3, fill none) and white text of font-size 24. At most 10 labels of at most 10 letters, each at least 15 away from every line and from other labels, and everything between 10 and 550 across and 25 and 265 down.`;

// For Listen: the answer is already on the lens, so a drawing never makes anybody wait for it.
export const sketch = ({ title, text, more, picture }) => `This is a drawing job. Do not answer anything, do not search, and do not use your card form. Draw what makes this answer easier to understand.
Question: ${title}
Answer: ${[text, more].filter(Boolean).join(' ')}
The drawing should show: ${picture}
Reply with nothing but one field, DRAWING: ${LENS}
Shapes and numbers in it must be right: work out the points of a graph before you draw it. If a drawing would not help, reply: DRAWING: none`;

// A drawing is only ever shown as a picture, where nothing in it can run or load. This keeps it small and simple too.
export function readDrawing(said) {
  const svg = /^\s*\**DRAWING\**:[\s`]*(?:svg\s*)?(<svg[\s\S]*?<\/svg>)/im.exec(said ?? '')?.[1];
  if (!svg || svg.length > 12_000 || /<(?!\/?(?:svg|g|defs|marker|title|path|line|rect|circle|ellipse|polyline|polygon|text|tspan)\b)|\son\w+\s*=|href|url\(\s*['"]?(?!#)|@import|<!/i.test(svg)) return '';
  const box = /viewBox\s*=\s*["']([\d.\s,-]+)["']/i.exec(svg)?.[1] ?? '0 0 560 280';
  return svg.replace(/^<svg[^>]*>/i, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}" width="560" height="280" fill="none" stroke-linecap="round" font-family="sans-serif">`).replace(/<text(?![^>]*\sfill=)/gi, '<text fill="white"');
}
