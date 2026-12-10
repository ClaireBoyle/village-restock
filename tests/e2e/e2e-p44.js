// Gold Class Kitchen Finish screen: what's short and what's still to do, at a glance.
//   Out of stock (red), then Low stock (amber), each one list with a count; two lines a product:
//     Brie          none collected, upstairs not said  → Not sure; chevron opens "Out last night too · <date>" and a
//                                                         status to pick: Out of stock → "None left upstairs"
//     Raspberries   1 of 3 collected, on the board 3 days → "2 punnets short · Some left upstairs", chevron opens
//                                                         "Already on the board · short on <date>"
//     Strawberries  collected in full                    → not listed
//   Previous shortages (Feta, low last night, not entered tonight): its own folded row.
//   Collection not finished (Cheddar, Taco Seasoning): "2 items left to check in Collect" + Review collection.
// Phone. Before running: reset the test database. The test applies the Gold Class Kitchen update scripts.
const { chromium, devices } = require('playwright');
const postgres = require('postgres');
const crypto = require('crypto');
const B = process.env.E2E_URL || 'http://localhost:3100';
const OUT = process.env.E2E_OUT || 'tests/e2e/out';
const sql = postgres(process.env.E2E_DATABASE_URL || 'postgres://vr:vr@localhost:5432/village_restock', { onnotice: () => {}, transform: postgres.camel });
const ok = (c, m) => { if (!c) throw new Error('FAIL: ' + m); console.log('PASS:', m); };
const line = (n) => `.line[data-line="${n}"]`;
const krow = (n) => `.ks-row[data-outcome="${n}"]`;
const gone = (P, sel, ms = 6000) => P.locator(sel).first().waitFor({ state: 'detached', timeout: ms }).then(() => true, () => false);
const text = async (P, sel) => (await P.locator(sel).first().innerText()).replace(/\s+/g, ' ').trim();
const day = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
const label = (d) => new Date(`${d}T12:00:00`).toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short' }).replace(',', '');

