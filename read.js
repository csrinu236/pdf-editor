'use strict';
/* Pages that are only a picture (scans): Tesseract reads their text, in this browser. What it finds is kept as p.ocr = {id, lines, rules}:
   the lines count as lines of the page (see linesFor), so that they can be edited, searched and copied; rules are the straight lines
   in the picture, such as those of tables, which covers leave alone. The picture itself never changes. */

const LANGS = {eng: 'English', tel: 'Telugu', hin: 'Hindi'};
const withRead = (p, lines) => p.ocr ? [...lines, ...p.ocr.lines] : lines;
const median = l => l.length ? [...l].sort((a, b) => a - b)[l.length >> 1] : 0;

async function reader(langs, tell) {   // starts one Tesseract worker: {read(canvas), terminate()}; tell gets the progress, 0 to 1
  const text = async (file, zipped) => new Response(zipped ? new Blob([await unpack('ocr', file)]).stream().pipeThrough(new DecompressionStream('gzip')) : await unpack('ocr', file)).blob();
  const src = URL.createObjectURL(new Blob([await text('core.js.gz', true), '\n', await text('worker.js')], {type: 'text/javascript'}));   // in one piece: a worker of a page from a folder can't load more
  const w = new Worker(src), jobs = new Map();
  let id = 0;
  const fail = m => { for (const [, no] of jobs.values()) no(Error(m)); jobs.clear(); };
  w.onerror = e => fail(e.message || 'the reader did not start');
  w.onmessage = ({data: m}) => {
    if (m.status === 'progress') { if (m.data.status === 'recognizing text') tell(m.data.progress); return; }
    const job = jobs.get(m.jobId);
    jobs.delete(m.jobId);
    if (m.status === 'resolve') job?.[0](m.data); else job?.[1](Error(String(m.data)));
  };
  const ask = (action, payload, move = []) => new Promise((ok, no) => { const jobId = 'job' + ++id; jobs.set(jobId, [ok, no]); w.postMessage({workerId: 'w', jobId, action, payload}, move); });
  try {
    await ask('load', {options: {lstmOnly: true, corePath: '', logging: false}});
    await ask('loadLanguage', {langs: await Promise.all(langs.map(async code => ({code, data: await unpack('ocr-' + code, code + '.traineddata.gz')}))), options: {cacheMethod: 'none', gzip: true, lstmOnly: true}});
    await ask('initialize', {langs: langs.join('+'), oem: 1, config: {}});
  } catch (e) { w.terminate(); throw e; } finally { URL.revokeObjectURL(src); }
  return {
    set: params => ask('setParameters', {params}),
    terminate: () => { w.terminate(); fail('stopped'); },
    async read(c) { const image = new Uint8Array(await (await new Promise(r => c.toBlob(r, 'image/png'))).arrayBuffer()); return (await ask('recognize', {image, options: {}, output: {text: false, blocks: true}}, [image.buffer])).blocks || []; }
  };
}

async function scanOf(p) {     // the page as a picture, turned as it is on the screen, in the scan's own size (enlarged letters are misread), and how to get back to the page's own points
  const pg = await docs[p.src].pdf.getPage(p.idx + 1), k = Math.min(clamp((await marksFor(p)).dots || 0, 200 / 72, 300 / 72), Math.sqrt(12e6 / (p.w * p.h))), vp = pg.getViewport({scale: k, rotation: (pg.rotate + p.rot) % 360}), c = document.createElement('canvas');
  c.width = Math.round(vp.width); c.height = Math.round(vp.height);
  const x = c.getContext('2d', {willReadFrequently: true});
  await pg.render({canvasContext: x, viewport: vp, background: '#ffffff'}).promise;
  const back = {0: (X, Y) => [X, Y], 90: (X, Y) => [Y, p.h - X], 180: (X, Y) => [p.w - X, p.h - Y], 270: (X, Y) => [p.w - Y, X]}[p.rot];
  return {c, x, k, back: (X, Y) => back(X / k, Y / k)};
}

