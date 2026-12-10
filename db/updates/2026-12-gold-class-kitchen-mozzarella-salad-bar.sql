-- Gold Class Kitchen: Grate smokey mozzarella goes in the Salad bar section (after Shred lettuce), so it's on the
-- Defrost screen's salad bar check too. The Cheese section (only this task) goes. Safe to run more than once.
do $$
declare dept uuid := (select id from departments where lower(name) = 'gold class kitchen');
begin
  if dept is null then raise notice 'Gold Class Kitchen not found: nothing changed'; return; end if;
  if not exists (select 1 from information_schema.columns where table_name = 'prep_tasks' and column_name = 'restock_group') then
    raise notice 'Run db/migrations/028_restock_prep.sql and the restock prep script first: nothing changed'; return;
  end if;
  -- After the salad bar's last task (its order, then just above the next section's first).
  update prep_tasks set restock_group = 'Salad bar'
    where department_id = dept and lower(name) in ('grate smokey mozzarella', 'grate smoky mozzarella') and restock_group is distinct from 'Salad bar';
  raise notice 'Salad bar: %', (select string_agg(coalesce(restock_name, name), ' · ' order by restock_sort) from prep_tasks where department_id = dept and restock_group = 'Salad bar');
end $$;
