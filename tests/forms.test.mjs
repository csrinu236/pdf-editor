import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {launch, sleep} from './browser.mjs';

let b;
before(async () => { b = await launch({size: '1366,1300'}); });
after(() => b.close());
const quiet = () => assert.deepEqual(b.errors.splice(0), []);
const at = (name, page = 0, nth = 0) => b.run((name, page, nth) => { const e = document.querySelectorAll('#pages .sheet')[page].querySelectorAll(`.field[data-name="${name}"]`)[nth]; e.scrollIntoView({block: 'center'}); const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }, name, page, nth);
const typeIn = async (name, text, page) => { await b.click(...await at(name, page)); await b.key('a', {ctrl: true}); await b.type(text); };
// the answers in the downloaded file, read by both libraries, and how much is drawn in each box
const answers = () => b.run(async () => {
  const bytes = await build(false), d = await pdfjsLib.getDocument({...drawing, data: bytes.slice()}).promise, out = {}, form = (await PDFDocument.load(bytes)).getForm();
  for (let n = 1; n <= d.numPages; n++) {
    const pg = await d.getPage(n), vp = pg.getViewport({scale: 2}), c = document.createElement('canvas'), x = c.getContext('2d', {willReadFrequently: true});
    c.width = vp.width; c.height = vp.height;
    await pg.render({canvasContext: x, viewport: vp}).promise;
    for (const a of await pg.getAnnotations()) {
      const q = vp.convertToViewportRectangle(a.rect), x0 = Math.min(q[0], q[2]) + 4, y0 = Math.min(q[1], q[3]) + 4, w = Math.abs(q[2] - q[0]) - 8, h = Math.abs(q[3] - q[1]) - 8, p = x.getImageData(x0, y0, w, h).data;
      let ink = 0, low = 0, marked = 0, l = 1e9, r = -1;
      for (let i = 0; i < p.length; i += 4) if (p[i + 2] - p[i] > 40) marked++; else if (p[i] < 140) { ink++; if (i > p.length * .68) low++; const X = i / 4 % Math.floor(w); l = Math.min(l, X); r = Math.max(r, X); }
      (out[a.fieldName] ||= []).push({page: n, value: a.fieldValue, on: a.checkBox || a.radioButton ? a.fieldValue === (a.exportValue || a.buttonValue) : undefined, ink, low, marked, left: l / w, right: r / w});
    }
  }
  return {out, names: form.getFields().map(f => f.getName()).sort()};
});

test('fields can be filled in, and the answers are in the file', async () => {
  await b.open('form');
  await b.until(() => document.querySelectorAll('#pages .field').length >= 6);
  await typeIn('person.name', 'Jane Example'); await typeIn('person.address', 'Plot 12\nExample Colony, a long address that needs more than one line'); 
  await b.click(...await at('agree')); await b.click(...await at('colour', 0, 1));
  await b.run(() => { const e = document.querySelector('#pages .field[data-name=country]'); e.value = 'Nepal'; e.dispatchEvent(new Event('input')); e.dispatchEvent(new Event('change')); });
  await typeIn('pin', '500001', 1); await typeIn('sum', '55000', 1); await typeIn('side', 'Sideways', 2); await typeIn('turned', 'On its side', 2);
  await b.run(() => { const e = document.querySelectorAll('#pages .sheet')[1].querySelector('.field[data-name=days]'); e.options[0].selected = e.options[2].selected = true; e.dispatchEvent(new Event('input')); e.dispatchEvent(new Event('change')); });
  assert.equal(await b.run(() => document.querySelectorAll('#pages .sheet')[1].querySelector('.field[data-name="person.name"]').value), 'Jane Example', 'the same field on another page');
  const {out, names} = await answers();
  assert.deepEqual(out['person.name'].map(q => q.value), ['Jane Example', 'Jane Example']);
  assert.equal(out['person.address'][0].value.replace(/\r/g, '\n'), 'Plot 12\nExample Colony, a long address that needs more than one line');
  assert.equal(out.agree[0].on, true);
  assert.deepEqual(out.colour.map(q => q.on), [false, true]);
  assert.deepEqual([out.country[0].value, out.pin[0].value, out.sum[0].value, out.days[0].value, out.side[0].value, out.turned[0].value, out.locked[0].value], [['Nepal'], '500001', '55000', ['Monday', 'Friday'], 'Sideways', 'On its side', 'Fixed']);
  for (const k of ['person.name', 'agree', 'country', 'pin', 'sum', 'side', 'turned']) for (const q of out[k]) assert.ok(q.ink > 40, `${k} is drawn: ${JSON.stringify(q)}`);
  assert.ok(out.sum[0].right > .95 && out.sum[0].left > .5, 'the sum is on the right');
  assert.ok(out.pin[0].left < .1 && out.pin[0].right > .85, 'one digit in each box');
  assert.ok(out['person.address'][0].low > 40, 'the last line of the long answer is drawn');
  assert.ok(out.days[0].marked > 1000 && out.days[0].ink > 200, 'the list shows all days, two of them marked: ' + JSON.stringify(out.days));
  assert.deepEqual(names, ['agree', 'colour', 'country', 'days', 'locked', 'person.address', 'person.name', 'pin', 'side', 'sum', 'turned'], 'they are still fields');
  assert.ok(await b.run(() => $('undo').disabled) === false);
  quiet();
});

