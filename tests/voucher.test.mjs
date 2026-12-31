import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {launch} from './browser.mjs';

let b;
before(async () => { b = await launch({size: '1366,1000'}); await b.run(() => {
  // a photographed page with a few short lines: [text, bold, x of the middle, y], on grainy grey paper that gets darker to one side
  window.t_paper = async (rows, font = 'Liberation Serif') => {
    const k = 2.78, c = document.createElement('canvas'), x = c.getContext('2d', {willReadFrequently: true}); c.width = 595 * k; c.height = 842 * k;
    const g = x.createLinearGradient(0, 0, c.width, 0); g.addColorStop(0, '#dcdcd6'); g.addColorStop(1, '#c4c4be'); x.fillStyle = g; x.fillRect(0, 0, c.width, c.height); x.fillStyle = x.strokeStyle = '#1c1c22'; x.lineWidth = 5;
    x.strokeRect(60 * k, 60 * k, 470 * k, 300 * k); x.textAlign = 'center';
    for (const [text, bold, mid, y, size = 15] of rows) {   // text can be two parts, the first bold
      const set = b => { x.font = `${b ? 'bold ' : ''}${size * k}px "${font}"`; };
      if (Array.isArray(text)) { set(true); const a = x.measureText(text[0]).width; set(false); const c = x.measureText(text[1]).width, left = mid * k - (a + c) / 2; x.textAlign = 'left'; x.fillText(text[1], left + a, y * k); set(true); x.fillText(text[0], left, y * k); x.textAlign = 'center'; }
      else { set(bold); x.fillText(text, mid * k, y * k); }
    }
    x.filter = 'blur(1.2px)'; x.drawImage(c, 0, 0); x.filter = 'none';
    const im = x.getImageData(0, 0, c.width, c.height), d = im.data; for (let i = 0, s = 9; i < d.length; i += 4) { s = s * 16807 % 2147483647; const v = s % 13 - 6; d[i] += v; d[i + 1] += v; d[i + 2] += v; } x.putImageData(im, 0, 0);
    const doc = await PDFDocument.create(), p = doc.addPage([595, 842]);
    p.drawImage(await doc.embedJpg(await (await new Promise(r => c.toBlob(r, 'image/jpeg', .92))).arrayBuffer()), {x: 0, y: 0, width: 595, height: 842});
    savedState = S.pages.length ? stateNow() : ''; window.lastDoc = docs[0]; pickFresh = true; await openFiles([new File([await doc.save()], 'v.pdf')], true);
  };
  window.t_read = async () => { const p = S.pages[0], w = await reader(['eng'], () => 0); p.ocr = await readPage(p, w); w.terminate(); await reread(p); commit(); };
  window.t_shot = async () => { const doc = await openPdf({data: await build(false)}), pg = await doc.getPage(1), vp = pg.getViewport({scale: 3}), c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height; await pg.render({canvasContext: c.getContext('2d'), viewport: vp}).promise; return c; };
  window.t_mean = (c, x, y, w, h) => { const d = c.getContext('2d').getImageData(x * 3, y * 3, w * 3, h * 3).data, n = d.length / 4; let s = 0, dark = 0; for (let i = 0; i < d.length; i += 4) { s += d[i]; if (d[i] < 120) dark++; } return [s / n, dark]; };
}); });
after(() => b.close());
const quiet = () => assert.deepEqual(b.errors.splice(0), []);
const paper = async (...a) => { await b.run((...a) => t_paper(...a), ...a); await b.until(() => docs[0] !== lastDoc && hi === 0 && V.get(S.pages[0].id)?.pics && V.get(S.pages[0].id).canvas); };
const near = (a, b, d, why) => assert.ok(Math.abs(a - b) <= d, `${why}: ${a}, not ${b}`);

test('a short bold line under a title in a scan: it keeps its place, font and thickness, and nothing of the old letters stays', async () => {
  await paper([['Transfer Subscription Voucher', true, 290, 110, 17], ['IVRS :7718955555', true, 290, 130, 15]]);
  await b.run(() => t_read());
  assert.deepEqual(await b.run(() => S.pages[0].ocr.lines.map(L => [L.text, L.font, L.b])), [['Transfer Subscription Voucher', 'Times', true], ['IVRS :7718955555', 'Times', true]]);
  const [mid, y, old] = await b.run(() => { const L = S.pages[0].ocr.lines[1]; return [L.x + L.w / 2, L.y, [L.x - 1, L.y - L.size * .8, L.w + 2, L.size]]; });
  await b.line('IVRS'); await b.key('End'); await b.type('1212'); await b.key('Escape'); await b.key('Escape');
  const o = await b.run(() => S.pages[0].objs.map(o => { const [dx, dy] = rot(0, baseline(o) * o.size, o.r); return [o.text, o.x + textWidth(o, o.text) / 2, o.y + dy, o.b, o.size]; }));
  assert.equal(o.length, 1); assert.equal(o[0][0], 'IVRS :77189555551212'); assert.equal(o[0][3], true);
  near(o[0][1], mid, 1, 'still in the middle'); near(o[0][2], y, .3, 'on its line'); near(o[0][4], 15, 1, 'as big');
  await b.run(() => { S.pages[0].objs[0].text = ' '; });   // what is left without the new text
  const left = await b.run(async old => t_mean(await t_shot(), ...old), old);
  assert.equal(left[1], 0, 'no old letters are left');
  quiet();
});

