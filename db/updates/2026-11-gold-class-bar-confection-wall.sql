-- Gold Class Bar → Confection: the order and headings staff see in the app (the wall, then the drawer), saved to the
-- area so Admin → Arrange products shows the same. Safe to run more than once. Only touches Gold Class Bar's Confection.
--
--   Hangbags · Top row      Peanut M&Ms … Reese's Minis (left to right, facing the wall)
--   Hangbags · Bottom row   Crispy M&Ms … Sour Skittles
--   Confection drawer       Mars Bar, Snickers Bar, Nerds, Twisties, Pringles
--   Other confection        Maltesers Duos White & Milk Choc
--   Popcorn & Fairy Floss   the Parlour Lane popcorn, Fairy Floss
--
-- Matched by product name (ignoring case). Anything on Confection that isn't in the list keeps its order, after these,
-- with no heading.
do $$
declare
  dept uuid := (select id from departments where lower(name) = 'gold class bar');
  conf uuid; i int; pl uuid; k int := 0; done uuid[] := '{}';
  -- product, heading ('' = none)
  list text[][] := array[
    ['Peanut M&Ms', 'Hangbags · Top row'],
    ['Snickers Pods', ''],
    ['Maltesers', ''],
    ['Skittles', ''],
    ['Skittles Giants Filled', ''],
    ['Skittles Jellies', ''],
    ['Allen''s Party Mix', ''],
    ['Mars Pods', ''],
    ['Reese''s Minis', ''],
    ['Crispy M&Ms', 'Hangbags · Bottom row'],
    ['Milk M&Ms', ''],
    ['Maltesers Duos Strawberry', ''],
    ['Reese''s Pieces', ''],
    ['Allen''s Snakes', ''],
    ['Sour Patch Kids', ''],
    ['Sour Skittles', ''],
    ['Mars Bar', 'Confection drawer'],
    ['Snickers Bar', ''],
    ['Nerds Gummy Clusters', ''],
    ['Berry Nerds Gummy Clusters', ''],
    ['Twisties', ''],
    ['Pringles Original', ''],
    ['Pringles Sour Cream & Onion', ''],
    ['Maltesers Duos White & Milk Choc', 'Other confection'],
    ['Parlour Lane Popcorn Sweet & Salty', 'Popcorn & Fairy Floss'],
    ['Parlour Lane Popcorn Caramel', ''],
    ['Parlour Lane Popcorn New York Cheese', ''],
    ['Parlour Lane Popcorn Spicy Nacho', ''],
    ['Fairy Floss', '']
  ];
begin
  if dept is null then raise notice 'Gold Class Bar not found: nothing changed'; return; end if;
  conf := (select id from check_areas where department_id = dept and active and parent_area_id is null and lower(name) = 'confection' limit 1);
  if conf is null then raise notice 'Confection not found: nothing changed'; return; end if;
  for i in 1 .. array_length(list, 1) loop
    pl := (select x.id from product_placements x join products p on p.id = x.product_id
           where x.check_area_id = conf and lower(p.name) = lower(list[i][1]) and not (x.id = any(done)) limit 1);
    if pl is null then continue; end if;
    k := k + 1;
    update product_placements set sort_order = k, heading = nullif(list[i][2], '') where id = pl;
    done := done || pl;
  end loop;
  for pl in select id from product_placements where check_area_id = conf and not (id = any(done)) order by sort_order, created_at loop
    k := k + 1;
    update product_placements set sort_order = k, heading = null where id = pl;
  end loop;
  raise notice 'Confection: % in wall order (% not in the list)', k, k - array_length(done, 1);
  raise notice '%', (select string_agg(case when x.heading is not null then '[' || x.heading || '] ' else '' end || p.name, ', ' order by x.sort_order)
    from product_placements x join products p on p.id = x.product_id where x.check_area_id = conf);
end $$;
