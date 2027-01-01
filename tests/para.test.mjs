import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {launch, sleep} from './browser.mjs';

let b;
const setup = () => {
  window.t_rows = () => editing.para.rows.map(r => editing.para.chars.slice(r.from, r.to).map(c => c.c).join(''));
  // is everything in step: what is shown, the text, and the objects that go into the PDF?
  window.t_check = () => {
    const M = editing.para, rows = t_rows(), out = [];
    if ([...M.e.children].map(d => d.textContent).join('|') !== rows.join('|')) out.push('shown: ' + [...M.e.children].map(d => d.textContent).join('|') + ' text: ' + rows.join('|'));
    const objs = M.p.objs.filter(o => M.st.mine(o) && o.text.trim()), sheet = document.querySelector('#pages .sheet').getBoundingClientRect();
    M.rows.forEach((r, k) => {
      const t = M.st.row(k).t, mine = objs.filter(o => Math.abs(o.y + baseline(o) * o.size - t) < 5).sort((a, b) => a.x - b.x);
      if (mine.map(o => o.text).join('').replace(/\s/g, '') !== rows[k].replace(/\s/g, '')) out.push(`row ${k} in the PDF: ${mine.map(o => o.text).join('+')} shown: ${rows[k]}`);
      const end = document.createRange(); end.selectNodeContents(M.e.children[k]);
      if (!M.p.rot && mine.length && !/\s$/.test(rows[k])) { const o = mine.at(-1), at = (end.getBoundingClientRect().right - sheet.left) / z, want = o.x + textWidth(o, o.text); if (Math.abs(at - want) > .6) out.push(`row ${k} ends at ${at}, in the PDF at ${want}: ${rows[k]}`); }
    });
    if (objs.length !== new Set(objs.map(o => o.id)).size) out.push('the same id twice');
    return out;
  };
  window.t_file = async bytes => { savedState = S.pages.length ? stateNow() : ''; window.lastDoc = docs[0]; pickFresh = true; await openFiles([new File([bytes], 'x.pdf')], true); };
  // ragged text with a bold and a coloured word in the middle, room below
  window.t_text = async () => {
    const L = PDFLib, d = await PDFDocument.create(), p = d.addPage([595, 842]), n = await d.embedFont('Times-Roman'), f = await d.embedFont('Times-Bold');
    const rows = [[['The office is open on all ', n], ['working days', f], [' of the week from ten in the morning, but', n]], [['not on holidays. Bring the original papers and one copy of each of them, and', n]], [['come some time before the date in the letter, as it can take a while until', n]], [['somebody is free to look at them.', n]]];
    rows.forEach((r, i) => { let x = 70; for (const [s, q] of r) { p.drawText(s, {x, y: 740 - i * 16, size: 12, font: q}); x += q.widthOfTextAtSize(s, 12); } });
    p.drawText('A line of its own further down', {x: 70, y: 500, size: 12, font: n});
    await t_file(await d.save());
  };
};
before(async () => { b = await launch({size: '1366,1000'}); await b.run(setup); });
after(() => b.close());
const quiet = () => assert.deepEqual(b.errors.splice(0), []);
const text = async () => { await b.run(() => t_text()); await b.until(() => docs[0] !== lastDoc && hi === 0 && V.get(S.pages[0].id)?.pics && V.get(S.pages[0].id).canvas); };
const rows = () => b.run(() => t_rows()), check = async why => assert.deepEqual(await b.run(() => t_check()), [], why);
const pick = (a, c) => b.run((a, c) => { const M = editing.para, s = M.chars.map(c => c.c).join(''), i = s.indexOf(a); if (i < 0) throw Error('not there: ' + a); M.caret = [i, c == null ? i + a.length : i + c]; M.goal = null; putCaret(M); }, a, c);
const lines = (y0, y1) => b.run((y0, y1) => V.get(S.pages[0].id).lines.filter(L => L.y > y0 && L.y < y1).sort((a, b) => Math.round(a.y - b.y) || a.x - b.x).map(L => L.text), y0, y1);
const ROWS = ['The office is open on all working days of the week from ten in the morning, but', 'not on holidays. Bring the original papers and one copy of each of them, and', 'come some time before the date in the letter, as it can take a while until', 'somebody is free to look at them.'];

