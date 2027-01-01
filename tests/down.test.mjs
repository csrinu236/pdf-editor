import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {launch, sleep} from './browser.mjs';

let b;
const setup = () => {
  const words = 'the office is open on all days of the week from ten in the morning and every person has to bring the original papers with one copy of each of them before the date in the letter'.split(' ');
  const fill = (p, f, x, y, w, n, size, lead, from = 0) => { for (let r = 0, k = from; r < n; r++) { let s = ''; while (f.widthOfTextAtSize(s + ' ' + words[k % words.length], size) < w) s = (s + ' ' + words[k++ % words.length]).trim(); p.drawText(r < n - 1 ? s : s.slice(0, s.length / 2 | 0).trim(), {x, y: y - r * lead, size, font: f}); } };
  const kinds = {
    async letter(d, n, h, L) {   // a paragraph, text, a table, a link, a field, and a footer
      const p = d.addPage([595, 842]), line = (x, y, X, Y) => p.drawLine({start: {x, y}, end: {x: X, y: Y}, thickness: 1});
      p.drawText('A LETTER', {x: 60, y: 780, size: 16, font: h}); fill(p, n, 60, 750, 475, 3, 12, 15); p.drawText('Right below it', {x: 60, y: 696, size: 12, font: h});
      for (const y of [670, 645, 620]) line(60, y, 400, y); for (const x of [60, 200, 400]) line(x, 670, x, 620);
      p.drawText('Name', {x: 66, y: 653, size: 12, font: n}); p.drawText('Sample Person', {x: 206, y: 653, size: 12, font: n}); p.drawText('Area', {x: 66, y: 628, size: 12, font: n}); p.drawText('123 sq ft', {x: 206, y: 628, size: 12, font: n});
      const t = d.getForm().createTextField('who'); t.setText('me'); t.addToPage(p, {x: 60, y: 580, width: 120, height: 20});
      p.node.set(PDFName.of('Annots'), d.context.obj([...p.node.Annots().asArray(), d.context.register(d.context.obj({Type: 'Annot', Subtype: 'Link', Rect: [60, 690, 140, 710], A: {S: 'URI', URI: L.PDFString.of('https://example.com/')}}))]));
      line(60, 60, 535, 60); p.drawText('Page 1 of 1', {x: 270, y: 46, size: 9, font: n});
    },
    async columns(d, n, h) {
      const p = d.addPage([595, 842]); p.drawText('TWO COLUMNS', {x: 60, y: 780, size: 16, font: h}); fill(p, n, 60, 740, 225, 6, 10, 12); fill(p, n, 60, 656, 225, 8, 10, 12, 7); fill(p, n, 310, 740, 225, 20, 10, 12, 11);
      p.drawText('A heading over both', {x: 60, y: 440, size: 13, font: h}); fill(p, n, 60, 416, 475, 4, 10, 12);
    },
    async frame(d, n, h, L) {   // a round frame around the page, a coloured box around the paragraph, a drawing beside it, and a word across the page
      const p = d.addPage([595, 842]), round = (w, h) => `M20 0 L${w - 20} 0 C${w - 9} 0 ${w} 9 ${w} 20 L${w} ${h - 20} C${w} ${h - 9} ${w - 9} ${h} ${w - 20} ${h} L20 ${h} C9 ${h} 0 ${h - 9} 0 ${h - 20} L0 20 C0 9 9 0 20 0 Z`;
      p.drawText('DRAFT', {x: 150, y: 540, size: 80, font: h, rotate: L.degrees(45), color: L.rgb(.85, .85, .85)});
      p.drawSvgPath(round(535, 782), {x: 30, y: 812, borderColor: L.rgb(0, 0, 0), borderWidth: 2}); p.drawSvgPath('M40 0 C60 0 80 20 80 40 C80 60 60 80 40 80 C20 80 0 60 0 40 C0 20 20 0 40 0 Z M20 20 L60 60', {x: 450, y: 740, borderColor: L.rgb(0, 0, 1), borderWidth: 3});
      p.drawRectangle({x: 60, y: 640, width: 350, height: 110, color: L.rgb(.9, .95, 1), opacity: .5}); fill(p, n, 70, 725, 320, 3, 12, 15); p.drawText('More in the box', {x: 70, y: 660, size: 12, font: n}); fill(p, n, 70, 600, 440, 6, 12, 15, 8);
    },
    async raw(d, n, h, L) {      // the other ways to write text: several pieces after one position, line commands, spacing, a form in a form, a picture in the code
      const p = d.addPage([595, 842]), code = s => d.context.register(d.context.stream(s)), form = (s, more) => d.context.register(d.context.stream(s, {Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 300, 40], Resources: {Font: {F: n.ref}, ...more}}));
      const inner = form('BT /F 12 Tf 10 8 Td (Inside two) Tj ( forms) Tj ET 0 0 100 2 re f'), outer = form('q 1 0 0 1 20 10 cm /In Do Q', {XObject: {In: inner}});
      p.node.set(PDFName.of('Resources'), d.context.obj({Font: {F: n.ref, H: h.ref}, XObject: {Out: outer}}));
      p.node.set(PDFName.of('Contents'), code(`BT /F 12 Tf 15 TL 60 750 Td (the office is open on all days of the week from ten in the) Tj (morning and every) ' (person has to bring papers) ' ET
        q 60 690 100 1 re W* n 0 0 595 842 re f Q BT /F 12 Tf 60 670 Td (One ) Tj /H 12 Tf (two ) Tj /F 12 Tf [(th) -30 (ree)] TJ 15 TL T* (Next ) Tj (row) Tj 2 1 (wide words) " 0 Tw 0 Tc T* (plain) Tj 0 -40 Td (after) Tj 1 0 0 1 300 585 Tm (far) Tj ET
        q .5 0 0 .5 60 520 cm /Out Do Q q 20 0 0 20 400 560 cm BI /W 2 /H 2 /BPC 8 /CS /G /F /AHx ID 00FF8000> EI Q
        .5 w 300 500 m 320 540 360 540 380 500 c h B 60 100 m 60 480 l S`));
    },
    async across(d, n) {         // two columns, but each line of both is written in one go
      const p = d.addPage([595, 842]), left = words.join(' ').match(/.{30,38}(?= )/g).slice(0, 4), right = [words, words, words].flat().join(' ').slice(20).match(/\S.{36,42}(?= )/g), code = [];
      for (let i = 0; i < 8; i++) { const s = i === 2 ? 'of each' : left[i % 4].trim(), y = 750 - i * 12; code.push(`1 0 0 1 60 ${y} Tm (${s}) Tj [${-(250 - n.widthOfTextAtSize(s, 10)) * 100} (${right[i].trim()})] TJ`); }
      p.node.set(PDFName.of('Resources'), d.context.obj({Font: {F: n.ref}})); p.node.set(PDFName.of('Contents'), d.context.register(d.context.stream(`BT /F 10 Tf ${code.join('\n')} ET`)));
    },
    async full(d, n) { const p = d.addPage([595, 842]); for (let i = 0; i < 11; i++) fill(p, n, 60, 815 - i * 75, 475, 5, 12, 15, i * 3); }
  };
  window.t_give = async bytes => { savedState = S.pages.length ? stateNow() : ''; window.lastDoc = docs[0]; pickFresh = true; await openFiles([new File([bytes], 'v.pdf')], true); };
  window.t_page = async kind => { const d = await PDFDocument.create(); await kinds[kind](d, await d.embedFont('Times-Roman'), await d.embedFont('Helvetica-Bold'), PDFLib); await t_give(await d.save()); };
  window.t_at = (...starts) => starts.map(s => { const L = V.get(S.pages[0].id).lines.find(L => L.text.startsWith(s)); return L && Math.round(L.y * 10) / 10; });
  window.t_draw = async pg => { const vp = pg.getViewport({scale: 2}), c = document.createElement('canvas'); c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height); await pg.render({canvasContext: c.getContext('2d'), viewport: vp}).promise; return c.getContext('2d').getImageData(0, 0, c.width, c.height); };
  // make room of d points under the paragraph that has this text, and count the dots that are not where they should be. still(x, y): what has to stay
  window.t_dots = async (text, d, stay = []) => {
    const p = S.pages[0], v = V.get(p.id), n = v.lines.findIndex(L => L.text.includes(text)), q = parasOf(v.lines, v.rules, p).find(q => q.rows.some(w => w.n.includes(n))), last = q.rows.at(-1), o = {id: 't', t: 'text', at: [q.id, q.rows.length], text: 'x', font: 'Times', size: last.size, r: 0, x: last.s0, y: 0};
    o.y = last.t + d - baseline(o) * o.size;
    const plan = await roomFor({...p, objs: [o]}, q.id); if (!plan.move) return plan;
    const m = plan.move, a = await t_draw(await sourceOf(p)), c = await t_draw((await movedPage({...p, down: [m]})).pg), W = a.width, same = (i, j) => Math.abs(a.data[i] - c.data[j]) + Math.abs(a.data[i + 1] - c.data[j + 1]) + Math.abs(a.data[i + 2] - c.data[j + 2]) < 200;
    let bad = 0, moved = 0; const where = [1e9, 1e9, 0, 0], miss = (x, y) => { bad++; where.splice(0, 4, Math.min(where[0], x), Math.min(where[1], y), Math.max(where[2], x), Math.max(where[3], y)); };
    for (let y = 0; y < a.height; y++) for (let x = 0; x < W; x++) {
      const px = x / 2, py = (y + .5) / 2, r = m.parts.find(r => px >= r[0] && px <= r[2] && py > r[1] + d && py <= r[3] + d), j = (y * W + x) * 4;
      if (stay.some(s => px > s[0] && px < s[2] && py > s[1] && py < s[3])) { if (!same(j, j)) miss(px, py); continue; }
      if (!r && m.parts.some(r => px >= r[0] && px <= r[2] && py > r[1] - 1 && py <= r[1] + d + 1)) continue;
      const i = r ? j - d * 2 * W * 4 : j;
      if (r && a.data[i] < 128) moved++;
      if (!same(i, j)) miss(px, py);
    }
    return {bad, where: bad ? where : 0, moved, parts: m.parts.length};
  };
};
before(async () => { b = await launch({size: '1366,1000'}); await b.run(setup); });
after(() => b.close());
const quiet = () => assert.deepEqual(b.errors.splice(0), []), ready = () => b.until(() => docs[0] !== lastDoc && hi === 0 && V.get(S.pages[0].id)?.pics && V.get(S.pages[0].id).canvas);
const open = async kind => { await b.run(kind => t_page(kind), kind); await ready(); }, drawn = () => b.until(() => { const v = V.get(S.pages[0].id); return v.canvas && v.lines && v.pics; });
const grow = async text => { await b.line('the office is', 0, {caret: true}); await b.run(() => { editing.para.caret = [0, 0]; putCaret(editing.para); }); await b.type(text); await b.key('Escape'); await b.key('Escape'); await sleep(60); };
const MORE = 'some more words are written here in front so that this paragraph gets longer than it was by just one line of it ', BELOW = ['Right below', 'Name', 'Area', 'Page 1'], at = (...s) => b.run((...s) => t_at(...s), ...s);

