// Gold Class Kitchen on a phone: no product photos (Candy Bar keeps them), and Freezer 2's working drawers as one compact
// row each (name · round ✓ · Need stock) under one instruction. Chicken tenders, drawer still short: Need stock counts
// the drawer as checked without moving the screen, and highlights its stock row further down ("Drawer short"). The flag
// alone puts nothing on Collect; the amount entered once on the stock row is one collection line. Switching to ✓
// clears the label and keeps the amount; a resumed restock keeps both. Vegetarian Spring Rolls stays readable.
// Before running: reset the test database. The test applies the Kitchen update scripts.
const { chromium, devices } = require('playwright');
const postgres = require('postgres');
const B = process.env.E2E_URL || 'http://localhost:3100';
const OUT = process.env.E2E_OUT || 'tests/e2e/out';
const sql = postgres(process.env.E2E_DATABASE_URL || 'postgres://vr:vr@localhost:5432/village_restock', { onnotice: () => {}, transform: postgres.camel });
const ok = (c, m) => { if (!c) throw new Error('FAIL: ' + m); console.log('PASS:', m); };
const row = (n) => `article.prow:has(h3:text-is('${n}'))`;
const rowStarting = (n) => `article.prow:has(h3:text-matches('^${n}'))`;
const line = (n) => `.line[data-line='${n}']`;
const DRAWERS = '.psec:has(.psec-t b:text-is("Refill working drawers and tubs"))';
const SPARE = '.psec:has(.psec-t b:text-is("Check remaining spare stock"))';
const D = (n) => `${DRAWERS} ${row(n)}`;
const S = (n) => `${SPARE} ${rowStarting(n)}`;
const box = (P, sel) => P.locator(sel).first().boundingBox();
// A drawer row's look: background, border, name and tick colours (rgb), and its height.
const rgb = (c) => (c.match(/[\d.]+/g) || []).slice(0, 3).map(Number);
const look = (P, nm) => P.$eval(D(nm), (r) => { const cs = getComputedStyle(r), h = getComputedStyle(r.querySelector('h3')), t = getComputedStyle(r.querySelector('.rr-tick'));
  return { bg: cs.backgroundColor, border: cs.borderTopColor, name: h.color, weight: +h.fontWeight, tick: t.backgroundColor, h: r.getBoundingClientRect().height }; });
const greenish = (c) => { const [r, g, b] = rgb(c); return g > r + 25 && g > b + 10; };

