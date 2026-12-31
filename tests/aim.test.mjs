import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {launch} from './browser.mjs';

let b;
before(async () => { b = await launch({size: '1366,1000'}); await b.run(() => {
  window.offered = []; offer = f => offered.push(f);
  // scanned pages: letters, uneven light and grain; two: only black and white, as from an office scanner
  window.t_scan = async (pages, two) => {
    const d = await PDFDocument.create(), W = 1654, H = 2339, c = document.createElement('canvas'), x = c.getContext('2d', {willReadFrequently: true}); c.width = W; c.height = H;
    for (let n = 0, s = 9; n < pages; n++) {
      const g = x.createLinearGradient(0, 0, W, H); g.addColorStop(0, '#efeee9'); g.addColorStop(1, '#d2d2cd'); x.fillStyle = two ? '#fff' : g; x.fillRect(0, 0, W, H); x.fillStyle = '#1d1d24';
      for (let i = 0; i < 44; i++) { x.font = `${i % 6 ? '' : 'bold '}30px "Liberation Serif",serif`; x.fillText(`${n}.${i} Bring the original papers and one copy of each to the office before the date in this letter`, 150, 150 + i * 47); }
      const im = x.getImageData(0, 0, W, H), q = im.data;
      for (let i = 0; i < q.length; i += 4) { s = s * 16807 % 2147483647; const v = s % 17 - 8; if (two) q[i] = q[i + 1] = q[i + 2] = q[i] > 127 ? 255 : 0; else { q[i] += v; q[i + 1] += v; q[i + 2] += v; } }
      x.putImageData(im, 0, 0);
      const p = d.addPage([595, 842]);
      if (two) {
        const row = (W + 7) >> 3, out = new Uint8Array(row * H); for (let i = 0; i < W * H; i++) if (q[i * 4]) out[(i / W | 0) * row + (i % W >> 3)] |= 128 >> (i % W & 7);
        const ref = d.context.register(d.context.flateStream(out, {Type: 'XObject', Subtype: 'Image', Width: W, Height: H, BitsPerComponent: 1, ColorSpace: 'DeviceGray'}));
        p.pushOperators(PDFLib.pushGraphicsState(), PDFLib.scale(595, 842), PDFLib.drawObject(p.node.newXObject('Im', ref)), PDFLib.popGraphicsState());
      } else p.drawImage(await d.embedJpg(await (await new Promise(r => c.toBlob(r, 'image/jpeg', .9))).arrayBuffer()), {x: 0, y: 0, width: 595, height: 842});
    }
    return d.save();
  };
  window.t_page = async (bytes, n = 1) => { const doc = await openPdf({data: bytes.slice()}), pg = await doc.getPage(n), vp = pg.getViewport({scale: 1.5}), c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height; await pg.render({canvasContext: c.getContext('2d'), viewport: vp}).promise; return c.getContext('2d').getImageData(0, 0, c.width, c.height).data; };
  window.t_off = async (a, b, n) => { const [A, B] = [await t_page(a, n), await t_page(b, n)]; let s = 0; for (let i = 0; i < A.length; i++) s += (A[i] - B[i]) ** 2; return Math.sqrt(s / A.length); };
  window.t_file = async bytes => { savedState = S.pages.length ? stateNow() : ''; window.lastDoc = docs[0]; pickFresh = true; await openFiles([new File([bytes], 'x.pdf')], true); };
}); });
after(() => b.close());
const quiet = () => assert.deepEqual(b.errors.splice(0), []);
const ready = () => b.until(() => docs[0] !== lastDoc && hi === 0 && V.get(S.pages[0].id)?.canvas);
const wish = (n, unit, pass = '') => b.run((n, unit, pass) => { offered.length = 0; $('saveSize').value = 'to'; $('saveSize').onchange(); $('aim').value = n; $('aimUnit').value = unit; $('savePass').value = pass; $('aim').oninput(); }, n, unit, pass);

