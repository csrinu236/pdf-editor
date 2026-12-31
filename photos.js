'use strict';
/* Photos of papers become pages: find the sheet in the photo, make it straight and flat, take the shadows out. */

/* ---------- geometry ---------- */

function mapping(from, to) {   // the perspective that takes four points to four others: a function of x, y
  const A = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = from[i], [u, v] = to[i];
    A.push([x, y, 1, 0, 0, 0, -x * u, -y * u, u], [0, 0, 0, x, y, 1, -x * v, -y * v, v]);
  }
  for (let c = 0; c < 8; c++) {
    let top = c;
    for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[top][c])) top = r;
    [A[c], A[top]] = [A[top], A[c]];
    for (let r = 0; r < 8; r++) if (r !== c) { const k = A[r][c] / A[c][c]; for (let q = c; q < 9; q++) A[r][q] -= k * A[c][q]; }
  }
  const h = A.map((r, i) => r[8] / r[i]);
  return Object.assign((x, y) => { const w = h[6] * x + h[7] * y + 1; return [(h[0] * x + h[1] * y + h[2]) / w, (h[3] * x + h[4] * y + h[5]) / w]; }, {h});
}
const span = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const areaOf = q => Math.abs(q.reduce((s, [x, y], i) => { const [u, v] = q[(i + 1) % q.length]; return s + x * v - u * y; }, 0)) / 2;
function meeting([a, b], [c, d]) {   // where two lines cross
  const [x, y] = [b[0] - a[0], b[1] - a[1]], [u, v] = [d[0] - c[0], d[1] - c[1]], k = x * v - y * u;
  if (Math.abs(k) < 1e-9) return null;
  const t = ((c[0] - a[0]) * v - (c[1] - a[1]) * u) / k;
  return [a[0] + t * x, a[1] + t * y];
}
const inOrder = q => {         // upper left, upper right, lower right, lower left
  const [mx, my] = [0, 1].map(k => q.reduce((s, p) => s + p[k], 0) / 4), r = [...q].sort((a, b) => Math.atan2(a[1] - my, a[0] - mx) - Math.atan2(b[1] - my, b[0] - mx)), n = r.reduce((n, p, i) => p[0] + p[1] < r[n][0] + r[n][1] ? i : n, 0);
  return [...r.slice(n), ...r.slice(0, n)];
};

/* ---------- finding the sheet ---------- */

