import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {launch} from './browser.mjs';

let b;
before(async () => { b = await launch({size: '1366,1200'}); });
after(() => b.close());
const near = (a, c, by = .6, what = '') => assert.ok(Math.abs(a - c) <= by, `${what} ${a} is not near ${c}`);
const quiet = () => assert.deepEqual(b.errors.splice(0), []);
const edit = async (line, text) => { await b.line(line); await b.type(text); await b.key('Escape'); await b.key('Escape'); };
// where the text of the page is now: [text, left, right, baseline], untouched lines included
const texts = () => b.run(() => { const p = S.pages[0], v = V.get(p.id), used = new Set(p.objs.map(o => o.line)); return [...v.lines.filter((L, n) => !used.has(n)).map(L => [L.text, L.x, L.x + L.w, L.y]), ...p.objs.filter(o => o.text).map(o => [o.text, o.x, o.x + textWidth(o, o.text), o.y + baseline(o) * o.size])].sort((a, b) => Math.round(a[3] - b[3]) || a[1] - b[1]); });
const find = (list, s) => list.find(q => q[0].includes(s)) || assert.fail(`"${s}" is not in ${list.map(q => q[0]).join(' / ')}`);

test('numbers in a table stay on the right, centred text stays centred', async () => {
  await b.open('table');
  const was = await texts();
  for (const [old, now, side] of [['550', '55000', 1], ['used', 'hardly used', .5], ['1,250', '111,250.00', 1], ['Chairs', 'Chairs and more', 0], ['List of', 'List of all example items', .5], ['City', 'Another City, 1 May 2024', 1]]) {
    const a = find(was, old), at = q => q[1] + (q[2] - q[1]) * side;
    await b.line(old); await b.type(now);
    near(at(find(await texts(), now)), at(a), .6, `while typing ${now}:`);
    const dom = await b.run(() => { const r = editing.e.getBoundingClientRect(), s = document.querySelector('#pages .sheet').getBoundingClientRect(); return [(r.left - s.left) / z, (r.right - s.left) / z]; });
    near(dom[0] + (dom[1] - dom[0]) * side, at(a), 1, `${now} on screen:`);
    await b.key('Escape'); await b.key('Escape');
    near(find(await texts(), now)[3], a[3], .05);
  }
  // the pieces in front of a number go along
  const rs = find(was, 'Rs.'), sum = find(was, '1,325');
  await edit('1,325', '111,325.50');
  const now = await texts();
  near(find(now, '111,325')[2], sum[2]); near(find(now, '111,325')[1] - find(now, 'Rs.')[2], sum[1] - rs[2], .1);
  quiet();
});

test('typing the old number again gives the original back', async () => {
  await b.open('table');
  await b.line('1,325'); await b.type('9'); await b.key('a', {ctrl: true}); await b.type('1,325.50'); await b.key('Escape'); await b.key('Escape');
  assert.deepEqual(await b.objs(), []);
  await b.line('650'); await b.type('123456789012345678901234567890'); await b.key('Escape');
  assert.match(await b.run(() => $('toast').textContent), /wider than its table cell/);
});

test('long text moves on to the next line, and the text stays justified', async () => {
  await b.open('deed');
  const was = await texts();
  await edit('Sri JOHN', 'Sri JOHN EXAMPLE SENIOR THE THIRD');
  const now = await texts(), rows = now.filter(q => q[3] > 140 && q[3] < 182);
  assert.deepEqual(rows.map(q => q[0]), ['Sri JOHN EXAMPLE SENIOR THE THIRD', ', son of Sri Example Person,', 'aged about 40 years, occupation: Business, residing at Plot 12, Example', 'Colony, hereinafter called the DECLARANT.']);
  const right = find(was, 'occupation: Business')[2];
  near(rows[1][2], right); near(rows[2][2], right);
  const ys = was.filter(q => q[3] > 140 && q[3] < 182).map(q => q[3]);
  near(rows[2][3], ys[2], .05); near(rows[3][3], ys[3], .05);
  assert.deepEqual(now.filter(q => q[3] > 182).map(q => q[0]), was.filter(q => q[3] > 182).map(q => q[0]), 'other paragraphs are untouched');
  const [out] = await b.result();
  assert.ok(out.letters.includes('SriJOHNEXAMPLESENIORTHETHIRD,sonofSri'), out.text);   // some of these letters are not in the PDF's font
  assert.ok(out.text.includes(', son of Sri Example Person, aged about 40 years, occupation: Business, residing at Plot 12, Example Colony, hereinafter called the DECLARANT.'), out.text);
  assert.equal(out.letters.split('occupation').length, 2, 'nothing is there twice');
  await b.key('z', {ctrl: true});
  assert.deepEqual(await b.objs(), []);
  quiet();
});