function inkOf({c, x}) {       // which pixels are darker than the paper around them: 1 or 0
  const {width: w, height: h} = c, d = x.getImageData(0, 0, w, h).data, g = new Uint8Array(w * h), out = new Uint8Array(w * h), cell = 64, W = Math.ceil(w / cell), H = Math.ceil(h / cell), light = new Uint8Array(W * H);
  for (let i = 0; i < g.length; i++) g[i] = (d[i * 4] * 3 + d[i * 4 + 1] * 6 + d[i * 4 + 2]) / 10;
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const n = new Uint32Array(256);
    let all = 0, t = 255, sum = 0;
    for (let y = j * cell; y < Math.min(h, (j + 1) * cell); y += 2) for (let q = i * cell; q < Math.min(w, (i + 1) * cell); q += 2) { n[g[y * w + q]]++; all++; }
    while (t > 0 && (sum += n[t]) < all * .3) t--;
    light[j * W + i] = t;
  }
  for (let y = 0; y < h; y++) for (let q = 0; q < w; q++) out[y * w + q] = g[y * w + q] < light[(y / cell | 0) * W + (q / cell | 0)] * .66 ? 1 : 0;
  return out;
}
function rulesIn(ink, w, h, k) {   // long thin straight lines: {x0, y0, x1, y1, half}, from the middle of one end to the middle of the other, in pixels
  const out = [], long = 26 * k, thick = 3.2 * k;
  for (const flat of [true, false]) {
    const A = flat ? h : w, B = flat ? w : h, at = flat ? (a, b) => ink[a * w + b] : (a, b) => ink[b * w + a];
    let open = [];
    for (let a = 0; a < A; a++) {
      const runs = [];
      for (let b = 0, from = -1, miss = 0; b <= B; b++) {     // small holes don't end a line
        if (b < B && at(a, b)) { if (from < 0) from = b; miss = 0; } else if (from >= 0 && (++miss > 2 || b === B)) { if (b - miss + 1 - from >= long) runs.push([from, b - miss + 1]); from = -1; miss = 0; }
      }
      const next = [];
      for (const [b0, b1] of runs) {
        const hit = open.find(o => o.b0 < b1 + k && o.b1 > b0 - k);
        if (hit) { hit.b0 = Math.min(hit.b0, b0); hit.b1 = Math.max(hit.b1, b1); hit.a1 = a + 1; if (!next.includes(hit)) next.push(hit); } else next.push({a0: a, a1: a + 1, b0, b1});
      }
      for (const o of open) if (!next.includes(o)) out.push([o, flat]);
      open = next;
    }
    out.push(...open.map(o => [o, flat]));
  }
  return out.filter(([o]) => o.a1 - o.a0 <= thick + (o.b1 - o.b0) * .06).map(([o, flat]) => {
    const at = flat ? (a, b) => ink[a * w + b] : (a, b) => ink[b * w + a], mids = [], wide = [], n = Math.ceil((o.b1 - o.b0) * .12);
    for (let b = o.b0; b < o.b1; b++) { let sum = 0, all = 0; for (let a = o.a0; a < o.a1; a++) if (at(a, b)) { sum += a + .5; all++; } if (all) { mids.push([b, sum / all]); wide.push(all); } }
    const a0 = median(mids.filter(q => q[0] < o.b0 + n).map(q => q[1])), a1 = median(mids.filter(q => q[0] >= o.b1 - n).map(q => q[1])), more = (a1 - a0) * .06 / .88, half = median(wide) / 2;   // the middles of the two ends, carried on to the very ends
    return half * 2 > thick || Math.abs(a1 - a0) > (o.b1 - o.b0) * .06 ? null : flat ? {x0: o.b0, y0: a0 - more, x1: o.b1, y1: a1 + more, half} : {x0: a0 - more, y0: o.b0, x1: a1 + more, y1: o.b1, half};
  }).filter(Boolean);
}

