-- Gold Class Kitchen → Freezer 2 → Check remaining spare stock: no "i" note under Chicken Tenders ("Tender box"),
-- Lasagna Croquettes ("Lasagna bites"), Beef Dumplings ("Boxed dumplings"), Fish ("Battered fish, spare stock") or
-- Zucchini Wedges ("Portioned"). '' means no note (it doesn't fall back to the product's own note). Only those five
-- rows in that section change; nothing entered in a restock is touched. Safe to run more than once.
update product_placements x set instructions = ''
  from products p, check_areas a, departments d
  where p.id = x.product_id and a.id = x.check_area_id and d.id = a.department_id
    and d.name = 'Gold Class Kitchen' and lower(a.name) = lower('Freezer 2 · Check remaining spare stock')
    and regexp_replace(lower(p.name), '[^a-z]', '', 'g') in ('chickentenders', 'lasagnacroquettes', 'beefdumplings', 'fish', 'zucchiniwedges')
    and coalesce(x.instructions, '') <> '';
