'use strict';
/* PDF editor. pdf.js draws the pages, pdf-lib writes the result. Nothing leaves the browser.

   Coordinates: every object is stored in its page's "base frame": points (1/72 inch), y down,
   as the PDF shows the page before the user rotates it. An object has an anchor (x,y), which is
   its own top-left corner, and r, its clockwise rotation in degrees around that anchor. */

const {PDFDocument, StandardFonts, PDFRef, PDFDict, PDFArray, PDFStream, PDFPageLeaf, PDFName, BlendMode} = PDFLib;

const $ = id => document.getElementById(id);
const view = $('view'), pagesEl = $('pages'), thumbsEl = $('thumbs');
const uid = () => Math.random().toString(36).slice(2, 10);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const rot = (x, y, deg) => { const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a); return [x * c - y * s, x * s + y * c]; };
const rgb = hex => PDFLib.rgb(...[1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255));
const hex = (r, g, b) => '#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join('');

/* ---------- files the editor needs now and then ----------
   They are in lib/data as scripts (see tools/pack.mjs), because a page opened from a folder can't read other files. */

const packed = {}, packs = {};
function pack(files) { Object.assign(packed, files); }   // what those scripts call
function load(src) {           // load a script once
  return packs[src] ||= new Promise((ok, no) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = ok;
    s.onerror = () => { delete packs[src]; s.remove(); no(Error(`${src} is missing from the editor's folder`)); };
    document.head.append(s);
  });
}
async function unpack(file, name) {
  await load(`lib/data/${file}.js`);
  if (!packed[name]) throw Error(`${name} is not in ${file}`);
  return Uint8Array.from(atob(packed[name]), c => c.charCodeAt(0));
}
const drawing = {              // options for every PDF that pdf.js opens
  isEvalSupported: false,      // a PDF never gets to run code of its own
  isImageDecoderSupported: typeof ImageDecoder === 'function',   // not on iPhones, nor at a plain http address; scans open many times faster with the browser's own JPEG decoder; see tools/pdfjs-patch.mjs
  StandardFontDataFactory: class { fetch({filename}) { return unpack('symbols', filename); } },   // Symbol and ZapfDingbats, when a PDF doesn't bring them
  CMapReaderFactory: class { async fetch({name}) { return {cMapData: await unpack('cmaps', name), isCompressed: true}; } }   // Chinese, Japanese and Korean text
};

let engine = null;
const openPdf = async more => {  // open a PDF with pdf.js, which works in a background thread, so that big files don't freeze the page
  await (engine ||= (async () => {
    let w = null;
    try {
      const src = URL.createObjectURL(new Blob([`(${pdfWorkerCode})()`], {type: 'text/javascript'}));
      w = new Worker(src);
      const up = await new Promise(ok => { w.onmessage = () => ok(true); w.onerror = () => ok(false); setTimeout(ok, 8000, false); });
      URL.revokeObjectURL(src);
      if (!up) throw Error('it does not start');
      w.onmessage = w.onerror = null;
      drawing.worker = new pdfjsLib.PDFWorker({port: w});
    } catch (e) { w?.terminate(); console.warn('No background thread:', e.message); globalThis.pdfjsWorker = pdfWorkerCode(); }   // slower, but it works
  })());
  return pdfjsLib.getDocument({...drawing, ...more}).promise;
};

/* ---------- state ---------- */

let docs = [];                 // source files: {name, bytes, pdf}
let S = {pages: []};           // the document: pages {id, src, idx, rot, w, h, objs}
const assets = {};             // pictures by key: {url, bytes, jpg}
let hist = [], hi = -1, savedState = '';
let tool = 'edit', sel = null, editing = null, z = 1, cur = null, clip = null;
const V = new Map(), T = new Map();   // page id -> main view / thumbnail

const style = {                // options used for the next new object
  text: {font: 'Helvetica', size: 14, b: false, i: false, color: '#111111'},
  hl: {color: '#ffe600'}, white: {color: '#ffffff', paper: true},
  shape: {color: '#d62828', sw: 2, fill: ''},
  stroke: {color: '#d62828', sw: 2}, pen: {color: '#1668e3', sw: 2.5}, mark: {color: '#111111', sw: 2}
};
const kind = t => ({rect: 'shape', ellipse: 'shape', line: 'stroke', arrow: 'stroke', tick: 'mark', cross: 'mark'})[t] || t;

const CSSFONT = {              // the first ones have only Telugu and Hindi letters
  Helvetica: SCRIPTCSS + ',Arial,"Liberation Sans",Helvetica,sans-serif',
  Times: SCRIPTCSS + ',"Times New Roman","Liberation Serif",Times,serif',
  Courier: SCRIPTCSS + ',"Courier New","Liberation Mono",Courier,monospace'
};
const PDFFONT = {
  Helvetica: ['Helvetica', 'HelveticaBold', 'HelveticaOblique', 'HelveticaBoldOblique'],
  Times: ['TimesRoman', 'TimesRomanBold', 'TimesRomanItalic', 'TimesRomanBoldItalic'],
  Courier: ['Courier', 'CourierBold', 'CourierOblique', 'CourierBoldOblique']
};

const ICON = {
  edit: 'M5 3l14 8-6 2-3 6z', text: 'M5 6V4h14v2M12 4v16M9 20h6', image: 'M3 5h18v14H3zM3 16l5-5 5 5 3-3 5 5M15.5 9h.01',
  sig: 'M3 17c4 0 6-12 9-12s-3 12 0 12 3-5 5-5 0 5 4 5M3 21h18', hl: 'M4 20h8M7 16l-1-4 9-9 5 5-9 9z', brush: 'M5 4h12v5H5zM17 6h3v6h-9v3M9 15h4v6H9z', white: 'M7 20h12M4 14l9-9 7 7-8 8H9z',
  rect: 'M4 6h16v12H4z', ellipse: 'M12 5c5 0 9 3 9 7s-4 7-9 7-9-3-9-7 4-7 9-7z', line: 'M4 20L20 4', arrow: 'M4 20L20 4M11 4h9v9',
  pen: 'M4 20l1-5L16 4l4 4L9 19z', tick: 'M4 13l5 5L20 6', cross: 'M6 6l12 12M18 6L6 18',
  undo: 'M9 6L4 11l5 5M4 11h10a6 6 0 010 12', redo: 'M15 6l5 5-5 5M20 11H10a6 6 0 000 12', minus: 'M5 12h14', plus: 'M5 12h14M12 5v14',
  pages: 'M4 4h6v16H4zM14 4h6M14 9h6M14 14h6M14 19h6', turn: 'M19 5v5h-5M19 10a8 8 0 10 1 5', copy: 'M8 8h12v12H8zM4 16V4h12',
  find: 'M11 4a7 7 0 100 14 7 7 0 000-14zM16 16l5 5', cmp: 'M4 5h7v14H4zM13 5h7v14h-7z',
  crop: 'M7 2v15h15M2 7h15v15', up: 'M6 14l6-6 6 6', down: 'M6 10l6 6 6-6', bin: 'M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13'
};
const icon = n => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICON[n]}"/></svg>`;

const TOOLS = [['edit', 'Edit', 'V'], ['text', 'Add text', 'T'], ['image', 'Image', 'I'], ['sig', 'Sign', 'S'], ['hl', 'Highlight', 'H'],
  ['white', 'White out', 'W'], ['pen', 'Draw', 'P'], ['rect', 'Rectangle', 'R'], ['ellipse', 'Ellipse', 'E'], ['line', 'Line', 'L'],
  ['arrow', 'Arrow', 'A'], ['tick', 'Tick', 'Y'], ['cross', 'Cross', 'X']];

let toastTimer;
function toast(msg, label, act) {   // with a label, there is a button that does act
  const hide = () => $('toast').classList.remove('show', 'asks');
  $('toast').textContent = msg;
  if (label) { const b = document.createElement('button'); b.textContent = label; b.onclick = () => { hide(); act(); }; $('toast').append(b); }
  $('toast').classList.add('show');
  $('toast').classList.toggle('asks', !!label);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hide, label ? 20000 : 5000);
}
const unask = () => $('toast').classList.contains('asks') && $('toast').classList.remove('show', 'asks');   // what the button would do no longer fits

const page = id => S.pages.find(p => p.id === id);
function selected() {
  for (const p of S.pages) { const o = p.objs.find(o => o.id === sel); if (o) return [p, o]; }
  return [null, null];
}

/* ---------- history ---------- */

function commit() {
  const s = stateNow();        // without objects that changed nothing, so that every undo shows a difference
  if (s === hist[hi]) return;
  hist = hist.slice(0, hi + 1);
  hist.push(s);
  if (hist.length > 150) hist.shift();
  hi = hist.length - 1;
  S.pages.forEach(drawThumb);
  bar();
  refind();
}
function travel(step) {
  finish();
  if (!hist[hi + step]) return;
  unask();
  hi += step;
  S.pages = JSON.parse(hist[hi]);
  sel = null;
  layout();
  refind();
}

/* ---------- a copy of the work in this browser ----------
   Changes are written to the browser's own database as they are made, so that closing or reloading the tab loses nothing.
   works: {id, when, name, docs, pics, pages, done, changes}; files and pictures hold what the pages use. */

const KEEP = {open: 30, done: 1};   // days that a copy is kept: not downloaded yet / downloaded
const work = {id: '', kept: '', done: false, name: '', has: new Set(), free: null, timer: 0, queue: Promise.resolve(), failed: false};
const stateNow = () => JSON.stringify(S.pages.map(p => ({...p, objs: tidy(p.objs)})));
const unsafe = () => { if (!S.pages.length) return false; const now = stateNow(); return now !== savedState && now !== work.kept; };

let dbase = null;
const database = () => dbase ||= new Promise((ok, no) => {
  const q = indexedDB.open('pdf-editor', 1);
  q.onupgradeneeded = () => { for (const n of ['works', 'files', 'pictures']) q.result.createObjectStore(n, {keyPath: 'id'}); };
  q.onsuccess = () => ok(q.result);
  q.onerror = () => { dbase = null; no(q.error); };
});
async function stored(mode, run) {   // run(store by name) gives one request; returns its result once everything is written
  const d = await database();
  return new Promise((ok, no) => {
    const t = d.transaction(['works', 'files', 'pictures'], mode), q = run(n => t.objectStore(n));
    t.oncomplete = () => ok(q?.result);
    t.onabort = t.onerror = () => no(t.error || Error('not stored'));
  });
}
async function claim(id) {     // one tab per copy: false if another tab has it open
  if (!navigator.locks) return true;
  return new Promise(ok => navigator.locks.request('pdf-editor-' + id, {ifAvailable: true}, l => {
    if (!l) return ok(false);
    return new Promise(free => { work.free = free; ok(true); });
  }).catch(() => ok(true)));
}
function newWork() {
  if (work.kept && !work.done) toast(`Your changes to ${work.name} are kept. Reload this page to get back to them.`);
  work.free?.();
  Object.assign(work, {id: Date.now().toString(36) + uid(), kept: '', done: false, name: docs[0].name, has: new Set(), free: null, failed: false});
  showKept();
}
function backup() { clearTimeout(work.timer); work.timer = setTimeout(backupNow, 400); }
function backupNow() {
  clearTimeout(work.timer);
  return work.queue = work.queue.then(writeBackup).catch(e => {
    console.warn('No backup:', e);
    if (!work.failed) toast("This browser can't keep a copy of your changes. Download the PDF before you close this tab.");
    work.failed = true;
    showKept();
  });
}
async function writeBackup() {
  if (!S.pages.length || !work.id) return;
  const {id, has} = work, now = stateNow(), done = now === savedState;
  if (done ? !work.kept || work.done : now === work.kept && !work.done) return;   // nothing new
  const pics = [...new Set(S.pages.flatMap(p => p.objs.flatMap(o => [o.key, o.whole?.key]).filter(Boolean)))], files = [...docs];
  const changes = S.pages.reduce((n, p) => n + tidy(p.objs).filter(o => !o.by && !o.on).length, 0) + new Set(S.pages.flatMap(p => Object.keys(p.fill || {}).map(k => p.src + k))).size;
  if (!work.free) await claim(id);
  await stored('readwrite', s => {
    for (const d of files) if (!has.has(d.id)) s('files').put({id: d.id, name: d.name, bytes: d.given});   // a locked file is kept locked
    for (const k of pics) if (!has.has(k)) { const {bytes, jpg, w, h} = assets[k]; s('pictures').put({id: k, bytes, jpg, w, h}); }
    return s('works').put({id, when: Date.now(), name: files[0].name, docs: files.map(d => d.id), pics, pages: now, done, changes});
  });
  for (const k of [...files.map(d => d.id), ...pics]) has.add(k);
  if (work.id === id) { Object.assign(work, {kept: now, done, failed: false}); showKept(); }
}
function showKept() {
  $('kept').textContent = work.failed ? 'Not backed up' : work.kept ? 'Backed up' : '';
  $('kept').title = work.failed ? 'This browser did not keep a copy. Download the PDF before you close this tab.' : 'Your changes are kept in this browser. If the tab closes, open this page again to continue.';
  $('kept').classList.toggle('bad', work.failed);
}

async function showRecent() {  // the start page's list of work to go on with; old copies are removed here
  const open = new Set((await navigator.locks?.query?.().catch(() => null))?.held?.map(l => l.name) || []), day = 864e5;
  const all = (await stored('readonly', s => s('works').getAll())).sort((a, b) => b.when - a.when);
  const free = all.filter(w => !open.has('pdf-editor-' + w.id)), old = free.filter(w => Date.now() - w.when > day * (w.done ? KEEP.done : KEEP.open));
  await forget(old.map(w => w.id));
  const list = free.filter(w => !old.includes(w));
  $('recent').hidden = !list.length;
  $('recentList').replaceChildren(...list.map(w => {
    const li = document.createElement('li'), go = document.createElement('button'), bin = document.createElement('button'), name = document.createElement('strong'), info = document.createElement('small');
    name.textContent = w.name;
    info.textContent = `${w.changes ? `${w.changes} change${w.changes > 1 ? 's' : ''}` : 'Pages changed'}, ${new Date(w.when).toLocaleString([], {dateStyle: 'medium', timeStyle: 'short'})}${w.done ? ', downloaded' : ', not downloaded'}`;
    go.className = 'go'; go.append(name, info); go.onclick = () => openWork(w.id);
    bin.textContent = 'Remove'; bin.setAttribute('aria-label', `Remove ${w.name}`);
    bin.onclick = async () => {
      if (!bin.dataset.sure) { bin.dataset.sure = 1; bin.textContent = 'Remove for good?'; return; }
      await forget([w.id]);
      showRecent();
    };
    li.append(go, bin);
    return li;
  }));
}
async function forget(ids) {   // remove copies, and the files and pictures that no other copy uses
  if (!ids.length) return;
  const d = await database();
  await new Promise((ok, no) => {
    const t = d.transaction(['works', 'files', 'pictures'], 'readwrite'), s = n => t.objectStore(n);
    for (const id of ids) s('works').delete(id);
    s('works').getAll().onsuccess = e => {
      const used = new Set(e.target.result.flatMap(w => [...w.docs, ...w.pics]));
      for (const n of ['files', 'pictures']) s(n).getAllKeys().onsuccess = e => { for (const k of e.target.result) if (!used.has(k)) s(n).delete(k); };
    };
    t.oncomplete = ok; t.onabort = t.onerror = () => no(t.error);
  });
}
async function openWork(id) {
  document.body.classList.add('busy');
  try {
    const w = await stored('readonly', s => s('works').get(id));
    if (!w) throw Error('This copy is no longer there');
    if (!await claim(id)) throw Error(`${w.name} is open in another tab`);
    const free = work.free, opened = [];
    for (const k of w.docs) { const f = await stored('readonly', s => s('files').get(k)); opened.push(await readPdf(new File([f.bytes], f.name), k)); }
    for (const k of w.pics) { const a = await stored('readonly', s => s('pictures').get(k)); assets[k] = {url: URL.createObjectURL(new Blob([a.bytes], {type: a.jpg ? 'image/jpeg' : 'image/png'})), bytes: a.bytes, jpg: a.jpg, w: a.w, h: a.h}; }
    docs = opened;
    S.pages = JSON.parse(w.pages);
    await reattach();
    work.free = null; work.kept = '';
    begin();
    Object.assign(work, {id, kept: w.pages, done: w.done, free, has: new Set([...w.docs, ...w.pics])});
    if (!w.done) savedState = '';
    showKept();
  } catch (e) {
    work.free?.(); work.free = null;
    if (e !== stopped) console.warn(e);
    if (e !== stopped) toast(`That work could not be opened: ${e.message}`);
    showRecent();
  }
  document.body.classList.remove('busy');
}
async function reattach() {    // load the fonts that restored text uses, and check that each edit still belongs to its line
  for (const p of S.pages) {
    if (p.src < 0 || !p.objs.length) continue;
    const lines = await linesFor(p);
    for (const o of p.objs) if (o.line != null && lines[o.line]?.text !== o.old) {   // the lines are numbered differently now
      const c = o.cover.parts[0] || {x: o.x, y: o.y}, near = L => Math.hypot(L.x - c.x, L.y - c.y - L.size);
      const n = lines.map((L, n) => [near(L), n]).filter(([d, n]) => lines[n].text === o.old && d < lines[n].size * 2).sort((a, b) => a[0] - b[0])[0]?.[1];
      o.line = n ?? null;
      o.after = [];
      delete p.moved;
    }
  }
  await loadScripts(S.pages.flatMap(p => p.objs.map(o => o.text || '')).join(''));
  const missing = () => S.pages.flatMap(p => p.objs).filter(o => o.t === 'text' && o.font.startsWith('pdf-') && !FONTS[o.font]);
  for (const d of docs) for (let n = 1; n <= d.pdf.numPages && missing().length; n++) await findLines(await d.pdf.getPage(n), d.lib);   // text pasted from another page
  for (const o of missing()) o.font = 'Times';
}

/* ---------- opening files ---------- */

async function readPdf(file, id = uid()) {
  const given = new Uint8Array(await file.arrayBuffer()), read = b => PDFDocument.load(b, {updateMetadata: false});   // find out now, not at download, if it can be written
  let lib, bytes = given, lock = null;
  try { lib = await read(bytes); } catch (e) {
    if (/encrypt/i.test(e.message)) { lock = await unlock(file.name, given); bytes = lock.bytes; lib = await read(bytes).catch(() => null); }
    if (!lib) throw Error(`${file.name} can't be read. It may be damaged or not a PDF.`);
  }
  // fontExtraProperties keeps each font's file and character map, so that edits can use the PDF's own fonts
  const pdf = await openPdf({data: bytes.slice(), fontExtraProperties: true});
  lib.key = id;
  return {id, name: file.name, bytes, given, pass: lock?.pass || '', held: !!lock?.held, pdf, lib, fields: await pdf.getFieldObjects().catch(() => null)};
}

async function pagesOf(pdf, src) {
  const out = [];
  for (let idx = 0; idx < pdf.numPages; idx++) {
    const vp = (await pdf.getPage(idx + 1)).getViewport({scale: 1});
    out.push({id: uid(), src, idx, rot: 0, w: vp.width, h: vp.height, objs: []});
  }
  return out;
}

async function openFiles(files, fresh) {
  document.body.classList.add('busy');
  try {
    for (const f of files) {
      const d = await readPdf(f);
      if (fresh) {
        const pages = await pagesOf(d.pdf, 0);   // then all at once: the old pages must not look themselves up in the new file
        docs = [d]; S.pages = pages;
        begin();
        fresh = false;
      } else {
        finish();
        docs.push(d);
        const added = await pagesOf(d.pdf, docs.length - 1);
        S.pages.push(...added);
        layout();
        commit();
        goTo(added[0].id);
        toast(`Added ${added.length} page${added.length > 1 ? 's' : ''} from ${f.name}`);
      }
    }
  } catch (e) {
    if (e !== stopped) { console.error(e); toast(e.message); }
  }
  document.body.classList.remove('busy');
}

async function openBlank() {
  const d = await PDFDocument.create();
  d.addPage([595.28, 841.89]);
  openFiles([new File([await d.save()], 'Untitled.pdf')], true);
}

function begin() {
  unask();
  $('start').hidden = true;
  $('app').hidden = false;
  V.clear(); T.clear(); movedPages.clear();
  pagesEl.replaceChildren(); thumbsEl.replaceChildren();
  hist = []; hi = -1; sel = null; editing = null;
  cur = S.pages[0].id;
  $('fname').textContent = docs[0].name;
  newWork();
  $('find').hidden = true;
  setTool('edit');
  fit();
  commit();
  savedState = hist[hi];
  view.scrollTop = 0;
}

/* ---------- drawing pages ---------- */

const turned = p => p.rot % 180 ? [p.h, p.w] : [p.w, p.h];
const place = (p, k) => ({0: '', 90: `translate(${p.h * k}px,0) rotate(90deg)`, 180: `translate(${p.w * k}px,${p.h * k}px) rotate(180deg)`,
  270: `translate(0,${p.w * k}px) rotate(270deg)`})[p.rot] + ` scale(${k})`;

function sizeSheet(p, sheet, k) {
  const [w, h] = turned(p), base = sheet.firstElementChild;
  sheet.style.width = w * k + 'px';
  sheet.style.height = Math.round(h * k) + 'px';
  base.style.cssText = `width:${p.w}px;height:${p.h}px;transform:${place(p, k)};--z:${k}`;
}
function newSheet() {
  const sheet = document.createElement('div');
  sheet.className = 'sheet';
  sheet.innerHTML = '<div class="base"><div class="ink"></div><div class="lines"></div><div class="fields"></div><div class="objs"></div><div class="hits"></div></div>';
  return sheet;
}