function findSheet(src) {      // its corners as parts of the width and height, or null
  const k = Math.min(1, 480 / Math.max(src.width, src.height)), w = Math.round(src.width * k), h = Math.round(src.height * k), c = document.createElement('canvas'), x = c.getContext('2d', {willReadFrequently: true});
  c.width = w; c.height = h;
  x.imageSmoothingQuality = 'high'; x.drawImage(src, 0, 0, w, h);
  const d = x.getImageData(0, 0, w, h).data, n = w * h, g = new Float32Array(n);
  for (let i = 0; i < n; i++) { const [r, q, b] = [d[i * 4], d[i * 4 + 1], d[i * 4 + 2]]; g[i] = 100 * Math.log(1 + Math.max(0, (r + q + b) / 3 - .5 * (Math.max(r, q, b) - Math.min(r, q, b))) / 16); }   // paper is light and has little colour. As a logarithm, because then a shadow does not change how strong an edge is
  const soft = blur(g, w, h, 2), quad = quadOf(soft, w, h);
  if (!quad) return null;
  const q = inOrder(refined(quad, soft, w, h)).map(([x, y]) => [clamp(x / w, 0, 1), clamp(y / h, 0, 1)]);
  return areaOf(q) > .96 ? null : q;
}
function blur(g, w, h, r) {
  const pass = (a, w, h) => { const out = new Float32Array(a.length); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0, n = 0; for (let k = Math.max(0, x - r); k <= Math.min(w - 1, x + r); k++) { s += a[y * w + k]; n++; } out[x * h + y] = s / n; } return out; };   // turns the picture on its side, so twice is upright again
  return pass(pass(g, w, h), h, w);
}
function quadOf(g, w, h) {     // four long straight edges that have the light side inwards
  const n = w * h, gx = new Float32Array(n), gy = new Float32Array(n), TURN = 360, far = Math.ceil(Math.hypot(w, h)), votes = new Float32Array(TURN * (2 * far + 1));
  for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) { const i = y * w + x; gx[i] = g[i + 2] - g[i - 2]; gy[i] = g[i + 2 * w] - g[i - 2 * w]; }
  const cos = [], sin = [];
  for (let a = 0; a < TURN; a++) { cos.push(Math.cos(a * 2 * Math.PI / TURN)); sin.push(Math.sin(a * 2 * Math.PI / TURN)); }
  for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) {   // every edge votes for the lines it can be a part of: their direction towards the light, and how far they are from the corner of the photo
    const i = y * w + x, m = Math.hypot(gx[i], gy[i]);
    if (m < 9) continue;
    const a0 = Math.round(Math.atan2(gy[i], gx[i]) / 2 / Math.PI * TURN);
    for (let q = -5; q <= 5; q++) { const a = (a0 + q + TURN) % TURN; votes[a * (2 * far + 1) + Math.round(x * cos[a] + y * sin[a]) + far] += Math.min(m, 30); }
  }
  const lines = [[], [], [], []];                           // light to the right, below, to the left, above
  for (let side = 0; side < 4; side++) for (let round = 0; round < 14; round++) {
    let top = 0, at = null;
    for (let q = -TURN / 8; q < TURN / 8; q++) { const a = (side * TURN / 4 + q + TURN) % TURN; for (let r = 0, i = a * (2 * far + 1); r <= 2 * far; r++, i++) if (votes[i] > top) { top = votes[i]; at = [a, r]; } }
    if (!at || top < Math.min(w, h) * 1.5) break;
    const [a, r] = at, mid = [w / 2, h / 2], t = r - far;
    lines[side].push({p: [cos[a] * t, sin[a] * t], q: [cos[a] * t - sin[a] * 100, sin[a] * t + cos[a] * 100], u: cos[a], v: sin[a]});
    for (let q = -10; q <= 10; q++) {                       // not the same edge again, seen a little askew
      const b = (a + q + TURN) % TURN, c = Math.round((mid[0] * cos[b] + mid[1] * sin[b]) - (mid[0] * cos[a] + mid[1] * sin[a] - t));
      for (let e = c - 5; e <= c + 5; e++) if (Math.abs(e) <= far) votes[b * (2 * far + 1) + e + far] = 0;
    }
  }
  lines[0].push({p: [0, 0], q: [0, 100], edge: true}); lines[1].push({p: [0, 0], q: [100, 0], edge: true}); lines[2].push({p: [w, 0], q: [w, 100], edge: true}); lines[3].push({p: [0, h], q: [100, h], edge: true});   // the sheet may go on outside the photo at one side
  const seen = (l, a, b, from = .03, to = 1) => {           // how much of this line really is such an edge
    if (l.edge) return .35;                                 // only when nothing better is seen on that side
    let clear = 0, all = 0;
    for (let t = from; t < to; t += .04) {
      const X = a[0] + (b[0] - a[0]) * t, Y = a[1] + (b[1] - a[1]) * t;
      if (X < 3 || Y < 3 || X > w - 4 || Y > h - 4) continue;
      all++;
      for (const e of [0, 1, -1, 2, -2]) { const i = Math.round(Y + l.v * e) * w + Math.round(X + l.u * e), m = gx[i] * l.u + gy[i] * l.v; if (m > 8 && m > .85 * Math.hypot(gx[i], gy[i])) { clear++; break; } }
    }
    return all < (to - from) * 8 ? 0 : clear / all;
  };
  const runsOn = (l, a, b) => l.edge ? 0 : Math.max(seen(l, a, b, -.2, -.03), seen(l, a, b, 1.04, 1.2));   // a sheet's edge ends at its corners; a plank or the edge of the table does not
  let best = null;
  for (const L of lines[0]) for (const T of lines[1]) {
    const a = meeting([L.p, L.q], [T.p, T.q]);
    if (!a || L.edge && T.edge) continue;
    for (const R of lines[2]) {
      const b = meeting([T.p, T.q], [R.p, R.q]);
      if (!b || b[0] - a[0] < w * .15 || (L.edge || T.edge) && R.edge) continue;
      for (const B of lines[3]) {
        if (B.edge && (L.edge || T.edge || R.edge)) continue;
        const c = meeting([R.p, R.q], [B.p, B.q]), d = meeting([B.p, B.q], [L.p, L.q]);
        if (!c || !d) continue;
        const q = [a, b, c, d];
        if (c[1] - b[1] < h * .15 || d[1] - a[1] < h * .15 || c[0] - d[0] < w * .15 || q.some(([x, y]) => x < -w * .06 || y < -h * .06 || x > w * 1.06 || y > h * 1.06)) continue;
        const size = areaOf(q) / n;
        if (size < .12 || best && size <= best.score) continue;
        const see = [seen(T, a, b), seen(R, b, c), seen(B, c, d), seen(L, d, a)], low = Math.min(...see.map((p, i) => [T, R, B, L][i].edge ? 1 : p));
        if (low < .6) continue;
        const score = size * see.reduce((p, q) => p * q) * [runsOn(T, a, b), runsOn(R, b, c), runsOn(B, c, d), runsOn(L, d, a)].reduce((p, q) => p * (1 - .5 * q), 1);
        if (!best || score > best.score) best = {q, score};
      }
    }
  }
  return best?.q;
}
function refined(q, g, w, h) { // put every side where the light changes most
  const mx = q.reduce((s, p) => s + p[0], 0) / 4, my = q.reduce((s, p) => s + p[1], 0) / 4, see = (x, y) => { const i = clamp(Math.floor(x), 0, w - 1), j = clamp(Math.floor(y), 0, h - 1); return g[j * w + i]; };
  const sides = q.map((a, i) => {
    const b = q[(i + 1) % 4], l = span(a, b), found = [];
    let [u, v] = [(b[1] - a[1]) / l, (a[0] - b[0]) / l];
    if (u * (mx - a[0]) + v * (my - a[1]) < 0) { u = -u; v = -v; }
    for (let t = .06; t < .95; t += .02) {
      const X = a[0] + (b[0] - a[0]) * t, Y = a[1] + (b[1] - a[1]) * t;
      if (X < 4 || Y < 4 || X > w - 4 || Y > h - 4) continue;
      let top = 0, at = 0;
      for (let k = -6; k <= 8; k += .5) { const s = see(X + u * (k + 1.5), Y + v * (k + 1.5)) - see(X + u * (k - 1.5), Y + v * (k - 1.5)); if (s > top) { top = s; at = k; } }
      if (top > 8) found.push([t, at]);
    }
    if (found.length < 12) return [a, b];
    let keep = found, line = [0, 0];
    for (let round = 0; round < 4; round++) {             // a straight line through them, without those that lie far off
      const n = keep.length, st = keep.reduce((s, p) => s + p[0], 0) / n, sk = keep.reduce((s, p) => s + p[1], 0) / n, m = keep.reduce((s, p) => s + (p[0] - st) * (p[1] - sk), 0) / (keep.reduce((s, p) => s + (p[0] - st) ** 2, 0) || 1);
      line = [sk - m * st, m];
      const off = keep.map(p => Math.abs(p[1] - line[0] - line[1] * p[0])), lim = Math.max(.6, 2 * [...off].sort((a, b) => a - b)[n >> 1]);
      keep = keep.filter((p, i) => off[i] <= lim);
      if (keep.length < 8) break;
    }
    const at = t => [a[0] + (b[0] - a[0]) * t + u * (line[0] + line[1] * t), a[1] + (b[1] - a[1]) * t + v * (line[0] + line[1] * t)];
    return [at(0), at(1)];
  });
  const r = sides.map((s, i) => meeting(sides[(i + 3) % 4], s));
  return r.every((p, i) => p && span(p, q[i]) < 16) ? r : q;
}

