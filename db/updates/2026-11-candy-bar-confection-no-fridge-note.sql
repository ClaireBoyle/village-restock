-- Candy Bar confection stand: the drinks there (the water, and any drink on Side A / Side B) don't show the FOH drinks
-- fridge note ("Check the FOH drinks fridge and enter how many are needed…"). That note is the product's own, for
-- the FOH drinks fridge, where it stays. Safe to run more than once. Only touches the Candy Bar's Confection stand.
-- An empty note on the stand's row means "no note here" (a blank one would fall back to the product's).
do $$
declare
  dept uuid := (select id from departments where lower(name) = 'candy bar');
  stand uuid; n int;
begin
  if dept is null then raise notice 'Candy Bar not found: nothing changed'; return; end if;
  stand := (select id from check_areas where department_id = dept and parent_area_id is null and lower(name) = 'confection stand' limit 1);
  if stand is null then raise notice 'Confection stand not found: nothing changed'; return; end if;
  update product_placements x set instructions = ''
    from products p
    where p.id = x.product_id and (x.check_area_id = stand or x.check_area_id in (select id from check_areas where parent_area_id = stand))
      and nullif(trim(x.instructions), '') is null and p.instructions ilike '%FOH drinks fridge%';
  get diagnostics n = row_count;
  raise notice 'Confection stand: FOH drinks fridge note hidden on % row(s): %', n, coalesce((select string_agg(distinct p.name, ', ')
    from product_placements x join products p on p.id = x.product_id
    where (x.check_area_id = stand or x.check_area_id in (select id from check_areas where parent_area_id = stand)) and x.instructions = ''), 'none');
end $$;
