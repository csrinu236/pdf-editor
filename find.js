'use strict';
/* Find and replace over all pages. Every match is listed with the words around it; only the ticked ones are replaced.
   A match can go over the end of a line or from bold into normal text: it then has several pieces. */

const search = {list: [], at: -1, off: new Set(), turn: 0, timer: 0};
const searching = () => !$('find').hidden;

async function runsOf(p) {     // the text of a page as it is now: a list of {id, text, bits: [{from, to, o or n and L}]}, one for each paragraph
  const out = [], own = p.objs.filter(o => o.t === 'text' && o.text);
  const add = (id, list) => {
    const run = {id, text: '', bits: []};
    for (const q of list) {
      if (q.space && run.text && !/\s$/.test(run.text) && !/^\s/.test(q.text)) run.text += ' ';
      run.bits.push({...q, from: run.text.length, to: run.text.length + q.text.length});
      run.text += q.text;
    }
    if (run.text.trim()) out.push(run);
  };
  if (p.src >= 0) {
    const pg = await docs[p.src].pdf.getPage(p.idx + 1), lines = await linesFor(p), {rules} = await marksFor(p);
    for (const para of parasOf(lines, rules, p)) {
      const list = [], at = o => { const [dx, dy] = rot(0, baseline(o) * o.size, o.r); return rot(o.x + dx, o.y + dy, -para.r)[0]; };
      const count = Math.max(para.rows.length, ...own.filter(o => o.at?.[0] === para.id).map(o => o.at[1] + 1));
      for (let k = 0; k < count; k++) {
        const row = (para.rows[k]?.n || []).flatMap(n => {
          const o = p.objs.find(o => o.line === n), L = lines[n];
          return o ? o.text ? {o, text: o.text, s: at(o), w: textWidth(o, o.text), size: o.size} : [] : {n, L, text: L.text, s: rot(L.x, L.y, -para.r)[0], w: L.w, size: L.size};
        });
        for (const o of own) if (o.at?.[0] === para.id && o.at[1] === k) row.push({o, text: o.text, s: at(o), w: textWidth(o, o.text), size: o.size});
        row.sort((a, b) => a.s - b.s);
        row.forEach((q, i) => list.push({...q, space: !i || q.s - row[i - 1].s - row[i - 1].w > q.size * .12}));
      }
      add(para.id, list);
    }
  }
  for (const o of own) if (o.line == null && !o.at) add(o.id, [{o, text: o.text}]);
  return out;
}

