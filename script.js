'use strict';
/* Telugu and Hindi. Their letters join and change shape, so text needs shaping before it can go into a PDF. HarfBuzz does that,
   as it does inside Chrome and Firefox, with the same Noto fonts that are used on screen: the PDF shows what the page shows. */

const SCRIPTS = {
  te: {name: 'Telugu', css: 'Editor Telugu', file: 'telugu', range: 'U+C00-C7F', test: /[\u0c00-\u0c7f]/},
  hi: {name: 'Hindi', css: 'Editor Hindi', file: 'hindi', range: 'U+900-97F,U+20B9,U+A8E0-A8FF', test: /[\u0900-\u097f\u20b9\ua8e0-\ua8ff]/}   // with the rupee sign
};
const SCRIPTCSS = Object.values(SCRIPTS).map(s => `"${s.css}"`).join();
const scriptOf = c => { for (const k in SCRIPTS) if (SCRIPTS[k].test.test(c)) return k; return ''; };

const scriptJobs = {};
function loadScripts(text) {   // fetch the fonts for the letters in this text; null if there is nothing to wait for
  const need = Object.keys(SCRIPTS).filter(k => !SCRIPTS[k].ready && SCRIPTS[k].test.test(text));
  if (!need.length) return null;
  return Promise.all(need.map(k => scriptJobs[k] ||= (async () => {
    const s = SCRIPTS[k];
    s.files = [await unpack(s.file, k + '.ttf'), await unpack(s.file, k + '-bold.ttf')];
    for (const [i, bytes] of s.files.entries()) document.fonts.add(await new FontFace(s.css, bytes, {weight: i ? 'bold' : 'normal', unicodeRange: s.range}).load());
    s.ready = true;
    probes.clear();
  })().catch(e => { delete scriptJobs[k]; throw e; })));
}

/* ---------- HarfBuzz ---------- */

async function startWasm(bytes) {   // its functions, and small helpers for its memory
  let x;
  const grow = n => { const have = x.memory.buffer.byteLength; if (n > have) x.memory.grow(Math.ceil((n - have) / 65536)); return 1; }, no = () => 0;
  const mod = await WebAssembly.compile(bytes), given = {};
  for (const i of WebAssembly.Module.imports(mod)) (given[i.module] ||= {})[i.name] = i.name === 'emscripten_resize_heap' ? grow : no;
  x = (await WebAssembly.instantiate(mod, given)).exports;
  (x._initialize || x.__wasm_call_ctors)?.();
  const put = b => { const at = x.malloc(b.length || 1); new Uint8Array(x.memory.buffer).set(b, at); return at; };
  const face = b => { const at = put(b), blob = x.hb_blob_create(at, b.length, 2, 0, 0); return x.hb_face_create(blob, 0); };
  return {x, put, face};
}
const wasm = {};
const shaper = () => wasm.shape ||= unpack('shaping', 'harfbuzz.wasm').then(startWasm);
const cutter = () => wasm.cut ||= unpack('shaping', 'subset.wasm').then(startWasm);

const TAG = s => [...s].reduce((n, c) => n << 8 | c.charCodeAt(0), 0) >>> 0;
function shapeWith({x, put}, font, text) {   // [{gid, at: place in the text, ax, dx, dy}] in font units
  const buf = x.hb_buffer_create(), u = new Uint16Array([...Array(text.length).keys()].map(i => text.charCodeAt(i))), at = put(new Uint8Array(u.buffer));
  x.hb_buffer_add_utf16(buf, at, text.length, 0, text.length);
  x.hb_buffer_guess_segment_properties(buf);
  const kern = put(new Uint8Array(new Uint32Array([TAG('kern'), 0, 0, 0xffffffff]).buffer));   // the page shows text without kerning too
  x.hb_shape(font, buf, kern, 1);
  const n = x.hb_buffer_get_length(buf), i = x.hb_buffer_get_glyph_infos(buf, 0) >> 2, p = x.hb_buffer_get_glyph_positions(buf, 0) >> 2, m = new Int32Array(x.memory.buffer), out = [];
  for (let k = 0; k < n; k++) out.push({gid: m[i + k * 5], at: m[i + k * 5 + 2], ax: m[p + k * 5], dx: m[p + k * 5 + 2], dy: m[p + k * 5 + 3]});
  for (const q of [at, kern]) x.free(q);
  x.hb_buffer_destroy(buf);
  return out;
}
async function cutFont(bytes, gids) {   // the font with only these glyphs, at their old numbers
  const {x, face} = await cutter(), f = face(bytes), input = x.hb_subset_input_create_or_fail(), set = x.hb_subset_input_glyph_set(input), drop = x.hb_subset_input_set(input, 3);
  for (const g of gids) x.hb_set_add(set, g);
  for (const t of ['GSUB', 'GPOS', 'GDEF']) x.hb_set_add(drop, TAG(t));
  x.hb_subset_input_set_flags(input, 1 | 2 | 0x200);   // no hints, keep the glyph numbers, no glyphs that others could turn into
  const cut = x.hb_subset_or_fail(f, input);
  if (!cut) throw Error('The font could not be made smaller');
  const blob = x.hb_face_reference_blob(cut), at = x.hb_blob_get_data(blob, 0), out = new Uint8Array(x.memory.buffer).slice(at, at + x.hb_blob_get_length(blob));
  x.hb_subset_input_destroy(input); x.hb_face_destroy(cut); x.hb_face_destroy(f);
  return out;
}

