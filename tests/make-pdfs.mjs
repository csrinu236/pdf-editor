/* Makes the sample PDFs in tests/pdfs. They are kept in the repository, so this is only needed to change them: npm run make-pdfs */
import {createRequire} from 'node:module';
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
  await save('form', d);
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
  scan: `<style>@page{size:A4;margin:0}body{margin:0}img{width:210mm;height:297mm;display:block}</style><img src="SCAN">`
};
if (Object.keys(web).some(want)) {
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
  await b.close();
}