/* ---------- making a page of it ---------- */

const FULL = [[0, 0], [1, 0], [1, 1], [0, 1]];
function flatten(src, corners, turn, longest) {   // the sheet as a canvas, seen from straight above
  const q = corners.map(([x, y]) => [x * src.width, y * src.height]);
  let w = Math.max(span(q[0], q[1]), span(q[3], q[2])), h = Math.max(span(q[0], q[3]), span(q[1], q[2]));
  if (corners.some((p, i) => span(p, FULL[i]) > .001)) { const a4 = Math.SQRT2, r = Math.max(w, h) / Math.min(w, h); if (Math.abs(r / a4 - 1) < .1) w > h ? h = w / a4 : w = h / a4; }   // almost A4 is A4
  const k = Math.min(1, longest / Math.max(w, h)), W = Math.max(1, Math.round(w * k)), H = Math.max(1, Math.round(h * k)), side = turn % 2, c = document.createElement('canvas'), x = c.getContext('2d', {willReadFrequently: true});
  let from = src;
  if (k < .75) { from = document.createElement('canvas'); from.width = Math.round(src.width * k); from.height = Math.round(src.height * k); const y = from.getContext('2d'); y.imageSmoothingQuality = 'high'; y.drawImage(src, 0, 0, from.width, from.height); }
  const fw = from.width, fh = from.height, t = document.createElement('canvas'), y = t.getContext('2d', {willReadFrequently: true});
  t.width = fw; t.height = fh; y.drawImage(from, 0, 0);
  const s = y.getImageData(0, 0, fw, fh).data, out = x.createImageData(side ? H : W, side ? W : H), {h: m} = mapping([[0, 0], [W, 0], [W, H], [0, H]], corners.map(([a, b]) => [a * fw, b * fh])), oW = out.width;
  t.width = t.height = 0;
  for (let Y = 0; Y < H; Y++) for (let X = 0; X < W; X++) {
    const a = X + .5, b = Y + .5, z = m[6] * a + m[7] * b + 1, u = clamp((m[0] * a + m[1] * b + m[2]) / z - .5, 0, fw - 1.001), v = clamp((m[3] * a + m[4] * b + m[5]) / z - .5, 0, fh - 1.001);
    const i = u | 0, j = v | 0, e = u - i, f = v - j, p = (j * fw + i) * 4, o = (turn === 0 ? Y * oW + X : turn === 1 ? X * oW + (H - 1 - Y) : turn === 2 ? (H - 1 - Y) * oW + (W - 1 - X) : (W - 1 - X) * oW + Y) * 4;
    for (let n = 0; n < 3; n++) out.data[o + n] = (s[p + n] * (1 - e) + s[p + 4 + n] * e) * (1 - f) + (s[p + fw * 4 + n] * (1 - e) + s[p + fw * 4 + 4 + n] * e) * f;
    out.data[o + 3] = 255;
  }
  c.width = out.width; c.height = out.height;
  x.putImageData(out, 0, 0);
  return c;
}
function cleaned(c, bw) {      // white paper without shadows; the ink keeps its colours, or becomes black
  const w = c.width, h = c.height, x = c.getContext('2d'), im = x.getImageData(0, 0, w, h), d = im.data, step = Math.max(8, Math.round(Math.max(w, h) / 60)), gw = Math.ceil(w / step), gh = Math.ceil(h / step), light = [0, 1, 2].map(() => new Float32Array(gw * gh)), l = new Float32Array(gw * gh);
  for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {   // how light the paper is in each square: its lighter part
    const hist = new Uint32Array(256), sum = [0, 0, 0], x1 = Math.min(w, (gx + 1) * step), y1 = Math.min(h, (gy + 1) * step);
    let n = 0, seen = 0, level = 255;
    for (let Y = gy * step; Y < y1; Y++) for (let X = gx * step; X < x1; X++) { const i = (Y * w + X) * 4; hist[(d[i] + d[i + 1] * 2 + d[i + 2]) >> 2]++; n++; }
    while (level && (seen += hist[level]) < n * .3) level--;
    seen = 0;
    for (let Y = gy * step; Y < y1; Y++) for (let X = gx * step; X < x1; X++) { const i = (Y * w + X) * 4; if ((d[i] + d[i + 1] * 2 + d[i + 2]) >> 2 >= level) { seen++; for (let k = 0; k < 3; k++) sum[k] += d[i + k]; } }
    for (let k = 0; k < 3; k++) light[k][gy * gw + gx] = sum[k] / seen;
    l[gy * gw + gx] = level;
  }
  const near = (gx, gy, r) => { const o = []; for (let b = Math.max(0, gy - r); b <= Math.min(gh - 1, gy + r); b++) for (let a = Math.max(0, gx - r); a <= Math.min(gw - 1, gx + r); a++) o.push(b * gw + a); return o; };
  const paper = light.map(() => new Float32Array(gw * gh));
  for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {   // a square full of ink, or a picture on the sheet, takes the paper around it
    const list = near(gx, gy, 5).sort((a, b) => l[b] - l[a]), top = l[list[Math.floor(list.length * .15)]], i = gy * gw + gx, from = l[i] > top * .82 ? [i] : list.slice(0, Math.max(3, list.length >> 2));
    for (let k = 0; k < 3; k++) paper[k][i] = from.reduce((s, j) => s + light[k][j], 0) / from.length;
  }
  const even = paper.map(p => blur(p, gw, gh, 1));
  for (let Y = 0; Y < h; Y++) for (let X = 0; X < w; X++) {
    const u = clamp((X + .5) / step - .5, 0, gw - 1), v = clamp((Y + .5) / step - .5, 0, gh - 1), a = Math.min(u | 0, Math.max(0, gw - 2)), b = Math.min(v | 0, Math.max(0, gh - 2)), e = u - a, f = v - b, p = b * gw + a, r = gw > 1 ? 1 : 0, s = gh > 1 ? gw : 0, i = (Y * w + X) * 4;
    let grey = 0;
    for (let k = 0; k < 3; k++) {
      const q = even[k], t = d[i + k] / ((q[p] * (1 - e) + q[p + r] * e) * (1 - f) + (q[p + s] * (1 - e) + q[p + s + r] * e) * f);
      grey += t / 3;
      d[i + k] = (t - .1) / .82 * 255;
    }
    if (bw) d[i] = d[i + 1] = d[i + 2] = grey < .72 ? 0 : 255;
  }
  x.putImageData(im, 0, 0);
  return c;
}
const trimmed = q => {         // a millimetre inside the edge: nothing of the table comes along. Not where the photo itself ends
  const mx = q.reduce((s, p) => s + p[0], 0) / 4, my = q.reduce((s, p) => s + p[1], 0) / 4, cut = (v, m) => v < .002 || v > .998 ? v : v + (m - v) * .011;
  return q.map(([x, y]) => [cut(x, mx), cut(y, my)]);
};
const pageFrom = (src, s, longest) => { const c = flatten(src, s.look === 'as' ? s.corners : trimmed(s.corners), s.turn, longest); return s.look === 'as' ? c : cleaned(c, s.look === 'bw'); };

