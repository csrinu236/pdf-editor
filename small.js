'use strict';
/* A smaller file: pictures get no more detail than one can see, things that are in the file twice are kept once, and everything is packed tightly. */

const SIZES = {mail: {dpi: 150, quality: .75}, tiny: {dpi: 100, quality: .6}};
async function eachPicture(doc, bytes, tell, work) {   // work(ref, old, src, full) for each picture that is stored in the PDF; full * dpi is how much of its detail is seen at that many dots per inch
  const seen = await openPdf({data: bytes.slice()}), ctx = doc.context, done = new Map();
  try {
    for (let n = 1; n <= seen.numPages; n++) {
      tell(n, seen.numPages);
      const pg = await seen.getPage(n);
      for (const l of (await marksOf(pg)).layers) {
        if (l.mask || !l.id) continue;             // stencils and tiny pictures are small already
        const src = await photoSource(pg, l), m = /^(\d+)R(\d*)$/.exec((l.id.startsWith('g_') ? pg.commonObjs : pg.objs).get(l.id)?.ref || '');
        if (!m) continue;
        const ref = PDFRef.of(+m[1], +m[2]), old = done.get(ref)?.old || ctx.lookup(ref), full = Math.max(Math.hypot(l.m[0], l.m[1]) / l.W, Math.hypot(l.m[2], l.m[3]) / l.H) / 72;
        if (!(old instanceof PDFLib.PDFRawStream) || done.get(ref)?.full >= full * .95) continue;   // shown before, and not smaller than here
        done.set(ref, {full, old});
        await work(ref, old, src, full);
      }
      pg.cleanup();
    }
  } finally { seen.loadingTask.destroy(); }
}
const detail = (full, dpi) => full * dpi > .8 ? 1 : full * dpi;   // a little less detail is not worth a blurred picture
async function tightly(doc) {  // the file, packed as well as it goes without changing how it looks
  once(doc.context);
  const plain = await doc.save({updateFieldAppearances: false}), {out, said} = await qpdf(plain, '--object-streams=generate', '--recompress-flate', '--compression-level=9');
  if (!out) console.warn(said);
  return out && out.length < plain.length ? out : plain;
}
const loadPlain = bytes => PDFDocument.load(bytes, {updateMetadata: false});

async function shrink(bytes, {dpi, quality}, tell = () => {}) {
  const doc = await loadPlain(bytes), ctx = doc.context;
  await eachPicture(doc, bytes, tell, async (ref, old, src, full) => { const s = await smallPicture(ctx, src, old, detail(full, dpi), quality); ctx.assign(ref, s ? s.put() : old); });
  const out = await tightly(doc);
  return out.length < bytes.length ? out : bytes;
}

/* No bigger than a number of bytes. Pictures give way, all to the same degree: first the quality of the JPGs, then the detail, as text in scans stays readable longest like that.
   Returns {out, miss, dpi}: miss if it doesn't get that small; dpi is the detail that pictures still have, or null if they are as they were. seal(bytes) is done last, for a password. */