const near = new IntersectionObserver(es => es.forEach(e => {
  const v = V.get(e.target.dataset.id);
  if (!v) return;
  v.near = e.isIntersecting;
  if (v.near) paint(v); else { v.task?.cancel(); rest(v); }
}), {root: view, rootMargin: '900px'});
const nearT = new IntersectionObserver(es => es.forEach(e => {
  const v = T.get(e.target.dataset.id);
  if (v && e.isIntersecting && !v.scale) paint(v);
}), {root: thumbsEl, rootMargin: '400px'});

function rest(v) {             // free the memory of a page that is far away
  v.scale = 0;
  v.ink.replaceChildren();
  if (editing?.p.id !== v.id && !page(v.id)?.objs.some(o => o.id === sel)) v.canvas = null;
}
async function prepare(p) {    // get a page ready for changes, also when it is not on screen; returns what frees it again, if it is far away
  const v = V.get(p.id);
  if (p.src < 0) return null;
  while (!v.canvas || !v.lines || !v.pics || !v.rules) { if (v.scale) await new Promise(r => setTimeout(r, 25)); else await paint(v); }
  return v.near ? null : () => { if (!v.near) rest(v); };
}
async function paint(v) {
  const p = page(v.id);
  if (!p) return;
  const want = Math.min(v.k * Math.max(devicePixelRatio || 1, 1), Math.sqrt(16e6 / (p.w * p.h)));
  if (v.scale === want) return;
  v.scale = want;
  v.task?.cancel();
  if (p.src < 0) { v.lines = []; return; }
  const job = v.job = {}, late = () => v.scale !== want || v.gone || v.job !== job;
  const pg = await (comparing() ? docs[p.src].pdf.getPage(p.idx + 1) : sourceOf(p));
  if (late()) return;
  const vp = pg.getViewport({scale: want}), c = document.createElement('canvas');
  c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
  c.style.width = c.width / want + 'px'; c.style.height = c.height / want + 'px';   // one canvas pixel to one screen pixel
  if (!v.fields) { v.fields = docs[p.src].fields ? await fieldsOf(pg) : []; if (late()) return; if (v.fields.length) drawFields(page(p.id) || p); }
  const task = v.task = pg.render({canvasContext: c.getContext('2d'), viewport: vp, ...(v.fields.length && {annotationMode: pdfjsLib.AnnotationMode.ENABLE_FORMS})});   // the fields themselves are inputs
  try { await task.promise; } catch (e) {
    if (e.name !== 'RenderingCancelledException') { console.error(e); toast('A page could not be drawn'); }
    return;
  }
  if (late()) return;
  v.ink.replaceChildren(c);
  v.canvas = c;
  if (v.main && !v.lines) {
    v.read = p.ocr?.id;
    const lines = await linesFor(p);
    if (v.gone || v.job !== job) return;
    v.lines = lines;
    drawLines(p);
    const marks = await marksFor(p);
    if (v.gone || v.job !== job) return;
    ({rules: v.rules, pics: v.pics, art: v.art} = marks);
    if (v.pics.length) drawLines(p);
    scanBar(page(p.id) || p);
  }
}

function layout() {            // match the DOM to S.pages
  if (!page(cur)) cur = S.pages[0].id;
  for (const [map, host, obs] of [[V, pagesEl, near], [T, thumbsEl, nearT]]) {
    for (const [id, v] of map) if (!page(id)) { obs.unobserve(v.watch); v.root.remove(); map.delete(id); v.gone = true; }
    S.pages.forEach((p, n) => {
      let v = map.get(p.id);
      if (!v) {
        const sheet = newSheet(), main = map === V;
        let root = sheet;
        if (!main) {
          root = document.createElement('div');
          root.className = 'thumb';
          root.draggable = true;
          root.append(sheet);
          root.insertAdjacentHTML('beforeend', `<div class="num"></div><div class="acts">${
            [['up', 'Move up'], ['down', 'Move down'], ['turn', 'Rotate'], ['copy', 'Duplicate page'], ['bin', 'Delete page']]
              .map(([a, t]) => `<button data-act="${a}" title="${t}" aria-label="${t}">${icon(a)}</button>`).join('')}</div>`);
        }
        root.dataset.id = sheet.dataset.id = p.id;
        v = {id: p.id, main, root, sheet, watch: root, base: sheet.firstElementChild};
        [v.ink, v.linesEl, v.fieldsEl, v.objsEl, v.hitsEl] = v.base.children;
        map.set(p.id, v);
        host.append(root);
        obs.observe(root);
      }
      if (host.children[n] !== v.root) host.insertBefore(v.root, host.children[n]);
      v.k = v.main ? z : 116 / Math.max(...turned(p));
      sizeSheet(p, v.sheet, v.k);
      freshen(p, v);
      if (v.main && v.lines && v.read !== p.ocr?.id) reread(p);
      if (v.main) { drawObjs(p); drawFields(p); if (v.near) paint(v); } else { v.root.querySelector('.num').textContent = n + 1; drawThumb(p); }
    });
  }
  bar();
}

function drawThumb(p) {
  const v = T.get(p.id);
  if (!v) return;
  v.objsEl.replaceChildren(...covers(p), ...p.objs.map(o => objEl(o, false)));
  if (v.fields?.length) v.fieldsEl.replaceChildren(...v.fields.map(f => fieldEl(p, f, false)));
  v.root.classList.toggle('cur', p.id === cur);
}

/* ---------- the PDF's own fonts ---------- */

const FONTS = {};              // by key: {css, full, fam, b, i, label, base, enc, sp, spCode, widths, dw, wide, fixed, lib, obj}
const N = PDFName.of;
const nameOf = v => v instanceof PDFName ? v.decodeText().replace(/[,_]/g, '-') : '';

function charMap(data) {       // character -> glyph number, from the font file that pdf.js made
  const d = new DataView(data.buffer, data.byteOffset, data.byteLength), map = new Map();
  let at = 0;
  for (let i = 0; i < d.getUint16(4); i++) if (d.getUint32(12 + i * 16) === 0x636d6170) at = d.getUint32(20 + i * 16);   // 'cmap'
  if (!at) return map;
  for (let i = 0; i < d.getUint16(at + 2); i++) {
    const t = at + d.getUint32(at + 8 + i * 8), format = d.getUint16(t);
    if (format === 12) {
      for (let g = 0; g < d.getUint32(t + 12); g++) {
        const q = t + 16 + g * 12, from = d.getUint32(q), to = d.getUint32(q + 4), gid = d.getUint32(q + 8);
        for (let c = from; c <= to && c - from < 65536; c++) map.set(c, gid + c - from);
      }
    } else if (format === 4) {
      const n = d.getUint16(t + 6), end = t + 14, start = end + n + 2, delta = start + n, range = delta + n;
      for (let k = 0; k < n; k += 2) {
        const r = d.getUint16(range + k);
        for (let c = d.getUint16(start + k); c <= d.getUint16(end + k) && c < 0xffff; c++) {
          let gid = r ? d.getUint16(range + k + r + (c - d.getUint16(start + k)) * 2) : c;
          if (gid || !r) gid = (gid + d.getUint16(delta + k)) & 0xffff;
          if (gid) map.set(c, gid);
        }
      }
    }
  }
  return map;
}

function fontObject(lib, idx, f) {   // the font in the file that pdf.js calls f, or null if that is not certain
  const look = v => lib.context.lookup(v), found = new Map(), seen = new Set();
  const walk = (res, deep) => {
    res = look(res);
    if (!(res instanceof PDFDict) || seen.has(res) || deep > 5) return;
    seen.add(res);
    const fs = look(res.get(N('Font'))), xs = look(res.get(N('XObject')));
    if (fs instanceof PDFDict) for (const [, v] of fs.entries()) {
      const d = look(v);
      if (!(d instanceof PDFDict)) continue;
      const kid = look(look(d.get(N('DescendantFonts')))?.get?.(0)), desc = look((kid || d).get(N('FontDescriptor')));
      if (!!kid !== !!f.composite || ![nameOf(look(desc?.get(N('FontName')))), nameOf(look(d.get(N('BaseFont'))))].includes(f.name.replace(/[,_]/g, '-'))) continue;
      const ws = look(d.get(N('Widths'))), first = look(d.get(N('FirstChar')))?.asNumber?.() || 0;
      if (ws instanceof PDFArray && ws.asArray().some((w, i) => { const a = look(w)?.asNumber?.(), b = f.widths?.[first + i]; return a && b && Math.abs(a - b) > 1; })) continue;
      found.set(d, v);
    }
    if (xs instanceof PDFDict) for (const [, v] of xs.entries()) { const x = look(v); if (x instanceof PDFStream) walk(x.dict.get(N('Resources')), deep + 1); }
  };
  walk(lib.getPage(idx).node.getInheritableAttribute(N('Resources')), 0);
  return found.size === 1 ? [...found][0] : null;
}