/* The font of text that can't be seen, from the proportions of its words. */
function fitFont(items) {      // [{text, w, size}] -> {font, k}: size * k is the font's size
  const long = items.filter(q => [...q.text].length > 3), use = long.length > 3 ? long : items;
  let best = null;
  for (const font of ['Times', 'Helvetica', 'Courier']) {
    const all = use.map(q => Math.log(q.w / (textWidth({font, size: q.size}, q.text) || 1))), mid = median(all), off = median(all.map(v => Math.abs(v - mid)));
    if (use.length && (!best || off < best.off * .97)) best = {font, k: Math.exp(mid), off};
  }
  return best || {font: 'Times', k: 1};
}

/* How many times its font's size a row is high, to tell the size of short texts. */
function growOf(rows) {
  const items = rows.flatMap(r => r.words.map(w => ({r, text: w.text, w: w.x1 - w.x0}))), long = items.filter(q => [...q.text].length > 3);
  return Math.exp(median((long.length > 3 ? long : items).map(q => Math.log(q.w / (textWidth({font: q.r.font, b: q.r.b, size: q.r.tall}, q.text) || 1)))));
}

/* Which font a line of a scan is in, and if it is bold. The font: its words are laid over the same words in each font. Bold: by how thick the
   strokes are for letters of that height. Ink spreads on paper and in a blurred photo, by about the same distance everywhere on a page; so that is found first. */
