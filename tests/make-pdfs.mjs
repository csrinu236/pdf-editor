/* Makes the sample PDFs in tests/pdfs. They are kept in the repository, so this is only needed to change them: npm run make-pdfs */
import {createRequire} from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
import {launch, pdf} from './browser.mjs';

const L = createRequire(import.meta.url)('../lib/pdf-lib.min.js'), only = process.argv.slice(2), want = n => !only.length || only.includes(n);
const save = async (name, d) => fs.writeFileSync(pdf(name), await d.save());

if (want('lines')) {           // tight lines, a table, underlines, in fonts that are not embedded
  const d = await L.PDFDocument.create(), t = await d.embedFont('Times-Roman'), b = await d.embedFont('Times-Bold'), p = d.addPage([595.28, 841.89]);
  let y = 780;
  for (const lead of [1, 1.1, 1.2, 1.4]) {
    ['Tight line one of the block (gypq)', '_________ day of __________, 20____, by: party', 'Bold line three, (hdflb) gypq'].forEach((s, i) => p.drawText(s, {x: 60, y: y - i * 14 * lead, size: 14, font: i === 2 ? b : t}));
    y -= 14 * lead * 3 + 24;
  }
  for (let i = 0; i <= 3; i++) p.drawLine({start: {x: 60, y: 500 - i * 16}, end: {x: 460, y: 500 - i * 16}, thickness: .7});
  for (const x of [60, 200, 460]) p.drawLine({start: {x, y: 500}, end: {x, y: 452}, thickness: .7});
  for (let i = 0; i < 3; i++) { p.drawText('Name gypq ' + i, {x: 62, y: 488 - i * 16, size: 13, font: t}); p.drawText('Value (here) ' + i, {x: 202, y: 488 - i * 16, size: 13, font: t}); }
  p.drawText('Underlined heading gypq', {x: 60, y: 410, size: 16, font: b});
  p.drawRectangle({x: 60, y: 407.6, width: b.widthOfTextAtSize('Underlined heading gypq', 16), height: .8, color: L.rgb(0, 0, 0)});
  p.drawText('Fill in here:', {x: 60, y: 340, size: 13, font: t});
  p.drawLine({start: {x: 130, y: 338}, end: {x: 400, y: 338}, thickness: .6});
  p.drawText('some value', {x: 140, y: 340, size: 13, font: t});
  await save('lines', d);
}
if (want('rotated')) {         // a page that is stored sideways
  const d = await L.PDFDocument.create(), f = await d.embedFont('Helvetica'), p = d.addPage([595.28, 841.89]);
  p.setRotation(L.degrees(90));
  p.drawText('Text on a sideways page', {x: 200, y: 100, size: 18, font: f, rotate: L.degrees(90)});
  await save('rotated', d);
}
if (want('form')) {            // fields to fill in
  const d = await L.PDFDocument.create(), f = await d.embedFont('Helvetica'), p = d.addPage([595.28, 841.89]), form = d.getForm();
  const label = (s, y) => p.drawText(s, {x: 60, y, size: 12, font: f});
  label('Name', 744); const name = form.createTextField('person.name'); name.addToPage(p, {x: 160, y: 738, width: 240, height: 22, font: f});
  label('Address', 700); const adr = form.createTextField('person.address'); adr.enableMultiline(); adr.setText('Old address'); adr.addToPage(p, {x: 160, y: 660, width: 240, height: 54, font: f});
  label('I agree', 624); form.createCheckBox('agree').addToPage(p, {x: 160, y: 620, width: 16, height: 16});
  label('Colour', 584); const c = form.createRadioGroup('colour'); c.addOptionToPage('red', p, {x: 160, y: 580, width: 16, height: 16}); c.addOptionToPage('blue', p, {x: 200, y: 580, width: 16, height: 16});
  label('Country', 544); const s = form.createDropdown('country'); s.addOptions(['India', 'Nepal', 'Bhutan']); s.addToPage(p, {x: 160, y: 538, width: 140, height: 22, font: f});
  // page 2: the name again, one box for each digit, a sum on the right, a locked field, a list; page 3 is stored sideways
  const q = d.addPage([595.28, 841.89]), on = (field, y, w = 240, h = 22) => field.addToPage(q, {x: 160, y, width: w, height: h, font: f});
  on(name, 738);
  const pin = form.createTextField('pin'); pin.setMaxLength(6); pin.enableCombing(); on(pin, 698, 120);
  const sum = form.createTextField('sum'); sum.setAlignment(2); on(sum, 658, 120);
  const no = form.createTextField('locked'); no.setText('Fixed'); no.enableReadOnly(); on(no, 618);
  const l = form.createOptionList('days'); l.addOptions(['Monday', 'Tuesday', 'Friday']); l.enableMultiselect(); on(l, 540, 120, 60);
  const t = d.addPage([595.28, 841.89]); t.setRotation(L.degrees(90));
  const side = form.createTextField('side'); side.addToPage(t, {x: 200, y: 100, width: 200, height: 24, font: f, rotate: L.degrees(90)});
  const turned = form.createTextField('turned'); turned.addToPage(t, {x: 200, y: 400, width: 200, height: 24, font: f});   // stands on its side on the screen
  await save('form', d);
}
if (want('symbols')) {         // fonts that the PDF names but doesn't bring along
  const d = await L.PDFDocument.create(), s = await d.embedFont('Symbol'), z = await d.embedFont('ZapfDingbats'), p = d.addPage([400, 300]), N = L.PDFName.of;
  p.drawText('\u03b1\u03b2\u03b3 \u2211', {x: 40, y: 220, size: 30, font: s});
  p.drawText('\u2714 \u2706', {x: 40, y: 160, size: 30, font: z});
  const kid = d.context.register(d.context.obj({Type: 'Font', Subtype: 'CIDFontType0', BaseFont: 'STSong-Light', CIDSystemInfo: {Registry: L.PDFString.of('Adobe'), Ordering: L.PDFString.of('GB1'), Supplement: 2}, DW: 1000,
    FontDescriptor: d.context.register(d.context.obj({Type: 'FontDescriptor', FontName: 'STSong-Light', Flags: 6, FontBBox: [-25, -254, 1000, 880], ItalicAngle: 0, Ascent: 880, Descent: -120, CapHeight: 880, StemV: 93}))}));
  const font = p.node.newFontDictionary('Song', d.context.register(d.context.obj({Type: 'Font', Subtype: 'Type0', BaseFont: 'STSong-Light', Encoding: 'UniGB-UCS2-H', DescendantFonts: [kid]})));
  p.pushOperators(L.beginText(), L.setFontAndSize(font, 30), L.setTextMatrix(1, 0, 0, 1, 40, 90), L.showText(L.PDFHexString.of('4F60597D')), L.endText());
  await save('symbols', d);
}