test('a paragraph gets a line longer: one click moves what is below it, but not the footer; with links, fields and what was added', async () => {
  await open('letter'); const was = await at('A LETTER', ...BELOW);
  await b.run(() => { const p = S.pages[0]; p.objs.push({id: 'mark', t: 'hl', x: 60, y: 210, w: 60, h: 16, r: 0, color: '#ffe600'}, {id: 'top', t: 'hl', x: 60, y: 50, w: 60, h: 16, r: 0, color: '#ffe600'}); drawObjs(p); commit(); });
  await b.line('123 sq ft'); await b.key('End'); await b.type(' only'); await b.key('Escape'); await b.key('Escape');
  await grow(MORE);
  assert.match(await b.run(() => $('toast').textContent), /^This paragraph is now a line longer( and runs into what is below it)?\.Move the rest down$/);
  await b.click('#toast button'); await b.until(() => S.pages[0].down); await drawn();
  assert.deepEqual(await at('A LETTER', ...BELOW), was.map((y, i) => i && i < 4 ? y + 15 : y), 'what is below goes 15 points down; the title and the footer stay');
  const objs = await b.run(() => S.pages[0].objs.filter(o => o.t === 'hl' || o.text.includes('only')).map(o => [o.text || o.id, Math.round(o.y + (o.text ? baseline(o) * o.size : 0))])); assert.deepEqual(objs.sort(), [['123 sq ft only', 842 - 628 + 15], ['mark', 225], ['top', 50]]);
  const c = await b.run(() => { const o = S.pages[0].objs.find(o => o.old === '123 sq ft'), q = o.cover.parts[0]; return [q.y, q.y + q.h]; }); assert.ok(c[0] < 220 && c[1] > 229 && c[1] < 236, 'the patch under the changed text went with it: ' + c);
  const file = async () => b.run(async () => { const pg = await (await openPdf({data: await build(false)})).getPage(1), an = await pg.getAnnotations(), t = await pg.getTextContent(); return {rects: an.map(a => [a.subtype, a.fieldValue || a.url, a.rect.map(Math.round)]), text: t.items.filter(i => i.str.trim()).map(i => [i.str, Math.round(842 - i.transform[5])]), rules: (await findMarks(pg)).rules.filter(r => r[2] - r[0] > 300).map(r => Math.round((r[1] + r[3]) / 2))}; });
  const f = await file();
  assert.deepEqual(f.rects.sort(), [['Link', 'https://example.com/', [60, 675, 140, 695]], ['Widget', 'me', [60, 565, 181, 586]]]);
  assert.deepEqual(f.text.filter(t => /^(Right|Name|123|Page)/.test(t[0])), [['Right below it', 161], ['Name', 204], ['Page 1 of 1', 796], ['123 sq ft only', 229]]); assert.ok(!f.text.some(t => t[0] === '123 sq ft'), 'the old text is gone');
  assert.deepEqual(f.rules, [187, 212, 237, 782], 'the lines of the table went with it; the one over the footer did not');

  await b.key('z', {ctrl: true}); await drawn(); assert.deepEqual(await at(...BELOW), was.slice(1)); assert.equal(await b.run(() => S.pages[0].down ?? null), null);
  await b.key('y', {ctrl: true}); await drawn(); assert.deepEqual(await at('Name', 'Page 1'), [was[2] + 15, was[4]]);
  await b.line('Name'); await b.key('End'); await b.type('s'); await b.key('Escape'); await b.key('Escape');   // still to be edited as before
  assert.ok((await b.result())[0].text.includes('Names'));
  quiet();
});