test('scanned pages get as small as asked, and not much smaller than that', async () => {
  const r = await b.run(async () => {
    const was = await t_scan(3), out = [was.length];
    for (const most of [900e3, 500e3, 200e3, 100e3]) { const q = await shrinkTo(was, most); out.push([most, q.out.length, !!q.miss, Math.round(q.dpi), await t_off(was, q.out, 1), await t_off(was, q.out, 3)]); }
    return out;
  });
  assert.ok(r[0] > 1.5e6, 'big to begin with: ' + r[0]);
  for (const [most, got, miss] of r.slice(1)) assert.ok(got <= most && got > most * .88 && !miss, JSON.stringify(r));
  for (const [i, off] of [9, 22, 24, 32].entries()) assert.ok(r[i + 1][4] < off && r[i + 1][5] < off, 'it still looks like it: ' + JSON.stringify(r));
  quiet();
});

test('black and white scans too', async () => {
  const r = await b.run(async () => { const was = await t_scan(2, true), out = [was.length]; for (const k of [.8, .5]) { const q = await shrinkTo(was, Math.floor(was.length * k)); out.push([k, q.out.length / was.length, !!q.miss, await t_off(was, q.out, 2)]); } return out; });
  for (const [k, got, miss] of r.slice(1)) assert.ok(got <= k && !miss, JSON.stringify(r));
  quiet();
});

test('in the download window: KB, a part of the size, and with a password', async () => {
  await b.run(async () => t_file(window.t_big = await t_scan(2))); await ready();
  await b.click('#save'); await b.until(() => $('saveDlg').open);
  assert.equal(await b.run(() => $('aimRow').hidden), true);
  await wish(300, 'kb', 'geheim');
  await b.until(() => /^Now it is [\d.]+ MB\.$/.test($('aimNote').textContent));
  await b.click('#saveOk'); await b.until(() => offered.length && !$('saveDlg').open);
  const [size, open, note] = await b.run(async () => { const data = new Uint8Array(await offered[0].blob.arrayBuffer()), {out} = await qpdf(data, '--password=geheim', '--decrypt'); return [data.length, (await PDFDocument.load(out)).getPageCount(), $('toast').textContent]; });
  assert.ok(size <= 300e3 && size > 240e3, String(size)); assert.equal(open, 2);
  assert.match(note, /^\d+ KB instead of [\d.]+ MB/);

  await b.click('#save'); await b.until(() => $('saveDlg').open);
  await wish(25, 'pct');
  await b.until(() => /^Now it is [\d.]+ MB\. 25% of that is \d+ KB\.$/.test($('aimNote').textContent));
  await b.click('#saveOk'); await b.until(() => offered.length && !$('saveDlg').open);
  const [part, all] = await b.run(async () => [offered[0].blob.size, (await build(false)).length]);
  assert.ok(part <= all * .25 && part > all * .2, `${part} of ${all}`);

  await b.click('#save'); await b.until(() => $('saveDlg').open);
  await wish('', 'kb'); await b.click('#saveOk');
  assert.match(await b.run(() => $('aimNote').textContent), /^Type the size/); assert.equal(await b.run(() => offered.length), 0);
  await wish(9, 'mb'); await b.until(() => /small enough already/.test($('aimNote').textContent));
  await b.click('#saveOk'); await b.until(() => offered.length && !$('saveDlg').open);
  assert.ok(await b.run(async () => offered[0].blob.size === (await build(false)).length || Math.abs(offered[0].blob.size - (await build(false)).length) < 50), 'then nothing is changed');
  quiet();
});

test('a size that can not be reached is said, and nothing is saved unasked', async () => {
  await b.open('deed'); await b.click('#save'); await b.until(() => $('saveDlg').open);
  await wish(1, 'kb'); await b.click('#saveOk');
  await b.until(() => !$('saveOk').disabled && /^It can't get smaller than \d+ KB, and you want 1 KB/.test($('aimNote').textContent));
  assert.equal(await b.run(() => offered.length), 0);
  assert.match(await b.run(() => $('saveOk').textContent), /^Download with \d+ KB$/);
  await b.run(() => { $('aim').value = 2; $('aim').oninput(); });
  assert.equal(await b.run(() => $('saveOk').textContent), 'Download', 'another wish starts anew');
  await b.click('#saveOk'); await b.until(() => !$('saveOk').disabled && /^Download with/.test($('saveOk').textContent));
  await b.click('#saveOk'); await b.until(() => offered.length && !$('saveDlg').open);
  assert.equal(await b.run(async () => (await PDFDocument.load(await offered[0].blob.arrayBuffer())).getPageCount() === S.pages.length), true);
  assert.equal(await b.run(() => $('saveOk').textContent), 'Download');
  quiet();
});
