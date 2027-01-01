'use strict';
/* Paragraphs. When an edited line gets too long, its last words move to the next line, and so on down the paragraph;
   when it gets shorter, words move back up. This happens when typing ends, so that the text doesn't jump under the cursor.

   s runs along a line and t down the page, both in points, in the page's base frame turned by the text's own angle. */

const paraCache = new WeakMap();
function parasOf(lines, rules, p) {   // every line of a page belongs to one paragraph: {id, r, rows, right, just, fixed}
  if (!paraCache.has(lines)) paraCache.set(lines, findParas(lines, rules, p));
  const list = paraCache.get(lines);
  return p?.moved ? list.map(q => p.moved[q.id] ? carried(q, p.moved[q.id]) : q) : list;
}
const ownStyle = L => ({font: L.own || L.font, size: L.size, b: L.b, i: L.i});
const firstWord = L => L.text.trim().split(/\s+/)[0];

function findParas(lines, rules, p) {
  const out = [];
  for (const r of new Set(lines.map(L => Math.round(L.r * 2) / 2))) {
    const at = (x, y) => rot(x, y, -r), list = lines.map((L, n) => ({L, n, s: at(L.x, L.y)[0], t: at(L.x, L.y)[1]})).filter(q => Math.round(q.L.r * 2) / 2 === r).sort((a, b) => a.t - b.t || a.s - b.s);
    const marks = rules.map(q => { const a = at(q[0], q[1]), b = at(q[2], q[3]); return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])]; });
    const posts = marks.filter(m => m[3] - m[1] > m[2] - m[0]), bars = marks.filter(m => m[3] - m[1] <= m[2] - m[0]);
    const corners = [[0, 0], [p.w, 0], [0, p.h], [p.w, p.h]].map(q => at(...q)[0]), edge = [Math.min(...corners), Math.max(...corners)];

    // rows: pieces side by side on one baseline, up to a wide gap or a table line
    const bands = [];
    for (const q of [...list].sort((a, b) => b.L.size - a.L.size)) {   // big letters first: small raised ones belong to them
      const b = bands.find(b => Math.abs(b.t - q.t) < Math.max(b.size, q.L.size) * (q.L.size < b.size * .8 ? .5 : .25));
      if (b) b.q.push(q); else bands.push({t: q.t, size: q.L.size, q: [q]});
    }
    const rows = [];
    for (const b of bands) {
      let row = null;
      for (const q of b.q.sort((x, y) => x.s - y.s)) {
        const gap = row && q.s - row.s1, wall = row && posts.some(m => m[0] > row.s1 - 1 && m[0] < q.s + 1 && m[1] < b.t - b.size * .2 && m[3] > b.t - b.size * .5);
        if (!row || wall || gap > Math.max(row.size, q.L.size) * 1.2) rows.push(row = {n: [], s0: q.s, s1: q.s, t: b.t, size: 0});
        row.n.push(q.n); row.s1 = Math.max(row.s1, q.s + q.L.w); row.size = Math.max(row.size, q.L.size);
      }
    }
    rows.sort((a, b) => a.t - b.t || a.s0 - b.s0);

    // blocks: rows below each other at even distances
    const used = new Set(), next = (a, lead, left) => rows.filter(b => !used.has(b) && b.t > a.t + a.size * .7 && b.s0 < a.s1 && b.s1 > a.s0).sort((x, y) => x.t - y.t)
      .slice(0, 1).find(b => Math.abs(b.size - a.size) < a.size * .1 && b.t - a.t < a.size * 2.2 && (!lead || Math.abs(b.t - a.t - lead) < Math.max(.6, lead * .06))
        && (left == null ? Math.abs(b.s0 - a.s0) < a.size * 6 : Math.abs(b.s0 - left) < a.size * .2 || b.s0 > left && b.s0 - left < a.size * 6)
        && !bars.some(m => m[1] > a.t && m[3] < b.t - b.size * .5 && (m[0] < Math.min(a.s0, b.s0) - a.size * .15 || m[2] > Math.max(a.s1, b.s1) + a.size * .15)));
    const blocks = [];
    for (const row of rows) {
      if (used.has(row)) continue;
      used.add(row);
      const block = [row];
      let lead = 0, left = null;
      for (let b; (b = next(block.at(-1), lead, left)); block.push(b)) { lead ||= b.t - block.at(-1).t; left = left == null ? Math.min(b.s0, row.s0) : Math.min(left, b.s0); used.add(b); }
      blocks.push({rows: block, lead, right: Math.max(...block.map(q => q.s1))});
    }

    const wide = blocks.filter(b => b.rows.length > 2), margin = clamp(Math.min(...rows.map(q => q.s0)) - edge[0], 18, 90);
    for (const b of blocks) {
      let {right} = b;
      const [a] = b.rows, mid = q => (q.s0 + q.s1) / 2, box = {t0: a.t - a.size, t1: b.rows.at(-1).t + a.size * .3};
      const several = b.rows.length > 1, uneven = several && b.rows.some(q => Math.abs(q.s0 - a.s0) > a.size * .5);
      const fixed = uneven && (b.rows.every(q => Math.abs(mid(q) - mid(a)) < a.size * .3) || b.rows.every(q => Math.abs(q.s1 - a.s1) < .5) && b.rows.some((q, i) => i > 1 && Math.abs(q.s0 - b.rows[1].s0) > a.size * .5));
      if (b.rows.length < 3) {   // too short to show how wide the text may be: as wide as other text here, but not into the next column
        const like = wide.filter(q => q.rows.some(w => Math.abs(w.s0 - a.s0) < a.size * 4) && q.right > right).map(q => q.right), room = like.length ? Math.max(...like) : edge[1] - margin;
        const beside = rows.filter(q => !b.rows.includes(q) && q.t > box.t0 && q.t < box.t1 + q.size && q.s0 > right).map(q => q.s0 - q.size);
        if (!several || !justified(b.rows)) right = Math.max(right, Math.min(room, ...beside));
      }
      const wall = Math.min(...posts.filter(m => m[0] > a.s0 && m[0] > Math.max(...b.rows.map(q => q.s1)) - 1 && m[1] < box.t1 && m[3] > box.t0).map(m => m[0] - 2));
      right = Math.max(Math.min(right, wall), ...b.rows.map(q => q.s1));

      // a block can hold several paragraphs: a new one starts where the next word would still have fitted, at an indent, or at a list number
      const left = Math.min(...b.rows.slice(1).map(q => q.s0), several ? Infinity : a.s0);
      let para = null;
      const starts = (q, prev) => {
        const L = lines[q.n[0]], P = lines[prev.n.at(-1)];
        if (/^(\(?([a-z]|\d{1,3}|[ivx]{1,5})[.)]|[•●▪■□○‣◦·*✓✔➢➤❖\uf0a7\uf0b7\uf0d8–—-])(\s|$)/i.test(L.text) && q.s0 <= left + a.size * .2) return true;
        if (q.s0 > left + a.size * .8) return true;
        if (L.fontName !== P.fontName || !L.fat !== !P.fat) return true;   // text rarely changes its font right at the end of a line
        return prev.s1 + textWidth(ownStyle(P), ' ') + textWidth(ownStyle(L), firstWord(L)) < right - a.size * .4;
      };
      b.rows.forEach((q, i) => {
        if (!para || starts(q, b.rows[i - 1])) out.push(para = {id: q.n[0], r, rows: [], right, lead: b.lead || a.size * 1.2, fixed, wall: Number.isFinite(wall)});
        para.rows.push(q);
      });
      // How far a line may go. The PDF doesn't say, but a paragraph's lines do: the next word did not fit any more. Where nothing speaks against it, up to the page's margin
      if (!justified(b.rows)) {
        const paras = [...new Set(b.rows.map(q => out.find(w => w.rows.includes(q))))], nextWord = w => w.rows.slice(1).map((q, i) => { const L = lines[q.n[0]], P = lines[w.rows[i].n.at(-1)]; return w.rows[i].s1 + textWidth(ownStyle(P), ' ') + textWidth(ownStyle(L), firstWord(L)) - .5; });
        const ends = Math.min(...paras.flatMap(nextWord));
        for (const w of paras) {
          const size = w.rows[0].size, most = Math.max(...w.rows.map(q => q.s1)), t0 = w.rows[0].t - size, t1 = w.rows.at(-1).t + size * .3;
          const cap = Math.min(edge[1] - 14, wall, ...rows.filter(q => !w.rows.includes(q) && q.t > t0 && q.t < t1 + q.size * .7 && q.s0 > most).map(q => q.s0 - size));
          const wide = b.rows.length < 3 ? right : Math.min(ends, cap, Math.max(right, edge[1] - margin)), tight = w.rows.length === 1 && b.rows.length > 1 && w !== paras.at(-1);
          w.limit = Math.max(right, wide, Math.min(most + size * 1.2, ends, cap), tight && ends === Infinity ? cap : 0);   // a line of its own with others right below it had better go on than cover them
        }
      }
    }
    function justified(list) { return list.length > 1 && list.slice(0, -1).some(q => q.n.some(n => { const L = lines[n], c = L.text.trim().split(/\s+/).length - 1; return c && Math.abs(L.w - textWidth(ownStyle(L), L.text)) / c > L.size * .012; })); }
    const in0 = Math.min(...rows.map(q => q.s0)) - edge[0], mids = [...wide.map(b => [Math.min(...b.rows.map(q => q.s0)), b.right]), [edge[0] + in0, edge[1] - in0]];   // the text's own edges, and the page's margins
    for (const q of out) if (q.r === r) for (const row of q.rows) sideOf(row, q, rows, posts, mids, edge);
    for (const q of out) if (q.r === r && q.just == null) q.just = q.rows.length > 1 && q.rows.slice(0, -1).every(w => Math.abs(w.s1 - q.right) < 1) && justified(q.rows);
  }
  return out;
}

