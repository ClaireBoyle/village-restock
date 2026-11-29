-- Candy Bar confection stand, as it's laid out (from the photos), left to right as you face each side.
-- Safe to run more than once. Only touches the Candy Bar's Confection stand Side A and Side B.
--
-- Side A (the Maltesers wall, the water stand at its right end):
--   Pringles tower (left end)   Pringles Original, Pringles Sour Cream & Onion, Thins Light & Tangy, Thins Original
--   Hang bags                   Maltesers, Pods, M&M's, Skittles, Reese's, Allen's, Sour Patch, Giants, Cookie Time,
--                               Jellies, Maltesers Duos (left to right, top to bottom)
--   Bottom shelf                Fairy Floss, Snickers / Mars bars, Nerds, Twisties, Kit Kat, Parlour Lane popcorn
-- Side B (the M&M's wall): hang bags only, 14 products. Everything else is taken off Side B (it isn't on that side);
--   the product itself stays (on Side A). A product taken off keeps its past entries in Admin → Restocks.
-- Matched by product name (ignoring case). Anything not in a list keeps its order at the end of that side.
do $$
declare
  dept uuid := (select id from departments where lower(name) = 'candy bar');
  stand uuid; sa uuid; sb uuid; i int; pl uuid; k int; done uuid[]; gone int;
  -- Side A: product, heading ('' = none)
  a text[][] := array[
    ['Pringles Original', 'Pringles tower (left end)'],
    ['Pringles Sour Cream & Onion', ''],
    ['Thins Light & Tangy', ''],
    ['Thins Original', ''],
    ['Maltesers', 'Hang bags'],
    ['Snickers Pods', ''],
    ['Mars Pods', ''],
    ['Milk M&Ms', ''],
    ['Peanut M&Ms', ''],
    ['Crispy M&Ms', ''],
    ['Skittles', ''],
    ['Reese''s Minis', ''],
    ['Allen''s Snakes', ''],
    ['Sour Skittles', ''],
    ['Sour Patch Kids', ''],
    ['Reese''s Pieces', ''],
    ['Allen''s Party Mix', ''],
    ['Skittles Giants Filled', ''],
    ['Cookie Time Strawberries & Cream', ''],
    ['Skittles Jellies Kittens', ''],
    ['Skittles Jellies Pandas', ''],
    ['Maltesers Duos Strawberry', ''],
    ['Maltesers Duos White & Milk Choc', ''],
    ['Fairy Floss', 'Bottom shelf'],
    ['Snickers Bar', ''],
    ['Mars Bar', ''],
    ['Nerds Gummy Clusters', ''],
    ['Berry Nerds Gummy Clusters', ''],
    ['Twisties', ''],
    ['Kit kat', ''],
    ['Parlour Lane Popcorn Sweet & Salty', ''],
    ['Parlour Lane Popcorn Caramel', ''],
    ['Parlour Lane Popcorn New York Cheese', ''],
    ['Parlour Lane Popcorn Spicy Nacho', '']
  ];
  -- Side B: what's on that side, left to right.
  b text[][] := array[
    ['Maltesers', 'Hang bags'],
    ['Milk M&Ms', ''],
    ['Peanut M&Ms', ''],
    ['Snickers Pods', ''],
    ['Mars Pods', ''],
    ['Crispy M&Ms', ''],
    ['Skittles', ''],
    ['Reese''s Minis', ''],
    ['Allen''s Snakes', ''],
    ['Maltesers Duos Strawberry', ''],
    ['Sour Skittles', ''],
    ['Sour Patch Kids', ''],
    ['Reese''s Pieces', ''],
    ['Allen''s Party Mix', '']
  ];
begin
  if dept is null then raise notice 'Candy Bar not found: nothing changed'; return; end if;
  stand := (select id from check_areas where department_id = dept and parent_area_id is null and lower(name) = 'confection stand' limit 1);
  sa := (select id from check_areas where parent_area_id = stand and lower(name) = lower('Confection stand · Side A') limit 1);
  sb := (select id from check_areas where parent_area_id = stand and lower(name) = lower('Confection stand · Side B') limit 1);
  if stand is null or sa is null or sb is null then raise notice 'Confection stand sides not found: nothing changed'; return; end if;

  -- Side A in order.
  k := 0; done := '{}';
  for i in 1 .. array_length(a, 1) loop
    pl := (select x.id from product_placements x join products p on p.id = x.product_id
           where x.check_area_id = sa and lower(p.name) = lower(a[i][1]) and not (x.id = any(done)) limit 1);
    if pl is null then continue; end if;
    k := k + 1; update product_placements set sort_order = k, heading = nullif(a[i][2], '') where id = pl; done := done || pl;
  end loop;
  for pl in select id from product_placements where check_area_id = sa and not (id = any(done)) order by sort_order, created_at loop
    k := k + 1; update product_placements set sort_order = k, heading = null where id = pl;
  end loop;

  -- Side B: only what's on that side, in order (added from Side A's product if missing).
  k := 0; done := '{}';
  for i in 1 .. array_length(b, 1) loop
    pl := (select x.id from product_placements x join products p on p.id = x.product_id
           where x.check_area_id = sb and lower(p.name) = lower(b[i][1]) limit 1);
    if pl is null then
      insert into product_placements (product_id, check_area_id, sort_order)
        select x.product_id, sb, 0 from product_placements x join products p on p.id = x.product_id
        where x.check_area_id = sa and lower(p.name) = lower(b[i][1]) limit 1
        returning id into pl;
    end if;
    if pl is null then continue; end if;
    k := k + 1; update product_placements set sort_order = k, heading = nullif(b[i][2], '') where id = pl; done := done || pl;
  end loop;
  delete from product_placements where check_area_id = sb and not (id = any(done));
  get diagnostics gone = row_count;

  raise notice 'Side A: %', (select string_agg(case when x.heading is not null then '[' || x.heading || '] ' else '' end || p.name, ', ' order by x.sort_order)
    from product_placements x join products p on p.id = x.product_id where x.check_area_id = sa);
  raise notice 'Side B (% taken off): %', gone, (select string_agg(case when x.heading is not null then '[' || x.heading || '] ' else '' end || p.name, ', ' order by x.sort_order)
    from product_placements x join products p on p.id = x.product_id where x.check_area_id = sb);
end $$;
