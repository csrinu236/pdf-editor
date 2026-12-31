import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {launch} from './browser.mjs';

let b;
before(async () => { b = await launch(); });
after(() => b.close());
const quiet = () => assert.deepEqual(b.errors.splice(0), []);
const look = async (text, fresh = true) => {
  if (fresh) await b.run(() => { openFind(false); for (const i of ['findCase', 'findWord']) $(i).checked = false; $('findNew').value = ''; });
  if (!await b.run(() => searching())) await b.key('f', {ctrl: true});
  await b.click('#findText'); await b.key('a', {ctrl: true}); await b.type(text);
  await b.run(() => findAll());
  return b.run(() => search.list.map(m => [m.page, m.before + '[' + m.text + ']' + m.after]));
};
const letters = async () => (await b.result()).map(p => p.letters);

test('finds text on all pages, over line ends and from bold into normal text', async () => {
  await b.open('deed');
  assert.deepEqual((await look('survey  NUMBER')).map(m => m[0]), [1, 2]);
  assert.equal(await b.run(() => $('findInfo').textContent), '2 matches on 2 pages');
  assert.deepEqual((await look('EXAMPLE, son of')).length, 1);
  assert.deepEqual((await look('years, occupation')).length, 1, 'over the end of a line');
  assert.equal((await look('example')).length, 7);
  await b.click('#findCase'); assert.equal((await look('example', false)).length, 0);
  assert.equal((await look('EXAMPLE', false)).length, 2);
  await look('own'); assert.equal((await look('own')).length, 1);
  await b.click('#findWord'); assert.equal((await look('own', false)).length, 0);
  assert.equal((await look('(page 1).')).length, 1, 'special characters are plain text');
  assert.equal((await look('zebra')).length, 0);
  assert.equal(await b.run(() => $('findInfo').textContent), 'No matches');
  quiet();
});

test('the marks on the page lie on the found words', async () => {
  await b.open('deed');
  await look('absolute owner');
  await b.key('Enter');
  await b.until(() => search.at === 0);
  const off = await b.run(() => { const h = document.querySelector('.hits .cur').getBoundingClientRect(), v = V.get(S.pages[0].id), L = v.lines.find(l => l.text.includes('absolute owner')), s = v.sheet.getBoundingClientRect(), k = L.w / textWidth(ownStyle(L), L.text); const x = L.x + textWidth(ownStyle(L), L.text.split('absolute')[0]) * k; return [(h.left - s.left) / z - x, (h.width / z) - textWidth(ownStyle(L), 'absolute owner') * k, (h.top - s.top) / z < L.y - 6, (h.bottom - s.top) / z > L.y]; });
  assert.ok(Math.abs(off[0]) < .6 && Math.abs(off[1]) < .6 && off[2] && off[3], String(off));
});

test('replaces only what is ticked, on every page, as one step', async () => {
  await b.open('deed');
  assert.equal((await look('John')).length, 2);
  await b.click('#findNew'); await b.type('Jane');
  assert.equal(await b.run(() => $('findGo').textContent), 'Replace ticked (2)');
  await b.click('#findList li:first-child input');
  assert.equal(await b.run(() => $('findGo').textContent), 'Replace ticked (1)');
  await b.click('#findGo'); await b.until(() => !document.body.classList.contains('busy') && search.list.length === 1);
  let [one, two] = await letters();
  assert.ok(one.includes('SriJOHNEXAMPLE') && two.includes('SriJane') && !two.includes('John'));
  assert.equal(await b.run(() => $('findGo').disabled), true, 'what was left out stays unticked');
  await b.key('Escape'); await b.key('z', {ctrl: true});
  [one, two] = await letters();
  assert.ok(two.includes('SriJohn'));
  quiet();
});

test('one by one, with new text that contains the old', async () => {
  await b.open('deed');
  await look('example'); await b.click('#findNew'); await b.type('Example Example');
  await b.click('#findNext'); await b.click('#findNext');
  assert.equal(await b.run(() => search.at), 1);
  await b.click('#findOne'); await b.until(() => !document.body.classList.contains('busy') && search.list.length === 8);
  assert.equal(await b.run(() => search.at), 3, 'goes on after the text it put in');
  assert.ok((await b.result())[0].text.includes('This Deed of Example Example is made'));
  quiet();
});

test('a phrase over two lines is replaced as a whole, and the paragraph is wrapped again', async () => {
  await b.open('deed');
  await look('years, occupation: Business'); await b.click('#findNew'); await b.type('years, a trader');
  await b.click('#findGo'); await b.until(() => !document.body.classList.contains('busy') && S.pages[0].objs.length);
  const [p] = await b.result();
  assert.ok(p.text.includes('aged about 40 years, a trader, residing at Plot 12'), p.text);
  assert.ok(!p.letters.includes('occupation'));
  // several matches in one paragraph
  await b.open('deed');
  await look('e'); const n = await b.run(() => search.list.length);
  await b.click('#findNew'); await b.type('ee'); await b.click('#findGo');
  await b.until(() => !document.body.classList.contains('busy') && search.list.length > 100);
  assert.equal(await b.run(() => search.list.length), n * 2);
  const right = await b.run(() => Math.max(...S.pages[0].objs.filter(o => o.text && (o.line == null || o.line < 10)).map(o => o.x + textWidth(o, o.text))));
  assert.ok(right < 527, `the lines still end at the margin: ${right}`);
  await b.key('Escape'); await b.key('z', {ctrl: true});
  assert.deepEqual(await b.objs(), []);
  quiet();
});

test('an empty replacement deletes the words; numbers in a table stay on the right', async () => {
  await b.open('table');
  await look('550'); await b.click('#findNew'); await b.type('55000'); await b.click('#findGo');
  await b.until(() => !document.body.classList.contains('busy') && S.pages[0].objs.length === 2);
  assert.ok(await b.run(() => S.pages[0].objs.every(o => { const L = V.get(S.pages[0].id).lines[o.line]; return Math.abs(o.x + textWidth(o, o.text) - L.x - L.w) < .6; })));
  await look('only examples and '); await b.click('#findGo');
  await b.until(() => !document.body.classList.contains('busy') && S.pages[0].objs.length > 2);
  assert.ok((await b.result())[0].text.includes('The items below are have no meaning'));
  quiet();
});

test('text that was changed or added is found as it is now', async () => {
  await b.open('deed');
  await b.run(() => { const p = S.pages[1]; p.objs.push({id: uid(), t: 'text', x: 100, y: 400, r: 0, text: 'A new note\nfor the reader', ...style.text}); drawObjs(p); commit(); });
  assert.equal((await look('note for')).length, 1);
  await b.click('#findNew'); await b.type('remark for'); await b.click('#findGo');
  await b.until(() => S.pages[1].objs[0].text.startsWith('A new remark'));
  await b.line('Boundary'); await b.type('Border'); await b.key('Escape'); await b.key('Escape');
  assert.equal((await look('Boundary')).length, 0);
  assert.equal((await look('Border')).length, 1);
  quiet();
});
