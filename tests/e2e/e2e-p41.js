// Restocks left alone for an hour are tidied up by the server (on the next request from any device):
//   A  opened 2 h ago, nothing entered                        → removed (and doesn't block a restock started offline)
//   B  everything collected, last input 2 h ago (Candy stand) → finished as at that input, "Mia (auto)", manager email
//   C  still to collect, last input 2 h ago                    → left open (a long gap mid-restock is normal)
//   D  everything collected, last input 20 min ago             → left open (not an hour yet)
// Before running: reset the test database, then load candy-fixture.sql and candy-area-fixture.sql.
const postgres = require('postgres');
const crypto = require('crypto');
const B = process.env.E2E_URL || 'http://localhost:3100';
const sql = postgres(process.env.E2E_DATABASE_URL || 'postgres://vr:vr@localhost:5432/village_restock', { onnotice: () => {}, transform: postgres.camel });
const ok = (c, m) => { if (!c) throw new Error('FAIL: ' + m); console.log('PASS:', m); };

(async () => {
  await sql`insert into app_settings (key, value) values ('manager_email', '"manager@example.com"'::jsonb), ('manager_email_enabled', 'true'::jsonb)
    on conflict (key) do update set value = excluded.value`;
  await sql`update departments set email_every_restock = true where name = 'Candy Bar'`; // as on the live site (migration 014)
  const [{ d: today }] = await sql`select (now() at time zone 'Australia/Melbourne' - interval '5 hours')::date::text as d`;
  const [candy] = await sql`select id from departments where name = 'Candy Bar'`;
  const [stand] = await sql`select id from check_areas where department_id = ${candy.id} and name = 'Confection stand'`;
  const pls = await sql`select x.id, x.check_area_id, p.id as product_id, p.name, p.unit_singular, p.unit_plural, p.method from product_placements x join products p on p.id = x.product_id
    join check_areas a on a.id = x.check_area_id where a.id = ${stand.id} or a.parent_area_id = ${stand.id} order by p.name limit 2`;
  ok(pls.length === 2, 'two confection stand products: ' + pls.map((p) => p.name).join(', '));
  const session = async (ago, people = '{Mia}') => {
    const id = crypto.randomUUID();
    await sql`insert into restock_sessions (id, department_id, kind, trading_date, status, people, started_at, area_id, area_name)
      values (${id}, ${candy.id}, 'area', ${today}, 'open', ${people}, now() - ${`${ago} minutes`}::interval, ${stand.id}, 'Confection stand')`;
    return id;
  };
  const item = (sid, p, ago, collected) => sql`insert into session_items (session_id, placement_id, product_id, check_area_id, product_name, unit_singular, unit_plural, method, requested_qty, collected_mode, updated_by, updated_at)
    values (${sid}, ${p.id}, ${p.productId}, ${p.checkAreaId}, ${p.name}, ${p.unitSingular}, ${p.unitPlural}, ${p.method}, 2, ${collected ? 'all' : null}, 'Mia', now() - ${`${ago} minutes`}::interval)`;
  const A = await session(120);
  const Bs = await session(180); await item(Bs, pls[0], 125, true); await item(Bs, pls[1], 120, true);
  const C = await session(180); await item(C, pls[0], 125, true); await item(C, pls[1], 120, false);
  const D = await session(60); await item(D, pls[0], 25, true); await item(D, pls[1], 20, true);
  const mailBefore = (await sql`select count(*)::int as n from email_outbox`)[0].n;

  // Any device asking for tonight's restocks sets it off (at most once a minute per server).
  let s = [];
  for (let k = 0; k < 20; k++) {
    await fetch(`${B}/api/sessions?date=${today}`, { cache: 'no-store' });
    s = await sql`select id, status, completed_by, finished_at, (finished_at between now() - interval '121 minutes' and now() - interval '119 minutes') as at_last from restock_sessions where id in ${sql([A, Bs, C, D])}`;
    if (!s.find((x) => x.id === A) && s.find((x) => x.id === Bs)?.status === 'finished') break;
    await new Promise((r) => setTimeout(r, 5000));
  }
  const by = (id) => s.find((x) => x.id === id);
  ok(!by(A), 'A (empty, opened 2 h ago): removed');
  const [rs] = await sql`select reset_by from restock_resets where session_id = ${A}`;
  ok(rs?.resetBy === 'Auto: nothing entered', 'recorded as removed automatically (so devices drop it)');
  ok(by(Bs)?.status === 'finished' && by(Bs).completedBy === 'Mia (auto)' && by(Bs).atLast, 'B (all collected, 2 h idle): finished as at the last input, "Mia (auto)"');
  const mails = await sql`select subject from email_outbox where session_id = ${Bs}`;
  ok(mails.length === 1 && (await sql`select count(*)::int as n from email_outbox`)[0].n === mailBefore + 1, 'B: one manager email (tonight\'s restock)');
  ok(by(C)?.status === 'open', 'C (still to collect): left open');
  ok(by(D)?.status === 'open', 'D (all collected 20 min ago): left open');

  // A restock started offline before the empty one was removed isn't rejected as "reset".
  const E = crypto.randomUUID();
  const at = new Date(Date.now() - 150 * 60000).toISOString();
  const res = await fetch(`${B}/api/sync`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
    deviceId: crypto.randomUUID(), ops: [{ type: 'session.start', opId: crypto.randomUUID(), at, by: 'Sam',
      session: { id: E, departmentId: candy.id, kind: 'area', areaId: stand.id, tradingDate: today, startedAt: at } }] }) });
  const body = await res.json().catch(() => ({}));
  const [e] = await sql`select status from restock_sessions where id = ${E}`;
  ok(e?.status === 'open', `an offline restock started before the removal is kept (${res.status} ${JSON.stringify(body).slice(0, 120)})`);
  await sql.end();
})().catch(async (e) => { console.error(e); await sql.end(); process.exit(1); });