/* Which side of a row stays in place when its text gets longer: the left one, the right one (numbers in a table) or neither (centred).
   The texts above and below in the same column tell; if they are all as wide as this one, the distance to the table lines does. */
function sideOf(row, para, rows, posts, mids, edge) {
  const {s0, s1, t, size} = row, mid = (s0 + s1) / 2, wallsOf = q => {
    const by = posts.filter(m => m[1] < q.t - q.size * .2 && m[3] > q.t - q.size * .5).map(m => (m[0] + m[2]) / 2);
    return [Math.max(-Infinity, ...by.filter(x => x < q.s0 + 1)), Math.min(Infinity, ...by.filter(x => x > q.s1 - 1))];
  };
  const [a, b] = row.walls = wallsOf(row), boxed = Number.isFinite(b) || Number.isFinite(a), same = (x, y) => x === y || Math.abs(x - y) < 1.5;
  row.align = '';
  if (para.rows.length > 1 && !para.fixed) return;
  const peers = rows.filter(q => q !== row && q.s0 < s1 && q.s1 > s0 && Math.abs(q.size - size) < size * .3 && Math.abs(q.s1 - q.s0 - s1 + s0) > size * .15
    && (boxed ? wallsOf(q).every((x, i) => same(x, [a, b][i])) : Math.abs(q.t - t) < size * 9));
  const count = f => peers.filter(q => Math.abs(f(q) - f(row)) < .6 + size * .03).length, l = count(q => q.s0), r = count(q => q.s1), c = count(q => (q.s0 + q.s1) / 2);
  if (Math.max(l, r, c)) { row.align = l >= Math.max(r, c) ? '' : r >= c ? 'right' : 'center'; return; }
  for (const [x0, x1] of boxed ? [[Number.isFinite(a) ? a : edge[0], Number.isFinite(b) ? b : edge[1]]] : mids) {
    const gl = s0 - x0, gr = x1 - s1;
    if (Math.abs(gl - gr) < (boxed ? 1.5 : 1) && gl > size * (boxed ? .8 : 2)) row.align ||= 'center';
    else if (gr < size * (boxed ? 1.2 : .1) && gr > -1 && gl > gr + size * (boxed ? .8 : 8)) row.align ||= 'right';
  }
}
function seatOf(p, n) {        // for a line: {align, before}, the side that stays in place and the pieces in front of it in the same row
  const v = V.get(p.id), hit = v.rules && rowOf(parasOf(v.lines, v.rules, p), {line: n}), row = hit?.[0].rows[hit[1]];
  return row?.align ? {align: row.align, before: row.n.slice(0, row.n.indexOf(n))} : {};
}
function overCell(p, o) {      // is the text now wider than its table cell?
  const v = V.get(p.id), hit = v?.lines && v.rules && rowOf(parasOf(v.lines, v.rules, p), o), row = hit?.[0].rows[hit[1]];
  if (!row?.walls) return false;
  const [dx, dy] = rot(0, baseline(o) * o.size, o.r), [s, t] = rot(o.x + dx, o.y + dy, -hit[0].r);
  return Math.abs(t - row.t) < row.size * .5 && (s < row.walls[0] - .5 || s + textWidth(o, o.text) > row.walls[1] + .5);
}

