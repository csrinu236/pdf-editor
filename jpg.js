'use strict';
/* Saving pages as JPG pictures: one page gives a picture, more give a zip file with all of them. */

async function pagesAsJpg(pages, dpi, name, tell = () => {}) {   // returns {name, blob}
  const doc = await openPdf({data: await build(false, pages)}), out = [], wide = String(pages.length).length;
  try {
    for (let n = 1; n <= pages.length; n++) {
      tell(n);
      const pg = await doc.getPage(n), s = pg.getViewport({scale: 1}), k = Math.min(dpi / 72, Math.sqrt(16e6 / (s.width * s.height))), vp = pg.getViewport({scale: k}), c = document.createElement('canvas');   // browsers on phones can't make bigger pictures than that
      c.width = Math.round(vp.width); c.height = Math.round(vp.height);
      await pg.render({canvasContext: c.getContext('2d', {alpha: false}), viewport: vp, background: '#ffffff', intent: 'print'}).promise;
      const b = await new Promise(r => c.toBlob(r, 'image/jpeg', .92));
      if (!b) throw Error(`page ${n} is too big for a picture`);
      const d = new Uint8Array(await b.arrayBuffer()), real = Math.round(k * 72);
      if (d[2] === 0xff && d[3] === 0xe0) d.set([1, real >> 8, real & 255, real >> 8, real & 255], 13);   // so that it prints in its real size
      out.push({name: pages.length > 1 ? `${name}-page-${String(S.pages.indexOf(pages[n - 1]) + 1).padStart(wide, '0')}.jpg` : name + '.jpg', data: d});
      c.width = c.height = 0;
      pg.cleanup();
    }
  } finally { doc.loadingTask.destroy(); }
  return out.length === 1 ? {name: out[0].name, blob: new Blob([out[0].data], {type: 'image/jpeg'})} : {name: name + '.zip', blob: zipOf(out)};
}

const CRC = Uint32Array.from({length: 256}, (_, n) => { for (let i = 0; i < 8; i++) n = n & 1 ? n >>> 1 ^ 0xedb88320 : n >>> 1; return n >>> 0; });
function zipOf(files) {        // [{name, data}] as they are: JPGs don't get smaller
  const parts = [], list = [], now = new Date(), when = [now.getHours() << 11 | now.getMinutes() << 5 | now.getSeconds() >> 1, now.getFullYear() - 1980 << 9 | now.getMonth() + 1 << 5 | now.getDate()];
  const bytes = (...q) => { const d = new DataView(new ArrayBuffer(q.reduce((n, [s]) => n + s, 0))); let at = 0; for (const [s, v] of q) { s === 4 ? d.setUint32(at, v, true) : d.setUint16(at, v, true); at += s; } return d.buffer; };
  let at = 0, size = 0;
  for (const {name, data} of files) {
    const n = new TextEncoder().encode(name);
    let c = ~0;
    for (const b of data) c = CRC[(c ^ b) & 255] ^ c >>> 8;
    const info = [[2, 20], [2, 0x800], [2, 0], [2, when[0]], [2, when[1]], [4, ~c >>> 0], [4, data.length], [4, data.length], [2, n.length], [2, 0]];   // 0x800: names are UTF-8
    const head = bytes([4, 0x04034b50], ...info), entry = bytes([4, 0x02014b50], [2, 20], ...info, [2, 0], [2, 0], [2, 0], [4, 0], [4, at]);
    parts.push(head, n, data); list.push(entry, n);
    at += head.byteLength + n.length + data.length; size += entry.byteLength + n.length;
  }
  return new Blob([...parts, ...list, bytes([4, 0x06054b50], [2, 0], [2, 0], [2, files.length], [2, files.length], [4, size], [4, at], [2, 0])], {type: 'application/zip'});
}
