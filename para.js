'use strict';
/* Typing in a whole paragraph. Its rows are drawn as they will be in the PDF, in one element that can be typed in; the browser only says what is typed and where
   the cursor is. The text itself is M.chars, a list of {c, s}: a letter and its style {q: an object of the page in that style, rise, key}. Rows are pieces of it,
   {from, to, runs}; the space or new line between two rows belongs to neither. */

function paraFor(p, o) {       // the paragraph and row of a line {line: n} or an object, if it has more than one row and can be typed in as a whole
  const v = V.get(p.id), hit = v?.lines && v.canvas && v.rules && !o.on && rowOf(parasOf(v.lines, v.rules, p), o);
  if (!hit || hit[0].fixed || hit[0].rows.some(w => w.align) || (hit[0].rows.length < 2 && !p.objs.some(q => q.at?.[0] === hit[0].id))) return null;
  return hit;
}
async function openLine(p, n, from, to) {   // type in line n of a page: with its paragraph if it is in one. from and to: where on the screen to put the cursor
  const v = V.get(p.id);
  if (!v.canvas || !v.lines?.[n]) return;
  v.rules = (await marksFor(p)).rules;
  if (page(p.id) !== p) return;
  if (!openPara(p, p.objs.find(o => o.line === n) || {line: n}, from, to)) await editLine(p, n);
}
function openPara(p, o, from, to) {   // false if this is not a paragraph
  const hit = paraFor(p, o), st = hit && paraState(p, hit[0]);
  if (!st || !(o.id && o.text?.trim() ? st.all[hit[1]]?.items.some(i => i.q === o) : st.all[hit[1]]?.items.length)) return false;
  finish();
  const M = {st, p, chars: [], rows: [], caret: [0, 0], past: [], future: [], base: null};
  const full = st.all.findLastIndex(w => w.items.length);
  for (const w of st.all.slice(0, full + 1)) {
    const row = {from: M.chars.length, runs: []};
    let end = 0;
    for (const i of w.items) {
      const last = M.chars.at(-1), s = {q: i.q, rise: i.rise, key: styleKey(i.q) + Math.round(i.rise * 10)};
      if (row.runs.length && last.c !== ' ' && i.s - end > i.q.size * .12 && !/^\s/.test(i.q.text)) M.chars.push({c: ' ', s: last.s});
      row.runs.push({q: i.q, s: i.s, rise: i.rise, ws: i.q.ws || 0, key: s.key, from: M.chars.length - row.from});
      for (const c of i.q.text.replace(/\s/g, ' ')) for (const u of c.split('')) M.chars.push({c: u, s});
      end = i.s + textWidth(i.q, i.q.text);
    }
    row.to = M.chars.length;
    M.rows.push(row);
    if (w.k < full) M.chars.push({c: w.items.at(-1)?.q.brk || !w.items.length ? '\n' : ' ', s: M.chars.at(-1)?.s || {q: st.all[full].items[0].q, rise: 0, key: ''}});
  }
  M.first = {rows: M.rows, words: M.rows.map((r, k) => flat(st.words.slice(st.first[k], st.first[k + 1])))};   // as it was when it was opened
  M.fresh = st.fresh();        // and in the PDF
  for (const w of st.all) for (const q of [...w.items, ...w.spare].map(i => i.q)) if (!p.objs.includes(q)) p.objs.push(q);   // covers for the originals; finish() takes away what was not changed
  M.held = p.objs.filter(st.mine).map(q => JSON.stringify(q));

  const e = document.createElement('div');
  e.className = 'o text para editing';
  e.contentEditable = 'plaintext-only';
  if (e.contentEditable !== 'plaintext-only') e.contentEditable = 'true';
  e.spellcheck = false;
  const s0 = Math.min(...st.para.rows.map(w => w.s0)), t0 = st.para.rows[0].t - st.para.rows[0].size, [x, y] = rot(s0, t0, st.para.r);
  Object.assign(M, {e, s0, t0});
  e.style.transform = `translate(${x}px,${y}px) rotate(${st.para.r}deg)`;
  editing = {e, p, o: st.all[hit[1]].items[0].q, before: '', para: M};
  M.caret = [M.rows[hit[1]].to, M.rows[hit[1]].to];
  listen(M);
  showPara(M);
  e.focus({preventScroll: true});
  const a = from && spotAt(M, from), b = to && spotAt(M, to);
  if (a != null) M.caret = [a, b ?? a];
  putCaret(M);
  styleAtCaret(M, true);
  legible();
  return true;
}
function spotAt(M, [x, y]) {   // the place in the text at a point of the screen
  const c = document.caretPositionFromPoint?.(x, y), r = c ? null : document.caretRangeFromPoint?.(x, y), node = c?.offsetNode || r?.startContainer;
  return node && M.e.contains(node) ? offsetOf(M, node, c ? c.offset : r.startOffset) : null;
}

