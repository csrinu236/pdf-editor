import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {launch, pdf} from './browser.mjs';

let b;
before(async () => { b = await launch(); });
after(() => b.close());
const squeeze = s => s.replace(/\s/g, '');

test('old text is taken out of the file, and nothing else', async () => {
  for (const name of ['deed', 'lines', 'rotated']) {
    await b.open(name);
    const before = (await b.result())[0].letters;
    const gone = await b.run(() => { const p = S.pages[0], v = V.get(p.id), out = []; v.lines.forEach((L, i) => { if (i % 3 === 0) { const o = textFor(p, i); o.text = ''; p.objs.push(o); out.push(L.text); } }); drawObjs(p); commit(); return out; });
    const after = (await b.result())[0].letters;
    assert.equal(before.length - after.length, squeeze(gone.join('')).length, name);
    for (const t of gone) if (before.split(squeeze(t)).length === 2) assert.ok(!after.includes(squeeze(t)), `${name}: "${t}" is still inside`);
  }
});

test('new text is real text in the file, and no question is asked', async () => {
  await b.open('deed');
  await b.line('Survey number'); await b.type('Boundary'); await b.key('Escape');
  await b.click('#save'); await b.until(() => $('saveDlg').open);
  assert.equal(await b.run(() => $('flatRow').hidden), true);
  await b.click('#saveCancel');
  const [p] = await b.result();
  assert.ok(p.letters.includes('Boundary123/45gypqBoundary(east)') || p.letters.split('Boundary').length === 3, p.text);
  assert.ok(!p.letters.includes('Surveynumber'));
  assert.equal(p.pictures, 0);
});

test('white-out removes the text under it; a page can be saved as a picture', async () => {
  await b.open('deed');
  await b.click('[data-tool=white]');
  const l = await b.box('#pages .line[data-n="1"]');
  await b.drag(l.x - 3, l.y - 1, l.x + l.w + 3, l.y + l.h);
  assert.ok(!(await b.result())[0].letters.includes('ThisDeedofExample'));
  await b.click('#save'); await b.until(() => $('saveDlg').open);
  assert.equal(await b.run(() => $('flatRow').hidden), true, 'nothing is left under it');
  await b.click('#saveCancel');
  await b.click('[data-tool=white]');
  const t = await b.box('#pages .line[data-n="0"]');   // the title, with a line under it that can't be taken out
  await b.drag(t.x - 3, t.y - 1, t.x + t.w + 3, t.y + t.h + 3);
  await b.click('#save'); await b.until(() => $('saveDlg').open);
  assert.deepEqual(await b.run(() => [$('flatRow').hidden, $('flatPages').textContent]), [false, 'page 1']);
  await b.click('#saveCancel');
  const flat = await b.result(true);
  assert.deepEqual([flat[0].letters, flat[0].pictures], ['', 1]);
  assert.ok(flat[1].letters.startsWith('Pagetwo'));
});

test('pages: rotate, duplicate, delete, add, move, and other files', async () => {
  await b.open('deed');
  await b.line('Survey number'); await b.type('Plot names'); await b.key('Escape');
  await b.run(() => { pageAct(S.pages[1].id, 'turn'); pageAct(S.pages[0].id, 'copy'); });
  await b.run(() => { pickFresh = false; });
  await b.give('#filePdf', pdf('rotated'));
  await b.until(() => S.pages.length === 4);
  await b.click('#addBlank'); await b.until(() => S.pages.length === 5);
  await b.run(() => pageAct(S.pages[0].id, 'down'));
  const r = await b.result(), blank = r.findIndex(p => !p.letters);
  assert.equal(r.length, 5);
  assert.equal(r.filter(p => p.letters.includes('Plotnames')).length, 2);
  assert.equal(r.filter(p => p.letters.includes('Surveynumber')).length, 0);
  assert.equal(r.filter(p => p.rotate === 90).length, 2);
  assert.ok(blank >= 0);
  assert.deepEqual(b.errors.splice(0), []);
});

test('drawings, highlights, pictures and text that the built-in fonts lack', async () => {
  await b.open('rotated');
  await b.run(() => {
    const p = S.pages[0];
    for (const [t, x] of [['rect', 60], ['ellipse', 120], ['arrow', 180], ['line', 240], ['hl', 300], ['pen', 360], ['tick', 420], ['cross', 480]]) p.objs.push(shapeFrom(p, t, [x, 300], [x + 40, 340], [[x, 300], [x + 20, 320], [x + 40, 340]]));
    drawObjs(p); commit();
  });
  const r = await b.result();
  assert.ok(r[0].letters.includes('Textonasidewayspage'));
  assert.deepEqual(b.errors.splice(0), []);
});
