/* Makes the pictures of the README: npm run pictures. They show the real editor at work on a made-up letter. */
import fs from 'node:fs';
import zlib from 'node:zlib';
import {launch, sleep} from '../tests/browser.mjs';

const out = new URL('../docs/', import.meta.url).pathname;
fs.mkdirSync(out, {recursive: true});

/* ---------- several PNGs become one that moves ---------- */
const chunks = b => { const list = []; for (let i = 8; i < b.length;) { const n = b.readUInt32BE(i); list.push([b.toString('latin1', i + 4, i + 8), b.subarray(i + 8, i + 8 + n)]); i += n + 12; } return list; };
const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type, 'latin1'), data]), b = Buffer.alloc(body.length + 8); b.writeUInt32BE(data.length, 0); body.copy(b, 4); b.writeUInt32BE(zlib.crc32(body), body.length + 4); return b; };
const u32 = (...v) => { const b = Buffer.alloc(v.length * 4); v.forEach((n, i) => b.writeUInt32BE(n, i * 4)); return b; };
function animate(frames) {     // [[png, milliseconds]]
  const head = chunks(frames[0][0]).find(c => c[0] === 'IHDR')[1], list = [chunk('IHDR', head), chunk('acTL', u32(frames.length, 0))];
  let n = 0;
  frames.forEach(([png, ms], i) => {
    const all = chunks(png), time = Buffer.alloc(6);
    if (!all.find(c => c[0] === 'IHDR')[1].equals(head)) throw Error('The frames differ in size or kind');
    time.writeUInt16BE(ms, 0); time.writeUInt16BE(1000, 2);
    list.push(chunk('fcTL', Buffer.concat([u32(n++, head.readUInt32BE(0), head.readUInt32BE(4), 0, 0), time])));
    for (const [type, data] of all) if (type === 'IDAT') list.push(i ? chunk('fdAT', Buffer.concat([u32(n++), data])) : chunk('IDAT', data));
  });
  return Buffer.concat([frames[0][0].subarray(0, 8), ...list, chunk('IEND', Buffer.alloc(0))]);
}

/* ---------- the letter ---------- */
const b = await launch({size: '1000,700', scale: 1.5});
const letter = async (left = 155) => {   // where the title begins: 155 is the middle of the text below it
  await b.run(async left => {
    const d = await PDFDocument.create(), p = d.addPage([595, 842]), n = await d.embedFont('Times-Roman'), f = await d.embedFont('Times-Bold'), rule = (x, y, X, Y) => p.drawLine({start: {x, y}, end: {x: X, y: Y}, thickness: .8});
    const put = (s, x, y, size = 12, font = n) => p.drawText(s, {x, y, size, font}), right = (s, x, y) => put(s, x - n.widthOfTextAtSize(s, 12), y);
    put('RENTAL AGREEMENT', left, 778, 18, f); rule(left, 774, left + f.widthOfTextAtSize('RENTAL AGREEMENT', 18), 774);
    ['The owner lets the shop at 12 Example Street to the tenant for one year. The tenant', 'pays the rent on the first day of each month and keeps the rooms clean and in good', 'repair. Either side can end this agreement by giving notice of two months.'].forEach((s, i) => put(s, 72, 738 - i * 16));
    put('The amounts agreed are:', 72, 676);
    const Y = [660, 638, 616, 594]; for (const y of Y) rule(72, y, 420, y); for (const x of [72, 300, 420]) rule(x, 660, x, 594);
    [['Rent for a month', '550'], ['Deposit', '1,100'], ['Cleaning', '45']].forEach(([a, c], i) => { put(a, 80, 645 - i * 22); right(c, 412, 645 - i * 22); });
    put('Signed by both sides on 1 May 2026.', 72, 560);
    savedState = S.pages.length ? stateNow() : ''; window.lastDoc = docs[0]; pickFresh = true; await openFiles([new File([await d.save()], 'agreement.pdf')], true);
  }, left);
  await b.until(() => docs[0] !== lastDoc && hi === 0 && V.get(S.pages[0].id)?.pics && V.get(S.pages[0].id).canvas);
  await sleep(300); await b.run(() => $('toast').classList.remove('show')); await sleep(300);
};
const middle = s => b.run(s => { const p = S.pages[0], v = V.get(p.id), o = p.objs.find(o => o.text?.includes(s)), e = o ? v.objsEl.querySelector(`[data-id="${o.id}"]`) : v.linesEl.querySelector(`[data-n="${v.lines.findIndex(L => L.text.includes(s))}"]`), r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }, s);
const shoot = async () => Buffer.from((await b.send('Page.captureScreenshot', {format: 'png'})).data, 'base64');

