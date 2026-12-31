'use strict';
/* Form fields that are in the PDF. On the page they are ordinary inputs. What is typed is kept per page as p.fill = {field name: value}
   (a field can have boxes on several pages: they all get the value), and goes into the same fields of the downloaded file. */

const fieldCache = new WeakMap();
async function fieldsOf(pg) {  // [{name, kind, x, y, w, h, r, ...}] in the base frame
  if (!fieldCache.has(pg)) fieldCache.set(pg, (async () => {
    const vp = pg.getViewport({scale: 1}), out = [];
    for (const a of await pg.getAnnotations()) {
      if (a.subtype !== 'Widget' || !a.fieldName || a.hidden || a.pushButton) continue;
      const kind = a.fieldType === 'Tx' ? 'text' : a.fieldType === 'Ch' ? 'choice' : a.checkBox ? 'check' : a.radioButton ? 'radio' : '';
      if (!kind) continue;
      const q = vp.convertToViewportRectangle(a.rect), x0 = Math.min(q[0], q[2]), x1 = Math.max(q[0], q[2]), y0 = Math.min(q[1], q[3]), y1 = Math.max(q[1], q[3]), r = (pg.rotate - (a.rotation || 0) + 360) % 360;
      const [x, y] = {0: [x0, y0], 90: [x1, y0], 180: [x1, y1], 270: [x0, y1]}[r] || [x0, y0], side = r % 180, da = a.defaultAppearanceData || {}, fn = da.fontName || '';
      out.push({id: a.id, name: a.fieldName, kind, x, y, r, w: side ? y1 - y0 : x1 - x0, h: side ? x1 - x0 : y1 - y0, value: kind === 'choice' ? [a.fieldValue].flat().filter(v => v != null && v !== '') : a.fieldValue ?? (kind === 'text' ? '' : 'Off'),
        on: a.checkBox ? a.exportValue : a.buttonValue, many: !!a.multiLine, max: a.maxLen || 0, comb: !!a.comb && a.maxLen > 0, secret: !!a.password, locked: !!a.readOnly, options: a.options, list: !!a.multiSelect, box: kind === 'choice' && !a.combo, free: !!(a.combo && a.fieldFlags & 1 << 18),
        title: a.alternativeText || a.fieldName, align: a.textAlignment || 0, size: da.fontSize || 0, font: /cour|mono/i.test(fn) ? 'Courier' : /ti(me|ro)|serif/i.test(fn) && !/sans/i.test(fn) ? 'Times' : 'Helvetica', color: da.fontColor ? hex(...da.fontColor) : '#000000', line: a.borderColor && a.borderStyle?.width ? `${a.borderStyle.width}px ${hex(...a.borderColor)}` : ''});
    }
    return out;
  })());
  return fieldCache.get(pg);
}
const valueOf = (p, f) => (comparing() ? null : p.fill?.[f.name]) ?? f.value;
const shownAs = (f, v) => f.kind === 'choice' ? v.map(q => f.options?.find(o => o.exportValue === q)?.displayValue ?? q).join(', ') : v;
const asText = (f, text, size) => ({t: 'text', text, size, font: f.font, color: f.color, b: false, i: false, r: 0});

function setIn(f, text) {      // how the text of a field is laid out: {size, lines: [[text, x, baseline]]}, in the field's own box
  const pad = 2, wide = f.w - 2 * pad, w = (s, z) => textWidth(asText(f, s, z), s);
  if (f.comb) {
    const cell = f.w / f.max, size = Math.min(f.size || 14, f.h * .75, cell * 1.3);
    return {size, lines: [...text].slice(0, f.max).map((c, i) => [c, cell * (i + .5) - w(c, size) / 2, f.h / 2 + size * .35])};
  }
  const fold = z => text.split('\n').flatMap(line => {
    const rows = [''];
    for (const word of line.split(/(?<=\s)(?=\S)/)) {
      if (rows.at(-1) && w((rows.at(-1) + word).trimEnd(), z) > wide) rows.push('');
      rows[rows.length - 1] += word;
      while (w(rows.at(-1).trimEnd(), z) > wide && rows.at(-1).length > 1) {   // a word that is wider than the box
        const s = rows.at(-1);
        let n = s.length - 1;
        while (n > 1 && w(s.slice(0, n), z) > wide) n--;
        rows.splice(-1, 1, s.slice(0, n), s.slice(n));
      }
    }
    return rows;
  });
  let size = f.size;
  if (f.many) {
    for (size ||= 12; size > 4 && fold(size).length * size * 1.2 > f.h - 2 * pad; size -= .5);   // smaller, until all of it can be seen
    return {size, lines: fold(size).map((s, i) => [s.trimEnd(), pad + (wide - w(s.trimEnd(), size)) * f.align / 2, pad + size * (.93 + i * 1.2)])};
  }
  size ||= clamp((f.h - 2) / 1.35, 4, 14);
  const need = w(text, size);
  if (need > wide) size = Math.max(4, size * wide / need);
  return {size, lines: [[text, pad + Math.max(0, wide - w(text, size)) * f.align / 2, f.h / 2 + size * .35]]};
}

