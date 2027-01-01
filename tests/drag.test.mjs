import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {launch, sleep} from './browser.mjs';

let b;
const ROWS = ['the office is open on all days of the week from ten in the morning and', 'every person has to bring the original papers with one copy of each of', 'them before the date'];
const setup = ROWS => {
  window.t_page = async (rot = 0) => {
    const d = await PDFDocument.create(), p = d.addPage([595, 842]), n = await d.embedFont('Times-Roman'), h = await d.embedFont('Helvetica-Bold'), line = (x, y, X, Y, t = 1) => p.drawLine({start: {x, y}, end: {x: X, y: Y}, thickness: t});
    p.drawText('THE TITLE', {x: 240, y: 780, size: 16, font: h}); line(240, 777, 240 + h.widthOfTextAtSize('THE TITLE', 16), 777);
    ROWS.forEach((t, i) => p.drawText(t, {x: 60, y: 740 - i * 15, size: 12, font: n})); p.drawText('A single line', {x: 60, y: 680, size: 12, font: h});
    for (const y of [650, 625, 600]) line(60, y, 400, y); for (const x of [60, 200, 400]) line(x, 650, x, 600);
    p.drawText('Name', {x: 66, y: 633, size: 12, font: n}); p.drawText('Sample Person', {x: 206, y: 633, size: 12, font: n}); p.drawText('The end', {x: 60, y: 570, size: 12, font: n});
    p.drawRectangle({x: 60, y: 400, width: 60, height: 20, color: PDFLib.rgb(.8, .9, 1)}); if (rot) p.setRotation(PDFLib.degrees(rot));
    savedState = S.pages.length ? stateNow() : ''; window.lastDoc = docs[0]; pickFresh = true; await openFiles([new File([await d.save()], 'v.pdf')], true);
  };
  window.t_file = async () => { const pg = await (await openPdf({data: await build(false)})).getPage(1); return {text: (await pg.getTextContent()).items.filter(i => i.str.trim()).map(i => [i.str.trim(), Math.round(i.transform[4]), Math.round(842 - i.transform[5])]), pg}; };
};
before(async () => { b = await launch({size: '1366,1000'}); await b.run(setup, ROWS); });
after(() => b.close());
const quiet = () => assert.deepEqual(b.errors.splice(0), []), file = () => b.run(async () => (await t_file()).text), of = (list, s) => list.filter(t => t[0].startsWith(s)).map(t => t.slice(1));
const open = async rot => { await b.run(r => t_page(r), rot || 0); await b.until(() => docs[0] !== lastDoc && hi === 0 && V.get(S.pages[0].id)?.pics && V.get(S.pages[0].id).canvas); };
const where = s => b.run(s => { view.scrollTop = 0; const p = S.pages[0], v = V.get(p.id), n = v.lines.findIndex(L => L.text.startsWith(s)), o = p.objs.find(o => o.text?.startsWith(s)), e = o ? v.objsEl.querySelector(`[data-id="${o.id}"]`) : v.linesEl.querySelector(`[data-n="${n}"]`); if (e.getBoundingClientRect().bottom > 850) e.scrollIntoView({block: 'center'}); const r = e.getBoundingClientRect(); return [r.x + Math.min(30, r.width / 2), r.y + r.height / 2]; }, s);
const pull = async (s, dx, dy) => { const [x, y] = await where(s), z = await b.run(() => window.z ?? V.get(S.pages[0].id).k); await b.drag(x, y, x + dx * z, y + dy * z); await sleep(60); };
const near = (a, b, by = 1.5) => assert.ok(a.length === b.length && a.every((q, i) => q.every((n, k) => Math.abs(n - b[i][k]) <= by)), JSON.stringify(a) + ' is not ' + JSON.stringify(b));

