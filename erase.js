'use strict';
/* Taking out what a picture shows under an edit or a white-out. The spot is painted over in the picture itself, and the page gets that new
   picture in place of the old one, which then leaves the file. The rest of the page stays as it is: text can still be selected. */

const boxAt = (x, y, w, h, r) => extent([[0, 0], [w, 0], [0, h], [w, h]].map(q => { const [a, b] = rot(...q, r); return [x + a, y + b]; }));
const meet = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
const holds = (a, b) => a[0] <= b[0] && a[1] <= b[1] && a[2] >= b[2] && a[3] >= b[3];
function boxOf(o) {
  if (o.w != null) return boxAt(o.x, o.y, o.w, o.h, o.r);
  if (o.p) { const e = extent([[o.p[0], o.p[1]], [o.p[2], o.p[3]]]); return boxAt(o.x + rot(e[0], e[1], o.r)[0], o.y + rot(e[0], e[1], o.r)[1], e[2] - e[0] + 1, e[3] - e[1] + 1, o.r); }
  const rows = (o.text || '').split('\n');
  return boxAt(o.x, o.y, Math.max(...rows.map(s => textWidth(o, s))), rows.length * o.size * 1.2, o.r);
}

/* What has to be painted over on a page: [{id, r, color, parts, layers, stuck}]. layers are the pictures under it; stuck means that
   something else is under it too, which can't be taken out like this. */
function spotsOf(p, lines, veiled, {layers = [], shapes = [], rules = []}) {
  const out = [];
  for (const [n, o] of p.objs.entries()) {
    const white = o.t === 'white';
    if (!white && !(o.cover && o.line != null && (lines[o.line]?.ocr || veiled.has(lines[o.line])))) continue;
    const r = white ? o.r : o.cover.r, parts = white ? [{x: o.x, y: o.y, w: o.w, h: o.h}] : o.cover.parts, boxes = parts.map(q => boxAt(q.x, q.y, q.w, q.h, r));
    const under = b => boxes.some(q => meet(q, b));
    out.push({id: o.id, r, parts, color: white ? o.color : o.cover.color, shade: white ? o.shade && (() => shadeCanvas(o.shade, [0, 0, 1, 1], o.w, o.h)) : o.cover.shade && (q => shadePart(o.cover, q)), layers: layers.filter(l => under(l.box)),
      stuck: shapes.some(s => under(s.box) && !(s.rect && boxes.every(q => holds(s.box, q)))) || (white && (rules.some(under)     // a filled box all around it is only its background
        || p.objs.slice(0, n).some(q => !['hl', 'white', 'gone'].includes(q.t) && (q.t !== 'text' || q.text.trim()) && under(boxOf(q)))))});   // something the user put there first
  }
  return out;
}

async function layerPixels(pg, l) {
  if (!l.mask) return photoSource(pg, l);
  if (l.id) return photoSource(pg, l);
  const d = l.data;
  if (d.bitmap || !d.data) return d.bitmap || d;
  const im = new ImageData(d.width, d.height), row = (d.width + 7) >> 3, c = document.createElement('canvas');
  for (let y = 0, i = 3; y < d.height; y++) for (let x = 0; x < d.width; x++, i += 4) im.data[i] = d.data[y * row + (x >> 3)] >> (7 - (x & 7)) & 1 ? 0 : 255;
  c.width = d.width; c.height = d.height;
  c.getContext('2d').putImageData(im, 0, 0);
  return c;
}
async function cleanPicture(doc, pg, l, dict, spots) {   // the picture without what is under the spots, as an object for the PDF
  const ctx = doc.context, get = k => dict && ctx.lookup(dict.get(N(k))), src = await layerPixels(pg, l), w = src.displayWidth || src.width, h = src.displayHeight || src.height;
  const c = document.createElement('canvas'), x = c.getContext('2d', {willReadFrequently: true}), mul = pdfjsLib.Util.transform, clear = l.mask || get('SMask') || get('Mask');
  c.width = w; c.height = h;
  x.drawImage(src, 0, 0);
  const at = new DOMMatrix(mul(l.m, [1 / w, 0, 0, -1 / h, 0, 1])).inverse();   // from the page's points to the picture's pixels
  for (const s of spots) for (const q of s.parts) {
    x.setTransform(at.translate(q.x, q.y).rotate(s.r));
    x.fillStyle = s.color;
    x[clear ? 'clearRect' : 'fillRect'](0, 0, q.w, q.h);     // a layer that can be seen through gets a hole
    if (s.shade && !clear) x.drawImage(s.shade(q), 0, 0, q.w, q.h);
  }
  x.setTransform(1, 0, 0, 1, 0, 0);
  const d = x.getImageData(0, 0, w, h).data, n = w * h, info = {Type: 'XObject', Subtype: 'Image', Width: w, Height: h, ...(get('Interpolate')?.asBoolean?.() && {Interpolate: true})};
  const bits = on => { const row = (w + 7) >> 3, out = new Uint8Array(row * h); for (let y = 0, i = 0; y < h; y++) for (let a = 0; a < w; a++, i += 4) if (on(i)) out[y * row + (a >> 3)] |= 128 >> (a & 7); return out; };
  if (l.mask) return ctx.flateStream(bits(i => d[i + 3] < 128), {...info, ImageMask: true, BitsPerComponent: 1});
  let grey = true, solid = true;
  for (let i = 0; i < d.length; i += 4) { if (d[i] !== d[i + 1] || d[i] !== d[i + 2]) grey = false; if (d[i + 3] !== 255) solid = false; }
  if (!solid) { const a = new Uint8Array(n); for (let i = 0; i < n; i++) a[i] = d[i * 4 + 3]; info.SMask = ctx.register(ctx.flateStream(a, {Type: 'XObject', Subtype: 'Image', Width: w, Height: h, ColorSpace: 'DeviceGray', BitsPerComponent: 8})); }
  if (grey && get('BitsPerComponent')?.asNumber?.() === 1) return ctx.flateStream(bits(i => d[i] > 127), {...info, ColorSpace: 'DeviceGray', BitsPerComponent: 1});
  const f = get('Filter'), kind = nameOf(f instanceof PDFArray ? ctx.lookup(f.get(f.size() - 1)) : f);
  if (kind === 'DCTDecode' || kind === 'JPXDecode') {
    const b = await new Promise(r => c.toBlob(r, 'image/jpeg', .92));
    return ctx.stream(new Uint8Array(await b.arrayBuffer()), {...info, ColorSpace: 'DeviceRGB', BitsPerComponent: 8, Filter: 'DCTDecode'});
  }
  const k = grey ? 1 : 3, out = new Uint8Array(n * k);
  for (let i = 0; i < n; i++) for (let j = 0; j < k; j++) out[i * k + j] = d[i * 4 + j];
  return ctx.flateStream(out, {...info, ColorSpace: grey ? 'DeviceGray' : 'DeviceRGB', BitsPerComponent: 8});
}
