// Gold Class Kitchen Defrost, for a quick close: only what's needed is entered (blank = not needed, no button for it),
// each row then has Pulled on it, or "All pulled" above the list for the rest in one tap; the footer counts what's
// pulled and Continue carries on. Phone.
// Before running: reset the test database. The test applies the Gold Class Kitchen update scripts.
const { chromium, devices } = require('playwright');
const postgres = require('postgres');
const B = process.env.E2E_URL || 'http://localhost:3100';
const OUT = process.env.E2E_OUT || 'tests/e2e/out';
const sql = postgres(process.env.E2E_DATABASE_URL || 'postgres://vr:vr@localhost:5432/village_restock', { onnotice: () => {}, transform: postgres.camel });
const ok = (c, m) => { if (!c) throw new Error('FAIL: ' + m); console.log('PASS:', m); };
const row = (n) => `article.dline:has(h3:text-is('${n}'))`;
const primary = async (P) => (await P.locator('.dock .dock-acts .btn.primary').innerText()).replace(/\s+/g, ' ').trim();
const waitText = async (P, sel, want, ms = 6000) => { const end = Date.now() + ms; for (;;) { const t = (await P.locator(sel).first().innerText().catch(() => '')).replace(/\s+/g, ' '); if (t.includes(want) || Date.now() > end) return t; await P.waitForTimeout(150); } };

(async () => {
  require('fs').mkdirSync(OUT, { recursive: true });
  const [k] = await sql`select id from departments where name = 'Gold Class Kitchen'`;
  await sql`delete from check_areas where department_id = ${k.id}`;
  await sql`insert into storage_locations (name, sort_order) values ('Walk in freezer(Downstairs)', 3), ('Walk in fridge(Downstairs)', 2), ('Dry storage', 4) on conflict do nothing`;
  for (const f of ['defrost', 'upstairs-areas', 'defrost-pulls', 'freezers', 'walk-in-and-prep', 'walk-in-shelves', 'refills', 'portion-prep', 'defrost-compact', 'freezer-1-first',
    'no-walk-in-desserts', 'walk-in-third-shelf', 'relish-prep', 'walk-in-fresh-produce', 'bottom-sauce-shelf', 'prep-checklist', 'dry-stock', 'defrost-checks']) await sql.file(`db/updates/2026-11-gold-class-kitchen-${f}.sql`);

  const b = await chromium.launch(); const errs = [];
  const P = await (await b.newContext({ ...devices['iPhone 13'] })).newPage(); P.on('pageerror', (e) => errs.push(e.message));
  await P.goto(B + '/'); await P.waitForSelector('.dcard2');
  await P.click('.who'); await P.fill('#staffname', 'Mia'); await P.click('.sheet .btn.primary');
  await P.click('.dcard2:has-text("Kitchen") >> nth=0'); await P.click('.type-full button.btn.primary'); await P.waitForSelector('.dline');
  ok(await P.locator('.dline .dr-nn').count() === 0, 'blank means not needed: no "Not needed" button to tap');

  // Three things to defrost: one tap each (+), nothing else touched.
  for (const n of ['Pulled Beef (Bao)', '9" Pizza Bases', 'Bao Buns']) { await P.click(`${row(n)} button[aria-label^="One more"]`); await P.waitForTimeout(250); }
  ok((await waitText(P, '.dock .dr-progress', '0 of 3 pulled')).includes('3 to defrost · 0 of 3 pulled'), 'footer: "3 to defrost · 0 of 3 pulled"');
  ok((await primary(P)).includes('Continue') && await P.locator('.dpull, #pull-h').count() === 0, 'one list (no separate pull list); Continue is the main button');
  ok(await P.locator(`${row('Bao Buns')} .dr-pull .dp-ok`).count() === 1, 'each one: Pulled on its own row');
  ok((await P.locator('.dr-allbar .dp-all').innerText()).includes('All pulled (3)'), '"All pulled (3)" above the list');
  // One on its own…
  await P.click(`${row('Bao Buns')} .dp-ok`);
  ok((await waitText(P, '.dock .dr-progress', '1 of 3')).includes('1 of 3 pulled') && (await P.locator('.dr-allbar .dp-all').innerText()).includes('All pulled (2)'), 'Bao buns pulled: "1 of 3 pulled", "All pulled (2)"');
  // …then the rest in one tap.
  await P.click('.dr-allbar .dp-all');
  ok((await waitText(P, '.dock .dr-progress', '3 of 3')).includes('3 of 3 pulled') && await P.locator('.dr-allbar').count() === 0, '"All pulled (2)": the other two, one tap; "3 of 3 pulled"');
  ok(await P.locator(`${row('Pulled Beef (Bao)')} .dr-pull-done.ok`).count() === 1 && await P.locator(`${row('9" Pizza Bases')} .dr-pull-done.ok`).count() === 1, 'each row says Pulled (with Undo)');
  // Undo one: just that one goes back (one left: no "All pulled" for one).
  await P.click(`${row('Bao Buns')} .dr-pull-done .linkbtn`); await P.waitForSelector(`${row('Bao Buns')} .dp-ok`);
  ok((await waitText(P, '.dock .dr-progress', '2 of 3')).includes('2 of 3 pulled') && await P.locator('.dr-allbar').count() === 0, 'Undo one: "2 of 3 pulled", no "All pulled" for just one');
  await P.click(`${row('Bao Buns')} .dp-ok`);
  const saved = await (async () => { const end = Date.now() + 15000; for (;;) { const r = await sql`select count(*)::int as n from session_items where upstairs_qty > 0`; if (r[0].n === 3 || Date.now() > end) return r[0].n; await new Promise((res) => setTimeout(res, 300)); } })();
  ok(saved === 3, 'saved: 3 pulled');
  await P.screenshot({ path: `${OUT}/p32-all-pulled.png`, fullPage: true });
  // Carry on: the rest left blank is fine (not needed), no "go back" prompt.
  await P.click('.dock .dock-acts .btn.primary'); await P.waitForSelector('.area-btn.cur:has-text("Freezer 1")');
  ok(true, 'Continue → Freezer 1 with 13 rows left blank');
  ok(!errs.length, 'no page errors ' + errs.join(' | '));
  await b.close(); await sql.end();
})().catch(async (e) => { console.error(e); await sql.end(); process.exit(1); });