function pattern() {
  const q = $('findText').value.trim();
  if (!q) return null;
  const s = q.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&').replace(/\s+/g, '\\s+'), edge = '[\\p{L}\\p{N}\\p{M}_]';
  return RegExp($('findWord').checked ? `(?<!${edge})${s}(?!${edge})` : s, $('findCase').checked ? 'gu' : 'giu');
}
function refind() { clearTimeout(search.timer); if (searching()) search.timer = setTimeout(findAll, 150); }
async function findAll() {
  clearTimeout(search.timer);
  const turn = ++search.turn, re = pattern(), list = [], was = search.list[search.at]?.key;
  let any = false;
  for (const [n, p] of [...S.pages.entries()]) {
    if (!re) break;
    let runs = [];
    try { runs = await runsOf(p); } catch (e) { console.warn('Page not searched:', n + 1, e); }
    if (turn !== search.turn) return;
    if (n % 10 === 9) $('findInfo').textContent = `Searching page ${n + 1} of ${S.pages.length}…`;
    any ||= runs.length > 0;
    for (const run of runs) {
      let nth = 0;
      for (const m of run.text.matchAll(re)) {
        if (!m[0]) continue;
        const a = m.index, b = a + m[0].length;
        list.push({key: `${p.id} ${run.id} ${nth++}`, p: p.id, page: n + 1, run: run.id, text: m[0], before: run.text.slice(Math.max(0, a - 28), a), after: run.text.slice(b, b + 40),
          bits: run.bits.filter(q => q.from < b && q.to > a).map(q => ({o: q.o?.id, n: q.n, from: Math.max(a, q.from) - q.from, to: Math.min(b, q.to) - q.from}))});
      }
    }
  }
  if (turn !== search.turn) return;
  search.list = list;
  search.at = list.findIndex(m => m.key === was);
  showFound(re, any);
}
const ticked = () => search.list.filter(m => !search.off.has(m.key));
function showFound(re = pattern(), any = true) {
  const {list} = search, pages = new Set(list.map(m => m.page)).size;
  $('findInfo').textContent = !re ? '' : list.length ? `${list.length} match${list.length > 1 ? 'es' : ''} on ${pages} page${pages > 1 ? 's' : ''}` : any ? 'No matches' : 'There is no text in this PDF. ';
  if (re && !list.length && !any && S.pages.some(p => V.get(p.id)?.art)) { const b = document.createElement('button'); b.textContent = 'Read the scanned pages'; b.onclick = () => openRead(); $('findInfo').append(b); }
  $('findList').replaceChildren(...list.map((m, i) => {
    const li = document.createElement('li'), box = document.createElement('input'), go = document.createElement('button'), mark = document.createElement('mark'), small = document.createElement('small');
    box.type = 'checkbox'; box.checked = !search.off.has(m.key); box.setAttribute('aria-label', `Replace match ${i + 1}`);
    box.onchange = () => { search.off[box.checked ? 'delete' : 'add'](m.key); buttons(); };
    mark.textContent = m.text; small.textContent = `Page ${m.page}`;
    go.append(small, m.before, mark, m.after);
    go.onclick = () => goMatch(i);
    li.append(box, go);
    return li;
  }));
  buttons();
  drawHits();
}
function buttons() {
  const n = ticked().length, {list, at} = search;
  $('findGo').textContent = `Replace ticked (${n})`;
  $('findGo').disabled = !n;
  $('findOne').disabled = at < 0;
  $('findPrev').disabled = $('findNext').disabled = !list.length;
  $('findTick').disabled = !list.length;
  $('findTick').checked = n > 0; $('findTick').indeterminate = n > 0 && n < list.length;
  [...$('findList').children].forEach((li, i) => li.classList.toggle('cur', i === at));
}
function drawHits() {          // mark the matches on the pages
  for (const [id, v] of V) {
    const p = page(id), list = searching() ? search.list.map((m, i) => [m, i]).filter(([m]) => m.p === id) : [];
    v.hitsEl.replaceChildren(...list.flatMap(([m, i]) => m.bits.map(b => {
      const o = p.objs.find(o => o.id === b.o), L = b.n != null && v.lines?.[b.n], d = document.createElement('div');
      let x, y, r, size, wide;
      if (o) {
        const head = o.text.slice(0, b.from).split('\n'), row = head.length - 1;
        ({r, size} = o);
        wide = [textWidth(o, head[row]), textWidth(o, o.text.slice(b.from, b.to).split('\n')[0])];
        [x, y] = rot(wide[0], (row * 1.2 + baseline(o)) * size, r); x += o.x; y += o.y;
      } else if (L) {
        const like = ownStyle(L), k = L.w / (textWidth(like, L.text) || 1);
        ({r, size} = L);
        wide = [textWidth(like, L.text.slice(0, b.from)) * k, textWidth(like, L.text.slice(b.from, b.to)) * k];
        [x, y] = rot(wide[0], 0, r); x += L.x; y += L.y;
      } else return '';
      const [ux, uy] = rot(0, -size * .95, r);
      d.className = i === search.at ? 'cur' : '';
      d.style.cssText = `width:${wide[1]}px;height:${size * 1.25}px;transform:translate(${x + ux}px,${y + uy}px) rotate(${r}deg)`;
      return d;
    })).filter(Boolean));
  }
}
async function goMatch(i) {
  const {list} = search;
  if (!list.length) return;
  finish();
  search.at = (i + list.length) % list.length;
  const m = list[search.at], p = page(m.p), v = V.get(m.p);
  if (!p) return;
  if (p.src >= 0) v.lines ||= await linesFor(p);
  setCur(p.id);
  buttons(); drawHits();
  $('findList').children[search.at]?.scrollIntoView({block: 'nearest'});
  (v.hitsEl.querySelector('.cur') || v.root).scrollIntoView({block: 'center', inline: 'nearest'});
}