test('a click into a paragraph moves nothing, and closing it changes nothing', async () => {
  for (const name of ['deed', 'turned', 'text']) {
    if (name === 'deed') await b.open(name); else await text();
    if (name === 'turned') await b.run(() => { S.pages[0].rot = 90; layout(); hist = [stateNow()]; hi = 0; });
    const off = await b.run(async () => {
      const p = S.pages[0], v = V.get(p.id), out = []; let paras = 0;
      v.rules = (await marksFor(p)).rules;
      for (const q of parasOf(v.lines, v.rules, p)) {
        if (!openPara(p, {line: q.rows[0].n[0]})) continue;
        paras++;
        out.push(...t_check());
        const M = editing.para, sheet = document.querySelector('#pages .sheet').getBoundingClientRect();
        if (!p.rot) M.rows.forEach((r, k) => M.e.children[k].querySelectorAll('span').forEach((s, i) => {
          const L = v.lines[r.runs[i].q.line], c = document.createElement('span'); c.style.cssText = 'display:inline-block;width:1px;height:0'; s.prepend(c);
          const a = c.getBoundingClientRect(), x = (a.left - sheet.left) / z, y = (a.bottom - sheet.top) / z; c.remove();
          if (Math.abs(x - L.x) > .3 || Math.abs(y - L.y) > .15) out.push(`${L.text}: ${x - L.x}, ${y - L.y}`);
        }));
        finish();
      }
      return [paras, out, p.objs.length, hist.length];
    });
    assert.ok(off[0] > 0, name); assert.deepEqual(off.slice(1), [[], 0, 1], name);
  }
  quiet();
});

test('typing, a new line, deleting over lines, undo and redo', async () => {
  await text();
  await b.line('come some time', 0, {caret: true});
  assert.deepEqual(await rows(), ROWS);
  await pick('Bring', 0); await b.type('Always bring '); await b.key('Delete'); await b.type('t');   // 'Bring' -> 'tring'
  assert.ok((await rows()).join(' ').includes('holidays. Always bring tring the original')); await check('typed');
  await pick('Always', 0); await b.key('Enter'); await check('new line');
  let now = await rows();
  assert.equal(now[1], 'not on holidays.'); assert.ok(now[2].startsWith('Always bring')); assert.equal(now.at(-1).endsWith('look at them.'), true);
  await b.key('Backspace'); await check('joined'); assert.ok((await rows()).join(' ').includes('holidays.Always'));
  await b.type(' '); await check();
  await pick('all working', 0);
  await b.run(() => { const M = editing.para, s = M.chars.map(c => c.c).join(''); M.caret = [s.indexOf('all working'), s.indexOf('the original')]; putCaret(M); });
  await b.type('Sundays only. Show '); await check('replaced over two lines');
  now = await rows(); assert.ok(now.join(' ').startsWith('The office is open on Sundays only. Show the original papers and one copy'), now.join('|'));
  let undone = 0; while (await b.run(() => editing.para.past.length)) { await b.key('z', {ctrl: true}); undone++; }
  assert.deepEqual(await rows(), ROWS); await check('all undone'); assert.ok(undone > 4 && undone < 12, String(undone));
  while (await b.run(() => editing.para.future.length)) await b.key('y', {ctrl: true});
  assert.deepEqual(await rows(), now); await check('all done again');
  await b.key('Escape'); await b.key('Escape');
  const words = now.join(' ');
  await b.run(async () => t_file(await build(false))); await b.until(() => docs[0] !== lastDoc && hi === 0 && V.get(S.pages[0].id)?.pics);
  assert.equal((await lines(90, 200)).join(' ').replace(/\s+/g, ' '), words, 'and so it is in the file');
  assert.deepEqual(await lines(300, 400), ['A line of its own further down']);
  quiet();
});

