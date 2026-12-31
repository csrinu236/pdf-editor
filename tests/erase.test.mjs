import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {launch, sleep} from './browser.mjs';

let b;
before(async () => { b = await launch({size: '1366,1000'}); });
after(() => b.close());
const quiet = () => assert.deepEqual(b.errors.splice(0), []);
// opens a page of 400 x 300 points that says SECRET (at 40, 40) and PUBLIC (at 40, 200) in a picture of one kind; turned by the PDF, if asked
const make = (kind, {turn = 0, pages = 1} = {}) => b.run(async (kind, turn, pages) => {
  const c = document.createElement('canvas'), x = c.getContext('2d'), W = c.width = 800, H = c.height = 600, d = await PDFDocument.create(), cx = d.context, seen = kind === 'mask' || kind === 'glass';
  if (!seen) { x.fillStyle = '#fff'; x.fillRect(0, 0, W, H); }
  x.fillStyle = kind === 'jpeg' ? '#102060' : '#000'; x.font = 'bold 60px sans-serif'; x.fillText('SECRET', 80, 130); x.fillText('PUBLIC', 80, 450);
  const q = x.getImageData(0, 0, W, H).data, base = {Type: 'XObject', Subtype: 'Image', Width: W, Height: H}, bits = on => { const o = new Uint8Array(W / 8 * H); for (let i = 0; i < W * H; i++) if (on(i * 4)) o[i >> 3] |= 128 >> (i & 7); return o; };
  let ref;
  if (kind === 'jpeg') ref = (await d.embedJpg(await (await new Promise(r => c.toBlob(r, 'image/jpeg'))).arrayBuffer())).ref;
  else if (kind === 'glass' || kind === 'plain') ref = (await d.embedPng(await (await new Promise(r => c.toBlob(r))).arrayBuffer())).ref;
  else if (kind === 'fax') ref = cx.register(cx.flateStream(bits(i => q[i] > 127), {...base, ColorSpace: 'DeviceGray', BitsPerComponent: 1}));
  else ref = cx.register(cx.flateStream(bits(i => q[i + 3] < 128), {...base, ImageMask: true, BitsPerComponent: 1}));
  for (let n = 0; n < pages; n++) {
    const p = d.addPage([400, 300]), L = PDFLib;
    p.pushOperators(L.pushGraphicsState(), L.concatTransformationMatrix(400, 0, 0, 300, 0, 0), L.drawObject(p.node.newXObject('Im', ref)), L.popGraphicsState());
    p.setRotation(L.degrees(turn));
  }
  savedState = S.pages.length ? stateNow() : ''; pickFresh = true;
  await openFiles([new File([await d.save()], kind + '.pdf')], true);
}, kind, turn, pages).then(() => b.until(() => V.get(S.pages[0]?.id)?.pics));
const hide = (x, y, w, h, page = 0) => b.run((x, y, w, h, n) => { const p = S.pages[n]; p.objs.push({id: uid(), t: 'white', x, y, w, h, r: 0, color: '#ffffff'}); drawObjs(p); commit(); }, x, y, w, h, page);
// the pictures in the downloaded file, and how much ink they have in their upper and lower half, whatever lies over them
const pictures = () => b.run(async () => {
  const bytes = await build(false), lib = await PDFDocument.load(bytes), doc = await openPdf({data: bytes}), out = [];
  const files = lib.context.enumerateIndirectObjects().filter(([, o]) => String(o.dict?.get(N('Subtype'))) === '/Image').map(([, o]) => String(o.dict.get(N('BitsPerComponent'))) + (o.dict.get(N('ImageMask')) ? ' mask' : ''));
  for (let n = 1; n <= doc.numPages; n++) {
    const pg = await doc.getPage(n), c = document.createElement('canvas');
    await pg.render({canvasContext: c.getContext('2d'), viewport: pg.getViewport({scale: 1})}).promise;
    for (const l of (await findMarks(pg)).layers) {
      const s = await layerPixels(pg, l), k = document.createElement('canvas'), x = k.getContext('2d'); k.width = s.displayWidth || s.width; k.height = s.displayHeight || s.height; x.drawImage(s, 0, 0);
      const d = x.getImageData(0, 0, k.width, k.height).data, ink = [0, 0];
      for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 127 && d[i] < 128) ink[i < d.length / 2 ? 0 : 1]++;
      out.push(ink);
    }
  }
  return {files, ink: out};
});

for (const kind of ['jpeg', 'fax', 'mask', 'glass', 'plain']) test(`what is under a white-out is taken out of the picture itself: ${kind}`, async () => {
  await make(kind);
  const {ink: [[secret, open]], files} = await pictures();
  assert.ok(secret > 3000 && open > 3000);
  await hide(30, 20, 200, 60);
  assert.equal(await b.run(() => leftover(S.pages[0])), false, 'nothing is left, so the download window does not offer more');
  const now = await pictures();
  assert.ok(now.ink[0][0] < 10 && Math.abs(now.ink[0][1] / open - 1) < .03, `${JSON.stringify(now.ink)}, before ${secret} ${open}`);
  assert.deepEqual(now.files, files, 'the same kinds of pictures, and the old one is not in the file any more');
  quiet();
});