function listIn(f, v) {        // a box that shows all choices, with the picked ones marked: starts lower if the first pick would be out of sight
  const size = Math.min(f.size || 12, f.h - 4), step = size * 1.2, fits = Math.max(1, Math.floor((f.h - 2) / step)), all = f.options || [], pick = all.map(o => v.includes(o.exportValue)), from = Math.max(0, pick.indexOf(true) - fits + 1);
  return {size, lines: all.slice(from, from + fits + 1).map((o, i) => [o.displayValue, 2, 1 + step * i + size * .93, pick[from + i] && 1 + step * i])};
}

/* ---------- on the page ---------- */

function drawFields(p) {       // on the page and on its thumbnail
  for (const v of [V.get(p.id), T.get(p.id)]) if (v?.fields) v.fieldsEl.replaceChildren(...v.fields.map(f => fieldEl(p, f, v.main)));
}
function fieldEl(p, f, live) {
  const v = valueOf(p, f), e = document.createElement(live && f.kind === 'text' && f.many ? 'textarea' : live && f.kind === 'choice' && !f.free ? 'select' : live ? 'input' : 'div');
  e.className = 'field ' + f.kind;
  e.dataset.name = f.name;
  e.style.cssText = `width:${f.w}px;height:${f.h}px;transform:translate(${f.x}px,${f.y}px) rotate(${f.r}deg);color:${f.color}`;
  if (f.line) { e.style.boxShadow = `inset 0 0 0 ${f.line}`; if (f.kind === 'radio') e.style.borderRadius = '50%'; }
  if (f.kind === 'check' || f.kind === 'radio') {
    const on = v === f.on;
    if (live) { e.type = f.kind === 'check' ? 'checkbox' : 'radio'; e.checked = on; if (f.kind === 'radio') e.name = p.id + f.name; }
    e.classList.toggle('on', on);
    e.style.fontSize = Math.min(f.w, f.h) * .85 + 'px';
  } else {
    const text = shownAs(f, v), {size, lines} = f.box ? listIn(f, v) : setIn(f, text);
    e.style.fontSize = size + 'px';
    e.style.fontFamily = CSSFONT[f.font];
    e.style.textAlign = ['left', 'center', 'right'][f.align];
    if (!live) e.textContent = lines.map(l => l[0]).join('\n');
    else if (e.tagName === 'SELECT') {
      e.multiple = f.list; if (f.box) e.size = Math.max(2, f.options?.length || 0);
      e.append(...(f.box ? [] : [new Option('', '')]), ...(f.options || []).map(o => new Option(o.displayValue, o.exportValue, false, v.includes(o.exportValue))));
      if (!v.length) e.selectedIndex = f.box ? -1 : 0;
    } else {
      e.value = text;
      if (f.secret) e.type = 'password';
      if (f.max) e.maxLength = f.max;
      if (f.comb) e.style.cssText += `;font-family:"Courier New","Liberation Mono",monospace;letter-spacing:${f.w / f.max - size * .6}px;padding-left:${Math.max(0, f.w / f.max - size * .6) / 2}px`;
    }
  }
  if (!live) return e;
  if (comparing()) { e.disabled = true; e.classList.toggle('changed', f.name in (p.fill || {})); return e; }
  e.title = f.title; e.setAttribute('aria-label', f.title); e.spellcheck = false; e.autocomplete = 'off';
  e.disabled = f.locked;
  const read = () => f.kind === 'text' ? e.value : f.kind === 'choice' ? (e.tagName === 'SELECT' ? [...e.selectedOptions].map(o => o.value) : [f.options?.find(o => o.displayValue === e.value)?.exportValue ?? e.value]).filter(Boolean) : e.checked ? f.on : 'Off';
  const gone = () => page(p.id) !== p;   // removing a field that is being typed in makes the browser report a last change, which must not reach a newly opened file
  e.oninput = () => {
    if (gone()) return;
    fill(p, f, read(), e);
    if (f.kind === 'text' || e.tagName === 'INPUT') { if (!f.comb) e.style.fontSize = setIn(f, e.value).size + 'px'; loadScripts(e.value)?.catch(e => toast(e.message)); }
  };
  e.onchange = () => { if (gone()) return; fill(p, f, read(), e); commit(); };
  return e;
}
function fill(p, f, value, from) {   // give a field its new value, on every page that has a box of it
  const pages = new Set((docs[p.src].fields?.[f.name] || []).map(q => q.page));
  for (const q of S.pages) if (q === p || q.src === p.src && pages.has(q.idx)) {
    q.fill = {...q.fill, [f.name]: value};
    if (JSON.stringify(value) === JSON.stringify(f.value)) delete q.fill[f.name];
    if (!Object.keys(q.fill).length) delete q.fill;
    const v = V.get(q.id);
    v.fields?.forEach((g, i) => { const old = v.fieldsEl.children[i]; if (g.name === f.name && old && old !== from) old.replaceWith(fieldEl(q, g, true)); });
  }
  backup(); ready();
}

