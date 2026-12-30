// A web page as words: its title, its text and its links. No pictures, no scripts, nothing of the page is ever run.
const SKIP = new Set(['svg', 'template', 'nav', 'footer', 'aside', 'button', 'select', 'video', 'audio', 'canvas', 'dialog', 'object', 'math']), RAW = new Set(['script', 'style', 'noscript', 'iframe', 'textarea', 'title']);
const BLOCK = new Set(['p', 'div', 'section', 'article', 'main', 'ul', 'ol', 'table', 'tr', 'blockquote', 'pre', 'figure', 'figcaption', 'header', 'dl', 'dt', 'dd', 'hr', 'address', 'details', 'summary']);
const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '-', mdash: '-', hellip: '...', lsquo: "'", rsquo: "'", ldquo: '"', rdquo: '"', bull: '-', middot: '-', copy: '(c)', eacute: 'é', deg: '°', euro: '€', pound: '£', times: 'x', laquo: '"', raquo: '"', shy: '' };
export const decode = (t) => t.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,8});/gi, (all, k) => { if (k[0] !== '#') return NAMED[k.toLowerCase()] ?? all; const n = /^#x/i.test(k) ? parseInt(k.slice(2), 16) : Number(k.slice(1)); return n > 31 && n < 0x110000 && !(n >= 0xd800 && n < 0xe000) ? String.fromCodePoint(n) : ' '; });
const one = (t) => decode(t.replace(/<[^>]{0,2000}>/g, ' ')).replace(/\s+/g, ' ').trim(), MOST = 60_000, LINKS = 60, GAP = '\u0001'; // only a heading gets an empty line: the lens has seven rows
// The address of a link, always the locked kind (https), or nothing.
export function address(to, from) { try { const u = new URL(decode(String(to).trim()), from); if (u.protocol === 'http:') u.protocol = 'https:'; return u.protocol === 'https:' && !u.port && !u.username && u.hostname.includes('.') ? u.href.split('#')[0] : ''; } catch { return ''; } }
// Where a tag ends. A quote only counts right after "=", as in browsers.
function tagEnd(html, i) {
  let quote = '', last = '';
  for (; i < html.length; i++) { const c = html[i]; if (quote) { if (c === quote) { quote = ''; last = c; } } else if (c === '>') return i; else if ((c === '"' || c === "'") && last === '=') quote = c; else if (c > ' ') last = c; }
  return -1;
}
// The page is walked once, from start to end, however it is made: a page made to be slow must not hold up the computer.
function* parts(html) {
  for (let i = 0; i < html.length;) {
    const lt = html.indexOf('<', i);
    if (lt !== i) { yield { text: html.slice(i, lt < 0 ? undefined : lt) }; if (lt < 0) return; i = lt; }
    if (html.startsWith('<!--', i)) { const end = html.indexOf('-->', i + 4); if (end < 0) return; i = end + 3; continue; }
    const head = /^<(\/?)([a-z][a-z0-9-]{0,40}|[!?])/i.exec(html.slice(i, i + 44));
    if (!head) { yield { text: '<' }; i++; continue; }
    const end = tagEnd(html, i + head[0].length); if (end < 0) return;
    const name = head[2].toLowerCase(), close = !!head[1], more = html.slice(i + head[0].length, end); i = end + 1;
    if (/[!?]/.test(name)) continue;
    // What is inside these is not made of tags.
    if (!close && RAW.has(name)) { const stop = new RegExp(`</${name}`, 'gi'); stop.lastIndex = i; const at = stop.exec(html)?.index ?? html.length; if (name === 'title') yield { title: html.slice(i, Math.min(at, i + 500)) }; i = at; continue; }
    yield { name, close, more, alone: more.trimEnd().endsWith('/') };
  }
}
export function reader(html, url) {
  let title = '';
  // inside: only what lies in the main part. all: also menus and the like, for a page that is little else.
  const read = ({ inside, all }) => {
    let out = '', depth = 0, box = 0, skip = '', deep = 0, link = null; const links = [], known = new Set();
    for (const { text, title: t, name, close, more, alone } of parts(html)) {
      if (t !== undefined) { title ||= one(t); continue; }
      if (out.length > MOST) break;
      if (text !== undefined) { if (skip || (inside && !depth)) continue; const w = text.slice(0, MOST).replace(/\s+/g, ' '); out += w; if (link && link.label.length < 300) link.label += w.slice(0, 300); continue; }
      if (skip) { if (name === skip && !alone) { deep += close ? -1 : 1; if (!deep) skip = ''; } continue; }
      if (!close && !alone && SKIP.has(name) && !all) { skip = name; deep = 1; continue; }
      if (name === 'article' || name === 'main') depth = Math.max(0, depth + (close ? -1 : 1));
      // Some pages say it on a plain box instead.
      if (name === 'div' && !alone) { if (box) { box += close ? -1 : 1; if (!box) depth = Math.max(0, depth - 1); } else if (!close && /\srole\s*=\s*["']?main\b/i.test(more)) { box = 1; depth++; } }
      if (inside && !depth) continue;
      if (link && (BLOCK.has(name) || /^(?:h[1-6]|br|li)$/.test(name))) link.label += ' ';
      if (/^h[1-6]$/.test(name)) out += close ? '\n' : `\n${GAP}`; else if (name === 'li') out += close ? '' : '\n- '; else if (name === 'br') out += '\n'; else if (name === 'td' || name === 'th') out += '  '; else if (BLOCK.has(name)) out += '\n';
      if (name !== 'a') continue;
      if (link) { const label = decode(link.label).replace(/\s+/g, ' ').trim(); if (label.length > 1 && !known.has(link.url) && links.length < LINKS) { known.add(link.url); links.push({ label: label.length > 120 ? `${label.slice(0, 117)}...` : label, url: link.url }); } link = null; }
      if (!close) { const to = more.match(/\shref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i), u = to && address((to[1] ?? to[2] ?? to[3]).slice(0, 2000), url); if (u && u !== url) link = { url: u, label: '' }; }
    }
    return { links, text: decode(out).replace(/[^\S\n]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n- ?(?=\n)/g, '\n').replace(/\n+/g, '\n').replaceAll(`${GAP} `, GAP).replace(/\n?\u0001[\n\u0001]*/g, '\n\n').trim() };
  };
  let got = read({ inside: true });
  if (got.text.length < 400) got = read({});
  if (got.text.length < 100) got = read({ all: true });
  return { title: title || new URL(url).hostname, text: got.text, links: got.links };
}
