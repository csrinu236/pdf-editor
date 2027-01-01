import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {launch} from './browser.mjs';

let b;
before(async () => { b = await launch({size: '1366,1000'}); await b.run(() => {
  window.t_light = (x, y) => { const u = x / 595, t = y / 842; return 236 - 95 * u * u - 38 * t - 30 * u * t + 16 * Math.exp(-((u - .3) ** 2 + (t - .25) ** 2) * 14); };   // a lamp at the top left
  window.t_give = async doc => { savedState = S.pages.length ? stateNow() : ''; window.lastDoc = docs[0]; pickFresh = true; await openFiles([new File([await doc.save()], 'v.pdf')], true); };
  window.t_photo = async () => {   // a photographed page full of text, in uneven light
    const k = 2.5, c = document.createElement('canvas'), x = c.getContext('2d', {willReadFrequently: true}); c.width = 595 * k; c.height = 842 * k; x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.fillStyle = '#000'; x.font = `${13 * k}px "Liberation Serif"`;
    for (let i = 0; i < 34; i++) x.fillText('This is a photographed page with text on every line, and the paper is hard to see', 60 * k, (80 + i * 20) * k);
    const im = x.getImageData(0, 0, c.width, c.height), d = im.data; let s = 9;
    for (let y = 0, i = 0; y < c.height; y++) for (let X = 0; X < c.width; X++, i += 4) { s = s * 16807 % 2147483647; const l = t_light(X / k, y / k) * (.16 + .84 * d[i] / 255), n = s % 11 - 5; d[i] = l + n; d[i + 1] = l * .985 + n; d[i + 2] = l * .93 + n; }
    x.putImageData(im, 0, 0);
    const doc = await PDFDocument.create(); doc.addPage([595, 842]).drawImage(await doc.embedJpg(await (await new Promise(r => c.toBlob(r, 'image/jpeg', .9))).arrayBuffer()), {x: 0, y: 0, width: 595, height: 842});
    await t_give(doc);
  };
  window.t_white = (x, y, w, h, r = 0) => { const p = S.pages[0], o = {id: uid(), t: 'white', x, y, w, h, r, color: '#ffffff', paper: true}; onPaper(p, o); p.objs.push(o); drawObjs(p); commit(); return o.shade || ''; };
  // how far a box of the downloaded page is from the paper at most, and how many dark dots are in it
  window.t_off = async (x, y, w, h, r = 0) => {
    const pg = await (await openPdf({data: await build(false)})).getPage(1), vp = pg.getViewport({scale: 2}), c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height; await pg.render({canvasContext: c.getContext('2d'), viewport: vp}).promise;
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let most = 0, dark = 0;
    for (let b = 1; b < h - 1; b += .5) for (let a = 1; a < w - 1; a += .5) { const [q, s] = rot(a, b, r), j = (Math.floor((y + s) * 2) * c.width + Math.floor((x + q) * 2)) * 4, e = t_light(x + q, y + s) - d[j]; most = Math.max(most, Math.abs(e)); if (e > 60) dark++; }
    return [most, dark];
  };
}); });
after(() => b.close());
const quiet = () => assert.deepEqual(b.errors.splice(0), []), ready = () => b.until(() => docs[0] !== lastDoc && hi === 0 && V.get(S.pages[0].id)?.pics && V.get(S.pages[0].id).canvas);

test('a big white-out in uneven light is as bright as the paper everywhere, also at an angle, and nothing under it stays', async () => {
  await b.run(() => t_photo()); await ready();
  for (const box of [[90, 110, 420, 130], [60, 420, 480, 18], [150, 520, 350, 200, 3]]) {
    assert.ok(await b.run(box => t_white(...box), box));
    const [most, dark] = await b.run(box => t_off(...box), box); assert.ok(most < 9, `${box}: off by ${most}`); assert.equal(dark, 0);
  }
  const seen = await b.run(() => document.querySelectorAll('#pages .o[data-id]')[0].style.background); assert.match(seen, /url\("data:image\/png/);
  await b.run(() => { select(S.pages[0].objs[0].id); setProp('color', '#ffffff', true); });   // a colour of one's own is one colour
  assert.deepEqual(await b.run(() => { const o = S.pages[0].objs[0]; return [o.paper, 'shade' in o]; }), [false, false]);
  await b.key('z', {ctrl: true}); assert.equal(await b.run(() => !!S.pages[0].objs[0].shade), true);
  quiet();
});

test('a changed line in uneven light: the patch under it blends in from one end to the other', async () => {
  await b.run(() => t_photo()); await ready();
  await b.run(async () => { const p = S.pages[0]; p.ocr = {id: 'x', lines: [{text: 'This is a photographed page with text on every line, and the paper is hard to see', x: 60, y: 360, r: 0, size: 13, w: textWidth({font: 'Times', size: 13}, 'This is a photographed page with text on every line, and the paper is hard to see'), font: 'Times', b: false, i: false, fontName: '', ocr: true}], rules: []}; await reread(p); commit(); });
  await b.line('This is a photo'); await b.run(() => { const M = editing.para; if (M) M.caret = [0, M.chars.length]; }); await b.key('a', {ctrl: true}); await b.type('Short'); await b.key('Escape'); await b.key('Escape');
  const o = await b.run(() => { const o = S.pages[0].objs[0]; return [o.text, !!o.cover.shade, o.cover.parts.length, o.cover.parts[0]]; });
  assert.deepEqual(o.slice(0, 2), ['Short', true]); assert.ok(o[3].w > 405, JSON.stringify(o));
  const [most, dark] = await b.run(() => t_off(110, 349, 360, 13)); assert.ok(most < 9 && !dark, `off by ${most}, ${dark} dark`);
  quiet();
});

test('on a page that is not a photo, and next to a coloured box or a dark table head, it stays one colour', async () => {
  await b.run(async () => { const L = PDFLib, d = await PDFDocument.create(), p = d.addPage([595, 842]), f = await d.embedFont('Helvetica'); p.drawRectangle({x: 60, y: 600, width: 400, height: 60, color: L.rgb(.2, .3, .7)}); p.drawRectangle({x: 60, y: 400, width: 400, height: 60, color: L.rgb(.95, .95, .95)}); p.drawText('Some words in between', {x: 80, y: 690, size: 12, font: f}); await t_give(d); }); await ready();
  assert.equal(await b.run(() => t_white(70, 100, 300, 81)), '', 'just above the blue box'); assert.equal(await b.run(() => t_white(70, 300, 300, 81)), '', 'just above the grey box');
  assert.deepEqual(await b.run(() => S.pages[0].objs.map(o => o.color)), ['#ffffff', '#ffffff']);
  quiet();
});
