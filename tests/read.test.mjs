import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {launch, pdf, sleep} from './browser.mjs';

let b;
before(async () => { b = await launch({size: '1366,1300'}); });
after(() => b.close());
const quiet = () => assert.deepEqual(b.errors.splice(0), []);
const read = async (...langs) => {
  await b.run(l => { localStorage.readLangs = JSON.stringify(l); }, langs);
  await b.until(() => document.querySelector('.scanbar button')); await b.click('.scanbar button'); await b.until(() => $('readDlg').open);
  await b.click('#readOk'); for (let i = 0; i < 3; i++) if (await b.until(() => !$('readDlg').open).then(() => true, () => false)) return; throw Error('Reading takes too long');
};
const lines = (page = 0) => b.run(i => (S.pages[i].ocr?.lines || []).map(l => l.text), page);
const PAPER = ['DEED OF EXAMPLE', 'This deed is only an example and was made at Sample City on the first day of May. The party', 'named below lives at Plot 12, Example Colony, and signs this page in the presence of two', 'witnesses, who also know that nothing in it is true.',
  'Survey number', '506222', 'Area of the plot', '550', 'Price in rupees', '1,25,000', 'Signed by the party on 14 May 2024.', 'శ్రీ రామయ్య గారు తెలంగాణ రాష్ట్రంలో నివసిస్తున్నారు'];
// how dark the downloaded page is in a box, given in the page's points
const dark = (...box) => b.run(async (...box) => {
  const pg = await (await pdfjsLib.getDocument({...drawing, data: await build(false)}).promise).getPage(1), vp = pg.getViewport({scale: 3}), c = document.createElement('canvas');
  c.width = vp.width; c.height = vp.height;
  await pg.render({canvasContext: c.getContext('2d'), viewport: vp}).promise;
  const d = c.getContext('2d').getImageData(...box.map(v => Math.round(v * 3))).data;
  let n = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i] < 170) n++;
  return n;
}, ...box);

test('a crooked scan with a table and Telugu: read, change a number, find, undo, reload', async () => {
  await b.open('paper');
  assert.equal(await b.run(() => Object.keys(packs).some(f => /ocr/.test(f))), false, 'the reader is not loaded before it is needed');
  await read('eng', 'tel');
  assert.deepEqual(await lines(), PAPER);
  assert.deepEqual(await b.run(() => S.pages[0].ocr.lines.filter(l => l.b).map(l => l.text)), ['DEED OF EXAMPLE'], 'only the title is bold');
  assert.equal(await b.run(() => S.pages[0].ocr.rules.length), 7, 'the lines of the table');
  assert.equal(await b.run(() => !!document.querySelector('.scanbar')), false);
  let [p] = await b.result();
  for (const s of PAPER) assert.ok(p.letters.includes(s.replace(/\s/g, '')), 'can be found in the file: ' + s);

  const cell = await b.run(() => { const l = S.pages[0].ocr.lines.find(l => l.text === '506222'); return {x: l.x, y: l.y, w: l.w, size: l.size}; })
  await b.line('506222'); await b.type('50622255'); await b.key('Escape'); await b.key('Escape');
  const o = await b.run(() => { const o = S.pages[0].objs[0]; return {x: o.x, len: textWidth(o, o.text), n: S.pages[0].objs.length}; });
  assert.equal(o.n, 1);
  assert.ok(Math.abs(o.x + o.len - cell.x - cell.w) < 1.5 && o.x < cell.x - 5, 'the number grows to the left');
  assert.equal(await b.run(() => leftover(S.pages[0])), false, 'the old number goes out of the picture too');
  [p] = await b.result();
  assert.ok(p.letters.includes('50622255') && p.letters.split('506222').length === 2, 'the old number is not in the text: ' + p.text);

  // the last row is so tight that a plain cover would cut the line under it
  const under = await b.run(() => { const {lines, rules} = S.pages[0].ocr, l = lines.find(l => l.text === '1,25,000'), at = r => r[5] + (l.x + l.w / 2 - r[4]) / (r[6] - r[4]) * (r[7] - r[5]), y = Math.min(...rules.filter(r => r[2] - r[0] > 99).map(at).filter(y => y > l.y)); return {gap: (y - l.y) / l.size, box: [l.x - 4, y - .7, l.w + 8, 1.4]}; });
  assert.ok(under.gap < .3, 'the sample is tight enough: ' + under.gap);
  const before = await dark(...under.box);
  await b.run(() => { openFind(); $('findText').value = '1,25,000'; $('findNew').value = '9'; $('findText').dispatchEvent(new Event('input')); $('findNew').dispatchEvent(new Event('input')); });
  await b.until(() => search.list.length === 1); await b.click('#findGo'); await b.until(() => S.pages[0].objs.length === 2 && !document.body.classList.contains('busy'));
  await b.click('#findClose');
  const out = await b.result();
  assert.ok(!out[0].letters.includes('1,25,000'));
  const now = await dark(...under.box);
  assert.ok(before > 300 && now > before * .9, `the table line is not cut: ${before} -> ${now}`);
  await b.until(() => work.kept === stateNow());
  await b.go(); await b.run(() => showRecent()); await b.click('#recentList .go');
  await b.until(() => V.get(S.pages[0]?.id)?.pics && !document.body.classList.contains('busy'));
  assert.deepEqual(await b.result(), out);
  await b.line('Signed by'); await b.key('Escape'); await b.key('Escape');   // read lines are still there to click
  quiet();
});

