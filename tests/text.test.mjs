import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {launch, sleep} from './browser.mjs';

let b;
before(async () => { b = await launch(); });
after(() => b.close());
const quiet = () => assert.deepEqual(b.errors.splice(0), []);
const still = () => b.run(() => document.getElementById('still') || document.head.insertAdjacentHTML('beforeend', '<style id="still">.line,.pic{visibility:hidden}.o{box-shadow:none!important;caret-color:transparent!important}.h{display:none}</style>'));

test('text does not move when it is clicked', async () => {
  for (const name of ['deed', 'lines', 'rotated']) {
    await b.open(name);
    const n = await b.run(() => V.get(S.pages[0].id).lines.length);
    for (let i = 0; i < n; i += 3) {
      const off = await b.run(async i => {
        const p = S.pages[0], L = V.get(p.id).lines[i];
        await editLine(p, i);
        const q = document.createElement('span');
        q.style.cssText = 'display:inline-block;width:1px;height:0';
        editing.e.append(q);
        const a = q.getBoundingClientRect(), s = document.querySelector('#pages .sheet').getBoundingClientRect(), at = [(a.left - s.left) / z, (a.bottom - s.top) / z];
        q.remove();
        const [ex, ey] = rot(L.w, 0, L.r);
        finish();
        return [at[0] - L.x - ex, at[1] - L.y - ey];
      }, i);
      assert.ok(Math.abs(off[0]) < 1 && Math.abs(off[1]) < .1, `${name}, line ${i}: the end of the text is off by ${off}`);
    }
  }
  quiet();
});

test('an edit does not cut the lines next to it', async () => {
  await b.open('lines');
  await still();
  try {
  const block = [0, 1, 2], clip = await b.run(() => { const v = V.get(S.pages[0].id), s = v.root.getBoundingClientRect(); return {x: s.x + 50 * z, y: s.y + (v.lines[0].y - 14) * z, width: 400 * z, height: 48 * z}; });
  const without = async gone => {
    await b.run(async gone => { for (const i of gone) { await editLine(S.pages[0], i); editing.o.text = ''; finish(); } }, gone);
    await sleep(100);
    const {dark} = await b.look(clip);
    await b.run(() => { while (hi > 0) travel(-1); });
    return dark;
  };
  const all = await without([]), each = [];
  for (const i of block) each.push(await without(block.filter(n => n !== i)));
  const sum = each.reduce((a, c) => a + c);
  assert.ok(Math.abs(sum - all) < all * .04, `the three lines alone have ${sum} dark pixels, together ${all}`);
  } finally { await b.run(() => document.getElementById('still').remove()); }
});

test('underlines, table borders and fill-in rules stay', async () => {
  await b.open('lines');
  await b.run(async () => { const p = S.pages[0], v = V.get(p.id); for (const [i, L] of v.lines.entries()) if (/^(Name|Value|Under|some)/.test(L.text)) { await editLine(p, i); editing.o.text = ''; finish(); } });
  const cut = await b.run(() => {   // is any rule under a patch?
    const p = S.pages[0], out = [];
    for (const r of V.get(p.id).rules) for (const o of p.objs) for (const q of o.cover.parts) if (Math.min(r[2], q.x + q.w) - Math.max(r[0], q.x) > .1 && Math.min(r[3], q.y + q.h) - Math.max(r[1], q.y) > .1) out.push(o.old);
    return out;
  });
  assert.deepEqual(cut, []);
});

test("edits use the PDF's own font, size and width", async () => {
  await b.open('deed');
  const lines = await b.run(async () => { const p = S.pages[0], out = []; for (const [i, L] of V.get(p.id).lines.entries()) { const o = textFor(p, i); out.push([L.text, o.font.startsWith('pdf-') && !!FONTS[o.font], o.size - L.size, textWidth(o, L.text) - L.w]); } return out; });
  for (const [text, own, size, width] of lines) { assert.ok(own, text); assert.ok(Math.abs(size) < .01 && Math.abs(width) < .3, `${text}: size ${size}, width ${width}`); }
  assert.ok(await b.run(async () => { for (const p of S.pages) if (!(await findLines(await docs[0].pdf.getPage(p.idx + 1), docs[0].lib)).every(L => L.own)) return false; return true; }), 'also on pages that load at the same time');
});

test('the rest of a line makes room, and goes back', async () => {
  await b.open('deed');
  const at = () => b.run(() => { const o = S.pages[0].objs.find(o => o.text.startsWith(', son of')); return [o.x, S.pages[0].objs.filter(o => o.text !== o.old && !o.by).length]; });
  await b.line('Sri JOHN');
  const [x] = await at();
  await b.type('Sri JOHN EXAMPLE SENIOR');
  const [far, n] = await at(); assert.ok(far > x + 20, `${x} -> ${far}`); assert.equal(n, 1, 'this is one change');
  await b.key('Escape'); await b.key('Escape');
  await b.run(() => { const p = S.pages[0]; openPara(p, p.objs[0]); const M = editing.para; M.caret = [0, 'Sri JOHN EXAMPLE SENIOR'.length]; putCaret(M); });
  await b.type('Sri JOHN EXAMPLE'); await b.key('Escape'); await b.key('Escape');
  assert.deepEqual(await b.objs(), []);
  quiet();
});

test('typing, new lines, bold, size, undo and delete', async () => {
  await b.open('deed');
  await b.click('[data-tool=text]');
  const s = await b.box('#pages .sheet');
  await b.click(s.x + 300, s.y + 60);
  await b.type('First'); await b.key('Enter'); await b.type('Second');
  assert.equal(await b.run(() => editing.o.text), 'First\nSecond');
  await b.key('Escape');
  await b.click('[data-flip=b]');
  await b.click('#pSize'); await b.key('a', {ctrl: true}); await b.type('30'); await b.key('Enter');
  let [o] = await b.objs();
  assert.deepEqual([o.b, o.size], [true, 30]);
  await b.run(() => document.activeElement.blur());
  await b.key('Delete');
  assert.equal((await b.objs()).length, 0);
  await b.key('z', {ctrl: true});
  assert.equal((await b.objs()).length, 1);
  quiet();
});

test('Compare shows the original with the changes marked', async () => {
  await b.open('deed');
  assert.deepEqual(await b.run(() => [$('cmp').disabled, $('undo').disabled]), [true, true]);
  await b.line('Survey number'); await b.type('Plot');
  assert.deepEqual(await b.run(() => [$('cmp').disabled, $('undo').disabled]), [false, false], 'also while typing');
  await b.key('Escape');
  assert.equal(await b.run(() => document.querySelector('.was').textContent), 'Before: Survey number');
  await b.click('#cmp');
  assert.deepEqual(await b.run(() => [getComputedStyle(document.querySelector('#pages .o')).visibility, getComputedStyle(document.querySelector('#pages .cover')).backgroundColor]), ['hidden', 'rgb(255, 230, 0)']);
  await b.click('#cmp');
  assert.equal(await b.run(() => comparing()), false);
});