test('longer again: only the new lines are added; kept after a reload; Compare shows the page as it was', async () => {
  await open('letter'); const was = await at('Right below', 'Page 1');
  await grow(MORE); await b.click('#toast button'); await b.until(() => S.pages[0].down); await drawn();
  await b.line('some more words', 0, {caret: true}).catch(() => 0);
  if (!await b.run(() => !!editing)) { const o = await b.box('#pages .o.text'); await b.click(o.cx, o.cy); await b.until(() => editing); }
  await b.run(() => { editing.para.caret = [0, 0]; putCaret(editing.para); }); await b.type(MORE); await b.key('Escape'); await b.key('Escape'); await sleep(60);
  await b.click('#toast button'); await b.until(() => S.pages[0].down?.length === 2); await drawn();
  assert.deepEqual(await at('Right below', 'Page 1'), [was[0] + 30, was[1]]); assert.deepEqual(await b.run(() => S.pages[0].down.map(m => Math.round(m.d))), [15, 15]);

  const dark = () => b.run(() => { const v = V.get(S.pages[0].id), c = v.canvas, k = c.width / 595, d = c.getContext('2d').getImageData(55 * k, 134 * k, 90 * k, 14 * k).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 128) n++; return n; });
  assert.equal(await dark(), 0, 'nothing is left there'); await b.click('#cmp'); await b.until(() => comparing()); await sleep(300); assert.ok(await dark() > 50, 'there it was'); await b.click('#cmp'); await sleep(300); assert.equal(await dark(), 0);
  await b.run(() => writeBackup()); const id = await b.run(() => work.id); await b.go(); await b.run(setup); await b.run(id => openWork(id), id); await b.until(() => S.pages.length && V.get(S.pages[0].id)?.pics);
  assert.deepEqual(await at('Right below', 'Page 1'), [was[0] + 30, was[1]]);
  assert.match((await b.result())[0].text, /Right below it/);
  quiet();
});

