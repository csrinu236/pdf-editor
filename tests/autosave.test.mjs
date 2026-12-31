import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {launch, sleep} from './browser.mjs';

let b;
before(async () => { b = await launch(); });
after(() => b.close());
const recent = t => t.run(async () => { await showRecent(); return [...document.querySelectorAll('#recentList li')].map(l => l.querySelector('.go').textContent); });
const kept = t => t.until(() => !S.pages.length || (work.kept && work.kept === stateNow() && work.done === (work.kept === savedState)));
const count = t => t.run(async () => Promise.all(['works', 'files', 'pictures'].map(n => stored('readonly', s => s(n).count()))));

test('opening a file without changing it keeps no copy', async () => {
  await b.open('deed'); await sleep(700);
  assert.deepEqual(await count(b), [0, 0, 0]);
  assert.equal(await b.run(() => $('kept').textContent), '');
});

test('edits come back after a reload, also ones still being typed', async () => {
  await b.open('deed');
  await b.line('Survey number'); await b.type('Plot number'); await b.key('Escape'); await b.key('Escape');
  await kept(b); await sleep(500);   // so that only the typing below can start the next backup
  await b.line('Sri JOHN'); await b.type('Sri JOHN EXAMPLE SENIOR');
  await kept(b);
  assert.equal(await b.run(() => $('kept').textContent), 'Backed up');
  assert.ok(await b.run(() => editing && work.kept.includes('Sri JOHN EXAMPLE SENIOR')), 'also while it is being typed');
  await b.run(() => finish());
  await kept(b);
  const was = await b.run(() => stateNow()), out = await b.result();
  await b.go();
  assert.deepEqual(b.dialogs.splice(0), [], 'no warning when everything is backed up');
  const list = await recent(b);
  assert.equal(list.length, 1);
  assert.match(list[0], /^deed\.pdf2 changes, .*, not downloaded$/);
  await b.click('#recentList .go'); await b.until(() => S.pages.length && !document.body.classList.contains('busy'));
  assert.deepEqual(JSON.parse(await b.run(() => stateNow())), JSON.parse(was));
  assert.ok(await b.run(() => S.pages[0].objs.every(o => FONTS[o.font])), 'the fonts are back');
  assert.deepEqual(await b.result(), out);
  // and it can be worked on: the rest of the line still follows
  await b.until(() => V.get(S.pages[0].id)?.rules);
  const x = (await b.objs()).find(o => o.by).x;
  await b.click('#pages .o.text[data-id="' + await b.run(() => S.pages[0].objs.find(o => o.after?.length).id) + '"]');
  await b.until(() => editing?.para);
  await b.run(() => { const M = editing.para, i = M.chars.map(c => c.c).join('').indexOf(' SENIOR') + 7; M.caret = [i, i]; putCaret(M); }); await b.type(' MORE');
  assert.ok((await b.objs()).find(o => o.by).x > x + 10);
  await b.run(() => finish()); await kept(b);
  assert.deepEqual(await count(b), [1, 1, 0], 'it is the same copy, not a second one');
  assert.deepEqual(b.errors.splice(0), []);
});

test('photos, added files and pages come back too', async () => {
  await b.open('photo');
  await b.run(() => editPic(S.pages[0], 0, 30, 300));
  await b.run(async () => { const d = await PDFDocument.create(); d.addPage([300, 300]); await openFiles([new File([await d.save()], 'small.pdf')], false); pageAct(S.pages[1].id, 'turn'); finish(); });
  await kept(b);
  const was = await b.run(() => stateNow()), out = await b.result();
  await b.go(); await recent(b);
  await b.click('#recentList .go'); await b.until(() => S.pages.length === 2 && !document.body.classList.contains('busy'));
  assert.deepEqual(JSON.parse(await b.run(() => stateNow())), JSON.parse(was));
  assert.deepEqual(await b.result(), out);
});

test('work that is open in another tab is not offered there', async () => {
  const before = (await recent(b)).length, two = await b.newTab();
  assert.equal((await recent(two)).filter(t => t.startsWith('photo.pdf')).length, 0);
  assert.equal(before, (await recent(two)).length);
  await two.shut();
});

test('a download is marked, and old copies are removed', async () => {
  await b.click('#save'); await b.until(() => $('saveDlg').open);
  await b.run(() => { HTMLAnchorElement.prototype.click = () => {}; });
  await b.click('#saveOk'); await b.until(() => !$('saveDlg').open && work.done);
  await b.go();
  assert.match((await recent(b)).find(t => t.startsWith('photo.pdf')), /, downloaded$/);
  await b.run(async () => { const w = (await stored('readonly', s => s('works').getAll())).find(w => w.done); await stored('readwrite', s => s('works').put({...w, when: Date.now() - 2 * 864e5})); });
  assert.equal((await recent(b)).length, 1);
  assert.deepEqual(await count(b), [1, 1, 0], 'its files and pictures are gone as well');
});

test('Remove asks once more, then removes', async () => {
  await b.click('#recentList li button:last-child');
  assert.equal(await b.run(() => document.querySelector('#recentList li button:last-child').textContent), 'Remove for good?');
  await b.click('#recentList li button:last-child'); await b.until(() => $('recent').hidden);
  assert.deepEqual(await count(b), [0, 0, 0]);
});

test('if the browser cannot keep a copy, it says so and warns before closing', async () => {
  await b.open('deed');
  await b.run(() => { IDBFactory.prototype.open = () => { throw new DOMException('no room', 'QuotaExceededError'); }; dbase = null; });
  await b.line('Survey number'); await b.type('Plot'); await b.key('Escape');
  await b.until(() => work.failed);
  assert.deepEqual(await b.run(() => [$('kept').textContent, unsafe()]), ['Not backed up', true]);
  await b.go();
  assert.deepEqual(b.dialogs.splice(0), ['beforeunload']);
});
