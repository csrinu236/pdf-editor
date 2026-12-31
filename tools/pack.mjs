/* Browsers don't let a page opened from a folder read other files, but they do let it load scripts.
   So files the editor needs are kept in lib/data as scripts. This makes one: node tools/pack.mjs out.js name=file ... (or a folder) */
import fs from 'node:fs';
import path from 'node:path';

const [out, ...list] = process.argv.slice(2), all = {};
for (const a of list) {
  const [name, file] = a.includes('=') ? a.split('=') : ['', a];
  if (fs.statSync(file).isDirectory()) for (const f of fs.readdirSync(file).sort()) { if (!/licen[sc]e/i.test(f)) all[f.replace(/\.bcmap$/, '')] = path.join(file, f); }
  else all[name || path.basename(file)] = file;
}
fs.writeFileSync(out, `pack({\n${Object.entries(all).map(([n, f]) => `${JSON.stringify(n)}:"${fs.readFileSync(f).toString('base64')}"`).join(',\n')}\n});\n`);
console.log(out, Object.keys(all).length, 'files,', Math.round(fs.statSync(out).size / 1024), 'KB');
