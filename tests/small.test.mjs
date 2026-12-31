import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {launch} from './browser.mjs';

let b;
before(async () => { b = await launch({size: '1366,1000'}); await b.run(() => {
  window.offered = []; offer = f => offered.push(f);
  window.t_look = async (bytes, n = 1) => { const doc = await openPdf({data: bytes.slice()}), pg = await doc.getPage(n), vp = pg.getViewport({scale: 1}), c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height; await pg.render({canvasContext: c.getContext('2d'), viewport: vp}).promise; return c.getContext('2d').getImageData(0, 0, c.width, c.height).data; };
  window.t_differ = async (a, b, n) => { const [A, B] = [await t_look(a, n), await t_look(b, n)]; let s = 0; for (let i = 0; i < A.length; i++) s += Math.abs(A[i] - B[i]); return s / A.length; };
  window.t_images = async bytes => (await PDFDocument.load(bytes)).context.enumerateIndirectObjects().filter(([, o]) => String(o.dict?.get(N('Subtype'))) === '/Image').map(([, o]) => { const g = k => String(o.dict.get(N(k))); return [+g('Width'), +g('Height'), g('Filter').slice(1), g('ColorSpace').slice(1), o.dict.has(N('SMask'))]; }).sort((a, b) => a[0] - b[0]);
  // a picture with fine detail like a photo; with see-through edges if asked
  window.t_photo = async (w, h, type, clear) => { const c = document.createElement('canvas'), x = c.getContext('2d'); c.width = w; c.height = h; const im = x.createImageData(w, h); for (let i = 0, s = 7; i < im.data.length; i += 4) { const px = i / 4 % w, py = i / 4 / w | 0; s = s * 16807 % 2147483647; const k = s % 24; im.data.set([px / w * 200 + k, py / h * 200 + k, 128 + 90 * Math.sin(px / 60) + k, clear && Math.hypot(px / w - .5, py / h - .5) > .45 ? 0 : 255], i); } x.putImageData(im, 0, 0); return new Uint8Array(await (await new Promise(r => c.toBlob(r, type, .95))).arrayBuffer()); };
}); });
after(() => b.close());

test('pictures get smaller where one does not see it; drawings stay exact; twins are stored once', async () => {
  const r = await b.run(async () => {
    const d = await PDFDocument.create(), f = await d.embedFont('Helvetica');
    const line = document.createElement('canvas'), x = line.getContext('2d'); line.width = 900; line.height = 600; x.fillStyle = '#fff'; x.fillRect(0, 0, 900, 600); x.fillStyle = '#c00'; x.fillRect(100, 100, 300, 60); x.strokeRect(50, 50, 700, 400);
    const draw = new Uint8Array(await (await new Promise(r => line.toBlob(r))).arrayBuffer()), big = await t_photo(2400, 1600, 'image/jpeg'), logo = await t_photo(500, 500, 'image/png', true);
    for (let n = 0; n < 3; n++) {
      const p = d.addPage([595, 842]);
      p.drawText('Page ' + n, {x: 50, y: 800, size: 12, font: f});
      if (!n) p.drawImage(await d.embedJpg(big), {x: 50, y: 450, width: 480, height: 320});
      p.drawImage(await d.embedPng(logo), {x: 50, y: 60, width: 200, height: 200});   // embedded anew for every page
      if (n === 1) p.drawImage(await d.embedPng(draw), {x: 300, y: 60, width: 270, height: 180});
    }
    const was = await d.save(), out = {was: was.length};
    for (const k of ['mail', 'tiny']) { const s = await shrink(was, SIZES[k]); out[k] = [s.length, await t_images(s), await t_differ(was, s, 1), await t_differ(was, s, 2), await t_differ(was, s, 3)]; }
    return out;
  });
  const [mail, tiny] = [r.mail, r.tiny];
  assert.ok(mail[0] < r.was / 6 && tiny[0] < mail[0], JSON.stringify([r.was, mail[0], tiny[0]]));
  const kinds = mail[1].filter(q => q[2] === 'DCTDecode');
  assert.deepEqual(kinds, [[500, 500, 'DCTDecode', 'DeviceRGB', true], [1000, 667, 'DCTDecode', 'DeviceRGB', false]]);
  assert.ok(mail[1].some(q => q[0] === 563 && q[1] === 375 && q[2] === 'FlateDecode'), 'the drawing is not a JPG: ' + JSON.stringify(mail[1]));
  assert.equal(mail[1].length, 4, 'three logos are one picture and its mask');
  for (const d of [...mail.slice(2), ...tiny.slice(2)]) assert.ok(d < 4, 'it looks the same: ' + d);
  assert.deepEqual(b.errors.splice(0), []);
});

test('a scan that was read and changed, made smaller and locked, in the download window', async () => {
  await b.open('paper');
  await b.click('#save'); await b.until(() => $('saveDlg').open);
  await b.run(() => { $('saveSize').value = 'mail'; $('savePass').value = 'pw'; });
  await b.click('#saveOk'); await b.until(() => offered.length && !$('saveDlg').open);
  const [size, full, note, off] = await b.run(async () => { const full = await build(false), data = new Uint8Array(await offered[0].blob.arrayBuffer()), {out} = await qpdf(data, '--password=pw', '--decrypt'); return [data.length, full.length, $('toast').textContent, await t_differ(full, out)]; });
  assert.ok(size < full * .6, `${full} -> ${size}`);
  assert.match(note, /^\d+ KB instead of [\d.]+ (KB|MB)$/);
  assert.ok(off < 4, String(off));
  assert.deepEqual(b.errors.splice(0), []);
});

test('a file that can not get smaller stays as it is, and says so', async () => {
  const [a, c] = await b.run(async () => { const once = await shrink(await build(false), SIZES.mail), again = await shrink(once, SIZES.mail); return [once.length, again.length]; });
  assert.ok(c <= a && c > a * .9, `${a} -> ${c}`);
});