const styleKey = o => JSON.stringify([o.font, o.size, o.b, o.i, o.fat || 0, o.color, o.cs || 0]);
function rowOf(paras, o) {     // the paragraph and row that a text object is in, or null
  for (const q of paras) {
    if (o.at) { if (o.at[0] === q.id) return [q, o.at[1]]; continue; }
    const k = q.rows.findIndex(w => w.n.includes(o.line));
    if (k >= 0) return [q, k];
  }
  return null;
}

/* A paragraph as it is now: st.all are its rows {k, items, spare, s0, t}, st.words its words, each made of parts in one style, and st.first[k] the number of the
   first word of row k. word.gap: how many spaces are in front of it; word.end: a new line was made after it by hand. Null if it can't be worked with. */
function paraState(p, para) {
  const v = V.get(p.id), at = (x, y) => rot(x, y, -para.r), on = n => at(v.lines[n].x + (para.by?.[0] || 0), v.lines[n].y + (para.by?.[1] || 0)), base = q => { const [dx, dy] = rot(0, baseline(q) * q.size, q.r); return at(q.x + dx, q.y + dy); };   // an object's place on its line
  // untouched pieces are looked at through the object that would replace them
  const objs = new Map(p.objs.filter(q => q.t === 'text' && q.line != null).map(q => [q.line, q])), all = [], astray = q => Math.abs(q.r - para.r) > 1;
  const row = k => all[k] ||= {k, items: [], spare: [], s0: (para.rows[k] || para.rows.at(-1)).s0, t: para.rows[k]?.t ?? para.rows.at(-1).t + (k - para.rows.length + 1) * para.lead};
  let bad = false;
  para.rows.forEach((w, k) => {
    for (const n of w.n) {
      const q = objs.get(n) || textFor(p, n), [s, t] = base(q), [, t0] = on(n);
      if (q.on) { bad = true; return; }
      if (q.text.trim() && (astray(q) || Math.abs(t - t0) > w.size * .4 || q.text.includes('\n'))) continue;   // moved somewhere else by hand
      row(k)[q.text.trim() ? 'items' : 'spare'].push({q, s, rise: t0 - w.t});
    }
    row(k);
  });
  for (const q of p.objs) if (q.at?.[0] === para.id && q.text.trim()) { const [s, t] = base(q), k = q.at[1], w = para.rows[k]?.t ?? para.rows.at(-1).t + (k - para.rows.length + 1) * para.lead; if (!astray(q) && Math.abs(t - w) < q.size * .6) row(k).items.push({q, s, rise: t - w}); }
  if (bad) return null;
  for (let k = 0; k < all.length; k++) row(k).items.sort((a, b) => a.s - b.s);   // lines that were left empty by hand have no items

  const wordsOf = items => {
    const list = [];
    let open = null, end = 0;
    for (const i of items) {
      if (open && (i.s - end > i.q.size * .12 || /^\s/.test(i.q.text))) open = null;
      let n = 0;
      for (const [, gap, w] of i.q.text.matchAll(/(\s*)(\S+)/g)) {
        if (n++) open = null;
        if (!open) { list.push(open = []); open.gap = gap.length || 1; }
        const key = styleKey(i.q) + Math.round(i.rise * 10), last = open.at(-1);
        if (last?.key === key) last.text += w; else open.push({text: w, q: i.q, rise: i.rise, key});
      }
      if (/\s$/.test(i.q.text)) open = null;
      end = i.s + textWidth(i.q, i.q.text);
    }
    if (list.length && items.at(-1).q.brk) list.at(-1).end = true;
    return list;
  };
  const words = [], first = [], full = all.findLastIndex(w => w.items.length);
  for (const w of all) { first.push(words.length); if (w.items.length) words.push(...wordsOf(w.items)); else if (w.k < full && words.at(-1)?.end) words.push(Object.assign([], {gap: 1, end: true})); }
  first.push(words.length);
  const fresh = () => para.rows.map(w => w.n.map(n => { const q = textFor(p, n); return {q, s: base(q)[0], rise: on(n)[1] - w.t}; }));
  const parked = !!para.by || para.rows.some(w => w.n.some(n => v.lines[n].parked));   // its text is no longer in the place that it has in the PDF, or has left the page (see down.js): then the objects stay, also with the original text
  const st = {p, v, para, parked, all, row, words, first, fresh, was: fresh().map(wordsOf), mine: q => q.at?.[0] === para.id || para.rows.some(w => w.n.includes(q.line))}, size = para.rows[0].size;
  st.room = k => (para.just ? para.right : para.limit ?? para.right) - row(k).s0;
  st.tight = Math.min(0, ...st.was.slice(0, para.just ? -1 : undefined).map((l, k) => l.length > 1 ? Math.max(-.12 * size, (para.rows[k].s1 - para.rows[k].s0 - natural(l)) / (l.length - 1)) : 0));   // how far this text squeezes its spaces
  st.fits = (list, k) => natural(list) + st.tight * (list.length - 1) <= st.room(k) + .5;
  return st;
}
const flat = list => JSON.stringify(list.map(w => [!!w.end, w.gap || 1, ...w.map(a => [a.text, a.key])]));
const spaceWide = q => (FONTS[q.font] ? spaceWidth(q, FONTS[q.font]) : drawnWidth(q, ' ')) * q.size, partsWide = w => w.reduce((n, a) => n + textWidth({...a.q, ws: 0}, a.text), 0);
const gapWide = (w, next) => w.length ? spaceWide(w.at(-1).q) * (next.gap || 1) : 0;
const natural = list => list.reduce((n, w, i) => n + partsWide(w) + (i ? gapWide(list[i - 1], w) : 0), 0);   // how wide words are with normal spaces

