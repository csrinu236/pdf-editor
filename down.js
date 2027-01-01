'use strict';
/* Making room under a paragraph that got longer, and closing the space under one that got shorter. What is below it moves as one block: down into the next
   empty space, or up; footers stay where they are. A page keeps its moves in p.down, in the order in which they were made:
   {for, d, parts, still, askew, box, end, gap, gone}. parts are the areas that go down by d points (up if d is less than 0), still are pictures beside the
   paragraph that stay, askew: text at an angle stays, box: the paragraph, end and gap: its last line and the space under it then, gone: rows of deleted text
   [left, baseline, right, size], which leave the page, as other text comes in their place. The PDF's own code is changed, so text stays text. */

const FAR = 1e5;
const inside = (a, x, y) => x >= a[0] && x <= a[2] && y > a[1] && y <= a[3], stays = (m, b) => m.still.some(s => holds([s[0] - 1, s[1] - 1, s[2] + 1, s[3] + 1], b));
const movesAt = (m, x, y) => m.parts.some(a => inside(a, x, y)) && !stays(m, [x, y, x, y]);
const movesBox = (m, b) => m.parts.some(a => b[0] >= a[0] - 1 && b[2] <= a[2] + 1 && b[1] >= a[1] - .02 && b[3] <= a[3] + Math.max(.05, m.d)) && !stays(m, b);
const grows = (body, b) => b[1] <= body[3] && b[3] > body[3] && b[1] < body[1] + 4;   // a frame, a table line or a cell beside or around the paragraph: as tall as it, or taller
const wiped = (gone, b) => !!gone?.some(([s0, t, s1, z]) => b[0] > s0 - 3 && b[2] < s1 + 3 && (b[3] - b[1] < 3 ? b[1] > t - z * .7 && b[3] < t + z * .4 : b[1] > t - z * 1.2 && b[3] < t + z * .5 && b[3] - b[1] < z * 1.7));   // the line under deleted words, or the colour behind them
function downAt(moves, x, y, turned) { let d = 0; for (const m of moves) if (!(turned && m.askew) && movesAt(m, x, y + d)) d += m.d; return d; }   // how far a letter goes
function goneAt(moves, x, y) { let d = 0; for (const m of moves) { if (m.gone?.some(([s0, t, s1, z]) => x > s0 - 2 && x < s1 + 2 && y + d > t - z && y + d < t + z * .35)) return true; if (movesAt(m, x, y + d)) d += m.d; } return false; }   // or is it deleted?
function downBox(moves, b) { let d = 0; for (const m of moves) if (movesBox(m, [b[0], b[1] + d, b[2], b[3] + d])) d += m.d; return d; }                // or a picture
const inLine = L => { const [dx, dy] = rot(L.size * .1, -L.size * .3, L.r); return [L.x + dx, L.y + dy, Math.abs(L.r) > .5]; }, downLine = (moves, L) => downAt(moves, ...inLine(L)), goneLine = (moves, L) => goneAt(moves, ...inLine(L));
function downPath(moves, pts, straight, clip) {   // or the points of a drawing. Table lines and frames around the paragraph get longer or shorter; other drawings move whole or not at all
  for (const m of moves) {
    const b = extent(pts), cut = m.box[3];
    if (stays(m, b)) continue;
    if (!clip && wiped(m.gone, b)) return pts.map(([x, y]) => [x, y + FAR]);
    if (!clip && (!straight && !holds(b, m.box) || straight && b[1] <= cut && b[3] > cut && !grows(m.box, b))) { if (movesBox(m, b)) pts = pts.map(([x, y]) => [x, y + m.d]); continue; }
    if (!clip && m.d < 0 && b[1] <= cut && !pts.some(([x, y]) => y > b[3] - .01 && m.parts.some(a => inside(a, x, y)))) continue;   // its lower end stays, so all of it does: a border around the page
    pts = pts.map(([x, y]) => {
      if (m.parts.some(a => inside(a, x, y))) return [x, y + m.d];
      if (m.d < 0) return clip && b[3] > cut && y <= cut && y > cut + m.d ? [x, y + m.d] : [x, y];   // the top edge of what shows the text that goes up
      const a = m.parts.find(a => x >= a[0] && x <= a[2] && b[1] < a[3] && y > a[3] && y < a[3] + m.d && !m.parts.some(q => q !== a && q[1] >= a[3] - .1 && y <= q[3]));   // an edge in the empty space: what moves into it must not be cut off
      return a ? [x, a[3] + m.d] : [x, y];
    });
  }
  return pts;
}

/* ---------- what has to move, and where to ---------- */

