// Turns a view into Even's screen boxes (576x288, at most 8 of them).
// Three rules keep it calm. One bright thing at a time, the rest dim. Screens of one kind share
// the same boxes, so moving about only changes words and the lens does not flicker. Even's own
// list redraws the page and never says where you are, so our lists are plain text.
import { getTextWidth, pxTruncate } from '@evenrealities/pretext';
import { lineCount, ROOM } from './core.mjs';
import { MAP, PARTS } from './minimap.mjs';
const W = 576, H = 288, ROW = 27, TOP = 36, BODY = TOP + ROW, DIM = 2, BRIGHT = 4;
// Text that fills a row to the last pixel wraps on the lens, so rows made with spaces stop a little short.
const SPARE = 10;
const tall = (rows) => rows * ROW + 8;
const text = (id, name, x, y, w, h, content, more) => ({ containerID: id, containerName: name, xPosition: x, yPosition: y, width: w, height: h, content: content || ' ', paddingLength: 4, isEventCapture: 0, textColor: BRIGHT, ...more });
// Road signs can be long: cut whole words until it fits, so the lens never shows a scroll bar.
const fit = (t, width, rows) => { let s = t; while (lineCount(s, { width: width - 8 }) > rows && s.includes(' ')) s = s.slice(0, s.lastIndexOf(' ')); return s === t ? t : `${s.replace(/\s+\S*$/, '')}...`; };
const dim = { textColor: DIM }, edge = { borderWidth: 1, borderColor: 6, borderRadius: 10 };
// The lens has no centre or right side for text, so spaces push it there.
const push = (t, width, part) => ' '.repeat(Math.max(0, Math.floor((width - getTextWidth(t)) * part / getTextWidth(' ')))) + t;
export const centre = (t, width) => push(t, width, 0.5);

// Your place in a list: every row dim, and yours bright on a second layer in the same spot.
function rows(v, x, y, w, count) {
  const from = Math.max(0, Math.min(v.pick - Math.floor(count / 2), v.items.length - count)), wide = w - 8 - 15 - SPARE;
  const line = (it) => { const mark = it.mark ?? '', t = pxTruncate(it.label, wide - (mark ? getTextWidth(mark) + 10 : 0)); return mark ? t + push(mark, wide - getTextWidth(t), 1) : t; };
  const all = v.items.slice(from, from + count).map((it, i) => (from + i === v.pick ? ['', `> ${line(it)}`] : [`   ${line(it)}`, '']));
  return [text(3, 'rows', x, y, w, tall(count), all.map((r) => r[0]).join('\n'), dim), text(4, 'picked', x, y, w, tall(count), all.map((r) => r[1]).join('\n').trimEnd())];
}

export function draw(v, layout) {
  // An empty box takes the touches. The glasses bounce that box a little on every swipe, so it must never hold words.
  // Left and right share the top line: the right side always shows whole, and the left gets what remains.
  const right = pxTruncate(v.right, 270), left = pxTruncate(v.header, W - 8 - (right ? getTextWidth(right) + SPARE + 15 : 0));
  const top = [text(1, 'touch', 0, 0, W, TOP, ' ', { isEventCapture: 1 }), text(2, 'header', 0, 0, W, TOP, right ? left + push(right, W - 8 - SPARE - getTextWidth(left), 1) : left, dim)];
  if (v.map) return map(v, top);
  // Names and road signs from the map can be any length: a box that overflows gets a scroll bar on the lens.
  const about = (width) => pxTruncate(v.about, width - 8 - SPARE), body = (width, rows) => fit(v.body, width, rows);
  const page = (...more) => ({ containerTotalNum: top.length + more.length, textObject: [...top, ...more] });
  if (v.now) return now(v, top);
  if (v.drawing) return drawing(v, top);
  if (v.chat) return page(...chat(v));
  if (v.buttons) return page(text(5, 'about', 0, TOP, W, tall(1), about(W), dim), text(6, 'body', 0, BODY, W, tall(6), body(W, 6)), ...v.items.map((it, i, all) => {
    const w = Math.floor((W - 8 * (all.length - 1)) / all.length), on = i === v.pick;
    return text(10 + i, `button${i}`, i * (w + 8), H - 42, w, 40, centre(on ? `> ${it.label}` : it.label, w - 12), { ...edge, textColor: on ? BRIGHT : DIM });
  }));
  if (!v.items.length) return page(text(5, 'about', 0, TOP, W, tall(1), about(W), dim), text(6, 'body', 0, BODY, W, tall(7), body(W, 7)));
  if (layout === 'phone') return page(text(5, 'about', 0, TOP, W, tall(1), about(W), dim), text(6, 'body', 0, BODY, W, tall(3), body(W, 3)), ...rows(v, 0, H - tall(4), W, 4));
  const x = 212;
  return page(...rows(v, 0, TOP, x - 12, 8), text(5, 'about', x, TOP, W - x, tall(1), about(W - x), dim), text(6, 'body', x, BODY, W - x, tall(7), body(W - x, 7)));
}

