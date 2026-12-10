-- Gold Class Kitchen: it's "Make sova mix", not "Cut sova mix" (on the restock's prep checklist, the Defrost screen's
-- salad bar check, Morning prep and the morning handover). Safe to run more than once.
do $$
declare dept uuid := (select id from departments where lower(name) = 'gold class kitchen');
begin
  if dept is null then raise notice 'Gold Class Kitchen not found: nothing changed'; return; end if;
  if not exists (select 1 from prep_tasks where department_id = dept and lower(name) = 'make sova mix') then
    update prep_tasks set name = 'Make sova mix' where department_id = dept and lower(name) = 'cut sova mix';
  end if;
  if exists (select 1 from information_schema.columns where table_name = 'prep_tasks' and column_name = 'restock_name') then
    update prep_tasks set restock_name = 'Make sova mix' where department_id = dept and lower(name) = 'make sova mix' and restock_name is distinct from 'Make sova mix' and restock_group is not null;
  end if;
  raise notice 'Sova mix: %', (select string_agg(name || coalesce(' (' || restock_name || ')', ''), ', ') from prep_tasks where department_id = dept and name ilike '%sova%');
end $$;
