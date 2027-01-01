import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {launch, sleep} from './browser.mjs';

let b;
before(async () => { b = await launch({size: '1366,1000'}); await b.run(() => { window.offered = []; offer = f => offered.push(f); }); });
after(() => b.close());
const quiet = () => assert.deepEqual(b.errors.splice(0), []);
// open a locked copy of a sample; the page asks for the password meanwhile
const lock = (...args) => b.run(async args => {
  window.plain ||= docs[0].given;
  const {out, said} = await qpdf(plain, ...args); if (!out) throw Error(said);
  window.lastDoc = docs[0]; savedState = stateNow(); pickFresh = true;
  window.opening = openFiles([new File([out], 'locked.pdf')], true); return 1;
}, args);
const answer = async (pass, ok = '.main') => { await b.until(() => $('passDlg').open); await b.type(pass); await b.click('#passDlg ' + ok); await sleep(50); };
const opened = () => b.until(() => docs[0] !== lastDoc && hi === 0 && V.get(S.pages[0].id)?.pics);
const asked = () => b.run(() => [$('passDlg').open, $('passWhy').textContent.includes('allows changing'), !$('passBad').hidden]);
const download = async pass => {
  await b.click('#save'); await b.until(() => $('saveDlg').open);
  const was = await b.run(() => $('savePass').value);
  await b.run(pass => { offered.length = 0; if (pass !== undefined) $('savePass').value = pass; }, pass);
  await b.click('#saveOk'); await b.until(() => offered.length && !$('saveDlg').open);
  return was;
};
const reads = pass => b.run(async pass => { const data = new Uint8Array(await offered[0].blob.arrayBuffer()); try { const d = await openPdf({data, password: pass}), t = await (await d.getPage(1)).getTextContent(); return t.items.map(i => i.str).join('').replace(/\s/g, ''); } catch (e) { return e.name; } }, pass);
const inspect = pass => b.run(async pass => { const data = new Uint8Array(await offered[0].blob.arrayBuffer()); const r = await qpdf(data, '--password=' + pass, '--json', '--json-key=encrypt'); return r.out ? JSON.parse(new TextDecoder().decode(r.out)).encrypt : r.said; }, pass);

test('a PDF that needs a password to open: asked, wrong, right, edited, and locked again', async () => {
  await b.open('deed');
  for (const args of [['256', '--'], ['128', '--use-aes=y', '--'], ['128', '--use-aes=n', '--']]) {
    await lock('--allow-weak-crypto', '--encrypt', 'open me', 'owner', ...args);
    await answer('wrong'); await b.until(() => !$('passBad').hidden);
    assert.deepEqual(await asked(), [true, false, true]);
    await answer('open me'); await opened();
  }
  await b.line('123/45'); await b.type('999/99'); await b.key('Escape'); await b.key('Escape');
  assert.equal(await download(), 'open me', 'the lock is kept unless it is cleared');
  assert.equal(await reads(), 'PasswordException');
  assert.ok((await reads('open me')).includes('999/99'));
  assert.equal(await download(''), 'open me');
  assert.ok((await reads()).includes('999/99'));
  assert.equal(await download(), '', 'and what was chosen last is remembered');
  quiet();
});

test('locked against changes: only with the password that allows them', async () => {
  await b.open('deed'); await b.run(() => $('toast').classList.remove('show'));   // what the test before had to say
  await lock('--encrypt', '', 'the author', '256', '--modify=none', '--');
  await b.until(() => $('passDlg').open);
  assert.deepEqual(await asked(), [true, true, false]);
  await answer('guess'); await b.until(() => !$('passBad').hidden);
  await answer('the author'); await opened();
  assert.equal(await b.run(() => docs[0].held), true);
  await lock('--encrypt', '', 'the author', '256', '--modify=annotate', '--'); await answer('', '#passCancel'); await b.run(() => opening);
  assert.deepEqual(await b.run(() => [docs[0] === lastDoc, S.pages.length, $('toast').classList.contains('show')]), [true, 2, false], 'cancelling leaves everything as it was');
  await lock('--encrypt', '', 'the author', '256', '--'); await opened();   // no password to open it, and it may be changed: nothing to ask
  assert.deepEqual(await b.run(() => [docs[0].held, docs[0].pass]), [false, '']);
  quiet();
});