test('one line, without changing it first', async () => {
  await open(); await pull('A single', 100, 40);
  near(of(await file(), 'A single'), [[160, 202]]); assert.equal(await b.run(() => hi), 1); assert.ok(await b.run(() => selected()[1]?.text === 'A single line'), 'it stays selected, as anything that was dragged');
  await b.key('Escape'); await pull('A single', -50, 0); near(of(await file(), 'A single'), [[110, 202]]);
  const [x, y] = await where('A single'); await b.click(x, y); await b.until(() => editing); await b.key('End'); await b.type('s'); await b.key('Escape'); await b.key('Escape'); near(of(await file(), 'A single lines'), [[110, 202]]);
  await b.key('z', {ctrl: true}); await b.key('z', {ctrl: true}); await b.key('z', {ctrl: true}); near(of(await file(), 'A single'), [[60, 162]]); assert.equal(await b.run(() => S.pages[0].objs.length), 0);
  quiet();
});

test('a paragraph goes as a whole, and stays one', async () => {
  await open(); await pull('every person', 30, 200);
  const now = await file(); near([...of(now, 'the office'), ...of(now, 'every'), ...of(now, 'them before')], [[90, 302], [90, 317], [90, 332]]);
  assert.equal((await file()).filter(t => ROWS.some(r => r.startsWith(t[0].slice(0, 12)))).length, 3, 'and nothing of it is left behind');
  const [x, y] = await where('the office'); await b.click(x, y); await b.until(() => editing?.para); assert.equal(await b.run(() => editing.para.rows.length), 3);
  await b.key('End'); await b.type('x'); await b.key('Backspace'); await b.key('Escape'); await b.key('Escape'); await sleep(60); near((await file()).filter(t => t[2] > 295 && t[2] < 345).map(t => t.slice(1)), [[90, 302], [90, 317], [90, 332]]);   // with its original words again it stays here
  assert.equal((await file()).filter(t => t[2] > 90 && t[2] < 140).length, 0); await b.click(x, y); await b.until(() => editing?.para);
  await b.run(() => { editing.para.caret = [0, 0]; putCaret(editing.para); }); await b.type('first of all please note that '); await b.key('Escape'); await b.key('Escape'); await sleep(80);
  const t = (await file()).filter(t => t[2] > 295 && t[2] < 345).sort((a, b) => a[2] - b[2]); assert.deepEqual([...new Set(t.map(q => q[2]))], [302, 317, 332]); assert.ok(t.every(q => q[1] >= 89)); assert.ok(t[0][0].startsWith('first of all'));
  assert.equal(t.map(q => q[0]).join(' ').replace(/\s+/g, ' '), 'first of all please note that ' + ROWS.join(' '));
  await pull('first of', 0, 100); near([[...new Set((await file()).filter(t => t[2] > 380 && t[2] < 450).map(q => q[2]))].sort()], [[402, 417, 432]]);   // again, after it was changed
  quiet();
});