(async () => {
  require('fs').mkdirSync(OUT, { recursive: true });
  const [k] = await sql`select id from departments where name = 'Gold Class Kitchen'`;
  await sql`delete from check_areas where department_id = ${k.id}`;
  await sql`insert into storage_locations (name, sort_order) values ('Walk in freezer(Downstairs)', 3), ('Walk in fridge(Downstairs)', 2), ('Dry storage', 4) on conflict do nothing`;
  for (const f of ['defrost', 'upstairs-areas', 'defrost-pulls', 'freezers', 'walk-in-and-prep', 'walk-in-shelves', 'refills', 'portion-prep', 'defrost-compact', 'freezer-1-first', 'no-walk-in-desserts', 'walk-in-third-shelf', 'walk-in-shelves', 'walk-in-third-shelf', 'relish-prep', 'walk-in-fresh-produce', 'bottom-sauce-shelf', 'prep-checklist', 'dry-stock']) await sql.file(`db/updates/2026-11-gold-class-kitchen-${f}.sql`);
  const prevFull = async (n, list) => {
    const id = crypto.randomUUID();
    await sql`insert into restock_sessions (id, department_id, kind, trading_date, status, people, started_at, finished_at)
      values (${id}, ${k.id}, 'full', ${day(n)}, 'finished', '{Sam}', now() - ${`${n} days`}::interval, now() - ${`${n} days`}::interval + interval '2 hours')`;
    for (const [name, st] of list) {
      await sql`insert into shortages (session_id, department_id, product_id, product_name, unit_plural, shortfall_qty, reason, status, stock_status)
        select ${id}, ${k.id}, p.id, p.name, p.unit_plural, 2, 'insufficient', 'open', ${st} from products p where p.name = ${name} and p.department_id = ${k.id} limit 1`;
    }
  };
  await prevFull(3, [['Raspberries', 'low']]);
  await prevFull(1, [['Brie', 'out'], ['Feta', 'low']]);

  const b = await chromium.launch(); const errs = [];
  const P = await (await b.newContext({ ...devices['iPhone 13'] })).newPage(); P.on('pageerror', (e) => errs.push(e.message));
  await P.goto(B + '/'); await P.waitForSelector('.dcard2');
  await P.click('.who'); await P.fill('#staffname', 'Mia'); await P.click('.sheet .btn.primary');

  // A Kitchen top-up: five products.
  await P.click('.dcard2:has-text("Kitchen") >> nth=0'); await P.click('text=/Start (stock )?top-up/'); await P.waitForSelector('#qsearch');
  for (const [n, q] of [['Brie', 2], ['Raspberries', 3], ['Strawberries', 2], ['Cheddar', 1], ['Taco Seasoning', 1]]) {
    await P.fill('#qsearch', n); await P.waitForTimeout(250);
    await P.fill(`.qpanel .qrow:has(b:text-is("${n}")) .q-num >> nth=0`, String(q)); await P.waitForSelector(`.picked .qrow:has-text("${n}")`);
  }
  await P.click('.dock .dock-acts .btn.primary'); await P.waitForSelector('.rooms');
  // Brie: none downstairs (out). Raspberries: 1 of 3 (low). Strawberries: all. Cheddar and Taco Seasoning: not yet.
  await P.click(`${line('Brie')} .l-few`); await P.fill(`${line('Brie')} .fewer .qty-input`, '0'); await P.click(`${line('Brie')} .fw-ok`); await gone(P, `${line('Brie')} .fewer`);
  await P.click(`${line('Raspberries')} .l-few`); await P.fill(`${line('Raspberries')} .fewer .qty-input`, '1'); await P.click(`${line('Raspberries')} .fw-ok`); await gone(P, `${line('Raspberries')} .fewer`);
  await P.click(`${line('Strawberries')} .l-all`);
  await P.click('.rbar .stage:has-text("Finish")'); await P.waitForSelector('.finish-title'); await P.waitForTimeout(1200);
  await P.waitForSelector('.prev-short', { timeout: 8000 });

  // 1. What's still to do, in plain words, with a button straight there (the actual count).
  ok(await text(P, '#ex-collect b') === '2 items left to check in Collect' && await text(P, '#ex-collect small') === 'Cheddar, Taco Seasoning'
    && await text(P, '#ex-collect .btn') === 'Review collection', 'still to do: "2 items left to check in Collect" (Cheddar, Taco Seasoning) · Review collection');

  // 2. Brie: none collected, upstairs not said → Not sure. Its row opens in place: last night, and a status to pick.
  ok(await P.locator('.ks-group.g-unc ' + krow('Brie')).count() === 1 && /^2 \S+ short · Upstairs not confirmed$/.test(await text(P, `${krow('Brie')} .ks-t small`)), 'Brie: Not sure · "Upstairs not confirmed"');
  ok(!/last night too|Already on the board/i.test(await text(P, '#sr-short')), 'history hidden until tapped');
  ok(await P.getAttribute(`${krow('Brie')} .ks-main`, 'aria-expanded') === 'false' && await P.locator(`${krow('Brie')} .ks-main > .ic`).count() === 1, 'Brie: a chevron (closed)');
  await P.click(`${krow('Brie')} .ks-main`); await P.waitForSelector(`${krow('Brie')} .ks-more`);
  const bm = await P.$$eval(`${krow('Brie')} .ks-more li`, (e) => e.map((x) => x.textContent.replace(/\s+/g, ' ').trim()));
  ok(JSON.stringify(bm) === JSON.stringify([`Out last night too · ${label(day(1))}`]) && await P.getAttribute(`${krow('Brie')} .ks-main`, 'aria-expanded') === 'true', 'Brie opened in place: ' + bm.join(' | '));
  await P.click(`${krow('Brie')} .ks-fix button:has-text("Out of stock")`);
  await P.waitForSelector('.ks-group.g-out ' + krow('Brie'));
  ok(await P.locator('.ks-group.g-unc').count() === 0 && /^2 \S+ short · None left upstairs$/.test(await text(P, `${krow('Brie')} .ks-t small`)), 'changed to Out of stock: "' + await text(P, `${krow('Brie')} .ks-t small`) + '"');

  // 3. Tonight's shortages: Out of stock first (red), then Low stock (amber), each with a count.
  const heads = await P.$$eval('#sr-short .ks-group > h3', (e) => e.map((h) => ({ t: h.textContent.replace(/\s+/g, ' ').trim(), c: getComputedStyle(h).color })));
  ok(JSON.stringify(heads.map((h) => h.t)) === JSON.stringify(['Out of stock 1', 'Low stock 1']) && heads[0].c !== heads[1].c, 'Out of stock then Low stock, counts, red and amber: ' + heads.map((h) => `${h.t} ${h.c}`).join(' | '));
  ok(heads[0].c === 'rgb(255, 138, 141)' && heads[1].c === 'rgb(246, 194, 107)', 'red Out of stock, amber Low stock');
  ok(await P.locator('.ks-group.g-out ' + krow('Brie')).count() === 1 && await P.locator('.ks-group.g-low ' + krow('Raspberries')).count() === 1 && await P.locator(krow('Strawberries')).count() === 0,
    'Brie under Out of stock, Raspberries under Low stock, Strawberries (collected) not listed');
  // Two lines a product: the name in bold, then how much is short and what's upstairs.
  const rasp = await P.$eval(krow('Raspberries'), (r) => ({ b: r.querySelector('.ks-t b').textContent, s: r.querySelector('.ks-t small').textContent.replace(/\s+/g, ' ').trim(), w: getComputedStyle(r.querySelector('.ks-t b')).fontWeight }));
  ok(rasp.b === 'Raspberries' && /^2 \S+ short · Some left upstairs$/.test(rasp.s) && Number(rasp.w) >= 700, 'Raspberries: bold name, then "' + rasp.s + '"');
  await P.locator('#sr-short').screenshot({ path: `${OUT}/p44-shortages.png` });

  // 4. History behind a chevron, opened in place.
  await P.click(`${krow('Raspberries')} .ks-main`); await P.waitForSelector(`${krow('Raspberries')} .ks-more`);
  const rm = await P.$$eval(`${krow('Raspberries')} .ks-more li`, (e) => e.map((x) => x.textContent.replace(/\s+/g, ' ').trim()));
  ok(JSON.stringify(rm) === JSON.stringify([`Already on the board · short on ${label(day(3))}`]), 'Raspberries opened: ' + rm.join(' | '));
  await P.screenshot({ path: `${OUT}/p44-finish-open.png`, fullPage: true });
  await P.click(`${krow('Raspberries')} .ks-main`); ok(await gone(P, `${krow('Raspberries')} .ks-more`), 'tap again to close');

  // 5. Only short at the previous restock: a separate, folded Previous shortages row.
  ok(await text(P, '.prev-short .ln-h') === 'Previous shortages 1' && await P.getAttribute('.prev-short .ln-h', 'aria-expanded') === 'false' && await P.locator(krow('Feta')).count() === 0,
    'Feta (low last night, not tonight): folded under Previous shortages');
  ok(await P.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'phone: no sideways scrolling');

  // 6. Review collection: straight to Collect; once it's all done, nothing is left to do.
  await P.click('#ex-collect .btn'); await P.waitForSelector(line('Cheddar'));
  ok(await P.locator('.rbar .stage.cur, .rbar .stage[aria-current="step"]').filter({ hasText: 'Collect' }).count() === 1, 'Review collection opens Collect');
  await P.click(`${line('Cheddar')} .l-all`); await P.click(`${line('Taco Seasoning')} .l-all`);
  await P.click('.rbar .stage:has-text("Finish")'); await P.waitForSelector('.finish-title'); await P.waitForTimeout(600);
  ok(await P.locator('#ex-collect').count() === 0 && await P.locator('text=Still to do').count() === 0, 'collected: nothing left to check');
  await P.screenshot({ path: `${OUT}/p44-finish.png`, fullPage: true });
  ok(!errs.length, 'no page errors ' + errs.join(' | '));
  await b.close(); await sql.end();
})().catch(async (e) => { console.error(e); await sql.end(); process.exit(1); });
