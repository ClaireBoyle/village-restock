// "One of each" areas (Gold Class Bar → Back shelves, one bottle per spot): every product is a tap chip. Tap = needs
// 1 (on the collection list, "Some left" on the bar), tap again = not needed. Quick double taps land right. Set per
// area in Admin (Departments & areas → Edit → One of each). Phone and iPad.
// Before running: reset the test database, then load gcbar-refill-fixture.sql.
const { chromium, devices } = require('playwright');
const postgres = require('postgres');
const bcrypt = require('bcryptjs');
const B = process.env.E2E_URL || 'http://localhost:3100';
const OUT = process.env.E2E_OUT || 'tests/e2e/out';
const sql = postgres(process.env.E2E_DATABASE_URL || 'postgres://vr:vr@localhost:5432/village_restock', { onnotice: () => {}, transform: postgres.camel });
const ok = (c, m) => { if (!c) throw new Error('FAIL: ' + m); console.log('PASS:', m); };
const waitDb = async (q, check, ms = 15000) => { const end = Date.now() + ms; for (;;) { const r = await q(); if (check(r)) return r; if (Date.now() > end) return r; await new Promise((res) => setTimeout(res, 300)); } };
const chip = (n) => `.one-chip[data-product="${n}"]`;
const qty = (n) => sql`select i.requested_qty::float as q, i.left_here as l from session_items i join products p on p.id = i.product_id join check_areas c on c.id = i.check_area_id where p.name = ${n} and c.name = 'Back shelves'`;

(async () => {
  require('fs').mkdirSync(OUT, { recursive: true });
  await sql.file('db/updates/2026-11-gold-class-bar-back-shelves-one-each.sql'); await sql.file('db/updates/2026-11-gold-class-bar-back-shelves-one-each.sql');
  const [{ n }] = await sql`select count(*)::int as n from product_placements x join check_areas c on c.id = x.check_area_id where c.name = 'Back shelves'`;
  const b = await chromium.launch(); const errs = [];
  const P = await (await b.newContext({ ...devices['iPhone 13'] })).newPage(); P.on('pageerror', (e) => errs.push(e.message));
  await P.goto(B + '/'); await P.waitForSelector('.dcard2');
  await P.click('.who'); await P.fill('#staffname', 'Mia'); await P.click('.sheet .btn.primary');
  await P.click('.dcard2:has-text("Bar") >> nth=0'); await P.click('.type-full button.btn.primary'); await P.waitForSelector('.area-btn');
  await P.click('.area-btn:has-text("Back shelves")'); await P.waitForSelector('.one-chip');
  ok(await P.locator('.one-chip').count() === n && await P.locator('.prows.one-each .qty-input, .prows.one-each button:is(.padd,.count-start)').count() === 0, `all ${n} bottles as chips, no + Add or amounts`);
  ok(await P.locator('.one-hint').count() === 1, 'hint: "Tap each bottle that needs replacing (1 each)"');
  await P.click(chip('Grey Goose')); await P.click(chip('Bundaberg'));
  await P.waitForSelector(`${chip('Bundaberg')}.on`);
  let [g] = await waitDb(() => qty('Grey Goose'), (r) => r[0]?.q === 1);
  const [{ nl }] = await sql`select coalesce((to_jsonb(d)->>'none_left_check')::boolean, false) as nl from departments d where name = 'Gold Class Bar'`;
  ok(g?.q === 1 && g.l === (nl ? 'some' : null), `tap: Grey Goose needs 1${nl ? ' ("Some left" on the bar)' : ''}`);
  ok((await P.locator('.dock').innerText()).includes('2 to collect'), 'bottom bar: "2 to collect"');
  await P.click(chip('Grey Goose')); await P.waitForSelector(`${chip('Grey Goose')}:not(.on)`);
  [g] = await waitDb(() => qty('Grey Goose'), (r) => r[0]?.q == null);
  ok(g?.q == null, 'tap again: not needed');
  // Quick double tap: back where it started.
  await P.click(chip('Chambord')); await P.click(chip('Chambord')); await P.waitForTimeout(800);
  ok(await P.locator(`${chip('Chambord')}.on`).count() === 0, 'quick double tap: not needed');
  ok(await P.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'phone: no sideways scrolling');
  await P.screenshot({ path: `${OUT}/p38-back-shelves-phone.png` });
  // Collection list: Bundaberg, 1 bottle.
  await P.click('.dock .dock-acts .btn.primary'); await P.waitForSelector('.line');
  ok(await P.locator('.line[data-line="Bundaberg"]').count() === 1 && (await P.locator('.line[data-line="Bundaberg"] .l-qty').innerText()).trim().startsWith('1'), 'collection list: Bundaberg × 1');

  // Admin: the setting on the area.
  await sql`insert into admins (email, display_name, password_hash) values ('admin@example.com', 'Admin', ${await bcrypt.hash('correct-horse-1', 10)}) on conflict do nothing`;
  const A = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage(); A.on('pageerror', (e) => errs.push(e.message));
  await A.goto(B + '/admin/login'); await A.fill('#email', 'admin@example.com'); await A.fill('#password', 'correct-horse-1'); await A.click('button.btn.primary'); await A.waitForURL((u) => !u.pathname.endsWith('/login'));
  const [d] = await sql`select id from departments where name = 'Gold Class Bar'`;
  await A.goto(`${B}/admin/departments/${d.id}`); await A.waitForSelector('.row');
  const row = A.locator('.row').filter({ has: A.locator('.title', { hasText: /^Back shelves/ }) }).first();
  ok((await row.locator('.meta').first().innerText()).includes('one of each (tap)'), 'Admin: Back shelves says "one of each (tap)"');
  await row.locator('summary').click();
  ok(await row.locator('input[name="oneEach"]').isChecked(), 'Admin: the "One of each" box is ticked');
  await row.locator('input[name="oneEach"]').uncheck(); await row.locator('button:has-text("Save area")').click();
  const [a] = await waitDb(() => sql`select one_each from check_areas where name = 'Back shelves'`, (r) => r[0]?.oneEach === false);
  ok(a.oneEach === false, 'unticked and saved: off');
  ok(!errs.length, 'no page errors ' + errs.join(' | '));
  await b.close(); await sql.end();
})().catch(async (e) => { console.error(e); await sql.end(); process.exit(1); });
