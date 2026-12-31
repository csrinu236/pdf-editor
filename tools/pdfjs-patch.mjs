/* One change to pdf.js's worker, used by tools/pdfjs.sh. The browser's own JPEG decoder is many times faster than pdf.js's, but it follows
   the notes inside a JPEG about how it is turned (Exif) and about its colours (ICC). In a PDF these don't count: the PDF itself says both.
   So they are taken out before the browser gets the picture. */
import fs from 'node:fs';
const file = process.argv[2], from = /new ImageDecoder\(\{\s*data,\s*type: "image\/jpeg"/g, s = fs.readFileSync(file, 'utf8');
if (s.match(from)?.length !== 1) throw Error('pdf.js has changed: look for its use of ImageDecoder and adapt tools/pdfjs-patch.mjs');
fs.writeFileSync(file, s.replace(from, 'new ImageDecoder({ data: plainJpeg(data), type: "image/jpeg"') + `
function plainJpeg(data) {
  const keep = [data.subarray(0, 2)];
  let at = 2;
  while (at + 4 <= data.length && data[at] === 0xff && data[at + 1] !== 0xda) {
    if (data[at + 1] === 0xff) { at++; continue; }
    const end = at + 2 + (data[at + 2] << 8 | data[at + 3]);
    if (data[at + 1] !== 0xe1 && data[at + 1] !== 0xe2) keep.push(data.subarray(at, end));
    at = end;
  }
  keep.push(data.subarray(at));
  const out = new Uint8Array(keep.reduce((n, q) => n + q.length, 0));
  at = 0;
  for (const q of keep) { out.set(q, at); at += q.length; }
  return out;
}
`);