// A drawing that came with an answer: four pictures side by side, below the top line.
export const DRAWING = { width: 504, height: 252, x: 36, y: TOP };
function drawing(v, top) {
  const w = DRAWING.width / 2, h = DRAWING.height / 2;
  return { containerTotalNum: top.length + 4, textObject: top, imageObject: [0, 1, 2, 3].map((i) => ({ containerID: 30 + i, containerName: `draw${i}`, xPosition: DRAWING.x + (i % 2) * w, yPosition: DRAWING.y + (i >> 1) * h, width: w, height: h })) };
}

// All in the lower half: words left, street map right. The upper half stays empty, so you see the road (the user, 2026-12-29).
// The turn is dim while it is far away and lights up when it comes near.
// Or all of it on one side, if you like the other half of the lens empty: words above the map, time and distance beside it.
const COLUMN = 300;
// With the still arrow or few words, they stand right beside it, or on one side right above it, so one look takes in both and none is up at the road.
function map({ map: m }, top) {
  const beside = (t, width) => (m.beside && m.side !== 'left' && t && lineCount(t, { width: width - 8 - SPARE }) === 1 ? push(t, width - 8 - SPARE, 1) : t);
  const low = (t, width) => (m.beside && !m.when && lineCount(t, { width: width - 8 }) === 1 ? `\n${t}` : t);
  if (m.side === 'left' || m.side === 'right') {
    const x = m.side === 'left' ? 0 : W - COLUMN, y = H - MAP.height - 4 * ROW - 8, mapX = m.side === 'left' ? 0 : W - MAP.width, footX = m.side === 'left' ? MAP.width : x;
    const boxes = [...top, text(3, 'when', x, y, COLUMN, tall(1), beside(pxTruncate(m.when, COLUMN - 8 - SPARE), COLUMN), dim), text(4, 'step', x, y + ROW, COLUMN, tall(2), low(beside(fit(m.step, COLUMN, 2), COLUMN), COLUMN), m.far ? dim : {}), text(5, 'then', x, y + 3 * ROW, COLUMN, tall(1), beside(pxTruncate(m.then, COLUMN - 8 - SPARE), COLUMN), dim),
      text(6, 'foot', footX, H - tall(4), COLUMN - MAP.width, tall(4), m.foot.split(/ {3,}/).map((t) => pxTruncate(t, COLUMN - MAP.width - 8)).join('\n'), dim)];
    return { containerTotalNum: boxes.length + PARTS, textObject: boxes, imageObject: [...Array(PARTS)].map((_, i) => ({ containerID: 20 + i, containerName: `map${i}`, xPosition: mapX, yPosition: H - MAP.height + i * MAP.height / PARTS, width: MAP.width, height: MAP.height / PARTS })) };
  }
  const w = W - MAP.width - 8, boxes = [...top, text(3, 'when', 0, H - 8 - 5 * ROW, w, tall(1), beside(pxTruncate(m.when, w - 8 - SPARE), w), dim), text(4, 'step', 0, H - 8 - 4 * ROW, w, tall(2), low(beside(fit(m.step, w, 2), w), w), m.far ? dim : {}), text(5, 'then', 0, H - 8 - 2 * ROW, w, tall(1), beside(pxTruncate(m.then, w - 8 - SPARE), w), dim), text(6, 'foot', 0, H - tall(1), w, tall(1), beside(pxTruncate(m.foot, w - 8 - (m.beside ? SPARE : 0)), w), dim)];
  return { containerTotalNum: boxes.length + PARTS, textObject: boxes, imageObject: [...Array(PARTS)].map((_, i) => ({ containerID: 20 + i, containerName: `map${i}`, xPosition: W - MAP.width, yPosition: H - MAP.height + i * MAP.height / PARTS, width: MAP.width, height: MAP.height / PARTS })) };
}

