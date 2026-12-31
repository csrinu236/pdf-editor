import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {launch} from './browser.mjs';

let b;
before(async () => { b = await launch({size: '1366,1000'}); await b.run(() => {
  // a PDF from lines: [text, x, y, thick: 0 | 'outline' | 'twice', font]; pieces that follow each other go in one text block
  window.t_open = async list => {
    const L = PDFLib, d = await PDFDocument.create(), p = d.addPage([595, 842]), F = {n: await d.embedFont('Helvetica'), b: await d.embedFont('Helvetica-Bold')};
    for (const [text, x, y, thick, font = 'n'] of list) for (const off of thick === 'twice' ? [0, .35] : [0]) {
      const f = F[font], name = p.node.newFontDictionary(font, f.ref), parts = Array.isArray(text) ? text : [[text, thick === 'outline']];
      p.pushOperators(L.pushGraphicsState(), L.beginText(), L.setFontAndSize(name, 11), L.setLineWidth(.35), L.setTextMatrix(1, 0, 0, 1, x + off, y), ...parts.flatMap(([s, on]) => [L.setTextRenderingMode(on ? 2 : 0), L.showText(f.encodeText(s))]), L.endText(), L.popGraphicsState());
    }
    window.t_bytes = await d.save(); await t_file(t_bytes);
  };
  window.t_file = async bytes => { savedState = S.pages.length ? stateNow() : ''; window.lastDoc = docs[0]; pickFresh = true; await openFiles([new File([bytes], 'x.pdf')], true); };
  window.t_wide = s => { const c = document.createElement('canvas').getContext('2d'); c.font = '11px Helvetica, Arial, "Liberation Sans"'; return c.measureText(s).width; };
}); });
after(() => b.close());
const quiet = () => assert.deepEqual(b.errors.splice(0), []);
const open = async list => { await b.run(list => t_open(list), list); await ready(); };
const ready = () => b.until(() => docs[0] !== lastDoc && hi === 0 && V.get(S.pages[0].id)?.pics);
const again = async () => { await b.run(async () => t_file(await build(false))); await ready(); };
const lines = () => b.run(() => [...V.get(S.pages[0].id).lines].sort((a, b) => a.y - b.y || a.x - b.x).map(L => [L.text, !!(L.b || L.fat), Math.round(L.y)]));
const add = async (line, text) => { await b.line(line); await b.key('End'); await b.type(text); await b.key('Escape'); await b.key('Escape'); };

const NOTICE = [['-'.repeat(136), 44, 700], ['* Please never respond to any call for sharing any personal details like Aadhar, PAN, Bank details, OTP', 44, 684], ['* EPFO never calls members/ pensioners to deposit any amount.', 44, 667], ['* Please do not make any payment based on any such call.', 44, 650, 'outline'], ['-'.repeat(136), 44, 634]];

test('one more letter does not move a word to the next line, and lines with a * are lines of their own', async () => {
  await open(NOTICE);
  const was = await lines();
  await add('* Please never', 's');
  const now = await b.run(() => S.pages[0].objs.map(o => [o.text, o.line, o.x + textWidth(o, o.text) < S.pages[0].w - 10]));
  assert.deepEqual(now, [[NOTICE[1][0] + 's', 1, true]], 'only this line changed');
  await again();
  assert.deepEqual((await lines()).map(l => l[0]), was.map((l, n) => l[0] + (n === 1 ? 's' : '')));
  quiet();
});

test('a paragraph with ragged ends: a letter fits, a long word goes to the next line', async () => {
  const text = ['The office is open on all days of the week from ten in the morning, but not on', 'holidays. Bring the original papers and one copy of each of them, and come some', 'time before the date that was written in the letter, as it can take a while until', 'somebody is free to look at them.'];
  await open(text.map((s, n) => [s, 60, 700 - n * 15]));
  await add('time before', 'l');
  assert.deepEqual(await b.run(() => S.pages[0].objs.map(o => o.text)), [text[2] + 'l']);
  await b.run(() => startEdit(S.pages[0], S.pages[0].objs[0])); await b.key('End'); await b.type(' unfortunately'); await b.key('Escape'); await b.key('Escape');
  assert.deepEqual(await b.run(() => S.pages[0].objs.filter(o => o.text).sort((a, b) => a.y - b.y).map(o => o.text)), [text[2] + 'l', 'unfortunately ' + text[3]]);
  quiet();
});

for (const kind of ['outline', 'twice', 'real']) test(`bold stays bold when it is edited: ${kind}`, async () => {
  await open([['Please do not pay anybody', 60, 700, kind, kind === 'real' ? 'b' : 'n'], ['Normal text below it', 60, 660, 0]]);
  assert.deepEqual((await lines()).map(l => l.slice(0, 2)), [['Please do not pay anybody', true], ['Normal text below it', false]]);
  await add('Please do not', ' at all'); await add('Normal text', ' too');
  assert.equal(await b.run(() => { select(S.pages[0].objs[0].id); return document.querySelector('[data-flip=b]').getAttribute('aria-pressed'); }), 'true');
  const ink = () => b.run(async () => { const doc = await openPdf({data: await build(false)}), pg = await doc.getPage(1), vp = pg.getViewport({scale: 4}), c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height; const x = c.getContext('2d'); await pg.render({canvasContext: x, viewport: vp}).promise; const d = x.getImageData(4 * 58, 4 * 130, 4 * 170, 4 * 18).data; let n = 0; for (let i = 0; i < d.length; i += 4) n += 255 - d[i]; return n; });
  const thick = await ink();
  await b.run(() => { const o = S.pages[0].objs[0]; sel = o.id; setProp('b', false, true); });
  const thin = await ink(); assert.ok(thick > thin * 1.12, `${thick} against ${thin}`);
  await b.run(() => setProp('b', true, true));
  assert.ok(await ink() > thin * 1.12);
  await again();
  assert.deepEqual((await lines()).map(l => l.slice(0, 2)), [['Please do not pay anybody at all', true], ['Normal text below it too', false]], 'also in the file');
  quiet();
});

test('a line that is only partly bold keeps both parts', async () => {
  await open([[[['IVRS : ', true], ['7718955555', false]], 60, 700]]);
  assert.deepEqual((await lines()).map(l => l.slice(0, 2)), [['IVRS :', true], ['7718955555', false]]);
  await b.line('7718955555'); await b.type('77189551212'); await b.key('Escape'); await b.key('Escape');
  await b.line('IVRS'); await b.type('PHONE :'); await b.key('Escape'); await b.key('Escape');
  await again();
  const now = await b.run(() => [...V.get(S.pages[0].id).lines].sort((a, b) => a.x - b.x).map(L => [L.text, !!L.fat, L.x, L.x + L.w]));
  assert.deepEqual(now.map(l => l.slice(0, 2)), [['PHONE :', true], ['77189551212', false]]);
  assert.ok(now[1][2] - now[0][3] > 1.5 && now[1][2] - now[0][3] < 5, JSON.stringify(now));
  quiet();
});
