-- Gold Class Kitchen: parmigiano butter is collected from the downstairs walk-in fridge, not the freezer.
-- Moves the product (and any of its places that named the freezer) to "Walk in fridge(Downstairs)". Only changes where
-- it's collected from: no amounts, and a restock in progress keeps its numbers. Safe to run more than once.
do $$
declare
  dept uuid := (select id from departments where lower(name) = 'gold class kitchen');
  fridge uuid := (select id from storage_locations where name ilike 'walk%in%fridge%downstairs%' order by sort_order limit 1);
  n int;
begin
  if dept is null then raise notice 'Gold Class Kitchen not found: nothing changed'; return; end if;
  if fridge is null then raise notice 'No "Walk in fridge(Downstairs)" storeroom found: nothing changed'; return; end if;
  update products set default_location_id = fridge
    where department_id = dept and name ~* 'parm[a-z]*\s*butter' and default_location_id is distinct from fridge;
  get diagnostics n = row_count;
  update product_placements x set location_id = fridge
    from products p
    where p.id = x.product_id and p.department_id = dept and p.name ~* 'parm[a-z]*\s*butter'
      and x.location_id is not null and x.location_id <> fridge;
  raise notice 'Parmigiano butter: % (product updated: %)',
    coalesce((select string_agg(p.name || ' → ' || coalesce(l.name, '?'), ', ') from products p left join storage_locations l on l.id = p.default_location_id
              where p.department_id = dept and p.name ~* 'parm[a-z]*\s*butter'), 'not found'), n;
end $$;
