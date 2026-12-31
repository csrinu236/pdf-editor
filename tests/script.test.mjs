import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {launch, sleep} from './browser.mjs';

let b;
before(async () => { b = await launch({size: '1366,1300'}); });
after(() => b.close());
const quiet = () => assert.deepEqual(b.errors.splice(0), []);
const squeeze = s => s.replace(/\s/g, '');
const put = (list, page = 0) => b.run(async (list, i) => {
  await loadScripts(list.map(o => o.text).join(''));
  const p = S.pages[i];
  for (const o of list) p.objs.push({id: uid(), t: 'text', r: 0, ...style.text, ...o});
  drawObjs(p); commit();
}, list, page);
const LINES = ['శ్రీ రామయ్య గారు, తెలంగాణ రాష్ట్రం', 'క్షేత్రం స్వాతంత్ర్యం జ్ఞానం కృష్ణా నిర్ణయం కై', 'हिन्दी में विक्रय पत्र, ₹55,000 राष्ट्रीय', 'श्रीमती क्षेत्र ज्ञान कृष्ण र्कि'];

test('Telugu and Hindi go into the file as text, in the right order, not as pictures', async () => {
  await b.open('deed');
  assert.equal(await b.run(() => Object.keys(packs).some(f => /telugu|hindi|shaping/.test(f))), false, 'the fonts are not loaded for other PDFs');
  await put(LINES.map((text, i) => ({text, x: 80, y: 400 + i * 40, size: 20, b: i === 1, i: i === 3})));
  const [p] = await b.result();
  for (const s of LINES) assert.ok(p.letters.includes(squeeze(s)), `${s} is not in ${p.text.slice(-200)}`);
  assert.equal(p.pictures, 0);
  const size = await b.run(async () => (await build(false)).length - docs[0].bytes.length);
  assert.ok(size < 60000, `the fonts are cut down to the letters used: ${size} bytes more`);
  quiet();
});

test('the file looks like the page', async () => {
  const off = await b.run(async n => {
    const d = await pdfjsLib.getDocument({...drawing, data: await build(false)}).promise, pg = await d.getPage(1), k = 3, vp = pg.getViewport({scale: k}), c = document.createElement('canvas'), out = [];
    c.width = vp.width; c.height = vp.height;
    await pg.render({canvasContext: c.getContext('2d'), viewport: vp}).promise;
    const cols = x => { const d = x.getImageData(70 * k, 0, 420 * k, 34 * k).data, r = Array(420 * k).fill(0); for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 128 && d[i] < 128) r[i / 4 % (420 * k)]++; return r; };
    for (const o of S.pages[0].objs) {
      const a = new OffscreenCanvas(500 * k, 34 * k), e = new OffscreenCanvas(500 * k, 34 * k), x = a.getContext('2d'), y = e.getContext('2d');
      x.drawImage(c, 0, -(o.y - 4) * k);
      y.setTransform(k, 0, 0, k, 0, 0); y.font = cssFont(o, o.size); y.fontKerning = 'none'; y.fillText(o.text, o.x, 4 + baseline(o) * o.size);   // as the browser shapes it
      const p = cols(x), q = cols(y), sum = l => l.reduce((n, v) => n + v, 0), ends = l => [l.findIndex(Boolean) / k, l.findLastIndex(Boolean) / k];
      out.push({ink: sum(p) / sum(q), ends: ends(p).map((v, i) => v - ends(q)[i]), diff: p.reduce((n, v, i) => n + Math.abs(v - q[i]), 0) / sum(q), n: sum(q)});
    }
    return out;
  });
  for (const [i, o] of off.entries()) { assert.ok(o.n > 1000); assert.ok(Math.abs(o.ink - 1) < .06 && o.ends.every(v => Math.abs(v) < 1) && o.diff < .25, `${LINES[i]}: ${JSON.stringify(o)}`); }
});

test('letters that no font can bring are pictures with text that can be found', async () => {
  await b.open('deed');
  await put([{text: 'Ω mega 😀 done', x: 80, y: 400, size: 20}]);
  await b.line('DEED OF'); await b.type('DEED OF GIFT, KRISHNA ₹5'); await b.key('Escape'); await b.key('Escape');
  const [p] = await b.result();
  assert.ok(p.letters.includes('Ωmega😀done'), p.text.slice(-80));
  assert.ok(p.letters.includes('DEEDOFGIFT,KRISHNA₹5'), p.text.slice(-80));
  quiet();
});

test('typing Telugu into a line of the PDF, a reload, and opening the result again', async () => {
  await b.open('deed');
  await b.line('123/45'); await b.type('సర్వే నం. 123/45'); await b.key('Escape'); await b.key('Escape');
  const out = await b.result();
  await b.until(() => work.kept === stateNow());
  await b.go(); await b.run(() => showRecent());
  await b.click('#recentList .go'); await b.until(() => S.pages.length && !document.body.classList.contains('busy'));
  assert.deepEqual(await b.result(), out);
  // the finished file, opened again: the Telugu words are lines that can be edited
  await b.run(async () => { const f = new File([await build(false)], 'again.pdf'); savedState = stateNow(); await openFiles([f], true); });
  await b.until(() => V.get(S.pages[0].id)?.pics);
  await b.line('సర్వే'); await b.key('End'); await b.type(' కొత్త'); await b.key('Escape'); await b.key('Escape');
  const [again] = await b.result();
  assert.ok(again.letters.includes('కొత్త') && again.letters.split('సర్వే').length === 2, again.text);
  quiet();
});

test('a scan with invisible text: the picture of the old text stays covered', async () => {
  await b.open('read');
  await b.line('number of the file'); await b.type('The number of the file is 9999.'); await b.key('Escape'); await b.key('Escape');
  assert.equal(await b.run(() => leftover(S.pages[0])), true, 'the picture still has the old number: the download window offers to remove it');
  const [p] = await b.result();
  assert.ok(p.letters.includes('9999') && !p.letters.includes('4711'));
  const dark = await b.run(async () => {   // ink on the line, right of the new text's end: the old text is a bit longer
    const d = await pdfjsLib.getDocument({...drawing, data: await build(false)}).promise, count = async (doc, o) => {
      const pg = await doc.getPage(1), vp = pg.getViewport({scale: 2}), c = document.createElement('canvas');
      c.width = vp.width; c.height = vp.height;
      await pg.render({canvasContext: c.getContext('2d'), viewport: vp}).promise;
      const q = c.getContext('2d').getImageData(o.x * 2, o.y * 2, o.len * 2, o.size * 2.4).data;
      let n = 0;
      for (let i = 0; i < q.length; i += 4) if (q[i] < 128) n++;
      return n;
    }, o = S.pages[0].objs[0], before = await count(docs[0].pdf, o);
    o.text = '.';
    return [before, await count(await pdfjsLib.getDocument({...drawing, data: await build(false)}).promise, o)];
  });
  assert.ok(dark[0] > 500 && dark[1] < 40, String(dark));
  quiet();
});