const LOOKS = ['Times', 'Helvetica', 'Courier'].flatMap(font => [false, true].map(b => ({font, b})));
function looksOf(rows, ink, W) {   // sets font and b of each row; returns the rows, those that are partly bold divided
  const GRID = 24, BIG = 80, c = document.createElement('canvas'), x = c.getContext('2d', {willReadFrequently: true}), shape = (at, [a, b, w, h], B) => {   // a word as a small grey picture, GRID high and B wide, from a function that gives its ink
    const out = new Float32Array(B * GRID);
    for (let j = 0; j < GRID; j++) for (let i = 0; i < B; i++) {
      const x1 = (i + 1) * w / B, y1 = (j + 1) * h / GRID; let n = 0, all = 0;
      for (let y = Math.floor(j * h / GRID); y < y1; y++) for (let q = Math.floor(i * w / B); q < x1; q++) { all++; n += at(a + q, b + y); }
      out[j * B + i] = n / all;
    }
    return out;
  };
  const measure = (at, w, h) => {  // the box around a word's ink, and how thick its strokes are
    let a = w, b = h, e = -1, f = -1, area = 0, rim = 0;
    for (let y = 0; y < h; y++) for (let q = 0; q < w; q++) if (at(q, y)) {
      if (q < a) a = q; if (q > e) e = q; if (y < b) b = y; if (y > f) f = y;
      area++; rim += !at(q - 1, y) + !at(q + 1, y) + !at(q, y - 1) + !at(q, y + 1);
    }
    return e < 0 ? null : {box: [a, b, e - a + 1, f - b + 1], thick: 2 * area / rim};
  };
  c.height = 150;
  const all = rows.map(r => {
    const words = r.words.filter(w => [...w.text].length > 1 && !/[\u0900-\u0dff]/.test(w.text)).sort((a, b) => b.text.length - a.text.length).slice(0, 14), out = LOOKS.map(() => ({off: 0, thin: 0, size: 0})), single = new Map();
    let weight = 0, thick = 0;
    for (const w of words) {
      const ww = w.x1 - w.x0, wh = w.y1 - w.y0, have = (q, y) => q < 0 || y < 0 || q >= ww || y >= wh ? 0 : ink[(w.y0 + y) * W + w.x0 + q] || 0, m = measure(have, ww, wh);
      if (!m || m.box[3] < 5) continue;
      const B = clamp(Math.round(GRID * m.box[2] / m.box[3]), 4, 400), mine = shape(have, m.box, B), n = w.text.length;
      weight += n; thick += n * m.thick; single.set(w, {thick: m.thick, weight: n, looks: []});
      LOOKS.forEach((look, i) => {
        const width = Math.ceil(textWidth({...look, size: BIG}, w.text)) + 30;
        c.width = width; x.font = cssFont(look, BIG); x.fontKerning = 'none'; x.fillText(w.text, 15, 100);
        const d = x.getImageData(0, 0, width, 150).data, has = (q, y) => q < 0 || y < 0 || q >= width || y >= 150 ? 0 : d[(y * width + q) * 4 + 3] > 127 ? 1 : 0, u = measure(has, width, 150);
        if (!u) return;
        const other = shape(has, u.box, B), size = BIG * m.box[3] / u.box[3], o = out[i];
        let bad = 0, sum = 0;
        for (let v = 0; v < mine.length; v++) { bad += (mine[v] - other[v]) ** 2; sum += mine[v] ** 2 + other[v] ** 2; }
        const off = bad / sum + .5 * Math.abs(Math.log(m.box[2] / m.box[3] * u.box[3] / u.box[2]));
        single.get(w).looks[i] = {off, thin: u.thick / BIG * size, size};
        o.off += n * off; o.thin += n * u.thick / BIG * size; o.size += n * size;
      });
    }
    return weight > 3 ? {single, weight: Math.min(weight, 40), thick: thick / weight, looks: out.map(o => ({off: o.off / weight, thin: o.thin / weight, size: o.size / weight}))} : null;
  });
  const known = all.filter(Boolean), least = (q, i) => Math.min(q.looks[i * 2].off, q.looks[i * 2 + 1].off);
  if (!known.length) return rows;
  const main = [0, 1, 2].map(i => known.reduce((n, q) => n + q.weight * least(q, i), 0)).reduce((a, v, i, l) => v < l[a] ? i : a, 0);
  const cost = (q, b, spread) => { const o = q.looks[main * 2 + b], gap = Math.max(.01, q.looks[main * 2 + 1].thin / q.looks[main * 2 + 1].size - q.looks[main * 2].thin / q.looks[main * 2].size); return Math.min(1.5, Math.abs(q.thick - o.thin - spread) / o.size / gap) + b * .15 + 1.5 * (o.off - least(q, main)); };
  const parts = known.flatMap(q => [...q.single.values()]).filter(q => q.looks[main * 2] && q.looks[main * 2 + 1]);
  let best = null;
  for (let spread = -1.5; spread < 4; spread += .1) {
    const v = parts.reduce((n, q) => n + q.weight * Math.min(cost(q, 0, spread), cost(q, 1, spread)), 0) / parts.reduce((n, q) => n + q.weight, 0) + .1 * Math.abs(spread - .4);
    if (!best || v < best.v) best = {spread, v};
  }
  rows.forEach((r, n) => {
    const q = all[n], own = q ? [0, 1, 2].reduce((a, i) => least(q, i) < least(q, a) ? i : a, main) : main;
    r.font = LOOKS[2 * (q && least(q, own) < least(q, main) * .6 ? own : main)].font;   // another font than the page's only if it is clear
    if (q) r.b = cost(q, 1, best.spread) < cost(q, 0, best.spread);
  });
  return rows.flatMap((r, n) => {  // 'Name: Somebody'
    if (!all[n] || r.words.length < 2 || r.words.length > 14) return [r];
    const runs = [];
    for (const w of r.words) {
      const q = all[n].single.get(w), diff = q?.looks[main * 2 + 1] && q.looks[main * 2] ? cost(q, 1, best.spread) - cost(q, 0, best.spread) : 0, b = Math.abs(diff) > .3 ? diff < 0 : null, last = runs.at(-1);   // null: can't tell, such as a single sign
      if (!last || b != null && last.b != null && b !== last.b) runs.push({b, words: [w]}); else { last.words.push(w); last.b ??= b; }
    }
    if (runs.length < 2 || runs.length > 3 || runs.some(q => q.words.reduce((a, w) => a + w.text.length, 0) < 3)) return [r];
    return runs.map(q => ({...r, words: q.words, b: q.b, x0: q.words[0].x0, x1: q.words.at(-1).x1, y: r.y + (q.words[0].x0 - r.x0) * r.tilt}));
  });
}

