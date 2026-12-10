// Finish screen, Gold Class Bar and Kitchen: tonight's shortages grouped (Out of stock / Low stock), and what the
// previous full restock finished short of (storeroom shortages, not "Not sure"):
// Previous shortages: one folded row, split by colour into Out (red) and Low (amber), "— Previously out/low".
//   Grey Goose     out last night, short again tonight   → "Out last night too" on its row, first in its group
//   Vanilla Syrup  out last night, not entered tonight   → Previous shortages, Out
//   Red Claw       out last night, entered, not collected → Previous shortages, Out (not collected, so not restocked)
//   Kirin Ichiban  low last night, not entered tonight   → Previous shortages, Low
//   Patron Silver  low last night, collected tonight      → not mentioned (restocked tonight)
//   Heineken       "Not sure" last night                  → left out
//   Curatif        short at an older full restock only   → left out (only the most recent full restock counts)
// Candy Bar: not shown. Phone.
// Before running: reset the test database, then load gcbar-refill-fixture.sql.
const { chromium, devices } = require('playwright');
const postgres = require('postgres');
const crypto = require('crypto');
const B = process.env.E2E_URL || 'http://localhost:3100';
const OUT = process.env.E2E_OUT || 'tests/e2e/out';
const sql = postgres(process.env.E2E_DATABASE_URL || 'postgres://vr:vr@localhost:5432/village_restock', { onnotice: () => {}, transform: postgres.camel });
const ok = (c, m) => { if (!c) throw new Error('FAIL: ' + m); console.log('PASS:', m); };
const line = (n) => `.line[data-line="${n}"]`;
const gone = (P, sel, ms = 6000) => P.locator(sel).first().waitFor({ state: 'detached', timeout: ms }).then(() => true, () => false);
const text = async (P, sel) => (await P.locator(sel).first().innerText()).replace(/\s+/g, ' ').trim();
const day = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
const label = (d) => new Date(`${d}T12:00:00`).toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short' });

async function quick(P, dept, picks) {
  await P.goto(B + '/'); await P.waitForSelector('.dcard2');
  await P.click(`.dcard2:has-text("${dept}") >> nth=0`); await P.click('text=/Start (stock )?top-up/'); await P.waitForSelector('#qsearch');
  for (const [n, q] of picks) {
    await P.fill('#qsearch', n); await P.waitForTimeout(250);
    await P.fill(`.qpanel .qrow:has(b:text-is("${n}")) .q-num >> nth=0`, String(q)); await P.waitForSelector(`.picked .qrow:has-text("${n}")`);
  }
  await P.click('.dock .dock-acts .btn.primary'); await P.waitForSelector('.rooms');
}
const toFinish = async (P) => { await P.click('.dock .dock-acts .btn.primary'); await P.waitForSelector('.finish-title'); await P.waitForTimeout(1200); };