test('a field that is being typed in when another file is opened leaves nothing in that file', async () => {
  await b.open('form');
  await b.until(() => document.querySelectorAll('#pages .field').length >= 6);
  await typeIn('person.name', 'Old file');   // and the cursor stays there
  await b.open('form');
  await b.until(() => document.querySelectorAll('#pages .field').length >= 6 && document.querySelector('#pages .field[data-name="person.name"]').value === '');
  assert.deepEqual(await b.run(() => [S.pages.some(p => p.fill), hist.length]), [false, 1]);
  quiet();
});

test('Telugu answers, undo, Compare, and a reload', async () => {
  await b.open('form');
  await b.until(() => document.querySelectorAll('#pages .field').length >= 6);
  await typeIn('person.name', 'శ్రీ రామయ్య'); await b.key('Tab');
  await b.until(() => SCRIPTS.te.ready);
  let r = await answers();
  assert.equal(r.out['person.name'][0].value, 'శ్రీ రామయ్య');
  assert.ok(r.out['person.name'][0].ink > 100);
  await b.click('#cmp');
  assert.deepEqual(await b.run(() => { const e = document.querySelector('#pages .field[data-name="person.name"]'); return [e.value, e.classList.contains('changed')]; }), ['', true]);
  await b.click('#cmp');
  await b.until(() => work.kept === stateNow());
  await b.go(); await b.run(() => showRecent());
  await b.click('#recentList .go'); await b.until(() => document.querySelectorAll('#pages .field').length >= 6);
  assert.equal(await b.run(() => document.querySelector('#pages .field[data-name="person.name"]').value), 'శ్రీ రామయ్య');
  await typeIn('person.name', 'Second'); await b.key('Tab');
  await b.run(() => document.activeElement.blur());
  await b.key('z', {ctrl: true});
  assert.equal(await b.run(() => document.querySelector('#pages .field[data-name="person.name"]').value), 'శ్రీ రామయ్య');
  await typeIn('person.name', 'x'); await b.key('Backspace'); await b.key('Tab');
  assert.equal(await b.run(() => S.pages.some(p => p.fill)), false, 'an answer that is taken back leaves nothing');
  quiet();
});

test('text can still be edited around fields, and a white-out removes the fields under it', async () => {
  await b.open('form');
  await b.until(() => document.querySelectorAll('#pages .field').length >= 6);
  await typeIn('person.name', 'Jane');
  await b.line('Address'); await b.type('Place'); await b.key('Escape'); await b.key('Escape');
  await b.run(() => { const p = S.pages[0], f = V.get(p.id).fields.find(f => f.name === 'agree'); p.objs.push({id: uid(), t: 'white', x: f.x - 3, y: f.y - 3, w: 30, h: 30, r: 0, color: '#ffffff'}); drawObjs(p); commit(); });
  const {out, names} = await answers();
  assert.equal(out.agree, undefined);
  assert.ok(!names.includes('agree') && names.includes('person.name'));
  assert.equal(out['person.name'][0].value, 'Jane');
  const r = await b.result();
  assert.ok(r[0].letters.includes('Place') && !r[0].letters.includes('Address'));
  // as a second file: its fields keep what was typed
  await b.open('deed'); await b.run(() => { pickFresh = false; });
  await b.give('#filePdf', new URL('pdfs/form.pdf', import.meta.url).pathname);
  await b.until(() => S.pages.length === 5);
  await b.run(async () => { goTo(S.pages[2].id); });
  await b.until(() => V.get(S.pages[2].id).fields?.length && !V.get(S.pages[2].id).task?._internalRenderTask?.running);
  await typeIn('person.name', 'Second file', 2);
  assert.ok((await answers()).out['person.name'].every(q => q.value === 'Second file' && q.ink > 40));
  quiet();
});