/* ---------- drawing ---------- */

function showPara(M) {
  const {e, st, p, rows, chars} = M, {para} = st;
  const els = rows.map((r, k) => {
    const d = document.createElement('div'), w = st.row(k), main = r.runs[0]?.q || (chars[r.from] || chars[r.from - 1] || chars[0])?.s.q || st.all.find(w => w.items.length || w.spare.length).items.concat(st.all[0].spare)[0].q;
    d.className = 'prow'; d.dataset.k = k;
    dress(d, main);
    d.style.transform = `translate(${w.s0 - M.s0}px,${w.t - M.t0 - baseline(main) * main.size + settle(main)}px)`;
    let end = w.s0;
    r.runs.forEach((a, i) => {
      const q = {...a.q, ws: a.ws, text: chars.slice(r.from + a.from, i + 1 < r.runs.length ? r.from + r.runs[i + 1].from : r.to).map(c => c.c).join('')}, b = document.createElement('span');
      dress(b, q); space(b, q);
      b.style.lineHeight = 0;
      if (Math.abs(a.s - end) > .005) b.style.marginLeft = a.s - end + 'px';
      if (Math.abs(a.rise) > .01) { b.style.position = 'relative'; b.style.top = a.rise + 'px'; }
      b.textContent = q.text;
      end = a.s + textWidth(q, q.text);
      d.append(b);
    });
    if (r.from === r.to) d.append(document.createElement('br'));   // room for the cursor
    return d;
  });
  e.replaceChildren(...els);
  const last = rows.length - 1;
  e.style.width = Math.max(20, (Number.isFinite(para.limit) && !para.just ? para.limit : para.right) - M.s0) + 'px';
  e.style.height = st.row(last).t - M.t0 + para.rows[0].size * .4 + 'px';
  drawPara(M);
}
function drawPara(M) {         // the rest of the page around it
  const {p, e, st} = M, box = V.get(p.id).objsEl, first = p.objs.findIndex(st.mine), others = p.objs.map((q, i) => [q, i]).filter(([q]) => !st.mine(q));
  for (const c of [...box.children]) if (c !== e) c.remove();
  if (!e.isConnected) box.append(e);
  e.before(...covers(p), ...others.filter(([, i]) => i < first).map(([q]) => objEl(q, true)));
  e.after(...others.filter(([, i]) => i > first).map(([q]) => objEl(q, true)));
  drawLines(p);
}

/* ---------- the cursor ---------- */