/* Divide the words over the rows again, from row `from` on. hot: rows that were changed; pull: rows that may take words from the next one even if they are no shorter than they were. */
function divide(st, words, first, hot, from, pull = []) {
  const starts = [...first], last = first.length - 2, top = Math.min(from, ...hot), end0 = Math.max(from, ...hot), still = new Set(), stop = (a, b) => b > a && words[b - 1].end;
  let k = top;
  for (; ; k++) {
    if (k > top && (k > last ? starts[k] >= words.length : starts[k] === first[k] && !hot.includes(k))) {   // this line stays as it is
      if (k > end0) break;
      still.add(k);
      starts[k + 1] = first[k + 1];
      continue;
    }
    const a = starts[k], end = k > last ? words.length : Math.max(a, first[k + 1]);
    let b = a;
    while (b < end && !stop(a, b) && (b === a || st.fits(words.slice(a, b + 1), k))) b++;
    if (b === end && k < last && (pull.includes(k) || k >= st.was.length || natural(words.slice(a, b)) < natural(st.was[k]) - .5)) while (b < words.length && !stop(a, b) && (b === a || st.fits(words.slice(a, b + 1), k))) b++;   // shorter than it was: take words from the next line
    starts[k + 1] = b;
  }
  return {starts, top, until: k, still};
}
function arrange(st, k, list, final) {   // the words of row k as runs in one style: {text, q, rise, key, s, ws, from}; from: how many letters and spaces of the row are before it
  const {para} = st, size = para.rows[0].size, spaces = list.length - 1, loose = !para.just && natural(list) + list.reduce((n, w, i) => n + (i && w.length && list[i - 1].length ? (list[i - 1].at(-1).q.ws || 0) * list[i - 1].at(-1).q.size : 0), 0) <= st.room(k);   // room for the spaces as they are in this PDF
  const over = st.room(k) - natural(list), more = !spaces ? 0 : para.just && !final ? clamp(over / spaces, st.tight, size * 1.2) : Math.min(0, over / spaces), runs = [], ws = q => more / q.size + (loose ? clamp(q.ws || 0, -.15, .5) : 0);
  let s = st.row(k).s0, from = 0;
  list.forEach((parts, i) => {
    const gap = ' '.repeat(i ? parts.gap || 1 : parts.lead || 0);
    parts.forEach((a, j) => {
      const last = runs.at(-1);
      if (!j && i) from += gap.length;
      if (last?.key === a.key) { last.text += (j ? '' : gap) + a.text; s = last.s + textWidth({...last.q, ws: last.ws}, last.text); }
      else { if (!j && i && last) s += (spaceWide(last.q) + last.ws * last.q.size) * gap.length; const text = (i || j ? '' : gap) + a.text; runs.push({...a, text, s, ws: ws(a.q), from}); s += textWidth({...a.q, ws: ws(a.q)}, text); }
      from += a.text.length + (i || j ? 0 : gap.length);
    });
  });
  return runs;
}
function fillRow(st, k, runs, spare, by, end) {   // put runs on the page, in objects that this row has already (spare) or in new ones; returns the objects
  const {p, para, v} = st, w = st.row(k);
  const made = runs.map(a => {
    let i = spare.findIndex(q => styleKey(q) === styleKey(a.q)), q;
    if (i < 0) i = spare.findIndex(q => q.line != null && runs.length === 1);   // one with another style now: it still stands for its line
    if (i >= 0) { q = spare.splice(i, 1)[0]; for (const d of LOOK) if (a.q[d] === undefined) delete q[d]; else q[d] = a.q[d]; }
    else { q = JSON.parse(JSON.stringify(a.q)); for (const d of ['cover', 'was', 'line', 'pic', 'cap', 'on', 'old', 'align', 'before', 'after', 'shift', 'len', 'by', 'brk']) delete q[d]; Object.assign(q, {id: uid(), at: [para.id, k]}); }
    if (!p.objs.includes(q)) { if (by && q.id !== by) q.by = by; p.objs.push(q); }
    const [x, y] = rot(a.s, w.t + a.rise, para.r), [dx, dy] = rot(0, baseline(q) * q.size, para.r);
    Object.assign(q, {text: a.text, x: x - dx, y: y - dy, r: q.line != null ? v.lines[q.line].r : para.r});
    q.ws = a.ws; delete q.brk;
    return q;
  });
  if (end && made.length) made.at(-1).brk = true;
  for (const q of spare) if (q.cover) { q.text = ''; delete q.brk; if (!p.objs.includes(q)) p.objs.push(by && q.id !== by ? Object.assign(q, {by}) : q); } else if (p.objs.includes(q)) p.objs.splice(p.objs.indexOf(q), 1);
  made.forEach((q, i) => { q.len = textWidth(q, q.text); q.shift = 0; q.after = made.slice(i + 1).map(q => q.line ?? q.id); });
  return made;
}
const LOOK = ['font', 'own', 'size', 'b', 'i', 'fat', 'color', 'cs'];