// Listen: answers over the whole width, film subtitles in a frame below. A word card takes the top line for some seconds. The boxes
// never change while it runs, so the lens never draws the page again. Both subtitle rows are one box: as two, sent one after the
// other, the same line stood there twice for a moment at every new row. Hiding the subtitles gives their room to the answers.
// Subtitle rows all start at one spot. The block is in the middle, not each row: a row centred by itself slides sideways
// with every new word, just while you read it.
const SUBS = { width: ROOM.words.width + 2 * 9 + SPARE, height: 2 * ROW + 12 };
function now(v, [touch, header]) {
  const n = v.now;
  if (v.dark) return { containerTotalNum: 2, textObject: [touch, header] };
  const mark = n.mark, title = pxTruncate(n.title, W - 8 - SPARE - (mark ? getTextWidth(mark) + 20 : 0)), y = TOP + ROW;
  const all = [touch, text(2, 'header', 0, 0, W, tall(2), n.cue || header.content, n.cue ? {} : dim), text(3, 'question', 0, y, W, tall(1), mark ? title + push(mark, W - 8 - SPARE - getTextWidth(title), 1) : title, dim),
    text(4, 'answer', 0, y + ROW, W, tall(n.subs ? ROOM.answer.rows : ROOM.answerTall.rows), n.answer.trimEnd(), n.old ? dim : {}),
    ...(n.subs ? [text(7, 'subtitles', (W - SUBS.width) / 2, H - SUBS.height, SUBS.width, SUBS.height, n.subs[1] && `${n.subs[0] || ' '}\n${n.subs[1]}`, { ...edge, paddingLength: 5 })] : [])];
  return { containerTotalNum: all.length, textObject: all };
}

// A chat: your words in a bubble on the right, made exactly as wide as they are, and a quiet line
// at the bottom that says what a tap does. While you speak, your words are the bright thing.
function chat(v) {
  const LINE = 40, out = [], { said, bar } = v.chat;
  // While you speak, the box keeps one size so new words do not redraw the screen.
  if (said) out.push(text(5, 'said', W - 460, TOP, 460, H - TOP - LINE - 6, said, { ...edge, paddingLength: 8 }));
  const asked = v.chat.asked && pxTruncate(v.chat.asked, 440);
  if (asked) { const w = Math.ceil(getTextWidth(asked)) + 18; out.push(text(3, 'asked', W - w, TOP, w, LINE, asked, { ...edge, paddingLength: 5, ...dim })); }
  const y = asked ? TOP + LINE + 4 : TOP;
  if (!said) out.push(text(6, 'body', 0, y, W, H - LINE - 4 - y, v.body, { paddingLength: 8, ...(v.quiet && dim) }));
  // In Ask the bar has a frame, like the line you type in: it is also where your words appear, so speaking never draws the page again.
  if (v.chat.box) return [...out, text(4, 'bar', 0, H - LINE, W, LINE, v.chat.hears ? bar : centre(bar, W - 20), { ...edge, paddingLength: 5, ...(!v.chat.hears && dim) })];
  return [...out, text(4, 'bar', 0, H - tall(1), W, tall(1), centre(bar, W - 8), said ? {} : dim)];
}