test('columns, frames, drawings and a word across the page: dot by dot', async () => {
  const dots = (...a) => b.run((...a) => t_dots(...a), ...a);
  await open('columns');       // the other column goes on beside it and stays; what is below both goes down
  let r = await dots('the office is', 12); assert.ok(r.bad < 40 && r.moved > 1000, JSON.stringify(r)); assert.equal(r.parts, 2);
  await open('frame');         // the drawing beside the box and the word across the page stay, the box gets taller, and the frame is as it was
  r = await dots('the office is', 15, [[448, 100, 532, 200]]); assert.ok(r.bad < 40 && r.moved > 500, JSON.stringify(r));
  const word = await b.run(async () => Promise.all([sourceOf(S.pages[0]), [...movedPages.values()].at(-1).then(m => m.pg)].map(async pg => { const t = (await (await pg).getTextContent()).items.find(i => i.str.startsWith('DRAFT')); return t.transform.slice(4).map(Math.round); }))); assert.deepEqual(word[1], word[0]);
  const [box, edge] = await b.run(async () => { const p = S.pages[0], a = await marksOf(await sourceOf(p)); return [a.shapes.filter(s => s.rect).map(s => s.box.map(Math.round)), a.shapes.length]; }); assert.deepEqual(box, [[60, 92, 410, 202]]); assert.ok(edge > 2);
  await open('raw');
  r = await dots('the office is', 20); assert.ok(r.bad < 30 && r.moved > 500, JSON.stringify(r));
  await open('across');
  r = await dots('the office is', 12); assert.ok(r.bad < 30 && r.moved > 500 && r.parts === 1, JSON.stringify(r)); assert.ok(await b.run(async () => (await [...movedPages.values()].at(-1)) && parasOf(V.get(S.pages[0].id).lines, V.get(S.pages[0].id).rules, S.pages[0]).length > 2));
  for (const [file, text] of [['deed', 'occupation'], ['table', '']]) { await b.open(file); const t = text || await b.run(() => V.get(S.pages[0].id).lines[0].text); r = await dots(t, 14); assert.ok(r.why || r.bad < 40, file + JSON.stringify(r)); }
  quiet();
});

test('no room, a scan, or two things done at once: then nothing moves', async () => {
  await open('full'); await grow(MORE);
  assert.match(await b.run(() => $('toast').textContent), /runs into what is below it. There is no empty space left on this page to move the rest down/); assert.equal(await b.run(() => !!document.querySelector('#toast button')), false);
  await open('letter'); await grow(MORE); const before = await b.run(() => hist.length);
  await b.run(async () => { const id = S.pages[0].id, para = S.pages[0].objs.find(o => o.at).at[0], real = window.movedPage; window.movedPage = async p => { const m = await real(p); S.pages[0].objs.push({id: 'new', t: 'hl', x: 9, y: 9, w: 9, h: 9, r: 0, color: '#ffe600'}); commit(); return m; }; await makeRoom(id, para); window.movedPage = real; });
  assert.deepEqual(await b.run(() => [S.pages[0].down ?? null, hist.length]), [null, before + 1]);
  quiet();
});
