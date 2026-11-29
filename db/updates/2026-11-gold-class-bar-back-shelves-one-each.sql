-- Gold Class Bar → Back shelves: one bottle per spot, so each is a tap (needs 1 / not needed) instead of + Add and
-- an amount. Run AFTER db/migrations/027_one_each.sql. Safe to run more than once. Only touches Back shelves.
do $$
declare n int;
begin
  if not exists (select 1 from information_schema.columns where table_name = 'check_areas' and column_name = 'one_each') then
    raise exception 'Run db/migrations/027_one_each.sql first';
  end if;
  update check_areas set one_each = true
    where lower(name) = 'back shelves' and department_id = (select id from departments where lower(name) = 'gold class bar');
  get diagnostics n = row_count;
  raise notice 'Back shelves: one of each (% area)', n;
end $$;