test('pages that are turned, and a picture that two pages share', async () => {
  await make('jpeg', {turn: 90, pages: 2});
  // turned to the right: the first line runs down the right side
  await hide(220, 30, 60, 200);
  const {ink, files} = await pictures();
  assert.ok(ink[0][0] < 10 && ink[0][1] > 3000, 'the first page: ' + JSON.stringify(ink));
  assert.ok(ink[1][0] > 3000 && ink[1][1] > 3000, 'the second page keeps the picture as it was');
  assert.equal(files.length, 2);
  quiet();
});

test('a white-out over a drawing, or over something added before, still offers to save the page as a picture', async () => {
  await make('jpeg');
  const left = f => b.run(async f => { const p = S.pages[0]; p.objs = []; const add = o => p.objs.push({id: uid(), r: 0, ...o}); for (const o of f) add({...(o.t === 'text' ? style.text : {}), ...o}); const r = await leftover(p); p.objs = []; return r; }, f);
  const white = {t: 'white', x: 30, y: 20, w: 200, h: 60, color: '#ffffff'};
  assert.equal(await left([white]), false);
  assert.equal(await left([{t: 'text', x: 60, y: 30, text: 'my own secret', size: 12}, white]), true, 'text that was added first');
  assert.equal(await left([white, {t: 'text', x: 60, y: 30, text: 'new', size: 12}]), false, 'text that goes over the white-out');
  assert.equal(await left([{t: 'text', x: 60, y: 200, text: 'elsewhere', size: 12}, white]), false);
  await b.run(async () => {   // a page with a grey background, a curve and no picture
    const d = await PDFDocument.create(), p = d.addPage([400, 300]);
    p.drawRectangle({x: 0, y: 0, width: 400, height: 300, color: PDFLib.rgb(.95, .95, .95)}); p.drawSvgPath('M 40 40 C 60 10 90 90 120 40', {x: 0, y: 300, borderWidth: 2, borderColor: PDFLib.rgb(0, 0, 0)});
    savedState = stateNow(); pickFresh = true; await openFiles([new File([await d.save()], 'd.pdf')], true);
  });
  await b.until(() => V.get(S.pages[0]?.id)?.pics);
  assert.equal(await left([white]), true, 'a drawn line');
  assert.equal(await left([{...white, y: 200}]), false, 'only the background');
  quiet();
});

test('a deleted photo is not in the file any more', async () => {
  await b.open('photo');   // shows the same photo three times
  assert.equal((await pictures()).files.length, 1);
  await b.run(async () => { await editPic(S.pages[0], 0); removeSel(); });
  assert.equal((await pictures()).files.length, 1, 'still used by the others');
  await b.run(async () => { for (const n of [1, 2]) { await editPic(S.pages[0], n); removeSel(); } });
  assert.equal((await pictures()).files.length, 0);
  quiet();
});

test('big pictures that pdf.js has dropped in the meantime are fetched again', async () => {
  await b.open('paper');
  await hide(60, 170, 400, 70);
  await b.run(async () => { const pg = await docs[0].pdf.getPage(1); if (!pg.cleanup()) throw Error('not dropped'); });
  assert.ok((await pictures()).ink[0][0] > 3000);
  await b.open('photo');
  await b.run(async () => { const pg = await docs[0].pdf.getPage(1); if (!pg.cleanup()) throw Error('not dropped'); await editPic(S.pages[0], 0); });
  assert.equal(await b.run(() => S.pages[0].objs[0]?.t), 'img');
  quiet();
});

test('old text inside a form block is not in the file any more', async () => {
  await b.run(async () => {
    const a = await PDFDocument.create(), f = await a.embedFont('Helvetica'), d = await PDFDocument.create();
    a.addPage([400, 300]).drawText('OLDSECRET stays not', {x: 40, y: 200, size: 14, font: f});
    d.addPage([400, 300]).drawPage((await d.embedPdf(await a.save()))[0]);
    savedState = S.pages.length ? stateNow() : ''; pickFresh = true; await openFiles([new File([await d.save()], 'f.pdf')], true);
  });
  await b.until(() => V.get(S.pages[0]?.id)?.pics && V.get(S.pages[0].id).lines.length);
  const code = 'OLDSECRET'.split('').map(c => c.charCodeAt(0).toString(16)).join('');
  assert.ok((await b.raw()).toLowerCase().includes(code), 'the sample is what the test needs');
  await b.line('OLDSECRET'); await b.type('NEW text'); await b.key('Escape'); await b.key('Escape');
  const raw = (await b.raw()).toLowerCase();
  assert.ok(!raw.includes(code) && !raw.includes('oldsecret'));
  assert.equal((await b.result())[0].letters, 'NEWtext');
  quiet();
});
