import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {launch, sleep} from './browser.mjs';

let b;
const phone = async (width, height) => { await b.send('Emulation.setDeviceMetricsOverride', {width, height, deviceScaleFactor: 2, mobile: true}); await b.send('Emulation.setTouchEmulationEnabled', {enabled: true, maxTouchPoints: 5}); await sleep(150); };
const touch = (type, ...at) => b.send('Input.dispatchTouchEvent', {type, touchPoints: at.map(([x, y], id) => ({x, y, id}))});
// a finger that moves as soon as it is down. The times of its movements are given: a busy computer may hand them over later (late: by so much on purpose), and the page must not take that for a rest
const swipe = async (x, y, dy, late = 0) => {
  const t = Date.now() / 1000, send = (type, i) => b.send('Input.dispatchTouchEvent', {type, timestamp: t + i * .016, touchPoints: type === 'touchEnd' ? [] : [{x, y: y + dy * i / 12, id: 0}]});
  await send('touchStart', 0); await sleep(late); for (let i = 1; i <= 12; i++) { await send('touchMove', i); await sleep(16); } await send('touchEnd', 13); await sleep(250); await rest();
};
const rest = async () => { for (let a = -1, c; a !== (c = await b.run(() => view.scrollTop)); a = c) await sleep(120); };   // the page glides on for a while
const tap = async (x, y) => { await touch('touchStart', [x, y]); await touch('touchEnd'); await sleep(120); };
const quiet = () => assert.deepEqual(b.errors.splice(0), []);
before(async () => { b = await launch({size: '500,900'}); await phone(360, 740); });
after(() => b.close());
const middle = sel => b.box(sel).then(q => [q.cx, q.cy]);

test('everything fits on a narrow screen', async () => {
  const wide = () => b.run(() => [...document.querySelectorAll('header>*, dialog[open] *, #start *')].filter(e => e.offsetParent && (q => q.width && (q.right > innerWidth + .5 || q.left < -.5))(e.getBoundingClientRect())).map(e => e.id || e.tagName + ' ' + e.textContent.trim().slice(0, 20)));
  assert.deepEqual(await wide(), []);
  await b.open('paper');
  assert.equal(await b.run(() => document.documentElement.scrollWidth), 360);
  assert.deepEqual(await wide(), []);
  assert.deepEqual(await b.run(() => ['pagesBtn', 'undo', 'redo', 'zfit', 'findBtn', 'cmp', 'save'].filter(id => !$(id).offsetWidth)), [], 'nothing is missing from the bar');
  for (const [open, dlg] of [['openSave()', 'saveDlg'], ['openSig()', 'sigDlg'], ['openRead()', 'readDlg']]) {
    await b.run(new Function(`${open}`)); await b.until(id => $(id).open, dlg); await sleep(60);
    assert.deepEqual(await wide(), [], dlg);
    await b.run(id => $(id).close(), dlg);
  }
  await b.run(() => $('app').classList.remove('nopages')); await b.click('.thumb'); 
  assert.equal(await b.run(() => $('app').classList.contains('nopages')), true, 'choosing a page closes the list over it');
  quiet();
});

test('scrolling with a finger that starts on text does not open the text', async () => {
  await b.open('deed');
  const [x, y] = await middle('#pages .line[data-n="8"]');
  for (const late of [0, 450]) {
    await b.run(() => { view.scrollTop = 0; }); await rest(); assert.ok(await b.run((x, y) => !!document.elementFromPoint(x, y)?.closest('.line'), x, y), 'the finger starts on text'); await swipe(x, y, -180, late);
    assert.deepEqual(await b.run(() => [!!editing, S.pages[0].objs.length, view.scrollTop > 100, document.querySelectorAll('.held').length]), [false, 0, true, 0]);
  }
  quiet();
});

test('tapping next to small text opens it, big enough to read, and typing works', async () => {
  await b.open('deed');
  const l = await b.box('#pages .line[data-n="0"]');
  assert.deepEqual(await b.run((x, y) => [9, 40].map(d => nearLine(document.querySelector('#pages .sheet'), x, y - d)?.dataset.n), l.cx, l.y), ['0', null], 'Chrome looks around the finger by itself, other browsers do not');
  assert.ok(l.h < 12, 'the text is small at first: ' + l.h);
  await tap(l.x + l.w / 2, l.y - 7);   // above it, where no other line is
  assert.equal(await b.run(() => editing?.o.text), 'DEED OF EXAMPLE');
  const [size, left, top, w] = await b.run(() => { const q = editing.e.getBoundingClientRect(), v = view.getBoundingClientRect(); return [editing.o.size * z, q.left, q.top - v.top, v.width]; });
  assert.ok(size >= 14 && left >= 0 && left < w - 60 && top >= 0, JSON.stringify([size, left, top]));
  await b.type('DEED OF GIFT'); await b.key('Escape'); await b.key('Escape');
  assert.ok((await b.result())[0].letters.includes('DEEDOFGIFT'));
  quiet();
});

