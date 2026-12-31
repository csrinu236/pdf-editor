import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {launch, sleep} from './browser.mjs';

let b;
before(async () => { b = await launch({size: '1366,1000'}); });
after(() => b.close());

test('PDFs are read in a background thread, so that the page does not freeze', async () => {
  await b.open('paper');
  assert.deepEqual(await b.run(() => [!!drawing.worker, typeof pdfjsWorker]), [true, 'undefined']);
  assert.deepEqual(b.errors.splice(0), []);
});

test('notes inside a JPEG about its turn and colours do not count', async () => {
  const off = await b.run(async () => {
    const c = document.createElement('canvas'), x = c.getContext('2d'); c.width = 300; c.height = 200; x.fillStyle = '#fff'; x.fillRect(0, 0, 300, 200); x.fillStyle = '#c03020'; x.fillRect(10, 10, 80, 40);
    const jpg = new Uint8Array(await (await new Promise(r => c.toBlob(r, 'image/jpeg', .95))).arrayBuffer());
    const note = [0xff, 0xe1, 0, 34, ...[...'Exif\0\0MM\0*'].map(q => q.charCodeAt(0)), 0, 0, 0, 8, 0, 1, 1, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0], turned = Uint8Array.from([...jpg.slice(0, 2), ...note, ...jpg.slice(2)]);
    const im = await createImageBitmap(new Blob([turned], {type: 'image/jpeg'})), d = await PDFDocument.create(), p = d.addPage([300, 200]);
    p.drawImage(await d.embedJpg(turned), {x: 0, y: 0, width: 300, height: 200});
    const pg = await (await openPdf({data: await d.save()})).getPage(1), out = document.createElement('canvas'); out.width = 300; out.height = 200;
    await pg.render({canvasContext: out.getContext('2d'), viewport: pg.getViewport({scale: 1})}).promise;
    const A = x.getImageData(0, 0, 300, 200).data, B = out.getContext('2d').getImageData(0, 0, 300, 200).data;
    return [im.width, A.reduce((n, v, i) => n + Math.abs(v - B[i]), 0) / A.length];
  });
  assert.equal(off[0], 200, 'the sample does have the note');
  assert.ok(off[1] < 1, String(off[1]));
});

test('without background threads it still works', async () => {
  await b.go(); await b.run(() => { window.Worker = class { constructor() { throw Error('not allowed'); } }; });
  await b.open('deed');
  assert.deepEqual(await b.run(() => [!!drawing.worker, typeof pdfjsWorker]), [false, 'object']);
  assert.ok((await b.result())[0].letters.includes('DEEDOFEXAMPLE'));
});

test('opening another file while the pages of this one are still being drawn', async () => {
  await b.open('scan');
  await b.run(() => { window.mixed = 0; const doc = docs[0], id = S.pages[0].id, slow = pagesOf; pagesOf = async (...a) => { const r = await slow(...a); await new Promise(r => setTimeout(r, 200)); return r; }; window.watch = setInterval(() => { mixed += docs[0] !== doc && S.pages[0].id === id; }, 5); });
  await b.open('deed');
  assert.equal(await b.run(() => { clearInterval(watch); return mixed; }), 0, 'old pages never belong to the new file');
  for (const name of ['photo', 'lines', 'deed']) {
    await b.run(() => { for (const v of V.values()) { v.scale = 0; v.lines = null; paint(v); } });
    await b.open(name);
    assert.deepEqual(await b.run(() => [docs.length, S.pages.length === docs[0].pdf.numPages, V.size === S.pages.length]), [1, true, true]);
  }
  await b.run(() => new Promise(r => setTimeout(r, 300)));
  assert.ok(await b.run(() => V.get(S.pages[0].id).lines.some(l => l.text.includes('DEED OF EXAMPLE'))));
  assert.deepEqual(b.errors.splice(0), []);
});
