'use strict';
/* A smaller file: pictures get no more detail than one can see, things that are in the file twice are kept once, and everything is packed tightly. */

const SIZES = {mail: {dpi: 150, quality: .75}, tiny: {dpi: 100, quality: .6}};
async function shrink(bytes, {dpi, quality}, tell = () => {}) {
  const doc = await PDFDocument.load(bytes, {updateMetadata: false}), seen = await openPdf({data: bytes.slice()}), ctx = doc.context, done = new Map();
  try {
    for (let n = 1; n <= seen.numPages; n++) {
      tell(n, seen.numPages);
      const pg = await seen.getPage(n);
      for (const l of (await marksOf(pg)).layers) {
        if (l.mask || !l.id) continue;             // stencils and tiny pictures are small already
        const src = await photoSource(pg, l), m = /^(\d+)R(\d*)$/.exec((l.id.startsWith('g_') ? pg.commonObjs : pg.objs).get(l.id)?.ref || '');
        if (!m) continue;
        const ref = PDFRef.of(+m[1], +m[2]), old = done.get(ref)?.old || ctx.lookup(ref), k = Math.min(1, Math.max(Math.hypot(l.m[0], l.m[1]) / l.W, Math.hypot(l.m[2], l.m[3]) / l.H) * dpi / 72);
        if (!(old instanceof PDFLib.PDFRawStream) || done.get(ref)?.k >= k * .95) continue;   // shown before, and not smaller than here
        done.set(ref, {k, old});
        const small = await smallPicture(ctx, src, old, k > .8 ? 1 : k, quality);      // a little less detail is not worth a blurred picture
        ctx.assign(ref, small || old);
      }
      pg.cleanup();
    }
  } finally { seen.loadingTask.destroy(); }
  once(ctx);
  const plain = await doc.save({updateFieldAppearances: false}), {out, said} = await qpdf(plain, '--object-streams=generate', '--recompress-flate', '--compression-level=9');
  if (!out) console.warn(said);
  return [bytes, plain, ...(out ? [out] : [])].reduce((a, b) => b.length < a.length ? b : a);
}

async function smallPicture(ctx, src, old, k, quality) {   // null if it doesn't get smaller
  const get = q => ctx.lookup(old.dict.get(N(q))), weigh = s => s.getContentsSize();
  if (get('BitsPerComponent')?.asNumber?.() === 1) return null;   // black and white has its own, better packing
  const w0 = src.displayWidth || src.width, h0 = src.displayHeight || src.height, w = Math.max(1, Math.round(w0 * k)), h = Math.max(1, Math.round(h0 * k)), c = document.createElement('canvas'), x = c.getContext('2d', {willReadFrequently: true});
  let from = src;
  for (let a = w0, b = h0; a > w * 2 && b > h * 2;) {      // half by half, or thin lines get lost
    a = Math.ceil(a / 2); b = Math.ceil(b / 2);
    const t = document.createElement('canvas'), y = t.getContext('2d');
    t.width = a; t.height = b; y.imageSmoothingQuality = 'high'; y.drawImage(from, 0, 0, a, b); from = t;
  }
  c.width = w; c.height = h; x.imageSmoothingQuality = 'high'; x.drawImage(from, 0, 0, w, h);
  const im = x.getImageData(0, 0, w, h), d = im.data, n = w * h, info = {Type: 'XObject', Subtype: 'Image', Width: w, Height: h, BitsPerComponent: 8, ...(get('Interpolate')?.asBoolean?.() && {Interpolate: true})};
  let grey = true, solid = true;
  for (let i = 0; i < d.length; i += 4) { if (d[i + 3] !== 255) solid = false; if (Math.abs(d[i] - d[i + 1]) > 2 || Math.abs(d[i] - d[i + 2]) > 2) grey = false; }
  let veil = null, before = weigh(old);
  if (!solid) {
    const a = new Uint8Array(n);
    for (let i = 0; i < n; i++) { a[i] = d[i * 4 + 3]; if (!a[i]) d.fill(255, i * 4, i * 4 + 3); d[i * 4 + 3] = 255; }
    veil = ctx.flateStream(a, {...info, ColorSpace: 'DeviceGray'});
    x.putImageData(im, 0, 0);
    const s = get('SMask'); if (s instanceof PDFLib.PDFRawStream) before += weigh(s);
  }
  const jpg = ctx.stream(new Uint8Array(await (await new Promise(r => c.toBlob(r, 'image/jpeg', quality))).arrayBuffer()), {...info, ColorSpace: 'DeviceRGB', Filter: 'DCTDecode'}), f = get('Filter'), last = nameOf(f instanceof PDFArray ? ctx.lookup(f.get(f.size() - 1)) : f);
  let best = jpg;
  if (last !== 'DCTDecode' && last !== 'JPXDecode') {      // a drawing or a screenshot: exact, unless a JPG is a lot smaller
    const q = grey ? 1 : 3, out = new Uint8Array(n * q);
    for (let i = 0; i < n; i++) for (let j = 0; j < q; j++) out[i * q + j] = d[i * 4 + j];
    const exact = ctx.flateStream(out, {...info, ColorSpace: grey ? 'DeviceGray' : 'DeviceRGB'});
    if (weigh(exact) < weigh(jpg) * 2) best = exact;
  }
  if (weigh(best) + (veil ? weigh(veil) : 0) > before * .9) return null;
  if (veil) best.dict.set(N('SMask'), ctx.register(veil));
  return best;
}

function once(ctx) {           // the same picture or font stored several times, as on pages that were put together: keep one
  for (let round = 0; round < 2; round++) {               // in the second round pictures whose masks turned out to be the same
    const first = new Map(), same = new Map();
    for (const [ref, o] of ctx.enumerateIndirectObjects()) {
      if (!(o instanceof PDFLib.PDFRawStream) || o.contents.length < 200 || nameOf(o.dict.get(N('Type'))) === 'XRef') continue;
      const key = o.dict.toString() + o.contents.length, list = first.get(key) || first.set(key, []).get(key), twin = list.find(([, q]) => q.contents.every((v, i) => v === o.contents[i]));
      if (twin) same.set(ref, twin[0]); else list.push([ref, o]);
    }
    if (!same.size) return;
    const change = o => {
      if (o instanceof PDFLib.PDFRawStream) o = o.dict;
      if (o instanceof PDFDict) for (const [k, v] of o.entries()) { if (same.has(v)) o.set(k, same.get(v)); else if (!(v instanceof PDFRef)) change(v); }
      else if (o instanceof PDFArray) for (let i = 0; i < o.size(); i++) { const v = o.get(i); if (same.has(v)) o.set(i, same.get(v)); else if (!(v instanceof PDFRef)) change(v); }
    };
    for (const [, o] of ctx.enumerateIndirectObjects()) change(o);
    for (const ref of same.keys()) ctx.delete(ref);
  }
}
const sizeText = n => n < 1e6 ? Math.max(1, Math.round(n / 1e3)) + ' KB' : (n / 1e6).toFixed(n < 1e7 ? 1 : 0) + ' MB';