async function readPage(p, worker) {
  const scan = await scanOf(p), {c, x, k, back} = scan, ink = inkOf(scan), lines0 = rulesIn(ink, c.width, c.height, k);
  let rows = [];
  for (const q of lines0) {    // table lines keep Tesseract from seeing the words next to them: it gets the picture without them
    const near = x.getImageData(clamp(Math.round((q.x0 + q.x1) / 2 + q.half + 4 * k), 0, c.width - 1), clamp(Math.round((q.y0 + q.y1) / 2 + q.half + 4 * k), 0, c.height - 1), 1, 1).data;
    x.strokeStyle = `rgb(${near[0]},${near[1]},${near[2]})`; x.lineWidth = q.half * 2 + k * .7; x.beginPath(); x.moveTo(q.x0, q.y0); x.lineTo(q.x1, q.y1); x.stroke();
  }
  const blocks = await worker.read(c);
  for (const line of blocks.flatMap(b => b.paragraphs).flatMap(q => q.lines)) {
    const words = line.words.map(w => ({text: w.text.trim(), sure: w.confidence, ...w.bbox})).filter(w => w.text && w.sure > 20 && (/[\p{L}\p{N}]/u.test(w.text) || (w.sure > 60 && !/^[|_—–~=\[\]{}]+$/.test(w.text))));
    if (!words.length) continue;
    const b = line.baseline, tilt = b && b.x1 - b.x0 > 20 ? (b.y1 - b.y0) / (b.x1 - b.x0) : 0, base = x => b ? b.y0 + (x - b.x0) * tilt : words[0].y1;
    const tall = line.rowAttributes?.rowHeight || median(words.map(w => w.y1 - w.y0)) * 1.2;
    let row = null;
    for (const w of words) {   // columns of a table are lines of their own
      if (!row || w.x0 - row.x1 > tall * 1.1) rows.push(row = {words: [], x0: w.x0, tall, tilt: Math.abs(tilt) < .1 ? tilt : 0, y: base(w.x0)});
      row.words.push(w); row.x1 = w.x1;
    }
  }
  await loadScripts(rows.flatMap(r => r.words.map(w => w.text)).join(''));
  for (const r of rows) { r.font = 'Times'; r.b = null; }
  rows = looksOf(rows, ink, c.width);
  const grow = rows.length ? growOf(rows) : 1;
  for (const r of rows) {
    r.text = r.words.map(w => w.text).join(' ');
    r.w = r.x1 - r.x0;
    const own = r.w / (textWidth({font: r.font, b: r.b, size: 1}, r.text) || 1);
    r.size = r.text.length > 11 ? own : clamp(own, r.tall * grow * .85, r.tall * grow * 1.15);
  }
  const big = rows.filter(r => r.text.length > 24);
  for (const r of rows) { const like = median(big.filter(q => Math.abs(q.tall / r.tall - 1) < .2 && Math.abs(q.size / r.size - 1) < .1).map(q => q.size)); if (like) r.size = like; }   // the same size for lines that are about as big
  const lines = rows.map(r => { const [x, y] = back(r.x0, r.y), a = Math.atan(r.tilt) * 180 / Math.PI; return {x, y, r: (Math.abs(a) < .15 ? 0 : a) - p.rot, size: Math.round(r.size / k * 100) / 100, w: r.w / k, text: r.text, font: r.font, b: !!r.b, i: false, ocr: true}; });
  boldIn(rows, lines, ink, c.width, k);
  const rules = lines0.map(q => {   // like the other rules: a box; and, as scans are never quite straight, the line itself: x, y, x, y, half its width
    const a = back(q.x0, q.y0), b = back(q.x1, q.y1), half = q.half / k, flat = Math.abs(a[0] - b[0]) > Math.abs(a[1] - b[1]), e = extent([a, b]), [px, py] = flat ? [0, half] : [half, 0];
    return [e[0] - px, e[1] - py, e[2] + px, e[3] + py, ...a, ...b, half].map(v => Math.round(v * 100) / 100);
  });
  const long = lines.filter(L => L.w > L.size * 14), tilt = median((long.length ? long : lines).map(L => L.r));   // short lines are too short to tell how crooked they are
  for (const L of lines) if (!long.includes(L) && Math.abs(L.r - tilt) < 5) L.r = tilt;
  for (const L of lines) for (const q of ['x', 'y', 'w', 'r']) L[q] = Math.round(L[q] * 100) / 100;
  return {id: uid(), lines, rules};
}
function boldIn(rows, lines, ink, W, k) {   // for lines without Latin letters: bold has clearly more ink than the page's other lines, compared with the same words in the normal font
  const c = new OffscreenCanvas(1, 1), x = c.getContext('2d', {willReadFrequently: true}), more = rows.map((r, n) => {
    const top = Math.min(...r.words.map(w => w.y0)), low = Math.max(...r.words.map(w => w.y1)), size = lines[n].size * k;
    let have = 0, want = 0;
    for (let y = top; y < low; y++) for (let q = r.x0; q < r.x1; q++) have += ink[y * W + q] || 0;
    c.width = r.w + 9; c.height = size * 1.6;
    x.font = cssFont({font: lines[n].font}, size); x.fillText(r.text, 2, size * 1.1);
    const d = x.getImageData(0, 0, c.width, c.height).data;
    for (let i = 3; i < d.length; i += 4) if (d[i] > 127) want++;
    return want ? have / want : 1;
  }), usual = median(more.filter((v, n) => lines[n].text.length > 24).concat(more));
  lines.forEach((L, n) => { if (rows[n].b == null) L.b = more[n] > usual * 1.28 && L.text.length > 2; });
}

