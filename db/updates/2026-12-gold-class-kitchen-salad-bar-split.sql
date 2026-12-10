-- Gold Class Kitchen: the salad bar check (first on the Defrost screen, and first on Finish → + Add prep), in two parts:
--   Salad bar        Make sova mix · Make sauerkraut aioli · Dice tomato · Dice white onion · Shred lettuce ·
--                    Grate Smokey mozzarella
--   Under salad bar  Dice red onion · Cut bao cucumber
-- Sauerkraut aioli moves here from Sauces to make, the bao cucumber from Bao, the mozzarella from Cheese (whether or not
-- 2026-12-gold-class-kitchen-mozzarella-salad-bar.sql was run); the Bao and Cheese sections go. Everything else keeps
-- its order, after these. Safe to run more than once. Needs db/migrations/028_restock_prep.sql and
-- db/updates/2026-12-gold-class-kitchen-restock-prep.sql first.
do $$
declare
  dept uuid := (select id from departments where lower(name) = 'gold class kitchen');
  -- section, label, names it may have (lower case, '|' between)
  list text[][] := array[
    ['Salad bar', 'Make sova mix', 'make sova mix|cut sova mix'],
    ['Salad bar', 'Make sauerkraut aioli', 'make smoky sauerkraut aioli|make sauerkraut aioli|make smokey sauerkraut aioli'],
    ['Salad bar', 'Dice tomato', 'dice tomato|diced tomato'],
    ['Salad bar', 'Dice white onion', 'dice white onion for burgers|dice white onion|diced white onion for burgers'],
    ['Salad bar', 'Shred lettuce', 'cut and shred lettuce|shred lettuce|cut and shredded lettuce'],
    ['Salad bar', 'Grate Smokey mozzarella', 'grate smokey mozzarella|grate smoky mozzarella'],
    ['Under salad bar', 'Dice red onion', 'dice red onion|diced red onion'],
    ['Under salad bar', 'Cut bao cucumber', 'slice cucumber for bao buns|cut bao cucumber|cut cucumber for bao buns|sliced cucumber for bao buns']
  ];
  i int; t uuid; picked uuid[] := '{}';
begin
  if dept is null then raise notice 'Gold Class Kitchen not found: nothing changed'; return; end if;
  if not exists (select 1 from information_schema.columns where table_name = 'prep_tasks' and column_name = 'restock_group') then
    raise notice 'Run db/migrations/028_restock_prep.sql and the restock prep script first: nothing changed'; return;
  end if;

  for i in 1 .. array_length(list, 1) loop
    t := (select p.id from prep_tasks p where p.department_id = dept and lower(p.name) = any(string_to_array(list[i][3], '|'))
          order by array_position(string_to_array(list[i][3], '|'), lower(p.name)) limit 1);
    if t is null then raise notice 'Not found, skipped: %', list[i][2]; continue; end if;
    update prep_tasks set restock_group = list[i][1], restock_name = list[i][2], restock_sort = -100 + i where id = t;
    picked := picked || t;
  end loop;

  -- Renumber: these first (as listed), then everything else on the checklist in its current order.
  update prep_tasks p set restock_sort = r.n
    from (select id, row_number() over (order by restock_sort, sort_order, name)::int as n
          from prep_tasks where department_id = dept and restock_group is not null) r
    where p.id = r.id and p.restock_sort is distinct from r.n;

  raise notice 'Salad bar check: % | sections: %',
    (select string_agg(restock_group || ': ' || coalesce(restock_name, name), ' · ' order by restock_sort) from prep_tasks where department_id = dept and restock_group in ('Salad bar', 'Under salad bar')),
    (select string_agg(g, ', ' order by m) from (select restock_group g, min(restock_sort) m from prep_tasks where department_id = dept and restock_group is not null group by 1) x);
end $$;
