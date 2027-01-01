/* Drives the editor in a real, separate Chrome for the tests. Needs Node 22+ and Chrome or Chromium; nothing to install.
   Run all tests with: npm test
   CHROME=/path/to/chrome picks another browser. EDITOR=/path/to/index.html tests another copy of the editor. */
import {spawn, spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const pdf = name => path.join(here, 'pdfs', name + '.pdf');
const EDITOR = pathToFileURL(process.env.EDITOR || path.join(here, '..', 'index.html')).href;
const CHROME = process.env.CHROME || ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome']
  .find(c => spawnSync(c, ['--version'], {stdio: 'ignore'}).status === 0);
const KEYS = {Enter: 13, Escape: 27, Delete: 46, Backspace: 8, Tab: 9, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, End: 35, Home: 36};
export const sleep = ms => new Promise(r => setTimeout(r, ms));

export async function launch({scale = 1, size = '1366,900', url = EDITOR, profile, flags = []} = {}) {
  if (!CHROME) throw Error('No Chrome found. Set CHROME=/path/to/chrome');
  const own = !profile, dir = profile || fs.mkdtempSync(path.join(os.tmpdir(), 'pdf-editor-test-'));
  if (process.platform === 'darwin') flags = ['--hide-scrollbars', ...flags];   // they float over the page for a moment after scrolling, and take clicks
  if (process.platform === 'darwin') size = size.replace(/\d+$/, h => +h + 87);   // on a Mac, the page gets what the window's bars leave, also without a window
  const proc = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${dir}`, '--no-first-run', '--disable-background-timer-throttling', `--window-size=${size}`, `--force-device-scale-factor=${scale}`, ...flags, 'about:blank'], {stdio: ['ignore', 'ignore', 'pipe'], detached: true});
  process.once('exit', () => { try { process.kill(-proc.pid, 'SIGKILL'); if (own) fs.rmSync(dir, {recursive: true, force: true, maxRetries: 10}); } catch { /* closed already */ } });   // also after a crash
  const ws = await new Promise((ok, no) => {
    let out = '';
    proc.stderr.on('data', d => { out += d; const m = out.match(/ws:\/\/\S+/); if (m) ok(m[0]); });
    setTimeout(() => no(Error('Chrome did not start: ' + out.slice(-300))), 20000).unref();
  });
  const port = new URL(ws).port;
  const tab = async target => {
    const sock = new WebSocket(target.webSocketDebuggerUrl), wait = new Map(), errors = [];
    await new Promise(r => sock.onopen = r);
    let id = 0;
    sock.onmessage = m => {
      const d = JSON.parse(m.data);
      if (d.id) { const [ok, no] = wait.get(d.id); wait.delete(d.id); d.error ? no(Error(d.error.message)) : ok(d.result); }
      else if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text);
      else if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') errors.push(d.params.args.map(a => a.value ?? a.description).join(' '));
      else if (d.method === 'Page.javascriptDialogOpening') { t.dialogs.push(d.params.type); t.send('Page.handleJavaScriptDialog', {accept: true}).catch(() => {}); }
    };
    const t = {
      errors, dialogs: [],
      send: (method, params = {}) => new Promise((ok, no) => { wait.set(++id, [ok, no]); sock.send(JSON.stringify({id, method, params})); }),
      // runs a function in the page; the editor's own names (S, V, sel, ...) can be used in it
      async run(f, ...args) {
        const r = await t.send('Runtime.evaluate', {expression: `(${f})(${args.map(a => JSON.stringify(a)).join()})`, awaitPromise: true, returnByValue: true, userGesture: true});
        if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
        return r.result.value;
      },
      async until(f, ...args) { for (const end = Date.now() + 15000; Date.now() < end; await sleep(40)) if (await t.run(f, ...args)) return; throw Error('Timed out waiting for ' + f); },
      async go(to = url) { await t.send('Page.navigate', {url: to}); await sleep(150); await t.until(() => document.readyState === 'complete' && typeof openFiles === 'function'); },
      async give(input, ...files) { const {root} = await t.send('DOM.getDocument'), {nodeId} = await t.send('DOM.querySelector', {nodeId: root.nodeId, selector: input}); await t.send('DOM.setFileInputFiles', {nodeId, files}); },
      async open(name) {       // start afresh with a sample PDF
        await t.run(() => { pickFresh = true; window.lastDoc = docs[0]; savedState = stateNow?.() ?? ''; });
        await t.give('#filePdf', name.includes('/') ? name : pdf(name));
        await t.until(() => docs.length === 1 && docs[0] !== lastDoc && hi === 0 && V.get(S.pages[0].id)?.pics);
      },
      box: sel => t.run(q => { const b = document.querySelector(q)?.getBoundingClientRect(); return b && {x: b.x, y: b.y, w: b.width, h: b.height, cx: b.x + b.width / 2, cy: b.y + b.height / 2}; }, sel),
      mouse: (type, x, y, down) => t.send('Input.dispatchMouseEvent', {type, x, y, button: type === 'mouseMoved' && !down ? 'none' : 'left', buttons: down ? 1 : 0, clickCount: type === 'mouseMoved' ? 0 : 1}),
      async click(x, y) {
        if (typeof x === 'string') { const b = await t.box(x); if (!b) throw Error('Not on the page: ' + x); [x, y] = [b.cx, b.cy]; }
        await t.mouse('mouseMoved', x, y); await t.mouse('mousePressed', x, y, true); await t.mouse('mouseReleased', x, y); await sleep(50);
      },
      async drag(x, y, X, Y) {
        await t.mouse('mouseMoved', x, y); await t.mouse('mousePressed', x, y, true);
        for (let i = 1; i <= 6; i++) await t.mouse('mouseMoved', x + (X - x) * i / 6, y + (Y - y) * i / 6, true);
        await t.mouse('mouseReleased', X, Y); await sleep(50);
      },
      async type(text) { await t.send('Input.insertText', {text}); await sleep(20); },
      async key(k, {ctrl, shift} = {}) {
        const code = KEYS[k] || k.toUpperCase().charCodeAt(0), e = {key: k, code: KEYS[k] ? k : 'Key' + k.toUpperCase(), windowsVirtualKeyCode: code, modifiers: (ctrl ? 2 : 0) + (shift ? 8 : 0), ...(ctrl && k === 'a' ? {commands: ['selectAll']} : {})};
        await t.send('Input.dispatchKeyEvent', {type: 'keyDown', ...e, ...(k === 'Enter' ? {text: '\r'} : k.length === 1 && !ctrl ? {text: k} : {})});
        await t.send('Input.dispatchKeyEvent', {type: 'keyUp', ...e}); await sleep(25);
      },
      async line(text, page = 0, {caret} = {}) {   // click the line of the PDF that contains this text, and wait until it can be typed in; in a paragraph, that line is then selected in it, or with caret only the cursor is put there
        const n = await t.run((q, i) => V.get(S.pages[i].id).lines.findIndex(l => l.text.includes(q)), text, page);
        if (n < 0) throw Error('No such line: ' + text);
        await t.run((i, n) => document.querySelectorAll('#pages .sheet')[i].querySelector(`.line[data-n="${n}"]`).scrollIntoView({block: 'nearest'}), page, n);
        const b = await t.run((i, n) => { const b = document.querySelectorAll('#pages .sheet')[i].querySelector(`.line[data-n="${n}"]`).getBoundingClientRect(); return {cx: b.x + b.width / 2, cy: b.y + b.height / 2}; }, page, n);
        await t.click(b.cx, b.cy);
        await t.until(() => !!editing);
        if (!caret) await t.run(n => { const M = editing.para, k = M ? M.rows.findIndex(r => r.runs.some(a => a.q.line === n)) : -1; if (k < 0) return; const r = M.rows[k], i = r.runs.findIndex(a => a.q.line === n); M.caret = [r.from + r.runs[i].from, i + 1 < r.runs.length ? r.from + r.runs[i + 1].from : r.to]; while (M.chars[M.caret[1] - 1].c === ' ') M.caret[1]--; putCaret(M); styleAtCaret(M); }, n);
        return n;
      },
      async look(clip) {       // a screenshot of part of the window: {dark, box, rows}; what is dark, where, and per row
        if (typeof clip === 'string') { const b = await t.box(clip); clip = {x: b.x, y: b.y, width: b.w, height: b.h}; }
        const {data} = await t.send('Page.captureScreenshot', {format: 'png', clip: {...clip, scale: 1}});
        return t.run(async (data, k) => {
          const im = await createImageBitmap(await (await fetch('data:image/png;base64,' + data)).blob()), c = new OffscreenCanvas(im.width, im.height), x = c.getContext('2d');
          x.drawImage(im, 0, 0);
          const d = x.getImageData(0, 0, im.width, im.height).data, rows = Array(im.height).fill(0);
          let dark = 0, l = 1e9, t = 1e9, r = -1, b = -1;
          for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] < 390) { const px = i / 4 % im.width, py = Math.floor(i / 4 / im.width); dark++; rows[py]++; l = Math.min(l, px); r = Math.max(r, px); t = Math.min(t, py); b = Math.max(b, py); }
          return {dark, box: dark ? [l / k, t / k, (r + 1) / k, (b + 1) / k] : null, rows};
        }, data, scale);
      },
      // the text of the PDF that would be downloaded, per page, with the number of pictures and whether the text can be selected
      result: (flat = false, pages) => t.run(async (flat, pages) => {
        const bytes = await build(flat, pages?.map(n => S.pages[n])), d = await pdfjsLib.getDocument({...drawing, data: bytes}).promise, out = [];
        for (let n = 1; n <= d.numPages; n++) {
          const pg = await d.getPage(n), t = await pg.getTextContent(), ol = await pg.getOperatorList(), O = pdfjsLib.OPS;
          out.push({text: t.items.map(i => i.str).join(' ').replace(/\s+/g, ' ').trim(), letters: t.items.map(i => i.str).join('').replace(/\s/g, ''), pictures: ol.fnArray.filter(f => f === O.paintImageXObject || f === O.paintInlineImageXObject).length, size: pg.getViewport({scale: 1}).viewBox, rotate: pg.rotate});
        }
        return out;
      }, flat, pages),
      raw: pages => t.run(async pages => {   // everything in the downloaded file as one string, with its streams unpacked
        const d = await PDFDocument.load(await build(false, pages?.map(n => S.pages[n])), {updateMetadata: false}), text = b => { let s = ''; for (let i = 0; i < b.length; i += 9999) s += String.fromCharCode(...b.subarray(i, i + 9999)); return s; };
        return d.context.enumerateIndirectObjects().map(([, o]) => { try { return o instanceof PDFLib.PDFRawStream ? o.dict + text(PDFLib.decodePDFRawStream(o).decode()) : String(o); } catch { return String(o.dict || o); } }).join('\n');
      }, pages),
      objs: (page = 0) => t.run(i => S.pages[i].objs.map(o => ({t: o.t, text: o.text, x: o.x, y: o.y, w: o.w, h: o.h, r: o.r, font: FONTS[o.font]?.label || o.font, size: o.size, b: o.b, by: !!o.by, on: !!o.on, shift: o.shift || 0})), page),
      shot: async file => fs.writeFileSync(file, Buffer.from((await t.send('Page.captureScreenshot', {format: 'png'})).data, 'base64')),
      shut: () => { sock.close(); return fetch(`http://127.0.0.1:${port}/json/close/${target.id}`); }
    };
    for (const d of ['Runtime', 'Page', 'DOM']) await t.send(d + '.enable');
    return t;
  };
  const list = async () => (await fetch(`http://127.0.0.1:${port}/json`)).json();
  const first = await tab((await list()).find(t => t.type === 'page'));
  if (url === EDITOR) await first.go();
  return Object.assign(first, {
    async newTab() { const r = await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, {method: 'PUT'}), t = await tab(await r.json()); await t.go(); return t; },
    async close() {
      const gone = new Promise(r => proc.once('exit', r));
      try { process.kill(-proc.pid, 'SIGKILL'); } catch { proc.kill('SIGKILL'); }   // with all its helper processes
      await Promise.race([gone, sleep(3000)]);
      for (let i = 0; own && i < 20; i++) try { fs.rmSync(dir, {recursive: true, force: true}); break; } catch { await sleep(100); }
    }
  });
}
