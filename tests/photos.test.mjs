import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {launch} from './browser.mjs';

let b;
before(async () => { b = await launch({size: '1366,1500'}); });
after(() => b.close());
const near = (a, c, by = 2) => assert.ok(Math.abs(a - c) <= by, `${a} is not near ${c}`);

test('photos are found where they are', async () => {
  await b.open('photo');
  const p = await b.run(() => V.get(S.pages[0].id).pics.map(q => [q.w, q.h, q.r].map(Math.round)));
  assert.deepEqual(p.map(q => q[2]), [0, 90, 0]);
  near(p[0][0], 213); near(p[0][1], 142); near(p[2][0], 142); near(p[2][1], 142);
  await b.open('scan');
  assert.equal(await b.run(() => V.get(S.pages[0].id).pics.length), 0, 'a scan of the whole page is not a photo');
});

test('clicking a photo and leaving it changes nothing', async () => {
  await b.open('photo');
  await b.click('#pages .pic[data-n="0"]'); await b.until(() => sel);
  assert.deepEqual((await b.objs()).map(o => o.t), ['img', 'text']);
  await b.key('Escape');
  assert.deepEqual(await b.objs(), []);
  assert.equal(await b.run(() => hist.length), 1);
});

test('move, resize, turn, replace, delete, undo', async () => {
  await b.open('photo');
  const r = await b.box('#pages .pic[data-n="0"]'), k = await b.run(() => z);
  await b.drag(r.cx + 40, r.y + 20, r.cx + 140, r.y + 320); await b.until(() => S.pages[0].objs.length);
  let [o] = await b.objs();
  near(o.x, 56.7 + 100 / k); near(o.y, 126 + 300 / k, 3);
  const h = await b.box('.h.br');
  await b.drag(h.cx, h.cy, h.cx - 60, h.cy - 40);
  assert.ok((await b.objs())[0].w < 200);
  await b.click('[data-do=turn]');
  assert.equal((await b.objs())[0].r, 90);
  await b.run(async () => { const c = document.createElement('canvas'); c.width = c.height = 300; c.getContext('2d').fillRect(0, 0, 300, 300); await swapPic(await new Promise(r => c.toBlob(r))); });
  [o] = await b.objs();
  near(o.w, o.h, .1);
  await b.key('Delete');
  assert.equal((await b.objs())[0].t, 'gone');
  assert.equal((await b.result())[0].pictures, 2);
  await b.key('z', {ctrl: true});
  assert.equal((await b.objs())[0].t, 'img');
  assert.deepEqual(b.errors.splice(0), []);
});

test('nothing stays behind where a photo with text on it was', async () => {
  await b.open('photo');
  const r = await b.box('#pages .pic[data-n="0"]');
  await b.run(async () => { await editPic(S.pages[0], 0, 0, 380); finish(); });
  assert.equal((await b.look({x: r.x + 2, y: r.y + 2, width: r.w - 4, height: r.h - 4})).dark, 0);
  await b.run(async () => { travel(-1); });
  assert.ok((await b.look({x: r.x + 2, y: r.y + 2, width: r.w - 4, height: r.h - 4})).dark > 1000);
});

test('the original of a moved photo is not left in the file', async () => {
  await b.open('photo');
  await b.run(() => editPic(S.pages[0], 2, 20, 200));
  const [p] = await b.result();
  assert.equal(p.pictures, 3);
  assert.equal(await b.run(() => leftover(S.pages[0])), false);
  assert.ok(p.letters.includes('Captionhere'));
});
