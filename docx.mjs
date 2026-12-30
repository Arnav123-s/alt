// Writes a simple Word document. A .docx is a zip of small text files, so this needs no extra packages.
import { crc32 } from 'node:zlib';

function zip(files) {
  const parts = [], index = [];
  let at = 0;
  for (const [name, text] of files) {
    const n = Buffer.from(name), data = Buffer.from(text, 'utf8'), info = Buffer.alloc(26);
    info.writeUInt16LE(20, 0); info.writeUInt16LE(0x0800, 2); info.writeUInt16LE(0x21, 8); // zip 2.0, UTF-8 names, 1 Jan 1980
    info.writeUInt32LE(crc32(data), 10); info.writeUInt32LE(data.length, 14); info.writeUInt32LE(data.length, 18); info.writeUInt16LE(n.length, 22);
    const end = Buffer.alloc(14); end.writeUInt32LE(at, 10);
    index.push(Buffer.from('PK\x01\x02\x14\x00', 'latin1'), info, end, n);
    parts.push(Buffer.from('PK\x03\x04', 'latin1'), info, n, data);
    at += 30 + n.length + data.length;
  }
  const list = Buffer.concat(index), last = Buffer.alloc(22);
  last.write('PK\x05\x06', 'latin1'); last.writeUInt16LE(files.length, 8); last.writeUInt16LE(files.length, 10); last.writeUInt32LE(list.length, 12); last.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, list, last]);
}

// Takes our own notes format: "#" headings, "-" points and **bold**.
export function asDocx(markdown) {
  const safe = (t) => t.replace(/[^\t\n\x20-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const run = (t, look = '') => `<w:r><w:rPr>${look}</w:rPr><w:t xml:space="preserve">${safe(t)}</w:t></w:r>`;
  const body = markdown.split(/\r?\n/).filter((l) => l.trim()).map((l) => {
    const [, marks, title] = l.match(/^(#{1,3}) (.*)/) ?? [];
    if (marks) return `<w:p><w:pPr><w:spacing w:before="240" w:after="80"/></w:pPr>${run(title, `<w:b/><w:sz w:val="${36 - marks.length * 4}"/>`)}</w:p>`;
    const text = l.replace(/^- /, '\u2022 ');
    return `<w:p><w:pPr><w:spacing w:after="80"/></w:pPr>${text.split(/\*\*(.+?)\*\*/).map((t, i) => (t ? run(t, i % 2 ? '<w:b/>' : '') : '')).join('')}</w:p>`;
  }).join('');
  const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n', office = 'http://schemas.openxmlformats.org';
  return zip([
    ['[Content_Types].xml', `${xml}<Types xmlns="${office}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`],
    ['_rels/.rels', `${xml}<Relationships xmlns="${office}/package/2006/relationships"><Relationship Id="rId1" Type="${office}/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`],
    ['word/document.xml', `${xml}<w:document xmlns:w="${office}/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`],
  ]);
}
