-- Gold Class Bar → Confection: Thins Original and Thins Light & Tangy, under the chips (straight after the last
-- Pringles / Twisties). Safe to run more than once. Only touches Gold Class Bar.
-- Each is a Gold Class Bar product like the bar's Twisties (same category, storeroom and unit: packets, staff enter
-- what's needed), with the Candy Bar's photo of the same Thins. If the bar already has one, that one is used.
do $$
declare
  bar uuid := (select id from departments where lower(name) = 'gold class bar');
  conf uuid; chips record; pid uuid; s int; i int; nm text;
  names text[] := array['Thins Original', 'Thins Light & Tangy'];
begin
  if bar is null then raise notice 'Gold Class Bar not found: nothing changed'; return; end if;
  conf := (select id from check_areas where department_id = bar and active and parent_area_id is null and lower(name) = 'confection' limit 1);
  if conf is null then raise notice 'Confection not found: nothing changed'; return; end if;
  -- The last chips row on Confection (Pringles, or Twisties), and the bar's chips product to copy from.
  select x.sort_order, q.category_id, q.default_location_id, q.unit_singular, q.unit_plural into chips
    from product_placements x join products q on q.id = x.product_id
    where x.check_area_id = conf and q.status = 'active' and (q.name ilike 'Pringles%' or q.name ilike 'Twisties%' or q.name ilike 'Thins%')
    order by x.sort_order desc limit 1;
  if chips is null then raise notice 'No chips on Confection: nothing changed'; return; end if;
  s := chips.sort_order;
  for i in 1 .. array_length(names, 1) loop
    nm := names[i];
    pid := (select id from products where department_id = bar and lower(name) = lower(nm) order by status = 'active' desc limit 1);
    if pid is null then
      insert into products (department_id, category_id, name, unit_singular, unit_plural, method, allow_decimal, instructions, default_location_id, photo_path, status, sort_order)
        values (bar, chips.category_id, nm, 'packet', 'packets', 'manual', false, '', chips.default_location_id,
          (select photo_path from products where department_id <> bar and lower(name) = lower(nm) and photo_path is not null limit 1),
          'active', coalesce((select max(sort_order) from products where department_id = bar), 0) + 1)
        returning id into pid;
    else
      update products set status = 'active' where id = pid;
    end if;
    if not exists (select 1 from product_placements where check_area_id = conf and product_id = pid) then
      update product_placements set sort_order = sort_order + 1 where check_area_id = conf and sort_order > s;
      insert into product_placements (product_id, check_area_id, sort_order) values (pid, conf, s + 1);
    end if;
    s := (select sort_order from product_placements where check_area_id = conf and product_id = pid);
  end loop;
  raise notice 'Confection: %', (select string_agg(case when x.heading is not null then '[' || x.heading || '] ' else '' end || q.name, ', ' order by x.sort_order)
    from product_placements x join products q on q.id = x.product_id where x.check_area_id = conf and q.status = 'active');
end $$;