test('keys: words, ends of lines, up and down, everything', async () => {
  await text(); await b.line('not on', 0, {caret: true});
  const at = () => b.run(() => editing.para.caret), key = async (k, o) => { await b.key(k, o); await sleep(30); };
  await pick('holidays', 0); await key('Home'); assert.deepEqual(await at(), [80, 80]);
  await key('End'); assert.deepEqual(await at(), [156, 156]); await b.type('?'); assert.ok((await rows()).join('/').includes('them, and?/come'), (await rows()).join('/')); await key('Backspace');
  await key('ArrowDown'); assert.equal(await b.run(() => { const M = editing.para; return M.rows.findLastIndex(r => r.from <= M.caret[1]); }), 2); await key('ArrowUp'); await key('ArrowUp');
  assert.equal(await b.run(() => { const M = editing.para; return M.rows.findLastIndex(r => r.from <= M.caret[1]); }), 0);
  // up and down keep to the same place, also over a shorter line; with Shift they select; with Ctrl, Home and End go all the way
  await pick('in the morning', 0); const x = await b.run(() => xOf(editing.para, 0, editing.para.caret[0])), at3 = () => b.run(() => { const M = editing.para, k = M.rows.findLastIndex(r => r.from <= M.caret[1]); return [k, xOf(M, k, M.caret[1] - M.rows[k].from)]; });
  await key('ArrowDown'); await key('ArrowDown'); await key('ArrowDown'); let [k3, x3] = await at3(); assert.equal(k3, 3); assert.ok(x3 < x - 50, 'the last line is shorter');
  await key('ArrowUp'); [k3, x3] = await at3(); assert.equal(k3, 2); assert.ok(Math.abs(x3 - x) < 6, `${x3}, not ${x}`);
  await key('End', {ctrl: true}); const len = await b.run(() => editing.para.chars.length); assert.deepEqual(await at(), [len, len]); await key('Home', {ctrl: true, shift: true}); assert.deepEqual(await at(), [len, 0]);
  await pick('original papers', 0); await key('ArrowLeft'); await key('ArrowLeft'); await key('ArrowRight', {shift: true}); await key('ArrowRight', {shift: true});
  await b.type('E '); assert.ok((await rows()).join(' ').includes('Bring thE original'));
  await b.run(() => { document.execCommand('delete'); }); await key('z', {ctrl: true}); await key('z', {ctrl: true}); await check();
  await key('a', {ctrl: true}); await b.type('Closed.'); await check(); assert.deepEqual(await rows(), ['Closed.']);
  await key('Backspace'); await key('a', {ctrl: true}); await key('Backspace'); await check(); assert.deepEqual(await rows(), ['']);
  await b.type('New'); assert.deepEqual(await rows(), ['New']); await check();
  await b.key('Escape'); await b.key('Escape');
  assert.deepEqual(await b.run(() => S.pages[0].objs.filter(o => o.text).map(o => [o.text, !!o.cover])), [['New', true]]);
  assert.equal((await b.result())[0].text, 'A line of its own further down New');
  quiet();
});

test('bold, size and colour for the selected words, or for all', async () => {
  await text(); await b.line('not on', 0, {caret: true});
  await pick('original papers'); await b.click('[data-flip=b]');
  assert.deepEqual(await b.run(() => [!!editing?.para, document.activeElement === editing.e, String(getSelection())]), [true, true, 'original papers'], 'it stays open, and selected');
  assert.equal(await b.run(() => document.querySelector('[data-flip=b]').getAttribute('aria-pressed')), 'true'); await check('bold');
  await pick('holidays'); await b.run(() => { $('pColor').value = '#cc0000'; $('pColor').dispatchEvent(new Event('input', {bubbles: true})); $('pColor').dispatchEvent(new Event('change', {bubbles: true})); }); await check('red');
  await pick('one copy'); await b.key('b', {ctrl: true}); await b.key('b', {ctrl: true}); await check();
  await b.key('Escape'); await b.key('Escape');
  assert.deepEqual(await b.run(() => S.pages[0].objs.filter(o => o.text && (o.b || o.fat || o.color === '#cc0000')).map(o => [o.text, !!(o.b || o.fat), o.color === '#cc0000']).sort()), [['holidays', false, true], ['original papers', true, false]]);
  await b.run(async () => t_file(await build(false))); await b.until(() => docs[0] !== lastDoc && hi === 0 && V.get(S.pages[0].id)?.pics);
  assert.deepEqual(await b.run(() => V.get(S.pages[0].id).lines.filter(L => L.b || L.fat).map(L => L.text).sort()), ['original papers', 'working days']);
  await b.line('come some', 0, {caret: true}); await b.click('#pSize'); await b.key('a', {ctrl: true}); await b.type('14'); await b.key('Enter'); await check('all bigger');
  assert.ok(await b.run(() => editing.para.chars.every(c => c.s.q.size === 14)));
  assert.equal((await rows()).join(' '), ROWS.join(' '));
  await b.click('[data-do=clear]');
  assert.equal((await b.result())[0].text, 'A line of its own further down');
  await b.key('z', {ctrl: true}); assert.ok((await b.result())[0].text.startsWith('The office'));
  quiet();
});

