// Candy Bar confection stand, side by side: a Side A / Side B switch (the side stays on, entries saved, either side
// editable, each side its own shade of blue, a +5 button), no "Enter what this side needs." note, one collection line per product with the total in a
// fixed column (the split on a tap of it; still readable once collected), Got fewer asking just how many, then the Fill
// step with the same rows (the amount for that side; where short, Side A changeable and Side B the rest; what's still
// needed on Finish), and the same switch in Quick Restock. Phone.
// Before running: reset the test database, then load candy-fixture.sql and candy-area-fixture.sql.
const { chromium, devices } = require('playwright');
const postgres = require('postgres');
const B = process.env.E2E_URL || 'http://localhost:3100';
const OUT = process.env.E2E_OUT || 'tests/e2e/out';
const sql = postgres(process.env.E2E_DATABASE_URL || 'postgres://vr:vr@localhost:5432/village_restock', { onnotice: () => {}, transform: postgres.camel });
const ok = (c, m) => { if (!c) throw new Error('FAIL: ' + m); console.log('PASS:', m); };
const sees = (P, sel, t, ms = 6000) => P.locator(sel).filter({ hasText: t }).first().waitFor({ timeout: ms, state: /\.ps$/.test(sel) ? 'attached' : 'visible' }).then(() => true, () => false);
const waitDb = async (q, check, ms = 15000) => { const end = Date.now() + ms; for (;;) { const r = await q(); if (check(r)) return r; if (Date.now() > end) return r; await new Promise((res) => setTimeout(res, 300)); } };
const card = (n) => `.acard:has(h2:text-is("${n}"))`;
const row = (n) => `.stand-sides article.prow:has(h3:text-is("${n}"))`;
const line = (n) => `.line[data-line="${n}"]`;
const side = (P, s) => P.click(`.side-switch button:has-text("${s}")`);
const setQty = async (P, n, v) => {
  const r = row(n);
  if (await P.locator(`${r} button:is(.padd,.count-start)`).count()) { await P.click(`${r} button:is(.padd,.count-start)`); await P.waitForTimeout(250); }
  await P.fill(`${r} .qty-input`, String(v)); await P.locator(`${r} .qty-input`).blur(); await P.waitForTimeout(250);
};
const txt = async (P, sel) => (await P.locator(sel).first().innerText()).replace(/\s+/g, ' ').trim();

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
  await sql.file('db/updates/2026-11-candy-bar-confection-sides.sql'); await sql.file('db/updates/2026-11-candy-bar-confection-sides.sql');
  // Re-adding the old wording first, so the clean-up script is tested on it.
  await sql`update check_areas set guide_text = 'Enter what this side needs.' where name = 'Confection stand'`;
  for (const f of ['sides', 'less-text', 'less-text']) await sql.file(`db/updates/2026-11-candy-bar-confection-${f}.sql`);
  const b = await chromium.launch(); const errs = [];
  const P = await (await b.newContext({ ...devices['iPhone 13'] })).newPage(); P.on('pageerror', (e) => errs.push(e.message));
  await P.goto(B + '/'); await P.waitForSelector('.dcard2');
  await P.click('.who'); await P.fill('#staffname', 'Mia'); await P.click('.sheet .btn.primary');
  await P.click('.dcard2:has-text("Candy Bar")'); await P.click(`${card('Confection stand')} button:has-text("Start")`); await P.waitForSelector('.side-switch');

  // 1. Check the stand, one side at a time.
  ok((await P.$$eval('.side-switch button b', (e) => e.map((x) => x.textContent))).join('|') === 'Side A|Side B', 'a Side A / Side B switch at the top of the list');
  const main = await P.textContent('main');
  ok(!/Enter what (this|each) side needs|both sides|water stand next/i.test(main), 'no "Enter what this side needs." or "check both sides" note');
  const tint = () => P.$eval('.stand-sides', (e) => getComputedStyle(e).backgroundColor);
  const tintA = await tint();
  // +5: from untouched straight to 5, then 5 more, then − back to 9.
  await P.click(`${row('Snickers')} button.p5:not(.count-start)`); await P.waitForTimeout(250);
  ok(await P.locator(`${row('Snickers')} .qty-input`).inputValue() === '5', '+5 from untouched: 5');
  await P.click(`${row('Snickers')} button.p5:not(.count-start)`); await P.click(`${row('Snickers')} button[aria-label="One less Snickers"]`); await P.waitForTimeout(250);
  ok(await P.locator(`${row('Snickers')} .qty-input`).inputValue() === '9', '+5 again then −: 9');
  await setQty(P, 'Snickers', 3);
  await side(P, 'Side B'); await P.waitForTimeout(300);
  ok(await P.locator('.side-switch button.on:has-text("Side B")').count() === 1 && await P.locator(`${row('Snickers')} button:is(.padd,.count-start)`).count() === 1, 'Side B: its own list (Snickers not entered here yet)');
  ok(await P.locator('.side-switch.steps button.done').count() === 0 && await sees(P, '.side-switch button.upcoming:has-text("Side A")', 'Check next') && await txt(P, '.side-switch button.on .sw-n') === '2',
    'steps: tapping Side B doesn\'t tick Side A (still "Check next"); 2 Side B is the current one');
  ok(/6px 0px 0px( 0px)? inset/.test(await P.locator(`${row('Snickers')}`).evaluate((e) => getComputedStyle(e).boxShadow)), "each row has its side's colour down its left edge");
  const tintB = await tint();
  ok(tintA !== tintB && !/rgba\(0, 0, 0, 0\)/.test(tintA), `each side its own shade (Side A ${tintA}, Side B ${tintB})`);
  await P.screenshot({ path: `${OUT}/p25-side-b.png`, fullPage: true });
  await setQty(P, 'Snickers', 2); await setQty(P, 'Kit Kat', 1);
  await side(P, 'Side A'); await P.waitForTimeout(300);
  ok(await P.locator(`${row('Snickers')} .qty-input`).inputValue() === '3' && await sees(P, '.side-switch button:has-text("Side B")', 'Check next'),
    'switching sides keeps what was entered (Side A: Snickers 3 · Side B still "Check next")');
  await P.screenshot({ path: `${OUT}/p25-side-a.png`, fullPage: true });
  // The side stays on when the screen comes back.
  await P.reload(); await P.waitForSelector('.side-switch');
  await side(P, 'Side B'); await P.reload(); await P.waitForSelector('.side-switch');
  ok(await P.locator('.side-switch button.on:has-text("Side B")').count() === 1, 'the chosen side stays on (remembered on this device)');

  // 2. Collect: each product once, the total for both sides first (a fixed column), the split on a tap of it.
  await toCollect(P); await P.waitForSelector(line('Snickers'));
  ok(await P.locator(line('Snickers')).count() === 1 && (await txt(P, `${line('Snickers')} .l-qty b`)) === '5' && (await txt(P, `${line('Snickers')} .l-qty small`)) === 'packets', 'Snickers: one line, 5 above packets');
  ok(await P.locator(`${line('Snickers')} .l-split-sides`).count() === 0 && await P.locator(`${line('Snickers')} button.l-amt-btn`).count() === 1 && await P.locator(`${line('Snickers')} .l-chev`).count() === 0, 'the split is hidden; the amount is the button (no arrow)');
  const tiles = await P.$$eval('.line .l-amt', (e) => e.map((x) => `${Math.round(x.getBoundingClientRect().left)}:${Math.round(x.getBoundingClientRect().width)}`));
  ok(new Set(tiles).size === 1, 'amounts in one fixed-width column: ' + [...new Set(tiles)].join(', '));
  const order = await P.$eval(line('Snickers'), (l) => [...l.querySelector('.lrow').children].map((c) => c.className.split(' ')[0]).join(' '));
  ok(/^l-amt (pthumb|l-nm)/.test(order), 'amount first, then photo and name: ' + order);
  await P.click(`${line('Snickers')} button.l-amt-btn`);
  ok(await P.$eval(`${line('Snickers')} .l-split-sides`, (e) => e.getBoundingClientRect().height < 26), 'the split on one line');
  ok((await txt(P, `${line('Snickers')} .l-split-sides`)) === 'Side A · 3 Side B · 2' && await P.locator(`${line('Snickers')}.done, ${line('Snickers')} .fewer`).count() === 0, 'tap 5: "Side A · 3  Side B · 2" (information only)');
  await P.screenshot({ path: `${OUT}/p25-collect-split.png`, fullPage: true });
  await P.click(`${line('Snickers')} button.l-amt-btn`);
  ok(await P.locator(`${line('Snickers')} .l-split-sides`).count() === 0, 'tap again: hidden');
  await P.click(`${line('Kit Kat')} button.l-amt-btn`);
  ok((await txt(P, `${line('Kit Kat')} .l-split-sides`)) === 'Side B · 1', 'Kit Kat: "Side B · 1"');
  // Got all: the amount stays readable (what's on the trolley).
  await P.click(`${line('Kit Kat')} .l-all`); await P.waitForSelector(`${line('Kit Kat')}.done`);
  const kk = await P.$eval(`${line('Kit Kat')} .l-amt b`, (b) => [b.textContent, getComputedStyle(b).opacity]);
  ok(kk[0] === '1' && Number(kk[1]) === 1 && await sees(P, line('Kit Kat'), 'Collected'), 'collected: "1" still at full strength');
  // Got fewer: just how many (4 of 5); where they go is on Fill.
  await P.click(`${line('Snickers')} .l-few`); await P.fill(`${line('Snickers')} .qty-input`, '4');
  ok(await P.locator(`${line('Snickers')} .fw-sides`).count() === 0, 'Got fewer: just how many (no split here)');
  await P.click(`${line('Snickers')} .fw-ok`); await P.waitForTimeout(400);
  ok(await P.locator('.rooms').waitFor({ state: 'detached', timeout: 4000 }).then(() => true, () => false), 'last one resolved: moves on to Fill the stand by itself');
  await P.click('.stage:has-text("Collect")'); await P.waitForSelector(line('Snickers'));
  ok((await txt(P, `${line('Snickers')} .l-why`)).startsWith('4 of 5 collected'), '"4 of 5 collected"');
  ok(await P.locator('.fill-sides').count() === 0, 'Collect: no Fill Side A / B buttons (it has its own step)');
  ok((await P.$$eval('.rbar .stage .lg', (e) => e.map((x) => x.textContent))).join(' › ') === 'What’s needed › Collect › Fill › Finish', 'steps: What’s needed › Collect › Fill › Finish');

  // 3. Fill the stand: the same rows, grouped by side, the amount for that side.
  await P.click('.dock .btn.primary:has-text("Fill the stand")'); await P.waitForSelector('.stand-panel');
  const fr = (sd, n) => `.stand-panel:has(h3:text-is("${sd}")) .fill-line[data-fill="${n}"]`;
  const amt = async (sd, n) => (await txt(P, `${fr(sd, n)} .l-amt b`));
  ok(await amt('Side A', 'Snickers') === '2' && await amt('Side B', 'Snickers') === '2' && await amt('Side B', 'Kit Kat') === '1', 'Side A: Snickers 2 · Side B: Snickers 2, Kit Kat 1 (in proportion: 3 and 2 asked for, 4 collected)');
  ok((await txt(P, `${fr('Side B', 'Kit Kat')} .l-amt small`)) === 'packet', '"1" above "packet"');
  const fillTiles = await P.$$eval('.fill-line .l-amt', (e) => e.map((x) => `${Math.round(x.getBoundingClientRect().left)}:${Math.round(x.getBoundingClientRect().width)}`));
  ok(new Set(fillTiles).size === 1 && fillTiles[0].split(':')[1] === tiles[0].split(':')[1], 'Fill: the same fixed-width amount column as Collect, lined up down each side: ' + fillTiles[0]);
  ok(await sees(P, fr('Side A', 'Snickers'), '1 still needed') && await P.locator(`${fr('Side B', 'Snickers')} .fill-short`).count() === 0, 'short: Side A "1 still needed"');
  ok(await P.locator(`${fr('Side A', 'Snickers')} .fill-step button`).count() === 2 && await P.locator(`${fr('Side B', 'Snickers')} .fill-step, ${fr('Side B', 'Kit Kat')} .fill-step`).count() === 0,
    'only the short product can be changed, on Side A (Side B gets the rest)');
  await P.click(`${fr('Side A', 'Snickers')} button[aria-label="One more Snickers on Side A"]`);
  await P.waitForFunction(() => document.querySelector('.stand-panel .fill-line[data-fill="Snickers"] .l-amt b')?.textContent === '3');
  ok(await amt('Side A', 'Snickers') === '3' && await amt('Side B', 'Snickers') === '1' && await sees(P, fr('Side B', 'Snickers'), '1 still needed') && await P.locator(`${fr('Side A', 'Snickers')} .fill-short`).count() === 0,
    '3 on Side A: Side B gets the other 1 and still needs 1');
  ok(await P.locator(`${fr('Side A', 'Snickers')} button[aria-label="One more Snickers on Side A"]`).isDisabled(), 'Side A can\'t take more than it asked for (3)');
  const got = await waitDb(() => sql`select c.name, i.collected_qty::float as q from session_items i join product_placements x on x.id = i.placement_id join check_areas c on c.id = x.check_area_id
    join products p on p.id = x.product_id where p.name = 'Snickers' and i.collected_mode = 'partial' order by c.name`, (r) => r.map((x) => x.q).join() === '3,1');
  ok(got.map((r) => `${r.name.split(' · ')[1]} ${r.q}`).join(', ') === 'Side A 3, Side B 1', 'saved per side: ' + got.map((r) => `${r.name} ${r.q}`).join(', '));
  await P.screenshot({ path: `${OUT}/p25-fill.png`, fullPage: true });
  await P.click('.stand-panel:has(h3:text-is("Side A")) .stand-mark');
  ok(await P.locator('.stand-panel[data-filled="true"]:has(h3:text-is("Side A"))').count() === 1, 'Side A: "Mark filled" → filled');
  await P.click('.dock .btn.primary:has-text("Review and finish")'); await P.waitForSelector('.finish-title');
  ok(await sees(P, '.sr-row[data-outcome="Snickers"]', 'Still needed on Side B · 1'), 'Finish: Snickers "Still needed on Side B · 1"');
  await P.click('.dock button.good'); await P.waitForSelector('.finish-hero');

  // Quick Restock: the same switch for the confection stand.
  await P.click('.dock button:has-text("Back to home")').catch(() => {}); await P.goto(B + '/'); await P.waitForSelector('.dcard2');
  await P.click('.dcard2:has-text("Candy Bar")'); await P.click('.quick-link:has-text("Stock top-up")'); await P.waitForSelector('#qsearch');
  await P.click('.chip:has-text("Confection stand")');
  ok(await P.locator('.q-sides button').count() === 2 && await P.locator('.qpanel .qrow:has(b:text-is("Snickers"))').count() === 1, 'Quick Restock: Side A / Side B switch, one side at a time');
  await P.click('.q-sides button:has-text("Side B")');
  await P.fill('.qpanel .qrow:has(b:text-is("Maltesers")) .q-num', '2'); await P.waitForSelector('.picked .qrow:has-text("Maltesers")');
  ok(await sees(P, '.picked .qrow:has-text("Maltesers")', 'Side B') && await sees(P, '.q-sides button:has-text("Side B")', '1 on your list'), 'Quick Restock: Maltesers 2 for Side B on Your list');
  await P.click('.dock .dock-acts .btn.primary'); await P.waitForSelector(line('Maltesers'));
  await P.click(`${line('Maltesers')} button.l-amt-btn`);
  ok((await txt(P, `${line('Maltesers')} .l-split-sides`)) === 'Side B · 2', 'Quick Restock collect: tap 2 → "Side B · 2"');
  ok(!errs.length, 'no page errors ' + errs.join(' | '));
  await b.close(); await sql.end();
})().catch(async (e) => { console.error(e); await sql.end(); process.exit(1); });