async function pagesFromPhotos(shots, tell = () => {}) {   // the PDF
  const doc = await PDFDocument.create(), ctx = doc.context;
  for (const [n, s] of shots.entries()) {
    tell(n + 1);
    const im = await createImageBitmap(s.file), c = pageFrom(im, s, 3508);   // A4 at 300 dots per inch
    im.close();
    const w = c.width, h = c.height, long = Math.max(w, h), short = Math.min(w, h), k = Math.min(841.89 / long, 595.28 / short), a4 = Math.abs(long / short / Math.SQRT2 - 1) < .01, [W, H] = a4 ? (w > h ? [841.89, 595.28] : [595.28, 841.89]) : [w * k, h * k], pg = doc.addPage([W, H]);
    let pic;
    if (s.look === 'bw') {
      const d = c.getContext('2d').getImageData(0, 0, w, h).data, row = (w + 7) >> 3, bits = new Uint8Array(row * h);
      for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) if (d[i]) bits[y * row + (x >> 3)] |= 128 >> (x & 7);
      pic = ctx.register(ctx.flateStream(bits, {Type: 'XObject', Subtype: 'Image', Width: w, Height: h, ColorSpace: 'DeviceGray', BitsPerComponent: 1}));
    } else pic = (await doc.embedJpg(await (await new Promise(r => c.toBlob(r, 'image/jpeg', .85))).arrayBuffer())).ref;
    c.width = c.height = 0;
    pg.node.setXObject(N('Photo'), pic);
    pg.node.set(N('Contents'), ctx.register(ctx.stream(`q ${W} 0 0 ${H} 0 0 cm /Photo Do Q`)));
  }
  return doc.save();
}

