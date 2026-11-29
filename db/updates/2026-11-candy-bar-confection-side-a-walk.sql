-- Candy Bar confection stand Side A, walked from the water stand: hang bags, then the bottom shelf, then the side
-- panel (the Pringles tower) last. Safe to run more than once. Only touches Side A. Side B is unchanged.
do $$
declare
  dept uuid := (select id from departments where lower(name) = 'candy bar');
  stand uuid; sa uuid; i int; pl uuid; k int := 0; done uuid[] := '{}';
  a text[][] := array[
    ['Snickers Pods', 'Hang bags (from the water stand)'], ['Mars Pods', ''], ['Maltesers', ''], ['Milk M&Ms', ''], ['Peanut M&Ms', ''],
    ['Crispy M&Ms', ''], ['Maltesers Duos White & Milk Choc', ''], ['Maltesers Duos Strawberry', ''], ['Skittles Jellies Pandas', ''],
    ['Skittles Jellies Kittens', ''], ['Skittles Giants Filled', ''], ['Cookie Time Strawberries & Cream', ''], ['Sour Skittles', ''],
    ['Sour Patch Kids', ''], ['Reese''s Pieces', ''], ['Allen''s Party Mix', ''], ['Skittles', ''], ['Reese''s Minis', ''], ['Allen''s Snakes', ''],
    ['Parlour Lane Popcorn Sweet & Salty', 'Bottom shelf (from the water stand)'], ['Parlour Lane Popcorn Caramel', ''],
    ['Parlour Lane Popcorn New York Cheese', ''], ['Parlour Lane Popcorn Spicy Nacho', ''], ['Twisties', ''], ['Kit kat', ''],
    ['Nerds Gummy Clusters', ''], ['Berry Nerds Gummy Clusters', ''], ['Snickers Bar', ''], ['Mars Bar', ''], ['Fairy Floss', ''],
    ['Pringles Original', 'Side panel'], ['Pringles Sour Cream & Onion', ''], ['Thins Light & Tangy', ''], ['Thins Original', '']
  ];
begin
  if dept is null then raise notice 'Candy Bar not found: nothing changed'; return; end if;
  stand := (select id from check_areas where department_id = dept and parent_area_id is null and lower(name) = 'confection stand' limit 1);
  sa := (select id from check_areas where parent_area_id = stand and lower(name) = lower('Confection stand · Side A') limit 1);
  if sa is null then raise notice 'Side A not found: nothing changed'; return; end if;
  for i in 1 .. array_length(a, 1) loop
    pl := (select x.id from product_placements x join products p on p.id = x.product_id
           where x.check_area_id = sa and lower(p.name) = lower(a[i][1]) and not (x.id = any(done)) limit 1);
    if pl is null then continue; end if;
    k := k + 1; update product_placements set sort_order = k, heading = nullif(a[i][2], '') where id = pl; done := done || pl;
  end loop;
  for pl in select id from product_placements where check_area_id = sa and not (id = any(done)) order by sort_order, created_at loop
    k := k + 1; update product_placements set sort_order = k, heading = null where id = pl;
  end loop;
  raise notice 'Side A: %', (select string_agg(case when x.heading is not null then '[' || x.heading || '] ' else '' end || p.name, ', ' order by x.sort_order)
    from product_placements x join products p on p.id = x.product_id where x.check_area_id = sa);
end $$;