function offsetOf(M, node, off) {   // from a place in the page to one in the text
  if (node === M.e) { const d = M.e.children[off]; return d ? M.rows[d.dataset.k].from : M.chars.length; }
  const d = node.nodeType === 1 && node.classList.contains('prow') ? node : (node.nodeType === 1 ? node : node.parentElement).closest('.prow');
  if (!d || !M.e.contains(d)) return null;
  const r = document.createRange(), row = M.rows[d.dataset.k];
  r.selectNodeContents(d); r.setEnd(node, off);
  return Math.min(row.to, row.from + r.toString().length);
}
function placeOf(M, at) {
  const k = Math.max(0, M.rows.findLastIndex(r => r.from <= at)), d = M.e.children[k];
  let n = Math.min(at, M.rows[k].to) - M.rows[k].from;
  for (const b of d.children) { const t = b.firstChild; if (!t) continue; if (n <= t.length) return [t, n]; n -= t.length; }
  return [d, 0];
}
function putCaret(M) {
  getSelection().setBaseAndExtent(...placeOf(M, M.caret[0]), ...placeOf(M, M.caret[1]));
}
function xOf(M, k, n) {        // how far along its row the n-th letter of row k starts, in points
  const r = M.rows[k], i = Math.max(0, r.runs.findLastIndex(a => a.from <= n)), a = r.runs[i];
  return a ? a.s + textWidth({...a.q, ws: a.ws}, M.chars.slice(r.from + (i ? a.from : 0), r.from + n).map(c => c.c).join('')) : M.st.row(k).s0;
}
function moveCaret(M, key, all, keep) {   // Home, End, and up and down, which browsers do differently here; keep: the selection grows
  const k = Math.max(0, M.rows.findLastIndex(r => r.from <= M.caret[1])), r = M.rows[k], by = {ArrowUp: -1, ArrowDown: 1}[key];
  let to;
  if (!by) to = key === 'Home' ? all ? 0 : r.from : all ? M.chars.length : r.to;
  else if (!M.rows[k + by]) to = by < 0 ? 0 : M.chars.length;
  else {
    const x = M.goal ??= xOf(M, k, M.caret[1] - r.from), next = M.rows[k + by];
    let best = 0, off = Infinity;
    for (let n = 0; n <= next.to - next.from; n++) { const d = Math.abs(xOf(M, k + by, n) - x); if (d < off) { off = d; best = n; } }
    to = next.from + best;
  }
  M.caret = [keep ? M.caret[0] : to, to]; M.run = null;
  putCaret(M); followCaret(M); styleAtCaret(M);
}
function caretBox(M) {         // where the cursor is on the screen
  const s = getSelection(), r = s.rangeCount && M.e.contains(s.focusNode) ? document.createRange() : null;
  if (r) { r.setStart(s.focusNode, s.focusOffset); const b = r.getClientRects()[0]; if (b?.height) return b; }
  return M.e.children[Math.max(0, M.rows.findLastIndex(r => r.from <= M.caret[1]))].getBoundingClientRect();
}
function followCaret(M) {
  const b = caretBox(M), w = view.getBoundingClientRect(), low = w.top + view.clientHeight, right = w.left + view.clientWidth;
  if (b.top < w.top + 8) view.scrollTop -= w.top + 8 - b.top; else if (b.bottom > low - 8) view.scrollTop += b.bottom - low + 8;
  if (b.left < w.left + 8) view.scrollLeft -= w.left + 40 - b.left; else if (b.left > right - 8) view.scrollLeft += b.left - right + 40;
}
document.addEventListener('selectionchange', () => {
  const M = editing?.para, s = getSelection();
  if (!M || M.busy || !s.rangeCount || !M.e.contains(s.anchorNode) || !M.e.contains(s.focusNode)) return;
  const a = offsetOf(M, s.anchorNode, s.anchorOffset), b = offsetOf(M, s.focusNode, s.focusOffset);
  if (a == null || b == null || (a === M.caret[0] && b === M.caret[1])) return;
  M.caret = [a, b]; M.run = M.goal = null;
  styleAtCaret(M);
});
const rangeOf = M => [Math.min(...M.caret), Math.max(...M.caret)];
function styleAt(M) {          // the style that is typed in next, or of the first selected letter
  const [a, b] = rangeOf(M);
  return (M.chars[b > a ? a : a && M.chars[a - 1].c !== '\n' ? a - 1 : a] || M.chars[a - 1])?.s || M.last;
}
function styleAtCaret(M, always) {   // show it in the bar
  const s = styleAt(M), k = Math.max(0, M.rows.findLastIndex(r => r.from <= M.caret[1])), run = M.rows[k].runs.findLast(a => M.rows[k].from + a.from < M.caret[1]) || M.rows[k].runs[0];
  sel = (run?.o && M.p.objs.includes(run.o) ? run.o : run && M.p.objs.includes(run.q) ? run.q : M.p.objs.find(M.st.mine))?.id ?? null;
  M.look = s?.q || editing.o;
  if (s?.key !== M.shown || always) { M.shown = s?.key; props(); }
}

