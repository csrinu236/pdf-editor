import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {launch, sleep} from './browser.mjs';

let b;
before(async () => { b = await launch({size: '1366,1000'}); await b.run(() => {
  window.t_open = async () => {
    const d = await PDFDocument.create(), p = d.addPage([595, 842]), n = await d.embedFont('Times-Roman'), f = await d.embedFont('Helvetica-Bold'), red = PDFLib.rgb(.8, 0, 0);
    p.drawText('RED TITLE', {x: 70, y: 780, size: 18, font: f, color: red});
    p.drawText('Another title', {x: 70, y: 740, size: 12, font: n});
    ['The office is open on all working days of the week from ten in the morning, but', 'not on holidays. Bring the original papers and one copy of each of them, and', 'come some time before the date in the letter.'].forEach((s, i) => p.drawText(s, {x: 70, y: 700 - i * 16, size: 12, font: n}));
    p.drawText('A small remark', {x: 70, y: 600, size: 8, font: n});
    savedState = S.pages.length ? stateNow() : ''; window.lastDoc = docs[0]; pickFresh = true; await openFiles([new File([await d.save()], 'x.pdf')], true);
  };
}); });
after(() => b.close());
const quiet = () => assert.deepEqual(b.errors.splice(0), []);
const open = async () => { await b.run(() => t_open()); await b.until(() => docs[0] !== lastDoc && hi === 0 && V.get(S.pages[0].id)?.pics && V.get(S.pages[0].id).canvas); };
const spot = (text, part = .5) => b.run((text, part) => { const v = V.get(S.pages[0].id), r = document.querySelector(`#pages .line[data-n="${v.lines.findIndex(L => L.text.startsWith(text))}"]`).getBoundingClientRect(); return [r.x + r.width * part, r.y + r.height / 2]; }, text, part);
const now = () => b.run(() => S.pages[0].objs.filter(o => o.text).sort((a, b) => a.y - b.y || a.x - b.x).map(o => [o.text, FONTS[o.font]?.fam || o.font, o.size, !!(o.b || o.fat), o.color]));
const take = async text => { await b.line(text); await b.click('[data-do=style]'); };
const red = c => /^#c[bcd]0000$/.test(c);

test('the look of a title goes to another line, to a paragraph, and to words that are dragged over', async () => {
  await open(); await take('RED TITLE');
  assert.match(await b.run(() => $('props').textContent), /Click the text that should look like this:Aa Bb 123.*, 18Done/);
  assert.deepEqual(await now(), [], 'taking it changes nothing');
  await b.click(...await spot('Another title')); await b.until(() => S.pages[0].objs.length);
  let o = await now(); assert.equal(o.length, 1); assert.deepEqual(o[0].slice(0, 4), ['Another title', 'Helvetica', 18, true]); assert.ok(red(o[0][4]), o[0][4]);
  const y = await b.run(() => { const o = S.pages[0].objs[0]; return [o.y + baseline(o) * o.size, V.get(S.pages[0].id).lines[o.line].y]; }); assert.ok(Math.abs(y[0] - y[1]) < .05, 'it stays on its line: ' + y);
  assert.equal(await b.run(() => !!brush && editing === null && sel === null), true, 'ready for the next one');

  const from = await spot('not on', 0), to = await b.run(() => { const v = V.get(S.pages[0].id), n = v.lines.findIndex(L => L.text.startsWith('not on')), r = document.querySelector(`#pages .line[data-n="${n}"]`).getBoundingClientRect(), L = v.lines[n]; return [r.x + textWidth({font: L.own || L.font, size: L.size}, 'not on holidays') * z + 1, r.y + r.height / 2]; });
  await b.drag(from[0] + 1, from[1], ...to); await b.until(() => S.pages[0].objs.length > 1); await sleep(50);
  o = await now(); assert.deepEqual(o.filter(q => q[2] === 18).map(q => q[0]), ['Another title', 'not on holidays'], JSON.stringify(o));
  await b.key('z', {ctrl: true}); assert.equal((await now()).length, 1, 'one step back');
  await b.click('[data-do=styleEnd]'); assert.equal(await b.run(() => brush), null);
  quiet();
});

test('a whole paragraph, from small text; Escape ends it', async () => {
  await open(); await take('A small remark');
  await b.click(...await spot('not on')); await b.until(() => S.pages[0].objs.length);
  const o = await now(); assert.ok(o.every(q => q[2] === 8 && !q[3]), JSON.stringify(o));
  assert.equal(o.map(q => q[0]).join(' '), 'The office is open on all working days of the week from ten in the morning, but not on holidays. Bring the original papers and one copy of each of them, and come some time before the date in the letter.');
  await b.key('Escape'); assert.equal(await b.run(() => brush), null); assert.equal(await b.run(() => $('app').classList.contains('brush')), false);
  await b.click(...await spot('Another title')); await b.until(() => editing); await b.key('Escape'); await b.key('Escape');
  assert.equal((await now()).some(q => q[0] === 'Another title'), false, 'after that a click edits again');
  assert.ok((await b.result())[0].text.includes('Another title'));
  quiet();
});

test('added text gives and takes a look too; a font without the letters is replaced as a whole', async () => {
  await b.open('deed');
  await b.run(() => { const p = S.pages[0]; p.objs.push({id: 'mine', t: 'text', x: 60, y: 20, r: 0, text: 'QUIZ jkwxz 789', font: 'Courier', size: 11, b: false, i: false, color: '#0000ff'}); drawObjs(p); commit(); });
  await take('Sri JOHN');
  await b.click('#pages .o[data-id=mine]'); await b.until(() => S.pages[0].objs.find(o => o.id === 'mine').font !== 'Courier');
  const [font, bold, lack, size] = await b.run(() => { const o = S.pages[0].objs.find(o => o.id === 'mine'); return [o.font, o.b, lacking(o).length, o.size]; });
  assert.ok(!font.startsWith('pdf-') && bold && !lack && size !== 11, JSON.stringify([font, bold, lack, size]));
  await b.key('Escape');
  await b.run(() => { select('mine'); setProp('color', '#0000ff', true); }); await b.click('[data-do=style]');
  await b.click(...await spot('Survey number')); await b.until(() => S.pages[0].objs.some(o => o.text === 'Survey number'));
  assert.equal(await b.run(() => S.pages[0].objs.find(o => o.text === 'Survey number').color), '#0000ff');
  await b.key('Escape'); quiet();
});