async function roomFor(p, id) {   // for the paragraph with this id: {move}, or {why} if it can't be done; null if there is nothing to do
  const v = V.get(p.id);
  if (p.src < 0 || p.ocr || !v?.lines || !v.rules) return {why: 'scan'};
  const marks = await marksFor(p), paras = parasOf(v.lines, v.rules, p), para = paras.find(q => q.id === id), obj = new Map(p.objs.filter(q => q.line != null).map(q => [q.line, q]));
  if (!para) return null;
  if (para.r) return {why: 'turned'};
  if (para.rows.some(w => w.n.some(n => v.lines[n].veiled)) && marks.layers.some(l => { const w = para.rows[0]; return holds(l.box, [w.s0, w.t - w.size * .3, w.s0 + 1, w.t]); })) return {why: 'scan'};   // what one sees is a picture
  const filled = w => w.n.some(n => obj.has(n) ? !!obj.get(n).text?.trim() : !v.lines[n].parked), empty = w => !filled(w) && w.n.some(n => !v.lines[n].parked), bare = o => o.y + baseline(o) * o.size;
  let {rows} = para, key = id;
  if (para.fixed || rows.some(w => w.align)) {   // centred lines are changed one by one: then an empty one can be in the middle
    const k = rows.findIndex(empty), more = rows.findIndex((w, i) => i > k && filled(w));
    if (k >= 0 && more > 0) { key = `${id}.${k}`; rows = rows.slice(0, more); }
  }
  const own = new Set(rows.flatMap(w => w.n)), last = rows.at(-1), {size} = last, mine = q => (q.at?.[0] === id && rows === para.rows) || own.has(q.line) || q.block === id, under = size * .22, overhead = size * .75;
  const x0 = Math.min(...rows.map(w => w.s0)), x1 = Math.max(...rows.map(w => w.s1)), top = rows[0].t - rows[0].size, lastFull = rows.findLastIndex(filled);
  const now = Math.max(-FAR, ...rows.filter(filled).map(w => w.t), ...p.objs.filter(q => q.at?.[0] === id && rows === para.rows && q.text.trim()).map(bare)), none = now === -FAR;

  // where it ended so far, and the space that was under it then
  const before = p.down || [], nth = before.findLastIndex(m => m.for === key), had = before[nth]?.end != null ? before[nth] : null;
  const end = had ? had.end + downAt(before.slice(nth + 1), x0 + 1, had.end - size * .3) : last.t + before.reduce((n, m) => n + (m.for === key ? m.d : 0), 0);   // moves saved by the first version of this have no end and gap
  const gone = rows.slice(lastFull + 1).filter(empty), still0 = q => p.moved?.[q.id] ? [] : q.rows, leave = para.by ? [] : [...gone], area = q => [Math.min(...q.rows.map(w => w.s0)), q.rows[0].t - q.rows[0].size * .75, Math.max(...q.rows.map(w => w.s1)), q.rows.at(-1).t + q.rows.at(-1).size * .22];

  // everything on the page that is not this paragraph: {b: box, kind}
  const items = [], add = (kind, b, more) => { if (b[2] > 0 && b[0] < p.w && b[3] > 0 && b[1] < p.h) items.push({kind, b, ...more}); };
  const lifted = p.objs.filter(q => q.pic != null).map(q => marks.pics[q.pic]?.m);
  v.lines.forEach((L, n) => { if (!own.has(n) && !obj.has(n) && !L.parked) add('text', Math.abs(L.r) > .5 ? boxAt(...Object.values((({x, y, w, h, r}) => ({x, y, w, h, r}))(lineBox(L)))) : [L.x, L.y - L.size * .75, L.x + L.w, L.y + L.size * .22], {turned: Math.abs(L.r) > .5, big: L.size > 30 && L.r % 90}); });
  for (const q of p.objs) if (!mine(q) && q.t !== 'gone' && (q.t !== 'text' || q.text.trim())) { const b = boxOf(q); add(q.t === 'text' && !q.r ? 'text' : 'mine', q.t === 'text' && !q.r ? [b[0], bare(q) - q.size * .75, b[2], b[3] - q.size * .2] : b); }
  for (const b of marks.rules) if (!(b[3] - b[1] < 3 && b[1] > last.t - 1 && b[1] < last.t + size * .25 && b[0] > last.s0 - 2 && b[2] < last.s1 + 2)) add('rule', b);   // not the line under its last words
  for (const l of marks.layers) if (!lifted.includes(l.m)) add('pic', l.box);
  for (const s of marks.shapes) add(s.rect ? 'rule' : 'art', s.box);
  for (const f of v.fields || []) add('field', boxAt(f.x, f.y, f.w, f.h, f.r));

  // other text right above and below that was deleted too: one empty space
  let zone = gone.length ? [gone[0].t - overhead, Math.max(gone.at(-1).t, end) + under] : null, gapIn = Infinity;
  if (zone) for (let found = true; found; ) {
    found = false;
    for (const q of paras) {
      if (q === para || q.r || !q.rows.every(empty) || q.rows.some(w => gone.includes(w))) continue;
      const a = area(q);
      if (none && a[1] > zone[0] - size * .4 && a[3] < zone[1] + size * .4) { gone.push(...q.rows); leave.push(...still0(q)); found = true; continue; }   // beside it: another cell of the row
      const below = a[1] > zone[1] - size * .4, gap = below ? a[1] - zone[1] : zone[0] - a[3], [from, to] = below ? [zone[1], a[1]] : [a[3], zone[0]];
      if (a[2] < x0 || a[0] > x1 || (!below && !none) || gap > size * 2.2 || gap < -size * .4 || items.some(i => i.kind !== 'rule' && i.b[1] > from - 1 && i.b[3] < to + 1)) continue;
      gone.push(...q.rows); leave.push(...still0(q)); gapIn = Math.min(gapIn, Math.max(0, gap)); found = true;
      zone = [Math.min(zone[0], a[1]), Math.max(zone[1], a[3])];
    }
  }
  const erased = leave.map(w => [w.s0, w.t, w.s1, w.size]), lost = new Set(leave.flatMap(w => w.n)), edge = Math.max(end + size * .05, zone ? zone[1] - size * .2 : 0);
  const shrinks = now < end - 1 ? items.filter(q => q.kind === 'rule' && q.b[3] - q.b[1] > 3 && q.b[2] - q.b[0] > 3 && grows([x0, top, x1, Math.min(edge, q.b[3] - .1)], q.b)).map(q => q.b[3]) : [];   // a box around it gets shorter: what ends it comes next
  const near = [...items.filter(q => q.b[0] < x1 && q.b[2] > x0 && !q.turned && !wiped(erased, q.b)).map(q => q.b[1]), ...shrinks].filter(t => t > edge), others = items.filter(q => !q.turned && q.b[1] > edge).map(q => q.b[1]);
  const next = near.length ? Math.min(...near) : others.length ? Math.min(...others) : end + under;   // the top of what comes after it
  let row = null, space = had ? had.gap : next - Math.max(end + under, zone ? zone[1] : 0), want = now + under + Math.min(space, gapIn);
  if (none) {                  // all of it is gone: what comes next keeps the larger of the two spaces there were. An empty table row goes as a whole
    if (!zone) return null;
    const over = items.filter(q => q.b[0] < x1 && q.b[2] > x0 && !q.turned && q.b[3] < zone[0] + size * .3 && !wiped(erased, q.b)), wide = items.filter(q => q.kind === 'rule' && q.b[0] < x0 + 1 && q.b[2] > x1 - 1);
    const around = wide.filter(q => q.b[1] < zone[0] + size * .3 && q.b[3] > zone[1] - size * .3), above = Math.max(-FAR, ...over.map(q => q.b[3]), ...around.map(q => q.b[1]));
    const head = wide.find(q => Math.abs(q.b[3] - above) < .1) || around.find(q => q.b[1] === above), foot = wide.find(q => Math.abs(q.b[1] - next) < 3) || around.find(q => q.b[3] === next);
    if (head && foot && head !== foot) { row = above; want = head.b[3] - head.b[1] < 3 || around.includes(head) ? head.b[1] : above; }
    else if (above === -FAR || around.some(q => q.b[1] === above)) want = shrinks.includes(next) ? next - zone[1] + zone[0] : zone[0];   // it was the first on the page, or in its box
    else want = above + (shrinks.includes(next) ? next - zone[1] : Math.max(0, zone[0] - above, next - zone[1]));
  }
  let d = Math.round((want - next) * 100) / 100;
  if (Math.abs(d) <= 1) return null;
  const up = d < 0, mates = items.filter(q => q.kind === 'text' && !q.turned && q.b[1] < next && q.b[1] > Math.max(edge, next - size * .6)).map(q => q.b[1]);
  const y0 = up ? Math.min(next, ...mates) - .05 : Math.min(end + size * .25, ...near.map(t => t - .02)), crosses = (q, y) => q.b[1] <= y && q.b[3] > y + .02, body = [x0, top, x1, y0];

  // pictures and drawings beside the paragraph stay as they are, with what is in them
  const still = [], loose = items.filter(q => (q.kind === 'pic' || q.kind === 'art') && !meet(q.b, body) && !holds(q.b, body));
  for (const q of loose.filter(q => crosses(q, y0))) {
    if (still.some(s => holds(s, q.b))) continue;
    let s = q.b;
    for (let n = -1; n !== s.join(); ) { n = s.join(); for (const w of loose) if (!holds(s, w.b) && meet([s[0] - 1, s[1] - 1, s[2] + 1, s[3] + 1], w.b)) s = extent([[s[0], s[1]], [s[2], s[3]], [w.b[0], w.b[1]], [w.b[2], w.b[3]]]); }
    still.push(s);
  }
  const inStill = q => still.some(s => holds([s[0] - 1, s[1] - 1, s[2] + 1, s[3] + 1], q.b)), all = items.filter(q => !inStill(q) && !q.turned && !wiped(erased, q.b));

  // text beside the paragraph that goes on past its end is in a column of its own, and stays. Then only this column moves, down to the first thing that is wider than it
  const prose = q => { const wide = q.rows.map(w => w.s1 - w.s0), most = Math.max(...wide); return wide.length > 2 && most > q.rows[0].size * 14 && wide.slice(0, -1).filter(w => w > most * .7).length > wide.length * .6; };   // and not the cells of a table without lines
  const level = q => q.rows.every(w => !(w.t > top && w.t < y0) || rows.some(o => Math.abs(o.t - w.t) < 1));
  const beside = [...all.filter(q => q.kind === 'text' && crosses(q, y0)).map(q => q.b), ...paras.filter(q => q !== para && !q.r && q.rows.some(filled) && q.rows.some(w => w.t <= y0) && q.rows.some(w => w.t - w.size * .3 > y0) && (prose(q) || !level(q))).map(area)].filter(b => b[2] < x0 + 1 || b[0] > x1 - 1);
  let g0 = -FAR, g1 = FAR, floor = y0;
  if (beside.length) {
    const left = beside.filter(b => b[2] < x0 + 1).map(b => b[2]), right = beside.filter(b => b[0] > x1 - 1).map(b => b[0]);
    if (left.length) g0 = (Math.max(...left) + x0) / 2;
    if (right.length) g1 = (Math.min(...right) + x1) / 2;
    floor = Math.min(FAR, ...all.filter(q => q.b[1] > y0 && q.b[0] < g1 && q.b[2] > g0 && !(q.b[0] >= g0 && q.b[2] <= g1)).map(q => q.b[1] - .02));
    if (all.some(q => q.kind === 'text' && crosses(q, floor))) return {why: 'columns'};
  }
  const column = floor > y0 ? all.filter(q => q.b[1] > y0 && q.b[1] < floor && q.b[0] >= g0 && q.b[2] <= g1) : [], rest = all.filter(q => q.b[1] >= floor);
  const ends = all.filter(q => q.kind === 'rule' && grows(body, q.b) && q.b[2] > g0 && q.b[0] < g1 && q.b[3] < p.h - 1).map(q => ({kind: 'end', b: [q.b[0], q.b[3], q.b[2], q.b[3]]}));   // frames and table lines around it get longer: only where they end counts

  // the empty spaces below it: [from, to]
  const gaps = (list, from, to) => { const out = []; let end = from; for (const {b} of [...list].sort((a, b) => a.b[1] - b.b[1])) { if (b[1] > end + .5 && end > from) out.push([end, b[1]]); end = Math.max(end, b[3]); } if (to != null && end > from) out.push([end, to]); return out; };
  const colAll = [...column, ...ends.filter(q => q.b[1] < floor)], restAll = [...rest, ...ends.filter(q => q.b[1] >= floor)], inCol = floor > y0 ? gaps(colAll, y0, floor < FAR ? floor : null) : [], inRest = floor < FAR ? gaps(restAll, floor) : [];
  const spare = near.length ? next - now - under : FAR, done = none ? zone[0] : now, out = {end: done, gap: want - done - under};
  let parts;
  if (up) {
    // a footer stays where it is: the last rows of the page, if they are set apart
    const after = Math.max(end + under, zone ? zone[1] : 0), foot = (list, from) => {
      if (!list.length) return p.h;
      const start = Math.min(...list.map(q => q.b[1])), holes = [...(start > from + .5 ? [[from, start]] : []), ...gaps(list, from)];
      let at = null;
      for (const g of holes.reverse()) {
        const low = list.filter(q => q.b[1] >= g[1] - .1), words = low.filter(q => q.kind === 'text'), lines = new Set(words.map(q => Math.round(q.b[3] / 3)));
        if (g[1] < p.h * .8 || lines.size > 3 || low.some(q => q.kind === 'pic')) break;
        const first = low.reduce((a, q) => q.b[1] < a.b[1] ? q : a);
        if (!words.length || g[1] - g[0] > para.lead * 1.8 || first.kind === 'rule' || (lines.size === 1 && words.length < 2 && words[0].b[2] - words[0].b[0] < p.w * .2 && g[1] - g[0] > 3)) at = g;
      }
      return at ? at[1] - .02 : p.h;
    };
    // nothing may run into what stays: text beside it, or what is left of the paragraph
    const keep = none ? Math.max(0, Math.min(space, gapIn)) : clamp(Math.min(space, gapIn), 0, para.lead), rowsLeft = [...rows.filter(filled).map(w => ({kind: 'text', b: [x0, w.t - w.size * .75, x1, w.t + w.size * .22]}))], stuck = items.filter(q => !wiped(erased, q.b) && !(q.kind === 'rule' && (crosses(q, y0) && !inStill(q) || row != null && Math.abs(q.b[3] - row) < 3)));
    const free = (list, y1) => { const go = list.filter(q => q.b[3] <= y1), set = new Set(go), stay = [...rowsLeft, ...stuck.filter(q => !set.has(q) && q.b[3] > y0 + d - para.lead * 2)]; let most = -d; for (const s of stay) if (s.kind === 'text' && !s.turned && s.b[1] < y0 && s.b[3] < next + .5 && s.b[2] > g0 && s.b[0] < g1) most = Math.min(most, Math.max(0, next - s.b[3] - keep)); for (const m of go) for (const s of stay) if (s.b[3] <= m.b[1] + .5 && s.b[0] < m.b[2] - .5 && s.b[2] > m.b[0] + .5) most = Math.min(most, m.b[1] - s.b[3] - Math.min(m.b[1] - s.b[3], keep)); return go.length ? most : 0; };
    const border = Math.min(p.h, ...items.filter(q => q.b[3] - q.b[1] > p.h * .6 && q.b[3] > p.h * .85 && crosses(q, y0) && q.kind !== 'text').map(q => q.b[3] - 4));   // a border around the page stays as tall as it is
    const low = Math.min(border, foot(restAll, Math.max(after, ...colAll.map(q => q.b[3])))), y1 = floor > y0 && floor < FAR ? floor : Math.min(border, restAll.length ? low : foot(colAll, after));
    let most = floor > y0 ? free(colAll, y1) : free(restAll, y1);
    parts = floor > y0 ? [[g0, y0, g1, y1]] : [[-FAR, y0, FAR, y1]];
    if (floor > y0 && floor < FAR) {   // what is below all columns can only go up if none of them is in its way
      const both = free([...colAll, ...restAll], low);
      if (both > -d - .5) { most = both; parts = [[g0, y0, g1, floor], [-FAR, floor, FAR, low]]; } else if (!colAll.length) return null;
    }
    if (most < Math.min(-d, para.lead * (none ? .9 : .5)) - .1 || most < 1) return null;
    d = -Math.round(most * 100) / 100;
    out.gap = next + d - done - under;
  } else {
    const inner = [...inCol, ...inRest], low = Math.max(y0, ...(floor < FAR ? rest : column).map(q => q.b[3]), ...ends.map(q => q.b[3])), bottom = [low, p.h], lastRow = all.filter(q => q.kind === 'text' && q.b[3] > low - 2).map(q => q.b[1]), foot = lastRow.length && Math.min(...lastRow) > p.h * .88;
    const left = (g, keep) => g[1] - keep - g[0] - d, easy = inner.findLast(g => left(g, 0) >= Math.max(6, (g[1] - g[0]) * .4)), most = inner.reduce((a, g) => !a || left(g, 0) > left(a, 0) ? g : a, null);
    const into = !foot && left(bottom, 50) >= 0 ? bottom : easy || (left(bottom, 50) >= 0 ? bottom : most && left(most, 0) >= 6 ? most : left(bottom, 18) >= 0 && !foot ? bottom : null);
    if (!into) return {why: 'full'};
    const y1 = into[1] - d - .01;
    parts = floor > y0 ? [[g0, y0, g1, Math.min(floor, y1)], ...(y1 > floor ? [[-FAR, floor, FAR, y1]] : [])] : [[-FAR, y0, FAR, y1]];
  }
  // Text that was deleted, or dragged somewhere else, is still on the page, under a patch. If something else comes to its place, it has to leave
  const going = {parts, still, d};
  for (const [n, o] of obj) {
    const L = v.lines[n], home = o.text.trim() && !paras.find(q => q.by && q.rows.some(w => w.n.includes(n))) && Math.abs(bare(o) - L.y) < L.size * .4 && Math.abs(o.x - L.x) < L.w;
    if (L.parked || lost.has(n) || home || Math.abs(L.r) > .5 || downLine([going], L) || !parts.some(a => L.x < a[2] && L.x + L.w > a[0] && L.y > a[1] + d - L.size * .5 && L.y - L.size < a[3] + d)) continue;
    erased.push([L.x, L.y, L.x + L.w, L.size]); lost.add(n);
  }
  const askew = items.some(q => q.big) || items.some(q => q.turned && parts.some(a => crosses(q, a[1]) || crosses(q, a[3]))), round = l => l.map(n => Math.round(n * 1000) / 1000);
  return {none, lines: Math.max(1, Math.round(Math.abs(d) / para.lead)), close: spare < Math.min(space - 1, para.lead * .8), hits: spare < -1,   // is the space under it now smaller than a line?
    own, lost, move: {for: key, d, parts: parts.map(round), still: still.map(round), box: round(body), end: round([out.end])[0], gap: round([out.gap])[0], ...(erased.length && {gone: erased.map(round)}), ...(askew && {askew})}};
}