/* ---------- the window ---------- */

let shots = [], shot = null, shotsFresh = true, seeing = false;
const KNOB = ['Upper left corner', 'Upper right corner', 'Lower right corner', 'Lower left corner'];
async function openPhotos(files, fresh) {
  if (!$('photoDlg').open) { shots = []; shot = null; shotsFresh = fresh; }
  document.body.classList.add('busy');
  for (const file of files) {
    try {
      const im = await createImageBitmap(file), k = Math.min(1, 1400 / Math.max(im.width, im.height)), small = document.createElement('canvas');   // the photo itself is read again when the page is made: many big photos don't fit in a phone's memory
      small.width = Math.round(im.width * k); small.height = Math.round(im.height * k);
      const x = small.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(im, 0, 0, small.width, small.height); im.close();
      const found = findSheet(small);
      shots.push({id: uid(), file, small, corners: found || FULL.map(p => [...p]), turn: 0, look: found ? 'paper' : 'as'});
    } catch (e) {
      console.warn(e);
      toast(`${file.name} can't be read as a photo.${/\.hei[cf]$/i.test(file.name) ? ' Save it as a JPG first.' : ''}`);
    }
  }
  document.body.classList.remove('busy');
  if (!shots.length) return;
  shot ||= shots[0];
  seeing = false;
  if (!$('photoDlg').open) $('photoDlg').showModal();
  drawShots();
}
function drawShots() {
  $('shots').hidden = shots.length < 2;
  $('shots').replaceChildren(...shots.map((s, n) => {
    const b = document.createElement('button'), c = document.createElement('canvas'), k = 64 / Math.max(s.small.width, s.small.height);
    b.type = 'button'; b.setAttribute('aria-pressed', s === shot); b.setAttribute('aria-label', `Photo ${n + 1}`);
    c.width = s.small.width * k; c.height = s.small.height * k; c.getContext('2d').drawImage(s.small, 0, 0, c.width, c.height);
    b.append(c);
    b.onclick = () => { shot = s; seeing = false; drawShots(); };
    return b;
  }));
  $('shotAll').hidden = shots.length < 2;
  $('photoOk').textContent = shots.length > 1 ? `Make ${shots.length} pages` : 'Make the page';
  drawShot();
}
function drawShot() {
  const c = $('shotPic'), s = shot, r = seeing ? pageFrom(s.small, s, 1400) : s.small;
  c.width = r.width; c.height = r.height;
  c.getContext('2d').drawImage(r, 0, 0);
  $('shotBox').style.setProperty('--shape', r.width / r.height);
  $('shotBox').classList.toggle('seeing', seeing);
  $('shotLook').value = s.look;
  $('shotSee').setAttribute('aria-pressed', seeing);
  $('shotHint').textContent = seeing ? 'This is how the page will look.' : s.corners.every((p, i) => span(p, FULL[i]) < .001) ? 'The whole photo becomes the page. To use only a part, drag the corners.' : 'Drag the corners to the corners of the sheet.';
  $('shotNet').setAttribute('points', s.corners.map(([x, y]) => `${x * 100},${y * 100}`).join(' '));
  for (const [i, k] of [...$('shotBox').querySelectorAll('.knob')].entries()) { k.style.left = s.corners[i][0] * 100 + '%'; k.style.top = s.corners[i][1] * 100 + '%'; }
}
function setCorner(i, x, y) {  // only shapes that can be a sheet: no side may cross another
  const q = shot.corners.map((p, n) => n === i ? [clamp(x, 0, 1), clamp(y, 0, 1)] : p), turnAt = n => { const [a, b, c] = [q[(n + 3) % 4], q[n], q[(n + 1) % 4]]; return (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]); };
  if ([0, 1, 2, 3].every(n => turnAt(n) > .004)) { shot.corners = q; if (shot.look === 'as' && !shot.chosen) shot.look = 'paper'; }
  drawShot();
}
function loupe(i, left) {      // what is under the finger, enlarged, on the other side
  const c = $('loupe'), x = c.getContext('2d'), [px, py] = shot.corners[i], s = shot.small, R = 30;
  c.hidden = i == null; c.style.left = left ? 'auto' : '8px'; c.style.right = left ? '8px' : 'auto';
  x.fillStyle = '#888'; x.fillRect(0, 0, 120, 120);
  x.drawImage(s, px * s.width - R, py * s.height - R, 2 * R, 2 * R, 0, 0, 120, 120);
  x.strokeStyle = '#1668e3'; x.lineWidth = 2; x.beginPath(); x.moveTo(60, 40); x.lineTo(60, 80); x.moveTo(40, 60); x.lineTo(80, 60); x.stroke();
}
KNOB.forEach((name, i) => {
  const k = document.createElement('button');
  k.type = 'button'; k.className = 'knob'; k.setAttribute('aria-label', name + '. Move it with the arrow keys.');
  let grip = null;
  k.onpointerdown = e => { e.preventDefault(); k.focus(); k.setPointerCapture(e.pointerId); const b = $('shotPic').getBoundingClientRect(); grip = [e.clientX - b.left - shot.corners[i][0] * b.width, e.clientY - b.top - shot.corners[i][1] * b.height]; loupe(i, shot.corners[i][0] < .5); };
  k.onpointermove = e => { if (!grip) return; const b = $('shotPic').getBoundingClientRect(), x = (e.clientX - b.left - grip[0]) / b.width; setCorner(i, x, (e.clientY - b.top - grip[1]) / b.height); loupe(i, shot.corners[i][0] < .5); };
  k.onpointerup = k.onpointercancel = () => { grip = null; $('loupe').hidden = true; };
  k.onkeydown = e => { const m = {ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1]}[e.key]; if (m) { e.preventDefault(); const s = e.shiftKey ? .02 : .002; setCorner(i, shot.corners[i][0] + m[0] * s, shot.corners[i][1] + m[1] * s); } };
  $('shotBox').append(k);
});
$('shotLook').onchange = e => { shot.look = e.target.value; shot.chosen = true; if (shot.look !== 'as') seeing = true; drawShot(); };
$('shotAll').onclick = () => { for (const s of shots) { s.look = shot.look; s.chosen = true; } toast('All photos will look like this one'); };
$('shotTurn').onclick = () => { shot.turn = (shot.turn + 1) % 4; seeing = true; drawShot(); };
$('shotWhole').onclick = () => { shot.corners = FULL.map(p => [...p]); seeing = false; drawShot(); };
$('shotSee').onclick = () => { seeing = !seeing; drawShot(); };
$('shotOut').onclick = () => { const n = shots.indexOf(shot); shots.splice(n, 1); if (!shots.length) { $('photoDlg').close(); return; } shot = shots[Math.min(n, shots.length - 1)]; seeing = false; drawShots(); };
$('photoAdd').onclick = () => $('filePhotos').click();
$('photoCancel').onclick = () => $('photoDlg').close();
$('photoDlg').onclose = () => { shots = []; shot = null; };
$('filePhotos').onchange = e => { const f = [...e.target.files]; e.target.value = ''; if (f.length) openPhotos(f, $('app').hidden); };
$('photosBtn').onclick = $('addPhotos').onclick = () => $('filePhotos').click();
$('photoOk').onclick = async () => {
  const b = $('photoOk'), list = shots, fresh = shotsFresh;
  b.disabled = true;
  await new Promise(r => setTimeout(r, 30));
  try {
    const bytes = await pagesFromPhotos(list, n => { b.textContent = `Photo ${n} of ${list.length}…`; }), name = list[0].file.name.replace(/\.\w+$/, '') || 'Photos';
    $('photoDlg').close();
    await openFiles([new File([bytes], name + '.pdf', {type: 'application/pdf'})], fresh);
    if (fresh) { savedState = ''; backup(); }             // this PDF is nowhere yet but here
  } catch (e) { console.error(e); toast(`The pages could not be made: ${e.message}`); }
  b.disabled = false;
};
