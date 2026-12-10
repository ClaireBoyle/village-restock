-- Gold Class Kitchen restock: the prep checklist closers tick during the restock (Prep step) and on Finish (+ Add prep).
-- Safe to run more than once. Run AFTER db/migrations/028_restock_prep.sql and the earlier Gold Class Kitchen scripts.
-- Only touches Gold Class Kitchen's prep tasks (the same tasks as the morning handover and the Prep checklist).
--
-- Reuses the tasks already in the app (by any of their names) and adds the missing ones. Each section's tasks, in
-- order, with the short label shown on the checklist; the Finish summary and the morning team see the full task name.
--
--   Salad bar            Make sova mix · Make sauerkraut aioli · Dice tomato · Dice white onion · Shred lettuce ·
--                        Grate Smokey mozzarella
--   Under salad bar      Dice red onion · Cut bao cucumber (its own task, apart from the Harvest Hummus cucumber)
--   (These two are also the Defrost screen's salad bar check, before the bench fridge's bao and patties.)
--   Harvest Hummus veg   Cut carrot · Cut cucumber · Cut celery · Cut radish
--   Garnishes            Cut lemons · Cut limes
--   Sauces to portion    Portion BBQ sauce · Portion sweet chilli sauce · Portion tomato sauce
--   Sauces to make       Make vodka sauce · sriracha mayo · burger sauce · hollandaise · tartare ·
--                        maple aioli · sesame mayo
--   Freezer portioning   Portion fisherman's basket · Portion lamb · every other freezer item the freezer checks flag
--                        for portioning (Needs portioning), except burger buns and beef patties. Each is one task:
--                        flagging it in the freezer check puts it on Morning prep (and ticks it here), once.
-- Overnight thawing stays in Defrost (not on this list). It's "Make sova mix" (an earlier version renamed it "Cut sova mix":
-- that's put back).
do $$
declare
  dept uuid := (select id from departments where lower(name) = 'gold class kitchen');
  i int; t uuid; n int := 0; seen uuid[] := '{}';
  -- section, label on the checklist, names to reuse (first found wins), name if it has to be added, handover group
  list text[][] := array[
    ['Salad bar', 'Make sova mix', 'make sova mix|cut sova mix|sova mix', 'Make sova mix', 'vegetables'],
    ['Salad bar', 'Make sauerkraut aioli', 'make smoky sauerkraut aioli|make sauerkraut aioli|make smokey sauerkraut aioli', 'Make smoky sauerkraut aioli', 'sauces'],
    ['Salad bar', 'Dice tomato', 'dice tomato|diced tomato', 'Dice tomato', 'vegetables'],
    ['Salad bar', 'Dice white onion', 'dice white onion for burgers|dice white onion|diced white onion for burgers', 'Dice white onion for burgers', 'vegetables'],
    ['Salad bar', 'Shred lettuce', 'cut and shred lettuce|shred lettuce|cut and shredded lettuce', 'Cut and shred lettuce', 'vegetables'],
    ['Salad bar', 'Grate Smokey mozzarella', 'grate smokey mozzarella|grate smoky mozzarella', 'Grate smokey mozzarella', 'other'],
    ['Under salad bar', 'Dice red onion', 'dice red onion|diced red onion', 'Dice red onion', 'vegetables'],
    ['Under salad bar', 'Cut bao cucumber', 'slice cucumber for bao buns|cut bao cucumber|cut cucumber for bao buns|sliced cucumber for bao buns', 'Slice cucumber for bao buns', 'vegetables'],
    ['Harvest Hummus veg', 'Cut carrot', 'cut carrots for harvest hommus|cut carrots for harvest hummus|cut carrot', 'Cut carrots for Harvest Hommus', 'vegetables'],
    ['Harvest Hummus veg', 'Cut cucumber', 'cut cucumber for harvest hommus|cut cucumber for harvest hummus|cut cucumber', 'Cut cucumber for Harvest Hommus', 'vegetables'],
    ['Harvest Hummus veg', 'Cut celery', 'cut celery for harvest hommus|cut celery for harvest hummus|cut celery', 'Cut celery for Harvest Hommus', 'vegetables'],
    ['Harvest Hummus veg', 'Cut radish', 'cut radish for harvest hommus|cut radish for harvest hummus|cut radish', 'Cut radish for Harvest Hommus', 'vegetables'],
    ['Garnishes', 'Cut lemons', 'cut lemon wedges|cut lemons', 'Cut lemon wedges', 'other'],
    ['Garnishes', 'Cut limes', 'cut lime wedges|cut limes', 'Cut lime wedges', 'other'],
    ['Sauces to portion', 'Portion BBQ sauce', 'portion bbq sauce', 'Portion BBQ sauce', 'sauces'],
    ['Sauces to portion', 'Portion sweet chilli sauce', 'portion sweet chilli sauce', 'Portion sweet chilli sauce', 'sauces'],
    ['Sauces to portion', 'Portion tomato sauce', 'portion tomato sauce', 'Portion tomato sauce', 'sauces'],
    ['Sauces to make', 'Make vodka sauce', 'make vodka sauce', 'Make vodka sauce', 'sauces'],
    ['Sauces to make', 'Make sriracha mayo', 'make sriracha mayo', 'Make sriracha mayo', 'sauces'],
    ['Sauces to make', 'Make burger sauce', 'make burger sauce', 'Make burger sauce', 'sauces'],
    ['Sauces to make', 'Make hollandaise', 'make hollandaise dressing|make hollandaise', 'Make hollandaise dressing', 'sauces'],
    ['Sauces to make', 'Make tartare', 'make tartare', 'Make tartare', 'sauces'],
    ['Sauces to make', 'Make maple aioli', 'make maple aioli', 'Make maple aioli', 'sauces'],
    ['Sauces to make', 'Make sesame mayo', 'make sesame mayo', 'Make sesame mayo', 'sauces'],
    ['Freezer portioning', 'Portion fisherman''s basket', 'portion fisherman''s baskets|portion fisherman''s basket|portion fishermans basket|portion fishermans baskets', 'Portion fisherman''s basket', 'proteins'],
    ['Freezer portioning', 'Portion lamb', 'portion lamb', 'Portion lamb', 'proteins']
  ];
  r record;