/* ---------- changing the page's code ---------- */

function moveDown(doc, node, pg, shows, moves) {   // throws if the page is not what it seems
  const ctx = doc.context, mul = pdfjsLib.Util.transform, text = s => Uint8Array.from(s, c => c.charCodeAt(0)), look = v => ctx.lookup(v), vp = pg.getViewport({scale: 1}), start = vp.transform;
  const num = n => String(+n.toFixed(4)).includes('e') ? '0' : String(+n.toFixed(4)), nums = v => look(v)?.asArray?.().map(q => look(q).asNumber()), back = (m, x, y) => { const k = m[0] * m[3] - m[1] * m[2]; return [(m[3] * x - m[2] * y) / k, (m[0] * y - m[1] * x) / k]; };
  const bytesOf = x => x instanceof PDFLib.PDFRawStream ? PDFLib.decodePDFRawStream(x).decode() : x.getUnencodedContents(), join = list => { const out = new Uint8Array(list.reduce((n, q) => n + q.length, 0)); let at = 0; for (const q of list) { out.set(q, at); at += q.length; } return out; };
  const unit = m => extent([[0, 0], [1, 0], [0, 1], [1, 1]].map(q => through(m, q))), same = (a, b) => a.every((q, i) => Math.abs(q[0] - b[i][0]) < 1e-6 && Math.abs(q[1] - b[i][1]) < 1e-6);
  const square = pts => pts.every((q, i) => !i || Math.min(Math.abs(q[0] - pts[i - 1][0]), Math.abs(q[1] - pts[i - 1][1])) < .05);
  let nth = 0, made = 0;

  const go = (b, res, m0, deep) => {   // [new code, new resources], or null if nothing in it moved
    if (deep > 12) throw Error('too deep');
    const out = [], stack = [], fresh = new Map();
    let g = {m: m0, fill: false, line: false, mask: false, clip: [-FAR, -FAR, FAR, FAR]}, kept = 0, path = [], clip = '', loose = false;
    const put = (from, to, ...s) => { out.push(b.subarray(kept, from), ...s.map(q => typeof q === 'string' ? text(` ${q} `) : q)); kept = to; };
    const by = d => { const [x, y] = back(g.m, 0, d); return `q 1 0 0 1 ${num(x)} ${num(y)} cm`; }, whole = (box, from, to) => { const d = downBox(moves, box); if (!d) return; if (g.mask) throw Error('a mask'); put(from, to, by(d), b.subarray(from, to), 'Q'); };
    eachCommand(b, (op, a, from, to) => {
      const last = a.at(-1), v = a.map(q => q.v);
      switch (op) {
        case 'q': stack.push(g); g = {...g}; return;
        case 'Q': if (stack.length) g = stack.pop(); return;
        case 'cm': g.m = mul(g.m, v.slice(-6)); return;
        case 'gs': { const s = look(look(look(res?.get(N('ExtGState')))?.get(N(last?.v || '')))?.get?.(N('SMask'))); if (s) g.mask = !(s instanceof PDFName); return; }
        case 'cs': g.fill = last?.v === 'Pattern'; return;
        case 'CS': g.line = last?.v === 'Pattern'; return;
        case 'scn': case 'sc': case 'g': case 'rg': case 'k': g.fill = last?.t === 'name'; return;
        case 'SCN': case 'SC': case 'G': case 'RG': case 'K': g.line = last?.t === 'name'; return;
        case 'm': case 're': case 'l': case 'c': case 'v': case 'y': case 'h': path.push({op, v, from}); return;
        case 'W': case 'W*': clip = op; if (!path.length) path.push({op: '', v: [], from}); return;
        case 'S': case 's': case 'f': case 'F': case 'f*': case 'B': case 'B*': case 'b': case 'b*': case 'n': {
          const subs = [];
          for (const c of path) { if (c.op === 'm' || c.op === 're' || !subs.length) subs.push([]); subs.at(-1).push(c); }
          const pts = subs.map(s => s.flatMap(({op, v}) => { const at = []; if (op === 're') { const [x, y, w, h] = v; at.push([x, y], [x + w, y], [x + w, y + h], [x, y + h]); } else for (let i = 0; i + 1 < v.length; i += 2) at.push([v[i], v[i + 1]]); return at.map(q => through(g.m, q)); }));
          const now = pts.map((q, i) => q.length ? downPath(moves, q, square(q) && !subs[i].some(c => 'cvy'.includes(c.op)), op === 'n') : q);
          if (pts.some((q, i) => !same(q, now[i]))) {
            if (op !== 'n' && (g.mask || (g.fill && !/^s$/i.test(op)) || (g.line && /[sb]/i.test(op)))) throw Error('a pattern or a mask');
            const code = subs.map((s, i) => {
              if (same(pts[i], now[i])) return s.map(c => `${c.v.map(num).join(' ')} ${c.op}`).join(' ');
              const at = now[i].map(([x, y]) => back(g.m, x - g.m[4], y - g.m[5]));
              if (s[0].op === 're') { const [p0, p1, p2, p3] = at, flat = Math.abs(p0[1] - p1[1]) + Math.abs(p2[1] - p3[1]) + Math.abs(p1[0] - p2[0]) + Math.abs(p0[0] - p3[0]) < .01; return (flat ? `${[...p0, p2[0] - p0[0], p2[1] - p0[1]].map(num).join(' ')} re` : at.map((q, j) => `${q.map(num).join(' ')} ${j ? 'l' : 'm'}`).join(' ') + ' h') + s.slice(1).map(c => ` ${c.v.map(num).join(' ')} ${c.op}`).join(''); }
              let j = 0;
              return s.map(c => `${at.slice(j, j += c.v.length >> 1).flat().map(num).join(' ')} ${c.op}`).join(' ');
            });
            put(path[0].from, from, code.join('\n'), clip);
          }
          if (clip && pts.flat().length) { const e = extent(pts.flat()), c = g.clip; g.clip = [Math.max(c[0], e[0]), Math.max(c[1], e[1]), Math.min(c[2], e[2]), Math.min(c[3], e[3])]; }
          path = []; clip = '';
          return;
        }
        case 'sh': whole(g.clip, from, to); return;
        case 'BI': whole(unit(g.m), from, to); return;
        case 'Do': {
          const x = look(look(res?.get(N('XObject')))?.get(N(last?.v || '')));
          if (!(x instanceof PDFStream)) return;
          const kind = nameOf(look(x.dict.get(N('Subtype'))));
          if (kind === 'Image') whole(unit(g.m), from, to);
          if (kind !== 'Form') return;
          const mx = nums(x.dict.get(N('Matrix'))), m = mx ? mul(g.m, mx) : g.m, mine = look(x.dict.get(N('Resources'))), r = go(bytesOf(x), mine instanceof PDFDict ? mine : res, m, deep + 1);
          if (!r) return;
          if (g.mask) throw Error('a mask');
          const copy = ctx.flateStream(r[0]), name = `Down${++made}F`, bb = nums(x.dict.get(N('BBox')));   // a copy: the form may be used elsewhere too
          for (const [k, v] of x.dict.entries()) if (!['Filter', 'DecodeParms', 'Length'].includes(k.decodeText())) copy.dict.set(k, v);
          if (bb) copy.dict.set(N('BBox'), ctx.obj(extent(downPath(moves, [[bb[0], bb[1]], [bb[2], bb[1]], [bb[2], bb[3]], [bb[0], bb[3]]].map(q => through(m, q)), true, true).map(([x, y]) => back(m, x - m[4], y - m[5])))));
          if (r[1]) copy.dict.set(N('Resources'), r[1]);
          fresh.set(name, ctx.register(copy));
          put(from, to, `/${name} Do`);
          return;
        }
        case 'BT': case 'Td': case 'TD': case 'T*': case 'Tm': loose = false; return;
        case 'Tj': case 'TJ': case "'": case '"': {
          const show = shows[nth++];
          if (!show) throw Error('more text than expected');
          if (op === "'" || op === '"') loose = false;
          const seen = show.filter(l => l.out[2]), far = (seen.length ? seen : show).map(l => downAt(moves, l.out[0], l.out[1], Math.abs(Math.atan2(show.m[1], show.m[0])) > .01)), d = far[0] || 0;
          if (far.some(q => Math.abs(q - d) > .01)) throw Error('text that is in two places');
          const off = (seen.length ? seen : show).map(l => goneAt(moves, l.out[0], l.out[1])), body0 = op === '"' ? `${num(v[0])} Tw ${num(v[1])} Tc` : '';
          if (off.some(q => q !== off[0])) throw Error('deleted text in one piece with other text');
          if (off[0]) { put(from, to, body0, `${show.lineTm.map(num).join(' ')} Tm`); loose = true; return; }
          if (!d && !loose) return;
          if (d && g.fill) throw Error('a pattern');
          const [x, y] = back(g.m, 0, d), at = [...show.tm];
          at[4] += x; at[5] += y;
          const body = op === '"' ? [body0, shown(last)] : [op === 'Tj' || op === 'TJ' ? b.subarray(from, to) : shown(last)];
          put(from, to, `${at.map(num).join(' ')} Tm`, ...body, `${show.lineTm.map(num).join(' ')} Tm`);
          loose = true;        // what follows on this line would now start in the wrong place
        }
      }
    });
    if (!out.length) return null;
    out.push(b.subarray(kept));
    let r = null;
    if (fresh.size) { r = (res || ctx.obj({})).clone(ctx); const xs = look(r.get(N('XObject')))?.clone(ctx) || ctx.obj({}); for (const [k, v] of fresh) xs.set(N(k), v); r.set(N('XObject'), xs); }
    return [join(out), r];
  };
  const shown = q => `<${(q?.v || []).map(c => c.toString(16).padStart(2, '0')).join('')}> Tj`;

  const c = look(node.get(N('Contents'))), codes = c instanceof PDFArray ? c.asArray().map(look) : c ? [c] : [];
  const r = go(join(codes.flatMap(x => [bytesOf(x), text('\n')])), look(node.getInheritableAttribute(N('Resources'))), start, 0);
  if (nth !== shows.length) throw Error('less text than expected');
  if (r) { node.set(N('Contents'), ctx.obj([ctx.register(ctx.flateStream(r[0]))])); if (r[1]) node.set(N('Resources'), r[1]); }

  const an = look(node.get(N('Annots')));   // links, form fields and notes
  for (const ref of an instanceof PDFArray ? [...an.asArray()] : []) {
    const q = look(ref), at = q instanceof PDFDict && nums(q.get(N('Rect')));
    if (!at || at.length !== 4) continue;
    const e = extent([through(start, at), through(start, at.slice(2))]), kind = nameOf(look(q.get(N('Subtype')))), d = kind === 'Widget' ? downBox(moves, e) : downAt(moves, (e[0] + e[2]) / 2, (e[1] + e[3]) / 2), [x, y] = back(start, 0, d), on = l => ctx.obj(l.map((n, i) => n + (i % 2 ? y : x)));
    if (kind === 'Link' && goneAt(moves, (e[0] + e[2]) / 2, (e[1] + e[3]) / 2)) { an.remove(an.indexOf(ref)); continue; }
    if (!d) continue;
    for (const k of ['Rect', 'QuadPoints', 'L', 'Vertices', 'CL']) { const l = nums(q.get(N(k))); if (l) q.set(N(k), on(l)); }
    const ink = look(q.get(N('InkList')));
    if (ink instanceof PDFArray) q.set(N('InkList'), ctx.obj(ink.asArray().map(l => on(nums(l)))));
  }
}
async function applyDown(doc, node, p) {   // to the same page in doc
  const pg = await docs[p.src].pdf.getPage(p.idx + 1), shows = lettersOf(await pg.getOperatorList(), pg.getViewport({scale: 1}).transform, name => { try { return pg.commonObjs.get(name); } catch { return null; } }, (font, at, mid, unseen, text) => [...mid, !!text.trim()]);
  moveDown(doc, node, pg, shows, p.down);
}