(async () => {
  require('fs').mkdirSync(OUT, { recursive: true });
  await sql`delete from check_areas where department_id = (select id from departments where name = 'Gold Class Kitchen')`;
  await sql`insert into storage_locations (name, sort_order) values ('Walk in freezer(Downstairs)', 3), ('Walk in fridge(Downstairs)', 2) on conflict do nothing`;
  for (const f of ['defrost', 'upstairs-areas', 'defrost-pulls', 'freezers', 'walk-in-and-prep', 'walk-in-shelves', 'refills', 'portion-prep', 'defrost-compact', 'freezer-1-first', 'refills',
    'no-walk-in-desserts', 'walk-in-shelves', 'refills', 'walk-in-third-shelf', 'walk-in-fresh-produce', 'bottom-sauce-shelf', 'dry-stock', 'defrost-checks', 'portioning-in-drawers', 'defrost-walk-in',
    'spare-stock-no-notes', 'spare-stock-no-notes']) {
    await sql.file(`db/updates/2026-11-gold-class-kitchen-${f}.sql`);
  }
  // Photos on a Kitchen product and a Candy Bar product: only the Candy Bar one shows.
  await sql`update products set photo_path = '/icons/apple-touch-icon.png' where name in ('Chicken tenders', 'Vegetarian Spring Rolls', 'Maltesers', 'Kit Kat')`;

  const b = await chromium.launch(); const errs = [];
  const P = await (await b.newContext({ ...devices['iPhone 13'] })).newPage(); P.on('pageerror', (e) => errs.push(e.message));
  await P.goto(B + '/'); await P.waitForSelector('.dcard2');
  await P.click('.who'); await P.fill('#staffname', 'Mia'); await P.click('.sheet .btn.primary');
  await P.click('.dcard2:has-text("Kitchen") >> nth=0'); await P.click('.type-full button.btn.primary'); await P.waitForSelector('article.drow2');
  ok(await P.locator('main .pphoto, main .pthumb, main .l-photo').count() === 0, 'Kitchen (Defrost): no product photos or empty photo slots');

  // Freezer 2.
  await P.click('.area-btn:has-text("Freezer 2")'); await P.waitForSelector('.area-btn.cur:has-text("Freezer 2")');
  ok(await P.locator('main .pphoto, main .pthumb').count() === 0, 'Freezer 2: no photos (even where a product has one)');
  ok(await P.locator(`${DRAWERS} > .psec-hint`).count() === 0, 'no instruction line under the drawers heading');
  // No "i" notes under the spare stock of Chicken tenders, Lasagna Croquettes, Beef Dumplings, Fish, Zucchini Wedges.
  const noted = [];
  for (const nm of ['Chicken tenders', 'Lasagna Croquettes', 'Beef Dumplings', 'Fish', 'Zucchini Wedges']) if (await P.locator(`${S(nm)} .pnote`).count()) noted.push(nm);
  ok(!noted.length, 'no "i" notes on those spare stock rows ' + noted.join(', '));
  // Zucchini Wedges: + Add, and beside it Needs portioning (onto the morning prep list).
  const zw = `${SPARE} ${row('Zucchini Wedges')}`;
  const zAdd = await box(P, `${zw} button:is(.padd,.count-start)`), zPor = await box(P, `${zw} button[aria-label="Zucchini wedges: needs portioning"]`);
  ok(zAdd && zPor && Math.abs((zAdd.y + zAdd.height / 2) - (zPor.y + zPor.height / 2)) < 4 && (await P.innerText(`${zw} button[aria-label="Zucchini wedges: needs portioning"]`)).trim() === 'Needs portioning',
    'Zucchini Wedges: + Add and Needs portioning side by side, in the row');
  await P.click(`${zw} button[aria-label="Zucchini wedges: needs portioning"]`);
  await P.waitForSelector(`${zw} button[aria-label="Zucchini wedges: needs portioning"][aria-pressed="true"]`);
  const ho = await waitDb(() => sql`select name from prep_handover_items`, (r) => r.some((h) => /portion zucchini wedges/i.test(h.name)));
  ok(ho.some((h) => /portion zucchini wedges/i.test(h.name)), 'Needs portioning: "Portion zucchini wedges" on the morning prep list');
  await P.locator(zw).screenshot({ path: `${OUT}/p40-zucchini.png` });
  await P.click(`${zw} button[aria-label="Zucchini wedges: needs portioning"]`); await P.waitForSelector(`${zw} button[aria-label="Zucchini wedges: needs portioning"][aria-pressed="false"]`);
  const drawers = P.locator(`${DRAWERS} article.rrow`);
  const n = await drawers.count();
  ok(n >= 8 && await P.locator(`${DRAWERS} article.rrow .rr-acts .on`).count() === 0 && (await P.innerText(`${DRAWERS} .psec-h small`)).trim() === `0 of ${n} checked`, `${n} drawers, all unselected: "0 of ${n} checked"`);
  // One compact row each: name on the left, ✓ then Need stock on the right, lined up down the list.
  const ticks = await P.$$eval(`${DRAWERS} article.rrow .rr-tick`, (e) => e.map((x) => Math.round(x.getBoundingClientRect().left)));
  const needs = await P.$$eval(`${DRAWERS} article.rrow .rr-ns`, (e) => e.map((x) => Math.round(x.getBoundingClientRect().right)));
  ok(new Set(ticks).size === 1 && new Set(needs).size === 1, 'controls line up down the list');
  const tick = await box(P, `${D('Chicken tenders')} .rr-tick`), need = await box(P, `${D('Chicken tenders')} .rr-ns`);
  ok(tick.width >= 44 && tick.height >= 44 && need.height >= 44 && Math.abs(tick.width - tick.height) < 1 && tick.width > need.height - 1, `easy to tap: ✓ ${tick.width}px round, Need stock ${need.height}px tall`);
  // Vegetarian Spring Rolls: the whole name, beside both controls (wrapping onto a second line if it has to).
  const vsr = await P.$eval(`${D('Vegetarian Spring Rolls')} h3`, (h) => ({ fits: h.scrollWidth <= h.clientWidth + 1, right: h.getBoundingClientRect().right, left: h.getBoundingClientRect().left }));
  const vsrTick = await box(P, `${D('Vegetarian Spring Rolls')} .rr-tick`);
  const nameLefts = await P.$$eval(`${DRAWERS} article.rrow h3, ${SPARE} article.prow h3`, (e) => e.map((x) => Math.round(x.getBoundingClientRect().left)));
  ok(vsr.fits && vsr.right <= vsrTick.x && new Set(nameLefts).size <= 2, 'Vegetarian Spring Rolls: fully readable, clear of the controls; names on one left edge');
  await P.locator(D('Vegetarian Spring Rolls')).screenshot({ path: `${OUT}/p40-spring-rolls.png` });
  const neutral = await look(P, 'Chicken tenders');
  ok(!greenish(neutral.bg) && !greenish(neutral.border) && !greenish(neutral.tick), `unchecked rows stay neutral (${neutral.bg})`);

  // Chicken tenders: used what's upstairs, the drawer is still short → Need stock. The screen doesn't move.
  await P.locator(D('Chicken tenders')).scrollIntoViewIfNeeded();
  await P.evaluate(() => window.scrollBy(0, 40)); await P.waitForTimeout(300);
  // Where the row sits on the screen (the area's ⋯ row appears above once something's entered: the page keeps its place).
  const y0 = (await box(P, D('Chicken tenders'))).y;
  await P.click(`${D('Chicken tenders')} .rr-ns`);
  await P.waitForSelector(`${D('Chicken tenders')} .rr-ns.on`); await P.waitForTimeout(600);
  const y1 = (await box(P, D('Chicken tenders'))).y;
  ok(Math.abs(y1 - y0) <= 2, `the row stays put on the screen (${Math.round(y0)} → ${Math.round(y1)})`);
  ok((await P.innerText(`${DRAWERS} .psec-h small`)).trim() === `1 of ${n} checked`, 'Need stock counts the drawer as checked');
  const amber = await P.$eval(`${D('Chicken tenders')} .rr-ns`, (x) => getComputedStyle(x).backgroundColor);
  ok(amber !== 'rgba(0, 0, 0, 0)' && await P.locator(`${D('Chicken tenders')} .rr-tick.on`).count() === 0, `Need stock selected (amber: ${amber})`);
  const ns = await look(P, 'Chicken tenders');
  ok(!greenish(ns.bg) && !greenish(ns.border) && /s-warn/.test(await P.getAttribute(D('Chicken tenders'), 'class')), 'Need stock: amber row, no green');
  await P.screenshot({ path: `${OUT}/p40-drawers.png`, fullPage: false });
  // Its stock row further down: highlighted, "Drawer short". No other row is.
  ok(await P.locator(`${S('Chicken tenders')}.drawer-short .dshort-tag:text-is("Drawer short")`).count() === 1 && await P.locator(`${SPARE} article.drawer-short`).count() === 1,
    'the Chicken tenders stock row (only that one) is highlighted "Drawer short"');
  ok(await P.locator(`${D('Chicken tenders')} .dshort-tag`).count() === 0, 'the label is on the stock row, not the drawer');
  // The flag alone: nothing to collect, nothing low or out.
  const [{ n: before }] = await sql`select count(*)::int as n from session_items i join product_placements x on x.id = i.placement_id join check_areas a on a.id = x.check_area_id
    join products q on q.id = x.product_id where q.name = 'Chicken tenders' and a.name like '%spare stock' and (i.requested_qty is not null or i.status_override is not null)`;
  ok(before === 0, 'the drawer flag sets nothing on the stock row (no amount, no low/out)');
  await P.click('.stage:has-text("Collect")'); await P.waitForSelector('.rooms, .empty, .dock');
  await P.waitForTimeout(500);
  ok(await P.locator(line('Chicken tenders')).count() === 0 && await P.locator('.rr-pending [data-refill="Chicken tenders"]').count() === 0, 'Collect: no entry for the drawer flag alone');
  await P.click('.stage:has-text("Check")'); await P.waitForSelector(D('Chicken tenders'));
  if (!(await P.locator('.area-btn.cur:has-text("Freezer 2")').count())) { await P.click('.area-btn:has-text("Freezer 2")'); await P.waitForSelector(D('Chicken tenders')); }

  // At the stock row: 2 from downstairs, entered once.
  await P.locator(S('Chicken tenders')).scrollIntoViewIfNeeded();
  await P.click(`${S('Chicken tenders')} button:is(.padd,.count-start)`); await P.click(`${S('Chicken tenders')} button[aria-label="One more Chicken tenders"]`);
  await P.waitForTimeout(600);
  ok(await P.locator(`${S('Chicken tenders')} .qty-input`).inputValue() === '2' && await P.locator(`${S('Chicken tenders')}.drawer-short`).count() === 1, 'stock row: 2 entered, still marked Drawer short');
  await P.locator(S('Chicken tenders')).screenshot({ path: `${OUT}/p40-stock-row.png` });
  await P.click('.stage:has-text("Collect")'); await P.waitForSelector(line('Chicken tenders'));
  ok(await P.locator(line('Chicken tenders')).count() === 1 && (await P.innerText(`${line('Chicken tenders')} .l-amt b`)).trim() === '2'
    && await P.locator('.rr-pending [data-refill="Chicken tenders"]').count() === 0, 'Collect: one Chicken tenders line, 2 (a single entry)');
  ok(await P.locator('main .l-photo, main .pthumb').count() === 0, 'Collect: no photos in Kitchen');
  await P.screenshot({ path: `${OUT}/p40-collect.png`, fullPage: true });
  const lines = await waitDb(() => sql`select count(*)::int as n from session_items i join products q on q.id = i.product_id where q.name = 'Chicken tenders' and i.requested_qty > 0`, (r) => r[0].n === 1);
  ok(lines[0].n === 1, 'saved: one requirement for Chicken tenders');

  // Changed mind: the last of the box filled the drawer after all → ✓. The label goes, the 2 stays, the count holds.
  await P.click('.stage:has-text("Check")'); await P.waitForSelector(D('Chicken tenders'));
  if (!(await P.locator('.area-btn.cur:has-text("Freezer 2")').count())) { await P.click('.area-btn:has-text("Freezer 2")'); await P.waitForSelector(D('Chicken tenders')); }
  await P.click(`${D('Chicken tenders')} .rr-tick`); await P.waitForSelector(`${D('Chicken tenders')} .rr-tick.on`); await P.waitForTimeout(400);
  ok(await P.locator(`${D('Chicken tenders')} .rr-ns.on`).count() === 0 && await P.locator(`${SPARE} article.drawer-short`).count() === 0, 'switched to ✓: Need stock off, no Drawer short label');
  const yTick = (await box(P, D('Chicken tenders'))).y;
  await P.waitForTimeout(250); const g = await look(P, 'Chicken tenders');
  const [nr, ng, nb] = rgb(g.name);
  ok(greenish(g.bg) && greenish(g.border) && greenish(g.tick) && g.bg !== neutral.bg && g.border !== neutral.border,
    `Refilled: whole row green (background ${g.bg}, border ${g.border}, solid tick ${g.tick})`);
  ok(Math.abs(g.h - neutral.h) < 1 && Math.abs((await box(P, D('Chicken tenders'))).y - yTick) < 1, 'the row keeps its size and place');
  ok(g.weight >= 600 && (Math.min(nr, ng, nb) > 200 || Math.max(nr, ng, nb) < 60), `name stays readable (${g.name}, ${g.weight})`);
  await P.locator(D('Chicken tenders')).screenshot({ path: `${OUT}/p40-refilled-row.png` });
  ok(await P.locator(`${S('Chicken tenders')} .qty-input`).inputValue() === '2' && (await P.innerText(`${DRAWERS} .psec-h small`)).trim() === `1 of ${n} checked`, 'the 2 entered is kept; still "1 of N checked"');
  // Back to Need stock, then resume the restock: both kept.
  await P.click(`${D('Chicken tenders')} .rr-ns`); await P.waitForSelector(`${D('Chicken tenders')} .rr-ns.on`); await P.waitForTimeout(250);
  const back = await look(P, 'Chicken tenders');
  ok(!greenish(back.bg) && !greenish(back.border) && !greenish(back.tick) && back.bg === ns.bg, 'back to Need stock: green cleared, amber again');
  await waitDb(() => sql`select refill_status from session_items where refill_status = 'needs_stock'`, (r) => r.length === 1);
  await P.reload(); await P.waitForSelector('.area-btn');
  if (!(await P.locator('.area-btn.cur:has-text("Freezer 2")').count())) await P.click('.area-btn:has-text("Freezer 2")');
  await P.waitForSelector(D('Chicken tenders'));
  ok(await P.locator(`${D('Chicken tenders')} .rr-ns.on`).count() === 1 && await P.locator(`${S('Chicken tenders')}.drawer-short`).count() === 1
    && await P.locator(`${S('Chicken tenders')} .qty-input`).inputValue() === '2' && (await P.innerText(`${DRAWERS} .psec-h small`)).trim() === `1 of ${n} checked`,
  'resumed: Need stock, Drawer short, the 2 and "1 of N checked" all kept');
  ok(await P.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'phone: no sideways scrolling');

  // Every drawer answered: the section folds a moment later (tap the heading to open it again).
  for (const nm of await P.$$eval(`${DRAWERS} article.rrow h3`, (e) => e.map((x) => x.textContent))) {
    if (!(await P.locator(`${D(nm)} .rr-acts .on`).count())) await P.click(`${D(nm)} .rr-tick`);
  }
  ok(await P.locator(`${DRAWERS} article.rrow`).count() === n, 'last drawer answered: still open for a moment');
  await P.waitForTimeout(1600);
  ok(await P.locator(`${DRAWERS} article.rrow`).count() === 0 && await P.locator(`${DRAWERS} .psec-h[aria-expanded="false"]`).count() === 1
    && (await P.innerText(`${DRAWERS} .psec-h small`)).trim() === `${n} of ${n} checked`, `then the drawers fold up: "${n} of ${n} checked"`);
  await P.screenshot({ path: `${OUT}/p40-folded.png` });
  await P.click(`${DRAWERS} .psec-h`); await P.waitForTimeout(1600);
  ok(await P.locator(`${DRAWERS} article.rrow`).count() === n, 'tap the heading: open again, and it stays open');
  // Resumed with every drawer answered: starts folded.
  await waitDb(() => sql`select count(*)::int as n from session_items where refill_status is not null`, (r) => r[0].n >= n);
  await P.reload(); await P.waitForSelector('.area-btn');
  if (!(await P.locator('.area-btn.cur:has-text("Freezer 2")').count())) await P.click('.area-btn:has-text("Freezer 2")');
  await P.waitForSelector(`${DRAWERS} .psec-h`);
  ok(await P.locator(`${DRAWERS} .psec-h[aria-expanded="false"]`).count() === 1, 'resumed with every drawer answered: the section starts folded');
  await P.click(`${DRAWERS} .psec-h`); await P.waitForSelector(D('Chicken tenders')); await P.waitForTimeout(300);
  const states = await Promise.all((await P.$$eval(`${DRAWERS} article.rrow h3`, (e) => e.map((x) => x.textContent))).map(async (nm) => ({ nm, l: await look(P, nm) })));
  const wrong = states.filter(({ nm, l }) => (nm === 'Chicken tenders') === greenish(l.bg));
  ok(!wrong.length && !greenish(states.find((x) => x.nm === 'Chicken tenders').l.border), 'resumed: refilled drawers green, Chicken tenders (Need stock) amber ' + wrong.map((x) => x.nm).join(', '));
  await P.locator(DRAWERS).screenshot({ path: `${OUT}/p40-drawers-resumed.png` });

  // Candy Bar still shows its photos.
  await P.goto(B + '/'); await P.click('.dcard2:has-text("Candy Bar")');
  await P.waitForSelector('.acard, .type-full');
  if (await P.locator('.acard').count()) await P.locator('.acard button:has-text("Start")').first().click(); else await P.click('.type-full button.btn.primary');
  await P.waitForSelector('article.prow');
  ok(await P.locator('main .pthumb.pphoto').count() >= 1, 'Candy Bar: product photos still shown');
  ok(!errs.length, 'no page errors ' + errs.join(' | '));
  await b.close(); await sql.end();
})().catch(async (e) => { console.error(e); await sql.end(); process.exit(1); });

async function waitDb(q, check, ms = 15000) { const end = Date.now() + ms; for (;;) { const r = await q(); if (check(r) || Date.now() > end) return r; await new Promise((res) => setTimeout(res, 300)); } }