const fontJobs = new Map();
function ownFont(pg, lib, idx, name, fam, b, i) {   // make a font of the PDF usable for edits; gives its key, or ''
  if (!fontJobs.has(name)) fontJobs.set(name, loadOwn(pg, lib, idx, name, fam, b, i));   // pages are read at the same time: they share the job
  return fontJobs.get(name);
}
async function loadOwn(pg, lib, idx, name, fam, b, i) {
  try {
    const f = pg.commonObjs.get(name);
    if (!f?.toUnicode || !f.toFontChar || f.isType3Font || f.vertical) return '';
    const hit = fontObject(lib, idx, f);
    if (!hit) return '';
    const [dict, obj] = hit, key = `pdf-${lib.key}-${obj instanceof PDFRef ? obj.objectNumber : f.name.replace(/\W/g, '')}`;   // pdf.js's own names change every time
    if (FONTS[key]) return FONTS[key].obj === obj ? key : '';
    if (f.composite && (nameOf(lib.context.lookup(dict.get(N('Encoding')))) !== 'Identity-H' || !f.data)) return '';
    const glyphs = f.data && charMap(f.data), enc = new Map(), tu = f.toUnicode._map;
    let spCode = null;
    const add = (code, u) => {
      if (typeof u === 'number') u = String.fromCodePoint(u);
      if (typeof u !== 'string' || [...u].length !== 1 || (!f.composite && code > 255)) return;
      if (u === ' ') { spCode ??= code; return; }
      if (/[\s\p{Co}\p{Cc}]/u.test(u) || scriptOf(u) || enc.has(u) || (glyphs && !glyphs.get(f.toFontChar[code]))) return;
      enc.set(u, code);
    };
    if (tu) for (const code of Object.keys(tu)) add(+code, tu[code]);
    else for (let c = f.toUnicode.firstChar; c <= f.toUnicode.lastChar; c++) add(c, c);
    if (!enc.size) return '';
    let css = f.systemFontInfo?.css || `"${f.loadedName}",${f.fallbackName}`, full = false;
    if (f.data) {
      const as = {weight: b ? 'bold' : 'normal', style: i ? 'italic' : 'normal'}, ps = f.name.replace(/^[A-Z]{6}\+/, '');
      const face = new FontFace(key, f.data, {...as, ascentOverride: '93%', descentOverride: '27%', lineGapOverride: '0%', unicodeRange: 'U+0-8FF,U+E00-20B8,U+20BA-10FFFF'});   // without the letters of script.js: they need shaping
      await face.load();
      document.fonts.add(face);
      css = `"${key}",${CSSFONT[fam]}`;
      // a PDF mostly holds only the letters it uses: take others from the same font on this computer, unless a built-in font looks the same
      if (/["\\]/.test(ps) || (/times|nimbus(rom|san|mon)|arial|helvetica|liberation|courier/i.test(ps) && !/narrow|condensed|black|rounded/i.test(ps))) full = false;
      else try {
        document.fonts.add(await new FontFace(key + '-full', `local("${ps}")`, as).load());
        full = true;
        css = `"${key}",${SCRIPTCSS},"${key}-full",${CSSFONT[fam]}`;
      } catch { /* not installed */ }
    }
    const plain = f.name.replace(/^[A-Z]{6}\+/, ''), base = plain.replace(/[-,_ ]?(bold|italic|oblique|regular|roman|medi(um)?|regu|ital|mt|ps)+/gi, '').toLowerCase();
    const w = f.widths?.[spCode];
    FONTS[key] = {css, full, fam, b, i, base, enc, spCode, sp: w > 0 ? w / 1000 : null, widths: f.widths || {}, dw: f.defaultWidth || 0, wide: f.composite, fixed: !!f.data, lib, obj,
      label: plain.replace(/(PS)?MT$/, '').replace(/[-_]/g, ' ')};
    return key;
  } catch (e) { console.warn('Font kept as a look-alike:', name, e); return ''; }
}

/* ---------- existing text ---------- */

const linesFor = async p => p.src < 0 ? [] : withRead(p, await findLines(await sourceOf(p), docs[p.src].lib, p.idx));   // with what was read from a scan
const marksFor = async p => { const m = await marksOf(await sourceOf(p)); return p.ocr ? {...m, rules: [...m.rules, ...p.ocr.rules]} : m; };
const lineCache = new Map();
function thickParts(L, list) {  // letters whose outline is drawn too look bold. A line in which only some are is divided there
  const runs = [];
  for (const q of list.sort((a, b) => a.x - b.x)) { const r = runs.at(-1); if (r && !r.fat === !q.fat) { r.n += q.n; r.end = q.end; } else runs.push({...q}); }
  const spots = [...L.text.matchAll(/\S/gu)].map(m => m.index);
  if (runs.length === 1 || spots.length !== runs.reduce((n, r) => n + r.n, 0)) { const thick = list.filter(q => q.fat); return [{...L, fat: thick.length * 2 > list.length ? thick[0].fat : 0}]; }
  let n = 0;
  return runs.map((r, i) => {
    const from = spots[n], [dx, dy] = rot(r.x, 0, L.r); n += r.n;
    return {...L, text: L.text.slice(i ? from : 0, spots[n] ?? L.text.length).trimEnd(), x: i ? L.x + dx : L.x, y: i ? L.y + dy : L.y, w: i < runs.length - 1 ? r.end - (i ? r.x : 0) : L.w - r.x, fat: r.fat};
  });
}
async function findLines(pg, lib, idx = pg.pageNumber - 1) {   // idx: where this page is in lib
  if (lineCache.has(pg)) return lineCache.get(pg);
  const vp = pg.getViewport({scale: 1}), tc = await pg.getTextContent(), out = [];
  const names = [...new Set(tc.items.map(it => it.fontName).filter(Boolean))], ready = n => { try { return !!pg.commonObjs.get(n); } catch { return false; } };
  if (!names.every(ready)) {   // the page has not been drawn yet
    await marksOf(pg);
    await Promise.race([Promise.all(names.map(n => new Promise(r => pg.commonObjs.get(n, r)))), new Promise(r => setTimeout(r, 5000))]);
  }
  const fonts = {};
  const fontOf = name => fonts[name] ||= (() => {
    let real = '', f = {};
    try { f = pg.commonObjs.get(name); real = f.name || ''; } catch { /* not loaded: go by the fallback family */ }
    const like = tc.styles[name]?.fontFamily || '';
    return {
      font: like === 'monospace' || f.isMonospace || /courier|mono|consol|typewriter|^\w*\+?CMTT/i.test(real) ? 'Courier'
        : (like === 'serif' || f.isSerifFont || /times|nimbusrom|roman|serif|georgia|garamond|cambria|minion|palatino|bookman|schoolbook|caslon|baskerville|charter|^\w*\+?(CM|LM)/i.test(real)) && !/sans/i.test(real) ? 'Times' : 'Helvetica',
      b: !!(f.bold || f.black) || /bold|black|heavy|demi|medi(?!um)|^\w*\+?CMB/i.test(real), i: !!f.italic || /ital|obli/i.test(real)
    };
  })();
  let L = null;
  for (const it of tc.items) {
    if (!it.str || !it.str.trim()) continue;
    const m = pdfjsLib.Util.transform(vp.transform, it.transform);
    const size = Math.hypot(m[2], m[3]), r = Math.atan2(m[1], m[0]) * 180 / Math.PI;
    if (size < 1) continue;
    if (L && L.fontName === it.fontName && Math.abs(L.r - r) < .5 && Math.abs(L.size - size) < .5) {
      const [dx, dy] = rot(m[4] - L.x, m[5] - L.y, -r), gap = dx - L.w;
      if (Math.abs(dy) < size * .25 && gap > -size * .3 && gap < size * .9) {
        L.text += (gap > size * .12 && !/\s$/.test(L.text) && !/^\s/.test(it.str) ? ' ' : '') + it.str;
        L.w = dx + it.width;
        continue;
      }
    }
    L = {x: m[4], y: m[5], r, size, w: it.width, text: it.str, fontName: it.fontName, ...fontOf(it.fontName)};
    out.push(L);
  }
  for (let n = out.length - 1; n > 0; n--) {   // the same line twice, a hair apart: that is how some programs make bold letters
    const M = out[n], K = out.slice(0, n).find(q => q.text === M.text && q.fontName === M.fontName && Math.abs(q.size - M.size) < .1 && Math.abs(q.r - M.r) < .5 && Math.hypot(q.x - M.x, q.y - M.y) < q.size * .08);
    if (K) { K.fat = Math.max(K.fat || 0, M.fat || 0, Math.hypot(K.x - M.x, K.y - M.y) / K.size); out.splice(n, 1); }
  }
  await loadScripts(out.map(L => L.text).join(''));
  const ol = await pg.getOperatorList(), hidden = [], letters = new Map();
  if (ol.fnArray.some((f, i) => f === pdfjsLib.OPS.setTextRenderingMode && [2, 3, 6].includes(ol.argsArray[i][0]))) lettersOf(ol, vp.transform, name => { try { return pg.commonObjs.get(name); } catch { return null; } }, (font, at, mid, unseen, text, fat) => {
    const place = (L, q) => rot(q[0] - L.x, q[1] - L.y, -L.r), L = out.find(L => { const [x, y] = place(L, at); return font === L.fontName && Math.abs(y) < L.size * .2 && x > -L.size * .1 && x < L.w; });
    if (!L) return false;
    if (unseen) { if (!hidden.includes(L)) hidden.push(L); }
    else if (text.trim()) { const x = place(L, at)[0]; (letters.get(L) || letters.set(L, []).get(L)).push({x, end: 2 * place(L, mid)[0] - x, n: [...text.normalize('NFKC').replace(/\s/g, '')].length, fat: fat / L.size}); }
    return false;
  });
  for (const [L, list] of letters) if (list.some(q => q.fat)) out.splice(out.indexOf(L), 1, ...thickParts(L, list));
  if (hidden.length) { const {font, k} = fitFont(hidden); for (const L of hidden) { L.font = font; L.size *= clamp(k, .7, 1.4); L.veiled = true; } }   // invisible text over a scan: its font says nothing, and often has no visible letters
  for (const L of out) L.own = hidden.includes(L) ? '' : await ownFont(pg, lib, idx, L.fontName, L.font, L.b, L.i);
  lineCache.set(pg, out);
  return out;
}

const UP = .93, LOW = .31;     // how far a line's box reaches above and below its baseline, in font sizes
function lineBox(L) {
  const [ax, ay] = rot(-L.size * .04, -L.size * UP, L.r);
  return {x: L.x + ax, y: L.y + ay, r: L.r, w: L.w + L.size * .08, h: L.size * (UP + LOW)};
}
function drawLines(p) {
  const v = V.get(p.id);
  if (!v?.lines) return;
  const used = new Set(p.objs.map(o => o.line)), moved = new Set(p.objs.map(o => o.pic));
  const photos = (v.pics || []).map((b, n) => {
    if (moved.has(n)) return '';
    const d = document.createElement('div');
    d.className = 'pic';
    d.dataset.n = n;
    d.title = 'Photo: click to change it, or drag to move it';
    d.style.cssText = `width:${b.w}px;height:${b.h}px;transform:translate(${b.x}px,${b.y}px) rotate(${b.r}deg)`;
    return d;
  }).filter(Boolean);
  v.linesEl.replaceChildren(...photos, ...v.lines.map((L, n) => {
    if (used.has(n) || L.parked) return '';
    const d = document.createElement('div'), b = lineBox(L);
    d.className = 'line';
    d.dataset.n = n;
    d.style.cssText = `left:${b.x}px;top:${b.y}px;width:${b.w}px;height:${b.h}px;transform:rotate(${b.r}deg)`;
    return d;
  }).filter(Boolean));
}

function sample(v, p, b) {     // background and text colour of a box, read from the drawn page
  const c = v.canvas, k = c.width / p.w;
  const at = [[0, 0], [b.w, 0], [0, b.h], [b.w, b.h]].map(([x, y]) => { const q = rot(x, y, b.r); return [(b.x + q[0]) * k, (b.y + q[1]) * k]; });
  const x0 = clamp(Math.floor(Math.min(...at.map(q => q[0]))) - 1, 0, c.width - 1), y0 = clamp(Math.floor(Math.min(...at.map(q => q[1]))) - 1, 0, c.height - 1);
  const w = clamp(Math.ceil(Math.max(...at.map(q => q[0]))) + 1 - x0, 1, c.width - x0), h = clamp(Math.ceil(Math.max(...at.map(q => q[1]))) + 1 - y0, 1, c.height - y0);
  const d = c.getContext('2d').getImageData(x0, y0, w, h).data;
  const most = list => {
    const n = new Map();
    let best = list[0], top = 0;
    for (const i of list) { const key = d[i] << 16 | d[i + 1] << 8 | d[i + 2], c = (n.get(key) || 0) + 1; n.set(key, c); if (c > top) { top = c; best = i; } }
    return [d[best], d[best + 1], d[best + 2]];
  };
  const all = Array.from({length: w * h}, (_, i) => i * 4), bg = most(all), far = i => Math.abs(d[i] - bg[0]) + Math.abs(d[i + 1] - bg[1]) + Math.abs(d[i + 2] - bg[2]);   // of the whole box: its edge can lie on the lines of a table
  let max = 0;
  for (const i of all) max = Math.max(max, far(i));
  const ink = max < 30 ? [17, 17, 17] : most(all.filter(i => far(i) >= max * .85));
  return [hex(...bg), hex(...ink)];
}

/* ---------- hiding the original text without touching what is next to it ---------- */

const markCache = new Map();
function marksOf(pg) {         // {rules, pics} of a page; see findMarks
  if (!markCache.has(pg)) markCache.set(pg, findMarks(pg).catch(e => { console.warn(e); return {rules: [], pics: [], art: true, shapes: [{box: [-1e5, -1e5, 1e5, 1e5]}]}; }));
  return markCache.get(pg);
}
function shapeOf(segs) {       // a path as the browser draws it, and all its points
  const O = pdfjsLib.OPS, d = new Path2D(), pts = [];
  let at = [0, 0];
  for (const [ops, c] of segs) {
    let i = 0;
    const next = () => { at = [c[i], c[i + 1]]; i += 2; pts.push(at); return at; };
    for (const op of ops) {
      if (op === O.rectangle) { const [x, y, w, h] = c.slice(i, i += 4); d.rect(x, y, w, h); pts.push([x, y], [x + w, y + h]); at = [x, y]; }
      else if (op === O.moveTo) d.moveTo(...next());
      else if (op === O.lineTo) d.lineTo(...next());
      else if (op === O.closePath) d.closePath();
      else if (op === O.curveTo) d.bezierCurveTo(...next(), ...next(), ...next());
      else if (op === O.curveTo2) d.bezierCurveTo(...at, ...next(), ...next());
      else if (op === O.curveTo3) { const q = next(), e = next(); d.bezierCurveTo(...q, ...e, ...e); }
    }
  }
  return {d, pts};
}
const extent = ps => { const xs = ps.map(q => q[0]), ys = ps.map(q => q[1]); return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]; };
const through = (m, [x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

/* Reads a page's drawing steps. rules: ruled lines, borders and underlines as thin boxes [x0,y0,x1,y1];
   pics: photos, with where they are, the matrix that puts them there and what they are clipped to. All in the base frame. */
async function findMarks(pg) {
  const O = pdfjsLib.OPS, mul = pdfjsLib.Util.transform, view1 = pg.getViewport({scale: 1}), start = view1.transform, rules = [], pics = [], layers = [], shapes = [], stack = [];
  const {fnArray, argsArray} = await pg.getOperatorList();
  let g = {m: start, lw: 1, alpha: 1, mask: false, clips: []}, path = [], segs = [], clip = '', dots = 0;   // dots: how many pixels a big picture has per point
  const push = () => { stack.push(g); g = {...g}; }, pop = () => { if (stack.length) g = stack.pop(); };
  const at = q => through(g.m, q);
  const straight = l => !l.curved && l.every((q, i) => { if (!i) return true; const a = at(l[i - 1]), b = at(q); return Math.min(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1])) < .3; });
  const shape = l => { if (l.length > 1) shapes.push({box: extent(l.map(at)), rect: straight(l) && l.length < 7}); };   // drawings; for what is hidden under a white-out, see erase.js
  const fill = () => { path.forEach(shape); for (const l of path) if (!l.curved && l.length > 1) { const b = extent(l.map(at)), w = b[2] - b[0], h = b[3] - b[1]; if (Math.min(w, h) <= 3 && Math.max(w, h) > 3 * Math.min(w, h)) rules.push(b); } };
  const stroke = () => {
    const half = Math.max(.5, g.lw * Math.sqrt(Math.abs(g.m[0] * g.m[3] - g.m[1] * g.m[2]))) / 2;
    for (const l of path) if (!straight(l) || half > 3) shape(l);
    if (half > 3) return;
    for (const l of path) if (!l.curved) for (let i = 1; i < l.length; i++) {
      const a = at(l[i - 1]), b = at(l[i]), dx = Math.abs(a[0] - b[0]), dy = Math.abs(a[1] - b[1]);
      if (Math.min(dx, dy) < .3 && Math.max(dx, dy) > 2) { const e = extent([a, b]), [px, py] = dx > dy ? [0, half] : [half, 0]; rules.push([e[0] - px, e[1] - py, e[2] + px, e[3] + py]); }
    }
  };
  const done = () => {
    if (clip) { const {d, pts} = shapeOf(segs); if (pts.length) g.clips = [...g.clips, {d, pts, m: g.m, rule: clip}]; }
    path = []; segs = []; clip = '';
  };
  const photo = (what, W, H) => {
    if (W && H) layers.push({...what, W, H, m: g.m, box: extent([[0, 0], [1, 0], [0, 1], [1, 1]].map(at))});
    if (what.mask) return;
    const m = g.m, x = Math.hypot(m[0], m[1]), y = Math.hypot(m[2], m[3]), flipped = m[0] * m[3] - m[1] * m[2] > 0;
    if (g.mask || !W || !H || x < 6 || y < 6 || pics.length > 300) return;
    let r = Math.atan2(m[1], m[0]) * 180 / Math.PI;
    if (flipped && m[0] < 0) r += 180;
    r = Math.abs(r - Math.round(r)) < .01 ? (Math.round(r) + 360) % 360 : r;
    const local = q => rot(...q, -r), b = extent([[0, 0], [1, 0], [0, 1], [1, 1]].map(q => local(at(q))));
    for (const c of g.clips) { const e = extent(c.pts), k = extent([[e[0], e[1]], [e[2], e[1]], [e[0], e[3]], [e[2], e[3]]].map(q => local(through(c.m, q)))); b[0] = Math.max(b[0], k[0]); b[1] = Math.max(b[1], k[1]); b[2] = Math.min(b[2], k[2]); b[3] = Math.min(b[3], k[3]); }
    const w = b[2] - b[0], h = b[3] - b[1], [ax, ay] = rot(b[0], b[1], r);
    if (w * h > .3 * view1.width * view1.height) dots = Math.max(dots, W / x, H / y);
    if (w < 6 || h < 6 || w * h > .85 * view1.width * view1.height) return;   // specks, and scans of the whole page
    pics.push({...what, W, H, m, clips: g.clips, alpha: g.alpha, r, x: ax, y: ay, w, h, dense: Math.max(W / x, H / y)});
  };
  for (let n = 0; n < fnArray.length; n++) {
    const a = argsArray[n];
    switch (fnArray[n]) {
      case O.save: push(); break;
      case O.restore: case O.paintFormXObjectEnd: case O.endAnnotation: pop(); break;
      case O.transform: g.m = mul(g.m, a); break;
      case O.setLineWidth: g.lw = a[0]; break;
      case O.setGState: for (const [k, v] of a[0]) { if (k === 'LW') g.lw = v; if (k === 'ca') g.alpha = v; if (k === 'SMask') g.mask = !!v; } break;
      case O.paintFormXObjectBegin: {
        push();
        if (a[0]) g.m = mul(g.m, a[0]);
        if (a[1]) { const [x0, y0, x1, y1] = a[1], d = new Path2D(); d.rect(x0, y0, x1 - x0, y1 - y0); g.clips = [...g.clips, {d, pts: [[x0, y0], [x1, y1]], m: g.m, rule: 'nonzero'}]; }
        break;
      }
      case O.beginAnnotation: push(); g.m = mul(mul(start, a[2]), a[3]); break;
      case O.constructPath: {
        const c = a[1];
        let i = 0, l = null;
        segs.push(a);
        const next = q => { if (!l) path.push(l = []); l.push(q); };
        for (const op of a[0]) {
          if (op === O.rectangle) { const [x, y, w, h] = c.slice(i, i += 4); path.push([[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]]); l = null; }
          else if (op === O.moveTo) { path.push(l = [[c[i], c[i + 1]]]); i += 2; }
          else if (op === O.lineTo) { next([c[i], c[i + 1]]); i += 2; }
          else if (op === O.closePath) { if (l) l.push(l[0]); }
          else { i += op === O.curveTo ? 6 : 4; next([c[i - 2], c[i - 1]]); l.curved = true; }
        }
        break;
      }
      case O.clip: clip = 'nonzero'; break;
      case O.eoClip: clip = 'evenodd'; break;
      case O.fill: case O.eoFill: fill(); done(); break;
      case O.stroke: case O.closeStroke: stroke(); done(); break;
      case O.fillStroke: case O.eoFillStroke: case O.closeFillStroke: case O.closeEOFillStroke: fill(); stroke(); done(); break;
      case O.endPath: done(); break;
      case O.paintImageXObject: photo({id: a[0], nth: n}, a[1], a[2]); break;
      case O.paintInlineImageXObject: photo({data: a[0]}, a[0].width, a[0].height); break;
      case O.paintImageMaskXObject: photo({...(typeof a[0].data === 'string' ? {id: a[0].data, nth: n} : {data: a[0]}), mask: true}, a[0].width, a[0].height); break;
    }
  }
  const art = fnArray.some(f => [O.fill, O.eoFill, O.stroke, O.closeStroke, O.fillStroke, O.eoFillStroke, O.closeFillStroke, O.closeEOFillStroke, O.shadingFill].includes(f) || /^paint.*Image/.test(Object.keys(O).find(k => O[k] === f)));
  return {rules, pics, art, dots, layers, shapes};
}

/* ---------- photos that are already in the PDF ---------- */

async function photoSource(pg, pic) {
  if (!pic.data && !pic.id.startsWith('g_') && !pg.objs.has(pic.id)) {   // pdf.js drops big pictures some seconds after drawing them; read again, they have other names
    const a = (await pg.getOperatorList()).argsArray[pic.nth][0];
    pic.id = typeof a === 'string' ? a : a.data;
  }
  const d = pic.data || await new Promise((ok, no) => { setTimeout(() => no(Error('The picture did not load')), 8000); (pic.id.startsWith('g_') ? pg.commonObjs : pg.objs).get(pic.id, ok); });
  if (d.bitmap || !d.data) return d.bitmap || d;
  const c = document.createElement('canvas'), n = d.width * d.height;
  c.width = d.width; c.height = d.height;
  const im = new ImageData(d.width, d.height), o = im.data, i = d.data;
  if (d.kind === 3) o.set(i.subarray(0, n * 4));
  else if (d.kind === 2) for (let q = 0; q < n; q++) { o[q * 4] = i[q * 3]; o[q * 4 + 1] = i[q * 3 + 1]; o[q * 4 + 2] = i[q * 3 + 2]; o[q * 4 + 3] = 255; }
  else { const row = (d.width + 7) >> 3; for (let q = 0; q < n; q++) { const x = q % d.width, y = (q - x) / d.width; o[q * 4] = o[q * 4 + 1] = o[q * 4 + 2] = i[y * row + (x >> 3)] >> (7 - (x & 7)) & 1 ? 255 : 0; o[q * 4 + 3] = 255; } }
  c.getContext('2d').putImageData(im, 0, 0);
  return c;
}
async function photoCanvas(pg, pic) {   // the photo as the page shows it, cropped and turned, in its own full resolution
  const mul = pdfjsLib.Util.transform, src = await photoSource(pg, pic), k = Math.min(Math.max(1, pic.dense), 4000 / Math.max(pic.w, pic.h));
  const c = document.createElement('canvas'), x = c.getContext('2d');
  c.width = Math.max(1, Math.round(pic.w * k)); c.height = Math.max(1, Math.round(pic.h * k));
  const a = pic.r * Math.PI / 180, kx = c.width / pic.w, ky = c.height / pic.h, B = [Math.cos(a) * kx, -Math.sin(a) * ky, Math.sin(a) * kx, Math.cos(a) * ky, 0, 0];
  [B[4], B[5]] = through(B, [-pic.x, -pic.y]);
  for (const q of pic.clips) { x.setTransform(...mul(B, q.m)); x.clip(q.d, q.rule); }
  x.setTransform(...mul(mul(B, pic.m), [1 / pic.W, 0, 0, -1 / pic.H, 0, 1]));
  x.globalAlpha = pic.alpha; x.imageSmoothingQuality = 'high';
  x.drawImage(src, 0, 0, pic.W, pic.H);
  return c;
}
function paperAt(v, p, b) {    // the colour of the paper around a box: in a scan no two dots are the same, so it is the middle of the commonest ones
  if (!v?.canvas) return '#ffffff';
  const C = v.canvas, k = C.width / p.w, e = extent([[0, 0], [b.w, 0], [0, b.h], [b.w, b.h]].map(q => { const [x, y] = rot(...q, b.r); return [(b.x + x) * k, (b.y + y) * k]; })), m = Math.max(3, Math.round(2.5 * k));
  const x0 = clamp(Math.floor(e[0]) - m, 0, C.width - 1), y0 = clamp(Math.floor(e[1]) - m, 0, C.height - 1), x1 = clamp(Math.ceil(e[2]) + m, x0 + 1, C.width), y1 = clamp(Math.ceil(e[3]) + m, y0 + 1, C.height), dots = [], same = new Map(), bright = new Uint32Array(258);
  for (const q of [[x0, y0, x1 - x0, m], [x0, y1 - m, x1 - x0, m], [x0, y0, m, y1 - y0], [x1 - m, y0, m, y1 - y0]]) {
    const d = C.getContext('2d').getImageData(...q).data;
    for (let i = 0; i < d.length; i += 4) { if (!d[i + 3]) continue; const c = d[i] << 16 | d[i + 1] << 8 | d[i + 2], l = Math.round((d[i] * 3 + d[i + 1] * 6 + d[i + 2]) / 10); dots.push([d[i], d[i + 1], d[i + 2], l]); same.set(c, (same.get(c) || 0) + 1); bright[l]++; }
  }
  if (!dots.length) return '#ffffff';
  const [top, n] = [...same].reduce((a, q) => q[1] > a[1] ? q : a);
  if (n > dots.length * .4) return '#' + top.toString(16).padStart(6, '0');   // not a scan
  let best = 0, most = -1;
  for (let l = 0, sum = 0; l < 256; l++) { sum += bright[l] - (l > 12 ? bright[l - 13] : 0); if (sum > most) { most = sum; best = l - 6; } }
  const near = dots.filter(q => Math.abs(q[3] - best) < 9);
  return hex(...[0, 1, 2].map(i => Math.round(near.reduce((a, q) => a + q[i], 0) / near.length)));
}
function around(v, p, b) {     // the commonest colour just outside a box
  const k = v.canvas.width / p.w, C = v.canvas, e = extent([[0, 0], [b.w, 0], [0, b.h], [b.w, b.h]].map(q => { const [x, y] = rot(...q, b.r); return [(b.x + x) * k, (b.y + y) * k]; }));
  const x0 = clamp(Math.floor(e[0]) - 3, 0, C.width - 1), y0 = clamp(Math.floor(e[1]) - 3, 0, C.height - 1), x1 = clamp(Math.ceil(e[2]) + 3, x0 + 1, C.width), y1 = clamp(Math.ceil(e[3]) + 3, y0 + 1, C.height), n = new Map();
  for (const q of [[x0, y0, x1 - x0, 1], [x0, y1 - 1, x1 - x0, 1], [x0, y0, 1, y1 - y0], [x1 - 1, y0, 1, y1 - y0]]) {
    const d = C.getContext('2d').getImageData(...q).data;
    for (let i = 0; i < d.length; i += 4) { const c = hex(d[i], d[i + 1], d[i + 2]); n.set(c, (n.get(c) || 0) + 1); }
  }
  return [...n].sort((a, b) => b[1] - a[1])[0][0];
}
function textOver(v, p, pic, c) {   // lines of text that the page shows on top of a photo
  const k = v.canvas.width / p.w, s = document.createElement('canvas'), x = s.getContext('2d', {willReadFrequently: true});
  s.width = Math.max(1, Math.round(pic.w * k)); s.height = Math.max(1, Math.round(pic.h * k));
  x.drawImage(c, 0, 0, s.width, s.height);
  const own = x.getImageData(0, 0, s.width, s.height).data, out = [];
  v.lines.forEach((L, n) => {
    const to = (a, b) => { const [dx, dy] = rot(a, b, L.r), X = L.x + dx, Y = L.y + dy; return [X, Y, ...rot(X - pic.x, Y - pic.y, -pic.r)]; };
    const [, , mx, my] = to(L.w / 2, -L.size * .3);
    if (mx < 0 || my < 0 || mx > pic.w || my > pic.h) return;
    const e = extent([[0, -L.size * .7], [L.w, -L.size * .7], [0, 0], [L.w, 0]].map(q => to(...q).slice(0, 2).map(t => t * k))), x0 = Math.max(0, Math.floor(e[0])), y0 = Math.max(0, Math.floor(e[1])), w = Math.max(1, Math.ceil(e[2]) - x0 + 1), h = Math.max(1, Math.ceil(e[3]) - y0 + 1);
    const d = v.canvas.getContext('2d').getImageData(x0, y0, w, h).data;
    let all = 0, other = 0;
    for (let b = -L.size * .6; b < 0; b += L.size * .06) for (let a = 0; a < L.w; a += L.size * .06) {
      const [X, Y, u, t] = to(a, b), i = (Math.floor(Y * k - y0) * w + Math.floor(X * k - x0)) * 4, j = (clamp(Math.floor(t * k), 0, s.height - 1) * s.width + clamp(Math.floor(u * k), 0, s.width - 1)) * 4;
      all++;
      if (Math.abs(d[i] - own[j]) + Math.abs(d[i + 1] - own[j + 1]) + Math.abs(d[i + 2] - own[j + 2]) > 120) other++;
    }
    if (other > all * .06) out.push(n);
  });
  return out;
}

async function editPic(p, n, dx = 0, dy = 0) {   // turn a photo of the PDF into an object, and move it if it was dragged
  const v = V.get(p.id), pic = v.pics?.[n];
  if (!pic || !v.canvas) return;
  document.body.classList.add('busy');
  try {
    const pg = await sourceOf(p);
    if (!pic.key) {
      const c = await photoCanvas(pg, pic), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let solid = true;
      for (let i = 3; i < d.length && solid; i += 4) solid = d[i] === 255;
      pic.over = textOver(v, p, pic, c);
      pic.color = around(v, p, pic);
      pic.key = await assetFrom(c, solid && c.width * c.height > 3e5);
      await new Promise(r => { const i = new Image(); i.onload = i.onerror = r; i.src = assets[pic.key].url; });   // no flicker when it takes over
    }
    v.rules = (await marksFor(p)).rules;
    if (page(p.id) !== p || p.objs.some(o => o.pic === n)) return;
    finish();
    const {x, y, w, h, r} = pic, o = {id: uid(), t: 'img', pic: n, key: pic.key, x, y, w, h, r, cover: {r, color: pic.color, parts: [{x, y, w, h}]}};
    const [ex, ey] = rot(-.4, -.4, r);
    o.cover.parts[0] = {x: x + ex, y: y + ey, w: w + .8, h: h + .8};
    o.was = look(o);
    p.objs.push(o);
    for (const l of pic.over) if (!p.objs.some(q => q.line === l)) p.objs.push({...textFor(p, l), on: o.id});   // keep captions on top
    sel = o.id;
    if (dx || dy) {
      takeCaption(p, o);
      const list = captions(p, o), a = {...o};
      o.x += dx; o.y += dy;
      carry(list, a, o);
      commit();
    }
    drawObjs(p);
    props();
  } catch (e) { console.error(e); toast("That picture can't be edited"); } finally { document.body.classList.remove('busy'); }
}
async function swapPic(file) { // put another picture in the place of the selected one
  const [p, o] = selected();
  if (o?.t !== 'img') return;
  try {
    const key = await addAsset(file), a = assets[key], k = Math.min(o.w / a.w, o.h / a.h), w = a.w * k, h = a.h * k, [dx, dy] = rot((o.w - w) / 2, (o.h - h) / 2, o.r);
    Object.assign(o, {key, w, h, x: o.x + dx, y: o.y + dy});
    delete o.whole;
    drawObjs(p); commit(); props();
  } catch (e) { console.error(e); toast(`${file.name || 'That picture'} can't be opened as a picture`); }
}
function turnPic() {
  const [p, o] = selected(), a = rot(o.w / 2, o.h / 2, o.r), b = rot(o.w / 2, o.h / 2, o.r + 90);
  takeCaption(p, o);
  const list = captions(p, o), old = {...o};
  Object.assign(o, {x: o.x + a[0] - b[0], y: o.y + a[1] - b[1], r: (o.r + 90) % 360});
  carry(list, old, o);
  drawObjs(p); commit();
}

/* Cropping. While it goes on, crop holds the uncropped picture (its size on the page is W x H) and the part to keep (x, y, w, h in it).
   The object keeps o.whole = {key and the part shown, as fractions}, so that a crop can be widened again; the PDF gets only the part shown. */
let crop = null;
async function startCrop() {
  const [, o] = selected();
  if (o?.t !== 'img') return;
  const f = o.whole || {key: o.key, x: 0, y: 0, w: 1, h: 1}, im = new Image();
  im.src = assets[f.key].url;
  await im.decode();
  const [p, now] = selected(), W = o.w / f.w, H = o.h / f.h;
  if (now !== o) return;
  crop = {id: o.id, key: f.key, im, W, H, x: f.x * W, y: f.y * H, w: o.w, h: o.h};
  crop.x0 = crop.x; crop.y0 = crop.y;
  drawObjs(p); props();
}
function endCrop(keep) {
  if (!crop) return;
  const c = crop, p = S.pages.find(p => p.objs.some(o => o.id === c.id)), o = p?.objs.find(o => o.id === c.id);
  crop = null;
  if (!o) return;
  if (keep && (Math.abs(c.x - c.x0) + Math.abs(c.y - c.y0) + Math.abs(c.w - o.w) + Math.abs(c.h - o.h) > .1)) {
    const {im} = c, kx = im.naturalWidth / c.W, ky = im.naturalHeight / c.H, all = c.w > c.W - .1 && c.h > c.H - .1, [dx, dy] = rot(c.x - c.x0, c.y - c.y0, o.r);
    if (all) { o.key = c.key; delete o.whole; }
    else {
      const k = document.createElement('canvas'), jpg = assets[c.key].jpg;
      k.width = Math.max(1, Math.round(c.w * kx)); k.height = Math.max(1, Math.round(c.h * ky));
      k.getContext('2d').drawImage(im, -c.x * kx, -c.y * ky);
      const url = k.toDataURL(jpg ? 'image/jpeg' : 'image/png', .92), bytes = Uint8Array.from(atob(url.split(',')[1]), q => q.charCodeAt(0));
      o.key = uid();
      assets[o.key] = {url: URL.createObjectURL(new Blob([bytes])), bytes, jpg, w: k.width, h: k.height};
      o.whole = {key: c.key, x: c.x / c.W, y: c.y / c.H, w: c.w / c.W, h: c.h / c.H};
    }
    Object.assign(o, {x: o.x + dx, y: o.y + dy, w: c.w, h: c.h});
    drawObjs(p); commit();
  } else drawObjs(p);
  props();
}
function moveCrop(h, c0, dx, dy) {   // h: which edges are dragged, such as 'tl', 'r' or 'm' for the whole frame
  let {x, y, w, h: t} = c0, r = x + w, b = y + t;
  if (h === 'm') { x = clamp(x + dx, 0, c0.W - w); y = clamp(y + dy, 0, c0.H - t); r = x + w; b = y + t; }
  if (h.includes('l')) x = clamp(x + dx, 0, r - 6);
  if (h.includes('r')) r = clamp(r + dx, x + 6, c0.W);
  if (h.includes('t')) y = clamp(y + dy, 0, b - 6);
  if (h.includes('b')) b = clamp(b + dy, y + 6, c0.H);
  Object.assign(crop, {x, y, w: r - x, h: b - y});
}

/* Captions go along with their photo: text that lies on it, and a line or two right under it. */
function takeCaption(p, o) {   // lift the text under a photo of the PDF, the first time that the photo is moved
  const v = V.get(p.id), pic = v?.pics?.[o.pic];
  if (!pic || o.cap || !v.canvas || !v.rules) return;
  o.cap = true;
  const rows = [];
  v.lines.forEach((L, n) => {
    if (Math.abs((L.r - pic.r) % 360) > 1) return;
    const [x, y] = rot(L.x - pic.x, L.y - pic.y, -pic.r);
    if (y < pic.h || y > pic.h + L.size * 9) return;
    const row = rows.find(q => Math.abs(q.y - y) < L.size * .3);
    if (row) { row.x0 = Math.min(row.x0, x); row.x1 = Math.max(row.x1, x + L.w); row.n.push(n); if (x === row.x0) row.text = L.text; }
    else rows.push({y, x0: x, x1: x + L.w, n: [n], size: L.size, text: L.text, i: L.i});
  });
  rows.sort((a, b) => a.y - b.y);
  const fits = q => q && q.x0 > -pic.w * .04 && q.x1 < pic.w * 1.04, [a, b, c] = rows, named = /^(fig|photo|image|picture|plate|map|chart|చిత్ర|चित्र)/i.test(a?.text || '');
  if (!fits(a) || a.y > pic.h + a.size * 2.4 || !(named || a.i || Math.abs((a.x0 + a.x1) / 2 - pic.w / 2) < pic.w * .06)) return;
  const near = (q, r) => q && q.y - r.y < r.size * 1.6, two = near(b, a) && fits(b);
  if (near(b, a) && !fits(b) || two && near(c, b)) return;   // the start of a paragraph
  for (const n of [...a.n, ...(two ? b.n : [])]) if (!p.objs.some(q => q.line === n)) p.objs.push({...textFor(p, n), on: o.id});
}
const captions = (p, o) => o.t === 'img' ? p.objs.filter(q => q.on === o.id).map(q => [q, {...q}]) : [];
function carry(list, a, o) {   // move captions as their photo went from a to o
  const kx = o.w / a.w, ky = o.h / a.h;
  for (const [q, q0] of list) {
    const [x, y] = rot(q0.x - a.x, q0.y - a.y, -a.r), [dx, dy] = rot(x * kx, y * ky, o.r);
    Object.assign(q, {x: o.x + dx, y: o.y + dy, r: (q0.r + o.r - a.r + 360) % 360, size: Math.round(q0.size * Math.min(kx, ky) * 100) / 100});
  }
}

/* The patch that hides a line: as tall as its letters need, ending in the gap to the lines above and below,
   and cut out around ruled lines. s runs along the line, t across it, both from the start of its baseline. */
function patch(v, p, L, rules, color) {
  const z = L.size, k = v.canvas.width / p.w, bg = [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16));
  const local = (x, y) => rot(x - L.x, y - L.y, -L.r), tall = t => /[\u0300-\u036f]/.test(t.normalize('NFD')) ? .88 : .68;
  let s0 = -z * .04, s1 = L.w + z * .04, t0 = -z * UP, t1 = z * LOW;

  const m = z + 6, at = [[s0 - m, t0 - m], [s1 + m, t0 - m], [s0 - m, t1 + m], [s1 + m, t1 + m]].map(q => { const [x, y] = rot(...q, L.r); return [(L.x + x) * k, (L.y + y) * k]; });
  const x0 = clamp(Math.floor(Math.min(...at.map(q => q[0]))), 0, v.canvas.width - 1), y0 = clamp(Math.floor(Math.min(...at.map(q => q[1]))), 0, v.canvas.height - 1);
  const w = clamp(Math.ceil(Math.max(...at.map(q => q[0]))) - x0, 1, v.canvas.width - x0), h = clamp(Math.ceil(Math.max(...at.map(q => q[1]))) - y0, 1, v.canvas.height - y0);
  const d = v.canvas.getContext('2d').getImageData(x0, y0, w, h).data, ca = Math.cos(L.r * Math.PI / 180), sa = Math.sin(L.r * Math.PI / 180);
  const inked = (s, t) => {    // is there something other than background here? null outside the page
    const x = Math.floor((L.x + s * ca - t * sa) * k) - x0, y = Math.floor((L.y + s * sa + t * ca) * k) - y0, i = (y * w + x) * 4;
    return x < 0 || y < 0 || x >= w || y >= h ? null : Math.abs(d[i] - bg[0]) + Math.abs(d[i + 1] - bg[1]) + Math.abs(d[i + 2] - bg[2]) > 40;
  };
  const row = t => { let n = 0; for (let s = s0; s <= s1; s += 1 / k) if (inked(s, t)) n++; return n; };
  const gap = (from, to) => {  // the middle of the first empty stretch on the way from one height to another
    const step = Math.sign(to - from) / k, rows = [];
    for (let t = from; (to - t) * step >= 0; t += step) rows.push([t, row(t)]);
    if (!rows.length) return (from + to) / 2;
    const least = Math.min(...rows.map(q => q[1]));
    const a = rows.findIndex(q => q[1] <= least + 1), b = rows.findIndex((q, i) => i > a && q[1] > least + 1);
    return (rows[a][0] + rows[b < 0 ? rows.length - 1 : b - 1][0]) / 2;
  };
  for (const M of v.lines) {
    if (M === L || Math.abs(M.r - L.r) > 1) continue;
    const [dx, dy] = local(M.x, M.y);
    if (Math.abs(dy) < z * .35) {        // the same line goes on in another font
      if (dx > L.w - z * .15 && dx < s1) s1 = Math.max(L.w, dx);
      if (dx + M.w < z * .15 && dx + M.w > s0) s0 = Math.min(0, dx + M.w);
    } else if (dx < L.w && dx + M.w > 0 && Math.abs(dy) > .65 * Math.max(z, M.size)) {   // nearer than that is raised or lowered text, not another line
      if (dy > 0 && dy - M.size * .95 < t1) t1 = Math.min(t1, gap(dy - M.size * tall(M.text), z * .04));
      if (dy < 0 && dy + M.size * .35 > t0) t0 = Math.max(t0, gap(-z * tall(L.text), dy + M.size * .04));
    }
  }

  let parts = [[s0, t0, s1, t1]], struck = false;
  const lean = Math.abs(L.r % 90);
  for (const [ax, ay, bx, by, ...real] of rules) {
    if (!real.length && lean >= 1 && lean <= 89) continue;
    const a = real.length ? local(real[0], real[1]) : local(ax, ay), b = real.length ? local(real[2], real[3]) : local(bx, by), pad = real.length ? .4 : .08, half = real[4] || 0, lies = Math.abs(a[0] - b[0]) > Math.abs(a[1] - b[1]);   // a line in a scan: its real position, and softer edges
    const r0 = Math.min(a[0], b[0]) - (lies ? 0 : half), r1 = Math.max(a[0], b[0]) + (lies ? 0 : half), q0 = Math.min(a[1], b[1]) - (lies ? half : 0), q1 = Math.max(a[1], b[1]) + (lies ? half : 0), flat = r1 - r0 > q1 - q0, mid = (q0 + q1) / 2;
    if (r1 < s0 || r0 > s1 || q1 < t0 || q0 > t1) continue;
    if (flat && mid > -z * .6 && mid < -z * .12 && r0 > -z * .2 && r1 < L.w + z * .2) { struck = true; continue; }   // struck through: goes with the text
    let seen = 0, all = 0;
    for (let n = 0; n < 60; n++) {
      const u = (n + .5) / 60, on = inked(flat ? r0 + (r1 - r0) * u : (r0 + r1) / 2, flat ? mid : q0 + (q1 - q0) * u);
      if (on !== null) { all++; if (on) seen++; }
    }
    if (seen < all * .15) continue;      // hidden, or drawn in the background colour
    parts = parts.flatMap(([a0, b0, a1, b1]) => r1 < a0 || r0 > a1 || q1 < b0 || q0 > b1 ? [[a0, b0, a1, b1]]
      : [[a0, b0, r0 - pad, b1], [r1 + pad, b0, a1, b1], [a0, b0, a1, q0 - pad], [a0, q1 + pad, a1, b1]].filter(q => q[2] - q[0] > .15 && q[3] - q[1] > .15));
  }
  return {r: L.r, color, struck, parts: parts.map(([a, b, c, e]) => { const [x, y] = rot(a, b, L.r); return {x: L.x + x, y: L.y + y, w: c - a, h: e - b}; })};
}

