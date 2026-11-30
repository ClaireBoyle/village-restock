-- Gold Class Kitchen → Zucchini Wedges: counted and collected in bags (they're portioned afterwards, in morning prep
-- via "Needs portioning"), not portions. + Add, the stock row and the collection list then say "1 bag", "2 bags".
-- Only the unit changes: amounts already entered keep their number. Safe to run more than once.
update products p set unit_singular = 'bag', unit_plural = 'bags'
  from departments d
  where d.id = p.department_id and d.name = 'Gold Class Kitchen'
    and lower(p.name) = 'zucchini wedges'
    and (p.unit_singular, p.unit_plural) is distinct from ('bag', 'bags');
-- A unit set on its Freezer 2 row (if any) would override the product's: clear it so the bags show there too.
update product_placements x set unit_singular = null, unit_plural = null
  from products p, departments d
  where p.id = x.product_id and d.id = p.department_id and d.name = 'Gold Class Kitchen'
    and lower(p.name) = 'zucchini wedges' and (x.unit_singular is not null or x.unit_plural is not null);