async function writeRead(doc, pg, toPdf, p, fonts) {   // what was read goes over the picture as invisible text; not where it was changed or is under a white-out
  const used = new Set(p.objs.map(o => o.line)), whites = p.objs.filter(o => o.t === 'white'), from = (await linesFor(p)).length - p.ocr.lines.length;
  for (const [n, L] of p.ocr.lines.entries()) {
    const words = L.text.split(/(?<= )/), step = L.w / (textWidth({font: L.font, size: 1}, L.text) || 1), at = d => { const [x, y] = rot(d, 0, L.r); return [L.x + x, L.y + y]; };
    if (used.has(from + n)) continue;
    let d = 0, first = 0, part = '';
    const put = async () => { if (part.trim()) { const a = toPdf(...at(first)), b = toPdf(...at(d)); await writeHidden(doc, pg, a, Math.atan2(b[1] - a[1], b[0] - a[0]), L.size, d - first, part, fonts); } part = ''; };
    for (const word of words) {
      const w = textWidth({font: L.font, size: 1}, word) * step, [x, y] = at(d + w / 2), [dx, dy] = rot(0, -L.size * .3, L.r);
      if (whites.some(o => { const [a, b] = rot(x + dx - o.x, y + dy - o.y, -o.r); return a > 0 && b > 0 && a < o.w && b < o.h; })) { await put(); d += w; first = d; continue; }
      part += word; d += w;
    }
    await put();
  }
}

/* ---------- the window that asks for it ---------- */

