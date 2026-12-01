// Candy Bar confection stand: each side is its own list to check. A side is ticked only once staff confirm it with the
// bottom button (Continue to Side B / Continue to collection list); just opening a side to look at it doesn't tick it,
// so an untouched list still says "Check next". The FOH drinks fridge rows have no "1 bottle to collect" line. Phone.
// Before running: reset the test database, then load candy-fixture.sql and candy-area-fixture.sql.
const { chromium, devices } = require('playwright');
const postgres = require('postgres');
const B = process.env.E2E_URL || 'http://localhost:3100';
const OUT = process.env.E2E_OUT || 'tests/e2e/out';
const sql = postgres(process.env.E2E_DATABASE_URL || 'postgres://vr:vr@localhost:5432/village_restock', { onnotice: () => {} });
const ok = (c, m) => { if (!c) throw new Error('FAIL: ' + m); console.log('PASS:', m); };
const card = (n) => `.acard:has(h2:text-is("${n}"))`;
const row = (n) => `.stand-sides article.prow:has(h3:text-is("${n}"))`;
const sw = (s) => `.side-switch button:has-text("${s}")`;
const txt = async (P, sel) => (await P.locator(sel).first().innerText()).replace(/\s+/g, ' ').trim();
const sub = (P, s) => txt(P, `${sw(s)} small`);
const dock = (P) => txt(P, '.dock .btn.primary');

