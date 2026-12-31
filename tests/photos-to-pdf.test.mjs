import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {launch, sleep} from './browser.mjs';
import {fakePhotos} from './fake-photo.mjs';

let b;
before(async () => { b = await launch({size: '1366,1000'}); await b.open('paper'); await b.run(fakePhotos); });
after(() => b.close());
const quiet = () => assert.deepEqual(b.errors.splice(0), []);

test('the sheet is found on wood, cloth, a light desk and between other things, also in a shadow', async () => {
  const r = await b.run(async () => { const o = []; for (const desk of ['wood', 'cloth', 'light', 'clutter', 'none']) for (const seed of [2, 3]) { const {c, corners} = await fakePhoto({desk, seed, w: 900, h: 1200, shade: .45}); o.push([desk, missed(findSheet(c), corners)]); } return o; });
  for (const [desk, off] of r) if (desk === 'none') assert.equal(off, null, 'there is no sheet'); else assert.ok(off != null && off < .01, `${desk}: ${off}`);
  quiet();
});

test('photos become straight, clean pages that can be read', async () => {
  const true0 = await b.run(async () => { savedState = stateNow(); const {file, corners} = await photoFile({seed: 4, w: 2250, h: 3000, shade: .4}, 'deed photo.jpg'); await openPhotos([file], true); return corners; });
  assert.ok(await b.run(q => missed(shot.corners, q), true0) < .006);
  assert.deepEqual(await b.run(() => [$('photoDlg').open, $('shotLook').value, $('photoOk').textContent, $('shots').hidden]), [true, 'paper', 'Make the page', true]);
  await b.run(() => { window.lastDoc = docs[0]; }); await b.click('#photoOk');
  await b.until(() => docs[0] !== lastDoc && hi === 0 && V.get(S.pages[0].id)?.pics);
  const [name, w, h, unsaved, kept, dark, paper, rim] = await b.run(async () => {
    const p = S.pages[0], {c, x} = await scanOf(p), d = x.getImageData(0, 0, c.width, c.height).data; let ink = 0, white = 0, n = 0;
    for (let i = 0; i < d.length; i += 4, n++) { if (d[i] < 110) ink++; if (d[i] > 245 && d[i + 2] > 240) white++; }
    let edge = 0, all = 0; for (let Y = 0; Y < c.height; Y++) for (let X = 0; X < c.width; X++) if (Math.min(X, Y, c.width - 1 - X, c.height - 1 - Y) < 8) { all++; if (d[(Y * c.width + X) * 4] < 170) edge++; }
    await backupNow();
    return [docs[0].name, p.w, p.h, unsafe(), !!(await stored('readonly', s => s('works').get(work.id))), ink / n, white / n, edge / all];
  });
  assert.equal(name, 'deed photo.pdf');
  assert.ok(Math.abs(w - 595.28) < .1 && Math.abs(h - 841.89) < .1, `${w} x ${h}`);
  assert.ok(paper > .9 && dark > .004 && dark < .06, `white ${paper}, ink ${dark}`);
  assert.ok(rim < .002, 'nothing of the table along the edges: ' + rim);
  assert.ok(kept, 'a page that is nowhere else is backed up at once');
  const read = await b.run(async () => { const w = await reader(['eng'], () => 0), r = await readPage(S.pages[0], w); w.terminate(); return r.lines.map(l => l.text).join(' | '); });
  for (const t of ['DEED OF EXAMPLE', 'Survey number', '506222', '1,25,000', '14 May 2024']) assert.ok(read.includes(t), `${t} in ${read}`);
  quiet();
});

test('several photos: corners by hand, looks, turning, removing; added to an open PDF', async () => {
  await b.open('paper');
  await b.run(async () => { const f = []; for (const [seed, desk] of [[2, 'wood'], [3, 'none'], [5, 'cloth']]) f.push((await photoFile({seed, desk, w: 900, h: 1200}, seed + '.jpg')).file); await openPhotos([...f, new File(['no picture'], 'x.heic')], false); });
  assert.deepEqual(await b.run(() => [shots.length, shots.map(s => s.look), $('photoOk').textContent, $('toast').textContent.includes('x.heic')]), [3, ['paper', 'as', 'paper'], 'Make 3 pages', true]);
  await b.click('#shots button:nth-child(2)');
  const k = await b.box('#shotBox .knob:nth-of-type(1)'), box = await b.box('#shotPic');
  await b.drag(k.cx, k.cy, box.x + box.w * .2, box.y + box.h * .1);
  const [q, look, hidden] = await b.run(() => [shot.corners[0], shot.look, $('loupe').hidden]);
  assert.ok(Math.abs(q[0] - .2) < .01 && Math.abs(q[1] - .1) < .01, String(q)); assert.deepEqual([look, hidden], ['paper', true]);
  await b.drag(box.x + box.w * .2, box.y + box.h * .1, box.x + box.w * .99, box.y + box.h * .99);
  assert.ok(await b.run(() => { const q = shot.corners; return q[0][0] + q[0][1] < 1; }), 'a corner can not cross the sheet');
  await b.click('#shotOut'); assert.equal(await b.run(() => shots.length), 2);
  await b.click('#shotTurn'); await b.run(() => { $('shotLook').value = 'bw'; $('shotLook').onchange({target: $('shotLook')}); }); await b.click('#shotAll');
  const before = await b.run(() => S.pages.length);
  await b.click('#photoOk'); await b.until(n => S.pages.length === n + 2, before);
  const r = await b.run(async () => { const out = await PDFDocument.load(await build(false)), P = out.getPages().slice(-2); return P.map(p => { const o = out.context.lookup(p.node.Resources().get(N('XObject'))), im = out.context.lookup(o.values()[0]); return [Math.round(p.getWidth()), Math.round(p.getHeight()), String(im.dict.get(N('BitsPerComponent'))), im.dict.get(N('Width')).asNumber() > im.dict.get(N('Height')).asNumber()]; }); });
  assert.deepEqual(r[0], [595, 842, '1', false]); assert.deepEqual(r[1], [842, 595, '1', true]);
  quiet();
});

test('the window fits a phone', async () => {
  await b.send('Emulation.setDeviceMetricsOverride', {width: 360, height: 700, deviceScaleFactor: 2, mobile: true});
  await b.run(async () => { const f = [(await photoFile({seed: 2, w: 900, h: 1200})).file, (await photoFile({seed: 3, w: 900, h: 1200})).file]; await openPhotos(f, false); });
  await sleep(100);
  assert.deepEqual(await b.run(() => [...document.querySelectorAll('#photoDlg button, #photoDlg select')].filter(e => { const q = e.getBoundingClientRect(); return e.offsetParent && !e.classList.contains('knob') && (q.left < 0 || q.right > innerWidth); }).map(e => e.id)), []);
  assert.ok(await b.run(() => { $('photoOk').scrollIntoView(); return $('photoOk').getBoundingClientRect().bottom <= innerHeight; }));
  await b.click('#photoCancel');
  quiet();
});
