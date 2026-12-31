'use strict';
/* Copy style: take the look of one text, then click others that should look the same. A click changes a line, or a whole paragraph; dragging over words in a paragraph changes those. */

let brush = null;              // the look that is being given to other text
function takeStyle() {
  const from = editing?.para?.look || selected()[1];
  if (from?.t !== 'text' && !editing?.para) return;
  const taken = Object.fromEntries(LOOK.filter(k => k !== 'cs' && from[k] !== undefined).map(k => [k, from[k]]));
  finish();
  setTool('edit');
  brush = taken;
  $('app').classList.add('brush');
  props();
}
function dropStyle() {
  if (!brush) return;
  brush = null;
  $('app').classList.remove('brush');
  props();
}
function giveStyle(q) {        // to a text object, which keeps its text and its place
  const F = FONTS[brush.font];
  for (const k of [...LOOK, 'ws']) if (brush[k] === undefined) delete q[k]; else q[k] = brush[k];
  if (F && lacking(q).length) Object.assign(q, {font: F.fam, b: !!(F.b || brush.fat), i: F.i, fat: 0});   // one similar font for all of it, not two mixed in a word
}
async function brushAt({p, n, id, at, to, moved}) {
  if (moved && !to) return;
  const v = V.get(p.id), o = n != null ? p.objs.find(q => q.line === n) : p.objs.find(q => q.id === id);
  if (n != null) v.rules = (await marksFor(p)).rules;
  if (page(p.id) !== p || !brush || (o && o.t !== 'text')) return;
  if (openPara(p, o || {line: n}, at, to)) {
    if (!to || editing.para.caret[0] === editing.para.caret[1]) editing.para.caret = [0, editing.para.chars.length];
    paintPara(giveStyle, true);
    stopEdit();
  } else {
    const q = o || textFor(p, n), before = baseline(q) * q.size;
    if (!o) p.objs.push(q);
    giveStyle(q);
    const [dx, dy] = rot(0, before - baseline(q) * q.size, q.r);
    q.x += dx; q.y += dy;
    flow(p, q); wrap(p, q); tellFont(q);
  }
  sel = null;
  p.objs = tidy(p.objs);
  drawObjs(p);
  commit();
  props();
}
const brushBar = () => {
  const F = FONTS[brush.font], s = document.createElement('span'), name = document.createElement('span');
  name.textContent = `${F ? F.label : brush.font}, ${Math.round(brush.size * 10) / 10}`;
  s.textContent = 'Aa Bb 123'; s.className = 'sample';
  dress(s, {...brush, size: 16});
  return `<span>${finger.matches ? 'Tap' : 'Click'} the text that should look like this:</span>${s.outerHTML}${name.outerHTML}<button data-do="styleEnd" class="main">Done</button>`;
};