/* ---------- text measuring, shared by screen and export ---------- */

const mctx = document.createElement('canvas').getContext('2d');
const cssFont = (o, size) => `${o.i ? 'italic ' : ''}${o.b ? 'bold ' : ''}${size}px ${FONTS[o.font]?.css || CSSFONT[o.font] || CSSFONT.Helvetica}`;
function baseline(o) {         // from the top of a 1.2-high line to its baseline, in font sizes
  if (FONTS[o.font]?.fixed) return .93;
  mctx.font = cssFont(o, 100);
  const m = mctx.measureText('x');
  return (1.2 - (m.fontBoundingBoxAscent + m.fontBoundingBoxDescent) / 100) / 2 + m.fontBoundingBoxAscent / 100;
}
const probes = new Map();
function settle(o) {           // browsers round a font's height to whole pixels, which moves text off its baseline: how far to move it back
  const key = cssFont(o, o.size);
  if (!probes.has(key)) {
    const d = document.createElement('div'), b = document.createElement('span');
    d.className = 'o text';    // styled exactly as the real thing
    d.style.visibility = 'hidden';
    d.style.font = key.replace('px ', 'px/1.2 ');
    b.style.cssText = 'display:inline-block;width:1px;height:0';
    d.append('x', b);
    document.body.append(d);
    probes.set(key, baseline(o) * o.size - (b.getBoundingClientRect().bottom - d.getBoundingClientRect().top));
    d.remove();
  }
  return probes.get(key);
}
mctx.textRendering = 'geometricPrecision';   // exact letter widths, not rounded to whole pixels
const drawnWidth = (o, s) => { mctx.font = cssFont(o, 100); mctx.fontKerning = 'none'; return s.split(/(?<=f)/).reduce((w, t) => w + mctx.measureText(t).width, 0) / 100; };   // in font sizes. A canvas can't be told not to join ffi into one letter, as Times does on a Mac: so nothing is measured together with an f before it
const glyphWidth = (F, c) => (F.widths[F.enc.get(c)] ?? F.dw) / 1000;
const spaceWidth = (o, F) => F.sp ?? drawnWidth(o, ' ');
function textWidth(o, s) {     // in the PDF's own font, by the widths that the PDF gives; ws and cs are its word and letter spacing
  const F = FONTS[o.font];
  if (!F) return drawnWidth(o, s) * o.size;
  let w = 0;
  for (const [k, t] of split(o, s)) {
    if (k !== 'own') w += drawnWidth(o, t) + (o.cs || 0) * [...t].length;
    else for (const c of t) w += (o.cs || 0) + (c === ' ' ? spaceWidth(o, F) + (o.ws || 0) : glyphWidth(F, c));
  }
  return w * o.size;
}
function space(e, o) {         // make the text on screen as wide as it will be in the PDF
  const F = FONTS[o.font];
  if (!F) return;
  const known = [...o.text].filter(c => F.enc.has(c));
  let fix = known.length ? (known.reduce((n, c) => n + glyphWidth(F, c), 0) - drawnWidth(o, known.join(''))) / known.length : 0;
  if (Math.abs(fix) < .002) fix = 0;
  e.style.letterSpacing = (fix + (o.cs || 0)) * o.size + 'px';
  e.style.wordSpacing = (spaceWidth(o, F) - drawnWidth(o, ' ') + (o.ws || 0) - fix) * o.size + 'px';
}
const lacking = o => FONTS[o.font] ? [...new Set(o.text)].filter(c => /\S/.test(c) && !FONTS[o.font].enc.has(c) && !scriptOf(c)) : [];

function textFor(p, n) {       // the text object that stands in for line n of a page
  const v = V.get(p.id), L = v.lines[n], [flat, ink] = sample(v, p, lineBox(L)), bg = L.ocr ? paperAt(v, p, lineBox(L)) : flat, shade = L.ocr && shadeOf(v, p, lineBox(L));
  const o = {id: uid(), t: 'text', line: n, r: L.r, text: L.text, size: L.size, font: L.own || L.font, b: L.b, i: L.i, ...(L.fat > .005 && {fat: Math.round(Math.min(L.fat, .08) * 1e4) / 1e4}), color: ink, cover: L.parked ? {r: L.r, color: bg, parts: []} : patch(v, p, L, v.rules, bg), ...(L.parked && {parked: true})};
  if (shade) { const {x, y, w, h} = lineBox(L); o.cover.shade = {x, y, w, h, s: shade}; }
  if (L.own) {                 // same font, same size; spread the words as they were (justified text)
    o.own = L.own;
    o.size = Math.round(L.size * 100) / 100;
    const spaces = L.text.split(' ').length - 1, more = (L.w - textWidth(o, L.text)) / o.size;
    if (spaces) o.ws = clamp(more / spaces, -.15, 1.5); else if (Math.abs(more) > .02 * L.w / o.size) o.cs = clamp(more / [...L.text].length, -.1, 1);
  } else {                     // a look-alike font: scale it so that the line keeps its length
    o.size = Math.round(L.size * clamp(L.w / (textWidth(o, L.text) || L.w), .8, 1.1) * 10) / 10;
  }
  const [dx, dy] = rot(0, -baseline(o) * o.size, L.r);
  o.x = L.x + dx; o.y = L.y + dy;
  o.old = L.text; o.len = textWidth(o, L.text); o.after = following(v, n);
  Object.assign(o, seatOf(p, n));
  o.was = look(o);
  return o;
}
function following(v, n) {     // the pieces of text that carry on the same line, such as a bold name and the words after it
  const L = v.lines[n], out = [], local = (x, y) => rot(x - L.x, y - L.y, -L.r);
  const posts = v.rules.map(q => [local(q[0], q[1]), local(q[2], q[3])]).filter(([a, b]) => Math.abs(a[1] - b[1]) > Math.abs(a[0] - b[0]) && Math.min(a[1], b[1]) < 0 && Math.max(a[1], b[1]) > -L.size * .5).map(([a, b]) => (a[0] + b[0]) / 2);
  const row = v.lines.map((M, i) => ({M, i, at: local(M.x, M.y)})).filter(q => q.i !== n && Math.abs(q.M.r - L.r) < 1 && Math.abs(q.at[1]) < L.size * .5 && q.at[0] > L.w - L.size * .3).sort((a, b) => a.at[0] - b.at[0]);
  let end = L.w;
  for (const {M, i, at} of row) {
    if (at[0] - end > Math.max(L.size, M.size) * 1.2 || posts.some(x => x > end - 1 && x < at[0] + 1)) break;   // another column or table cell
    out.push(i);
    end = at[0] + M.w;
  }
  return out;
}
function flow(p, o) {          // move the rest of the line along when edited text gets longer or shorter; true if anything moved
  const v = V.get(p.id), back = {right: 1, center: .5}[o.align] || 0;   // how much of the change goes to the left
  if (!(o.after?.length || back) || !v?.lines || !v.canvas || !v.rules || o.text.includes('\n')) return false;
  const want = o.text.trim() ? textWidth(o, o.text) - o.len : 0, by = want - (o.shift || 0);
  if (Math.abs(by) < .02) return false;
  const ahead = rot(by * (1 - back), 0, o.r), behind = rot(-by * back, 0, o.r);
  o.x += behind[0]; o.y += behind[1];
  for (const [n, [dx, dy]] of [...(o.after || []).map(n => [n, ahead]), ...(back && o.before || []).map(n => [n, behind])]) {
    if (Math.hypot(dx, dy) < .001) continue;
    let q = p.objs.find(q => typeof n === 'string' ? q.id === n : q.line === n);   // n: a line of the page, or the id of a piece that wrapping made
    if (!q && typeof n === 'string') continue;
    if (!q) p.objs.push(q = {...textFor(p, n), by: o.id});
    q.x += dx; q.y += dy;
  }
  o.shift = want;
  return true;
}
function tooLong(p, o) {       // does the line now run off the page?
  return [o, ...p.objs.filter(q => o.after?.includes(q.line ?? q.id))].some(q => q.text.split('\n').some(t => { const [x, y] = rot(textWidth(q, t), 0, q.r); return q.x + x > p.w + 1 || q.x + x < -1 || q.y + y > p.h + 1 || q.y + y < -1; }));
}
async function editLine(p, n) {
  const v = V.get(p.id);
  if (!v.canvas || !v.lines?.[n]) return;
  v.rules = (await marksFor(p)).rules;
  if (page(p.id) !== p) return;
  const had = p.objs.find(o => o.line === n);
  if (had) { if (had.text) startEdit(p, had); return; }   // it became an object just now, because the paragraph was wrapped again
  const o = textFor(p, n);
  p.objs.push(o);
  startEdit(p, o);
}
const look = o => JSON.stringify([o.text, o.size, o.font, o.b, o.i, o.fat || 0, o.color, o.x.toFixed(1), o.y.toFixed(1), o.key, o.t === 'img' ? [o.w.toFixed(1), o.h.toFixed(1), o.r] : 0]) + (o.brk ? 'brk' : '');

/* ---------- objects on screen ---------- */

function strokes(o) {          // open lines that make up an object, in its own coordinates
  if (o.t === 'pen') return o.pts.map(l => l.map(([x, y]) => [x * o.w, y * o.h]));
  if (o.t === 'tick') return [[[0, .55], [.36, .92], [1, .08]].map(([x, y]) => [x * o.w, y * o.h])];
  if (o.t === 'cross') return [[[0, 0], [o.w, o.h]], [[o.w, 0], [0, o.h]]];
  const [a, b, c, d] = o.p, out = [[[a, b], [c, d]]];
  if (o.t === 'arrow') {
    const back = Math.atan2(b - d, a - c), len = 6 + o.sw * 3;
    out.push([-.45, .45].map(t => [c + len * Math.cos(back + t), d + len * Math.sin(back + t)]).toSpliced(1, 0, [c, d]));
  }
  return out;
}
const isStroke = o => 'pen tick cross line arrow'.includes(o.t);

const covered = p => p.objs.filter(o => o.cover).sort((a, b) => !!b.on - !!a.on);   // a photo's cover goes over that of the text on it
function covers(p) {
  return covered(p).flatMap(({cover}) => cover.parts.map(c => {
    const d = document.createElement('div');
    d.className = 'cover';     // a big box made small: a small one is rounded to whole screen pixels, badly at 125% display scaling
    d.style.cssText = `position:absolute;left:0;top:0;width:1000px;height:1000px;transform-origin:0 0;transform:translate(${c.x}px,${c.y}px) rotate(${cover.r}deg) scale(${c.w / 1000},${c.h / 1000});background:${cover.shade ? shadeCss(shadePart(cover, c)) : cover.color}`;
    return d;
  }));
}