/* ---------- writing it into a PDF ---------- */

/* Splits a line by how each part gets into the PDF: own = by the PDF's own font, std = by a built-in PDF font,
   te and hi = by the fonts above, pic = as a small picture with invisible text. Returns [[kind, text, start]]. */
const PLAIN = new Set(new TextDecoder('windows-1252').decode(Uint8Array.from({length: 224}, (_, i) => i + 32)).replace(/[\x7f-\x9f]/g, ''));   // what the built-in PDF fonts can write
function split(o, s) {
  const F = FONTS[o.font], out = [];
  let i = 0;
  for (const c of s) {
    const last = out.at(-1), own = F && (c === ' ' || F.enc.has(c));
    const k = own ? 'own' : /[\u200c\u200d]/.test(c) && last ? last[0] : scriptOf(c) || (PLAIN.has(c) && !F?.full ? 'std' : 'pic');
    if (last?.[0] === k) last[1] += c; else out.push([k, c, i]);
    i += c.length;
  }
  return out;
}

const u16 = s => [...Array(s.length).keys()].map(i => s.charCodeAt(i).toString(16).padStart(4, '0')).join('');
const cmapOf = body => `/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def /CMapName /Adobe-Identity-UCS def /CMapType 2 def
1 begincodespacerange <0000> <ffff> endcodespacerange
${body}
endcmap CMapName currentdict /CMap defineresource pop end end`;
function wideFont(doc, ref, {name, file, map, unicode, dw, w = [], box = [0, -300, 1000, 1000]}) {   // a font with two-byte codes: map says which glyph each code draws
  const c = doc.context, S = PDFLib.PDFString.of;
  c.assign(ref, c.obj({Type: 'Font', Subtype: 'Type0', BaseFont: name, Encoding: 'Identity-H', ToUnicode: c.register(c.flateStream(cmapOf(unicode))),
    DescendantFonts: [c.obj({Type: 'Font', Subtype: 'CIDFontType2', BaseFont: name, CIDSystemInfo: {Registry: S('Adobe'), Ordering: S('Identity'), Supplement: 0}, CIDToGIDMap: c.register(c.flateStream(map)), DW: dw, W: w,
      FontDescriptor: c.register(c.obj({Type: 'FontDescriptor', FontName: name, Flags: 4, FontBBox: box, ItalicAngle: 0, Ascent: box[3], Descent: box[1], CapHeight: 700, StemV: 80, FontFile2: c.register(c.flateStream(file, {Length1: file.length}))}))})]}));
}