(async () => {
  require('fs').mkdirSync(OUT, { recursive: true });
  for (const f of ['sides', 'less-text']) await sql.file(`db/updates/2026-11-candy-bar-confection-${f}.sql`);
  const b = await chromium.launch(); const errs = [];
  const P = await (await b.newContext({ ...devices['iPhone 13'] })).newPage(); P.on('pageerror', (e) => errs.push(e.message));
  await P.goto(B + '/'); await P.waitForSelector('.dcard2');
  await P.click('.who'); await P.fill('#staffname', 'Mia'); await P.click('.sheet .btn.primary');
  await P.click('.dcard2:has-text("Candy Bar")'); await P.click(`${card('Confection stand')} button:has-text("Start")`); await P.waitForSelector('.side-switch');

  // First opening: ① Side A · Start here (solid), ② Side B · Check next (dashed, circled 2); Continue to Side B.
  ok(await P.locator(`${sw('Side A')}.on`).count() === 1 && await sub(P, 'Side A') === 'Start here', '① Side A · Start here, the open (solid) card');
  ok(await P.locator(`${sw('Side B')}.upcoming`).count() === 1 && await sub(P, 'Side B') === 'Check next' && await txt(P, `${sw('Side B')} .sw-n`) === '2', '② Side B · Check next (dashed, circled 2)');
  const b2 = await P.locator(sw('Side B')).evaluate((e) => ({ border: getComputedStyle(e).borderTopStyle, bg: getComputedStyle(e).backgroundColor, n: getComputedStyle(e.querySelector('.sw-n')).backgroundColor }));
  ok(b2.border === 'dashed' && b2.bg !== 'rgba(0, 0, 0, 0)' && b2.n === 'rgba(0, 0, 0, 0)', `Side B: dashed outline, dark background, outlined number (${JSON.stringify(b2)})`);
  ok(/^Continue to 2 Side B/.test(await dock(P)), 'bottom button: Continue to Side B');
  await P.screenshot({ path: `${OUT}/p42-first.png` });

  // Opening Side B to look: its list, solid card, "Checking now"; Side A not ticked (Check next).
  await P.click(sw('Side B')); await P.waitForTimeout(300);
  ok(await P.locator(`${sw('Side B')}.on`).count() === 1 && await sub(P, 'Side B') === 'Checking now' && await P.locator('.stand-sides').getAttribute('class').then((c) => /side-b/.test(c)), 'tap Side B: its list, solid card, "Checking now"');
  ok(await P.locator('.side-switch button.done').count() === 0 && await sub(P, 'Side A') === 'Check next', 'Side A only looked at: no tick, "Check next"');
  ok(/^Continue to 1 Side A/.test(await dock(P)), 'bottom button on Side B with Side A not checked: Continue to Side A');
  await P.click(sw('Side A')); await P.waitForTimeout(300);
  ok(await sub(P, 'Side A') === 'Start here' && await sub(P, 'Side B') === 'Check next', 'back on Side A: still Start here / Check next');

  // Continue on Side A with nothing entered: Side A ✓ Checked; Side B open, Checking now.
  await P.click('.dock .btn.primary'); await P.waitForTimeout(500);
  ok(await P.locator(`${sw('Side A')}.done .sw-n .ic`).count() === 1 && await sub(P, 'Side A') === 'Checked', 'Continue: Side A ✓ Checked');
  ok(await P.locator(`${sw('Side B')}.on`).count() === 1 && await sub(P, 'Side B') === 'Checking now', 'Side B open: Checking now');

  // Side B: enter one, look back at Side A, Side B is not ticked (still Check next).
  await P.click(`${row('Kit Kat')} button.p5:not(.count-start)`); await P.waitForTimeout(300);
  const lit = await P.locator(row('Kit Kat')).evaluate((e) => { const q = e.querySelector('.qty-input'), o = e.parentElement.querySelector('article.prow:not(.has-need)'); return { cls: e.className, bw: getComputedStyle(q).borderTopWidth, bc: getComputedStyle(q).borderTopColor, bg: getComputedStyle(e).backgroundColor, other: o && getComputedStyle(o).backgroundColor }; });
  ok(/has-need/.test(lit.cls) && lit.bw === '3px' && lit.bc === 'rgb(255, 255, 255)' && lit.bg !== lit.other, `entered row lights up; its number has a thick white outline (${JSON.stringify(lit)})`);
  await P.click(sw('Side A')); await P.waitForTimeout(300);
  ok(await sub(P, 'Side A') === 'Checking now' && await sub(P, 'Side B') === 'Check next' && await P.locator(`${sw('Side B')}.done`).count() === 0,
    'reviewing Side A: Side B not ticked yet ("Check next", even with something entered)');
  ok(/^Continue to 2 Side B/.test(await dock(P)), 'bottom button: Continue to Side B (it still needs checking)');
  await P.click('.dock .btn.primary'); await P.waitForTimeout(500);
  ok(/^Continue to collection list/.test(await dock(P)), 'on Side B with Side A checked: Continue to collection list');
  await P.click('.dock .btn.primary'); await P.waitForSelector('.line'); await P.waitForTimeout(300);
  await P.click('.stage:has-text("Check"), .stage:has-text("What")'); await P.waitForSelector('.side-switch'); await P.waitForTimeout(300);
  ok(await P.locator('.side-switch button.done').count() === 1 && await sub(P, 'Side A') === 'Checked', 'back on Check: Side A ✓ Checked');
  await P.click(sw('Side A')); await P.waitForTimeout(300);
  ok(await P.locator(`${sw('Side B')}.done .sw-n .ic`).count() === 1 && await sub(P, 'Side B') === 'Checked', 'Side B ✓ Checked (confirmed with the collection list button)');
  await P.screenshot({ path: `${OUT}/p42-both.png` });

  // FOH drinks fridge: no "1 bottle to collect" under the name.
  await P.goto(B + '/'); await P.click('.dcard2:has-text("Candy Bar")'); await P.click(`${card('FOH drinks fridge')} button:has-text("Start")`); await P.waitForSelector('article.prow');
  const first = P.locator('article.prow').first();
  await first.locator('button:is(.padd,.count-start)').click(); await P.waitForTimeout(300);
  const ps = await first.evaluate((e) => { const s = e.querySelector('.ps'); return { text: s?.textContent ?? '', shown: s ? s.getBoundingClientRect().height > 1 && getComputedStyle(s).display !== 'none' && !s.querySelector('.sr-only') : false }; });
  ok(/to collect/.test(ps.text) && !ps.shown, `drinks fridge: no visible "to collect" line under the name (kept for screen readers: "${ps.text}")`);
  ok(!errs.length, 'no page errors ' + JSON.stringify(errs));
  await b.close(); await sql.end();
})().catch(async (e) => { console.error(e); await sql.end(); process.exit(1); });
