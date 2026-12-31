/* Photos of a paper on a table, made in the browser, with corners that are known. Runs in the page: await b.run(fakePhotos) */
export function fakePhotos() {
  // a page of the open PDF, photographed: {seed, desk: 'wood' | 'cloth' | 'light' | 'clutter' | 'none', w, h, tilt, shade, noise}
  window.fakePhoto = async ({seed = 1, desk = 'wood', w = 1500, h = 2000, tilt = .06, shade = .4, noise = 8, page = 1, spin = 0} = {}) => {
    let s = seed * 7919 + 13; const rnd = () => (s = s * 16807 % 2147483647) / 2147483647, pm = q => (rnd() * 2 - 1) * q;
    const pg = await docs[0].pdf.getPage(page), vp = pg.getViewport({scale: 2.4}), sheet = document.createElement('canvas');
    sheet.width = vp.width; sheet.height = vp.height;
    await pg.render({canvasContext: sheet.getContext('2d', {willReadFrequently: true}), viewport: vp, background: '#ffffff'}).promise;
    const P = sheet.getContext('2d').getImageData(0, 0, sheet.width, sheet.height), lies = Math.abs(Math.sin(spin)) > .7, k = Math.min(w * .78 / (lies ? sheet.height : sheet.width), h * .78 / (lies ? sheet.width : sheet.height)), W = sheet.width * k, H = sheet.height * k, cx = w / 2 + pm(w * .04), cy = h / 2 + pm(h * .04), a = pm(.12) + spin;
    const corners = [[-W / 2, -H / 2], [W / 2, -H / 2], [W / 2, H / 2], [-W / 2, H / 2]].map(([x, y]) => [cx + x * Math.cos(a) - y * Math.sin(a) + pm(w * tilt), cy + x * Math.sin(a) + y * Math.cos(a) + pm(h * tilt)]);
    const {h: m} = mapping(corners, [[0, 0], [sheet.width, 0], [sheet.width, sheet.height], [0, sheet.height]]), c = document.createElement('canvas'), x = c.getContext('2d', {willReadFrequently: true});
    c.width = w; c.height = h;
    const base = {wood: [120, 82, 50], cloth: [70, 90, 130], light: [178, 172, 164], clutter: [96, 92, 90], none: [110, 140, 90]}[desk];
    x.fillStyle = `rgb(${base})`; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 70; i++) { const q = pm(desk === 'light' ? 6 : 18); x.fillStyle = `rgba(${base.map(v => Math.round(v + q))},.6)`; if (desk === 'wood') x.fillRect(0, rnd() * h, w, 4 + rnd() * 40); else x.fillRect(rnd() * w, rnd() * h, rnd() * 200, rnd() * 200); }
    if (desk === 'clutter') { x.fillStyle = '#e9e4da'; x.save(); x.translate(w * .02, h * .05); x.rotate(.3); x.fillRect(-w * .2, -h * .1, w * .3, h * .2); x.restore(); x.fillStyle = '#b03030'; x.beginPath(); x.arc(w * .95, h * .1, w * .09, 0, 7); x.fill(); x.fillStyle = '#222'; x.fillRect(w * .1, h * .965, w * .6, h * .02); }
    if (desk === 'none') for (let i = 0; i < 60; i++) { x.fillStyle = `hsl(${rnd() * 360} 40% ${20 + rnd() * 60}%)`; x.beginPath(); x.arc(rnd() * w, rnd() * h, rnd() * w * .2, 0, 7); x.fill(); }
    const im = x.getImageData(0, 0, w, h), d = im.data, dir = rnd() * 6.3, u = Math.cos(dir), v = Math.sin(dir);
    for (let Y = 0; Y < h; Y++) for (let X = 0; X < w; X++) {
      const i = (Y * w + X) * 4;
      if (desk !== 'none') { const z = m[6] * X + m[7] * Y + 1, a = (m[0] * X + m[1] * Y + m[2]) / z, b = (m[3] * X + m[4] * Y + m[5]) / z; if (a >= 0 && b >= 0 && a < sheet.width && b < sheet.height) { const q = ((b | 0) * sheet.width + (a | 0)) * 4; d[i] = P.data[q] * .93; d[i + 1] = P.data[q + 1] * .91; d[i + 2] = P.data[q + 2] * .86; } }
      const t = ((X / w - .5) * u + (Y / h - .5) * v), l = 1 - shade * (.5 + Math.tanh(t * 5) / 2), q = pm(noise);   // a shadow with a soft edge
      for (let n = 0; n < 3; n++) d[i + n] = d[i + n] * l + q;
    }
    x.putImageData(im, 0, 0);
    const o = document.createElement('canvas'); o.width = w; o.height = h; const y = o.getContext('2d'); y.filter = 'blur(1px)'; y.drawImage(c, 0, 0);
    return {c: o, corners: corners.map(([a, b]) => [a / w, b / h])};
  };
  window.photoFile = async (o, name = 'photo.jpg') => { const {c, corners} = await fakePhoto(o); return {file: new File([await new Promise(r => c.toBlob(r, 'image/jpeg', .9))], name, {type: 'image/jpeg'}), corners}; };
  window.missed = (a, b) => a && Math.max(...a.map((p, i) => Math.max(Math.abs(p[0] - b[i][0]), Math.abs(p[1] - b[i][1]))));   // the worst corner, as a part of the photo
}
