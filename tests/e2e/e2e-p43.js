// Gold Class Kitchen restock: what needs prepping tomorrow, flagged once and reviewed on Finish.
// * On Finish (no separate step): Morning prep lists what's flagged; + Add prep opens the checklist in place:
//   "Tap anything that needs prep tomorrow" once, 7 sections that fold
//   (flagged count on the heading), compact text rows with Needs prep on the right; flagged = the whole row amber,
//   ✓ Needs prep. Cut bao cucumber is its own task, apart from the Harvest Hummus cucumber.
// * One flag, kept in sync everywhere: Freezer 2's Needs portioning (Fisherman's Basket) ticks Portion fisherman's
//   basket here; unticking here clears it there; the vodka sauce's Add prep row on the walk-in follows too.
// * Resumed: as left. Morning prep (no count): each task once with its full name; + Add prep opens the checklist in
//   place with the ticks; Done goes back to the updated list. Nothing flagged: "No morning prep flagged" and
//   + Add prep; Finish never waits for it.
// Before running: reset the test database. The test applies the Gold Class Kitchen update scripts.
const { chromium, devices } = require('playwright');
const postgres = require('postgres');
const B = process.env.E2E_URL || 'http://localhost:3100';
const OUT = process.env.E2E_OUT || 'tests/e2e/out';
const sql = postgres(process.env.E2E_DATABASE_URL || 'postgres://vr:vr@localhost:5432/village_restock', { onnotice: () => {}, transform: postgres.camel });
const ok = (c, m) => { if (!c) throw new Error('FAIL: ' + m); console.log('PASS:', m); };
const waitDb = async (q, check, ms = 20000) => { const end = Date.now() + ms; for (;;) { const r = await q(); if (check(r) || Date.now() > end) return r; await new Promise((res) => setTimeout(res, 300)); } };
const T = (label) => `.ptk-row:has(.ptk-t:text-is("${label}"))`;
const G = (name) => `.ptk-g[data-group="${name}"]`;
const pressed = async (P, label) => (await P.getAttribute(T(label), 'aria-pressed')) === 'true';
const toggle = async (P, label, want) => { await P.click(T(label)); await P.waitForSelector(`${T(label)}[aria-pressed="${want}"]`); };
const row = (n) => `article.prow:has(h3:text-is("${n}"))`;
const portion = (P) => P.locator(`${row("Fisherman's Basket")} button.pc-tick`);
// Finish → Morning prep → + Add prep: the checklist, in place.
const openPrep = async (P) => {
  if (!(await P.locator('#morning-prep').count())) { await P.click('.rbar .stage:has-text("Finish")'); await P.waitForSelector('#morning-prep'); }
  if (!(await P.locator('#morning-prep .ptk').count())) { await P.click('#morning-prep .prep-add-btn'); await P.waitForSelector('#morning-prep .ptk'); }
};

