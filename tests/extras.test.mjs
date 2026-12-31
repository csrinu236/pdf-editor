import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {launch} from './browser.mjs';

let b;
before(async () => { b = await launch({size: '1366,1500'}); });
after(() => b.close());
const near = (a, c, by = 1) => assert.ok(Math.abs(a - c) <= by, `${a} is not near ${c}`);
const quiet = () => assert.deepEqual(b.errors.splice(0), []);

test('symbols and Chinese text are drawn when the PDF does not bring the font', async () => {
  await b.run(() => { window.warned = []; const w = console.warn; console.warn = console.log = (...a) => { warned.push(a.join(' ')); }; });
  await b.open('symbols');
  assert.deepEqual(await b.run(() => V.get(S.pages[0].id).lines.map(l => l.text)), ['αβγ ∑', '4 &', '你好']);   // pdf.js reads the check mark by its code
  assert.deepEqual(await b.run(() => warned.filter(w => /font|cmap/i.test(w) && !/Cannot load system font/.test(w))), []);
  assert.deepEqual(await b.run(() => Object.keys(packs).length), 2, 'the extra files are loaded only when needed');
  const s = await b.box('#pages .sheet'), k = s.w / 400;
  for (const y of [45, 105, 175]) assert.ok((await b.look({x: s.x + 30 * k, y: s.y + y * k, width: 150 * k, height: 45 * k})).dark > 100);
  quiet();
});

test('crop a photo, widen the crop again, and undo', async () => {
  await b.open('photo');
  await b.click('#pages .pic[data-n="0"]'); await b.until(() => sel);
  const [o] = await b.objs(), k = await b.run(() => z);
  await b.click('[data-do=crop]'); await b.until(() => crop);
  let h = await b.box('.h.l');
  await b.drag(h.cx, h.cy, h.cx + 60 * k, h.cy);
  h = await b.box('.h.b');
  await b.drag(h.cx, h.cy, h.cx, h.cy - 42 * k);
  await b.key('Enter');
  let [c] = await b.objs();
  near(c.x, o.x + 60); near(c.y, o.y); near(c.w, o.w - 60); near(c.h, o.h - 42);
  const seen = await b.run(async () => {   // the new picture holds just that part of the old one
    const o = S.pages[0].objs[0], px = async key => { const im = await createImageBitmap(new Blob([assets[key].bytes])), c = new OffscreenCanvas(im.width, im.height), x = c.getContext('2d'); x.drawImage(im, 0, 0); return [x, im.width, im.height]; };
    const [a, w] = await px(o.key), [q, W] = await px(o.whole.key), i = [...a.getImageData(20, 20, 1, 1).data], j = [...q.getImageData(W - w + 20, 20, 1, 1).data];
    return [w / W, Math.max(...i.map((v, n) => Math.abs(v - j[n])))];
  });
  near(seen[0], (o.w - 60) / o.w, .01); near(seen[1], 0, 6);
  // again: the whole photo can be brought back
  await b.click('[data-do=crop]'); await b.until(() => crop);
  h = await b.box('.h.tl');
  await b.drag(h.cx, h.cy, h.cx - 200 * k, h.cy);
  h = await b.box('.h.br');
  await b.drag(h.cx, h.cy, h.cx, h.cy + 300 * k);
  await b.click('[data-do=cropOk]');
  [c] = await b.objs();
  near(c.x, o.x, .2); near(c.w, o.w, .2); near(c.h, o.h, .2);
  assert.equal(await b.run(() => S.pages[0].objs[0].whole), undefined);
  await b.key('z', {ctrl: true}); near((await b.objs())[0].w, o.w - 60);
  await b.key('z', {ctrl: true}); assert.deepEqual(await b.objs(), []);
  quiet();
});

test('Escape leaves the photo uncropped; a turned photo is cropped along its own sides', async () => {
  await b.open('photo');
  await b.click('#pages .pic[data-n="1"]'); await b.until(() => sel);
  const [o] = await b.objs();
  await b.click('[data-do=crop]'); await b.until(() => crop);
  let h = await b.box('.h.t');           // the photo is turned by 90 degrees: its top edge is on the right
  await b.drag(h.cx, h.cy, h.cx - 40, h.cy); await b.key('Escape');
  assert.deepEqual((await b.objs())[0], o);
  await b.click('[data-do=crop]'); await b.until(() => crop);
  h = await b.box('.h.t');
  await b.drag(h.cx, h.cy, h.cx - 40, h.cy); await b.key('Enter');
  const [c] = await b.objs(), k = await b.run(() => z);
  near(c.h, o.h - 40 / k); near(c.w, o.w); near(c.x, o.x - 40 / k); near(c.y, o.y);
  quiet();
});

test('a caption goes along with its photo, other text stays', async () => {
  await b.open('caption');
  const ys = await b.run(() => V.get(S.pages[0].id).lines.map(l => l.y)), k = await b.run(() => z);
  let r = await b.box('#pages .pic[data-n="0"]');
  await b.drag(r.cx, r.cy, r.cx + 200, r.cy); await b.until(() => S.pages[0].objs.length);
  let o = await b.objs();
  assert.deepEqual(o.map(q => q.text), [undefined, 'Figure 1: the hill', 'behind the house']);
  const at = await b.run(() => S.pages[0].objs.map(q => q.line == null ? null : [q.x - V.get(S.pages[0].id).lines[q.line].x, q.on]));
  for (const q of at.slice(1)) near(q[0], 200 / k);
  await b.click('[data-do=turn]');
  o = await b.objs();
  assert.deepEqual(o.map(q => q.r), [90, 90, 90]);
  await b.key('z', {ctrl: true}); await b.key('z', {ctrl: true});
  assert.deepEqual(await b.objs(), []);
  r = await b.box('#pages .pic[data-n="1"]');
  await b.drag(r.cx, r.cy, r.cx + 200, r.cy); await b.until(() => S.pages[0].objs.length);
  assert.equal((await b.objs()).length, 1, 'the paragraph under the second photo stays');
  assert.equal(ys.length > 4, true);
  quiet();
});

test('only some pages can be downloaded, and nothing of the others is in the file', async () => {
  await b.open('deed');
  assert.deepEqual(await b.run(() => ['', '2', '1-2', '2, 1', '-1', '2-', '3', '0', 'x', '2-1', '1,,2'].map(pagesFrom)), [[0, 1], [1], [0, 1], [0, 1], [0], [1], null, null, null, null, [0, 1]]);
  const r = await b.result(false, [1]);
  assert.equal(r.length, 1);
  assert.ok(r[0].letters.startsWith('Pagetwo'));
  const all = await b.raw(), one = await b.raw([1]);
  assert.ok(one.length < all.length * .8, 'the file has no leftovers of page 1');
  await b.click('#save'); await b.until(() => $('saveDlg').open);
  await b.click('#savePages'); await b.type('7');
  assert.deepEqual(await b.run(() => [$('saveOk').disabled, $('pagesBad').hidden]), [true, false]);
  await b.key('Backspace'); await b.type('2');
  assert.deepEqual(await b.run(() => [$('saveOk').disabled, $('saveName').value]), [false, 'deed-page-2']);
  await b.run(() => { HTMLAnchorElement.prototype.click = () => {}; savedState = ''; });
  await b.key('Enter'); await b.until(() => !$('saveDlg').open);
  assert.equal(await b.run(() => savedState), '', 'a part of the pages does not count as downloaded');
  quiet();
});