const degree = u => u < .5 ? {dpi: 200, quality: .8 - 1.2 * u} : {dpi: 200 * .2 ** (2 * u - 1), quality: .2 - .16 * (u - .5)};
async function shrinkTo(bytes, most, tell = () => {}, seal = async b => b) {
  let out = await seal(bytes);
  if (out.length <= most) return {out, dpi: null};
  const tight = await tightly(await loadPlain(bytes)), from = tight.length < bytes.length ? tight : bytes;
  out = await seal(from);
  if (out.length <= most) return {out, dpi: null};

  const attempt = async (steps, round) => {   // every picture at each of these degrees; use(i) puts those of one degree into the file
    const doc = await loadPlain(from), ctx = doc.context, pics = new Map();
    await eachPicture(doc, from, (n, all) => tell(n, all, round), async (ref, old, src, full) => {
      const list = [];
      for (const u of steps) { const {dpi, quality} = degree(u); list.push(await smallPicture(ctx, src, old, detail(full, dpi), quality, true)); }
      pics.set(ref, {old, list, was: heavy(ctx, old)});
    });
    const sizes = steps.map((_, i) => [...pics.values()].reduce((n, q) => n + (q.list[i]?.size ?? q.was), 0));
    return {sizes, use: async i => { for (const [ref, q] of pics) { q.veil?.drop(); q.veil = q.list[i]; if (ctx.lookup(ref)) ctx.assign(ref, q.veil ? q.veil.put() : q.old); } return seal(await tightly(doc)); }};
  };
  const probes = [0, .25, .5, .75, 1], first = await attempt(probes, 1), least = await first.use(4), rest = least.length - first.sizes[4];
  if (least.length > most) return {out: least.length < out.length ? least : out, dpi: first.sizes[4] ? degree(1).dpi : null, miss: true};
  const known = probes.map((u, i) => [u, first.sizes[i]]);   // how big the pictures are at a degree; in between it is guessed
  const about = u => { const i = Math.max(1, known.findIndex(q => q[0] >= u)), [[u0, a], [u1, b]] = [known[i - 1], known[i]]; return rest + (a + 1) * ((b + 1) / (a + 1)) ** ((u - u0) / (u1 - u0)); };
  let best = {out: least, dpi: degree(1).dpi};
  for (let round = 2; round < 5 && best.out.length < most * .92; round++) {
    let u = 0;
    while (u < 1 && about(u) > most * .985) u += .002;
    const steps = [u - .025, u, u + .025].filter(v => v > 0 && v < 1 && !known.some(q => Math.abs(q[0] - v) < .002));
    if (!steps.length) break;
    const {sizes, use} = await attempt(steps, round);
    known.push(...steps.map((v, i) => [v, sizes[i]])); known.sort((a, b) => a[0] - b[0]);
    for (const [i, v] of steps.entries()) {
      if (rest + sizes[i] > most * 1.002 || rest + sizes[i] < best.out.length) continue;
      const got = await use(i);
      if (got.length <= most) { best = {out: got, dpi: degree(v).dpi}; break; }
    }
  }
  return best;
}
const heavy = (ctx, s) => { const m = ctx.lookup(s.dict.get(N('SMask'))); return s.getContentsSize() + (m instanceof PDFLib.PDFRawStream ? m.getContentsSize() : 0); };

async function smallPicture(ctx, src, old, k, quality, any) {   // {size, put, drop}, or null if it doesn't get smaller; any: also if it is only a little
  const get = q => ctx.lookup(old.dict.get(N(q))), weigh = s => s.getContentsSize();
  const bits = get('BitsPerComponent')?.asNumber?.() === 1;
  if (bits && !any) return null;                 // black and white has its own, better packing
  if (bits) k = Math.max(k, .4);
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
  const before = heavy(ctx, old);
  let veil = null;
  if (!solid) {
    const a = new Uint8Array(n);
    for (let i = 0; i < n; i++) { a[i] = d[i * 4 + 3]; if (!a[i]) d.fill(255, i * 4, i * 4 + 3); d[i * 4 + 3] = 255; }
    veil = ctx.flateStream(a, {...info, ColorSpace: 'DeviceGray'});
    x.putImageData(im, 0, 0);
  }
  const jpg = ctx.stream(new Uint8Array(await (await new Promise(r => c.toBlob(r, 'image/jpeg', quality))).arrayBuffer()), {...info, ColorSpace: 'DeviceRGB', Filter: 'DCTDecode'}), f = get('Filter'), last = nameOf(f instanceof PDFArray ? ctx.lookup(f.get(f.size() - 1)) : f);
  let best = jpg;
  if (bits) {
    const row = (w + 7) >> 3, out = new Uint8Array(row * h);
    for (let i = 0; i < n; i++) if (d[i * 4] > 127) out[(i / w | 0) * row + (i % w >> 3)] |= 128 >> (i % w & 7);
    const two = ctx.flateStream(out, {...info, BitsPerComponent: 1, ColorSpace: 'DeviceGray'});
    if (weigh(two) < weigh(jpg)) best = two;
  } else if (last !== 'DCTDecode' && last !== 'JPXDecode') {      // a drawing or a screenshot: exact, unless a JPG is a lot smaller
    const q = grey ? 1 : 3, out = new Uint8Array(n * q);
    for (let i = 0; i < n; i++) for (let j = 0; j < q; j++) out[i * q + j] = d[i * 4 + j];
    const exact = ctx.flateStream(out, {...info, ColorSpace: grey ? 'DeviceGray' : 'DeviceRGB'});
    if (weigh(exact) < weigh(jpg) * (any ? 1 : 2)) best = exact;
  }
  const size = weigh(best) + (veil ? weigh(veil) : 0);
  if (size > before * (any ? .99 : .9)) return null;
  let held = null;
  return {size, put() { if (veil) best.dict.set(N('SMask'), held = ctx.register(veil)); return best; }, drop() { if (held) ctx.delete(held); held = null; }};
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