begin
  if dept is null then raise notice 'Gold Class Kitchen not found: nothing changed'; return; end if;
  if not exists (select 1 from information_schema.columns where table_name = 'prep_tasks' and column_name = 'restock_group') then
    raise exception 'Run db/migrations/028_restock_prep.sql first';
  end if;

  -- "Make sova mix" (put back if an earlier version renamed it "Cut sova mix").
  if not exists (select 1 from prep_tasks where department_id = dept and lower(name) = 'make sova mix') then
    update prep_tasks set name = 'Make sova mix' where department_id = dept and lower(name) = 'cut sova mix';
  end if;

  for i in 1 .. array_length(list, 1) loop
    t := (select p.id from prep_tasks p where p.department_id = dept and lower(p.name) = any(string_to_array(list[i][3], '|'))
          order by array_position(string_to_array(list[i][3], '|'), lower(p.name)) limit 1);
    if t is null then
      insert into prep_tasks (department_id, grp, name, sort_order)
        values (dept, list[i][5], list[i][4], (select coalesce(max(sort_order), 0) + 1 from prep_tasks where department_id = dept)) returning id into t;
    end if;
    n := n + 1;
    update prep_tasks set active = true, restock_group = list[i][1], restock_name = list[i][2], restock_sort = n where id = t;
    seen := seen || t;
  end loop;

  -- Zucchini Wedges' Needs portioning (Freezer 2) gets a task of its own, like the others.
  if not exists (select 1 from prep_tasks where department_id = dept and lower(name) = 'portion zucchini wedges') then
    insert into prep_tasks (department_id, grp, name, sort_order)
      values (dept, 'vegetables', 'Portion zucchini wedges', (select coalesce(max(sort_order), 0) + 1 from prep_tasks where department_id = dept));
  end if;

  -- Freezer portioning: every other task a freezer check flags (Needs portioning), in freezer order. Not burger buns
  -- or beef patties, and not overnight thawing (Defrost).
  for r in
    select p.id, p.name, min(c.sort_order * 10000 + x.sort_order) as pos
    from prep_tasks p
    left join product_placements x on x.prep_task_id = p.id and x.refill_source is not null
    left join check_areas c on c.id = x.check_area_id and c.department_id = dept and c.name ilike 'freezer%'
    left join products q on q.id = x.product_id
    where p.department_id = dept and p.id <> all(seen)
      and ((c.id is not null and q.name !~* '(burger\s*bun|beef\s*patt)') or lower(p.name) = 'portion zucchini wedges')
      and p.name !~* '(burger\s*bun|beef\s*patt|defrost|thaw)'
    group by p.id, p.name order by pos nulls last, p.name
  loop
    n := n + 1;
    update prep_tasks set active = true, restock_group = 'Freezer portioning', restock_name = r.name, restock_sort = n where id = r.id;
    seen := seen || r.id;
  end loop;

  -- Anything set up here before and no longer on the list comes off the restock checklist (it stays a prep task).
  update prep_tasks set restock_group = null, restock_name = null, restock_sort = null
    where department_id = dept and restock_group is not null and id <> all(seen);

  raise notice 'Restock prep checklist: % tasks in % sections; freezer portioning: %', n,
    (select count(distinct restock_group) from prep_tasks where department_id = dept and restock_group is not null),
    (select string_agg(name, ', ' order by restock_sort) from prep_tasks where department_id = dept and restock_group = 'Freezer portioning');
end $$;