test('the line under a title goes along; the lines of a table stay', async () => {
  const lines = () => b.run(async () => { const {pg} = await t_file(), c = document.createElement('canvas'), vp = pg.getViewport({scale: 2}); c.width = vp.width; c.height = vp.height; await pg.render({canvasContext: c.getContext('2d'), viewport: vp}).promise;
    const dark = (x, y) => { const d = c.getContext('2d').getImageData(x * 2, y * 2 - 3, 1, 7).data; let n = 0; for (let i = 0; i < 28; i += 4) if (d[i] < 128) n++; return n > 0; }; return {old: dark(270, 65), now: dark(310, 315), cell: dark(100, 192), cell2: dark(100, 217)}; });
  await open(); assert.deepEqual(await lines(), {old: true, now: false, cell: true, cell2: true});
  await pull('THE TITLE', 40, 250); assert.deepEqual(await lines(), {old: false, now: true, cell: true, cell2: true}); near(of(await file(), 'THE TITLE'), [[280, 312]]);
  assert.equal(await b.run(async () => leftover(S.pages[0])), false, 'nothing is left that only a picture of the page would remove');
  await pull('Name', 0, 25); near(of(await file(), 'Name'), [[66, 234]]); near(of(await file(), 'Sample'), [[206, 209]]); assert.ok((await lines()).cell2);
  await pull('THE TITLE', -40.2, -250.2); await b.key('Escape'); assert.deepEqual(await b.run(() => { const p = S.pages[0]; return [Object.keys(p.moved).length, p.objs.filter(o => o.block != null || o.text === 'THE TITLE').length]; }), [1, 0], 'close to its place it is as if it had never been moved');
  near(of(await file(), 'THE TITLE'), [[240, 62]]); assert.ok((await lines()).old, 'back again, with its line');
  await pull('THE TITLE', 40, 250); await b.key('Escape'); const [x, y] = await b.run(() => { const r = document.querySelector('#pages .o.line').getBoundingClientRect(); return [r.x + 60, r.y]; }), k = await b.run(() => z); await b.drag(x, y, x, y - 100 * k); await sleep(60);
  near(of(await file(), 'THE TITLE'), [[280, 212]]);   // also when one takes it by its line
  quiet();
});

test('a changed paragraph goes as a whole too; a piece that is selected goes alone', async () => {
  await open(); const [x, y] = await where('every person'); await b.click(x, y); await b.until(() => editing?.para); await b.key('Home'); await b.type('Yes, '); await b.key('Escape'); await b.key('Escape'); await sleep(60);
  assert.equal(await b.run(() => sel), null); await pull('Yes, every', 0, 200); let t = await file(); near([...of(t, 'the office'), ...of(t, 'them') ], [[60, 302], [60, 332]], 2.5); assert.ok(t.some(q => q[2] === 317 && q[0].startsWith('Yes, every')));
  await b.run(() => { const o = S.pages[0].objs.find(o => o.text?.startsWith('the office')); select(o.id); props(); }); await pull('the office', 0, -60); t = await file(); near(of(t, 'the office'), [[60, 242]]); assert.ok(t.some(q => q[2] === 317 && q[0].startsWith('Yes, every')), 'the others stay');
  quiet();
});

test('with what moves below a longer paragraph, after a reload, on a turned page, and as a copy of the page', async () => {
  await open(); await pull('The end', 200, 30);
  const before = of(await file(), 'The end'); near(before, [[260, 302]]);
  const [x, y] = await where('the office'); await b.click(x, y); await b.until(() => editing?.para); await b.run(() => { editing.para.caret = [0, 0]; putCaret(editing.para); }); await b.type('so many words are written here that this gets longer by a line, and by some more words of the next, '); await b.key('Escape'); await b.key('Escape'); await sleep(150);
  await b.click('#toast button'); await b.until(() => S.pages[0].down); await b.until(() => V.get(S.pages[0].id).canvas && V.get(S.pages[0].id).lines && V.get(S.pages[0].id).pics); const d = await b.run(() => S.pages[0].down[0].d);
  near(of(await file(), 'The end'), [[260, 302 + d]]); near(of(await file(), 'A single'), [[60, 162 + d]]); assert.deepEqual(await b.run(() => { const p = S.pages[0], v = V.get(p.id), n = v.lines.findIndex(L => L.text === 'The end'); return p.moved[n].map(Math.round); }), [200, 30], 'it is as far from its place as before');
  await b.run(() => writeBackup()); const id = await b.run(() => work.id); await b.go(); await b.run(setup, ROWS); await b.run(id => openWork(id), id); await b.until(() => S.pages.length && V.get(S.pages[0].id)?.pics);
  await pull('The end', -200, 0); near(of(await file(), 'The end'), [[60, 302 + d]]); await b.run(() => pageAct(S.pages[0].id, 'copy')); await sleep(200); const two = await b.result(); assert.equal(two.length, 2); assert.equal(two[0].text, two[1].text);
  await open(); await pull('The end', 200, -187); near(of(await file(), 'The end'), [[260, 85]]); const longer = async () => { const [x, y] = await where('the office'); await b.click(x, y); await b.until(() => editing?.para); await b.run(() => { editing.para.caret = [0, 0]; putCaret(editing.para); }); await b.type('so many words are written here that this gets longer by a line, and by some more words of the next, '); await b.key('Escape'); await b.key('Escape'); await sleep(150); await b.click('#toast button'); await b.until(() => S.pages[0].down); await b.until(() => V.get(S.pages[0].id).canvas && V.get(S.pages[0].id).lines && V.get(S.pages[0].id).pics); };
  await longer(); near(of(await file(), 'The end'), [[260, 85]]); const [far, d2, rows] = await b.run(async () => { const p = S.pages[0], v = V.get(p.id), n = v.lines.findIndex(L => L.text === 'The end'), q = parasOf(v.lines, (await marksFor(p)).rules, p).find(q => q.id === n); return [p.moved[n], p.down[0].d, q.rows.map(w => [w.s0, w.t])]; });
  assert.ok(d2 > 10); near([far], [[200, -187 - d2]]); near(rows, [[260, 85]]);   // its place in the PDF went down, it did not: it is still found where it is
  for (const [rot, dx, dy] of [[90, 0, 100], [180, -50, -60], [270, 100, 0]]) {
    await open(rot); const was = of(await file(), 'A single')[0]; await pull('A single', dx, dy); const now = of(await file(), 'A single')[0], on = {90: [dy, -dx], 180: [-dx, -dy], 270: [-dy, dx]}[rot]; near([now], [[was[0] + on[0], was[1] + on[1]]]);
  }
  quiet();
});