/* ---------- the animation, with a mouse pointer and captions that the screenshots would not have ---------- */
const frames = [], frame = async ms => { await sleep(60); frames.push([await shoot(), ms]); };
const pointer = (x, y) => b.run((x, y) => { const e = $('t_mouse') || document.body.appendChild(Object.assign(document.createElement('div'), {id: 't_mouse', innerHTML: '<svg width="22" height="30" viewBox="0 0 22 30"><path d="M2 2v21l5-5 4 9 4-2-4-8h7z" fill="#111" stroke="#fff" stroke-width="1.8"/></svg>'})); e.style.cssText = `position:fixed;z-index:999;pointer-events:none;left:${x - 2}px;top:${y - 2}px`; }, x, y);
const caption = s => b.run(s => { const e = $('t_say') || document.body.appendChild(Object.assign(document.createElement('div'), {id: 't_say'})); e.style.cssText = 'position:fixed;z-index:998;pointer-events:none;right:28px;top:158px;background:#1668e3;color:#fff;font:600 17px system-ui;padding:9px 16px;border-radius:8px'; e.textContent = s; }, s);
await b.go(); await letter(230); await pointer(700, 420); await caption('Any PDF, right in your browser'); await frame(1500);

await caption('Click a number and change it');
let at = await middle('550'); await pointer(...at); await frame(500); await b.click(...at); await b.until(() => editing); await b.send('Input.dispatchKeyEvent', {type: 'keyDown', key: 'a', code: 'KeyA', commands: ['selectAll']}); await frame(600);
for (const s of ['6', '7', '5']) { await b.type(s); await frame(200); }
await b.key('Escape'); await b.key('Escape'); await frame(900);

await caption('Type in a paragraph: it wraps by itself');
at = await middle('repair. Either'); await pointer(...at); await b.click(...at); await b.until(() => editing?.para); await b.run(() => { const M = editing.para, i = M.chars.map(c => c.c).join('').indexOf(' Either'); M.caret = [i, i]; putCaret(M); }); await frame(600);
for (const s of [' The', ' owner', ' pays for', ' repairs of', ' the roof,', ' the walls', ' and the', ' water pipes.']) { await b.type(s); await frame(170); }
await frame(700); await b.key('Escape'); await b.key('Escape'); await b.until(() => $('toast').classList.contains('asks'));

await caption('One click makes room below'); await sleep(350); const q = await b.box('#toast button'); await pointer(q.cx, q.cy); await frame(1300);
await b.click(q.cx, q.cy); await b.until(() => S.pages[0].down && V.get(S.pages[0].id).canvas && V.get(S.pages[0].id).lines && V.get(S.pages[0].id).pics); await sleep(300); await frame(1300);

await b.run(() => $('toast').classList.remove('show')); await sleep(300); await caption('Drag any text to move it');
at = await middle('RENTAL'); const k = await b.run(() => z); await pointer(...at); await frame(500); await b.mouse('mouseMoved', ...at); await b.mouse('mousePressed', ...at, true);
for (let i = 1; i <= 8; i++) { const x = at[0] - i * 75 * k / 8, y = at[1]; await b.mouse('mouseMoved', x, y, true); await pointer(x, y); await frame(70); }
await b.mouse('mouseReleased', at[0] - 75 * k, at[1]); await b.key('Escape'); await frame(500); await pointer(700, 420); await caption('Done. Nothing was uploaded'); await frame(2200);
fs.writeFileSync(out + 'demo.png', animate(frames));

/* ---------- pictures that stand still ---------- */
await b.run(() => { $('t_mouse').remove(); $('t_say').remove(); });
await letter(); await b.click('#findBtn'); await b.until(() => !$('find').hidden); await b.run(() => { $('findText').focus(); }); await b.type('tenant'); await b.run(() => { $('findNew').focus(); }); await b.type('lessee'); await sleep(900); await b.shot(out + 'find.png');
await b.click('#findClose');

await b.open('paper'); await b.run(() => { localStorage.readLangs = '["eng","tel"]'; }); await sleep(400);
await b.until(() => document.querySelector('.scanbar button')); await b.click('.scanbar button'); await b.until(() => $('readDlg').open); await b.click('#readOk');
for (let i = 0; i < 4; i++) if (await b.until(() => !$('readDlg').open).then(() => true, () => false)) break;
await b.run(() => $('toast').classList.remove('show')); await sleep(300);
const sheet = async () => { const v = await b.box('#view'), {data} = await b.send('Page.captureScreenshot', {format: 'png', clip: {x: v.x, y: v.y, width: v.w, height: 360, scale: 1}}); return Buffer.from(data, 'base64'); };
await b.run(() => { view.scrollTop = 60; }); fs.writeFileSync(out + 'scan-before.png', await sheet());
for (const [old, now] of [['506222', '714380'], ['1,25,000', '2,40,000']]) { await b.line(old); await b.send('Input.dispatchKeyEvent', {type: 'keyDown', key: 'a', code: 'KeyA', commands: ['selectAll']}); await b.type(now); await b.key('Escape'); await b.key('Escape'); }
await b.run(() => { select(null); $('toast').classList.remove('show'); view.scrollTop = 60; }); await sleep(400); fs.writeFileSync(out + 'scan-after.png', await sheet());
if (b.errors.length) throw Error(b.errors.join('\n'));
await b.close();
for (const f of fs.readdirSync(out)) console.log(f, Math.round(fs.statSync(out + f).size / 1024) + ' KB');
