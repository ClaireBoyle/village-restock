-- Gold Class Bar: Monin Caramel Sauce. The bottle at the milkshake station is a "Needs refill" task, refilled from
-- the Monin Caramel Sauce kept in the Coffee cupboard (the stock item), like the malt powder. Safe to run more than
-- once. Run AFTER db/migrations/026_area_reminders.sql. Only touches Gold Class Bar. Caramel Syrup is a different
-- product and isn't changed.
--
-- * Milkshake station: "Caramel sauce bottle", after the Malt powder container. Tap Needs refill (no amount).
-- * Coffee cupboard: once ticked, a reminder at the top ("Refill while you're here: Caramel sauce bottle"), ticked
--   off there. It isn't put on the downstairs collection list.
-- * Coffee cupboard: "Monin Caramel Sauce" (1.89 L bottles), after the Malt powder: a stock item, entered as usual
--   when it needs collecting from downstairs (same storeroom as the malt powder).
do $$
declare
  dept uuid := (select id from departments where lower(name) = 'gold class bar');
  shake uuid; coffee uuid; malt record; p uuid; pl uuid; at int;
begin
  if dept is null then raise notice 'Gold Class Bar not found: nothing changed'; return; end if;
  if not exists (select 1 from information_schema.columns where table_name = 'product_placements' and column_name = 'remind_area_id') then
    raise exception 'Run db/migrations/026_area_reminders.sql first';
  end if;
  shake := (select id from check_areas where department_id = dept and active and lower(name) = 'milkshake station' limit 1);
  coffee := (select id from check_areas where department_id = dept and active and lower(name) = 'coffee cupboard' limit 1);
  if shake is null or coffee is null then raise exception 'Milkshake station or Coffee cupboard not found'; end if;
  -- Kept like the malt powder (same storeroom and category).
  select q.default_location_id as loc, q.category_id as cat into malt from products q
    where q.department_id = dept and regexp_replace(lower(q.name), '[^a-z0-9]', '', 'g') in ('maltpowder', 'malt') order by (q.status = 'active') desc limit 1;

  -- 1. The refill task at the milkshake station.
  p := (select id from products where department_id = dept and regexp_replace(lower(name), '[^a-z0-9]', '', 'g') in ('caramelsaucebottle', 'caramelsaucecontainer')
        order by (status = 'active') desc, created_at limit 1);
  if p is null then
    insert into products (department_id, category_id, name, unit_singular, unit_plural, method, default_location_id, instructions, sort_order)
      values (dept, malt.cat, 'Caramel sauce bottle', 'bottle', 'bottles', 'routine', malt.loc, 'Refill it from the Monin Caramel Sauce in the coffee cupboard.',
              (select coalesce(max(sort_order), 0) + 1 from products where department_id = dept)) returning id into p;
  else
    update products set status = 'active', method = 'routine' where id = p;
  end if;
  pl := (select id from product_placements where product_id = p and check_area_id = shake limit 1);
  if pl is null then
    -- After the Malt powder container (or the Cadbury Flake container), the rows after it moving down one; else at the end.
    at := (select x.sort_order from product_placements x join products q on q.id = x.product_id
           where x.check_area_id = shake and q.status = 'active' and regexp_replace(lower(q.name), '[^a-z0-9]', '', 'g') in ('maltpowdercontainer', 'maltcontainer') limit 1);
    if at is null then at := (select x.sort_order from product_placements x join products q on q.id = x.product_id
           where x.check_area_id = shake and q.status = 'active' and lower(q.name) like '%flake%' order by x.sort_order desc limit 1); end if;
    if at is null then at := (select coalesce(max(sort_order), 0) from product_placements where check_area_id = shake); end if;
    update product_placements set sort_order = sort_order + 1 where check_area_id = shake and sort_order > at;
    insert into product_placements (product_id, check_area_id, sort_order) values (p, shake, at + 1) returning id into pl;
  end if;
  update product_placements set remind_area_id = coffee, pickup_area_id = null, pickup_suggest = false, par_level = null where id = pl;

  -- 2. The sauce itself: a Coffee cupboard stock item, after the malt powder.
  p := (select id from products where department_id = dept and regexp_replace(lower(name), '[^a-z0-9]', '', 'g') in ('monincaramelsauce', 'caramelsaucemonin')
        order by (status = 'active') desc, created_at limit 1);
  if p is null then
    insert into products (department_id, category_id, name, unit_singular, unit_plural, method, default_location_id, sort_order)
      values (dept, malt.cat, 'Monin Caramel Sauce', 'bottle', 'bottles', 'manual', malt.loc, (select coalesce(max(sort_order), 0) + 1 from products where department_id = dept)) returning id into p;
  else
    update products set status = 'active' where id = p;
  end if;
  if not exists (select 1 from product_placements where product_id = p and check_area_id = coffee) then
    at := (select x.sort_order from product_placements x join products q on q.id = x.product_id
           where x.check_area_id = coffee and regexp_replace(lower(q.name), '[^a-z0-9]', '', 'g') in ('maltpowder', 'malt') limit 1);
    if at is null then at := (select coalesce(max(sort_order), 0) from product_placements where check_area_id = coffee); end if;
    update product_placements set sort_order = sort_order + 1 where check_area_id = coffee and sort_order > at;
    insert into product_placements (product_id, check_area_id, sort_order) values (p, coffee, at + 1);
  end if;

  raise notice 'Milkshake station: %', (select string_agg(q.name || case when x.remind_area_id is not null then ' (needs refill)' else '' end, ', ' order by x.sort_order)
    from product_placements x join products q on q.id = x.product_id where x.check_area_id = shake and q.status = 'active');
  raise notice 'Coffee cupboard: %', (select string_agg(q.name, ', ' order by x.sort_order)
    from product_placements x join products q on q.id = x.product_id where x.check_area_id = coffee and q.status = 'active');
end $$;
