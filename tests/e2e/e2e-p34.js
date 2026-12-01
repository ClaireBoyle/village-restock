// Collection list, Candy Bar confection stand: storerooms stay open as things are ticked (a heading folds one by hand),
// and once the last one is ticked the stand moves on to "Fill the stand" by itself. Back on Collect, nothing has
// moved. Phone.
// Before running: reset the test database, then load candy-fixture.sql and candy-area-fixture.sql.
const { chromium, devices } = require('playwright');
const postgres = require('postgres');
const B = process.env.E2E_URL || 'http://localhost:3100';
const OUT = process.env.E2E_OUT || 'tests/e2e/out';
const sql = postgres(process.env.E2E_DATABASE_URL || 'postgres://vr:vr@localhost:5432/village_restock', { onnotice: () => {}, transform: postgres.camel });
const ok = (c, m) => { if (!c) throw new Error('FAIL: ' + m); console.log('PASS:', m); };
const row = (n) => `.stand-sides article.prow:has(h3:text-is("${n}"))`;
const line = (n) => `.line[data-line="${n}"]`;

// The stand's one full-width next step: through any side not seen yet, then to the collection list.
const toCollect = async (P) => {
  for (let i = 0; i < 4; i++) {
    const btn = P.locator('.dock .btn.primary').first();
    const t = (await btn.innerText()).replace(/\s+/g, ' ').trim();
    await btn.click(); await P.waitForTimeout(300);
    if (!/^Continue to (\d )?Side/i.test(t)) return;
  }
};

(async () => {
  require('fs').mkdirSync(OUT, { recursive: true });
  for (const f of ['sides', 'less-text']) await sql.file(`db/updates/2026-11-candy-bar-confection-${f}.sql`);
  const b = await chromium.launch(); const errs = [];
  const P = await (await b.newContext({ ...devices['iPhone 13'] })).newPage(); P.on('pageerror', (e) => errs.push(e.message));
  await P.goto(B + '/'); await P.waitForSelector('.dcard2');
  await P.click('.who'); await P.fill('#staffname', 'Mia'); await P.click('.sheet .btn.primary');
  await P.click('.dcard2:has-text("Candy Bar")'); await P.click('.acard:has(h2:text-is("Confection stand")) button:has-text("Start")'); await P.waitForSelector('.side-switch');
  await P.click(`${row('Snickers')} button.p5:not(.count-start)`);
  await P.click('.side-switch button:has-text("Side B")'); await P.waitForTimeout(300);
  await P.click(`${row('Kit Kat')} button:is(.padd,.count-start)`); await P.waitForTimeout(300);
  await toCollect(P); await P.waitForSelector(line('Snickers'));

  // The storeroom with both on its list.
  const room = `.room:has(${line('Snickers')})`;
  const name = (await P.locator(`${room} .room-h h3`).innerText()).trim();
  const R = `.room:has(.room-h h3:text-is("${name}"))`;
  ok(await P.locator(`${R} ${line('Kit Kat')}`).count() === 1, `Snickers and Kit Kat both from ${name}`);
  await P.click(`${line('Snickers')} .l-all`); await P.waitForTimeout(1600);
  ok(await P.locator(`${R} .line`).count() === 2, 'one of two ticked: the storeroom stays open');
  // Undo works while there's still something to collect.
  await P.click(`${line('Snickers')} .l-link:has-text("Undo")`); await P.waitForTimeout(300);
  ok(await P.locator(`${line('Snickers')}.done`).count() === 0, 'Undo: Snickers back to collect');
  await P.click(`${line('Snickers')} .l-all`); await P.waitForTimeout(300);
  await P.screenshot({ path: `${OUT}/p34-collect.png`, fullPage: true });
  // The last one ticked: the stand moves on to "Fill the stand" by itself (Candy Bar storerooms don't fold up).
  await P.click(`${line('Kit Kat')} .l-all`);
  ok(await P.locator('.rooms').waitFor({ state: 'detached', timeout: 5000 }).then(() => true, () => false), 'last one ticked: moves on from the collection list by itself');
  ok(await P.locator('.dock .btn.primary:has-text("Review and finish")').count() === 1, 'now on Fill the stand (next: Review and finish)');
  // Back to Collect: everything still there, open, and it doesn't jump away again.
  await P.click('.stage:has-text("Collect")'); await P.waitForSelector('.rooms'); await P.waitForTimeout(1600);
  ok(await P.locator(`${R} .line`).count() === 2 && await P.locator(`${R} .line.done`).count() === 2, 'back on Collect: both ticked, storeroom open');
  ok((await P.locator(`${R} .room-n`).innerText()).trim() === '2 of 2', 'its heading says "2 of 2"');
  await P.click(`${R} .room-h`); await P.waitForTimeout(300);
  ok(await P.locator(`${R} .line`).count() === 0, 'tap the heading: folds it by hand');
  ok(await P.locator('.dock .btn.primary:has-text("Fill the stand")').count() === 1, 'Collect: "Fill the stand" is the next step');
  ok(await P.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'phone: no sideways scrolling');
  ok(!errs.length, 'no page errors ' + errs.join(' | '));
  await b.close(); await sql.end();
})().catch(async (e) => { console.error(e); await sql.end(); process.exit(1); });
