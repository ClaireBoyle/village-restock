-- Gold Class Kitchen: "Make sova mix" on the morning handover and the Prep checklist (under "Make sauces", as "Sova mix").
-- Safe to run more than once. Run AFTER db/migrations/021_prep_checklist.sql. Only touches Gold Class Kitchen.
-- Move it to another checklist group or rename it in Admin → Morning prep.
do $$
declare
  dept uuid := (select id from departments where lower(name) = 'gold class kitchen');
  t uuid;
begin
  if dept is null then raise notice 'Gold Class Kitchen not found: nothing changed'; return; end if;
  if not exists (select 1 from information_schema.columns where table_name = 'prep_tasks' and column_name = 'on_checklist') then
    raise exception 'Run db/migrations/021_prep_checklist.sql first';
  end if;

  t := (select id from prep_tasks where department_id = dept
          and (lower(name) in ('make sova mix', 'sova mix') or lower(checklist_name) = 'sova mix') order by sort_order limit 1);
  if t is null then
    insert into prep_tasks (department_id, grp, name, sort_order, checklist_group, checklist_name, on_checklist, active)
      values (dept, 'sauces', 'Make sova mix', (select coalesce(max(sort_order), 0) + 1 from prep_tasks where department_id = dept),
              'Make sauces', 'Sova mix', true, true)
      returning id into t;
    raise notice 'Added "Make sova mix" to Make sauces on the Prep checklist';
  else
    update prep_tasks set active = true, on_checklist = true,
      checklist_group = coalesce(checklist_group, 'Make sauces'), checklist_name = coalesce(checklist_name, 'Sova mix')
      where id = t;
    raise notice 'Sova mix was already there: switched on for the morning handover and the Prep checklist';
  end if;
end $$;
