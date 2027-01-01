'use strict';
/* Patches on paper that is not equally bright everywhere, as in a photo of a page: lighter near the lamp, darker to one side. The paper is measured
   in many places all around the patch, and the patch blends those colours. They are kept as a short text: how many places along, how many down, and the colours. */

function shadeOf(v, p, b) {    // for a box {x, y, w, h, r}: '' if one colour will do
  if (!v?.canvas) return '';
  const C = v.canvas, k = C.width / p.w, e = boxAt(b.x, b.y, b.w, b.h, b.r).map((n, i) => (n + (i < 2 ? -4 : 4)) * k), x0 = clamp(Math.floor(e[0]), 0, C.width - 1), y0 = clamp(Math.floor(e[1]), 0, C.height - 1), W = clamp(Math.ceil(e[2]), x0 + 1, C.width) - x0, H = clamp(Math.ceil(e[3]), y0 + 1, C.height) - y0;
  const d = C.getContext('2d').getImageData(x0, y0, W, H).data, nx = clamp(Math.round(b.w / 18), 2, 16), ny = clamp(Math.round(b.h / 18), 2, 16), c = Math.cos(b.r * Math.PI / 180), s = Math.sin(b.r * Math.PI / 180), step = Math.max(.25, 1 / k);
  const look = (lx0, lx1, ly0, ly1) => {   // the paper's colour in a small area: the middle of the commonest brightness, so that letters don't count
    const dots = [], bright = new Uint32Array(258), same = new Map();
    for (let y = ly0; y <= ly1; y += step) for (let x = lx0; x <= lx1; x += step) {
      const X = Math.floor((b.x + x * c - y * s) * k) - x0, Y = Math.floor((b.y + x * s + y * c) * k) - y0, i = (Y * W + X) * 4;
      if (X < 0 || Y < 0 || X >= W || Y >= H || !d[i + 3]) continue;
      const l = Math.round((d[i] * 3 + d[i + 1] * 6 + d[i + 2]) / 10), q = d[i] << 16 | d[i + 1] << 8 | d[i + 2];
      dots.push([d[i], d[i + 1], d[i + 2], l]); bright[l]++; same.set(q, (same.get(q) || 0) + 1);
    }
    if (dots.length < 12) return null;
    let best = 0, most = -1;
    for (let l = 0, n = 0; l < 256; l++) { n += bright[l] - (l > 12 ? bright[l - 13] : 0); if (n > most) { most = n; best = l - 6; } }
    if (most < dots.length * .35) return null;
    const [top, often] = [...same].reduce((a, q) => q[1] > a[1] ? q : a);
    if (often > dots.length * .35) return {c: [top >> 16, top >> 8 & 255, top & 255], l: Math.round(((top >> 16) * 3 + (top >> 8 & 255) * 6 + (top & 255)) / 10), flat: true};   // drawn, not photographed
    const near = dots.filter(q => Math.abs(q[3] - best) < 7), q = [0, 1, 2].map(i => near.reduce((n, q) => n + q[i], 0) / near.length);
    return {c: q, l: best, flat: false};
  };
  const at = (i, n, size) => { const m = size * i / (n - 1), half = Math.max(size / (n - 1) / 2, 5); return [clamp(m - half, 0, Math.max(0, size - half)), clamp(m + half, Math.min(size, half), size)]; };
  const side = (n, f) => Array.from({length: n}, (_, i) => f(i)), ring = [
    ...side(nx, i => ({u: i / (nx - 1), t: 0, ...look(...at(i, nx, b.w), -3, -.6)})), ...side(ny, i => ({u: 1, t: i / (ny - 1), ...look(b.w + .6, b.w + 3, ...at(i, ny, b.h))})),
    ...side(nx, i => ({u: 1 - i / (nx - 1), t: 1, ...look(...at(nx - 1 - i, nx, b.w), b.h + .6, b.h + 3)})), ...side(ny, i => ({u: 0, t: 1 - i / (ny - 1), ...look(-3, -.6, ...at(ny - 1 - i, ny, b.h))}))];
  // light changes little by little: where the colour jumps, something else begins, such as a dark table head or a coloured box
  const got = ring.filter(q => q.c), runs = [];
  if (got.length < ring.length * .4) return '';
  const jump = (a, b) => Math.abs(a.l - b.l) > (a.flat && b.flat ? 2 : 15);
  for (const q of got) { if (runs.length && !jump(runs.at(-1).at(-1), q)) runs.at(-1).push(q); else runs.push([q]); }
  if (runs.length > 1 && !jump(got.at(-1), got[0])) runs[0] = [...runs.pop(), ...runs[0]];
  let paper = runs.reduce((a, r) => r.length > a.length ? r : a);
  if (paper.length < ring.length * .4) return '';
  // a smooth surface through them: for the places where the paper can't be seen, and to find odd ones
  const base = q => [1, q.u, q.t, q.u * q.t, q.u * q.u, q.t * q.t];
  let fit = null;
  for (let round = 0; round < 3; round++) {
    const now = [0, 1, 2].map(i => solve(paper.map(base), paper.map(q => q.c[i]))), of = q => now.map(w => w.reduce((n, a, j) => n + a * base(q)[j], 0));
    fit = of;
    const good = paper.filter(q => of(q).every((n, i) => Math.abs(n - q.c[i]) < 9));
    if (good.length === paper.length || good.length < ring.length * .4) break;
    paper = good;
  }
  const all = ring.map(q => paper.includes(q) ? q.c : fit(q).map((n, i) => clamp(n, Math.min(...paper.map(w => w.c[i])) - 12, Math.max(...paper.map(w => w.c[i])) + 12)));
  const even = all.map((q, n) => { const a = all[(n + all.length - 1) % all.length], z = all[(n + 1) % all.length]; return q.map((v, i) => clamp(Math.round((a[i] + 2 * v + z[i]) / 4), 0, 255)); });
  if ([0, 1, 2].every(i => Math.max(...even.map(q => q[i])) - Math.min(...even.map(q => q[i])) < 5)) return '';
  const top = even.slice(0, nx), right = even.slice(nx, nx + ny), low = even.slice(nx + ny, 2 * nx + ny).reverse(), left = even.slice(2 * nx + ny).reverse();
  return `${nx}.${ny}.${[...top, ...low, ...left, ...right].map(q => hex(...q).slice(1)).join('')}`;
}
function solve(rows, want) {   // least squares; held back a little, so that few points don't make wild curves
  const n = rows[0].length, A = Array.from({length: n}, (_, i) => [...Array.from({length: n}, (_, j) => rows.reduce((s, r) => s + r[i] * r[j], 0) + (i === j && i ? .02 * (i > 2 ? 4 : 1) : 0)), rows.reduce((s, r, k) => s + r[i] * want[k], 0)]);
  for (let i = 0; i < n; i++) {
    let m = i;
    for (let j = i + 1; j < n; j++) if (Math.abs(A[j][i]) > Math.abs(A[m][i])) m = j;
    [A[i], A[m]] = [A[m], A[i]];
    for (let j = 0; j < n; j++) if (j !== i && A[i][i]) { const f = A[j][i] / A[i][i]; for (let k = i; k <= n; k++) A[j][k] -= f * A[i][k]; }
  }
  return A.map((r, i) => r[i] ? r[n] / r[i] : 0);
}

