import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import {launch} from './browser.mjs';

let b;
before(async () => { b = await launch({size: '1366,1000'}); await b.run(() => { window.offered = []; offer = f => offered.push(f); }); });
after(() => b.close());
const download = async (dpi, pages) => {
  await b.click('#save'); await b.until(() => $('saveDlg').open);
  await b.run((dpi, pages) => { offered.length = 0; $('saveKind').value = 'jpg'; $('saveKind').onchange(); $('saveDpi').value = dpi; $('savePages').value = pages || ''; saveOptions(); }, String(dpi), pages);
  await b.click('#saveOk'); await b.until(() => offered.length && !$('saveDlg').open);
  const [name, data] = await b.run(async () => { const d = new Uint8Array(await offered[0].blob.arrayBuffer()); let s = ''; for (let i = 0; i < d.length; i += 9000) s += String.fromCharCode(...d.subarray(i, i + 9000)); return [offered[0].name, btoa(s)]; });
  return {name, data: Buffer.from(data, 'base64')};
};
const sizeOf = d => { for (let i = 2; ; i += 2 + d.readUInt16BE(i + 2)) if (d[i + 1] >= 0xc0 && d[i + 1] <= 0xc2) return [d.readUInt16BE(i + 7), d.readUInt16BE(i + 5)]; };

test('one page as a JPG shows the edited page, in the chosen size', async () => {
  await b.open('deed');
  await b.line('123/45'); await b.type('999/99'); await b.key('Escape'); await b.key('Escape');
  const {name, data} = await download(300, '1');
  assert.equal(name, 'deed-page-1.jpg');
  const [w, h] = sizeOf(data);
  assert.ok(Math.abs(w - 2480) < 3 && Math.abs(h - 3508) < 3, `${w} x ${h}`);
  assert.deepEqual([data[13], data.readUInt16BE(14)], [1, 300], 'it knows its real size');
  const off = await b.run(async b64 => {   // against the page on the screen
    const im = await createImageBitmap(new Blob([Uint8Array.from(atob(b64), c => c.charCodeAt(0))])), W = 400, H = 566, draw = f => { const c = new OffscreenCanvas(W, H), x = c.getContext('2d'); f(x); return x.getImageData(0, 0, W, H).data; };
    const A = draw(x => x.drawImage(im, 0, 0, W, H)), doc = await openPdf({data: await build(false)}), pg = await doc.getPage(1), c = document.createElement('canvas'), vp = pg.getViewport({scale: 2}); c.width = vp.width; c.height = vp.height; await pg.render({canvasContext: c.getContext('2d'), viewport: vp}).promise;
    const B = draw(x => x.drawImage(c, 0, 0, W, H)); return A.reduce((n, v, i) => n + Math.abs(v - B[i]), 0) / A.length;
  }, data.toString('base64'));
  assert.ok(off < 3, String(off));
  assert.equal(await b.run(() => stateNow() === savedState), false, 'pictures are not the finished PDF: the backup is kept');
  assert.deepEqual(b.errors.splice(0), []);
});

test('several pages come as a zip file that can be read', async () => {
  const {name, data} = await download(150);
  assert.equal(name, 'deed-edited.zip');
  const end = data.length - 22, n = data.readUInt16LE(end + 10);
  assert.deepEqual([data.readUInt32LE(end), n], [0x06054b50, 2]);
  for (let i = 0, at = data.readUInt32LE(end + 16); i < n; i++) {
    const crc = data.readUInt32LE(at + 16), size = data.readUInt32LE(at + 24), len = data.readUInt16LE(at + 28), from = data.readUInt32LE(at + 42), head = from + 30 + data.readUInt16LE(from + 26), file = data.subarray(head, head + size);
    assert.equal(data.subarray(at + 46, at + 46 + len).toString(), `deed-edited-page-${i + 1}.jpg`);
    assert.equal(zlib.crc32(file), crc);
    assert.ok(Math.abs(sizeOf(file)[0] - 1240) < 3);
    at += 46 + len;
  }
  assert.deepEqual(b.errors.splice(0), []);
});
