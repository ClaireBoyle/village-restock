-- Candy Bar confection stand: grouped by product family, the groups in walking order from the water stand, and the
-- same groups on both sides (Side B is the same list, shorter). Safe to run more than once. Only reorders and renames
-- headings on Side A and Side B; nothing is added or removed.
--
--   Pods & Maltesers · M&M's · Skittles · Reese's & lollies · Bars, Kit Kat & Nerds ·
--   Popcorn & fairy floss · Chips & side panel (Side B has the first four).
do $$
declare
  dept uuid := (select id from departments where lower(name) = 'candy bar');
  stand uuid; side uuid; i int; s int; pl uuid; k int; done uuid[];
  -- product, heading ('' = none). Both sides use this one list (a product a side doesn't have is skipped).
  a text[][] := array[
    ['Snickers Pods', 'Pods & Maltesers'], ['Mars Pods', ''], ['Maltesers', ''], ['Maltesers Duos White & Milk Choc', ''], ['Maltesers Duos Strawberry', ''],
    ['Milk M&Ms', 'M&M''s'], ['Peanut M&Ms', ''], ['Crispy M&Ms', ''],
    ['Skittles', 'Skittles'], ['Sour Skittles', ''], ['Skittles Giants Filled', ''], ['Skittles Jellies Pandas', ''], ['Skittles Jellies Kittens', ''],
    ['Reese''s Minis', 'Reese''s & lollies'], ['Reese''s Pieces', ''], ['Sour Patch Kids', ''], ['Allen''s Snakes', ''], ['Allen''s Party Mix', ''],
    ['Cookie Time Strawberries & Cream', ''],
    ['Kit kat', 'Bars, Kit Kat & Nerds'], ['Nerds Gummy Clusters', ''], ['Berry Nerds Gummy Clusters', ''], ['Snickers Bar', ''], ['Mars Bar', ''],
    ['Parlour Lane Popcorn Sweet & Salty', 'Popcorn & fairy floss'], ['Parlour Lane Popcorn Caramel', ''], ['Parlour Lane Popcorn New York Cheese', ''],
    ['Parlour Lane Popcorn Spicy Nacho', ''], ['Fairy Floss', ''],
    ['Twisties', 'Chips & side panel'], ['Pringles Original', ''], ['Pringles Sour Cream & Onion', ''], ['Thins Light & Tangy', ''], ['Thins Original', '']
  ];
  head text;
begin
  if dept is null then raise notice 'Candy Bar not found: nothing changed'; return; end if;
  stand := (select id from check_areas where department_id = dept and parent_area_id is null and lower(name) = 'confection stand' limit 1);
  if stand is null then raise notice 'Confection stand not found: nothing changed'; return; end if;
  for side in select id from check_areas where parent_area_id = stand and section_mode = 'side' order by sort_order loop
    k := 0; done := '{}'; head := null;
    for i in 1 .. array_length(a, 1) loop
      if a[i][2] <> '' then head := a[i][2]; end if;
      pl := (select x.id from product_placements x join products p on p.id = x.product_id
             where x.check_area_id = side and lower(p.name) = lower(a[i][1]) and not (x.id = any(done)) limit 1);
      if pl is null then continue; end if;
      k := k + 1;
      -- The group's heading goes on the first product this side has in it (so Side B, without Cookie Time or the
      -- bars, still gets every heading it needs).
      update product_placements set sort_order = k, heading = head where id = pl;
      head := null; done := done || pl;
    end loop;
    for pl in select id from product_placements where check_area_id = side and not (id = any(done)) order by sort_order, created_at loop
      k := k + 1; update product_placements set sort_order = k, heading = null where id = pl;
    end loop;
    raise notice '%: %', (select name from check_areas where id = side), (select string_agg(case when x.heading is not null then '[' || x.heading || '] ' else '' end || p.name, ', ' order by x.sort_order)
      from product_placements x join products p on p.id = x.product_id where x.check_area_id = side);
  end loop;
end $$;