const shades = new Map();      // pictures of them, by what they show
function shadeCanvas(s, [u0, t0, u1, t1], w, h) {   // the part from u0, t0 to u1, t1 of a patch, w by h points big
  const key = [s, u0, t0, u1, t1, Math.round(w), Math.round(h)].join();
  if (shades.has(key)) return shades.get(key);
  const [nx, ny, all] = s.split('.'), X = +nx, Y = +ny, col = Array.from({length: 2 * (X + Y)}, (_, n) => [0, 2, 4].map(i => parseInt(all.substr(n * 6 + i, 2), 16))), W = clamp(Math.ceil(w / 2), 2, 300), H = clamp(Math.ceil(h / 2), 2, 400);
  const c = document.createElement('canvas'), im = new ImageData(W, H), along = (from, n, at, i) => { const q = clamp(at, 0, 1) * (n - 1), a = Math.min(n - 2, Math.floor(q)), f = q - a; return col[from + a][i] * (1 - f) + col[from + a + 1][i] * f; };
  const corner = i => [(col[0][i] + col[2 * X][i]) / 2, (col[X - 1][i] + col[2 * X + Y][i]) / 2, (col[X][i] + col[2 * X + Y - 1][i]) / 2, (col[2 * X - 1][i] + col[2 * X + 2 * Y - 1][i]) / 2], corners = [0, 1, 2].map(corner);
  for (let y = 0, j = 0; y < H; y++) for (let x = 0; x < W; x++, j += 4) {
    const u = clamp(u0 + (x + .5) / W * (u1 - u0), 0, 1), t = clamp(t0 + (y + .5) / H * (t1 - t0), 0, 1);
    for (let i = 0; i < 3; i++) { const [a, b, d, e] = corners[i]; im.data[j + i] = along(0, X, u, i) * (1 - t) + along(X, X, u, i) * t + along(2 * X, Y, t, i) * (1 - u) + along(2 * X + Y, Y, t, i) * u - (a * (1 - u) * (1 - t) + b * u * (1 - t) + d * (1 - u) * t + e * u * t); }
    im.data[j + 3] = 255;
  }
  c.width = W; c.height = H;
  c.getContext('2d').putImageData(im, 0, 0);
  if (shades.size > 400) shades.clear();
  shades.set(key, c);
  return c;
}
function shadePart(cover, c) { // which part of a cover's shade one of its boxes shows; null if it has none
  const s = cover.shade;
  if (!s) return null;
  const [x, y] = rot(c.x - s.x, c.y - s.y, -cover.r);
  return shadeCanvas(s.s, [x / s.w, y / s.h, (x + c.w) / s.w, (y + c.h) / s.h].map(n => Math.round(n * 1e4) / 1e4), c.w, c.h);
}
const shadeCss = c => `0 0/100% 100% no-repeat url(${c.url ||= c.toDataURL()})`;
function onPaper(p, o) {       // give a white-out the colour of the paper that it is on
  const v = V.get(p.id), s = shadeOf(v, p, o);
  o.color = paperAt(v, p, o);
  if (s) o.shade = s; else delete o.shade;
}