test('undo takes back the reading, redo brings it again', async () => {
  await b.open('scan');
  await read('eng');
  assert.deepEqual(await lines(), ['Scanned letter', 'This page is only a picture of text.', 'It has no letters that can be selected.', 'The number of the file is 4711.']);
  await b.key('z', {ctrl: true}); await b.until(() => document.querySelector('.scanbar'));
  assert.deepEqual([await b.run(() => document.querySelectorAll('#pages .line').length), (await b.result())[0].text], [0, '']);
  await b.click('#redo'); await b.until(() => document.querySelectorAll('#pages .line').length === 4);
  assert.equal(await b.run(() => !!document.querySelector('.scanbar')), false);
  await b.run(() => { const p = S.pages[0], l = p.ocr.lines[3]; p.objs.push({id: uid(), t: 'white', x: l.x + l.w * .8, y: l.y - 20, w: l.w * .3, h: 30, r: 0, color: '#ffffff'}); drawObjs(p); commit(); });
  const [p] = await b.result();
  assert.ok(p.letters.includes('Thenumberofthefile') && !p.letters.includes('4711'), 'a white-out also takes the read text under it: ' + p.text);
  quiet();
});

test('scans that lie on their side or on their head, several pages at once', async () => {
  const turns = await b.run(async () => {   // the sample, turned
    const src = docs[0].bytes, d = await PDFDocument.create(), [e] = await d.embedPdf(src), {degrees} = PDFLib;
    d.addPage([842, 595]).drawPage(e, {x: 0, y: 595, rotate: degrees(270)}); d.addPage([595, 842]).drawPage(e, {x: 595, y: 842, rotate: degrees(180)}); d.addPage([842, 595]).drawPage(e, {x: 842, y: 0, rotate: degrees(90)});
    const f = new File([await d.save()], 'turned.pdf'); savedState = stateNow(); pickFresh = true; await openFiles([f], true);
    [270, 180, 90].forEach((r, i) => { S.pages[i].rot = r; }); layout(); commit();
    return S.pages.length;
  });
  assert.equal(turns, 3);
  await b.run(() => openRead()); await b.until(() => $('readDlg').open);
  assert.equal(await b.run(() => $('readAll').checked && $('readAllText').textContent), 'All 3 pages that are pictures');
  await b.click('#readOk'); await b.until(() => !$('readDlg').open);
  const off = await b.run(() => S.pages.map(p => { const l = p.ocr.lines.find(l => l.text === 'The number of the file is 4711.'); if (!l) return p.ocr.lines.map(l => l.text); const at = {0: [l.x, l.y], 90: [595 - l.y, l.x], 180: [595 - l.x, 842 - l.y], 270: [l.y, 842 - l.x]}[p.rot]; return at.map(Math.round); }));   // where it is on the turned page
  for (const [x, y] of off) assert.ok(Math.abs(x - 72) < 3 && Math.abs(y - 223) < 3, JSON.stringify(off));
  for (const p of await b.result()) assert.ok(p.letters.includes('Thenumberofthefileis4711.'), p.text);
  quiet();
});

test('cancel stops the reading and changes nothing', async () => {
  await b.open('scan');
  await b.until(() => document.querySelector('.scanbar button')); await b.click('.scanbar button');
  await b.run(() => { for (const c of document.querySelectorAll('#readLangs input')) c.checked = false; }); await b.click('#readOk');
  assert.match(await b.run(() => $('readInfo').textContent), /at least one language/);
  await b.run(() => { document.querySelector('#readLangs input').checked = true; });
  await b.click('#readOk'); await sleep(400); await b.click('#readCancel'); await sleep(2500);
  assert.deepEqual(await b.run(() => [reading, S.pages[0].ocr, hist.length, $('readDlg').open]), [null, null, 1, false]);
  assert.ok(await b.run(() => !!document.querySelector('.scanbar')));
  await read('eng');
  assert.equal((await lines()).length, 4, 'and it can be started again');
  quiet();
});