function rewrap(p, o, edited = [o]) {        // after an edit of o: divide the words over the lines again (edited: all the changed objects, if there are more). Returns by how many lines the paragraph is longer than it was in the PDF, or -1 if nothing was done
  const v = V.get(p.id);
  if (!v?.lines || !v.canvas || !v.rules || o.on || o.text.includes('\n') || !o.text.trim()) return -1;
  const hit = rowOf(parasOf(v.lines, v.rules, p), o);
  if (!hit) return -1;
  const [para, from] = hit;
  if (para.fixed || para.rows[from]?.align) return -1;
  const st = paraState(p, para);
  if (!st || !st.all[from]?.items.some(i => i.q === o)) return -1;
  const {all, words, first, was, mine} = st;

  if (flat(was.flat()) === flat(words) && !st.parked) {    // back to the original text: then show the original
    if (!p.objs.some(q => mine(q) && q.at) && p.objs.filter(mine).every(q => q.text === q.old)) return -1;
    p.objs = p.objs.filter(q => !mine(q));
    return 0;
  }
  const hot = all.filter(w => w.items.some(i => edited.includes(i.q))).map(w => w.k), {starts, top, until, still} = divide(st, words, first, hot, from);
  if (until === top + 1 && !para.just && starts[until] === first[until]) return 0;      // it still fits: the line stays as typed
  for (let k = top; k < until; k++) {
    if (still.has(k)) continue;
    const w = st.row(k), list = words.slice(starts[k], starts[k + 1]), final = starts[k + 1] >= words.length || !!list.at(-1)?.end;
    fillRow(st, k, arrange(st, k, list, final), [...w.items.map(i => i.q), ...w.spare.map(i => i.q)], o.id, list.at(-1)?.end);
  }
  return Math.max(0, until - para.rows.length);
}

