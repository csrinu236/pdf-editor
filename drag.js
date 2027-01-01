'use strict';
/* Dragging text of the page, without changing it first. A paragraph goes as a whole and stays one: p.moved = {its id: [dx, dy]} says how far it is from its
   place in the PDF, and everything that asks for the page's paragraphs (parasOf) gets it where it is now. Its lines become objects, as if they had been edited.
   Lines drawn under its words go along; they are objects with block: the paragraph's id. */

const HOLD = 350;              // how long a finger rests on text before it drags: a finger that moves at once scrolls
function carried(q, [dx, dy]) {   // a paragraph, where it is now
  const [ds, dt] = rot(dx, dy, -q.r);
  return {...q, by: [dx, dy], right: q.right + ds, ...(q.limit != null && {limit: q.limit + ds}), rows: q.rows.map(w => ({...w, s0: w.s0 + ds, s1: w.s1 + ds, t: w.t + dt}))};
}
const ofPage = o => o.line != null || !!o.at || o.block != null;   // it stands for something of the page, and was not added
function blockOf(p, o) {       // what goes along when o is dragged (an object, or {line: n}): {id, list, texts}. null: it goes alone
  const v = V.get(p.id);
  if (!v?.lines || !v.canvas || !v.rules || o.on) return null;
  const paras = parasOf(v.lines, v.rules, p), para = o.block != null ? paras.find(q => q.id === o.block) : rowOf(paras, o)?.[0];
  if (!para) return null;
  const home = q => {          // still in its row, or was it taken out of the paragraph by hand?
    const k = q.at ? q.at[1] : para.rows.findIndex(w => w.n.includes(q.line)), [dx, dy] = rot(0, baseline(q) * q.size, q.r), t = rot(q.x + dx, q.y + dy, -para.r)[1];
    return Math.abs(q.r - para.r) < 1 && Math.abs(t - (para.rows[k]?.t ?? para.rows.at(-1).t + (k - para.rows.length + 1) * para.lead)) < q.size * .6;
  };
  const list = p.objs.filter(q => q.block === para.id || ((q.at ? q.at[0] === para.id : para.rows.some(w => w.n.includes(q.line))) && !q.on && (!q.text.trim() || home(q))));
  if (o.id && !list.includes(o)) return null;
  const have = new Set(p.objs.map(q => q.line)), more = para.rows.flatMap(w => w.n).filter(n => !have.has(n) && !v.lines[n].parked).map(n => textFor(p, n));
  if (!p.moved?.[para.id]) more.push(...underlines(p, para, [...list, ...more]));
  p.objs.push(...more);
  list.push(...more);
  return {id: para.id, list, texts: list.filter(q => q.text?.trim())};
}
function underlines(p, para, list) {   // the lines under its words, as objects. Lines that reach further belong to a table or to the page
  if (Math.abs(para.r) > .5 || p.ocr) return [];
  return V.get(p.id).rules.filter(q => q[3] - q[1] < 2.6 && q[2] - q[0] > 3 * (q[3] - q[1])).flatMap(([x0, y0, x1, y1]) => {
    const w = para.rows.find(w => x0 > w.s0 - w.size * .35 && x1 < w.s1 + w.size * .35 && y0 > w.t - w.size * .02 && y1 < w.t + w.size * .35), q = w && list.find(q => w.n.includes(q.line) && q.cover);
    if (!q) return [];
    const o = {id: uid(), t: 'line', block: para.id, by: q.id, x: x0, y: (y0 + y1) / 2, r: 0, p: [0, 0, x1 - x0, 0], sw: Math.max(.4, y1 - y0), color: q.color, cover: {r: 0, color: q.cover.color, rule: true, parts: [{x: x0 - .5, y: y0 - .5, w: x1 - x0 + 1, h: y1 - y0 + 1}]}};
    o.was = look(o);
    return [o];
  });
}
function carryBlock(d, dx, dy) {   // drag text by dx, dy of the page as displayed; false if the object under the pointer goes alone
  const {p} = d;
  if (!d.block) {
    const b = blockOf(p, d.o || {line: d.n});
    if (!b || (d.again && b.texts.length > 1)) return false;   // a piece that was selected can be put somewhere by itself
    const box = b.list.filter(q => q.text?.trim() || q.p).map(boxOf);
    d.block = {...b, from: b.list.map(q => [q.x, q.y]), box: box.length ? [Math.min(...box.map(q => q[0])), Math.min(...box.map(q => q[1])), Math.max(...box.map(q => q[2])), Math.max(...box.map(q => q[3]))] : [0, 0, p.w, p.h]};
    sel = b.texts.length === 1 ? b.texts[0].id : null;
    view.classList.add('carrying');
    try { view.setPointerCapture(d.pid); } catch { /* the finger is already up */ }
  }
  const {list, from, box} = d.block, [bx, by] = rot(dx, dy, -p.rot), x = clamp(bx, 15 - box[2], p.w - 15 - box[0]), y = clamp(by, 10 - box[3], p.h - 10 - box[1]);   // some of it stays on the page
  d.block.by = [x, y];
  list.forEach((q, i) => { q.x = from[i][0] + x; q.y = from[i][1] + y; });
  drawObjs(p);
  return true;
}
function letGo() {
  view.classList.remove('carrying');
  for (const e of view.querySelectorAll('.line.held')) e.classList.remove('held');
}
function dropBlock({p, block: {id, by, list}}) {
  const [x, y] = p.moved?.[id] || [0, 0], now = [x + by[0], y + by[1]].map(n => Math.round(n * 1000) / 1000), moved = {...p.moved, [id]: now};
  if (Math.hypot(...now) < .5) { delete moved[id]; for (const q of list) { q.x -= now[0]; q.y -= now[1]; } }   // back in its place
  p.moved = moved;
  if (!Object.keys(moved).length) delete p.moved;
  letGo();
  drawObjs(p);
  commit();
  props();
}
function rested(d, e) {        // did the finger rest before it moved? On a busy phone, the message that it moved can come after the time is up: what counts is when it did
  const go = (e.getCoalescedEvents?.() || []).find(q => Math.hypot(q.clientX - d.at[0], q.clientY - d.at[1]) > 5) || e;
  return go.timeStamp - d.since >= HOLD;
}
function hold(d, e) {          // a finger on text: if it rests there, it drags; if not, it scrolls
  d.since = e.timeStamp;
  e.target.addEventListener('touchmove', e => { if (d.held && drag === d && e.cancelable) e.preventDefault(); }, {passive: false});   // on the element itself: when it is redrawn, the page around it no longer hears of this finger
  setTimeout(() => {
    if (drag !== d || d.moved) return;
    d.held = true;
    navigator.vibrate?.(15);
    if (d.o) { try { view.setPointerCapture(d.pid); } catch { /* the finger is already up */ } select(d.o.id); d.o = d.p.objs.find(o => o.id === d.o.id) || d.o; return; }
    const v = V.get(d.p.id), hit = v?.rules && rowOf(parasOf(v.lines, v.rules, d.p), {line: d.n});
    for (const n of hit ? hit[0].rows.flatMap(w => w.n) : [d.n]) v.linesEl.querySelector(`.line[data-n="${n}"]`)?.classList.add('held');
  }, HOLD);
}
view.addEventListener('contextmenu', e => { if (drag?.held) e.preventDefault(); });
