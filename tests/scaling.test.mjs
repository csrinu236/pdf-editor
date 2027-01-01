import {test, describe} from 'node:test';
import assert from 'node:assert/strict';
import {launch, sleep} from './browser.mjs';

// display scaling once made the patch over the old text too small, so that some letters stayed visible
describe('display scaling', {concurrency: 3}, () => { for (const scale of [1, 1.1, 1.25, 1.5, 1.75, 2]) test(`deleting every line leaves nothing at ${Math.round(scale * 100)}%`, async () => {
  const c = await launch({scale});
  try {
    await c.open('deed');
    await c.run(() => { for (const L of V.get(S.pages[0].id).lines) if (!/_/.test(L.text) && L.text.length < 3) throw Error('unexpected sample'); });
    const area = async () => { await c.run(() => { view.scrollTop = 0; }); await sleep(120); const s = await c.box('#pages .sheet'), v = await c.box('#view'); return c.look({x: s.x + 60, y: s.y + 60, width: s.w - 120, height: v.y + v.h - s.y - 80}); };
    const full = (await area()).dark;
    await c.run(async () => { const p = S.pages[0], n = V.get(p.id).lines.length; for (let i = 0; i < n; i++) { await editLine(p, i); editing.o.text = ''; finish(); } });
    await sleep(150); await c.run(() => unask());   // the offer to move the rest up is dark too
    const left = await area();
    // the underlines and the table's borders are meant to stay
    const rules = await c.run(() => V.get(S.pages[0].id).rules.reduce((n, r) => n + Math.max(r[2] - r[0], r[3] - r[1]) * Math.max(1, Math.min(r[2] - r[0], r[3] - r[1]) * z * devicePixelRatio + 1) * z * devicePixelRatio, 0));
    assert.ok(full > 10000, 'the page was drawn');
    assert.ok(left.dark <= rules * 1.1, `${left.dark} dark pixels are left; the ruled lines explain ${Math.round(rules)}`);
  } finally { await c.close(); }
}); });
