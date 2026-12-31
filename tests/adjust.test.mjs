import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {launch, sleep} from './browser.mjs';

let b;
before(async () => { b = await launch({size: '1366,1000'}); });
after(() => b.close());
const quiet = () => assert.deepEqual(b.errors.splice(0), []);
const objs = () => b.run(() => S.pages[0].objs.map(o => ({t: o.t, x: o.x, y: o.y, w: o.w, h: o.h})));
const z = () => b.run(() => window.z ?? (0, eval)('z'));
const point = h => b.box(`#pages .sel .h.${h}[data-h="${h}"]`);
const pull = async (h, dx, dy) => { const q = await point(h); await b.drag(q.cx, q.cy, q.cx + dx, q.cy + dy); };
const near = (a, b, what) => assert.ok(Math.abs(a - b) < 1, `${what}: ${a}, not ${b}`);

for (const rot of [0, 90]) test(`a white-out can be adjusted right after drawing it, height and width by themselves; page turned by ${rot}`, async () => {
  await b.open('deed');
  if (rot) await b.run(() => { pageAct(S.pages[0].id, 'turn'); });
  await b.click('[data-tool=white]');
  const s = await b.box('#pages .sheet'), k = await z();
  await b.drag(s.x + 200, s.y + 200, s.x + 400, s.y + 260);
  assert.equal(await b.run(() => document.querySelectorAll('#pages .sel .h').length), 8, 'its points show at once');
  assert.equal(await b.run(() => tool), 'white', 'and the next one can be drawn');
  const seen = async () => { const q = await b.box('#pages .o.white'); return [q.x - s.x, q.y - s.y, q.w, q.h]; };
  const is = async (want, what) => (await seen()).forEach((v, i) => near(v, want[i], `${what}, ${'left top width height'.split(' ')[i]}`));
  await is([200, 200, 200, 60], 'drawn');
  const names = await b.run(() => { const at = {}, m = document.querySelector('#pages .sel').getBoundingClientRect(); for (const h of document.querySelectorAll('#pages .sel .h')) { const q = h.getBoundingClientRect(), x = q.left + q.width / 2 - m.left, y = q.top + q.height / 2 - m.top; at[(y < 5 ? 't' : y > m.height - 5 ? 'b' : '') + (x < 5 ? 'l' : x > m.width - 5 ? 'r' : '')] = h.dataset.h; } return at; });   // as they are seen, also on a turned page
  assert.deepEqual(Object.keys(names).sort(), ['b', 'bl', 'br', 'l', 'r', 't', 'tl', 'tr']);
  await pull(names.t, 15, -20); await is([200, 180, 200, 80], 'only higher');
  await pull(names.r, 40, 25); await is([200, 180, 240, 80], 'only wider');
  await pull(names.l, 10, 0); await is([210, 180, 230, 80], 'from the left');
  await pull(names.br, -30, 10); await is([210, 180, 200, 90], 'by a corner');
  await b.drag(s.x + 300, s.y + 200, s.x + 320, s.y + 230); await is([230, 210, 200, 90], 'moved');
  assert.equal((await objs()).length, 1);
  await b.drag(s.x + 100, s.y + 500, s.x + 220, s.y + 515);
  assert.equal((await objs()).length, 2, 'elsewhere a new one is drawn');
  assert.equal(await b.run(() => $('props').textContent.includes('Delete')), true);
  await b.key('Delete'); assert.equal((await objs()).length, 1);
  for (let i = 0; i < 3; i++) await b.key('z', {ctrl: true}); near((await seen())[0], 210, 'undo takes back the move');
  quiet();
});

test('a white-out can be found again, and highlights and rectangles have the same points', async () => {
  await b.open('deed');
  const s = await b.box('#pages .sheet'), line = () => b.run(() => getComputedStyle(document.querySelector('#pages .o.white')).outlineStyle);
  await b.click('[data-tool=white]'); await b.drag(s.x + 200, s.y + 200, s.x + 400, s.y + 216);
  assert.deepEqual(await b.run(() => [...document.querySelectorAll('#pages .sel .h')].map(h => h.dataset.h).sort()), ['b', 'bl', 'br', 't', 'tl', 'tr'], 'no room for more on a low one');
  await b.click('[data-tool=edit]'); await b.click('[data-tool=white]'); assert.equal(await line(), 'dashed');
  await b.click('[data-tool=edit]'); assert.equal(await line(), 'none');
  await b.send('Input.dispatchMouseEvent', {type: 'mouseMoved', x: s.x + 300, y: s.y + 208}); await sleep(50); assert.equal(await line(), 'dashed', 'when the mouse is over it');
  for (const [tool, y] of [['hl', 300], ['rect', 400], ['ellipse', 500]]) {
    await b.click(`[data-tool=${tool}]`); await b.drag(s.x + 200, s.y + y, s.x + 400, s.y + y + 60);
    const [w, h] = await b.run(() => { const [, o] = selected(); return [o.w, o.h]; });
    await pull('b', 30, 40); const [w2, h2] = await b.run(() => { const [, o] = selected(); return [o.w, o.h]; });
    near(w2, w, tool + ' width'); near(h2 - h, 40 / await z(), tool + ' height');
  }
  quiet();
});

test('photos keep their shape at the corners', async () => {
  await b.open('photo');
  await b.run(() => editPic(S.pages[0], 0));
  const id = await b.run(() => { const o = S.pages[0].objs[0]; sel = null; select(o.id); return [o.w / o.h, document.querySelectorAll('#pages .sel .h').length]; });
  assert.equal(id[1], 4);
  await pull('br', -40, -5);
  near(await b.run(() => { const o = S.pages[0].objs[0]; return o.w / o.h * 100; }), id[0] * 100, 'shape');
  quiet();
});

test('with a finger, the nearest point is taken, also on a low white-out', async () => {
  await b.send('Emulation.setDeviceMetricsOverride', {width: 390, height: 780, deviceScaleFactor: 2, mobile: true}); await b.send('Emulation.setTouchEmulationEnabled', {enabled: true, maxTouchPoints: 5}); await sleep(150);
  await b.open('deed'); await b.run(() => { $('app').classList.add('nopages'); fit(); setTool('white'); });
  const touch = (type, ...at) => b.send('Input.dispatchTouchEvent', {type, touchPoints: at.map(([x, y], id) => ({x, y, id}))});
  const swipe = async (x, y, X, Y) => { await touch('touchStart', [x, y]); for (let i = 1; i <= 5; i++) await touch('touchMove', [x + (X - x) * i / 5, y + (Y - y) * i / 5]); await touch('touchEnd'); await sleep(80); };
  await swipe(100, 400, 250, 412);
  const a = await b.box('#pages .o.white'); await swipe(a.x + a.w / 2, a.y, a.x + a.w / 2, a.y - 30);
  const c = await b.box('#pages .o.white');
  near(c.y, a.y - 30, 'top'); near(c.y + c.h, a.y + a.h, 'bottom'); near(c.w, a.w, 'width');
  assert.equal((await objs()).length, 1);
  quiet();
});