test('a finger rests on text and drags it; one that moves at once scrolls', async t => {
  const c = await launch({size: '420,860'}); t.after(() => c.close()); await c.send('Emulation.setTouchEmulationEnabled', {enabled: true, maxTouchPoints: 2}); await c.send('Emulation.setDeviceMetricsOverride', {width: 400, height: 800, deviceScaleFactor: 2, mobile: true}); await c.go(); await c.run(setup, ROWS);
  await c.run(() => t_page()); await c.until(() => hi === 0 && V.get(S.pages[0].id)?.pics && V.get(S.pages[0].id).canvas);
  const touch = (type, ...at) => c.send('Input.dispatchTouchEvent', {type, touchPoints: at.map(([x, y], id) => ({x, y, id}))}), k = await c.run(() => z), spotOf = s => c.run(s => { const v = V.get(S.pages[0].id), n = v.lines.findIndex(L => L.text.startsWith(s)), e = v.linesEl.querySelector(`[data-n="${n}"]`); if (e.getBoundingClientRect().top < 200 || e.getBoundingClientRect().bottom > 650) e.scrollIntoView({block: 'center'}); const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }, s);
  let [x, y] = await spotOf('every person'); await touch('touchStart', [x, y]); await sleep(450); assert.equal(await c.run(() => document.querySelectorAll('.line.held').length), 3, 'one sees what will move');
  for (let i = 1; i <= 8; i++) { await touch('touchMove', [x, y + i * 10]); await sleep(16); } await touch('touchEnd'); await sleep(150);
  const by = await c.run(() => Object.values(S.pages[0].moved || {})[0]); assert.ok(by && Math.abs(by[1] - 80 / k) < 2, 'it went along with the finger: ' + by); assert.equal(await c.run(() => S.pages[0].objs.length), 3);
  const finger = async (x, y, dy, rest) => { const t = Date.now() / 1000, send = (type, i) => c.send('Input.dispatchTouchEvent', {type, timestamp: t + (i && rest / 1000) + i * .016, touchPoints: type === 'touchEnd' ? [] : [{x, y: y + dy * i / 8, id: 0}]}); await send('touchStart', 0); await sleep(rest); for (let i = 1; i <= 8; i++) { await send('touchMove', i); await sleep(16); } await send('touchEnd', 9); await sleep(200); }, state = () => c.run(() => JSON.stringify([S.pages[0].moved, S.pages[0].objs, hi])), top = () => c.run(() => view.scrollTop), onIt = async () => { for (let a = -1, b; a !== (b = await top()); a = b) await sleep(120); return c.run(() => { const e = document.querySelector('#pages .o.text'); if (e.getBoundingClientRect().top < 200 || e.getBoundingClientRect().bottom > 650) e.scrollIntoView({block: 'center'}); const r = document.querySelector('#pages .o.text').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }); };   // once the page has come to rest
  await c.run(() => { select(null); zoomTo?.(z * 2); }); await sleep(300); let at = await onIt(), before = await state(), t0 = await top(); await finger(at[0] > 380 ? 200 : at[0], at[1], -90, 0); assert.equal(await state(), before, 'text that was moved scrolls as well'); assert.ok(await top() > t0 + 40, 'the page went along: ' + [t0, await top()]);
  at = await onIt(); await finger(at[0] > 380 ? 200 : at[0], at[1], 60, 450); assert.notEqual(await state(), before, 'and after a rest it is moved again'); assert.equal(await c.run(() => Object.keys(S.pages[0].moved).length), 1); assert.equal(await c.run(() => new Set(S.pages[0].objs.map(o => Math.round(o.x))).size), 1, 'as a whole');
  await c.run(() => { select(null); fit(); view.scrollTop = 0; }); await sleep(200); at = await onIt(); await touch('touchStart', at); await touch('touchEnd'); await c.until(() => editing?.para); await c.run(() => { finish(); select(null); });
  const under = ([x, y]) => c.run(([x, y]) => document.elementFromPoint(x, y).className, [x, y]);
  [x, y] = await spotOf('A single'); assert.equal(await under([x, y]), 'line'); await touch('touchStart', [x, y]); await sleep(450); await touch('touchEnd'); await c.until(() => editing); await c.run(() => { finish(); select(null); }); assert.equal(await c.run(() => document.querySelectorAll('.held').length), 0, 'nothing stays marked');
  [x, y] = await spotOf('A single'); await touch('touchStart', [x, y]); await sleep(450); assert.equal(await c.run(() => document.querySelectorAll('.held').length), 1); await touch('touchStart', [x, y], [x + 60, y]); await sleep(60); assert.equal(await c.run(() => document.querySelectorAll('.held').length), 0, 'a second finger ends it'); await touch('touchEnd'); await sleep(200);
  [x, y] = await spotOf('A single'); const was = await c.run(() => hist.length); await c.run(() => { window.t_count = []; view.addEventListener('pointermove', () => t_count.push(S.pages[0].objs.length)); }); const count = await c.run(() => S.pages[0].objs.length); await finger(x, y, -96, 0); assert.ok(await c.run(n => t_count.length > 0 && t_count.every(k => k === n), count), 'not even for a moment'); assert.equal(await c.run(() => hist.length), was, 'nothing was moved');
  assert.deepEqual(c.errors, []);
});

