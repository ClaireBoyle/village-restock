// Gold Class Kitchen: the upstairs walk-in fridge by location, stock made in morning prep, and the
// morning prep handover (Finish screen → Kitchen screen, each task marked Done by the morning team).
// Before running: reset the test database. The test applies the Gold Class Kitchen update scripts.
const { chromium, devices } = require('playwright');
const postgres = require('postgres');
const bcrypt = require('bcryptjs');
const B = process.env.E2E_URL || 'http://localhost:3100';
const OUT = process.env.E2E_OUT || 'tests/e2e/out';
const sql = postgres(process.env.E2E_DATABASE_URL || 'postgres://vr:vr@localhost:5432/village_restock', { onnotice: () => {}, transform: postgres.camel });
const ok = (c, m) => { if (!c) throw new Error('FAIL: ' + m); console.log('PASS:', m); };
const sees = (P, sel, t, ms = 6000) => P.locator(sel).filter({ hasText: t }).first().waitFor({ timeout: ms, state: /\.ps$/.test(sel) ? 'attached' : 'visible' }).then(() => true, () => false);
const row = (n) => `article.prow:has(h3:text-is('${n}'))`;
const sec = (c, n) => `.psec:has(.psec-t b:text-is("${c}")) ${row(n)}`;
const line = (n) => `.line[data-line='${n}']`;
const task = (n) => `.ptk-row[data-task="${n}"]`;
// "+ Add", wait for it to save, then one more (as staff would).
const addTwo = async (P, r, name) => {
  await P.click(`${r} button:is(.padd,.count-start)`);
  for (let i = 0; i < 40 && (await P.locator(`${r} .qty-input`).inputValue().catch(() => '')) !== '1'; i++) await P.waitForTimeout(100);
  await P.click(`${r} button[aria-label="One more ${name}"]`);
};
const waitDb = async (q, check, ms = 20000) => { const end = Date.now() + ms; for (;;) { const r = await q(); if (check(r)) return r; if (Date.now() > end) return r; await new Promise((res) => setTimeout(res, 300)); } };