async function replace(list) { // put the new text in the place of these matches; one step to undo
  if (!list.length) return;
  finish();
  const text = $('findNew').value, pages = new Map(), missing = new Set();
  let longer = 0, wide = 0, done = 0;
  for (const m of list) { if (!pages.has(m.p)) pages.set(m.p, []); pages.get(m.p).push(m); }
  await loadScripts(text)?.catch(e => toast(e.message));
  document.body.classList.add('busy');
  $('findGo').disabled = $('findOne').disabled = true;
  try {
    for (const [id, found] of pages) {
      const p = page(id), far = await prepare(p), bits = new Map();
      const now = k => typeof k === 'string' ? p.objs.find(o => o.id === k).text : p.objs.find(o => o.line === k)?.text ?? V.get(id).lines[k].text;
      for (const m of found) {
        const last = m.bits.at(-1), after = m.bits.length > 1 ? now(last.o ?? last.n).slice(last.to).match(/^\S*/)[0] : '';   // what follows without a space, such as a comma, goes along
        done++;
        m.bits.forEach((b, i) => { const k = b.o ?? b.n; if (!bits.has(k)) bits.set(k, []); bits.get(k).push({...b, to: b === last ? b.to + after.length : b.to, text: i ? '' : text + after, run: m.run}); });
      }
      const runs = new Map();
      for (const [k, cuts] of bits) {
        let o = p.objs.find(o => typeof k === 'string' ? o.id === k : o.line === k);
        if (!o) p.objs.push(o = textFor(p, k));
        for (const c of cuts.sort((a, b) => b.from - a.from)) o.text = o.text.slice(0, c.from) + c.text + o.text.slice(c.to);
        o.text = o.text.replace(/ {2,}/g, ' ');
        if (!o.after?.length) o.text = o.text.trimEnd();
        if (!runs.has(cuts[0].run)) runs.set(cuts[0].run, []);
        runs.get(cuts[0].run).push(o);
      }
      for (const objs of runs.values()) {
        for (const o of objs) flow(p, o);
        const first = objs.find(o => o.text.trim()), more = first ? rewrap(p, first, objs) : -1;
        if (more > 0 && bumps(p, first)) longer++;
        else if (objs.some(o => p.objs.includes(o) && o.cover && (overCell(p, o) || tooLong(p, o)))) wide++;
        for (const o of objs) if (!FONTS[o.font]?.full) lacking(o).forEach(c => missing.add(c));
      }
      p.objs = tidy(p.objs);
      drawObjs(p);
      if (far) far();
    }
  } catch (e) { console.error(e); toast('Not everything could be replaced'); }
  document.body.classList.remove('busy');
  const at = search.at, all = list.length > 1;
  commit();
  const notes = [longer && `${longer} paragraph${longer > 1 ? 's' : ''} got longer and now run${longer > 1 ? '' : 's'} into what is below`, wide && `${wide} line${wide > 1 ? 's are' : ' is'} now too long for the place`, missing.size && `the PDF's font has no ${[...missing].join(' ')}, so a similar font is used`].filter(Boolean);
  toast(`Replaced ${done}${notes.length ? '. Please check: ' + notes.join('; ') : ''}.`);
  await findAll();
  if (all) { search.list.forEach(m => search.off.add(m.key)); showFound(); }   // what is left was left on purpose
  else if (search.list.length) await goMatch(skipNew(list[0], text, at));
}
function skipNew(m, text, at) {   // after replacing one match, go to the one after it, even if the new text matches as well
  const re = pattern(), again = [...text.matchAll(re)].length;
  return Math.min(at + again, search.list.length - 1) % search.list.length;
}

function openFind(on = true) {
  const fitted = Math.abs(z - fitting()) < .01, s = editing ? String(getSelection()).trim() : '';
  finish();
  if ($('find').hidden === on) { $('find').hidden = !on; if (fitted) fit(); }
  $('findBtn').setAttribute('aria-pressed', on);
  if (on) {
    if (s && s.length < 80 && !s.includes('\n')) $('findText').value = s;
    $('findText').focus(); $('findText').select();
    findAll();
  } else { search.turn++; drawHits(); view.focus(); }
}
$('findBtn').onclick = () => openFind(!searching());
$('findClose').onclick = () => openFind(false);
$('findText').oninput = $('findCase').onchange = $('findWord').onchange = () => { search.off.clear(); search.at = -1; refind(); };
$('findTick').onchange = e => { search.list.forEach(m => search.off[e.target.checked ? 'delete' : 'add'](m.key)); showFound(); };
$('findNext').onclick = () => goMatch(search.at + 1);
$('findPrev').onclick = () => goMatch(search.at < 0 ? -1 : search.at - 1);
$('findOne').onclick = () => replace([search.list[search.at]]);
$('findGo').onclick = () => replace(ticked());
$('find').addEventListener('keydown', async e => {
  if (e.key === 'Escape') { e.stopPropagation(); openFind(false); }
  if (e.key !== 'Enter' || e.target.tagName !== 'INPUT' || e.target.type === 'checkbox') return;
  e.preventDefault();
  if (search.timer) await findAll();
  if (e.target.id === 'findNew' && search.at >= 0) replace([search.list[search.at]]); else goMatch(e.shiftKey ? search.at - 1 : search.at + 1);
});