const web = {
  deed: `<style>@page{size:A4;margin:25mm}body{font:12pt/1.15 "DejaVu Serif",serif;text-align:justify;margin:0}p{margin:0 0 8pt}td{border:1px solid #000;padding:0 3pt}table{border-collapse:collapse;width:100%}</style>
    <p style="text-align:center"><b><u>DEED OF EXAMPLE</u></b></p>
    <p>This Deed of Example is made at Sample City on this the day of _________ day of __________, 20____, by: the party named below, who gladly signs (page 1).</p>
    <p><b>Sri JOHN EXAMPLE</b>, son of Sri Example Person, aged about 40 years, occupation: Business, residing at Plot 12, Example Colony, hereinafter called the DECLARANT.</p>
    <p>Whereas the <u>declarant is the absolute owner</u> of the property described in the schedule, and has been in peaceful possession and enjoyment of it.</p>
    <table><tr><td>Survey number</td><td>123/45 gypq</td></tr><tr><td>Boundary (east)</td><td>Property of Example</td></tr></table>
    <p style="break-before:page">Page two repeats the survey number 123/45 and the name of Sri John Example, so that both can be found again.</p>
    <p>The declarant signs here in the presence of two witnesses, on the day first written above, and keeps one copy of this deed for the record.</p>`,
  photo: `<style>@page{size:A4;margin:20mm}body{font:12pt "DejaVu Serif",serif;margin:0;height:240mm;position:relative}img{position:absolute;width:75mm;height:50mm}</style><p>Photos on this page:</p>
    <img src="PHOTO" style="left:0;top:20mm"><b style="position:absolute;left:6mm;top:58mm;color:#fff;font-size:15pt">Caption here</b>
    <img src="PHOTO" style="left:95mm;top:32mm;transform:rotate(90deg)"><img src="PHOTO" style="left:0;top:90mm;width:50mm;border-radius:50%;object-fit:cover">
    <p style="position:absolute;top:150mm">Text under the photos.</p>`,
  table: `<style>@page{size:A4;margin:25mm}body{font:11pt/1.25 "DejaVu Sans",sans-serif;margin:0}table{border-collapse:collapse;width:120mm}td{border:.7pt solid #000;padding:1pt 4pt;height:6mm}td+td{text-align:right}td+td+td{text-align:center}h3{text-align:center;margin:0 0 6mm;font-size:14pt}p{margin:0 0 5mm}.d{text-align:right}</style>
    <h3>List of example items</h3><p class="d">City, 1 May 2024</p><p>The items below are only examples and have no meaning at all, but this text is long enough to need three lines on the page, which shows the editor how wide the text of the page is and that its lines go all the way to the margin.</p>
    <table><tr><td>Chairs</td><td>550</td><td>new</td></tr><tr><td>Tables</td><td>550</td><td>used</td></tr><tr><td>Lamps</td><td>650</td><td>new</td></tr></table>
    <table style="margin-top:8mm"><tr><td>Rent</td><td>1,250.00</td><td>paid</td></tr><tr><td>Power</td><td>75.50</td><td>open</td></tr><tr><td>Total</td><td><b>Rs.</b> 1,325.50</td><td>open</td></tr></table>`,
  caption: `<style>@page{size:A4;margin:20mm}body{font:12pt/1.3 "DejaVu Serif",serif;margin:0}figure{margin:0 0 14mm;width:75mm;text-align:center}img{width:75mm;height:50mm;display:block;margin-bottom:2mm}p{margin:0;width:75mm}</style>
    <figure><img src="PHOTO">Figure 1: the hill<br>behind the house</figure><img src="PHOTO"><p>This is not a caption but the start of a paragraph that goes on for some lines under the photo, so it has to stay where it is when the photo is moved.</p>`,
  scan: `<style>@page{size:A4;margin:0}body{margin:0}img{width:210mm;height:297mm;display:block}</style><img src="SCAN">`
};
if ([...Object.keys(web), 'read', 'paper'].some(want)) {
  const b = await launch({url: 'about:blank'}).catch(e => { throw e; });
  const [photo, scan] = await b.run(() => {
    const make = (w, h, f, type) => { const c = document.createElement('canvas'); c.width = w; c.height = h; f(c.getContext('2d')); return c.toDataURL(type, .9); };
    return [make(900, 600, x => {
      for (let i = 0; i < 900; i += 4) for (let j = 0; j < 600; j += 4) { x.fillStyle = `rgb(${40 + i * 160 / 900},${90 + j * 120 / 600},${200 - i * 120 / 900})`; x.fillRect(i, j, 4, 4); }
      x.fillStyle = 'rgb(255,220,80)'; x.beginPath(); x.arc(690, 140, 70, 0, 7); x.fill();
      x.fillStyle = 'rgb(60,90,60)'; x.beginPath(); x.moveTo(0, 600); x.lineTo(250, 260); x.lineTo(520, 600); x.fill();
    }, 'image/jpeg'), make(1654, 2339, x => {
      x.fillStyle = '#fbfaf6'; x.fillRect(0, 0, 1654, 2339); x.fillStyle = '#1a1a1a';
      x.font = 'bold 60px "DejaVu Serif",serif'; x.fillText('Scanned letter', 200, 300);
      x.font = '40px "DejaVu Serif",serif'; ['This page is only a picture of text.', 'It has no letters that can be selected.', 'The number of the file is 4711.'].forEach((s, i) => x.fillText(s, 200, 460 + i * 80));
    }, 'image/jpeg')];
  });
  for (const [name, html] of Object.entries(web)) if (want(name)) {
    await b.run(h => { document.open(); document.write('<!doctype html>' + h); document.close(); return new Promise(r => { onload = r; setTimeout(r, 1500); }); }, html.replaceAll('PHOTO', photo).replace('SCAN', scan));
    fs.writeFileSync(pdf(name), Buffer.from((await b.send('Page.printToPDF', {preferCSSPageSize: true, printBackground: true})).data, 'base64'));
  }
  if (want('paper')) {         // a real-looking scan: crooked, a bit dirty, with a table and Telugu
    const te = fs.readFileSync(path.join(path.dirname(pdf('x')), '../../lib/data/telugu.js'), 'utf8').match(/"te.ttf":"([^"]+)"/)[1];
    await b.send('Emulation.setDeviceMetricsOverride', {width: 794, height: 1123, deviceScaleFactor: 2.1, mobile: false});
    await b.run(te => { document.open(); document.write(`<!doctype html><style>@font-face{font-family:Te;src:url(data:font/ttf;base64,${te})}body{margin:0;background:#f7f4ec;overflow:hidden}main{margin:90px 85px;font:16px/1.45 "Liberation Serif",serif;color:#222;transform:rotate(.35deg)}h1{font-size:23px;text-align:center}table{border-collapse:collapse;width:520px;margin:22px 0}td{border:1.4px solid #333;padding:3px 8px}td+td{text-align:right}.tight td{line-height:.88;padding:0 8px}.te{font:17px/1.7 Te}</style>
      <main><h1>DEED OF EXAMPLE</h1><p style="text-align:justify">This deed is only an example and was made at Sample City on the first day of May. The party named below lives at Plot 12, Example Colony, and signs this page in the presence of two witnesses, who also know that nothing in it is true.</p>
      <table><tr><td>Survey number</td><td>506222</td></tr><tr><td>Area of the plot</td><td>550</td></tr><tr class=tight><td>Price in rupees</td><td>1,25,000</td></tr></table>
      <p>Signed by the party on 14 May 2024.</p><p class="te">\u0c36\u0c4d\u0c30\u0c40 \u0c30\u0c3e\u0c2e\u0c2f\u0c4d\u0c2f \u0c17\u0c3e\u0c30\u0c41 \u0c24\u0c46\u0c32\u0c02\u0c17\u0c3e\u0c23 \u0c30\u0c3e\u0c37\u0c4d\u0c1f\u0c4d\u0c30\u0c02\u0c32\u0c4b \u0c28\u0c3f\u0c35\u0c38\u0c3f\u0c38\u0c4d\u0c24\u0c41\u0c28\u0c4d\u0c28\u0c3e\u0c30\u0c41</p></main>`); document.close(); return document.fonts.load('17px Te', '\u0c36').then(() => document.fonts.ready).then(() => 1); }, te);
    const {data} = await b.send('Page.captureScreenshot', {format: 'png', clip: {x: 0, y: 0, width: 794, height: 1123, scale: 1}});
    const jpg = await b.run(async data => {
      const im = new Image(); im.src = 'data:image/png;base64,' + data; await im.decode();
      const c = document.createElement('canvas'), x = c.getContext('2d'); c.width = im.width; c.height = im.height; x.filter = 'blur(.6px)'; x.drawImage(im, 0, 0);
      const d = x.getImageData(0, 0, c.width, c.height); let s = 7;
      for (let i = 0; i < d.data.length; i += 4) { s = (s * 16807) % 2147483647; const v = (s % 23) - 11 - 14 * (i / 4 % c.width) / c.width; for (let j = 0; j < 3; j++) d.data[i + j] += v; }
      x.putImageData(d, 0, 0); return c.toDataURL('image/jpeg', .82);
    }, data);
    const d = await L.PDFDocument.create(), p = d.addPage([595.28, 841.89]);
    p.drawImage(await d.embedJpg(jpg), {x: 0, y: 0, width: 595.28, height: 841.89});
    await save('paper', d);
  }
  if (want('read')) {          // a scan with invisible text over it, as scanning programs make them
    const d = await L.PDFDocument.create(), p = d.addPage([595.28, 841.89]), f = await d.embedFont('Helvetica'), k = 595.28 / 1654;
    p.drawImage(await d.embedJpg(scan), {x: 0, y: 0, width: 595.28, height: 841.89});
    p.pushOperators(L.setTextRenderingMode(3));
    ['This page is only a picture of text.', 'It has no letters that can be selected.', 'The number of the file is 4711.'].forEach((s, i) => p.drawText(s, {x: 200 * k, y: 841.89 - (460 + i * 80) * k, size: 40 * k * 1.12, font: f}));
    p.pushOperators(L.setTextRenderingMode(0));
    await save('read', d);
  }
  await b.close();
}