(async () => {
  require('fs').mkdirSync(OUT, { recursive: true });
  // As on the live site: the Kitchen starts with no areas; the downstairs walk-ins are storerooms.
  const [k] = await sql`select id from departments where name = 'Gold Class Kitchen'`;
  await sql`delete from check_areas where department_id = ${k.id}`;
  await sql`insert into storage_locations (name, sort_order) values ('Walk in freezer(Downstairs)', 3), ('Walk in fridge(Downstairs)', 2), ('Dry storage', 4) on conflict do nothing`;
  for (const f of ['defrost', 'upstairs-areas', 'defrost-pulls', 'freezers', 'walk-in-and-prep', 'walk-in-shelves', 'refills', 'portion-prep', 'defrost-compact', 'freezer-1-first', 'no-walk-in-desserts', 'walk-in-third-shelf', 'walk-in-shelves', 'walk-in-third-shelf', 'relish-prep', 'walk-in-fresh-produce', 'walk-in-fresh-produce', 'bottom-sauce-shelf', 'bottom-sauce-shelf', 'prep-checklist', 'dry-stock', 'dry-stock']) await sql.file(`db/updates/2026-11-gold-class-kitchen-${f}.sql`);

  // Portioned sauces are counted in bottles.
  const portioned = await sql`select distinct q.name, q.unit_plural from products q join product_placements x on x.product_id = q.id join prep_tasks t on t.id = x.prep_task_id
    where t.grp = 'sauces' and t.name ilike 'Portion %'`;
  ok(portioned.length >= 3 && portioned.every((r) => r.unitPlural === 'bottles'), 'portioned sauces in bottles: ' + portioned.map((r) => `${r.name} (${r.unitPlural})`).join(', '));
  const b = await chromium.launch(); const errs = [];
  const P = await (await b.newContext({ ...devices['iPhone 13'] })).newPage(); P.on('pageerror', (e) => errs.push(e.message));
  await P.goto(B + '/'); await P.waitForSelector('.dcard2');
  await P.click('.who'); await P.fill('#staffname', 'Mia'); await P.click('.sheet .btn.primary');
  await P.click('.dcard2:has-text("Kitchen") >> nth=0'); await P.click('.type-full button.btn.primary'); await P.waitForSelector('article.drow2');
  ok(await sees(P, '.area-btn.cur', 'Defrost'), 'Defrost is still first');
  const beef = "article.drow2:has(h3:text-is('Pulled Beef (Bao)'))";
  await P.click(`${beef} button[aria-label="One more Pulled Beef (Bao)"]`);
  for (let i = 0; i < 40 && (await P.locator(`${beef} .qty-input`).inputValue().catch(() => '')) !== '1'; i++) await P.waitForTimeout(100);
  await P.click(`${beef} button[aria-label="One more Pulled Beef (Bao)"]`);
  await P.click(`${beef} .dp-ok`); // Pulled, on the same row

  // 1. The walk-in fridge, on its confirmed shelves.
  await P.click('.area-btn:has-text("Walk in fridge")'); await P.waitForSelector('.area-btn.cur:has-text("Walk in fridge")');
  const secs = await P.locator('.psec-t b').allInnerTexts();
  ok(secs.join('|') === 'Top sauce shelf|Second sauce shelf|Third shelf|Fourth shelf|Right rack top shelf|Prep tubs|Fresh produce|Left rack lower shelves|Sauces (shelf to confirm)',
    `walk-in shelves: ${secs.join(', ')}`);
  // (case-insensitive: the test data's own "Tomato sauce" is reused)
  const names = async (c) => (await P.locator(`.psec:has(.psec-t b:text-is("${c}")) article.prow h3`).allInnerTexts()).map((n) => n.toLowerCase());
  ok((await names('Top sauce shelf')).join('|') === 'tomato sauce|garlic sauce / aioli|tzatziki|chipotle|vegan aioli|hollandaise dressing|sriracha|buttermilk ranch|american mustard', 'top sauce shelf (American Mustard last)');
  ok((await names('Second sauce shelf')).join('|') === 'sweet chilli sauce|burger sauce|xo sauce|sesame mayo|sriracha mayo|tartare|bbq sauce|maple aioli|soy sauce'
    && await sees(P, `${sec('Second sauce shelf', 'Soy Sauce')} .pnote`, 'Far right of the shelf'), 'second sauce shelf, soy sauce at the far right');
  ok((await names('Sauces (shelf to confirm)')).join('|') === "sweet chilli sauce (unportioned)|tomato sauce (unportioned)|smokey bbq sauce (unportioned)|hellmann's mayo (bottle)|lemon juice|dijon mayo|gherkin relish|vodka sauce",
    'bottom sauce shelf: the unportioned spare bottles and ingredients, then vodka sauce (maple aioli moved to the second sauce shelf)');
  const bottom = (n) => sec('Sauces (shelf to confirm)', n);
  const bheads = await P.$$eval('.psec:has(.psec-t b:text-is("Sauces (shelf to confirm)")) .phead', (e) => e.map((x) => x.textContent.trim()));
  ok(bheads.some((h) => h.startsWith('Spare bottles · keep 2 of each')) && bheads.some((h) => h.startsWith('Ingredients · keep 1 of each'))
    && (await P.locator(`${bottom('Sweet Chilli Sauce (unportioned)')} button:is(.padd,.count-start)`).innerText()).trim() === 'Add', 'spare bottles: "keep 2 of each" / "keep 1 of each", plain Add (stock, not prep; nothing to count): ' + bheads.join(' | '));
  const shelf = async (s) => P.$$eval(`.psec:has(.psec-t b:text-is("${s}")) article.prow h3`, (e) => e.map((x) => x.textContent));
  const third = await shelf('Third shelf'), fourth = await shelf('Fourth shelf'), herbs = await shelf('Right rack top shelf');
  ok(third.join(', ') === 'Maple Syrup, Sauerkraut, Sesame Kewpie, Tomato Passata, Feta, Brie, Cheddar, Quince Paste, Strawberries, Raspberries', 'third shelf: ' + third.join(', '));
  ok(fourth.join(', ') === 'Mexican Rice, American Sliced Cheese, Smoky Mozzarella, Portioned Napoli Cheese', 'fourth shelf: ' + fourth.join(', '));
  ok(herbs.join(', ') === 'Buns (Portioned Tubs), Mint, Parsley, Spring Onion, Dill', 'right rack top shelf: ' + herbs.join(', '));
  const heads = await P.$$eval('.psec:has(.psec-t b:text-is("Third shelf")) .phead, .psec:has(.psec-t b:text-is("Right rack top shelf")) .phead', (e) => e.map((x) => x.textContent.trim()));
  ok(['Spare sauce ingredients', 'Feta and cheeseboard', 'Fresh herbs'].every((h) => heads.some((x) => x.startsWith(h))), 'subheadings: ' + heads.join(', '));
  const fresh = await shelf('Fresh produce'), left = await shelf('Left rack lower shelves');
  ok(fresh.join(', ') === 'Carrots, Cucumbers, Celery, Radishes, Tomatoes, Red Onion, White Onion', 'fresh produce: ' + fresh.join(', '));
  ok(!(await P.locator('.psec:has(.psec-t b:text-is("Fresh produce"))').innerText()).includes('Uncut'), 'fresh produce: no "Uncut, for the cut …" notes');
  ok(left.join(', ') === "Cornichons, Pickled Ginger, Hellmann's Mayonnaise", 'left rack lower shelves: ' + left.join(', '));
  const second = await shelf('Second sauce shelf');
  ok(second[second.length - 2] === 'Maple Aioli' && second[second.length - 1] === 'Soy Sauce' && await P.locator(row('Maple Aioli')).count() === 1
    && (await P.locator(`${sec('Second sauce shelf', 'Maple Aioli')} button:is(.padd,.count-start)`).innerText()).trim() === 'Add prep', 'Maple Aioli: once, on the second sauce shelf before the soy sauce, "Add prep"');
  ok(await P.locator(row('Sticky Date')).count() === 0 && await P.locator(row('Green Goddess')).count() === 0, 'no desserts in the walk-in (they\'re on Defrost); no Green Goddess');
  const [dup] = await sql`select count(*)::int as n from products where department_id = ${k.id} and name in ('Sticky Date', 'Buns (Portioned Tubs)', 'Vodka Sauce')`;
  ok(dup.n === 3, 'existing products reused (no duplicates)');
  const [vs] = await sql`select coalesce(x.location_id, q.default_location_id) as loc from product_placements x join products q on q.id = x.product_id where q.name = 'Vodka Sauce'`;
  ok(vs.loc === null, 'prepared sauces: no assumed collection source');
  // A prepared sauce: one tap, Needs prep (no amount), puts its task on tomorrow's prep list.
  const vodka = sec('Sauces (shelf to confirm)', 'Vodka Sauce');
  await P.click(`${vodka} button.padd-prep`);
  ok(await sees(P, `${vodka} .ps`, 'Needs prep') && await sees(P, `${vodka} .ps`, 'on tomorrow’s prep list') && await P.locator(`${vodka} .qty-input`).count() === 0
    && (await P.locator(`${vodka} button.padd-prep`).innerText()).trim() === 'Needs prep', 'vodka sauce: "Needs prep · on tomorrow’s prep list" (no amount)');
  await P.click(`${sec('Prep tubs', 'Cut Carrot')} button.padd-prep`);
  // Ticked then unticked: the task goes again.
  await P.click(`${sec('Prep tubs', 'Cut Radish')} button.padd-prep`); await P.waitForTimeout(400);
  await P.click(`${sec('Prep tubs', 'Cut Radish')} button.padd-prep`); await P.waitForTimeout(300);
  ok((await P.locator(`${sec('Prep tubs', 'Cut Radish')} button.padd-prep`).innerText()).trim() === 'Add prep', 'tap again to undo');
  // Made in morning prep: "Add prep" (never mistaken for stock to grab); stock: "Add".
  const btn = async (s, n) => (await P.locator(`${sec(s, n)} button:is(.padd,.count-start)`).innerText()).trim();
  const sauceBtns = [await btn('Second sauce shelf', 'BBQ Sauce'), await btn('Second sauce shelf', 'Sweet Chilli Sauce')];
  ok(sauceBtns.every((t) => t === 'Add prep') && await btn('Prep tubs', 'Cut Cucumber') === 'Add prep' && await btn('Third shelf', 'Brie') === 'Add'
    && await P.locator(`${sec('Third shelf', 'Brie')} button.padd-prep`).count() === 0, 'prep rows say "Add prep" (portioned sauces, Harvest Hommus veg); stock says "Add": ' + JSON.stringify({ sauceBtns, cuc: await btn('Prep tubs', 'Cut Cucumber').catch(() => '?'), brie: await btn('Third shelf', 'Brie').catch(() => '?') }));
  await P.screenshot({ path: `${OUT}/p19-add-prep.png`, fullPage: true });
  await P.click(`${sec('Third shelf', 'Brie')} button:is(.padd,.count-start)`);
  await P.click(`${sec('Second sauce shelf', 'Soy Sauce')} button:is(.padd,.count-start)`);
  await P.screenshot({ path: `${OUT}/p19-walk-in.png`, fullPage: true });

  // Dry stock: above the salad bar (GC seasoning prepped), the dessert station and the shelf above (portioned chocolate sauce prepped).
  await P.click('.area-btn:has-text("Dry stock")'); await P.waitForSelector('.area-btn.cur:has-text("Dry stock")');
  const salad = await shelf('Above salad bar'), dessert = await shelf('Dessert station');
  ok(salad.join(', ') === 'Baking Paper, Smokey Paprika, Oregano, Taco Seasoning, Hot Honey, Olive Oil, Vinegar Powder, Chicken Salt, GC Seasoning', 'above salad bar: ' + salad.join(', '));
  ok(dessert.join(', ') === 'Chocolate Sauce, Lavosh Crackers, GF Crackers, Peanuts, Sesame Seeds, Corn Chips, Portioned Chocolate Sauce, Peanut Butter Sauce, Cinnamon Sugar', 'dessert station: ' + dessert.join(', '));
  ok(await btn('Above salad bar', 'GC Seasoning') === 'Add prep' && await btn('Dessert station', 'Portioned Chocolate Sauce') === 'Add prep'
    && await btn('Dessert station', 'Chocolate Sauce') === 'Add' && await btn('Above salad bar', 'Chicken Salt') === 'Add', 'GC seasoning and portioned chocolate sauce: Add prep; the rest: Add');
  await P.click(`${sec('Above salad bar', 'Taco Seasoning')} button:is(.padd,.count-start)`);
  const dheads = await P.$$eval('.psec:has(.psec-t b:text-is("Above salad bar")) .phead', (e) => e.map((x) => x.textContent.trim()));
  ok(dheads[0]?.startsWith('Dry goods and seasonings') && dheads[1]?.startsWith('Prepped'), 'above salad bar subheadings: ' + dheads.join(' | '));
  await P.screenshot({ path: `${OUT}/p19-dry-stock.png`, fullPage: true });

  // 2. Collect: brie and soy sauce (bottles, storeroom still to set); not the prepared sauce or cut carrot.
  await P.click('.rbar .stage:has-text("Collect")'); await P.waitForSelector('.line');
  ok(await P.locator(line('Brie')).count() === 1 && await P.locator(line('Cut Carrot')).count() === 0 && await P.locator(line('Vodka Sauce')).count() === 0, 'collection list: brie, not the prepared sauce or cut carrot');
  ok(await sees(P, `.room:has(h3:text-matches("Alcohol storeroom", "i")) ${line('Taco Seasoning')}`, '1') && await P.locator(line('Portioned Chocolate Sauce')).count() === 0, 'taco seasoning from the Alcohol storeroom; portioned chocolate sauce is prep (not collected)');
  ok(await sees(P, `.room:has(h3:text-is("No storeroom set")) ${line('Soy Sauce')}`, 'bottle'), 'soy sauce: 1 bottle, under "No storeroom set" until its storeroom is confirmed');
  ok(await P.locator(line('Pulled Beef (Bao)')).count() === 1, 'the 2 bags pulled for defrost are replaced from downstairs');
  for (const n of ['Brie', 'Pulled Beef (Bao)', 'Soy Sauce', 'Taco Seasoning']) await P.click(`${line(n)} button.l-all`);
  // Count once everything ticked so far has reached the server.
  const settled = (await waitDb(() => sql`select count(*)::int as n from session_items i where i.collected_mode is not null`, (r) => r[0].n >= 4)).length
    && (await waitDb(async () => { const a = await sql`select count(*)::int as n from session_items`; await new Promise((r) => setTimeout(r, 1500)); const b = await sql`select count(*)::int as n from session_items`; return [a[0].n, b[0].n]; }, ([a, b]) => a === b))[1];

  // Tonight's Prep checklist: tartare still to prep and left for morning there, burger sauce done, vodka sauce still to prep
  // (already on the handover). Morning prep on Finish shows only what the closer flags during this restock: none of these.
  const [kd] = await sql`select s.department_id as d, s.trading_date::text as td from restock_sessions s join departments d on d.id = s.department_id
    where d.name = 'Gold Class Kitchen' and s.kind = 'full' order by s.started_at desc limit 1`;
  for (const [n, st, m] of [['Make tartare', 'needs', true], ['Make burger sauce', 'ready', false], ['Make vodka sauce', 'needs', false]]) {
    await sql`insert into prep_checks (department_id, trading_date, task_id, task_name, status, morning, updated_at)
      select t.department_id, ${kd.td}, t.id, t.name, ${st}, ${m}, now() from prep_tasks t where t.department_id = ${kd.d} and t.name = ${n}
      on conflict do nothing`;
  }

  // 3. Finish → Morning prep → + Add prep (before the restock prep script: grouped as the handover).
  await P.click('.dock .dock-acts button:text-matches("Review|All done")'); await P.waitForSelector('#morning-prep');
  await P.click('#morning-prep .prep-add-btn'); await P.waitForSelector('#morning-prep .ptk');
  const groups = await P.$$eval('.ptk-g', (e) => e.map((g) => g.dataset.group));
  ok(groups.join('|') === 'Vegetables|Proteins|Sauces|Other', `checklist, grouped: ${groups.join(', ')}`);
  ok((await P.locator('.ptk-row').count()) === 20, '20 tasks on the checklist (incl. Make GC seasoning, Portion chocolate sauce)');
  ok(await P.locator('.ptk-g[data-group="Proteins"] .ptk-row[data-task="Portion lamb"]').count() === 1 && await P.locator(`.ptk-g[data-group="Proteins"] .ptk-row[data-task="Portion Fisherman's Baskets"]`).count() === 1
    && await P.locator('.ptk-g[data-group="Vegetables"] .ptk-row[data-task="Portion cauliflower popcorn"]').count() === 1, 'portion tasks: lamb and Fisherman\'s Baskets (proteins), cauliflower popcorn (vegetables)');
  const isOn = async (n) => (await P.getAttribute(task(n), 'aria-pressed')) === 'true';
  // Entered to prepare on the stock check: already ticked. Cleared again: not.
  ok(await isOn('Make vodka sauce') && await isOn('Cut carrots for Harvest Hommus'), 'vodka sauce and cut carrots: ticked from the stock check');
  ok(!(await isOn('Cut radish for Harvest Hommus')), 'cut radish: entered then cleared, so not ticked');
  ok(!(await isOn('Make tartare')), 'tartare: left for morning on the Prep checklist, not flagged in this restock, so not ticked');
  ok(await P.locator('.prep-qty, .prep-note').count() === 0 && !(await P.textContent('.ptk')).includes('tubs'), 'no amounts or notes, just the tick');
  // Restock items that go on Collect, before choosing prep tasks.
  const collectable = async () => (await sql`select count(*)::int as n from session_items i join product_placements x on x.id = i.placement_id where x.prep_task_id is null`)[0].n;
  const itemsBefore = await collectable();
  await P.click(task('Portion defrosted pulled beef')); await P.waitForSelector(`${task('Portion defrosted pulled beef')}[aria-pressed="true"]`);
  await P.click('#morning-prep .prep-done'); await P.waitForSelector('#morning-prep .prep-list');
  // Only what was flagged in this restock: nothing from the Prep checklist is listed or offered.
  await P.waitForTimeout(1500);
  ok(await P.locator('#morning-prep .prep-list [data-prep="Make tartare"]').count() === 0 && await P.locator('.prep-carry').count() === 0
    && !(await P.textContent('#morning-prep')).includes('Unfinished'), 'Morning prep: not tartare (left on the Prep checklist), and no suggestions under the list');
  // Missed one: + Add prep, tick, Done; then taken off again the same way.
  await P.click('#morning-prep .prep-add-btn'); await P.waitForSelector(`#morning-prep ${task('Make tartare')}[aria-pressed="false"]`);
  await P.click(task('Make tartare')); await P.waitForSelector(`${task('Make tartare')}[aria-pressed="true"]`);
  await P.click('#morning-prep .prep-done'); await P.waitForSelector('#morning-prep .prep-list [data-prep="Make tartare"]');
  ok(true, '+ Add prep: Make tartare ticked, on the morning list');
  await P.click('#morning-prep .prep-add-btn'); await P.waitForSelector(`#morning-prep ${task('Make tartare')}[aria-pressed="true"]`);
  await P.click(task('Make tartare')); await P.waitForSelector(`${task('Make tartare')}[aria-pressed="false"]`);
  await P.click('#morning-prep .prep-done'); await P.waitForSelector('#morning-prep .prep-list');
  ok(await P.locator('#morning-prep .prep-list [data-prep="Make tartare"]').count() === 0, 'unticked: off the list again');
  const list = await P.$$eval('#morning-prep .prep-list li', (e) => e.map((x) => x.dataset.prep));
  ok(JSON.stringify(list) === JSON.stringify(['Cut carrots for Harvest Hommus', 'Portion defrosted pulled beef', 'Make vodka sauce']) && await P.locator('#morning-prep h3 .count').count() === 0,
    'Finish → Morning prep: ' + list.join(' · '));
  await P.screenshot({ path: `${OUT}/p19-finish-prep.png`, fullPage: true });
  ok(await collectable() === itemsBefore, 'choosing prep tasks puts nothing on Collect');
  await P.waitForSelector('.dock button.good:not([disabled])'); await P.click('.dock button.good'); await P.waitForSelector('.finish-hero');
  ok(await sees(P, '.prep.done-view', 'Portion defrosted pulled beef'), 'finished: the handover is shown');
  const [h] = await waitDb(() => sql`select h.status, s.status as restock from prep_handovers h join restock_sessions s on s.id = h.session_id`, (r) => r[0]?.restock === 'finished');
  const its = await waitDb(() => sql`select name, qty, note, task_id, done_at from prep_handover_items order by sort_order`, (r) => r.length === 3);
  ok(h?.status === 'needed' && h.restock === 'finished' && its.length === 3, `saved: 3 tasks, restock finished (${its.map((i) => i.name).join(', ')})`);
  ok(its.every((i) => i.qty === null && i.taskId), 'no amounts saved; each one a task');

  // The Prep checklist's own "left for morning" isn't part of this test's morning card.
  await sql`update prep_checks set morning = false where department_id = ${kd.d} and trading_date = ${kd.td}`;
  // 4. The morning team, on another device: the Kitchen screen, each task marked Done.
  const M = await (await b.newContext({ ...devices['iPad (gen 7)'] })).newPage(); M.on('pageerror', (e) => errs.push(e.message));
  await M.goto(B + '/'); await M.waitForSelector('.dcard2');
  await M.click('.who'); await M.fill('#staffname', 'Jo'); await M.click('.sheet .btn.primary');
  await M.click('.dcard2:has-text("Kitchen") >> nth=0'); await M.waitForSelector('.prep-card', { timeout: 15000 });
  ok(await sees(M, '.prep-card .pc-n', '0 of 3 done') && await M.locator('.prep-card .pc-sec').count() === 0 && await M.getAttribute('.prep-card .pc-head', 'aria-expanded') === 'false',
    'Kitchen screen: Morning prep starts folded: "Morning prep · 0 of 3 done"');
  await M.click('.prep-card .pc-head');
  ok(await sees(M, '.prep-card', 'Make vodka sauce'), 'tapped: opens');
  const kinds = await M.$$eval('.prep-card .pc-sec', (els) => els.map((e) => [e.dataset.prepKind, [...e.querySelectorAll('[data-prep]')].map((x) => x.dataset.prep)]));
  ok(JSON.stringify(kinds) === JSON.stringify([['Portioning', ['Portion defrosted pulled beef']], ['Cutting', ['Cut carrots for Harvest Hommus']], ['Sauces', ['Make vodka sauce']]]),
    'split by job: Portioning · Cutting · Sauces: ' + JSON.stringify(kinds));
  await M.click('.prep-card [data-prep="Cut carrots for Harvest Hommus"] .pc-done');
  ok(await sees(M, '.prep-card .pc-n', '1 of 3 done') && await sees(M, '.prep-card [data-prep="Cut carrots for Harvest Hommus"]', 'Done · Jo'), 'marked Done by Jo');
  ok((await M.locator('.pc-sec[data-prep-kind="Cutting"] .pc-sec-n').innerText()).trim() === '1' && await M.locator('.pc-sec[data-prep-kind="Cutting"] .pc-sec-n .ic').count() === 1, 'Cutting: all done (tick)');
  await M.screenshot({ path: `${OUT}/p19-morning.png`, fullPage: true });
  // Fold a section, then the whole card: remembered on this device.
  await M.click('.pc-sec[data-prep-kind="Cutting"] .pc-sec-h');
  ok(await M.locator('.pc-sec[data-prep-kind="Cutting"] [data-prep]').count() === 0 && await M.locator('.pc-sec[data-prep-kind="Sauces"] [data-prep]').count() === 1, 'Cutting folded, the others still open');
  await M.click('.prep-card .pc-head');
  ok(await M.locator('.prep-card .pc-sec').count() === 0 && await sees(M, '.prep-card .pc-n', '1 of 3 done'), 'card folded: just "Morning prep · 1 of 3 done"');
  await M.screenshot({ path: `${OUT}/p19-morning-folded.png` });
  await M.click('.prep-card .pc-head'); // open again, then reload: it starts folded again
  await M.reload(); await M.waitForSelector('.prep-card');
  ok(await M.locator('.prep-card .pc-sec').count() === 0 && await M.getAttribute('.prep-card .pc-head', 'aria-expanded') === 'false', 'reloaded: starts folded again');
  await M.click('.prep-card .pc-head');
  ok(await M.locator('.pc-sec[data-prep-kind="Cutting"] [data-prep]').count() === 0 && await M.locator('.pc-sec[data-prep-kind="Portioning"] [data-prep]').count() === 1, 'opened again: Cutting still folded, as left');
  await M.click('.pc-sec[data-prep-kind="Cutting"] .pc-sec-h');
  const [d] = await waitDb(() => sql`select done_by, done_at from prep_handover_items where name = 'Cut carrots for Harvest Hommus'`, (r) => r[0]?.doneBy === 'Jo');
  ok(d?.doneBy === 'Jo' && d.doneAt, 'saved on the server');
  const [s2] = await sql`select status, finished_at from restock_sessions`;
  ok(s2.status === 'finished', 'the restock is unchanged (tracked separately)');
  // The closing device sees it too, after a sync.
  await P.click('.dock button:has-text("Back to home")').catch(() => {});
  await P.goto(`${B}/d/${k.id}`); await P.waitForSelector('.prep-card');
  ok(await sees(P, '.prep-card .pc-n', '1 of 3 done', 15000), 'the closing device sees "1 of 3 done"');

  // 5. Admin: add a task to the checklist.
  await sql`insert into admins (email, display_name, password_hash) values ('admin@example.com', 'Admin', ${await bcrypt.hash('correct-horse-1', 10)}) on conflict do nothing`;
  const A = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage(); A.on('pageerror', (e) => errs.push(e.message));
  await A.goto(B + '/admin/login'); await A.fill('#email', 'admin@example.com'); await A.fill('#password', 'correct-horse-1'); await A.click('button.btn.primary'); await A.waitForURL(/\/admin$/);
  await A.goto(B + '/admin/prep');
  ok(await sees(A, '.panel', 'Make sesame mayo') && await sees(A, '.panel h2', 'Vegetables'), 'admin: the checklist, by group');
  await A.fill('#pt-new', 'Cut lettuce for burgers'); await A.selectOption('#pg-new', 'vegetables'); await A.click('button:has-text("Add task")');
  const [nt] = await waitDb(() => sql`select grp from prep_tasks where name = 'Cut lettuce for burgers'`, (r) => !!r[0]);
  ok(nt?.grp === 'vegetables', 'admin: new task added');
  ok(!errs.length, 'no page errors ' + errs.join(' | '));
  await b.close(); await sql.end();
})().catch(async (e) => { console.error(e); await sql.end(); process.exit(1); });