const seat = o => `translate(${o.x}px,${o.y}px) rotate(${o.r}deg)${o.t === 'text' ? ` translateY(${settle(o)}px)` : ''}`;   // not left and top: browsers round those to whole pixels
function dress({style: s}, o) {   // font and colour of text
  s.font = cssFont(o, o.size).replace('px ', 'px/1.2 ');
  s.fontKerning = s.fontVariantLigatures = 'none';   // setting the font turns them on again; PDF text has neither
  s.color = o.color;
  s.webkitTextStroke = o.fat ? `${o.fat * o.size}px ${o.color}` : '0';
}
function objEl(o, live) {
  const e = document.createElement('div'), s = e.style, on = live && o.id === sel;
  e.className = `o ${o.t}`;
  e.dataset.id = o.id;
  if (o.t === 'gone') { e.hidden = true; return e; }
  s.cssText = `transform:${seat(o)}`;
  if (o.w != null) { s.width = o.w + 'px'; s.height = o.h + 'px'; }
  else if (o.p) s.width = s.height = '1px';   // browsers skip an svg of no size
  if (o.t === 'text') {
    dress(e, o);
    e.textContent = o.text;
    space(e, o);
    if (!o.text) e.hidden = true;
    if (ofPage(o)) e.classList.add('ofpage');
  } else if (o.t === 'hl' || o.t === 'white') s.background = o.shade ? shadeCss(shadeCanvas(o.shade, [0, 0, 1, 1], o.w, o.h)) : o.color;
  else if (o.t === 'img') { const i = new Image(); i.src = assets[o.key].url; i.alt = ''; i.draggable = false; e.append(i); }
  else if (isStroke(o)) {
    e.classList.add('path');
    if (o.w != null) e.classList.add('boxed');
    const d = strokes(o).map(l => 'M' + l.map(q => q.map(n => n.toFixed(2)).join(' ')).join('L')).join('');
    e.innerHTML = `<svg fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="${d}" stroke="${o.color}" stroke-width="${o.sw}"/><path class="hit" d="${d}" stroke="transparent" stroke-width="${Math.max(12, o.sw)}"/></svg>`;
  } else {
    const h = o.sw / 2, W = Math.max(0, o.w - o.sw), H = Math.max(0, o.h - o.sw), at = `fill="${o.fill || 'none'}" stroke="${o.color}" stroke-width="${o.sw}"`;
    e.innerHTML = `<svg>${o.t === 'rect' ? `<rect x="${h}" y="${h}" width="${W}" height="${H}" ${at}/>`
      : `<ellipse cx="${o.w / 2}" cy="${o.h / 2}" rx="${W / 2}" ry="${H / 2}" ${at}/>`}</svg>`;
  }
  if (on && crop?.id === o.id) {
    const c = crop, box = `width:${c.W}px;height:${c.H}px;left:${-c.x0}px;top:${-c.y0}px`;
    e.classList.add('cropping');
    e.innerHTML = `<div class="dim" style="${box}"></div><div class="keep" data-h="cm" style="left:${c.x - c.x0}px;top:${c.y - c.y0}px;width:${c.w}px;height:${c.h}px"></div>`;
    for (const [q, dx, dy] of [[e.firstChild, 0, 0], [e.lastChild, c.x, c.y]]) { const i = new Image(); i.src = assets[c.key].url; i.alt = ''; i.draggable = false; i.style.cssText = `width:${c.W}px;height:${c.H}px;left:${-dx}px;top:${-dy}px`; q.append(i); }
    for (const h of ['tl', 't', 'tr', 'r', 'br', 'b', 'bl', 'l'])
      e.insertAdjacentHTML('beforeend', `<i class="h ${h}" data-h="c${h}" style="left:${c.x - c.x0 + c.w * (h.includes('l') ? 0 : h.includes('r') ? 1 : .5)}px;top:${c.y - c.y0 + c.h * (h.includes('t') ? 0 : h.includes('b') ? 1 : .5)}px"></i>`);
  } else if (on) {
    e.classList.add('sel');
    if (o.p) for (const n of [0, 1]) e.insertAdjacentHTML('beforeend', `<i class="h" data-h="p${n}" style="left:${o.p[n * 2]}px;top:${o.p[n * 2 + 1]}px"></i>`);
    else {
      const list = o.t === 'text' ? ['br'] : ['tl', 'tr', 'bl', 'br'], room = finger.matches ? 64 : 30;
      if (['white', 'hl', 'rect', 'ellipse'].includes(o.t)) list.push(...o.w * z > room ? ['t', 'b'] : [], ...o.h * z > room ? ['l', 'r'] : []);   // only the height, or only the width
      for (const c of list) e.insertAdjacentHTML('beforeend', `<i class="h ${c}" data-h="${c}" contenteditable="false" style="left:${c.includes('l') ? 0 : c.includes('r') ? '100%' : '50%'};top:${c.includes('t') ? 0 : c.includes('b') ? '100%' : '50%'}"></i>`);
    }
  }
  return e;
}
function drawObjs(p) {
  const v = V.get(p.id);
  if (!v) return;
  v.objsEl.replaceChildren(...covers(p), ...p.objs.map(o => objEl(o, true)));
  drawLines(p);
}

/* ---------- selecting and editing ---------- */

function select(id) {
  if (sel === id) return;
  finish();
  const [p0] = selected();
  sel = id;
  const [p1] = selected();
  for (const p of new Set([p0, p1])) if (p) drawObjs(p);
  props();
}
function tidy(objs) {          // without empty text, and originals that are as they were: the page itself shows those
  const kept = objs.filter(o => o.cover ? o.on || o.parked || look(o) !== o.was : o.t !== 'text' || o.text.trim());
  return kept.filter(o => !o.on || look(o) !== o.was || kept.some(q => q.id === o.on));
}
function finish() {            // end text editing, drop objects that came to nothing, deselect
  stopEdit();
  endCrop(true);
  const [p, o] = selected();
  sel = null;
  if (p) p.objs = tidy(p.objs);
  if (p) drawObjs(p);
  if (hi >= 0) commit();
  props();
}
function startEdit(p, o) {
  if (sel !== o.id) { const keep = o; if (sel) finish(); sel = keep.id; }
  drawObjs(p);
  const e = V.get(p.id).objsEl.querySelector(`.o[data-id="${o.id}"]`);
  e.hidden = false;
  e.querySelectorAll('.h').forEach(h => h.remove());
  e.classList.add('editing');
  e.contentEditable = 'plaintext-only';
  if (e.contentEditable !== 'plaintext-only') e.contentEditable = 'true';
  e.spellcheck = false;
  editing = {e, o, p, before: o.text};
  e.oninput = () => { o.text = e.innerText.replace(/\n$/, '').replace(/\u00a0/g, ' '); space(e, o); if (flow(p, o)) { e.style.transform = seat(o); redrawAround(p, o, e); } backup(); ready(); loadScripts(o.text)?.then(() => editing?.e === e && e.oninput(), e => toast(e.message)); };
  e.onblur = () => stopEdit();
  e.focus();
  const r = document.createRange();
  r.selectNodeContents(e);
  if (!o.cover) r.collapse(false);
  getSelection().removeAllRanges();
  getSelection().addRange(r);
  props();
  legible();
}
function redrawAround(p, o, e) {   // redraw a page's objects, but leave the one being typed in alone
  const box = V.get(p.id).objsEl, i = p.objs.indexOf(o);
  for (const c of [...box.children]) if (c !== e) c.remove();
  e.before(...covers(p), ...p.objs.slice(0, i).map(q => objEl(q, true)));
  e.after(...p.objs.slice(i + 1).map(q => objEl(q, true)));
  drawLines(p);
}
const told = new Set();        // letters that a font lacks, once they have been mentioned
function stopEdit() {
  if (!editing) return;
  if (editing.para) return closePara();
  const {e, p, o, before} = editing;
  editing = null;
  tellFont(o);
  e.onblur = null;
  e.blur();
  if (o.text !== before) wrap(p, o);
  drawObjs(p);
  drawThumb(p);
  ready();
}
function tellFont(o) {         // say, once, if changed text can't be in its own font
  const miss = lacking(o);
  if (miss.length && !told.has(o.font + miss.join(''))) {
    told.add(o.font + miss.join(''));
    if (!FONTS[o.font].full) toast(`The font inside this PDF has no ${miss.join(' ')} so a similar font is used for ${miss.length > 1 ? 'those' : 'that'}.`);
  }
  const kinds = Object.values(SCRIPTS).filter(s => FONTS[o.font] && s.test.test(o.old || '') && o.text !== o.old).map(s => s.name).join(' and ');
  if (kinds && !told.has(kinds)) { told.add(kinds); toast(`The ${kinds} text in the lines you change is now in the font Noto Sans ${kinds}. Check that it still reads right.`); }
}
function wrap(p, o) {          // fit an edited line into its paragraph
  const more = rewrap(p, o);
  if (sel === o.id && (!o.text || !p.objs.includes(o))) sel = null;
  if (more > 0) askRoom(p, o, more);
  if (more > 0 && bumps(p, o)) return;
  if (o.cover && look(o) !== o.was && overCell(p, o)) toast('This is now wider than its table cell. Make the text smaller to fit.');
  else if (o.cover && look(o) !== o.was && tooLong(p, o)) toast('This line is now too long for the page. Make the text smaller, or press Enter to continue on a new line.');
  else if (more <= 0) askRoom(p, o);
}
function removeSel() {
  let asked = null;
  stopEdit();
  const [p, o] = selected();
  if (!o) return;
  if (o.t === 'img' && o.cover) o.t = 'gone';   // the original stays covered
  else if (o.cover) { o.text = ''; flow(p, o); asked = o; }
  else p.objs.splice(p.objs.indexOf(o), 1);
  sel = null;
  drawObjs(p);
  commit();
  props();
  if (asked) askRoom(p, asked);
}
function addObj(p, o) {
  finish();
  p.objs.push(o);
  sel = o.id;
  drawObjs(p);
  commit();
  props();
}
function copyOf(o) {
  const c = JSON.parse(JSON.stringify(o));
  delete c.cover; delete c.was; delete c.line;
  for (const k of ['pic', 'cap', 'on', 'at', 'by', 'block', 'align', 'before', 'after', 'shift', 'old', 'len', 'brk']) delete c[k];
  c.id = uid(); c.x += 12; c.y += 12;
  return c;
}

/* ---------- pointer ---------- */

function toBase(p, x, y) {     // from the page as displayed to its base frame
  return {0: [x, y], 90: [y, p.h - x], 180: [p.w - x, p.h - y], 270: [p.w - y, x]}[p.rot];
}
const upright = p => (360 - p.rot) % 360;
const spot = (e, sheet) => { const b = sheet.getBoundingClientRect(); return [(e.clientX - b.left) / z, (e.clientY - b.top) / z]; };

let drag = null;
view.addEventListener('pointerdown', e => {
  if (!e.isPrimary || e.button || e.clientX > view.getBoundingClientRect().left + view.clientWidth) return;   // a second finger does nothing by itself
  if (comparing()) { compare(false); return; }
  if (e.target.closest?.('.field')) { finish(); return; }
  const oe = e.target.closest?.('.o');
  if (editing && oe === editing.e) return;
  const sheet = e.target.closest?.('.sheet');
  if (!sheet) { finish(); return; }
  const p = page(sheet.dataset.id), s0 = spot(e, sheet);
  setCur(p.id);
  if (brush) {
    const le = e.target.closest('.line') || (e.pointerType === 'touch' && !oe ? nearLine(sheet, e.clientX, e.clientY) : null);
    if (le || oe) drag = {mode: 'brush', p, n: le ? +le.dataset.n : null, id: oe?.dataset.id, s0, sheet};
    return;
  }
  if (tool === 'edit' || oe?.classList.contains('sel')) {   // what was just drawn can be adjusted without leaving the tool
    let hd = e.target.closest('[data-h]');
    if (hd && !crop) { const far = h => { const q = h.getBoundingClientRect(); return Math.hypot(q.left + q.width / 2 - e.clientX, q.top + q.height / 2 - e.clientY); }; hd = [...oe.querySelectorAll('.h')].reduce((a, b) => far(b) < far(a) ? b : a); }   // for a finger their targets are bigger than they look, and overlap on a small box
    const pe = e.target.closest('.pic'), le = e.target.closest('.line') || (e.pointerType === 'touch' && !oe && !hd && !pe ? nearLine(sheet, e.clientX, e.clientY) : null);
    const rest = oe && !hd && !crop && e.pointerType !== 'mouse' && sel !== oe.dataset.id && oe.classList.contains('ofpage');   // a finger on text: see hold
    if (hd || oe) {
      const id = oe.dataset.id, again = sel === id;
      if (rest) finish(); else select(id);
      const o = p.objs.find(o => o.id === id);
      if (!o || (crop && !hd)) return;
      drag = {mode: hd ? hd.dataset.h : 'move', p, o, s0, sheet, again, pid: e.pointerId, c0: crop && {...crop}, o0: JSON.parse(JSON.stringify(o)), tw: oe.offsetWidth};
      if (rest) { drag.touch = true; hold(drag, e); return; }
    } else {
      finish();
      if (le) { drag = {mode: 'line', p, n: +le.dataset.n, s0, sheet, pid: e.pointerId, touch: e.pointerType !== 'mouse'}; if (drag.touch) hold(drag, e); }
      else if (pe) drag = {mode: 'pic', p, n: +pe.dataset.n, s0, sheet};
      return;
    }
  } else {
    finish();
    if (tool === 'text') drag = {mode: 'text', p, s0, sheet};
    else drag = {mode: 'draw', p, s0, sheet, pts: [s0], o: null};
  }
  view.setPointerCapture(e.pointerId);
});
view.addEventListener('pointerdown', e => {
  if (!drag) return;
  drag.at = [e.clientX, e.clientY];
  const v = V.get(drag.p.id), {p} = drag;
  if (p.src >= 0 && v.lines && /line|move/.test(drag.mode)) drag.ready = marksFor(p).then(m => { v.rules = m.rules; });   // a paragraph is found by the lines around it
});

view.addEventListener('pointermove', e => {
  if (!drag) return;
  const {p, s0, sheet, mode, o0} = drag, s = spot(e, sheet), dx = s[0] - s0[0], dy = s[1] - s0[1];
  if (!drag.moved && Math.hypot(dx, dy) * z < (mode === 'line' ? 5 : 3)) return;
  if (drag.touch && !drag.moved && drag.held && !rested(drag, e)) { drag.held = false; letGo(); if (drag.o) select(null); }
  if (drag.touch && !drag.held) { drag.moved = true; return; }   // it scrolls
  const text = mode === 'line' || (mode === 'move' && ofPage(drag.o));
  if (text && !drag.moved && drag.ready && !V.get(p.id).rules) { drag.late = [dx, dy]; return; }   // not known yet what belongs together
  const first = !drag.moved;
  let o = drag.o;
  if (!drag.moved) drag.objs = JSON.stringify(p.objs);
  if (!drag.moved && o?.t === 'img' && !crop) { takeCaption(p, o); drag.caps = captions(p, o); }
  drag.moved = true;
  if (mode === 'brush' && e.pointerType === 'mouse') drag.to = [e.clientX, e.clientY];   // selects words from there to here
  if (text && (first || drag.block || mode === 'line') && carryBlock(drag, dx, dy)) return;
  if (mode === 'line' || mode === 'text' || mode === 'brush') return;
  if (mode === 'pic') {
    const el = V.get(p.id).linesEl.querySelector(`.pic[data-n="${drag.n}"]`);
    drag.by = rot(dx, dy, -p.rot);
    if (el) { el.classList.add('going'); el.style.translate = drag.by.map(q => q + 'px').join(' '); }
    return;
  }
  if (drag.c0) moveCrop(mode.slice(1), drag.c0, ...rot(dx, dy, -(p.rot + o.r)));
  else if (mode === 'move') {
    const [bx, by] = rot(dx, dy, -p.rot);
    o.x = clamp(o0.x + bx, -50, p.w + 50); o.y = clamp(o0.y + by, -50, p.h + 50);
  } else if (mode === 'draw') {
    if (tool === 'pen') drag.pts.push(...(e.getCoalescedEvents?.() || [e]).map(c => spot(c, sheet)));
    const at = p.objs.indexOf(o), n = shapeFrom(p, tool, s0, s, drag.pts, e.shiftKey);
    if (at < 0) p.objs.push(n); else { n.id = o.id; p.objs[at] = n; }
    drag.o = n;
  } else {
    const [lx, ly] = rot(dx, dy, -(p.rot + o.r));
    if (o.p) { const i = mode === 'p0' ? 0 : 2; o.p[i] = o0.p[i] + lx; o.p[i + 1] = o0.p[i + 1] + ly; }
    else if (o.t === 'text') o.size = clamp(Math.round(o0.size * (drag.tw + lx) / drag.tw * 2) / 2, 4, 300);
    else {
      const side = (a, b) => mode.includes(a) ? -1 : mode.includes(b) ? 1 : 0, sx = side('l', 'r'), sy = side('t', 'b');
      let w = Math.max(4, o0.w + sx * lx), h = Math.max(4, o0.h + sy * ly);
      if (sx && sy && (o.t === 'img') !== e.shiftKey) { const k = Math.max(w / o0.w, h / o0.h); w = o0.w * k; h = o0.h * k; }
      const [ax, ay] = rot(sx < 0 ? o0.w - w : 0, sy < 0 ? o0.h - h : 0, o.r);
      Object.assign(o, {w, h, x: o0.x + ax, y: o0.y + ay});
    }
  }
  if (drag.caps?.length) carry(drag.caps, o0, o);
  drawObjs(p);
});

function endDrag() {
  if (!drag) return;
  const {mode, p, s0, moved, o, again, n, by, c0} = drag, drag0 = drag;
  drag = null;
  letGo();
  if (c0 || (drag0.touch && moved && !drag0.held)) return;
  if (drag0.touch && o) { select(o.id); if (!moved && drag0.held) return; }
  if (drag0.block) { dropBlock(drag0); return; }
  if (drag0.late && !moved) { drag0.ready.then(() => { if (!drag && !editing && page(p.id) === p && carryBlock(drag0, ...drag0.late)) dropBlock(drag0); }); return; }
  if (mode === 'pic') { editPic(p, n, ...(moved && by || [])).then(() => drawLines(p)); return; }
  if (mode === 'brush') { brushAt(drag0); return; }
  if (mode === 'line') { if (!moved) openLine(p, n, drag0.at); return; }
  if (mode === 'text') {
    const f = style.text, [x, y] = toBase(p, s0[0], s0[1] - f.size * .7);
    const t = {id: uid(), t: 'text', x, y, r: upright(p), text: '', ...f};
    p.objs.push(t);
    setTool('edit');
    startEdit(p, t);
    return;
  }
  if (mode === 'draw') {
    let made = o;
    if (!made && (tool === 'tick' || tool === 'cross')) p.objs.push(made = shapeFrom(p, tool, [s0[0] - 7, s0[1] - 7], [s0[0] + 7, s0[1] + 7]));
    if (!made) return;
    if ('rect ellipse line arrow'.includes(tool)) { setTool('edit'); sel = made.id; }
    if (tool === 'white' || tool === 'hl') sel = made.id;   // to adjust it. The tool stays, for the next one
    if (made.paper) onPaper(p, made);
    drawObjs(p);
    commit();
    props();
    return;
  }
  if (!moved && o.t === 'text' && openPara(p, o, drag0.at)) return;
  if (!moved && again && o.t === 'text') return startEdit(p, o);
  if (moved) { if (o.paper) { onPaper(p, o); drawObjs(p); } commit(); props(); }
}
view.addEventListener('pointerup', endDrag);
function dropDrag() {          // the browser took the finger's movement for scrolling, or a second finger came down: nothing was meant to happen
  if (!drag) return;
  const {mode, p, objs, moved, c0} = drag;
  drag = null;
  letGo();
  if (!moved || !objs) return;
  if (mode === 'pic') { drawLines(p); return; }
  if (c0) Object.assign(crop, c0);
  p.objs = JSON.parse(objs);
  if (!p.objs.some(o => o.id === sel)) sel = null;
  drawObjs(p);
}
view.addEventListener('pointercancel', dropDrag);

function shapeFrom(p, t, a, b, pts, even) {   // a and b are points on the page as displayed
  const o = {id: uid(), t, r: upright(p), ...style[kind(t)]};
  if (t === 'line' || t === 'arrow') {
    let dx = b[0] - a[0], dy = b[1] - a[1];
    if (even) Math.abs(dx) > Math.abs(dy) ? dy = 0 : dx = 0;
    [o.x, o.y] = toBase(p, ...a);
    o.p = [0, 0, dx, dy];
    return o;
  }
  if (t === 'pen') {
    const xs = pts.map(q => q[0]), ys = pts.map(q => q[1]);
    a = [Math.min(...xs), Math.min(...ys)]; b = [Math.max(...xs), Math.max(...ys)];
  } else if (even && t !== 'hl' && t !== 'white') {
    const s = Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1]));
    b = [a[0] + s * Math.sign(b[0] - a[0] || 1), a[1] + s * Math.sign(b[1] - a[1] || 1)];
  }
  const x = Math.min(a[0], b[0]), y = Math.min(a[1], b[1]);
  o.w = Math.max(1, Math.abs(b[0] - a[0])); o.h = Math.max(1, Math.abs(b[1] - a[1]));
  [o.x, o.y] = toBase(p, x, y);
  if (t === 'pen') o.pts = [pts.map(q => [+((q[0] - x) / o.w).toFixed(4), +((q[1] - y) / o.h).toFixed(4)])];
  return o;
}

/* ---------- tool bar and options ---------- */

function setTool(t) {
  if (t === 'image') { $('fileImg').dataset.for = 'image'; $('fileImg').click(); return; }
  if (t === 'sig') { openSig(); return; }
  if (comparing()) compare(false);
  if (brush) dropStyle();
  if (t !== 'edit') finish();
  tool = view.dataset.tool = t;
  document.querySelectorAll('#tools button').forEach(b => b.setAttribute('aria-pressed', b.dataset.tool === t));
  props();
}
$('tools').innerHTML = TOOLS.map(([t, name, key]) => `<button data-tool="${t}" title="${name} (${key})" aria-label="${name}">${icon(t)}<span>${name}</span></button>`).join('');
$('tools').onclick = e => { const b = e.target.closest('button'); if (b) setTool(b.dataset.tool); };