function bumps(p, o) {         // does a paragraph that got longer run into something below it, or off the page?
  const v = V.get(p.id), hit = rowOf(parasOf(v.lines, v.rules, p), o);
  if (!hit) return false;
  const [para] = hit, at = (x, y) => rot(x, y, -para.r), extra = p.objs.filter(q => q.at?.[0] === para.id && q.at[1] >= para.rows.length && q.text.trim());
  const boxes = extra.map(q => { const [s, t] = at(q.x, q.y); return [s, t + q.size * .15, s + textWidth(q, q.text), t + q.size * 1.15]; }), moved = new Set(p.objs.map(q => q.line ?? -1)), mine = new Set(para.rows.flatMap(w => w.n));
  const hits = (a, s0, t0, s1, t1) => a[0] < s1 - 1 && a[2] > s0 + 1 && a[1] < t1 && a[3] > t0;
  const corner = [[0, 0], [p.w, p.h]].map(q => at(...q)[1]), bottom = Math.max(...corner);
  return boxes.some(a => a[3] > bottom - 6
    || p.objs.some(q => q.t === 'text' && q.text.trim() && q.at?.[0] !== para.id && !mine.has(q.line) && Math.abs(q.r - para.r) < 1 && (([s, t]) => hits(a, s, t + q.size * .2, s + textWidth(q, q.text.split('\n')[0]), t + baseline(q) * q.size))(at(q.x, q.y)))   // changed or added text
    || v.lines.some((L, n) => { const [s, t] = at(L.x, L.y); return !L.parked && !mine.has(n) && !moved.has(n) && hits(a, s, t - L.size * .7, s + L.w, t); })
    || v.rules.some(m => { const q = at(m[0], m[1]), w = at(m[2], m[3]); return hits(a, Math.min(q[0], w[0]), Math.min(q[1], w[1]), Math.max(q[0], w[0]), Math.max(q[1], w[1])); })
    || v.pics?.some((m, n) => { const [s, t] = at(m.x, m.y); return !p.objs.some(q => q.pic === n) && Math.abs(m.r - para.r) < 1 && hits(a, s, t, s + m.w, t + m.h); }));
}
