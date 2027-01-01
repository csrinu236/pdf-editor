'use strict';
/* PDFs that are locked with a password. pdf-lib can't read or write those, so qpdf takes the lock off when a file is opened, and puts one on at download. */

const stopped = Error('Cancelled');   // the user closed the question: nothing went wrong
let qpdfWasm = null;
async function qpdf(bytes, ...args) {   // the arguments that qpdf has, with /in and /out as the files
  qpdfWasm ||= await unpack('lock', 'qpdf.wasm');
  const said = [], log = (...a) => said.push(a.join(' ')), file = async () => new Response(qpdfWasm, {headers: {'Content-Type': 'application/wasm'}});
  const q = await qpdfCode({log, error: log, warn: log}, file)({locateFile: name => name});
  q.FS.writeFile('/in', bytes);
  let code, out = null;
  try { code = q.callMain([...args, '/in', '/out']); } catch (e) { code = 2; log(e.message); }
  if (code !== 2) try { out = q.FS.readFile('/out'); } catch { /* it wrote none */ }
  return {out, said: said.join('\n')};
}

async function unlock(name, sealed) {   // returns {bytes, pass, held}: without the lock, the password it opened with, and whether changing it needed another one
  const look = async p => {
    for (const q of new Set([p, p.normalize('NFC'), p.normalize('NFKC')])) {   // accents can be typed in more than one way
      const r = await qpdf(sealed, '--password=' + q, '--json', '--json-key=encrypt');
      if (r.out) return {...JSON.parse(new TextDecoder().decode(r.out)).encrypt, pass: q};
      if (!/invalid password/.test(r.said)) { console.warn(r.said); throw Error(`${name} is locked in a way that can't be opened here`); }
    }
    return null;
  };
  let is = await look(''), key = is;
  for (let again = false; !is; again = true) key = is = await look(await askPass(name, false, again));
  const held = !is.ownerpasswordmatched && !is.capabilities.modifyother;   // its author does not want it to be changed by everybody
  for (let again = false; held && !key?.ownerpasswordmatched; again = true) key = await look(await askPass(name, true, again));
  const {out, said} = await qpdf(sealed, '--password=' + key.pass, '--decrypt');
  if (!out) { console.warn(said); throw Error(`${name} can't be read. It may be damaged.`); }
  return {bytes: out, pass: is.pass, held};
}
const passTooLong = pass => new TextEncoder().encode(pass.normalize('NFC')).length > 127;   // PDF readers look at no more than that
async function lockUp(bytes, open, change = '') {
  open = open.normalize('NFC'); change = change.normalize('NFC');
  const owner = change || open;            // editing needs at least the password that opens it
  const args = ['--encrypt', '--user-password=' + open, '--owner-password=' + owner, '--bits=256'];
  if (change && change !== open) args.push('--modify=none', '--print=full', '--extract=y');   // opens for anyone, but is marked not to be edited
  args.push('--');
  const {out, said} = await qpdf(bytes, ...args);
  if (!out) throw Error('the password could not be set. ' + said);
  return out;
}

function askPass(name, change, again) {
  $('passName').textContent = name;
  $('passWhy').textContent = change ? 'Its author has locked it against changes. To edit it, type the password that allows changing it.' : 'Type the password that opens it. It is only used here, in your browser.';
  $('passBad').hidden = !again;
  $('passBad').textContent = change ? 'This is not the password for changing it.' : 'This password does not open it.';
  $('passText').value = '';
  $('passDlg').returnValue = '';
  $('passDlg').showModal();
  $('passText').focus();
  return new Promise((ok, no) => { $('passDlg').onclose = () => $('passDlg').returnValue === 'ok' ? ok($('passText').value) : no(stopped); });
}
$('passCancel').onclick = () => $('passDlg').close('');
const toggleShow = (field, btn) => $(btn).onclick = () => {
  const show = $(field).type === 'password';
  $(field).type = show ? 'text' : 'password';
  $(btn).textContent = show ? 'Hide' : 'Show';
};
toggleShow('savePass', 'passShow');
toggleShow('changePass', 'changeShow');
