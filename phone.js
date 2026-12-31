'use strict';
/* What phones and tablets need: zooming with two fingers, text big enough to edit, and room for the keyboard. */

const finger = matchMedia('(pointer:coarse)'), narrow = matchMedia('(max-width:760px)');

function zoomTo(n, x, y) {     // zoom around a point of the window: what is there stays there. Text that is being typed stays open.
  const v = [...V.values()].map(v => [v, v.sheet.getBoundingClientRect()]).sort(([, a], [, b]) => Math.max(a.top - y, y - a.bottom, 0) - Math.max(b.top - y, y - b.bottom, 0))[0];
  if (!v) return;
  const [{sheet}, b] = v, fx = (x - b.left) / b.width, fy = (y - b.top) / b.height;
  z = clamp(n, .25, 6);
  for (const p of S.pages) {
    const v = V.get(p.id);
    v.k = z;
    sizeSheet(p, v.sheet, z);
    if (editing?.p === p && editing.para) drawPara(editing.para);
    else if (editing?.p === p) { editing.e.style.transform = seat(editing.o); redrawAround(p, editing.o, editing.e); } else drawObjs(p);
    if (v.near) paint(v);
  }
  bar();
  const a = sheet.getBoundingClientRect();
  view.scrollLeft += a.left + fx * a.width - x;
  view.scrollTop += a.top + fy * a.height - y;
}

/* ---------- two fingers ---------- */

let pinch = null;              // {d, x, y, k, X, Y}: how far apart the fingers were and where; how much bigger it is now and where they are
const spread = t => ({d: Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY), x: (t[0].clientX + t[1].clientX) / 2, y: (t[0].clientY + t[1].clientY) / 2});
view.addEventListener('touchstart', e => {
  if (e.touches.length !== 2 || !S.pages.length) return;
  e.preventDefault();
  dropDrag();                  // the first finger may have begun to draw
  const s = spread(e.touches);
  pinch = {...s, k: 1, X: s.x, Y: s.y, on: new Set([...e.touches].map(t => t.target))};
  for (const n of pinch.on) for (const [t, f] of FOLLOW) n.addEventListener(t, f, {passive: false});   // on the elements themselves: an element that was redrawn since no longer tells the page around it
}, {passive: false});
function spreading(e) {
  if (!pinch || e.touches.length !== 2) return;
  e.preventDefault();
  const s = spread(e.touches), b = pagesEl.getBoundingClientRect();
  if (!pinch.at) { pinch.at = [pinch.x - b.left, pinch.y - b.top]; pagesEl.style.transformOrigin = pinch.at.map(q => q + 'px').join(' '); }
  Object.assign(pinch, {k: clamp(z * s.d / pinch.d, .25, 6) / z, X: s.x, Y: s.y});
  pagesEl.style.transform = `translate(${s.x - pinch.x}px,${s.y - pinch.y}px) scale(${pinch.k})`;   // quick while the fingers move; drawn sharp when they are lifted
}
function lift() {
  if (!pinch) return;
  const {k, x, y, X, Y, on} = pinch;
  pinch = null;
  for (const n of on) for (const [t, f] of FOLLOW) n.removeEventListener(t, f);
  pagesEl.style.transform = pagesEl.style.transformOrigin = '';
  zoomTo(z * k, x, y);
  view.scrollLeft += x - X; view.scrollTop += y - Y;
}
const FOLLOW = [['touchmove', spreading], ['touchend', lift], ['touchcancel', lift]];

/* ---------- tapping and typing ---------- */

function nearLine(sheet, x, y) {   // a finger covers more than a line of small text: the line next to it is meant
  let best = null, off = 14;
  for (const l of sheet.querySelectorAll('.line')) {
    const b = l.getBoundingClientRect(), d = Math.hypot(Math.max(b.left - x, x - b.right, 0), Math.max(b.top - y, y - b.bottom, 0));
    if (d < off) { off = d; best = l; }
  }
  return best;
}
const placeNow = () => editing.para ? caretBox(editing.para) : editing.e.getBoundingClientRect();   // where one types
function legible() {           // zoom in on the text that is being typed, if it is too small to read
  if (!editing || !finger.matches) return;
  const {o} = editing, b = placeNow();
  if (o.size * z < 14) zoomTo(17 / o.size, b.left, b.top + b.height / 2);
  inSight();
}
function inSight() {           // keep it above the keyboard, and its beginning on the screen
  if (!editing) return;
  const b = placeNow(), w = view.getBoundingClientRect();
  if (b.top < w.top + 8 || b.bottom > w.bottom - 8) view.scrollTop += b.top - w.top - Math.max(8, (w.height - b.height) / 3);
  if (b.left < w.left || (b.left > w.right - 60)) view.scrollLeft += b.left - w.left - 16;
}
if (window.visualViewport) visualViewport.addEventListener('resize', () => {   // the keyboard comes or goes
  if (!finger.matches || visualViewport.scale > 1.01) return;
  document.body.style.height = visualViewport.height + 'px';
  scrollTo(0, 0);
  inSight();
});
thumbsEl.addEventListener('click', e => { if (narrow.matches && !e.target.closest('button')) $('app').classList.add('nopages'); });   // the pages cover the document there

/* ---------- opened from a web server: can be put on the home screen, and then works without the internet ---------- */

if (location.protocol === 'https:' || location.hostname === 'localhost') {
  document.head.insertAdjacentHTML('beforeend', '<link rel="manifest" href="manifest.webmanifest">');
  navigator.serviceWorker?.register('sw.js').catch(e => console.warn('Will not work without the internet:', e.message));
}