test('lock it so anyone can open it but only the password holder can edit it', async () => {
  await b.open('deed'); await b.run(() => $('toast').classList.remove('show'));
  await b.click('#save'); await b.until(() => $('saveDlg').open);
  assert.equal(await b.run(() => $('changeRow').hidden), false, 'the field is there for a PDF');
  await b.run(() => { $('saveKind').value = 'jpg'; saveOptions(); });
  assert.equal(await b.run(() => $('changeRow').hidden), true, 'but not when saving pictures');
  await b.run(() => { $('saveKind').value = 'pdf'; saveOptions(); offered.length = 0; $('savePass').value = ''; $('changePass').value = 'only me'; });
  await b.click('#saveOk'); await b.until(() => offered.length && !$('saveDlg').open);
  assert.ok((await reads()).includes('DEEDOFEXAMPLE'), 'anyone can open it, without a password');
  const open = await inspect(''), owner = await inspect('only me');
  assert.equal(open.ownerpasswordmatched, false);
  assert.equal(open.capabilities.modifyother, false, 'it may not be edited without the password');
  assert.equal(owner.ownerpasswordmatched, true, 'the change password unlocks editing');   // qpdf still reports the locked permission bits; what matters is that the owner password matches
  // reopening such a file in the editor: it opens for anyone, but editing needs the change password
  await b.run(async () => { const data = new Uint8Array(await offered[0].blob.arrayBuffer()); window.lastDoc = docs[0]; savedState = stateNow(); pickFresh = true; window.opening = openFiles([new File([data], 'locked.pdf')], true); });
  await b.until(() => $('passDlg').open); await b.type('only me'); await b.click('#passDlg .main');
  await b.until(() => docs[0] !== lastDoc && V.get(S.pages[0].id)?.pics);
  assert.deepEqual(await b.run(() => [docs[0].held, docs[0].pass]), [true, ''], 'open to all, but held against changes');
  // the Remove-lock button takes it off, so the next download is free to edit
  await b.click('#save'); await b.until(() => $('saveDlg').open);
  assert.equal(await b.run(() => $('unlockBtn').hidden), false, 'the button is offered for a locked file');
  await b.run(() => { offered.length = 0; }); await b.click('#unlockBtn'); await b.click('#saveOk');
  await b.until(() => offered.length && !$('saveDlg').open);
  assert.equal((await inspect('')).encrypted, false, 'the downloaded copy is no longer locked');
  quiet();
});

test('a new password, also in Telugu; one that is too long is refused', async () => {
  await b.open('deed');
  assert.equal(await download('@ పాస్ --1'), '');
  assert.equal(await reads('x'), 'PasswordException');
  assert.ok((await reads('@ పాస్ --1')).includes('DEEDOFEXAMPLE'));
  await b.click('#save'); await b.until(() => $('saveDlg').open);
  await b.run(() => { $('savePass').value = 'ప'.repeat(43); }); await b.click('#saveOk'); await sleep(100);
  assert.deepEqual(await b.run(() => [$('saveDlg').open, $('passNote').hidden]), [true, false]);
  await b.click('#saveCancel');
  quiet();
});

test('the backup keeps a locked file locked, and asks again', async () => {
  await b.open('deed');
  await lock('--encrypt', 'open me', 'owner', '256', '--'); await answer('open me'); await opened();
  await b.line('123/45'); await b.type('999/99'); await b.key('Escape'); await b.key('Escape');
  await b.run(() => backupNow());
  const [id, sealed] = await b.run(async () => [work.id, await stored('readonly', s => s('files').get(docs[0].id)).then(f => new TextDecoder('latin1').decode(f.bytes).includes('/Encrypt'))]);
  assert.equal(sealed, true);
  await b.run(() => { savedState = stateNow(); }); await b.go();
  await b.run(id => { openWork(id); }, id); await answer('open me');
  await b.until(() => docs.length && V.get(S.pages[0]?.id)?.pics);
  assert.ok((await b.result())[0].letters.includes('999/99'));
  quiet();
});