async function writeShaped(doc, pg, [x, y], a, o, k, text, fonts) {   // Telugu or Hindi
  const h = await shaper(), key = k + (o.b ? '-bold' : ''), f = fonts[key] ||= (() => {
    const face = h.face(SCRIPTS[k].files[o.b ? 1 : 0]);
    return {ref: doc.context.nextRef(), k, bold: !!o.b, font: h.x.hb_font_create(face), em: h.x.hb_face_get_upem(face), codes: new Map(), used: [null]};
  })();
  const list = shapeWith(h, f.font, text), L = PDFLib, c = rgb(o.color), m = 1000 / f.em;
  let out = '', row = '', move = 0, rise = 0;
  const flush = () => { if (row) out += `[${row}] TJ `; row = ''; };
  for (let i = 0; i < list.length;) {
    let j = i;
    while (j < list.length && list[j].at === list[i].at) j++;    // the glyphs of one syllable share its letters, so that its text can be found and copied
    const chars = [...text.slice(list[i].at, list[j]?.at ?? text.length)], n = j - i;
    for (let q = 0; q < n; q++) {
      const g = list[i + q], says = q < n - 1 ? chars[q] || '' : chars.slice(q).join(''), id = g.gid + ' ' + says;
      if (!f.codes.has(id)) { f.codes.set(id, f.used.length); f.used.push({gid: g.gid, says: says || '\u200c', w: h.x.hb_font_get_glyph_h_advance(f.font, g.gid) * m}); }
      const code = f.codes.get(id);
      if (g.dy !== rise) { move && (row += ` ${(-move).toFixed(1)} `); move = 0; flush(); rise = g.dy; out += `${(rise / f.em * o.size).toFixed(3)} Ts `; }
      move += g.dx * m;
      if (Math.abs(move) > .05) row += ` ${(-move).toFixed(1)} `;
      row += `<${code.toString(16).padStart(4, '0')}>`;
      move = (g.ax - g.dx) * m - f.used[code].w;
    }
    i = j;
  }
  flush();
  const lean = o.i ? .25 : 0, cos = Math.cos(a), sin = Math.sin(a);
  pg.pushOperators(L.pushGraphicsState(), L.beginText(), L.setFillingRgbColor(c.red, c.green, c.blue), L.setFontAndSize(pg.node.newFontDictionary('Noto', f.ref), o.size),
    L.setTextMatrix(cos, sin, lean * cos - sin, lean * sin + cos, x, y), L.PDFOperator.of(out.trim()), L.endText(), L.popGraphicsState());
}
async function writeHidden(doc, pg, [x, y], a, size, width, text, fonts) {   // invisible text over a picture of it, to search and copy
  const L = PDFLib, f = fonts.hidden ||= {ref: doc.context.nextRef(), hidden: await unpack('blank', 'blank.ttf'), rare: []}, chars = [...text], stretch = width / (chars.length * size * .5) * 100;
  if (!text || !(stretch > 0)) return;
  const codes = chars.map(c => {  // a letter's code is its Unicode number; emoji and the like are beyond two bytes and get the codes that no letter has
    if (c.length === 1) return u16(c);
    if (!f.rare.includes(c)) f.rare.push(c);
    return (0xd800 + f.rare.indexOf(c) % 2048).toString(16);
  }).join('');
  pg.pushOperators(L.pushGraphicsState(), L.beginText(), L.setFontAndSize(pg.node.newFontDictionary('Hidden', f.ref), size), L.setTextMatrix(Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), x, y),
    L.PDFOperator.of(`3 Tr ${stretch.toFixed(2)} Tz <${codes}> Tj`), L.endText(), L.popGraphicsState());
}
async function finishFonts(doc, fonts) {   // once it is known which glyphs are used
  for (const f of Object.values(fonts)) {
    if (f?.hidden) wideFont(doc, f.ref, {name: 'Invisible', file: f.hidden, map: new Uint8Array(131072), dw: 500,
      unicode: '2 beginbfrange\n<0000> <d7ff> <0000>\n<e000> <ffff> <e000>\nendbfrange\n' + f.rare.slice(0, 2048).map((c, i) => `1 beginbfchar <${(0xd800 + i).toString(16)}> <${u16(c)}> endbfchar`).join('\n')});
    if (!f?.codes) continue;
    const map = new Uint8Array(f.used.length * 2), rows = [], w = [];
    f.used.forEach((g, i) => { if (!g) return; map[i * 2] = g.gid >> 8; map[i * 2 + 1] = g.gid & 255; rows.push(`<${i.toString(16).padStart(4, '0')}> <${u16(g.says)}>`); w.push(Math.round(g.w * 10) / 10); });
    let unicode = '';
    for (let i = 0; i < rows.length; i += 100) unicode += `${Math.min(100, rows.length - i)} beginbfchar\n${rows.slice(i, i + 100).join('\n')}\nendbfchar\n`;
    const name = `${uid().replace(/[^a-z]/g, 'x').slice(0, 6).padEnd(6, 'x').toUpperCase()}+NotoSans${f.k === 'te' ? 'Telugu' : 'Devanagari'}-${f.bold ? 'Bold' : 'Regular'}`;
    wideFont(doc, f.ref, {name, file: await cutFont(SCRIPTS[f.k].files[f.bold ? 1 : 0], new Set(f.used.filter(Boolean).map(g => g.gid))), map, unicode, dw: 1000, w: [1, w]});
  }
}