/* ---------- changes ---------- */

function change(M, a, b, text, {style, typed} = {}) {   // put text in the place of the letters from a to b
  const s = style || (M.chars[b > a ? a : a && M.chars[a - 1].c !== '\n' ? a - 1 : a] || M.chars[a - 1])?.s || M.last, add = text.split('').map(c => ({c, s}));
  if (text === '\n') { if (M.chars[b]?.c === ' ') b++; if (a > 1 && M.chars[a - 1].c === ' ') a--; }   // the new line takes the place of the space
  if (!(typed && M.run && M.run.at === a && a === b && Date.now() - M.run.time < 1500)) M.past.push({chars: M.chars, rows: M.rows, caret: M.caret});
  M.future = [];
  if (M.past.length > 200) M.past.shift();
  const gone = M.chars.slice(a, b);
  if (gone.length) M.last = gone[0].s;
  M.chars = [...M.chars.slice(0, a), ...add, ...M.chars.slice(b)];
  M.caret = [a + add.length, a + add.length];
  M.run = typed && /\S/.test(text) ? {at: a + add.length, time: Date.now()} : null;
  const by = add.length - (b - a), hot = [], pull = [], old = M.rows.map((r, k) => {
    if (r.to >= a && r.from <= b) hot.push(k);
    return {...r, long: r.to - r.from, from: r.from <= a ? r.from : r.from >= b ? r.from + by : a + add.length};
  });
  if (gone.some(c => c.c === '\n')) pull.push(hot[0]);
  layRows(M, old, hot, pull);
}
function wordsIn(M) {          // the text as words, like those of paraState, each with .pos, its place in the text
  const {chars} = M, out = [];
  let open = null, gap = 0, fresh = true;
  for (let i = 0; i <= chars.length; i++) {
    const c = chars[i];
    if (c && !/\s/.test(c.c)) {
      if (!open) { out.push(open = []); open.pos = i - (fresh ? gap : 0); if (fresh) open.lead = gap; else open.gap = gap || 1; gap = 0; fresh = false; }
      const last = open.at(-1);
      if (last?.key === c.s.key) last.text += c.c; else open.push({text: c.c, q: c.s.q, rise: c.s.rise, key: c.s.key});
      continue;
    }
    open = null;
    if (c && c.c !== '\n') { gap++; continue; }
    if (fresh) { const w = Object.assign([], {pos: i - gap, gap: 1, end: !!c}); if (c || !out.length || out.at(-1).end) out.push(w); }   // an empty line
    else if (c) out.at(-1).end = true;
    fresh = true; gap = 0;
  }
  return out;
}
function layRows(M, old, hot, pull = []) {   // divide the text into rows again after a change
  const {st, chars} = M, words = wordsIn(M), first = old.map((r, k) => { if (!k) return 0; const i = words.findIndex(w => w.pos >= r.from); return i < 0 ? words.length : i; });
  first.push(words.length);
  const {starts, top, until, still} = divide(st, words, first, hot, hot[0], pull), n = Math.max(1, starts.findLastIndex((v, k) => v < words.length && k < starts.length - 1) + 1);
  M.rows = Array.from({length: n}, (_, k) => {
    const a = starts[k], b = k + 1 < n ? starts[k + 1] : words.length, from = k ? words[a].pos : 0, to = k + 1 < n ? words[b].pos - 1 : chars.length, list = words.slice(a, b), key = flat(list);
    if (key === M.first.words[k] && !list[0]?.lead && to - from === M.first.rows[k].to - M.first.rows[k].from) return {from, to, runs: M.first.rows[k].runs, first: true};
    if ((k < top || k >= until || still.has(k)) && old[k] && (old[k].long ?? old[k].to - old[k].from) === to - from && !hot.includes(k)) return {...old[k], from, to};
    const runs = arrange(st, k, list, b >= words.length || !!list.at(-1)?.end);
    if (!runs.length && to > from) runs.push({q: chars[from].s.q, key: chars[from].s.key, s: st.row(k).s0, rise: 0, ws: 0, from: 0, text: ' '.repeat(to - from)});   // only spaces so far
    return {from, to, runs, end: !!list.at(-1)?.end};
  });
  M.words = words;
  settlePara(M);
}
function settlePara(M) {       // put the rows on the page as objects, and show them
  const {st, p, rows} = M, held = M.held.map(q => JSON.parse(q)), of = q => held.find(h => h.id === q.id);
  p.objs = p.objs.filter(q => !st.mine(q));
  const at = M.at ??= p.objs.length, after = p.objs.splice(at), was = flat(st.was.flat()), now = M.words ? flat(M.words) : null;
  if (now === was) for (const q of M.fresh.flat().map(i => i.q)) p.objs.push(q);
  else {
    let by = null;
    const n = Math.max(rows.length, st.all.length);
    for (let k = 0; k < n; k++) {
      const r = rows[k], w = st.all[k], spare = [...(w?.items || []), ...(w?.spare || [])].map(i => of(i.q)).filter(Boolean);
      if (r && (r.first || !('end' in r))) { p.objs.push(...spare); r.runs = r.runs.map(a => ({...a, o: spare.find(q => q.id === a.q.id)})); continue; }
      const made = fillRow(st, k, (r?.runs || []).filter(a => a.text.trim()), spare, by, r?.end);
      if (!by && (by = (made[0] || p.objs.at(-1))?.id)) for (const q of p.objs.slice(p.objs.findIndex(q => q.id === by))) if (q.id !== by && st.mine(q)) q.by = by;   // one change, however many pieces it takes
      if (r) { let i = 0; r.runs = r.runs.map(a => ({...a, o: a.text.trim() ? made[i++] : null})); }
    }
  }
  p.objs.push(...after);
  showPara(M);
}
function step(M, back) {       // undo or redo within the paragraph
  const from = back ? M.past : M.future, to = back ? M.future : M.past, s = from.pop();
  if (!s) return;
  to.push({chars: M.chars, rows: M.rows, caret: M.caret});
  Object.assign(M, {chars: s.chars, rows: s.rows, caret: s.caret, run: null});
  M.words = wordsIn(M);
  settlePara(M);
  done(M);
}
function done(M) {
  M.shown = null;
  putCaret(M); followCaret(M); styleAtCaret(M); backup(); ready();
  loadScripts(M.chars.map(c => c.c).join(''))?.then(() => { if (editing?.para === M) { M.rows = M.rows.map(r => r.first ? r : {...r}); layRows(M, M.rows, M.rows.map((_, k) => k)); putCaret(M); } }, e => toast(e.message));
}
const stylePara = (k, v, last) => paintPara(q => { restyle(q, k, v); if (['font', 'b', 'i'].includes(k)) { delete q.cs; delete q.ws; } }, last);
function paintPara(turn, last) {   // change the style of the selected letters, or of all
  const M = editing.para, made = new Map();
  let [a, b] = rangeOf(M);
  if (a === b) { a = 0; b = M.chars.length; }
  if (!M.styling) M.past.push({chars: M.chars, rows: M.rows, caret: M.caret});
  M.styling = !last; M.future = []; M.run = null;
  M.chars = M.chars.map((c, i) => {
    if (i < a || i >= b) return c;
    if (!made.has(c.s)) {
      const text = [...new Set(M.chars.slice(a, b).filter(d => d.s === c.s).map(d => d.c))].join(''), q = {...JSON.parse(JSON.stringify(c.s.q)), text};
      turn(q);
      made.set(c.s, {q, rise: c.s.rise, key: styleKey(q) + Math.round(c.s.rise * 10)});
    }
    return {c: c.c, s: made.get(c.s)};
  });
  const hot = M.rows.flatMap((r, n) => r.to >= a && r.from < b ? [n] : []);
  layRows(M, M.rows, hot.length ? hot : [0]);
  if (last) { if (!document.activeElement?.closest('#props input[type=number]')) M.e.focus({preventScroll: true}); done(M); } else M.look = styleAt(M)?.q;
}
function closePara() {
  const {para: M, p} = editing, {st} = M;
  editing = null;
  M.e.onblur = null;
  M.e.blur();
  if (V.get(p.id) !== st.v) return;   // another file is open by now
  const run = M.rows.flatMap(r => r.runs), more = M.rows.length - st.para.rows.length, changed = p.objs.filter(q => st.mine(q) && q.text.trim() && (!q.cover || look(q) !== q.was));
  for (const q of changed) tellFont(q);
  if (more > 0 && changed.length && bumps(p, changed[0])) toast(`This paragraph is now ${more > 1 ? more + ' lines' : 'a line'} longer and runs into what is below it. Shorten it, or make the text smaller.`);
  if (!p.objs.some(q => q.id === sel) || !run.length) sel = null;
  drawObjs(p);
  drawThumb(p);
  ready();
}
function clearPara() {         // the whole paragraph goes
  const M = editing.para;
  change(M, 0, M.chars.length, '');
  closePara();
  sel = null;
  finish();
}