test('opened again after closing, and after a reload: new lines and styles are still there', async () => {
  await text(); await b.line('not on', 0, {caret: true});
  await pick('Bring', 0); await b.key('Enter'); await b.key('Enter'); await pick('papers'); await b.key('b', {ctrl: true}); await pick('at them.'); await b.key('ArrowRight'); await b.key('Enter'); await b.type('Last words');
  const now = await rows(); assert.equal(now[2], ''); assert.equal(now.at(-1), 'Last words'); await check();
  await b.key('Escape'); await b.key('Escape');
  const again = async () => { const o = await b.run(() => { const o = S.pages[0].objs.find(o => /^come|^and/.test(o.text) || o.at), r = document.querySelector(`#pages .o[data-id="${o.id}"]`).getBoundingClientRect(); return [r.x + 5, r.y + r.height / 2]; }); await b.click(...o); await b.until(() => editing?.para); };
  await again(); assert.deepEqual(await rows(), now); await check('again');
  await pick('free to look', 0); await b.type('really and truly free at that time and also '); await check('longer');   // words move on, but not over a new line made by hand
  const more = await rows(); assert.equal(more.at(-1), 'Last words'); assert.ok(more.at(-2).endsWith('them.'), more.join('|')); assert.equal(more[2], ''); assert.equal(more[1], 'not on holidays.');
  await b.key('Escape'); await b.key('Escape');
  await b.until(() => work.kept === stateNow());
  await b.go(); await b.run(() => showRecent()); await b.click('#recentList .go'); await b.until(() => V.get(S.pages[0]?.id)?.pics && !document.body.classList.contains('busy'));
  assert.equal((await b.result())[0].text.includes('Last words'), true);
  quiet();
});

test('any order of changes keeps the screen, the text and the PDF in step, and undo leads back', async () => {
  for (const name of [null, 'deed']) {
    await b.run(setup);        // the page was loaded anew
    if (name) await b.open(name); else await text();
    await b.line(name ? 'aged about' : 'not on', 0, {caret: true});
    const r = await b.run(() => {
      let s = window.t_seed || 4711, bad = []; const rnd = n => (s = s * 16807 % 2147483647) % n, M = editing.para, before = t_rows();
      for (let i = 0; i < 160 && !bad.length; i++) {
        const n = M.chars.length, a = rnd(n + 1), z = rnd(4) ? Math.min(n, a + rnd(9)) : Math.min(n, a + rnd(120)), what = rnd(12);
        M.caret = [a, z];
        const did = [i, what, a, z];
        if (what < 5) change(M, a, z, ['x', 'word ', ' a few more words', ' ', 'abcdefghij'][rnd(5)]);
        else if (what < 7) { if (a) change(M, a, z, '\n'); }
        else if (what < 9) { if (z > a) change(M, a, z, ''); }
        else if (what < 10) { if (z > a) stylePara('b', !!rnd(2), true); }
        else if (what < 11) { if (z > a) stylePara('color', ['#ff0000', '#0000ff'][rnd(2)], true); }
        else step(M, !!rnd(3));
        bad = t_check().map(q => did + ': ' + q);
        const lost = M.chars.map(c => c.c).join('').replace(/\s/g, ''), got = t_rows().join('').replace(/\s/g, ''); if (lost !== got) bad.push(did + ' lost letters');
      }
      while (M.past.length) step(M, true);
      return {bad, back: JSON.stringify(t_rows()) === JSON.stringify(before), end: t_check()};
    });
    assert.deepEqual(r, {bad: [], back: true, end: []}, name || 'text');
    await b.key('Escape'); await b.key('Escape'); assert.deepEqual(await b.objs(), []);
  }
  quiet();
});