test('a white-out has the colour of the paper, there where it is; or the one that is picked', async () => {
  await paper([['Notice', false, 290, 110]]);
  const spot = await b.box('#pages .sheet'), at = (x, y) => b.run((x, y) => { const s = document.querySelector('#pages .sheet').getBoundingClientRect(); return [s.left + x * z, s.top + y * z]; }, x, y);
  const drag = async (a, c) => { const p = await at(...a), q = await at(...c); await b.drag(...p, ...q); };
  await b.click('[data-tool=white]'); await drag([250, 95], [330, 116]);
  const white = () => b.run(() => { const o = S.pages[0].objs.at(-1); return [o.color, o.paper, S.pages[0].objs.length]; }), grey = c => parseInt(c.slice(1, 3), 16);
  const [c0] = await white(); near(grey(c0), 0xd0, 4, 'the paper is about this grey');
  const seen = await b.run(async () => { const c = await t_shot(); return [t_mean(c, 252, 97, 76, 17), t_mean(c, 252, 122, 76, 17)]; });
  near(seen[0][0], seen[1][0], 3, 'it does not stand out'); assert.equal(seen[0][1], 0, 'the word is gone');
  await drag([290, 105], [120, 205]);                      // moved to a lighter place
  const [c1, , n] = await white(); assert.equal(n, 1); assert.ok(grey(c1) > grey(c0) + 4, `${c0} -> ${c1}`);
  await b.key('z', {ctrl: true}); assert.equal((await white())[0], c0);
  await b.run(() => { select(S.pages[0].objs[0].id); setProp('color', '#ff0000', true); });
  assert.deepEqual(await white(), ['#ff0000', false, 1]); assert.equal(await b.run(() => $('pPaper').checked), false);
  await b.click('#pPaper'); assert.deepEqual(await white(), [c0, true, 1]);
  await b.click('#pPaper'); assert.deepEqual(await white(), ['#ffffff', false, 1]);
  await b.run(() => { style.white.paper = true; });
  quiet();
});

test('on a normal page a white-out is as white as the page, also next to text and lines', async () => {
  await b.open('deed');
  await b.click('[data-tool=white]');
  const L = await b.box('#pages .line'); await b.drag(L.x - 3, L.y - 2, L.x + L.w * .5, L.y + L.h + 2);
  assert.equal(await b.run(() => S.pages[0].objs.at(-1).color), '#ffffff');
  quiet();
});

test('a line in a scan that is bold only at its start', async () => {
  await paper([['Transfer Subscription Voucher', true, 290, 110, 17], [['IVRS ', ':7718955555'], false, 290, 130], ['Valid for one year from the date of the transfer', false, 290, 160, 13], ['only with the seal of the office that has issued it', false, 290, 176, 13]]);
  await b.run(() => t_read());
  assert.deepEqual(await b.run(() => S.pages[0].ocr.lines.map(L => [L.text, L.b])), [['Transfer Subscription Voucher', true], ['IVRS', true], [':7718955555', false], ['Valid for one year from the date of the transfer', false], ['only with the seal of the office that has issued it', false]]);
  await b.line(':7718'); await b.key('End'); await b.type('99'); await b.key('Escape'); await b.key('Escape');
  const o = await b.run(() => S.pages[0].objs.filter(o => o.text).sort((a, b) => a.x - b.x).map(o => [o.text, o.b, o.x, o.x + textWidth(o, o.text)]));
  assert.deepEqual(o.map(q => q.slice(0, 2)), [['IVRS', true], [':771895555599', false]]);
  near((o[0][2] + o[1][3]) / 2, 290, 1.5, 'both together are still in the middle'); assert.ok(o[1][2] - o[0][3] > 2 && o[1][2] - o[0][3] < 6, JSON.stringify(o));
  quiet();
});

test('the unseen text that another program has put over a scan gets a font that fits', async () => {
  await b.run(async () => {
    const L = PDFLib, d = await PDFDocument.create(), p = d.addPage([595, 842]), f = await d.embedFont('Times-Roman'), c = document.createElement('canvas'), x = c.getContext('2d'); c.width = 1190; c.height = 1684;
    x.fillStyle = '#eee'; x.fillRect(0, 0, 1190, 1684); x.fillStyle = '#222'; x.font = '26px "Liberation Serif"'; const rows = ['The original papers of the plot are kept by the office', 'and one copy of each was given to both of the parties'];
    rows.forEach((s, i) => x.fillText(s, 120, 200 + i * 60));
    p.drawImage(await d.embedPng(c.toDataURL()), {x: 0, y: 0, width: 595, height: 842});
    const name = p.node.newFontDictionary('F', f.ref);
    rows.forEach((s, i) => p.pushOperators(L.pushGraphicsState(), L.beginText(), L.setFontAndSize(name, 13), L.setTextRenderingMode(3), L.setTextMatrix(1, 0, 0, 1, 60, 742 - i * 30), L.showText(f.encodeText(s)), L.endText(), L.popGraphicsState()));
    savedState = stateNow(); window.lastDoc = docs[0]; pickFresh = true; await openFiles([new File([await d.save()], 'h.pdf')], true);
  });
  await b.until(() => docs[0] !== lastDoc && hi === 0 && V.get(S.pages[0].id)?.lines?.length);
  assert.deepEqual(await b.run(() => V.get(S.pages[0].id).lines.map(L => [L.font, Math.round(L.size)])), [['Times', 13], ['Times', 13]]);
  quiet();
});