async function isScan(p) { return p.src >= 0 && !p.ocr && !(await linesFor(p)).length && (await marksFor(p)).art; }
function scanBar(p) {          // on a page that is only a picture: offer to read it
  const v = V.get(p.id), on = p.src >= 0 && !p.ocr && v?.lines?.length === 0 && v.art, had = v?.root.querySelector('.scanbar');
  if (!on) { had?.remove(); return; }
  if (had) return;
  const b = document.createElement('div');
  b.className = 'scanbar';
  b.innerHTML = '<span>This page is a picture.</span> <button>Read its text</button>';
  b.lastChild.onclick = () => openRead(p.id);
  v.root.append(b);
}
let reading = null;            // {stop}
async function openRead(id = cur) {
  finish(); select(null);
  const all = [];
  for (const p of S.pages) if (await isScan(p)) all.push(p.id);
  if (!all.length) { toast('No page of this PDF is only a picture.'); return; }
  const one = all.includes(id) ? id : all[0], n = S.pages.findIndex(p => p.id === one) + 1;
  $('readThis').value = one; $('readThisText').textContent = `Only page ${n}`; $('readAllText').textContent = `All ${all.length} pages that are pictures`;
  $('readPages').hidden = all.length < 2;
  $(all.length < 2 ? 'readThis' : 'readAll').checked = true;
  let was; try { was = JSON.parse(localStorage.readLangs); } catch { /* first time */ }
  for (const box of document.querySelectorAll('#readLangs input')) { box.checked = (was || ['eng']).includes(box.value); box.disabled = false; }
  $('readBar').hidden = true; $('readOk').disabled = false;
  $('readDlg').showModal();
  $('readOk').onclick = () => readPages($('readThis').checked ? [one] : all);
}
async function readPages(ids) {
  const langs = [...document.querySelectorAll('#readLangs input:checked')].map(b => b.value), job = reading = {workers: [], off: false}, part = {};
  if (!langs.length) { $('readInfo').textContent = 'Tick at least one language.'; $('readBar').hidden = false; $('readPart').hidden = true; return; }
  try { localStorage.readLangs = JSON.stringify(langs); } catch { /* not kept */ }
  for (const e of document.querySelectorAll('#readDlg input, #readOk')) e.disabled = true;
  $('readBar').hidden = $('readPart').hidden = false;
  const show = () => { if (job.off) return; const done = Object.values(part).reduce((a, b) => a + b, 0); $('readPart').value = done / ids.length; $('readInfo').textContent = done ? `${Math.floor(done)} of ${ids.length} page${ids.length > 1 ? 's' : ''} read` : 'Starting...'; };
  show();
  const found = new Map(), queue = [...ids], hands = Math.min(ids.length, clamp(Math.floor((navigator.hardwareConcurrency || 2) / 4), 1, 3));   // several pages at once, but not so many that the computer gets slow
  try {
    await Promise.all(Array.from({length: hands}, async () => {
      let now = null;
      const w = await reader(langs, done => { if (now) { part[now] = done * .98; show(); } });
      job.workers.push(w);
      if (job.off) { w.terminate(); return; }
      while (!job.off && (now = queue.shift())) { const id = now, p = page(id); if (p) found.set(id, await Promise.race([readPage(p, w), new Promise(r => { (job.stops ||= []).push(r); })])); part[id] = 1; show(); }
    }));
    if (job.off) return;
    let lines = 0, none = 0;
    for (const [id, r] of found) { const p = page(id); if (!p || !r) continue; if (r.lines.length) { p.ocr = r; lines += r.lines.length; await reread(p); } else none++; }
    commit(); refind();
    $('readDlg').close();
    toast(lines ? `Found ${lines} line${lines > 1 ? 's' : ''} of text${none ? `, but none on ${none} page${none > 1 ? 's' : ''}` : ''}. Click a line to change it. Reading can go wrong: check names and numbers.` : 'No text was found.');
  } catch (e) {
    if (job.off) return;
    console.error(e);
    $('readDlg').close();
    toast('The text could not be read: ' + (e.message || e));
  } finally { stopRead(job); }
}
function stopRead(job = reading) {
  if (!job || job.off) return;
  job.off = true;
  job.stops?.forEach(r => r(null));
  for (const w of job.workers) w.terminate();
  if (reading === job) reading = null;
}
async function reread(p) {     // after p.ocr has changed
  const v = V.get(p.id);
  if (!v?.lines) return;
  [v.lines, v.rules] = [await linesFor(p), (await marksFor(p)).rules];
  v.read = p.ocr?.id;
  drawLines(p); scanBar(p);
}
$('readCancel').onclick = () => $('readDlg').close();
$('readDlg').addEventListener('close', () => stopRead());