test('copy, paste and drag to select', async () => {
  await text(); await b.line('not on', 0, {caret: true});
  await b.run(() => { const M = editing.para, s = M.chars.map(c => c.c).join(''); M.caret = [s.indexOf('and one copy'), s.indexOf('come some')]; putCaret(M); });
  const got = await b.run(() => { const d = new DataTransfer(); editing.e.dispatchEvent(new ClipboardEvent('copy', {clipboardData: d, bubbles: true, cancelable: true})); return d.getData('text/plain'); });
  assert.equal(got, 'and one copy of each of them, and ', 'copied over the end of a line without a break');
  const paste = t => b.run(t => { const d = new DataTransfer(); d.setData('text/plain', t); editing.e.dispatchEvent(new InputEvent('beforeinput', {inputType: 'insertFromPaste', dataTransfer: d, bubbles: true, cancelable: true})); }, t);
  await paste('and this,\ncopied from a\nnarrow column. '); await check('pasted');
  assert.ok((await rows()).join(' ').includes('original papers and this, copied from a narrow column. come some time'), (await rows()).join('|'));
  await paste('One.\n\nTwo. '); await check(); assert.ok(/column\.[ |]One\.\|Two\. come/.test((await rows()).join('|')), (await rows()).join('|'));
  await b.key('Escape'); await b.key('Escape');
  await text();
  const [a, c] = await b.run(() => [1, 3].map(n => { const v = V.get(S.pages[0].id), i = v.lines.findIndex(L => L.text.startsWith(n === 1 ? 'not on' : 'come some')), r = document.querySelector(`#pages .line[data-n="${i}"]`).getBoundingClientRect(); return [r.x + 1, r.y + r.height / 2]; }));
  await b.click(...a); await b.until(() => editing?.para); await b.drag(...a, ...c); await sleep(60);   // text that is not open is moved by this: see drag.test.mjs
  assert.equal(await b.run(() => { const M = editing.para, [a, b] = rangeOf(M); return M.chars.slice(a, b).map(c => c.c).join(''); }), ROWS[1] + ' ', 'dragging over open text selects it');
  quiet();
});

test('keyboards that put words together: phones, accents, Telugu', async () => {
  await text(); await b.line('not on', 0, {caret: true}); await pick('Bring', 0);
  for (const s of ['h', 'he', 'hel', 'help']) await b.send('Input.imeSetComposition', {text: s, selectionStart: s.length, selectionEnd: s.length});
  assert.ok(await b.run(() => editing.e.textContent.includes('helpBring')), 'shown while it is put together');
  await b.send('Input.insertText', {text: 'helpful '}); await sleep(80);
  await check('put together'); assert.ok((await rows()).join(' ').includes('holidays. helpful Bring'), (await rows()).join('|'));
  await b.type('more '); assert.ok((await rows()).join(' ').includes('helpful more Bring')); await check();
  await b.type('\u0c24\u0c46\u0c32\u0c41\u0c17\u0c41 '); await b.until(() => editing.para && t_check().length === 0); await b.key('Escape'); await b.key('Escape');
  assert.ok((await b.result())[0].letters.includes('\u0c24\u0c46\u0c32\u0c41\u0c17\u0c41'));
  quiet();
});

test('on a turned page, with a finger, and in text from a scan', async () => {
  await text(); await b.run(() => { S.pages[0].rot = 90; layout(); commit(); }); await b.until(() => V.get(S.pages[0].id)?.canvas && V.get(S.pages[0].id).lines);
  await b.line('not on', 0, {caret: true}); await pick('Bring', 0); await b.type('Always bring them. '); await check('turned');
  const across = await b.run(() => { const r = editing.e.children[1].getBoundingClientRect(); return r.height > r.width * 5; }); assert.ok(across, 'it is typed along the turned line');
  await b.key('Escape'); await b.key('Escape'); assert.ok((await b.result())[0].text.includes('holidays. Always bring them. Bring'));
  quiet();
});