const HINT = {
  edit: 'Click any text or photo on the page to change it, or drag it to move it.', text: 'Click where the text should go.',
  hl: 'Drag over what you want to highlight.', white: 'Drag over what you want to hide. You can adjust it by its points.', pen: 'Draw on the page.',
  tick: 'Click to place a tick.', cross: 'Click to place a cross.'
};
function props() {
  const M = editing?.para, o = M ? {...M.look, t: 'text', old: ''} : selected()[1], t = o ? o.t : tool, k = kind(t), s = o || style[k], P = $('props'), own = [s?.own, s?.font].find(f => FONTS[f]);
  let h = '';
  if (k === 'text') h += `<select id="pFont" data-k="font" aria-label="Font">${own ? `<option value="${own}" ${s.font === own ? 'selected' : ''}></option>` : ''}${['Helvetica', 'Times', 'Courier'].map(f => `<option ${s.font === f ? 'selected' : ''}>${f}</option>`).join('')}</select>
    <label>Size <input id="pSize" type="number" data-k="size" min="4" max="300" step="0.5" value="${s.size}"></label>
    <button data-flip="b" aria-pressed="${!!(s.b || s.fat)}" title="Bold"><b>B</b></button><button data-flip="i" aria-pressed="${!!s.i}" title="Italic"><i>I</i></button>`;
  if (s?.color) h += `<label>Colour <input id="pColor" type="color" data-k="color" value="${s.color}"></label>`;
  if (k === 'white') h += `<label><input id="pPaper" type="checkbox" data-paper ${s.paper ? 'checked' : ''}> Colour of the paper</label>`;
  if (s?.sw) h += `<label>Thickness <input id="pSw" type="number" data-k="sw" min="0.5" max="40" step="0.5" value="${s.sw}"></label>`;
  if (k === 'shape') h += `<label><input id="pFilled" type="checkbox" data-fill ${s.fill ? 'checked' : ''}> Fill</label>${s.fill ? `<input id="pFill" type="color" data-k="fill" value="${s.fill}" aria-label="Fill colour">` : ''}`;
  if (o?.t === 'img') h += `<button data-do="swap">${icon('image')}Replace</button><button data-do="crop">${icon('crop')}Crop</button><button data-do="turn">${icon('turn')}Rotate</button>`;
  if (M || (o?.t === 'text' && o.text)) h += `<button data-do="style" title="Give other text the same font, size and colour">${icon('brush')}Copy style</button>`;
  if (M) h += `<button data-do="clear">${icon('bin')}Delete paragraph</button><span>${finger.matches ? 'Select' : 'Drag over'} words to change only those.</span>`;
  else if (o) h += `<button data-do="copy">${icon('copy')}Duplicate</button><button data-do="bin">${icon('bin')}Delete</button>`;
  else h += `<span>${finger.matches ? (HINT[t] || 'Drag on the page to draw it.').replace(/^Click/, 'Tap') : HINT[t] || 'Drag on the page to draw it. Hold Shift to keep it even.'}</span>`;
  if (o?.t === 'text' && o.old) h += '<span class="was">Before: <s></s></span>';
  if (crop) h = '<span>Drag the edges of the frame to choose the part to keep.</span><button data-do="cropOk" class="main">Crop</button><button data-do="cropNo">Cancel</button>';
  if (brush) h = brushBar();
  if (comparing()) h = '<span>This is the original. The places you changed are marked in yellow. Click Compare again to see your version.</span>';
  P.innerHTML = h;
  if (P.querySelector('.was')) P.querySelector('.was s').textContent = o.old;
  if (k === 'text' && own && $('pFont')) $('pFont').options[0].textContent = `${FONTS[own].label} (this PDF)`;
}
function restyle(o, k, v) {    // change the font, size, bold, italic or colour of text
  const F = FONTS[o.font], bold = !!(o.b || o.fat);
  if (F && (k === 'b' || k === 'i')) {   // bold and italic are separate fonts in a PDF: use its own if it has all the letters
    const want = {b: bold, i: o.i, [k]: v}, G = Object.keys(FONTS).find(g => FONTS[g]?.lib === F.lib && FONTS[g].base === F.base && FONTS[g].b === want.b && FONTS[g].i === want.i && (FONTS[g].full || !lacking({...o, font: g}).length));
    const same = !G && (k === 'b' ? !F.b && F.i === !!o.i : false);   // it has no bold: the same letters, drawn thicker
    o.font = G || (same ? o.font : F.fam);
    o.b = want.b && !same; o.i = want.i; o.fat = want.b && same ? o.fat || .033 : 0;
  } else { o[k] = v; if (k === 'b') o.fat = 0; }
  if (k === 'font' && o.t === 'text') { o.b = FONTS[v] ? FONTS[v].b : bold; if (FONTS[v]) o.i = FONTS[v].i; o.fat = bold && !o.b ? o.fat || .033 : 0; }
}
function setProp(k, v, done) {
  if (editing?.para) return stylePara(k, v, done);
  const [p, o] = selected();
  if (o) {
    const before = o.t === 'text' && o.cover ? baseline(o) * o.size : 0;
    restyle(o, k, v);
    if (before) {              // keep edited text on its original baseline
      const [dx, dy] = rot(0, before - baseline(o) * o.size, o.r);
      o.x += dx; o.y += dy;
    }
    if (o.t === 'text') { flow(p, o); if (done && k !== 'color') wrap(p, o); }
    drawObjs(p);
    if (done) commit();
  }
  const def = style[kind(o ? o.t : tool)];
  if (k === 'color' && kind(o ? o.t : tool) === 'white') { def.paper = false; if (o) { o.paper = false; delete o.shade; } if ($('pPaper')) $('pPaper').checked = false; }
  if (def && !(o && o.cover)) { def[k] = v; if (k === 'font' && FONTS[v]) { def.b = FONTS[v].b; def.i = FONTS[v].i; } if (o?.t === 'text') Object.assign(def, {font: o.font, b: o.b, i: o.i, fat: o.fat || 0}); else if (k === 'b' || k === 'font') def.fat = 0; }
}
const readProp = e => e.target.type === 'number' ? clamp(+e.target.value || +e.target.min, +e.target.min, +e.target.max) : e.target.value;
$('props').addEventListener('input', e => { if (e.target.dataset.k && e.target.type === 'color') setProp(e.target.dataset.k, readProp(e), false); });
$('props').addEventListener('change', e => {
  if ('paper' in e.target.dataset) {   // a white-out in the colour of the paper around it, or white
    const [p, o] = selected(), on = e.target.checked;
    style.white.paper = on; if (!on) style.white.color = '#ffffff';
    if (o) { o.paper = on; if (on) onPaper(p, o); else { o.color = '#ffffff'; delete o.shade; } drawObjs(p); commit(); }
    props();
    return;
  }
  if (e.target.dataset.k) { setProp(e.target.dataset.k, readProp(e), true); if (e.target.dataset.k === 'font') props(); }
  if ('fill' in e.target.dataset) { setProp('fill', e.target.checked ? '#ffffff' : '', true); props(); }
});
$('props').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  if (!editing?.para) stopEdit();   // in a paragraph the selected words are changed, and one goes on typing
  if (b.dataset.do === 'crop') startCrop();
  if (b.dataset.do === 'cropOk') endCrop(true);
  if (b.dataset.do === 'cropNo') endCrop(false);
  if (b.dataset.flip) { const [, o] = selected(); const s = editing?.para?.look || o || style.text; setProp(b.dataset.flip, b.dataset.flip === 'b' ? !(s.b || s.fat) : !s.i, true); props(); }
  if (b.dataset.do === 'swap') { $('fileImg').dataset.for = 'swap'; $('fileImg').click(); }
  if (b.dataset.do === 'turn') turnPic();
  if (b.dataset.do === 'bin') removeSel();
  if (b.dataset.do === 'clear') clearPara();
  if (b.dataset.do === 'style') takeStyle();
  if (b.dataset.do === 'styleEnd') dropStyle();
  if (b.dataset.do === 'copy') { const [p, o] = selected(); addObj(p, copyOf(o)); }
});

const comparing = () => $('app').classList.contains('orig');
function compare(on) {         // show the pages as they were, with the changed places marked
  finish();
  $('app').classList.toggle('orig', on);
  $('cmp').setAttribute('aria-pressed', on);
  for (const p of S.pages) if (p.down) { const v = V.get(p.id); Object.assign(v, {scale: 0, fields: null}); if (v.near) paint(v); }   // as it was before anything moved down
  S.pages.forEach(drawFields);
  props();
}
function ready() {             // what can be undone and compared, also while typing
  $('cmp').disabled = !S.pages.some(p => p.fill || p.down || tidy(p.objs).length);
  $('undo').disabled = hi <= 0 && stateNow() === hist[hi];
}
function bar() {
  backup();
  ready();
  if (comparing() && $('cmp').disabled) compare(false);
  $('redo').disabled = hi >= hist.length - 1;
  $('zfit').textContent = Math.round(z * 75) + '%';
}

/* ---------- zoom and moving around ---------- */

function setZoom(n) {
  finish();
  const at = (view.scrollTop + view.clientHeight / 2) / Math.max(1, view.scrollHeight);
  z = clamp(n, .25, 6);
  layout();
  view.scrollTop = at * view.scrollHeight - view.clientHeight / 2;
}
const fitting = () => Math.min(2, (view.clientWidth - 36) / Math.max(...S.pages.map(p => turned(p)[0])));   // the zoom at which the widest page fits
const fit = () => setZoom(fitting());
function setCur(id) {
  if (cur === id) return;
  cur = id;
  T.forEach((v, k) => v.root.classList.toggle('cur', k === id));
}
function goTo(id) { setCur(id); V.get(id).root.scrollIntoView({block: 'start'}); T.get(id).root.scrollIntoView({block: 'nearest'}); }
view.addEventListener('scroll', () => {
  if (drag || !S.pages.length) return;
  const mid = view.getBoundingClientRect().top + view.clientHeight / 2;
  const v = [...V.values()].find(v => { const b = v.root.getBoundingClientRect(); return b.top <= mid && b.bottom + 18 > mid; });
  if (v) setCur(v.id);
});
view.addEventListener('wheel', e => { if (e.ctrlKey) { e.preventDefault(); zoomTo(z * (e.deltaY < 0 ? 1.12 : 1 / 1.12), e.clientX, e.clientY); } }, {passive: false});

/* ---------- pages ---------- */

function pageAct(id, act) {
  finish();
  const n = S.pages.findIndex(p => p.id === id), p = S.pages[n];
  if (act === 'bin') {
    if (S.pages.length === 1) return toast('A PDF needs at least one page');
    S.pages.splice(n, 1);
    if (cur === id) cur = S.pages[Math.min(n, S.pages.length - 1)].id;
  }
  if (act === 'turn') { p.rot = (p.rot + 90) % 360; }
  if (act === 'copy') {
    const c = JSON.parse(JSON.stringify(p));
    c.id = uid();
    const ids = new Map(c.objs.map(o => [o.id, uid()]));
    c.objs.forEach(o => { o.id = ids.get(o.id); if (o.by) o.by = ids.get(o.by); if (o.after) o.after = o.after.map(q => ids.get(q) ?? q); if (o.on) o.on = ids.get(o.on); });
    S.pages.splice(n + 1, 0, c);
  }
  if (act === 'up' && n) S.pages.splice(n - 1, 0, S.pages.splice(n, 1)[0]);
  if (act === 'down') S.pages.splice(n + 1, 0, S.pages.splice(n, 1)[0]);
  if (act === 'turn') for (const v of [V.get(id), T.get(id)]) v.scale = 0;
  layout();
  commit();
}
thumbsEl.addEventListener('click', e => {
  const t = e.target.closest('.thumb'), b = e.target.closest('button');
  if (b) pageAct(t.dataset.id, b.dataset.act); else if (t) goTo(t.dataset.id);
});
let lifted = null;
const unmark = () => thumbsEl.querySelectorAll('.above,.below').forEach(t => t.classList.remove('above', 'below'));
thumbsEl.addEventListener('dragstart', e => { lifted = e.target.closest('.thumb')?.dataset.id; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', ''); });
thumbsEl.addEventListener('dragend', () => { lifted = null; unmark(); });
thumbsEl.addEventListener('dragover', e => {
  const t = e.target.closest('.thumb');
  if (!lifted || !t) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'move';
  unmark();
  const b = t.getBoundingClientRect();
  t.classList.add(e.clientY < b.top + b.height / 2 ? 'above' : 'below');
});
thumbsEl.addEventListener('drop', e => {
  const t = e.target.closest('.thumb');
  if (!lifted || !t) return;
  e.preventDefault(); e.stopPropagation();
  const after = t.classList.contains('below'), id = lifted;
  unmark();
  if (t.dataset.id === id) return;
  finish();
  const [p] = S.pages.splice(S.pages.findIndex(p => p.id === id), 1);
  S.pages.splice(S.pages.findIndex(p => p.id === t.dataset.id) + after, 0, p);
  layout();
  commit();
});
$('addPdf').onclick = () => pick(false);
$('addBlank').onclick = () => {
  finish();
  const at = S.pages.findIndex(p => p.id === cur), [w, h] = turned(S.pages[at]), p = {id: uid(), src: -1, idx: 0, rot: 0, w, h, objs: []};
  S.pages.splice(at + 1, 0, p);
  layout();
  commit();
  goTo(p.id);
};

/* ---------- pictures and signatures ---------- */

async function addAsset(blob) {   // redraw it, so that phone photos stand upright and every format works
  const im = await createImageBitmap(blob), k = Math.min(1, 3000 / Math.max(im.width, im.height));
  const c = document.createElement('canvas');
  c.width = Math.round(im.width * k); c.height = Math.round(im.height * k);
  c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
  return assetFrom(c, blob.type === 'image/jpeg');
}
async function assetFrom(c, jpg) {
  const b = await new Promise(r => c.toBlob(r, jpg ? 'image/jpeg' : 'image/png', .92)), key = uid();
  assets[key] = {url: URL.createObjectURL(b), bytes: new Uint8Array(await b.arrayBuffer()), jpg, w: c.width, h: c.height};
  return key;
}
function placeAsset(key, max) {
  const p = page(cur), a = assets[key], [W, H] = turned(p), k = Math.min(max * W / a.w, max * H / a.h, .75), w = a.w * k, h = a.h * k;
  const b = V.get(p.id).sheet.getBoundingClientRect(), f = view.getBoundingClientRect();   // centre of the visible part
  const cy = clamp(((Math.max(b.top, f.top) + Math.min(b.bottom, f.bottom)) / 2 - b.top) / z, h / 2, Math.max(h / 2, H - h / 2));
  const [x, y] = toBase(p, (W - w) / 2, cy - h / 2);
  setTool('edit');
  addObj(p, {id: uid(), t: 'img', key, x, y, w, h, r: upright(p)});
}
async function placeImage(file) {
  try { placeAsset(await addAsset(file), .5); } catch (e) { console.error(e); toast(`${file.name || 'That picture'} can't be opened as a picture`); }
}

const pad = $('sigPad'), pc = pad.getContext('2d');
let sigTab = 'draw', ink = [], line = null;
const oldSigs = [];
const SIGFONT = '"Segoe Script","Brush Script MT","Snell Roundhand","Z003","URW Chancery L",cursive';
function openSig() {
  finish();
  ink = []; drawPad(); sigShow(); tab('draw');
  $('sigOld').innerHTML = oldSigs.map(k => `<button data-key="${k}" aria-label="Use this signature again"><img src="${assets[k].url}" alt=""></button>`).join('');
  $('sigDlg').showModal();
}
function tab(t) {
  sigTab = t;
  $('sigDlg').querySelectorAll('[data-tab]').forEach(b => b.setAttribute('aria-selected', b.dataset.tab === t));
  $('sigDlg').querySelectorAll('[data-pane]').forEach(b => b.hidden = b.dataset.pane !== t);
  $('sigInk').hidden = $('sigReset').hidden = $('sigOk').hidden = t === 'upload';
  if (t === 'type') $('sigName').focus();
}
function drawPad(c = pc) {
  c.clearRect(0, 0, c.canvas.width, c.canvas.height);
  c.strokeStyle = c.fillStyle = $('sigColor').value;
  c.lineWidth = 6; c.lineCap = c.lineJoin = 'round';
  for (const l of ink) {
    c.beginPath();
    c.moveTo(...l[0]);
    for (let i = 1; i < l.length - 1; i++) c.quadraticCurveTo(...l[i], (l[i][0] + l[i + 1][0]) / 2, (l[i][1] + l[i + 1][1]) / 2);
    c.lineTo(...l.at(-1));
    c.stroke();
  }
}
const sigShow = () => { const s = $('sigShow'); s.textContent = $('sigName').value || 'Your name'; s.style.cssText = `font-family:${SIGFONT};color:${$('sigColor').value};opacity:${$('sigName').value ? 1 : .3}`; };
const padAt = e => { const b = pad.getBoundingClientRect(); return [(e.clientX - b.left) * pad.width / b.width, (e.clientY - b.top) * pad.height / b.height]; };
pad.onpointerdown = e => { pad.setPointerCapture(e.pointerId); ink.push(line = [padAt(e)]); drawPad(); };
pad.onpointermove = e => { if (line) { line.push(...(e.getCoalescedEvents?.() || [e]).map(padAt)); drawPad(); } };
pad.onpointerup = pad.onpointercancel = () => line = null;
$('sigDlg').querySelector('.tabs').onclick = e => e.target.dataset.tab && tab(e.target.dataset.tab);
$('sigName').oninput = sigShow;
$('sigColor').oninput = () => { drawPad(); sigShow(); };
$('sigReset').onclick = () => { ink = []; $('sigName').value = ''; drawPad(); sigShow(); };
$('sigCancel').onclick = () => $('sigDlg').close();
$('sigPick').onclick = () => { $('fileImg').dataset.for = 'sig'; $('fileImg').click(); };
$('sigOld').onclick = e => { const b = e.target.closest('button'); if (b) { $('sigDlg').close(); placeAsset(b.dataset.key, .3); } };

function trim(c) {             // cut the empty margin off a transparent picture
  const {width: w, height: h} = c, d = c.getContext('2d').getImageData(0, 0, w, h).data;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 8) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  if (x1 < 0) return null;
  const o = document.createElement('canvas');
  o.width = x1 - x0 + 1; o.height = y1 - y0 + 1;
  o.getContext('2d').drawImage(c, -x0, -y0);
  return o;
}
async function useSig(c) {
  const t = trim(c);
  if (!t) return toast(sigTab === 'draw' ? 'Draw your signature first' : sigTab === 'type' ? 'Type your name first' : 'That picture is blank');
  const key = await assetFrom(t, false);
  oldSigs.unshift(key);
  $('sigDlg').close();
  placeAsset(key, .3);
}
$('sigOk').onclick = () => {
  if (sigTab === 'draw') return useSig(pad);
  const c = document.createElement('canvas'), x = c.getContext('2d'), s = $('sigName').value.trim(), f = `160px ${SIGFONT}`;
  x.font = f;
  c.width = Math.min(6000, x.measureText(s).width + 200); c.height = 400;
  x.font = f; x.fillStyle = $('sigColor').value;
  x.fillText(s, 100, 240);
  useSig(c);
};
async function sigFile(file) {
  try {
    const im = await createImageBitmap(file), k = Math.min(1, 1600 / Math.max(im.width, im.height)), c = document.createElement('canvas');
    c.width = im.width * k; c.height = im.height * k;
    const x = c.getContext('2d');
    x.drawImage(im, 0, 0, c.width, c.height);
    if ($('sigClear').checked) {
      const d = x.getImageData(0, 0, c.width, c.height);
      for (let i = 0; i < d.data.length; i += 4) { const l = Math.min(d.data[i], d.data[i + 1], d.data[i + 2]); d.data[i + 3] = Math.min(d.data[i + 3], clamp((235 - l) * 4, 0, 255)); }
      x.putImageData(d, 0, 0);
    }
    await useSig(c);
  } catch (e) { console.error(e); toast("That file can't be opened as a picture"); }
}
$('fileImg').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) ({sig: sigFile, swap: swapPic}[e.target.dataset.for] || placeImage)(f); };

/* ---------- taking the old text and photos out of the file ----------
   pdf.js says where every letter is drawn, in the order of the page's text commands. The same commands are then found
   in the page's own code, and the unwanted letters are replaced by a gap of the same width, so nothing else moves. */