/* ---------- what the browser tells ---------- */

function fromPage(M) {         // the browser changed the text itself, as it does while a phone's keyboard or an accent key puts words together: take it over
  const rows = [...M.e.querySelectorAll('.prow')], old = M.chars.map(c => c.c).join('');
  let now = '', at = null;
  const s = getSelection();
  rows.forEach((d, i) => {
    const r = M.rows[d.dataset.k];
    if (s.rangeCount && d.contains(s.focusNode)) { const q = document.createRange(); q.selectNodeContents(d); q.setEnd(s.focusNode, s.focusOffset); at = now.length + q.toString().length; }
    now += d.textContent.replace(/\u00a0/g, ' ').replace(/\n/g, '') + (i < rows.length - 1 ? old[r.to] ?? ' ' : '');
  });
  let a = 0, z = 0;
  while (a < now.length && a < old.length && now[a] === old[a]) a++;
  while (z < now.length - a && z < old.length - a && now[now.length - 1 - z] === old[old.length - 1 - z]) z++;
  if (now === old) { showPara(M); putCaret(M); return; }
  change(M, a, old.length - z, now.slice(a, now.length - z), {typed: true});
  if (at != null) M.caret = [at, at];
  done(M);
}
function listen(M) {
  const {e} = M, text = (a, b) => M.chars.slice(a, b).map(c => c.c).join('');
  e.addEventListener('beforeinput', ev => {
    if (!ev.cancelable || ev.isComposing || M.busy) return;
    ev.preventDefault();
    const t = ev.inputType, s = getSelection(), n = M.chars.length;
    if (s.rangeCount && e.contains(s.anchorNode) && e.contains(s.focusNode)) M.caret = [offsetOf(M, s.anchorNode, s.anchorOffset) ?? M.caret[0], offsetOf(M, s.focusNode, s.focusOffset) ?? M.caret[1]];
    let [a, b] = rangeOf(M);
    if (t === 'historyUndo' || t === 'historyRedo') return step(M, t === 'historyUndo');
    if (t.startsWith('delete')) {
      if (t === 'deleteByDrag') return;
      if (a === b) {
        const row = M.rows[Math.max(0, M.rows.findLastIndex(r => r.from <= a))], before = text(0, a), behind = text(b, n);
        if (/Line/.test(t)) { if (t !== 'deleteSoftLineForward' && t !== 'deleteHardLineForward') a = a > row.from ? row.from : Math.max(0, a - 1); if (/Forward|EntireSoftLine/.test(t)) b = b < row.to ? row.to : Math.min(n, b + 1); }
        else if (/WordBackward/.test(t)) a -= /(\S+ *| +|\n)$/.exec(before)?.[0].length || 0;
        else if (/WordForward/.test(t)) b += /^( *\S+| +|\n)/.exec(behind)?.[0].length || 0;
        else if (/Forward/.test(t)) b += [...behind][0]?.length || 0;
        else a -= [...before.slice(-2)].at(-1)?.length || 0;
      }
      if (a === b) return;
      change(M, a, b, '');
      return done(M);
    }
    let add = t === 'insertParagraph' || t === 'insertLineBreak' ? '\n' : ev.data ?? ev.dataTransfer?.getData('text/plain') ?? '';
    if (t === 'insertFromDrop') return;
    add = add.replace(/\r\n?/g, '\n').replace(/[\t\u00a0]/g, ' ');
    if (ev.dataTransfer) add = add.replace(/([^\n])\n(?!\n)/g, '$1 ').replace(/\n+/g, '\n').replace(/\s+$/, q => q.includes('\n') ? '' : q);   // lines copied from a PDF or a mail end anywhere: only an empty line means a new paragraph
    if (!a) add = add.replace(/^\n+/, '');
    if (!add && a === b) return;
    change(M, a, b, add, {typed: t === 'insertText'});
    done(M);
  });
  e.addEventListener('input', ev => { if (!ev.isComposing && !M.busy) fromPage(M); });   // something that could not be held back
  e.addEventListener('compositionstart', () => { M.busy = true; });
  e.addEventListener('compositionend', () => setTimeout(() => { M.busy = false; if (editing?.para === M) fromPage(M); }));
  for (const t of ['copy', 'cut']) e.addEventListener(t, ev => {
    const [a, b] = rangeOf(M);
    ev.preventDefault();
    if (a === b) return;
    ev.clipboardData.setData('text/plain', text(a, b));
    if (t === 'cut') { change(M, a, b, ''); done(M); }
  });
  e.addEventListener('dragstart', ev => ev.preventDefault());
  e.addEventListener('keydown', ev => {
    const mod = ev.ctrlKey || ev.metaKey, k = ev.key.toLowerCase();
    if (!/^Arrow(Up|Down)$|Shift/.test(ev.key)) M.goal = null;   // up and down keep to the place in the line where they started
    if (/^(Home|End|ArrowUp|ArrowDown)$/.test(ev.key) && !ev.altKey && !ev.metaKey && !M.busy) { ev.preventDefault(); moveCaret(M, ev.key, ev.ctrlKey, ev.shiftKey); return; }
    if (mod && (k === 'z' || k === 'y')) { ev.preventDefault(); step(M, k === 'z' && !ev.shiftKey); }
    if (mod && (k === 'b' || k === 'i')) { ev.preventDefault(); const q = styleAt(M).q; setProp(k, !(k === 'b' ? q.b || q.fat : q.i), true); }
  });
  e.onblur = ev => { if (!ev.relatedTarget?.closest?.('#props')) stopEdit(); };   // the bar changes the selected letters
}
$('props').addEventListener('focusout', ev => { if (editing?.para && !ev.relatedTarget?.closest?.('#props') && ev.relatedTarget !== editing.e) setTimeout(() => { if (editing?.para && !document.activeElement?.closest?.('#props') && document.activeElement !== editing.e && document.hasFocus()) stopEdit(); }); });