test('other text comes to the place from which something was dragged: both are there, on the screen and in the file', async () => {
  const ink = s => b.run(async s => { const {pg, text} = await t_file(), q = text.find(t => t[0].startsWith(s)), vp = pg.getViewport({scale: 2}), c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height; await pg.render({canvasContext: c.getContext('2d'), viewport: vp}).promise; const d = c.getContext('2d').getImageData(q[1] * 2, q[2] * 2 - 18, 80, 22).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 128) n++; return n; }, s);
  const shown = async s => { const [x, y] = await where(s); return (await b.look({x: x - 30, y: y - 10, width: 60, height: 20})).dark; };
  await open(); const full = await ink('Name'), dark = await shown('Name'); await pull('A single', 250, -70); await pull('THE TITLE', 0, 420);   // the table will come to where the line was
 
  const [x, y] = await where('them before'); await b.click(x, y); await b.until(() => editing?.para); await b.run(() => { const M = editing.para; M.caret = [0, M.chars.length]; putCaret(M); }); await b.key('Delete'); await b.key('Escape'); await b.key('Escape'); await sleep(150);
  await b.click('#toast.show.asks button'); await b.until(() => S.pages[0].down); await b.until(() => V.get(S.pages[0].id).canvas && V.get(S.pages[0].id).lines && V.get(S.pages[0].id).pics);
  const t = await file(); assert.equal(of(t, 'A single').length, 1); assert.equal(of(t, 'THE TITLE').length, 1); assert.equal(of(t, 'Name').length, 1); assert.ok(of(t, 'The end')[0][1] < 250, 'it went up'); assert.ok(!t.some(q => q[0].startsWith('the office')));
  const [now, seen] = [await ink('Name'), await shown('Name')]; assert.ok(Math.abs(now - full) < full * .2, `in the file: ${now}, before ${full}`); assert.ok(Math.abs(seen - dark) < dark * .2, `on the screen: ${seen}, before ${dark}`);
  const steps = await b.run(() => hi); for (let i = 0; i < steps; i++) { await b.key('z', {ctrl: true}); await sleep(60); }
  assert.deepEqual(await b.run(() => { const p = S.pages[0]; return [hi, p.objs.length, p.moved ?? null, p.down ?? null]; }), [0, 0, null, null], 'undo leads all the way back');
  assert.equal(steps, 4, 'two drags, one change, one move of the rest');
  for (let i = 0; i < steps; i++) { await b.key('z', {ctrl: true, shift: true}); await sleep(60); } assert.deepEqual((await file()).sort(), t.sort(), 'and redo forward again');
  quiet();
});