(async () => {
  require('fs').mkdirSync(OUT, { recursive: true });
  const [k] = await sql`select id from departments where name = 'Gold Class Kitchen'`;
  await sql`delete from check_areas where department_id = ${k.id}`;
  await sql`insert into storage_locations (name, sort_order) values ('Walk in freezer(Downstairs)', 3), ('Walk in fridge(Downstairs)', 2), ('Dry storage', 4) on conflict do nothing`;
  for (const f of ['defrost', 'upstairs-areas', 'defrost-pulls', 'freezers', 'walk-in-and-prep', 'walk-in-shelves', 'refills', 'portion-prep', 'defrost-compact', 'freezer-1-first', 'no-walk-in-desserts',
    'walk-in-third-shelf', 'walk-in-shelves', 'walk-in-third-shelf', 'relish-prep', 'walk-in-fresh-produce', 'bottom-sauce-shelf', 'prep-checklist', 'dry-stock', 'portioning-in-drawers', 'cookbook-prep']) {
    await sql.file(`db/updates/2026-11-gold-class-kitchen-${f}.sql`);
  }
  await sql.file('db/updates/2026-12-gold-class-kitchen-sova-mix-prep.sql');
  await sql.file('db/updates/2026-12-gold-class-kitchen-restock-prep.sql');
  await sql.file('db/updates/2026-12-gold-class-kitchen-restock-prep.sql'); // twice: no change
  // Live ran an earlier version that renamed it "Cut sova mix": the fix puts it back (and the restock script keeps it).
  await sql`update prep_tasks set name = 'Cut sova mix', restock_name = 'Cut sova mix' where name = 'Make sova mix'`;
  await sql.file('db/updates/2026-12-gold-class-kitchen-make-sova-mix.sql');
  await sql.file('db/updates/2026-12-gold-class-kitchen-make-sova-mix.sql');
  // Live's earlier layout: sauerkraut aioli under Sauces to make, the bao cucumber under Bao, red onion in Salad bar,
  // the mozzarella under Cheese. The fix (with or without the mozzarella one first) splits the salad bar check.
  const lay = async (n, g, sort) => sql`update prep_tasks set restock_group = ${g}, restock_sort = ${sort} where name = ${n}`;
  await lay('Make smoky sauerkraut aioli', 'Sauces to make', 17); await lay('Slice cucumber for bao buns', 'Bao', 10);
  await lay('Dice red onion', 'Salad bar', 4); await lay('Grate smokey mozzarella', 'Cheese', 13);
  await sql.file('db/updates/2026-12-gold-class-kitchen-mozzarella-salad-bar.sql');
  await sql.file('db/updates/2026-12-gold-class-kitchen-salad-bar-split.sql');
  await sql.file('db/updates/2026-12-gold-class-kitchen-salad-bar-split.sql');
  const layout = async () => (await sql`select restock_group as g, restock_name as n from prep_tasks where restock_group is not null order by restock_sort`).map((r) => `${r.g}: ${r.n}`);
  const split = await layout();
  await sql.file('db/updates/2026-12-gold-class-kitchen-restock-prep.sql'); // and the restock script gives the same
  const split2 = await layout();
  const sova = await sql`select name, restock_name from prep_tasks where name ilike '%sova%'`;
  await sql.file('db/updates/2026-12-gold-class-kitchen-restock-prep.sql');
  const sova2 = await sql`select name, restock_name from prep_tasks where name ilike '%sova%'`;

  // Left for morning on tonight's Prep checklist (not flagged in the restock): never on the restock's Morning prep.
  for (const d of [0, 1]) {
    await sql`insert into prep_checks (department_id, trading_date, task_id, task_name, status, morning, updated_at)
      select t.department_id, current_date - ${d}::int, t.id, t.name, 'needs', true, now() from prep_tasks t where t.department_id = ${k.id} and t.name = 'Make tartare'
      on conflict do nothing`;
  }

  const b = await chromium.launch(); const errs = [];
  const P = await (await b.newContext({ ...devices['iPhone 13'] })).newPage(); P.on('pageerror', (e) => errs.push(e.message));
  await P.goto(B + '/'); await P.waitForSelector('.dcard2');
  await P.click('.who'); await P.fill('#staffname', 'Mia'); await P.click('.sheet .btn.primary');
  await P.click('.dcard2:has-text("Kitchen") >> nth=0'); await P.click('.type-full button.btn.primary'); await P.waitForSelector('article.drow2');
  const want = ['Salad bar: Make sova mix', 'Salad bar: Make sauerkraut aioli', 'Salad bar: Dice tomato', 'Salad bar: Dice white onion', 'Salad bar: Shred lettuce', 'Salad bar: Grate Smokey mozzarella', 'Under salad bar: Dice red onion', 'Under salad bar: Cut bao cucumber'];
  ok(JSON.stringify(split.slice(0, 8)) === JSON.stringify(want) && !split.some((x) => /^(Bao|Cheese):|^Sauces to make: Make sauerkraut/.test(x)) && JSON.stringify(split2) === JSON.stringify(split),
    'live fix: Salad bar (sova mix, sauerkraut aioli under it …), then Under salad bar (red onion, bao cucumber); no Bao or Cheese section; the restock script gives the same: ' + split.slice(0, 8).join(' · '));
  ok(JSON.stringify(sova) === JSON.stringify([{ name: 'Make sova mix', restockName: 'Make sova mix' }]) && JSON.stringify(sova2) === JSON.stringify(sova), 'sova mix: "Make sova mix" (put back; the restock script keeps it): ' + JSON.stringify(sova2));
  const stages = (await P.locator('.rbar .stage .lg').allInnerTexts()).map((s) => s.trim());
  ok(JSON.stringify(stages) === JSON.stringify(['Check stock', 'Collect', 'Finish']), 'steps: Check stock · Collect · Finish (prep is on Finish)');

  // Finish before anything is flagged: "No morning prep flagged", + Add prep, and Finish doesn't wait for it.
  await P.click('.rbar .stage:has-text("Finish")'); await P.waitForSelector('#morning-prep');
  ok((await P.innerText('#morning-prep .prep-empty')).trim() === 'No morning prep flagged' && await P.locator('#morning-prep .prep-add-btn').count() === 1
    && await P.locator('#morning-prep .ptk-row').count() === 0 && await P.locator('#morning-prep h3 .count').count() === 0, 'nothing flagged: "No morning prep flagged" with + Add prep under it (checklist closed)');
  ok(!/morning prep/i.test(await P.innerText('.dock')), 'Finish doesn\'t ask for Morning prep first');
  const leftOnDevice = await P.evaluate(() => new Promise((res) => { const r = indexedDB.open('village-restock'); r.onsuccess = () => { const q = r.result.transaction('prepChecks').objectStore('prepChecks').getAll(); q.onsuccess = () => res(q.result.filter((c) => c.morning).length); }; r.onerror = () => res(-1); }));
  ok(leftOnDevice > 0 && await P.locator('#morning-prep .prep-list').count() === 0 && !(await P.innerText('#morning-prep')).includes('artare') && await P.locator('.prep-carry').count() === 0,
    `a job left for morning on the Prep checklist (Make tartare, on this device: ${leftOnDevice}) isn't listed or offered: only what's flagged in this restock`);

  // Defrost, at the start: the salad bar first (what needs prep), then the bench fridge under it (bao, patties).
  await P.click('.rbar .stage:has-text("Check")'); await P.waitForSelector('.area-btn');
  if (!(await P.locator('.area-btn.cur:has-text("Defrost")').count())) await P.click('.area-btn:has-text("Defrost")');
  await P.waitForSelector('#salad-check');
  const order = await P.evaluate(() => {
    const s = document.querySelector('#salad-check'), a = document.querySelector('section.admits'), d = document.querySelector('article.drow2');
    const before = (x, y) => !!(x && y && (x.compareDocumentPosition(y) & Node.DOCUMENT_POSITION_FOLLOWING));
    return { admits: !a || before(s, a), hasAdmits: !!a, defrost: before(s, d), first: d?.querySelector('h3, .dr-n, b')?.textContent };
  });
  const salad = await P.$$eval('#salad-check .ptk-g', (e) => e.map((g) => [g.dataset.group, [...g.querySelectorAll('.ptk-t')].map((t) => t.textContent)]));
  ok(order.admits && order.defrost && JSON.stringify(salad) === JSON.stringify([['Salad bar', ['Make sova mix', 'Make sauerkraut aioli', 'Dice tomato', 'Dice white onion', 'Shred lettuce', 'Grate Smokey mozzarella']], ['Under salad bar', ['Dice red onion', 'Cut bao cucumber']]])
    && (await P.innerText('#salad-check .ptk-intro')).trim() === 'Tap anything that needs prep tomorrow' && await P.locator('#salad-check .ptk-row[aria-pressed="true"]').count() === 0
    && await P.locator('.area .aguide-line, .area .aguide').count() === 0 && !(await P.innerText('.area')).includes('Defrost for tomorrow')
    && !/flagged/.test(await P.innerText('#salad-check')),
    `Defrost starts with the salad bar check (no guide line above it, no flagged count) (Salad bar, then Under salad bar: ${salad.map((g) => g[1].length).join(' + ')} tasks, all neutral), above Tomorrow's admits and the defrost rows (first: ${order.first}) ${JSON.stringify(order)}`);
  await P.locator('#salad-check').screenshot({ path: `${OUT}/p43-defrost-salad.png` });
  await P.click('#salad-check .ptk-row[data-task="Cut and shred lettuce"]'); await P.waitForSelector('#salad-check .ptk-row[data-task="Cut and shred lettuce"][aria-pressed="true"]');
  await P.screenshot({ path: `${OUT}/p43-defrost-top.png` });
  await P.click('.rbar .stage:has-text("Finish")'); await P.waitForSelector('#morning-prep .prep-list [data-prep="Cut and shred lettuce"]');
  ok(true, 'ticked at the salad bar: "Cut and shred lettuce" on Finish → Morning prep');
  await P.click('.rbar .stage:has-text("Check")'); await P.waitForSelector('.area-btn');
  if (!(await P.locator('.area-btn.cur:has-text("Defrost")').count())) await P.click('.area-btn:has-text("Defrost")');
  await P.click('#salad-check .ptk-row[data-task="Cut and shred lettuce"]'); await P.waitForSelector('#salad-check .ptk-row[data-task="Cut and shred lettuce"][aria-pressed="false"]');
  await P.click('.rbar .stage:has-text("Finish")'); await P.waitForSelector('#morning-prep .prep-empty');
  ok(true, 'unticked there: off Morning prep again');

  // Freezer 2: Fisherman's Basket needs portioning (flagged once, in the freezer check).
  await P.click('.rbar .stage:has-text("Check")'); await P.waitForSelector('.area-btn');
  await P.click('.area-btn:has-text("Freezer 2")'); await P.waitForSelector(row("Fisherman's Basket"));
  await portion(P).click(); await P.waitForSelector(`${row("Fisherman's Basket")} button.pc-tick[aria-pressed="true"]`);
  // Walk-in fridge: vodka sauce, Add prep on its shelf.
  await P.click('.area-btn:has-text("Walk in fridge")'); await P.waitForSelector('.area-btn.cur:has-text("Walk in fridge")');
  const vodka = 'article.prow:has(h3:text-matches("^vodka sauce$", "i"))';
  await P.locator(`${vodka} button.padd-prep`).first().click(); await P.waitForSelector(`${vodka} button.padd-prep.on`);

  // Finish → + Add prep.
  await openPrep(P);
  ok(await P.locator('.ptk-intro').count() === 1 && (await P.innerText('.ptk-intro')).trim() === 'Tap anything that needs prep tomorrow', 'once above the checklist: "Tap anything that needs prep tomorrow"');
  const sections = await P.$$eval('.ptk-g', (e) => e.map((g) => [g.dataset.group, [...g.querySelectorAll('.ptk-t')].map((t) => t.textContent)]));
  ok(JSON.stringify(sections) === JSON.stringify([
    ['Salad bar', ['Make sova mix', 'Make sauerkraut aioli', 'Dice tomato', 'Dice white onion', 'Shred lettuce', 'Grate Smokey mozzarella']],
    ['Under salad bar', ['Dice red onion', 'Cut bao cucumber']],
    ['Harvest Hummus veg', ['Cut carrot', 'Cut cucumber', 'Cut celery', 'Cut radish']],
    ['Garnishes', ['Cut lemons', 'Cut limes']],
    ['Sauces to portion', ['Portion BBQ sauce', 'Portion sweet chilli sauce', 'Portion tomato sauce']],
    ['Sauces to make', ['Make vodka sauce', 'Make sriracha mayo', 'Make burger sauce', 'Make hollandaise', 'Make tartare', 'Make maple aioli', 'Make sesame mayo']],
    ['Freezer portioning', ["Portion fisherman's basket", 'Portion lamb', 'Portion cauliflower popcorn', 'Portion zucchini wedges']],
  ]), '7 sections (Salad bar, then Under salad bar; no Bao or Cheese section), each task its own row: ' + sections.map((s) => `${s[0]} (${s[1].length})`).join(', '));
  ok(!JSON.stringify(sections).match(/burger bun|beef patt|defrost|thaw/i), 'no burger buns, beef patties or thawing jobs');
  ok(await pressed(P, "Portion fisherman's basket") && await pressed(P, 'Make vodka sauce') && await P.locator('.ptk-row[aria-pressed="true"]').count() === 2,
    'already ticked: Portion fisherman\'s basket (freezer check) and Make vodka sauce (its shelf); everything else starts neutral');
  // Neutral vs flagged: the whole row amber, ✓ Needs prep.
  const look = (label) => P.$eval(T(label), (r) => ({ bg: getComputedStyle(r).backgroundColor, tog: getComputedStyle(r.querySelector('.ptk-tog')).backgroundColor, tick: !!r.querySelector('.ptk-tog .ic'), text: r.querySelector('.ptk-tog').textContent.trim() }));
  const before = await look('Cut bao cucumber');
  ok(!before.tick && before.text === 'Needs prep', 'neutral row: just "Needs prep" on the right');
  await toggle(P, 'Cut bao cucumber', true); await P.waitForTimeout(300);
  const after = await look('Cut bao cucumber');
  ok(after.bg !== before.bg && !/\/ 0\)|, 0\)$|transparent/.test(after.bg) && after.tog !== before.tog && after.tick && after.text === 'Needs prep', `flagged: the whole row amber (${after.bg}), ✓ Needs prep (${after.tog})`);
  ok(!(await pressed(P, 'Cut cucumber')), 'Cut bao cucumber on its own: the Harvest Hummus cucumber stays unticked');
  await toggle(P, 'Cut cucumber', true); await toggle(P, 'Cut cucumber', false);
  ok(await pressed(P, 'Cut bao cucumber'), 'and the other way round: unticking the Harvest Hummus cucumber leaves the bao cucumber');
  await toggle(P, 'Dice tomato', true); await toggle(P, 'Grate Smokey mozzarella', true);
  // Rows: text only, compact, task left and Needs prep right; nothing sideways on a phone.
  const r1 = await P.locator(T('Dice tomato')).boundingBox(), t1 = await P.locator(`${T('Dice tomato')} .ptk-tog`).boundingBox();
  ok(r1.height <= 60 && r1.height >= 44 && t1.x > r1.x + r1.width / 2 && await P.locator('.ptk img, .ptk .pphoto').count() === 0, `compact text row (${Math.round(r1.height)}px), Needs prep on the right`);
  ok(await P.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'phone: no sideways scrolling');
  await P.screenshot({ path: `${OUT}/p43-prep-step.png`, fullPage: true });
  // Fold a section: its flagged count shows.
  await P.click(`${G('Salad bar')} .ptk-h`);
  ok(await P.locator(`${G('Salad bar')} .ptk-row`).count() === 0 && await P.locator(`${G('Salad bar')} .ptk-n`).count() === 0 && !/flagged|\d/.test(await P.innerText(`${G('Salad bar')} .ptk-h`))
    && await P.getAttribute(`${G('Salad bar')} .ptk-h`, 'aria-expanded') === 'false', 'Salad bar folded: just its name, no count of flagged items');
  await P.locator(G('Salad bar')).screenshot({ path: `${OUT}/p43-folded.png` });
  await P.click(`${G('Salad bar')} .ptk-h`); await P.waitForSelector(T('Dice tomato'));

  // In sync with the freezer check: untick here → cleared there; tick there again → ticked here.
  await toggle(P, "Portion fisherman's basket", false);
  await P.click('.rbar .stage:has-text("Check")'); await P.waitForSelector('.area-btn');
  if (!(await P.locator('.area-btn.cur:has-text("Freezer 2")').count())) await P.click('.area-btn:has-text("Freezer 2")');
  await P.waitForSelector(row("Fisherman's Basket"));
  ok(await portion(P).getAttribute('aria-pressed') === 'false', 'unticked on the prep list: Fisherman\'s Basket\'s Needs portioning is cleared in Freezer 2');
  await portion(P).click(); await P.waitForSelector(`${row("Fisherman's Basket")} button.pc-tick[aria-pressed="true"]`);
  // And the vodka sauce's shelf row follows the list.
  await openPrep(P);
  ok(await pressed(P, "Portion fisherman's basket"), 'ticked again in the freezer check: ticked on the prep list (one flag)');
  await toggle(P, 'Make vodka sauce', false);
  await P.click('.rbar .stage:has-text("Check")'); await P.click('.area-btn:has-text("Walk in fridge")'); await P.waitForSelector('.area-btn.cur:has-text("Walk in fridge")');
  ok(await P.locator(`${vodka} button.padd-prep.on`).count() === 0, 'unticked on the list: the vodka sauce\'s Add prep row on its shelf is cleared too');
  await openPrep(P);
  await toggle(P, 'Make vodka sauce', true);
  await P.click('.rbar .stage:has-text("Check")'); await P.click('.area-btn:has-text("Walk in fridge")'); await P.waitForSelector('.area-btn.cur:has-text("Walk in fridge")');
  ok(await P.locator(`${vodka} button.padd-prep.on`).count() === 1, 'ticked on the list: its shelf row shows Needs prep');

  // Resume: as left.
  await openPrep(P);
  await waitDb(() => sql`select count(*)::int as n from prep_handover_items`, (r) => r[0].n === 5);
  await P.reload(); await P.waitForSelector('#morning-prep', { timeout: 15000 }); await openPrep(P);
  const on = await P.$$eval('.ptk-row[aria-pressed="true"] .ptk-t', (e) => e.map((x) => x.textContent));
  ok(JSON.stringify(on) === JSON.stringify(['Dice tomato', 'Grate Smokey mozzarella', 'Cut bao cucumber', 'Make vodka sauce', "Portion fisherman's basket"]), 'resumed: as left: ' + on.join(', '));

  // Done: Morning prep, full names, each once, in checklist order (no count beside the heading).
  await P.click('#morning-prep .prep-done'); await P.waitForSelector('#morning-prep .prep-list');
  const list = await P.$$eval('#morning-prep .prep-list li', (e) => e.map((x) => x.dataset.prep));
  ok(await P.locator('#morning-prep h3 .count').count() === 0 && (await P.innerText('#morning-prep h3')).trim() === 'Morning prep' && JSON.stringify(list) === JSON.stringify(['Dice tomato', 'Grate smokey mozzarella', 'Slice cucumber for bao buns', 'Make vodka sauce', "Portion Fisherman's Baskets"]),
    'Finish → Morning prep (no number), the full task names, once each: ' + list.join(' · '));
  ok(await P.locator('#morning-prep .ptk-row').count() === 0 && await P.locator('#morning-prep .prep-add-btn').count() === 1, 'expanded list, + Add prep below it (checklist closed)');
  const lb = await P.locator('#morning-prep .prep-list').boundingBox(), ab = await P.locator('#morning-prep .prep-add-btn').boundingBox();
  ok(ab.y > lb.y + lb.height - 1, '+ Add prep under the list');
  await P.locator('#morning-prep').screenshot({ path: `${OUT}/p43-finish.png` });
  // + Add prep: the checklist in place, ticks as they are; add one, untick one, Done.
  await P.click('#morning-prep .prep-add-btn'); await P.waitForSelector('#morning-prep .ptk-row');
  ok(await pressed(P, 'Dice tomato') && await pressed(P, 'Cut bao cucumber') && await pressed(P, "Portion fisherman's basket") && await P.locator('#morning-prep .ptk-row[aria-pressed="true"]').count() === 5,
    '+ Add prep: the grouped checklist in place, current ticks already on');
  await toggle(P, 'Make tartare', true); await toggle(P, 'Grate Smokey mozzarella', false);
  await P.locator('#morning-prep').screenshot({ path: `${OUT}/p43-finish-add.png` });
  await P.click('#morning-prep .prep-done'); await P.waitForSelector('#morning-prep .prep-list');
  const list2 = await P.$$eval('#morning-prep .prep-list li', (e) => e.map((x) => x.dataset.prep));
  ok(JSON.stringify(list2) === JSON.stringify(['Dice tomato', 'Slice cucumber for bao buns', 'Make vodka sauce', 'Make tartare', "Portion Fisherman's Baskets"]),
    'Done: back to the updated list (tartare added, mozzarella gone): ' + list2.join(' · '));
  // The morning handover has the same five.
  const saved = await waitDb(() => sql`select name from prep_handover_items order by name`, (r) => r.length === 5 && r.some((x) => x.name === 'Make tartare'));
  ok(JSON.stringify(saved.map((x) => x.name)) === JSON.stringify(['Dice tomato', 'Make tartare', 'Make vodka sauce', "Portion Fisherman's Baskets", 'Slice cucumber for bao buns']), 'morning handover: the same five');
  ok(await P.locator('.dock button.good').isVisible() && await P.$eval('.dock', (d) => getComputedStyle(d).position) === 'fixed', 'Finish restock fixed at the bottom');
  ok(await P.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'Finish: no sideways scrolling');
  // Everything unticked again: "No morning prep flagged", and finishing saves "No morning prep needed" for the morning team.
  await P.click('#morning-prep .prep-add-btn'); await P.waitForSelector('#morning-prep .ptk-row');
  for (const l of await P.$$eval('#morning-prep .ptk-row[aria-pressed="true"] .ptk-t', (e) => e.map((x) => x.textContent))) await toggle(P, l, false);
  await P.click('#morning-prep .prep-done');
  ok((await P.innerText('#morning-prep .prep-empty')).trim() === 'No morning prep flagged' && await P.locator('#morning-prep .prep-add-btn').count() === 1, 'all unticked: "No morning prep flagged", + Add prep under it');
  await P.waitForTimeout(800);
  // Morning prep never holds Finish up (with anything still to do, it's Finish with exceptions as usual).
  if (await P.locator('.dock .btn.caution').count()) { await P.click('.dock .btn.caution'); await P.click('#expanel .chip >> nth=0'); await P.click('#expanel .btn.caution'); }
  else { ok(await P.isEnabled('.dock button.good'), 'Finish restock ready without opening Morning prep'); await P.click('.dock button.good'); }
  await P.waitForSelector('.finish-hero');
  const [h] = await waitDb(() => sql`select status from prep_handovers`, (r) => r[0]?.status === 'none');
  ok(h?.status === 'none' && (await sql`select count(*)::int as n from prep_handover_items`)[0].n === 0, 'finished with nothing flagged: the handover says "No morning prep needed"');
  ok(!errs.length, 'no page errors ' + errs.join(' | '));
  await b.close(); await sql.end();
})().catch(async (e) => { console.error(e); await sql.end(); process.exit(1); });