test('shorter text takes words back from the next line; the old text gives the original', async () => {
  await b.open('deed');
  const was = await texts();
  await edit('Sri JOHN', 'Sri JOHN EXAMPLE SENIOR THE THIRD');
  for (const [text, first] of [['John', ', son of Sri Example Person, aged about 40 years, occupation:'], ['Sri JOHN EXAMPLE', null]]) {
    await b.run(() => startEdit(S.pages[0], S.pages[0].objs.find(o => o.b)));
    await b.key('a', {ctrl: true}); await b.type(text); await b.key('Escape'); await b.key('Escape');
    if (first) assert.ok((await texts()).some(q => q[0] === first), JSON.stringify(await texts()));
  }
  assert.deepEqual(await b.objs(), []);
  assert.deepEqual(await texts(), was);
  quiet();
});

test('a paragraph can become longer; a warning comes when it runs into something', async () => {
  await b.open('deed');
  await b.run(() => { $('toast').textContent = ''; });
  const last = find(await texts(), 'called the DECLARANT');
  await edit('called the DECLARANT', 'called the DECLARANT, which expression shall include all heirs and assigns of that person.');
  const now = await texts(), more = now.filter(q => q[3] > last[3] + 5 && q[3] < last[3] + 16);
  near(find(now, 'called the DECLARANT')[3], last[3], .05);
  assert.ok(more.some(q => Math.abs(q[3] - last[3] - 13.5) < .3), JSON.stringify(more));
  assert.match(await b.run(() => $('toast').textContent), /a line longer and runs into/);
  // the last paragraph of page 2 has room below
  await b.run(async () => { $('toast').textContent = ''; goTo(S.pages[1].id); });
  await b.until(() => V.get(S.pages[1].id).pics);
  await b.line('for the record', 1); await b.key('End'); await b.type(' It is kept for as long as the law wants it to be kept, and for some years more than that.'); await b.key('Escape'); await b.key('Escape');
  assert.equal(await b.run(() => $('toast').textContent), '');
  assert.ok((await b.result())[1].text.endsWith('for some years more than that.'));
  quiet();
});

test('a click into the next line while the paragraph is wrapped again edits that line', async () => {
  await b.open('deed');
  await b.line('Sri JOHN'); await b.type('Sri JOHN EXAMPLE SENIOR THE THIRD');
  const l = await b.run(() => { const n = V.get(S.pages[0].id).lines.findIndex(L => L.text.startsWith('occupation')), r = document.querySelector(`#pages .line[data-n="${n}"]`).getBoundingClientRect(); return [r.x + 200, r.y + r.height / 2]; });
  await b.click(...l);
  await b.until(() => editing);
  assert.equal(await b.run(() => editing.o.text.startsWith('aged about 40 years, occupation')), true);
  await b.type('Changed'); await b.key('Escape'); await b.key('Escape');
  assert.ok((await b.result())[0].text.includes('Changed'));
  quiet();
});

test('tables, headings, columns and lists are not taken for one paragraph', async () => {
  await b.open('lines');
  const paras = await b.run(() => { const v = V.get(S.pages[0].id); return parasOf(v.lines, v.rules, S.pages[0]).map(q => q.rows.map(w => w.n.map(n => v.lines[n].text).join(' '))); });
  assert.ok(paras.some(q => q.length === 1 && q[0] === 'Name gypq 0'));
  assert.ok(paras.some(q => q.length === 1 && q[0] === 'Value (here) 2'));
  assert.ok(paras.every(q => q.length === 1), JSON.stringify(paras));
});