test('dragged over the edge; before the page is fully looked at; an added text, also on an empty page', async () => {
  await open(); await pull('A single', -300, 0); const [x0, x1] = await b.run(() => boxOf(selected()[1]).filter((q, i) => i % 2 === 0)); assert.ok(x0 < 0 && x1 > 10 && x1 < 20, 'some of it can still be grabbed: ' + [x0, x1]);
  await open(); await b.run(() => { V.get(S.pages[0].id).rules = null; window.t_marks = marksOf; marksOf = async (...a) => { await new Promise(r => setTimeout(r, 500)); return t_marks(...a); }; });
  await pull('every person', 30, 200); assert.equal(await b.run(() => S.pages[0].moved), undefined); await b.until(() => S.pages[0].moved); await b.run(() => { marksOf = t_marks; }); await sleep(60);
  const t = await file(); near([...of(t, 'the office'), ...of(t, 'every'), ...of(t, 'them before')], [[90, 302], [90, 317], [90, 332]]);
  const add = i => b.run(i => { const p = S.pages[i]; p.objs.push({id: 'mine' + i, t: 'text', x: 60, y: 300, r: 0, text: 'my own text', font: 'Helvetica', size: 14, b: false, i: false, color: '#000000'}); drawObjs(p); commit(); const e = document.querySelector(`#pages [data-id="mine${i}"]`); e.scrollIntoView({block: 'center'}); const r = e.getBoundingClientRect(); return [r.x + 20, r.y + r.height / 2]; }, i);
  await b.click('#addBlank'); await b.until(() => S.pages.length === 2); await sleep(200);
  for (const i of [0, 1]) { const [x, y] = await add(i), k = await b.run(() => z); await b.run(i => { V.get(S.pages[i].id).rules = null; }, i); await b.drag(x, y, x + 50 * k, y + 40 * k); await sleep(60); near([await b.run(i => { const o = S.pages[i].objs.find(o => o.id === 'mine' + i); return [o.x, o.y]; }, i)], [[110, 340]]); }
  quiet();
});
