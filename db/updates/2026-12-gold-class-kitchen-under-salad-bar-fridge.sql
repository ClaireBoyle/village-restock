-- Gold Class Kitchen → Defrost: "Under-salad-bar bench fridge" is called "Under salad bar fridge" (the heading over
-- Pulled Beef (Bao) and Beef Patties). Safe to run more than once.
update product_placements x set heading = 'Under salad bar fridge'
  from check_areas a, departments d
  where a.id = x.check_area_id and d.id = a.department_id and lower(d.name) = 'gold class kitchen' and a.name = 'Defrost'
    and lower(x.heading) in ('under-salad-bar bench fridge', 'under salad bar bench fridge');