/* ---------- the page as it is then ---------- */

const movedPages = new Map();
const sourceOf = p => p.down ? movedPage(p).then(m => m.pg) : docs[p.src].pdf.getPage(p.idx + 1);   // the page of the PDF that is under the edits
function movedPage(p) {        // {pg, lib}: a PDF with only this page, after its moves
  const key = [docs[p.src].id, p.idx, JSON.stringify(p.down)].join();
  if (!movedPages.has(key)) { const job = makeMoved(p); movedPages.set(key, job); job.catch(() => movedPages.delete(key)); }
  return movedPages.get(key);
}
async function makeMoved(p) {
  const d = docs[p.src], plain = {...p, down: undefined, moved: undefined}, lines0 = await linesFor(plain), rules0 = (await marksFor(plain)).rules, lib = await PDFDocument.load(d.bytes, {updateMetadata: false}), {node} = lib.getPage(p.idx);
  for (const k of INHERIT) { const v = node.getInheritableAttribute(k); if (v) node.set(k, v); }
  for (let n = lib.getPageCount() - 1; n >= 0; n--) if (n !== p.idx) lib.removePage(n);
  await applyDown(lib, node, p);
  await lib.flush();
  sweep(lib, new Set());
  const pdf = await openPdf({data: await lib.save({updateFieldAppearances: false}), fontExtraProperties: true}), pg = await pdf.getPage(1), found = await findLines(pg, d.lib, p.idx), lines = [];
  // the same lines in the same order, each in its new place: edits know their line by its number
  let n = 0, off = false;
  for (const L of lines0) {
    const y = L.y + downLine(p.down, L), M = found[n];
    if (goneLine(p.down, L)) { lines.push({...L, y, parked: true}); continue; }   // deleted: only its number and its place are kept
    off ||= !M || L.text !== M.text || Math.abs(L.x - M.x) > .5 || Math.abs(y - M.y) > .5;
    lines.push(M); n++;
  }
  off ||= n !== found.length;
  if (off) { pdf.destroy?.(); throw Error('the text changed'); }
  lineCache.set(pg, lines);
  // and the same paragraphs, as wide as they were
  paraCache.set(lines, parasOf(lines0, rules0, plain).map(q => { const [ds, dt] = rot(0, downLine(p.down, lines0[q.id]), -q.r); return {...q, right: q.right + ds, ...(q.limit != null && {limit: q.limit + ds}), rows: q.rows.map(w => ({...w, s0: w.s0 + ds, s1: w.s1 + ds, t: w.t + (q.r ? dt : downLine(p.down, lines0[w.n[0]]))}))}; }));
  return {pg, lib};
}
function freshen(p, v) {       // forget what was read from a page whose moves have changed
  const now = p.down ? JSON.stringify(p.down) : '';
  if ((v.down || '') === now) return;
  Object.assign(v, {down: now, scale: 0, fields: null});
  v.task?.cancel();
  if (v.main) { v.lines = v.rules = v.pics = v.canvas = null; v.linesEl.replaceChildren(); }
}
async function makeRoom(pid, id) {
  finish();
  let p = page(pid);
  const plan = p && await roomFor(p, id).catch(e => ({why: e.message}));
  if (!plan || p !== page(pid)) return;
  if (!plan.move) { toast(noRoom(plan.why)); return; }
  const up = plan.move.d < 0;
  const before = stateNow(), {move} = plan, next = {...p, down: [...(p.down || []), move]};
  document.body.classList.add('busy');
  try { await movedPage(next); } catch (e) { console.warn('Nothing was moved:', e.message); toast(up ? "This page is put together in a way that its parts can't be moved, so the space stays empty." : noRoom('')); return; } finally { document.body.classList.remove('busy'); }
  if (stateNow() !== before || editing || !(p = page(pid))) return;   // something else was done in the meantime
  const {own, lost} = plan, one = [move], blocks = new Map();
  for (const q of p.moved ? parasOf(V.get(pid).lines, V.get(pid).rules, p).filter(q => q.by) : []) {   // text that was dragged goes as a whole, from where it is now
    const w = q.rows[0], [x, y] = rot(w.s0 + w.size * .1, w.t - w.size * .3, q.r), d = own.has(q.id) ? 0 : downAt(one, x, y, Math.abs(q.r) > .5);
    blocks.set(q.id, {d, n: new Set(q.rows.flatMap(w => w.n)), by: [q.by[0], q.by[1] + d - downLine(one, V.get(pid).lines[q.id])]});
  }
  const blockWith = o => [...blocks].find(([id, b]) => o.block === id || o.at?.[0] === id || b.n.has(o.line))?.[1];
  for (const o of p.objs) {
    if (lost.has(o.line) && move.gone) { o.parked = true; o.cover.parts = []; if (!o.text.trim()) continue; }   // its original is no longer on the page
    if (o.cover?.rule) o.cover.parts = o.cover.parts.filter(c => !wiped(move.gone, [c.x, c.y, c.x + c.w, c.y + c.h]));   // nor is the line that was under it
    const block = blockWith(o);
    if (block) o.y += block.d;
    else if (!(o.at?.[0] === id && move.for === id) && !own.has(o.line)) {
      const [x, y] = o.t === 'text' ? rot(o.size * .1, (baseline(o) - .3) * o.size, o.r) : [0, 0];
      o.y += o.t === 'text' ? downAt(one, o.x + x, o.y + y, Math.abs(o.r) > .5) : o.t === 'gone' ? 0 : downBox(one, boxOf(o));
    }
    for (const c of o.cover?.parts || []) { const b = boxAt(c.x, c.y, c.w, c.h, o.cover.r); c.y += downAt(one, (b[0] + b[2]) / 2, (b[1] + b[3]) / 2, o.cover.r % 360 && Math.abs(o.cover.r) > .5); }
  }
  p.down = next.down;
  if (blocks.size) p.moved = {...p.moved, ...Object.fromEntries([...blocks].map(([id, b]) => [id, b.by]))};
  layout();
  commit();
  toast(`The rest has moved ${up ? 'up' : 'down'}. Undo brings it back.`);
}
const noRoom = why => ({full: 'There is no empty space left on this page to move the rest down.', scan: "The text of a scan can't be moved down.", turned: "Text at an angle can't make room.", columns: "What is below is in several columns, and can't be moved down together."}[why] || "This page is put together in a way that its parts can't be moved.") + ' Shorten the paragraph, or make the text smaller.';
async function tellRoom(p, id, more, hits, changed = true) {   // after a change of a paragraph: offer to move what is below it. hits: it runs into that
  const plan = await roomFor(p, id).catch(e => { console.warn(e); return null; }), up = plan?.move?.d < 0, n = plan?.lines || more;
  if (page(p.id) !== p || (!changed && !hits)) return;
  const long = `This paragraph is now ${n > 1 ? n + ' lines' : 'a line'} longer${hits || plan?.hits ? ' and runs into what is below it' : ''}.`, go = () => makeRoom(p.id, id);
  if (up) toast(plan.none ? 'This leaves an empty space.' : `This paragraph is now ${n > 1 ? n + ' lines' : 'a line'} shorter.`, 'Move the rest up', go);
  else if (plan?.move && (hits || plan.close)) toast(long, 'Move the rest down', go);
  else if (hits) toast(plan?.why === 'full' ? `${long} There is no empty space left on this page to move the rest down. Shorten it, or make the text smaller.` : `${long} Shorten it, or make the text smaller.`);
}
function askRoom(p, o, more = 0) {   // the same for one line of text that was changed or deleted
  const v = V.get(p.id), hit = v?.lines && v.rules && rowOf(parasOf(v.lines, v.rules, p), o);
  if (hit) tellRoom(p, hit[0].id, more, more > 0 && bumps(p, o));
}