/* ---------- in the file ---------- */

class Slip {                   // stands in for a page, to write text into the picture of a field
  constructor(doc) { this.doc = doc; this.ops = []; this.fonts = {}; this.pics = {}; this.node = {newFontDictionary: (tag, ref) => this.name(this.fonts, tag, ref)}; }
  name(where, tag, ref) { const had = Object.keys(where).find(k => where[k] === ref), k = had || `${tag}${Object.keys(where).length}E`; where[k] = ref; return N(k); }
  pushOperators(...ops) { this.ops.push(...ops); }
  drawText(t, {x, y, size, font, color: c, rotate}) { const L = PDFLib, a = rotate ? L.toRadians(rotate) : 0, s = Math.sin(a), k = Math.cos(a); this.pushOperators(L.pushGraphicsState(), L.beginText(), L.setFillingRgbColor(c.red, c.green, c.blue), L.setFontAndSize(this.name(this.fonts, 'Std', font.ref), size), L.setTextMatrix(k, s, -s, k, x, y), L.showText(font.encodeText(t)), L.endText(), L.popGraphicsState()); }
  drawImage(im, {x, y, width, height, rotate}) { const L = PDFLib, a = rotate ? L.toRadians(rotate) : 0, s = Math.sin(a), k = Math.cos(a); this.pushOperators(L.pushGraphicsState(), L.concatTransformationMatrix(width * k, width * s, -height * s, height * k, x, y), L.drawObject(this.name(this.pics, 'Pic', im.ref)), L.popGraphicsState()); }
}
function widgets(doc, node) {  // [{name, dict, field, ref}] of a page of doc
  const look = v => doc.context.lookup(v), an = look(node.get(N('Annots'))), out = [];
  for (const ref of an instanceof PDFArray ? an.asArray() : []) {
    const dict = look(ref);
    if (!(dict instanceof PDFDict) || nameOf(look(dict.get(N('Subtype')))) !== 'Widget') continue;
    const names = [];
    let field = null;
    for (let d = dict, n = 0; d instanceof PDFDict && n < 30; d = look(d.get(N('Parent'))), n++) { const t = look(d.get(N('T'))); if (t) { names.unshift(t.decodeText()); field ||= d; } }
    if (field) out.push({name: names.join('.'), dict, field, ref});
  }
  return out;
}
async function fillFields(doc, node, p, fonts, pics) {
  const pg = await docs[p.src].pdf.getPage(p.idx + 1), fields = await fieldsOf(pg), ctx = doc.context, look = v => ctx.lookup(v), str = s => PDFLib.PDFHexString.fromText(s), used = new Set(), vp = pg.getViewport({scale: 1});
  await loadScripts(JSON.stringify(p.fill));
  for (const {name, dict, field} of widgets(doc, node)) {
    if (!(name in p.fill)) continue;
    const at = look(dict.get(N('Rect'))).asRectangle(), mine = fields.filter(f => f.name === name && !used.has(f)), f = mine.find(f => Math.abs((f.r % 180 ? f.h : f.w) - at.width) < .5 || Math.abs((f.r % 180 ? f.w : f.h) - at.width) < .5) || mine[0], value = p.fill[name];
    if (!f) continue;
    used.add(f);
    if (f.kind === 'check' || f.kind === 'radio') {
      const n = look(look(dict.get(N('AP')))?.get(N('N'))), on = n instanceof PDFDict ? n.keys().map(k => k.decodeText()).find(k => k !== 'Off') : f.on;
      field.set(N('V'), N(value));
      dict.set(N('AS'), N(on === value ? value : 'Off'));
      continue;
    }
    if (f.kind === 'text') field.set(N('V'), str(value));
    else { field.set(N('V'), value.length > 1 ? ctx.obj(value.map(str)) : str(value[0] || '')); field.delete(N('I')); }
    field.delete(N('RV'));
    await drawWidget(doc, dict, f, f.box ? value : shownAs(f, value), fonts, pics, (x, y) => vp.convertToPdfPoint(x, y));
  }
  const form = look(doc.catalog.get(N('AcroForm')));
  if (form instanceof PDFDict) { form.delete(N('XFA')); form.delete(N('NeedAppearances')); }   // viewers would show the old answers from there, or draw over ours
}
async function drawWidget(doc, dict, f, text, fonts, pics, toPage) {   // what viewers show: the field's own frame and background, with the new text
  const ctx = doc.context, look = v => ctx.lookup(v), old = look(look(dict.get(N('AP')))?.get(N('N'))), slip = new Slip(doc), mk = look(dict.get(N('MK'))), dress = [], nums = v => look(v)?.asArray?.().map(q => look(q).asNumber());
  const code = s => Uint8Array.from(s, c => c.charCodeAt(0) & 255), {size, lines} = f.box ? listIn(f, text) : setIn(f, f.secret ? '•'.repeat(text.length) : text);
  let head = '', tail = '', box = [0, 0, f.w, f.h], inner = [1, 0, 0, 1, 0, 0], matrix = {90: [0, 1, -1, 0, f.h, 0], 180: [-1, 0, 0, -1, f.w, f.h], 270: [0, -1, 1, 0, 0, f.w]}[look(mk?.get?.(N('R')))?.asNumber?.()], res = null;
  if (old instanceof PDFStream) {
    const b = old instanceof PDFLib.PDFRawStream ? PDFLib.decodePDFRawStream(old).decode() : old.getUnencodedContents(), s = Array.from(b, c => String.fromCharCode(c)).join('');
    let from = -1, to = -1, deep = 0, m = inner;
    const stack = [];
    try { eachCommand(b, (op, a, x, y) => { if (from < 0) { if (op === 'q') stack.push(m); if (op === 'Q') m = stack.pop() || m; if (op === 'cm') m = pdfjsLib.Util.transform(m, a.slice(-6).map(q => q.v)); } if (op === 'BMC' || op === 'BDC') { if (from < 0 && a[0]?.v === 'Tx') { from = y; deep = 1; } else if (from >= 0 && to < 0) deep++; } else if (op === 'EMC' && from >= 0 && to < 0 && !--deep) to = x; }); } catch { from = -1; }
    if (from >= 0 && to >= 0) { head = s.slice(0, from); tail = s.slice(to); inner = m; box = nums(old.dict.get(N('BBox'))) || box; matrix = nums(old.dict.get(N('Matrix'))) || null; res = look(old.dict.get(N('Resources'))); }
  }
  if (!head) {
    const paint = (v, ops) => v?.length ? `${v.join(' ')} ${ops[{1: 0, 3: 1, 4: 2}[v.length]]}` : '', bg = paint(nums(mk?.get?.(N('BG'))), ['g', 'rg', 'k']), line = paint(nums(mk?.get?.(N('BC'))), ['G', 'RG', 'K']), wide = look(look(dict.get(N('BS')))?.get(N('W')))?.asNumber?.() ?? 1;
    if (bg) dress.push(`q ${bg} 0 0 ${f.w} ${f.h} re f Q`);
    if (line && wide) dress.push(`q ${line} ${wide} w ${wide / 2} ${wide / 2} ${f.w - wide} ${f.h - wide} re S Q`);
    head = dress.join('\n') + '\n/Tx BMC'; tail = 'EMC';
  }
  // where a point of the field's own box is in this code: viewers fit the drawing's outline into the field's rectangle
  const mul = pdfjsLib.Util.transform, M = matrix || [1, 0, 0, 1, 0, 0], q = look(dict.get(N('Rect'))).asRectangle(), e = extent([[box[0], box[1]], [box[2], box[1]], [box[0], box[3]], [box[2], box[3]]].map(v => through(M, v)));
  const kx = q.width / (e[2] - e[0] || 1), ky = q.height / (e[3] - e[1] || 1), whole = mul(mul([kx, 0, 0, ky, q.x - e[0] * kx, q.y - e[1] * ky], M), inner), det = whole[0] * whole[3] - whole[1] * whole[2];
  const into = (a, b) => { const [dx, dy] = rot(a, b, f.r), [X, Y] = toPage(f.x + dx, f.y + dy), u = X - whole[4], v = Y - whole[5]; return [(whole[3] * u - whole[2] * v) / det, (whole[0] * v - whole[1] * u) / det]; };
  const path = (...at) => at.map((v, i) => into(...v).map(n => n.toFixed(2)).join(' ') + (i ? ' l' : ' m')).join(' ') + ' h';
  for (const [,,, top] of lines) if (typeof top === 'number') slip.pushOperators(PDFLib.PDFOperator.of(`q .6 .757 .855 rg ${path([1, top], [f.w - 1, top], [f.w - 1, top + size * 1.2], [1, top + size * 1.2])} f Q`));
  for (const [s, x, y] of lines) if (s.trim()) { const o = asText(f, s, size); await write(doc, slip, into, {...o, x, y: y - baseline(o) * size}, fonts, pics); }
  const body = slip.ops.map(String).join('\n'), out = ctx.flateStream(code(`${head}\nq ${path([1, 1], [f.w - 1, 1], [f.w - 1, f.h - 1], [1, f.h - 1])} W n\n${body}\nQ\n${tail}`), {Type: 'XObject', Subtype: 'Form', BBox: box, ...(matrix && {Matrix: matrix})});
  const all = res instanceof PDFDict ? res.clone(ctx) : ctx.obj({}), join = (k, more) => { if (!Object.keys(more).length) return; const d = look(all.get(N(k))), to = d instanceof PDFDict ? d.clone(ctx) : ctx.obj({}); for (const [n, ref] of Object.entries(more)) to.set(N(n), ref); all.set(N(k), to); };
  join('Font', slip.fonts); join('XObject', slip.pics);
  out.dict.set(N('Resources'), all);
  dict.set(N('AP'), ctx.obj({N: ctx.register(out)}));
}
function dropFields(doc, node, p, vp) {   // take out the fields under a white-out: viewers would draw them over it
  const whites = p.objs.filter(o => o.t === 'white'), gone = [];
  if (!whites.length) return gone;
  const an = doc.context.lookup(node.get(N('Annots')));
  for (const {dict, ref} of widgets(doc, node)) {
    const q = doc.context.lookup(dict.get(N('Rect'))).asRectangle(), [x, y] = vp.convertToViewportPoint(q.x + q.width / 2, q.y + q.height / 2);
    if (whites.some(o => { const [a, b] = rot(x - o.x, y - o.y, -o.r); return a > 0 && b > 0 && a < o.w && b < o.h; })) { an.remove(an.indexOf(ref)); if (ref instanceof PDFRef) gone.push(ref.tag); }
  }
  return gone;
}
