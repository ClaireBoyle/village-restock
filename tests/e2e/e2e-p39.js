// Just looking (view only, admins): banner; Start on a restock that isn't going creates nothing; inside a running
// restock, taps and typing change nothing on the server and buttons are greyed out; step tabs still work; Turn off.
// Gold Class Bar, phone. Before running: reset the test database, then load gcbar-refill-fixture.sql.
const { chromium, devices } = require('playwright');
const postgres = require('postgres');
const sql = postgres('postgres://vr:vr@localhost:5432/village_restock', { onnotice: () => {}, transform: postgres.camel });
const B = process.env.E2E_URL || 'http://localhost:3100', OUT = process.env.E2E_OUT || 'tests/e2e/out';
const ok = (c, m) => { if (!c) throw new Error('FAIL: ' + m); console.log('PASS:', m); };
const items = async () => (await sql`select count(*)::int n, coalesce(sum(requested_qty),0)::float q from session_items`)[0];
(async () => {
  const b = await chromium.launch(); const errs = [];
  const P = await (await b.newContext({ ...devices['iPhone 13'] })).newPage(); P.on('pageerror', (e) => errs.push(e.message));
  await P.goto(B + '/'); await P.waitForSelector('.dcard2');
  await P.click('.who'); await P.fill('#staffname', 'Mia'); await P.click('.sheet .btn.primary');
  await P.evaluate(() => { localStorage.setItem('vr-just-looking', '1'); window.dispatchEvent(new Event('vr-just-looking')); });
  await P.waitForSelector('.jl-bar'); ok(true, 'banner shows');
  await P.screenshot({ path: OUT + '/jl-home.png' });
  // Not started yet: tapping Start creates nothing.
  await P.click('.dcard2:has-text("Bar") >> nth=0'); await P.waitForSelector('.type-full');
  await P.click('.type-full button.btn.primary'); await P.waitForSelector('.jl-note');
  ok((await P.innerText('.jl-note')).includes('Not started'), 'Start: "' + (await P.innerText('.jl-note')) + '"');
  ok((await sql`select count(*)::int n from restock_sessions`)[0].n === 0 && await P.locator('article.prow').count() === 0, 'no restock created');
  // Someone else starts and enters something.
  await P.click('.jl-bar button:has-text("Turn off")'); ok(await P.locator('.jl-bar').count() === 0, 'Turn off: banner gone');
  await P.click('.type-full button.btn.primary'); await P.waitForSelector('article.prow');
  await P.click('article.prow button:is(.padd,.count-start) >> nth=0'); await P.waitForTimeout(1500);
  const before = await items(); ok(before.n === 1, 'normal: one item entered ' + JSON.stringify(before));
  // Just looking again, inside the restock.
  await P.evaluate(() => { localStorage.setItem('vr-just-looking', '1'); window.dispatchEvent(new Event('vr-just-looking')); }); await P.waitForSelector('.jl-bar');
  await P.click('article.prow button:is(.padd,.count-start) >> nth=1'); await P.waitForSelector('.jl-note');
  await P.click('article.prow button:is(.padd,.count-start) >> nth=0'); await P.waitForTimeout(300);
  const op = await P.locator('article.prow button:is(.padd,.count-start) >> nth=0').evaluate((e) => getComputedStyle(e).opacity);
  ok(Number(op) < 0.5, '+ greyed out (opacity ' + op + ')');
  const inp = P.locator('article.prow input').first();
  if (await inp.count()) { await inp.click({ force: true }); await P.keyboard.type('7'); }
  await P.waitForTimeout(1500);
  const outbox = await P.evaluate(async () => new Promise((res) => { const r = indexedDB.open('village-restock'); r.onsuccess = () => { try { const t = r.result.transaction('outbox').objectStore('outbox').count(); t.onsuccess = () => res(t.result); } catch (e) { res('err ' + e.message); } }; r.onerror = () => res('noopen'); }));
  ok(JSON.stringify(await items()) === JSON.stringify(before), 'taps and typing changed nothing on the server');
  console.log('outbox rows:', outbox);
  // Navigation still works.
  const stages = P.locator('.stage'); const n = await stages.count();
  if (n > 1) { await stages.nth(1).click(); await P.waitForTimeout(500); ok(await P.locator('.stage.on').first().innerText() !== '', 'step tabs still work'); }
  await P.screenshot({ path: OUT + '/jl-restock.png' });
  ok(await P.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'no sideways scroll');
  // Back home and the admin page still fine.
  await P.click('.jl-bar button:has-text("Turn off")'); await P.waitForTimeout(300);
  ok(await P.locator('.jl-bar').count() === 0, 'off again');
  ok(!errs.length, 'no page errors ' + errs.join(' | '));
  await b.close(); await sql.end();
})().catch(async (e) => { console.error(e); await sql.end(); process.exit(1); });