function lettersOf({fnArray, argsArray}, start, fontOf, unwanted) {   // per text command: [{code, gap, out}]
  const O = pdfjsLib.OPS, mul = pdfjsLib.Util.transform, shows = [], stack = [], id = [1, 0, 0, 1, 0, 0];
  let g = {m: start, tm: id, x: 0, y: 0, lx: 0, ly: 0, font: '', size: 0, tc: 0, tw: 0, th: 1, tl: 0, rise: 0, mode: 0, lw: 1, ink: '0,0,0', line: '0,0,0'}, note = 0;
  const push = () => { stack.push(g); g = {...g}; }, pop = () => { if (stack.length) g = stack.pop(); }, move = (x, y) => { g.x = g.lx += x; g.y = g.ly += y; };
  for (let n = 0; n < fnArray.length; n++) {
    const a = argsArray[n];
    switch (fnArray[n]) {
      case O.save: push(); break;
      case O.restore: case O.paintFormXObjectEnd: pop(); break;
      case O.beginAnnotation: push(); note++; break;
      case O.endAnnotation: pop(); note--; break;
      case O.transform: g.m = mul(g.m, a); break;
      case O.paintFormXObjectBegin: push(); if (a[0]) g.m = mul(g.m, a[0]); break;
      case O.setGState: for (const [k, v] of a[0]) if (k === 'Font') [g.font, g.size] = v; else if (k === 'LW') g.lw = v; break;
      case O.setLineWidth: g.lw = a[0]; break;
      case O.setFillRGBColor: g.ink = String(a.length === 1 ? a[0] : [...a]); break;
      case O.setStrokeRGBColor: g.line = String(a.length === 1 ? a[0] : [...a]); break;
      case O.setFillColorN: g.ink = 'pattern'; break;
      case O.beginText: g.tm = id; g.x = g.y = g.lx = g.ly = 0; break;
      case O.setFont: [g.font, g.size] = a; break;
      case O.setCharSpacing: g.tc = a[0]; break;
      case O.setWordSpacing: g.tw = a[0]; break;
      case O.setHScale: g.th = a[0] / 100; break;
      case O.setTextRise: g.rise = a[0]; break;
      case O.setTextRenderingMode: g.mode = a[0]; break;
      case O.setLeading: g.tl = a[0]; break;
      case O.setTextMatrix: g.tm = [...a]; g.x = g.y = g.lx = g.ly = 0; break;
      case O.moveText: move(a[0], a[1]); break;
      case O.setLeadingMoveText: g.tl = -a[1]; move(a[0], a[1]); break;
      case O.nextLine: move(0, -g.tl); break;
      case O.showText: {
        if (note) break;
        const show = [];
        show.tm = mul(g.tm, [1, 0, 0, 1, g.x, g.y]); show.lineTm = mul(g.tm, [1, 0, 0, 1, g.lx, g.ly]);   // where it starts, and where its line does
        const m = show.m = mul(g.m, g.tm), fat = g.mode % 4 === 2 && g.ink === g.line ? Math.max(g.lw * Math.sqrt(Math.abs(g.m[0] * g.m[3] - g.m[1] * g.m[2])), .1) : 0, unit = (fontOf(g.font)?.fontMatrix?.[0] || .001) * 1000;
        for (const q of a[0]) {
          if (typeof q === 'number') { g.x -= q / 1000 * g.size * g.th; continue; }
          const gap = (q?.width || 0) * unit + (g.tc + (q?.isSpace ? g.tw : 0)) * 1000 / (g.size || 1), wide = gap / 1000 * g.size * g.th;
          const y = g.y + g.rise;
          show.push({code: q?.originalCharCode, gap, out: unwanted(g.font, through(m, [g.x, y]), through(m, [g.x + wide / 2, y + g.size * .3]), g.mode === 3, q?.unicode || '', fat)});
          g.x += wide;
        }
        shows.push(show);
        break;
      }
    }
  }
  return shows;
}

function eachCommand(b, run) { // reads page code; calls run(command, operands, start, end)
  const blank = c => c === 32 || c === 10 || c === 13 || c === 9 || c === 12 || c === 0, edge = c => blank(c) || '()<>[]{}/%'.includes(String.fromCharCode(c));
  let i = 0, args = [], from = -1;
  const word = () => { const a = i; while (i < b.length && !edge(b[i])) i++; return String.fromCharCode(...b.subarray(a, i)); };
  const value = () => {        // one operand, or a command as {t:'op'}
    const c = b[i];
    if (c === 40) {            // (string)
      const v = [];
      let deep = 1;
      for (i++; i < b.length; i++) {
        let q = b[i];
        if (q === 92) {
          q = b[++i];
          const e = {110: 10, 114: 13, 116: 9, 98: 8, 102: 12}[q];
          if (e) v.push(e);
          else if (q >= 48 && q <= 55) { let n = 0, k = 0; while (k < 3 && b[i] >= 48 && b[i] <= 55) { n = n * 8 + b[i] - 48; i++; k++; } i--; v.push(n & 255); }
          else if (q === 13) { if (b[i + 1] === 10) i++; }
          else if (q !== 10) v.push(q);
          continue;
        }
        if (q === 40) deep++;
        if (q === 41 && !--deep) { i++; break; }
        if (q === 13) { if (b[i + 1] === 10) i++; q = 10; }
        v.push(q);
      }
      return {t: 'str', v};
    }
    if (c === 60 && b[i + 1] !== 60) {   // <hex>
      let h = '';
      for (i++; i < b.length && b[i] !== 62; i++) if (/[0-9a-f]/i.test(String.fromCharCode(b[i]))) h += String.fromCharCode(b[i]);
      i++;
      if (h.length % 2) h += '0';
      return {t: 'str', v: (h.match(/../g) || []).map(q => parseInt(q, 16))};
    }
    if (c === 47) { i++; return {t: 'name', v: word()}; }
    if (c === 91 || (c === 60 && b[i + 1] === 60)) {
      const dict = c === 60, v = [];
      for (i += dict ? 2 : 1; ;) {
        gapOver();
        if (i >= b.length) break;
        if (dict ? b[i] === 62 : b[i] === 93) { i += dict ? 2 : 1; break; }
        v.push(value());
      }
      return {t: dict ? 'dict' : 'arr', v};
    }
    if (edge(c)) { i++; return {t: 'junk'}; }
    const w = word();
    return /^[+\-.\d]/.test(w) ? {t: 'num', v: parseFloat(w.replace(/^-+/, '-')) || 0} : {t: 'op', v: w};
  };
  const gapOver = () => { for (; i < b.length; i++) { if (b[i] === 37) while (i < b.length && b[i] !== 10 && b[i] !== 13) i++; else if (!blank(b[i])) break; } };
  while (gapOver(), i < b.length) {
    if (from < 0) from = i;
    const v = value();
    if (v.t !== 'op' || v.v === 'true' || v.v === 'false' || v.v === 'null') { args.push(v); continue; }
    if (v.v === 'ID') {        // a picture inside the code: skip its data
      for (i++; i < b.length; i++) if (b[i] === 69 && b[i + 1] === 73 && blank(b[i - 1]) && (i + 2 >= b.length || blank(b[i + 2])) && b.subarray(i + 2, i + 12).every(c => c < 127 && (c > 31 || blank(c)))) break;
      i += 2;
      run('BI', args, from, i);
    } else if (v.v === 'BI') continue;
    else run(v.v, args, from, i);
    args = []; from = -1;
  }
}

function rewrite(doc, node, start, shows, photos, swaps = []) {   // takes them out of a page of doc, and puts other pictures in place of swaps; null if its code doesn't match what pdf.js saw
  const ctx = doc.context, mul = pdfjsLib.Util.transform, text = s => Uint8Array.from(s, c => c.charCodeAt(0)), look = v => ctx.lookup(v), found = new Set();
  let nth = 0, made = 0;
  const bytesOf = x => x instanceof PDFLib.PDFRawStream ? PDFLib.decodePDFRawStream(x).decode() : x.getUnencodedContents();
  const join = list => { const out = new Uint8Array(list.reduce((n, q) => n + q.length, 0)); let at = 0; for (const q of list) { out.set(q, at); at += q.length; } return out; };
  const nums = v => look(v)?.asArray?.().map(q => look(q).asNumber());
  const photoAt = (m, w, h, list = photos) => list.find(q => !found.has(q) && (w == null || (q.W === w && q.H === h)) && q.m.every((v, i) => Math.abs(v - m[i]) < .02));

  const go = (b, res, m0, deep, names = {used: new Set(), cut: new Set()}) => {   // returns [new code, new resources], or null if nothing changed; names: pictures that are still drawn, and those that are not
    if (deep > 12) throw Error('too deep');
    const out = [], stack = [], fresh = new Map();
    let m = m0, kept = 0;
    const put = (from, to, s) => { out.push(b.subarray(kept, from), text(` ${s} `)); kept = to; };
    const swap = (hit, dict, from, to) => { if (!hit) return false; found.add(hit); hit.dict = dict; const name = `Own${++made}P`; fresh.set(name, hit.ref); put(from, to, `/${name} Do`); return true; };
    eachCommand(b, (op, a, from, to) => {
      if (op === 'q') stack.push(m);
      else if (op === 'Q') { if (stack.length) m = stack.pop(); }
      else if (op === 'cm') m = mul(m, a.slice(-6).map(q => q.v));
      else if (op === 'BI') { const hit = photoAt(m); if (hit) { found.add(hit); put(from, to, ''); } else swap(photoAt(m, null, null, swaps), null, from, to); }
      else if (op === 'Do') {
        const called = a.at(-1)?.v || '', x = look(look(res?.get(N('XObject')))?.get(N(called)));
        if (!(x instanceof PDFStream)) return;
        const kindOf = nameOf(look(x.dict.get(N('Subtype'))));
        if (kindOf === 'Image') {
          const size = [look(x.dict.get(N('Width')))?.asNumber(), look(x.dict.get(N('Height')))?.asNumber()], hit = photoAt(m, ...size);
          if (hit) { found.add(hit); put(from, to, ''); }
          names[hit || swap(photoAt(m, ...size, swaps), x.dict, from, to) ? 'cut' : 'used'].add(called);
        } else if (kindOf === 'Form') {
          const mx = nums(x.dict.get(N('Matrix'))), own = look(x.dict.get(N('Resources'))), r = go(bytesOf(x), own instanceof PDFDict ? own : res, mx ? mul(m, mx) : m, deep + 1, own instanceof PDFDict ? undefined : names);
          names[r ? 'cut' : 'used'].add(called);
          if (!r) return;
          const copy = ctx.flateStream(r[0]), name = `Own${++made}F`;   // a copy: the form may be used elsewhere too
          for (const [k, v] of x.dict.entries()) if (!['Filter', 'DecodeParms', 'Length'].includes(k.decodeText())) copy.dict.set(k, v);
          if (r[1]) copy.dict.set(N('Resources'), r[1]);
          fresh.set(name, ctx.register(copy));
          put(from, to, `/${name} Do`);
        }
      } else if (op === 'Tj' || op === 'TJ' || op === "'" || op === '"') {
        const show = shows[nth++], last = a.at(-1), parts = last?.t === 'arr' ? last.v : last ? [last] : [];
        if (!show) throw Error('more text than expected');
        const codes = parts.reduce((n, q) => n + (q.t === 'str' ? q.v.length : 0), 0), size = codes === show.length ? 1 : codes === show.length * 2 ? 2 : 0;
        if (!show.some(q => q.out)) return;
        if (!size) throw Error('letters do not match');
        let s = '', open = '', move = 0, i = 0;
        const flush = () => { if (open) { s += `<${open}>`; open = ''; } }, shift = () => { if (move) { flush(); s += ` ${move.toFixed(2)} `; move = 0; } };
        for (const q of parts) {
          if (q.t === 'num') { move += q.v; continue; }
          if (q.t !== 'str') continue;
          for (let j = 0; j < q.v.length; j += size) {
            const code = size === 2 ? q.v[j] << 8 | q.v[j + 1] : q.v[j], l = show[i++];
            if (l.code !== code) throw Error('letters do not match');
            if (l.out) move -= l.gap; else { shift(); open += code.toString(16).padStart(size * 2, '0'); }
          }
        }
        shift(); flush();
        put(from, to, `${op === '"' ? `${a[0].v} Tw ${a[1].v} Tc T*` : op === "'" ? 'T*' : ''} [${s}] TJ`);
      }
    });
    if (!out.length) return null;
    out.push(b.subarray(kept));
    let r = null;
    const drop = [...names.cut].filter(k => !names.used.has(k));   // or the old picture would stay in the file, unseen
    if (fresh.size || drop.length) {
      r = (res || ctx.obj({})).clone(ctx);
      const xs = look(r.get(N('XObject')))?.clone(ctx) || ctx.obj({});
      for (const k of drop) xs.delete(N(k));
      for (const [k, v] of fresh) xs.set(N(k), v);
      r.set(N('XObject'), xs);
    }
    return [join(out), r];
  };

  try {
    const c = look(node.get(N('Contents'))), all = c instanceof PDFArray ? c.asArray().map(look) : c ? [c] : [], res = look(node.getInheritableAttribute(N('Resources')));
    const r = go(join(all.flatMap(x => [bytesOf(x), text('\n')])), res, start, 0);
    if (nth !== shows.length) throw Error('less text than expected');
    return {found, save: () => { if (r) { node.set(N('Contents'), ctx.obj([ctx.register(ctx.flateStream(r[0]))])); if (r[1]) node.set(N('Resources'), r[1]); } }};
  } catch (e) { console.warn('Old text stays under its cover:', e.message); return null; }
}

async function cleanOut(doc, node, p) {   // returns the ids of the objects whose original is really gone, and what saves it
  const pg = await sourceOf(p), start = pg.getViewport({scale: 1}).transform, lines = await linesFor(p), marks = await marksOf(pg), {pics} = marks;
  const olds = p.objs.filter(o => o.cover && o.line != null).map(o => lines[o.line]), whites = p.objs.filter(o => o.t === 'white'), photos = p.objs.filter(o => o.cover && o.pic != null);
  const veiled = new Set();    // lines with invisible text: what one sees there is a picture, and that stays
  const shows = lettersOf(await pg.getOperatorList(), start, name => { try { return pg.commonObjs.get(name); } catch { return null; } }, (font, at, mid, unseen) =>
    olds.some(L => { if (L.ocr || L.parked) return false; const [x, y] = rot(at[0] - L.x, at[1] - L.y, -L.r), hit = font === L.fontName && Math.abs(y) < L.size * .2 && x > -L.size * .1 && x < L.w - L.size * .01; if (hit && unseen) veiled.add(L); return hit; })
    || whites.some(o => { const [x, y] = rot(mid[0] - o.x, mid[1] - o.y, -o.r); return x > 0 && y > 0 && x < o.w && y < o.h; }));
  const moved = photos.map(o => pics[o.pic]), spots = spotsOf(p, lines, veiled, marks), swaps = new Map();
  for (const s of spots) for (const l of s.layers) if (!swaps.has(l) && !moved.some(q => q.m === l.m)) swaps.set(l, {...l, ref: doc.context.nextRef()});
  const r = rewrite(doc, node, start, shows, moved, [...swaps.values()]), done = l => { const s = swaps.get(l); return s ? r.found.has(s) : moved.some(q => q.m === l.m && r.found.has(q)); };
  return r && {
    save: async () => {
      r.save();
      for (const k of ['Thumb', 'PieceInfo']) node.delete(N(k));   // small pictures and private copies of the page as it was
      for (const [l, s] of swaps) if (r.found.has(s)) doc.context.assign(s.ref, await cleanPicture(doc, pg, l, s.dict, spots.filter(q => q.layers.includes(l))));
    },
    gone: new Set([...p.objs.filter(o => o.cover && o.line != null && !spots.some(s => s.id === o.id)), ...photos.filter(o => r.found.has(pics[o.pic])), ...spots.filter(s => !s.stuck && s.layers.every(done) && (s.layers.length || whites.some(o => o.id === s.id)))].map(o => o.id))
  };
}
const covering = p => p.src >= 0 && p.objs.some(o => o.cover || o.t === 'white');
async function leftover(p) {   // is something still in the file under a cover or a white-out, that only a picture of the page would remove?
  if (!covering(p)) return false;
  const lib = p.down ? (await movedPage(p)).lib : docs[p.src].lib, r = await cleanOut(lib, lib.getPage(p.down ? 0 : p.idx).node, p);
  return !r || p.objs.some(o => (o.cover || o.t === 'white') && !o.cover?.rule && !r.gone.has(o.id));
}

/* ---------- writing the PDF ---------- */

const INHERIT = ['Resources', 'MediaBox', 'CropBox', 'Rotate'].map(PDFName.of);

async function build(flatten, pages = S.pages) {
  const asPicture = new Set();
  if (flatten) for (const p of pages) if (await leftover(p)) asPicture.add(p);
  const out = await PDFDocument.load(docs[0].bytes, {updateMetadata: false}), own = out.getPages(), used = new Set();
  for (const {node} of own) for (const k of INHERIT) { const v = node.getInheritableAttribute(k); if (v) node.set(k, v); }

  // fetch every page first: the first file's own, copies of the rest
  const loaded = {}, list = [];
  for (const p of pages) {
    if (p.src < 0) list.push(null);
    else if (p.src === 0 && !used.has(p.idx)) { used.add(p.idx); list.push(own[p.idx]); }
    else {
      const d = loaded[p.src] ||= await PDFDocument.load(docs[p.src].bytes, {updateMetadata: false});
      list.push((await out.copyPages(d, [p.idx]))[0]);
    }
  }
  for (let i = own.length - 1; i >= 0; i--) out.removePage(i);
  const fonts = {}, pics = {}, dropped = new Set();
  await loadScripts(pages.flatMap(p => p.objs.map(o => o.text || '')).join(''));
  for (const [n, p] of pages.entries()) {
    const pg = list[n] ? out.insertPage(n, list[n]) : out.insertPage(n, [p.w, p.h]);
    const an = out.context.lookup(pg.node.get(N('Annots')));   // a copied field or link still names the page it was copied from
    if (an instanceof PDFArray) for (const a of an.asArray()) { const d = out.context.lookup(a); if (d instanceof PDFDict) d.set(N('P'), pg.ref); }
    const vp = p.src < 0 ? null : (await docs[p.src].pdf.getPage(p.idx + 1)).getViewport({scale: 1});
    const toPdf = vp ? (x, y) => vp.convertToPdfPoint(x, y) : (x, y) => [x, p.h - y];
    if (p.down && vp) await applyDown(out, pg.node, p);
    const clean = covering(p) ? await cleanOut(out, pg.node, p) : null;
    await clean?.save();
    if (vp) dropFields(out, pg.node, p, vp).forEach(q => dropped.add(q));
    if (p.fill && vp) await fillFields(out, pg.node, p, fonts, pics);
    for (const o of covered(p)) if ((!clean?.gone.has(o.id) || o.cover.struck)) for (const c of o.cover.parts) await write(out, pg, toPdf, {...c, r: o.cover.r, color: o.cover.color, t: 'white', pic: shadePart(o.cover, c)}, fonts, pics);
    if (p.ocr && vp) await writeRead(out, pg, toPdf, p, fonts);
    for (const o of p.objs) await write(out, pg, toPdf, o, fonts, pics);
    if (p.rot) pg.setRotation(PDFLib.degrees((pg.getRotation().angle + p.rot) % 360));
  }

  await finishFonts(out, fonts);
  if (flatten) {
    const drawn = await openPdf({data: await out.save({updateFieldAppearances: false})});
    for (const [n, p] of pages.entries()) {
      if (!asPicture.has(p)) continue;
      const pg = await drawn.getPage(n + 1), s = pg.getViewport({scale: 1});
      const vp = pg.getViewport({scale: Math.min(200 / 72, Math.sqrt(16e6 / (s.width * s.height)))}), c = document.createElement('canvas');
      c.width = vp.width; c.height = vp.height;
      await pg.render({canvasContext: c.getContext('2d'), viewport: vp, intent: 'print'}).promise;
      const b = await new Promise(r => c.toBlob(r, 'image/png'));
      out.removePage(n);
      out.insertPage(n, [s.width, s.height]).drawImage(await out.embedPng(await b.arrayBuffer()), {x: 0, y: 0, width: s.width, height: s.height});
    }
  }
  await out.flush();
  sweep(out, dropped);
  return out.save({updateFieldAppearances: false});
}

/* pdf-lib keeps deleted pages inside the file. Remove everything that the remaining pages don't use. */
function sweep(doc, dropped) {
  const annotsOf = page => { const an = ctx.lookup(page.get(PDFName.of('Annots'))); return an instanceof PDFArray ? an.asArray().filter(a => a instanceof PDFRef).map(a => a.tag) : []; };
  const ctx = doc.context, keep = new Set(doc.getPages().map(p => p.ref.tag)), gone = new Set(), stop = new Set(dropped);
  for (const [ref, o] of ctx.enumerateIndirectObjects()) if (o instanceof PDFPageLeaf && !keep.has(ref.tag)) {
    gone.add(ref.tag);
    annotsOf(o).forEach(a => stop.add(a));
  }
  for (const p of doc.getPages()) annotsOf(p.node).forEach(a => stop.delete(a));   // copying a page leaves a second copy behind that names the same fields
  // form fields whose every box was on a deleted page go too, with what was typed in them
  const Kids = PDFName.of('Kids'), prune = list => {
    for (let i = list.size() - 1; i >= 0; i--) {
      const ref = list.get(i), f = ctx.lookup(ref), kids = f instanceof PDFDict && ctx.lookup(f.get(Kids));
      if (kids instanceof PDFArray && kids.size()) prune(kids);
      if (stop.has(ref.tag) || (kids instanceof PDFArray && !kids.size())) list.remove(i);
    }
  };
  const form = stop.size && ctx.lookup(doc.catalog.get(PDFName.of('AcroForm')));
  const fields = form instanceof PDFDict && ctx.lookup(form.get(PDFName.of('Fields')));
  if (fields instanceof PDFArray) prune(fields);

  const P = PDFName.of('P'), Pg = PDFName.of('Pg'), seen = new Set(), {Root, Info, Encrypt, ID} = ctx.trailerInfo, todo = [Root, Info, Encrypt, ID];
  while (todo.length) {
    let o = todo.pop();
    if (o instanceof PDFRef) {
      if (seen.has(o.tag) || gone.has(o.tag) || stop.has(o.tag)) continue;
      const t = ctx.lookup(o);
      if (t instanceof PDFDict && [P, Pg].some(k => gone.has(t.get(k)?.tag))) continue;
      seen.add(o.tag);
      o = t;
    }
    if (o instanceof PDFStream) o = o.dict;
    if (o instanceof PDFDict) for (const [, v] of o.entries()) todo.push(v);
    else if (o instanceof PDFArray) todo.push(...o.asArray());
  }
  for (const [ref] of ctx.enumerateIndirectObjects()) if (!seen.has(ref.tag)) ctx.delete(ref);
}