(async () => {
  require('fs').mkdirSync(OUT, { recursive: true });
  const dept = async (name) => (await sql`select id from departments where name = ${name}`)[0].id;
  const bar = await dept('Gold Class Bar'), candy = await dept('Candy Bar');
  const prevFull = async (d, n, list) => {
    const id = crypto.randomUUID();
    await sql`insert into restock_sessions (id, department_id, kind, trading_date, status, people, started_at, finished_at)
      values (${id}, ${d}, 'full', ${day(n)}, 'finished', '{Sam}', now() - ${`${n} days`}::interval, now() - ${`${n} days`}::interval + interval '2 hours')`;
    for (const [name, st] of list) {
      await sql`insert into shortages (session_id, department_id, product_id, product_name, unit_plural, shortfall_qty, reason, status, stock_status)
        select ${id}, ${d}, p.id, p.name, p.unit_plural, 2, 'insufficient', 'open', ${st} from products p where p.name = ${name} and p.department_id = ${d}`;
    }
  };
  await prevFull(bar, 3, [['Curatif Negroni', 'out']]);
  await prevFull(bar, 1, [['Grey Goose', 'out'], ['Patron Silver', 'low'], ['Red Claw Shiraz', 'out'], ['Vanilla Syrup', 'out'], ['Kirin Ichiban', 'low'], ['Heineken', 'unconfirmed']]);
  await prevFull(candy, 1, [['Maltesers', 'out']]);

  const b = await chromium.launch(); const errs = [];
  const P = await (await b.newContext({ ...devices['iPhone 13'] })).newPage(); P.on('pageerror', (e) => errs.push(e.message));
  await P.goto(B + '/'); await P.waitForSelector('.dcard2');
  await P.click('.who'); await P.fill('#staffname', 'Mia'); await P.click('.sheet .btn.primary');

  // Gold Class Bar: Grey Goose short again, Patron collected, Red Claw left to collect.
  await quick(P, 'Bar', [['Grey Goose', 1], ['Patron Silver', 1], ['Red Claw Shiraz', 2]]);
  await P.click(`${line('Patron Silver')} .l-all`);
  await P.click(`${line('Grey Goose')} .l-few`); await P.waitForSelector(`${line('Grey Goose')} .fewer`);
  await P.click(`${line('Grey Goose')} .fw-ok`); await gone(P, `${line('Grey Goose')} .fewer`);
  await toFinish(P);
  await P.waitForSelector('.lastnight', { timeout: 8000 });
  // Tonight's shortages, grouped: Out of stock / Low stock, each with a count.
  const heads = await P.$$eval('.sreport .sr-group > h4', (e) => e.map((x) => x.textContent.replace(/\s+/g, ' ').trim()));
  ok(heads.length >= 1 && /^(Out of stock|Low stock|Not sure) \d+$/.test(heads[0]), 'grouped with a count: ' + heads.join(' | '));
  // Grey Goose: short again → said on its row, first in its group.
  await P.waitForSelector('.sr-row[data-outcome="Grey Goose"] .sr-again', { timeout: 8000 });
  const again = await text(P, '.sr-row[data-outcome="Grey Goose"] .sr-again');
  ok(/^Out (last night|last time) too$/.test(again), 'Grey Goose: "' + again + '"');
  const gg = await P.$eval('.sr-row[data-outcome="Grey Goose"]', (r) => r.parentElement.firstElementChild === r);
  ok(gg, 'short again: first in its group');
  ok(await P.locator('.sr-row[data-outcome="Grey Goose"] small').first().innerText().then((t) => !/^Out of stock/.test(t)), 'no "Out of stock" repeated on the row (the group says it)');
  ok(await P.locator('#sr-short h3').count() === 0 && !/Stock shortages/.test(await P.textContent('main')), 'no "Stock shortages" heading over the groups');
  // Previous shortages: one folded row (the whole row opens it), not counted tonight.
  ok((await text(P, '.prev-short .ln-h')).replace(/\s+/g, ' ') === 'Previous shortages 3' && await P.getAttribute('.prev-short .ln-h', 'aria-expanded') === 'false'
    && await P.locator('.ln-row').count() === 0, 'one folded row: "Previous shortages 3" (Patron, restocked tonight, left off) · ' + await text(P, '.prev-short .ln-h'));
  ok(await P.locator('.sr-row[data-outcome="Patron Silver"]').count() === 0 && await P.locator('.sr-row[data-outcome="Vanilla Syrup"]').count() === 0, 'previous ones stay out of tonight\'s groups');
  await P.screenshot({ path: `${OUT}/p35-bar.png`, fullPage: true });
  await P.click('.prev-short .ln-h .count'); await P.waitForSelector('.ln-row');
  ok(await P.getAttribute('.prev-short .ln-h', 'aria-expanded') === 'true' && await P.locator('.prev-when').count() === 1 && /^Last restock · \w{3} \d{1,2} \w{3}$/.test(await text(P, '.prev-when')), 'opened: ' + await text(P, '.prev-when'));
  // Flagged low or out at the last full restock and not flagged tonight (on tonight's list or not; it doesn't say it's back).
  const rows = await P.$$eval('.ln-row', (e) => e.map((x) => x.innerText.replace(/\s+/g, ' ').trim()));
  ok(JSON.stringify(rows) === JSON.stringify(['Red Claw Shiraz — Previously out', 'Vanilla Syrup — Previously out', 'Kirin Ichiban — Previously low']), 'Red Claw (on tonight\'s list, not collected), Vanilla Syrup, Kirin; Patron (restocked tonight) left off: ' + rows.join(' | '));
  const pg = await P.$$eval('.prev-grp', (e) => e.map((g) => ({ h: g.querySelector('h4').textContent.replace(/\s+/g, ' ').trim(), c: getComputedStyle(g.querySelector('h4')).color, bg: getComputedStyle(g).backgroundColor,
    rows: [...g.querySelectorAll('.ln-row')].map((r) => r.dataset.last) })));
  ok(JSON.stringify(pg.map((g) => [g.h, g.rows])) === JSON.stringify([['Out 2', ['Red Claw Shiraz', 'Vanilla Syrup']], ['Low 1', ['Kirin Ichiban']]]) && pg[0].c !== pg[1].c && pg[0].bg !== pg[1].bg,
    'split by colour: Out (red) then Low (amber): ' + pg.map((g) => `${g.h} ${g.c}`).join(' | '));
  const tc = await P.$eval('#sr-short .sr-group.g-out > h4', (h) => getComputedStyle(h).color);
  ok(tc === pg[0].c, 'tonight\'s Out of stock heading in the same red: ' + tc);
  await P.locator('.prev-short').screenshot({ path: `${OUT}/p35-previous.png` });
  ok(!rows.some((r) => /Heineken|Curatif|Grey Goose/.test(r)) && !/back in stock/i.test(await text(P, '.prev-short')), '"Not sure", older restocks and ones flagged tonight left out; no "back in stock" claim');
  await P.click('.prev-short .ln-h'); await P.waitForSelector('.ln-row', { state: 'detached' });
  ok(await P.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'phone: no sideways scrolling');

  // Candy Bar: not shown (even with shortages the night before).
  await P.waitForTimeout(500);
  await quick(P, 'Candy Bar', [['Maltesers', 2]]);
  await P.click(`${line('Maltesers')} .l-all`); await toFinish(P);
  ok(await P.locator('.lastnight').count() === 0, 'Candy Bar: no "Short last night"');
  ok(!errs.length, 'no page errors ' + errs.join(' | '));
  await b.close(); await sql.end();
})().catch(async (e) => { console.error(e); await sql.end(); process.exit(1); });
