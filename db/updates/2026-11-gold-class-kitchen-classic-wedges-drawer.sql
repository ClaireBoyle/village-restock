-- Gold Class Kitchen → Freezer 2 → Refill working drawers and tubs: Classic Potato Wedges is a working drawer like
-- the Fries (✓ full · Need stock), not a stock row with + Add. Its refill source isn't confirmed yet, the same as the
-- Fries. Only that one row changes; nothing entered in a restock is touched. Safe to run more than once.
do $$
declare
  dept uuid := (select id from departments where name = 'Gold Class Kitchen');
  drawers uuid;
  n int;
begin
  drawers := (select id from check_areas where department_id = dept and lower(name) = lower('Freezer 2 · Refill working drawers and tubs'));
  if drawers is null then raise notice 'Freezer 2 · Refill working drawers and tubs not found: nothing changed'; return; end if;
  update product_placements x set refill_source = 'Source to be confirmed', par_level = null
    from products p
    where p.id = x.product_id and x.check_area_id = drawers and lower(p.name) = lower('Classic Potato Wedges')
      and coalesce(x.refill_source, '') = '';
  get diagnostics n = row_count;
  raise notice 'Classic Potato Wedges: % row(s) made a working drawer (like the Fries)', n;
end $$;