test('two fingers zoom around the point between them, also while typing', async () => {
  await b.open('deed');
  const mark = () => b.run(() => { const q = document.querySelector('#pages .line[data-n="5"]').getBoundingClientRect(); return [q.left, q.top + q.height / 2]; });
  const [x, y] = await mark(), z0 = await b.run(() => z);
  const pinch = async (x, y, k) => { await touch('touchStart', [x - 30, y], [x + 30, y]); for (let i = 1; i <= 5; i++) await touch('touchMove', [x - 30 - 30 * (k - 1) * i / 5, y], [x + 30 + 30 * (k - 1) * i / 5, y]); await touch('touchEnd'); await sleep(150); };
  await pinch(x + 40, y, 2);
  const [X, Y] = await mark(), z1 = await b.run(() => z);
  assert.ok(Math.abs(z1 / z0 - 2) < .05, `${z0} -> ${z1}`);
  assert.ok(Math.abs(X - (x + 40 - 80)) < 3 && Math.abs(Y - y) < 3, `${x},${y} -> ${X},${Y}`);
  assert.deepEqual(await b.run(() => [!!editing, S.pages[0].objs.length, visualViewport.scale, pagesEl.style.transform]), [false, 0, 1, '']);
  await b.line('Survey number'); await b.type('Survey no');
  const e = await middle('.editing'); await pinch(e[0], e[1], 1.3);
  assert.equal(await b.run(() => editing?.e.isConnected && document.activeElement === editing.e), true, 'still typing');
  await b.type('. 5'); await b.key('Escape'); await b.key('Escape');
  assert.ok((await b.result())[0].letters.includes('Surveyno.5'));
  quiet();
});

test('drawing with one finger; a second finger means zooming, not drawing', async () => {
  await b.open('deed');
  await b.run(() => setTool('pen'));
  await touch('touchStart', [120, 400]); for (let i = 1; i < 6; i++) await touch('touchMove', [120 + i * 15, 400 + i * 5]); await touch('touchEnd');
  assert.deepEqual(await b.run(() => S.pages[0].objs.map(o => o.t)), ['pen']);
  await touch('touchStart', [120, 500]); await touch('touchMove', [140, 510]); await touch('touchStart', [140, 510], [240, 510]); await touch('touchMove', [120, 510], [260, 510]); await touch('touchEnd'); await sleep(100);
  assert.deepEqual(await b.run(() => S.pages[0].objs.length), 1);
  await b.run(() => { setTool('edit'); fit(); });
  const p0 = await b.run(() => { return JSON.stringify(S.pages[0].objs); }), [x, y] = await middle('#pages .o');
  await touch('touchStart', [x, y]); await touch('touchMove', [x + 30, y + 30]); assert.notEqual(await b.run(() => JSON.stringify(S.pages[0].objs)), p0, 'it is being moved');
  await touch('touchStart', [x + 30, y + 30], [x + 90, y + 30]); await touch('touchMove', [x + 20, y + 30], [x + 100, y + 30]); await touch('touchEnd'); await sleep(100);
  assert.equal(await b.run(() => JSON.stringify(S.pages[0].objs)), p0, 'and is back where it was');
  quiet();
});

test('npm run phone: hands out the editor and nothing else, and it opens without the internet afterwards', async () => {
  const port = 20000 + process.pid % 20000, s = spawn(process.execPath, [new URL('../tools/serve.mjs', import.meta.url).pathname, port, '127.0.0.1'], {stdio: ['ignore', 'pipe', 'inherit']});
  try {
    await new Promise(r => s.stdout.once('data', r));
    const at = `http://localhost:${port}/`, get = u => fetch(at + u).then(r => r.status);
    assert.deepEqual(await Promise.all(['', 'app.js', 'lib/data/telugu.js', 'package.json', '.git/config', 'tests/browser.mjs', 'lib/../package.json', '%2e%2e/x', 'lib'].map(get)), [200, 200, 200, 404, 404, 404, 404, 404, 404]);
    assert.equal(await fetch(at, {method: 'POST', body: 'x'}).then(r => r.status), 404);
    await b.go(at);
    await b.until(async () => (await caches.keys()).length && !!(await (await caches.open('pdf-editor')).match('phone.js')) && !!navigator.serviceWorker.controller);
    assert.deepEqual(await b.run(async () => { const c = await caches.open('pdf-editor'), out = []; for (const e of document.querySelectorAll('script[src], link[rel=stylesheet]')) if (!await c.match(e.src || e.href)) out.push(e.src || e.href); return out; }), [], 'every script is kept');
    s.kill(); await sleep(200);
    await b.go(at); await b.open('deed');
    assert.ok((await b.result())[0].letters.includes('DEEDOFEXAMPLE'));
  } finally { s.kill(); }
});