async function write(doc, pg, toPdf, o, fonts, pics) {
  const at = (lx, ly) => { const [x, y] = rot(lx, ly, o.r); return toPdf(o.x + x, o.y + y); };
  const [x0, y0] = at(0, 0), [x1, y1] = at(1, 0), rotate = PDFLib.radians(Math.atan2(y1 - y0, x1 - x0));
  const box = (x, y, w, h) => { const [px, py] = at(x, y + h); return {x: px, y: py, width: w, height: h, rotate}; };

  if (o.t === 'white') {
    pg.drawRectangle({...box(0, 0, o.w, o.h), color: rgb(o.color)});
    const c = o.pic || (o.shade && shadeCanvas(o.shade, [0, 0, 1, 1], o.w, o.h));
    if (c) pg.drawImage(await doc.embedPng(c.toDataURL()), box(0, 0, o.w, o.h));
  } else if (o.t === 'hl') pg.drawRectangle({...box(0, 0, o.w, o.h), color: rgb(o.color), blendMode: BlendMode.Multiply});
  else if (o.t === 'rect') pg.drawRectangle({...box(o.sw / 2, o.sw / 2, Math.max(0, o.w - o.sw), Math.max(0, o.h - o.sw)),
    borderColor: rgb(o.color), borderWidth: o.sw, ...(o.fill && {color: rgb(o.fill)})});
  else if (o.t === 'ellipse') {
    const [x, y] = at(o.w / 2, o.h / 2);
    pg.drawEllipse({x, y, xScale: Math.max(0, o.w - o.sw) / 2, yScale: Math.max(0, o.h - o.sw) / 2, rotate, borderColor: rgb(o.color), borderWidth: o.sw, ...(o.fill && {color: rgb(o.fill)})});
  } else if (o.t === 'img') {
    const a = assets[o.key];
    pics[o.key] ||= await (a.jpg ? doc.embedJpg(a.bytes) : doc.embedPng(a.bytes));
    pg.drawImage(pics[o.key], box(0, 0, o.w, o.h));
  } else if (isStroke(o)) {
    const c = rgb(o.color), L = PDFLib;
    pg.pushOperators(L.pushGraphicsState(), L.setStrokingRgbColor(c.red, c.green, c.blue), L.setLineWidth(o.sw),
      L.setLineCap(L.LineCapStyle.Round), L.setLineJoin(L.LineJoinStyle.Round),
      ...strokes(o).flatMap(l => l.map((q, i) => (i ? L.lineTo : L.moveTo)(...at(...q)))), L.stroke(), L.popGraphicsState());
  } else if (o.t === 'text' && o.text) {
    const F = FONTS[o.font], name = PDFFONT[F ? F.fam : o.font][(o.b ? 1 : 0) + (o.i ? 2 : 0)], bl = baseline(o), slope = Math.atan2(y1 - y0, x1 - x0), ink = rgb(o.color);
    if (o.fat) pg.pushOperators(PDFLib.pushGraphicsState(), PDFLib.setStrokingRgbColor(ink.red, ink.green, ink.blue), PDFLib.setLineWidth(o.fat * o.size), PDFLib.setTextRenderingMode(2));   // letters drawn thicker
    for (const [n, raw] of o.text.split('\n').entries()) {
      const s = raw.replace(/\t/g, '    ');
      if (!s.trim()) continue;
      for (const [k, t, i] of split(o, s)) {
        const off = i ? textWidth(o, s.slice(0, i)) : 0, start = at(off, (n * 1.2 + bl) * o.size);
        if (!t.trim()) continue;
        if (k === 'own') writeOwn(doc, pg, start, slope, o, F, t, fonts);
        else if (SCRIPTS[k]) await writeShaped(doc, pg, start, slope, o, k, t, fonts);
        else if (k === 'std') pg.drawText(t, {x: start[0], y: start[1], size: o.size, font: fonts[name] ||= await doc.embedFont(StandardFonts[name]), color: rgb(o.color), rotate});
        else {                 // letters that no font here can put into a PDF, such as emoji: a picture, with invisible text over it
          const q = clamp(1200 / (o.size * 20), 4, 10), c = document.createElement('canvas'), x = c.getContext('2d'), padX = o.size * .3, w = textWidth(o, t) + 2 * padX, h = o.size * 1.8;
          c.width = Math.ceil(w * q); c.height = Math.ceil(h * q);
          x.font = cssFont(o, o.size * q); x.fontKerning = 'none'; x.fillStyle = o.color;
          x.fillText(t, padX * q, (.3 + bl) * o.size * q);
          const b = await new Promise(r => c.toBlob(r, 'image/png'));
          pg.drawImage(await doc.embedPng(await b.arrayBuffer()), box(off - padX, (n * 1.2 - .3) * o.size, c.width / q, c.height / q));
          await writeHidden(doc, pg, start, slope, o.size, textWidth(o, t), t, fonts);
        }
      }
    }
    if (o.fat) pg.pushOperators(PDFLib.popGraphicsState());
  }
}

function writeOwn(doc, pg, [x, y], a, o, F, text, fonts) {   // text in a font that is already in the PDF, by that font's own codes
  const L = PDFLib, c = rgb(o.color);
  fonts[o.font] ||= (() => {   // the first file's fonts are already in the result; others are copied into it
    if (F.lib === docs[0].lib && F.obj instanceof PDFRef && doc.context.lookup(F.obj)) return F.obj;
    const copy = L.PDFObjectCopier.for(F.lib.context, doc.context).copy(F.obj);
    return copy instanceof PDFRef ? copy : doc.context.register(copy);
  })();
  const parts = [...text].map(ch => {
    const code = ch === ' ' ? F.spCode : F.enc.get(ch), known = code != null && (ch !== ' ' || F.sp != null);
    const move = (o.cs || 0) + (ch === ' ' ? (o.ws || 0) + (known ? 0 : spaceWidth(o, F)) : 0);
    return (known ? `<${code.toString(16).padStart(F.wide ? 4 : 2, '0')}>` : '') + (Math.abs(move) > 1e-4 ? ` ${(-move * 1000).toFixed(1)} ` : '');
  });
  pg.pushOperators(L.pushGraphicsState(), L.beginText(), L.setFillingRgbColor(c.red, c.green, c.blue), L.setFontAndSize(pg.node.newFontDictionary('Own', fonts[o.font]), o.size),
    L.setTextMatrix(Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), x, y), L.PDFOperator.of('TJ', [`[${parts.join('').replaceAll('><', '')}]`]), L.endText(), L.popGraphicsState());
}

function pagesFrom(text) {     // '1-3, 5' as page indexes; null if it can't be read
  const out = new Set(), last = S.pages.length;
  for (const part of text.split(/[,;]/).map(q => q.trim()).filter(Boolean)) {
    const m = part.match(/^(\d+)?\s*([-–])?\s*(\d+)?$/), a = +(m?.[1] || 1), b = +(m?.[3] || (m?.[2] ? last : a));
    if (!m || !(m[1] || m[3]) || a < 1 || b > last || a > b) return null;
    for (let n = a; n <= b; n++) out.add(n - 1);
  }
  return out.size ? [...out].sort((a, b) => a - b) : text.trim() ? null : S.pages.map((_, n) => n);
}
let left = [], autoName = '';  // the pages on which something hidden can't be taken out by itself
let full = null, nearly = null;   // the PDF at its full size, {key, bytes}; and one that didn't get as small as was asked, {key, file}
const flatNow = () => !$('flatRow').hidden && $('flat').checked, fullKey = chosen => JSON.stringify([chosen, flatNow()]);
async function fullPdf(chosen) {
  const key = fullKey(chosen);
  if (full?.key !== key) full = {key, bytes: await build(flatNow(), chosen.map(n => S.pages[n]))};
  return full.bytes;
}
function aimBytes(size) { const n = +$('aim').value; return n > 0 ? Math.floor(n * {kb: 1e3, mb: 1e6, pct: size / 100}[$('aimUnit').value]) : 0; }
let aimTurn = 0, aimTimer = 0;
async function aimAt(chosen) { // say what the wanted size means for this PDF
  const turn = ++aimTurn, note = $('aimNote'), on = !$('aimRow').hidden && chosen;
  if (nearly) { nearly = null; $('saveOk').textContent = 'Download'; }
  note.className = ''; note.textContent = '';
  if (!on) return;
  if (full?.key !== fullKey(chosen)) { note.textContent = 'Looking how big it is…'; await new Promise(r => setTimeout(r, 30)); if (turn !== aimTurn) return; }
  const now = (await fullPdf(chosen)).length;
  if (turn !== aimTurn) return;
  const n = aimBytes(now);
  note.textContent = `Now it is ${sizeText(now)}.` + (!n ? '' : n >= now ? ' That is small enough already.' : $('aimUnit').value === 'pct' ? ` ${+$('aim').value}% of that is ${sizeText(n)}.` : '');
}
function saveOptions() {       // keep the download window in step with the chosen pages
  const chosen = pagesFrom($('savePages').value), hidden = left.filter(n => chosen?.includes(n)), some = chosen && chosen.length < S.pages.length, same = $('saveName').value === autoName, jpg = $('saveKind').value === 'jpg';
  $('dpiRow').hidden = !jpg; $('sizeRow').hidden = jpg; $('aimRow').hidden = jpg || $('saveSize').value !== 'to';
  $('passRow').hidden = $('passNote').hidden = jpg;
  $('changeRow').hidden = $('changeNote').hidden = jpg;
  $('unlockBtn').hidden = jpg || !docs.some(d => d.pass || d.held);
  $('passNote').hidden ||= !(docs.some(d => d.pass || d.held));
  $('saveOk').disabled = !chosen;
  $('pagesBad').hidden = !!chosen;
  $('pagesBad').textContent = `Use page numbers from 1 to ${S.pages.length}, for example 1-3, 5`;
  $('flatRow').hidden = jpg || !hidden.length;   // a picture holds only what one sees
  $('flatPages').textContent = (hidden.length > 1 ? 'pages ' : 'page ') + hidden.map(n => n + 1).join(', ');
  autoName = docs[0].name.replace(/\.pdf$/i, '') + (some ? `-page${chosen.length > 1 ? 's' : ''}-${$('savePages').value.trim().replace(/[,;]\s*/g, '_')}` : '-edited');
  if (same) $('saveName').value = autoName;
  return chosen;
}
async function openSave() {
  finish();
  document.body.classList.add('busy');
  left = [];
  for (const [n, p] of S.pages.entries()) if (await leftover(p).catch(() => true)) left.push(n);
  document.body.classList.remove('busy');
  if ($('saveDlg').open) return;
  $('savePages').value = ''; $('saveKind').value = 'pdf'; full = null;
  $('savePass').value = docs[0].lockWith ?? docs.find(d => d.pass)?.pass ?? '';   // a locked PDF doesn't lose its lock unnoticed
  if ($('savePass').type === 'text') $('passShow').click();
  $('changePass').value = ''; if ($('changePass').type === 'text') $('changeShow').click();
  $('passNote').textContent = docs.some(d => d.pass) ? 'This is the password it was opened with. Clear it to save without one.' : 'It could only be changed with a password. Downloading removes that; set a password to change it below to lock it again.';
  $('pagesRow').hidden = S.pages.length < 2;
  $('saveName').value = autoName;
  aimAt(saveOptions()).catch(e => console.error(e));
  $('saveDlg').showModal();
  $('saveName').select();
}
$('unlockBtn').onclick = () => {   // drop any open or edit lock from the downloaded copy
  $('savePass').value = $('changePass').value = '';
  saveOptions();
  $('passNote').textContent = 'The downloaded copy will have no lock. Save it to apply that.';
  $('passNote').hidden = false;
};
function offer({name, blob}) {   // let the browser download it
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
async function save() {
  const b = $('saveOk'), chosen = saveOptions();
  if (!chosen || !$('saveDlg').open) return;
  if ($('saveKind').value === 'pdf') for (const id of ['savePass', 'changePass']) if (passTooLong($(id).value)) { $('passNote').textContent = 'This password is too long for a PDF.'; $('passNote').hidden = false; $(id).focus(); return; }
  const aimed = !$('aimRow').hidden;
  if (aimed && !aimBytes(1e9)) { $('aimNote').className = 'bad'; $('aimNote').textContent = 'Type the size that it may have, for example 200 KB.'; $('aim').focus(); return; }
  const ready = nearly?.file;
  b.disabled = true; b.textContent = 'Preparing…'; aimTurn++;
  await new Promise(r => setTimeout(r, 30));
  try {
    const jpg = $('saveKind').value === 'jpg', pass = jpg ? '' : $('savePass').value, change = jpg ? '' : $('changePass').value, name = $('saveName').value.trim().replace(/[\\/:*?"<>|]/g, '-') || 'edited', pages = chosen.map(n => S.pages[n]);
    const size = SIZES[$('saveSize').value], page = (n, all, round) => { b.textContent = round ? `Step ${round}` + (all > 1 ? `, page ${n} of ${all}…` : '…') : all > 1 ? `Page ${n} of ${all}…` : b.textContent; };
    let note = '', most = 0, miss = false, coarse = false;
    const pdf = async bytes => {
      if (size) { const was = bytes.length; bytes = await shrink(bytes, size, page); note = bytes.length < was * .97 ? `${sizeText(bytes.length)} instead of ${sizeText(was)}` : 'This PDF is already as small as it gets'; }
      if (aimed) {
        const was = bytes.length, r = await shrinkTo(bytes, most = aimBytes(was), page, async q => (pass || change) ? lockUp(q, pass, change) : q);
        miss = r.miss; coarse = r.dpi;
        note = `${sizeText(r.out.length)} instead of ${sizeText(was)}` + (r.dpi && r.dpi < 90 ? '. The pictures are coarse now: check that you can still read them.' : '');
        return r.out;
      }
      return (pass || change) ? lockUp(bytes, pass, change) : bytes;
    };
    const file = ready || (jpg ? await pagesAsJpg(pages, +$('saveDpi').value, name, n => page(n, pages.length))
      : {name: name + '.pdf', blob: new Blob([await pdf(await fullPdf(chosen))], {type: 'application/pdf'})});
    if (ready) file.name = name + '.pdf';
    if (miss) {
      nearly = {file};
      $('aimNote').className = 'bad';
      $('aimNote').textContent = `It can't get smaller than ${sizeText(file.blob.size)}, and you want ${sizeText(most)}. ` + (coarse ? 'Its pictures are already very coarse then.' : 'What is left is text, fonts and drawings, which stay as they are.') + (chosen.length > 1 ? ' With fewer pages it gets smaller.' : '');
      b.disabled = false; b.textContent = `Download with ${sizeText(file.blob.size)}`;
      return;
    }
    if (!jpg) docs[0].lockWith = pass;
    offer(file);
    if (note) toast(note);
    if (!jpg && chosen.length === S.pages.length) { savedState = hist[hi]; backup(); }   // a part of the pages is not the finished work
    $('saveDlg').close();
  } catch (e) {
    console.error(e);
    $('saveDlg').close();
    toast(`The file could not be written: ${e.message}`);
  }
  b.disabled = false; b.textContent = 'Download'; nearly = null;
}

/* ---------- buttons, keys, dropping files ---------- */

let pickFresh = true;
function pick(fresh) { pickFresh = fresh; $('filePdf').click(); }
$('filePdf').onchange = e => { const f = [...e.target.files]; e.target.value = ''; if (f.length) openFiles(f, pickFresh); };
$('openBtn').onclick = () => pick(true);
$('blankBtn').onclick = openBlank;
$('reopen').onclick = async () => { finish(); await backupNow(); if (!unsafe() || confirm('Open another PDF? Changes you have not downloaded will be lost.')) pick(true); };
for (const [id, n] of [['findBtn', 'find'], ['cmp', 'cmp']]) $(id).insertAdjacentHTML('afterbegin', icon(n));
$('reopen2').onclick = () => $('reopen').click();
$('undo').innerHTML = icon('undo'); $('redo').innerHTML = icon('redo'); $('zout').innerHTML = icon('minus'); $('zin').innerHTML = icon('plus'); $('pagesBtn').innerHTML = icon('pages');
$('findPrev').innerHTML = icon('up'); $('findNext').innerHTML = icon('down'); $('findClose').innerHTML = icon('cross');
$('undo').onclick = () => travel(-1);
$('redo').onclick = () => travel(1);
$('zin').onclick = () => setZoom(z * 1.2);
$('zout').onclick = () => setZoom(z / 1.2);
$('zfit').onclick = fit;
$('cmp').onclick = () => compare(!comparing());
$('pagesBtn').onclick = () => $('app').classList.toggle('nopages');
$('save').onclick = openSave;
$('saveCancel').onclick = () => $('saveDlg').close();
$('saveOk').onclick = save;
$('saveName').onkeydown = $('savePages').onkeydown = $('aim').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); save(); } };
for (const id of ['savePages', 'saveKind', 'saveSize', 'aim', 'aimUnit', 'savePass', 'flat']) $(id).oninput = $(id).onchange = () => { const chosen = saveOptions(); clearTimeout(aimTimer); aimTimer = setTimeout(() => aimAt(chosen).catch(e => console.error(e)), id === 'saveSize' ? 0 : 250); if (nearly) { nearly = null; $('saveOk').textContent = 'Download'; } };
if (innerWidth < 760) $('app').classList.add('nopages');

addEventListener('keydown', e => {
  if ($('app').hidden || document.querySelector('dialog[open]')) return;
  const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey, typing = e.target.isContentEditable || (/INPUT|SELECT|TEXTAREA/.test(e.target.tagName) && !/checkbox|radio/.test(e.target.type));
  if (mod && k === 's') { e.preventDefault(); return openSave(); }
  if (mod && (k === 'f' || k === 'h')) { e.preventDefault(); return openFind(); }
  if (crop && (k === 'escape' || k === 'enter')) { e.preventDefault(); return endCrop(k === 'enter'); }
  if (k === 'escape' && brush) return dropStyle();
  if (k === 'escape') { comparing() ? compare(false) : editing ? stopEdit() : (finish(), setTool('edit')); return; }
  if (typing) return;
  const [p, o] = selected();
  if (mod) {
    if (k === 'z') { e.preventDefault(); travel(e.shiftKey ? 1 : -1); }
    if (k === 'y') { e.preventDefault(); travel(1); }
    if (k === 'c' && o) clip = JSON.parse(JSON.stringify(o));
    if (k === 'd' && o) { e.preventDefault(); addObj(p, copyOf(o)); }
    if (k === '=' || k === '+') { e.preventDefault(); setZoom(z * 1.2); }
    if (k === '-') { e.preventDefault(); setZoom(z / 1.2); }
    if (k === '0') { e.preventDefault(); fit(); }
    return;
  }
  if (crop) return;
  if (o && (k === 'delete' || k === 'backspace')) { e.preventDefault(); return removeSel(); }
  if (o && k === 'enter' && o.t === 'text') { e.preventDefault(); return openPara(p, o) || startEdit(p, o); }
  const step = {arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1]}[k];
  if (o && step) {
    e.preventDefault();
    const [dx, dy] = rot(step[0] * (e.shiftKey ? 10 : 1), step[1] * (e.shiftKey ? 10 : 1), -p.rot);
    takeCaption(p, o);
    const list = captions(p, o), a = {...o};
    o.x += dx; o.y += dy;
    carry(list, a, o);
    drawObjs(p);
    return commit();
  }
  if (e.altKey || e.target.closest?.('button')) return;
  const t = TOOLS.find(t => t[2].toLowerCase() === k);
  if (t) { e.preventDefault(); setTool(t[0]); }
});
addEventListener('paste', e => {
  if ($('app').hidden || editing || document.querySelector('dialog[open]') || /INPUT|TEXTAREA/.test(e.target.tagName)) return;
  const f = [...e.clipboardData.files].find(f => f.type.startsWith('image/'));
  if (f) placeImage(f); else if (clip) { addObj(page(cur), copyOf(clip)); clip.x += 12; clip.y += 12; }
});
addEventListener('dragover', e => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); document.body.classList.add('over'); } });
addEventListener('dragleave', e => { if (!e.relatedTarget) document.body.classList.remove('over'); });
addEventListener('drop', async e => {
  document.body.classList.remove('over');
  if (![...e.dataTransfer.types].includes('Files')) return;
  e.preventDefault();
  const files = [...e.dataTransfer.files], pdfs = files.filter(f => f.type === 'application/pdf' || /\.pdf$/i.test(f.name)), open = !$('app').hidden;
  if (pdfs.length) await openFiles(pdfs, !open);
  else if (open && files.some(f => f.type.startsWith('image/'))) placeImage(files.find(f => f.type.startsWith('image/')));
  else if (files.some(f => f.type.startsWith('image/'))) openPhotos(files.filter(f => f.type.startsWith('image/')), true);
  else toast(open ? 'Drop a PDF to add its pages, or a picture to place it' : 'Drop a PDF or photos here');
});
addEventListener('beforeunload', e => { if (unsafe()) { backupNow(); e.preventDefault(); } });   // only while the latest change is not backed up
addEventListener('visibilitychange', () => { if (document.hidden) backupNow(); });
showRecent().catch(e => console.warn('No backups here:', e));
let resizeTimer;
addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => { if (!$('app').hidden && !editing) V.forEach(v => v.near && paint(v)); }, 200); });
