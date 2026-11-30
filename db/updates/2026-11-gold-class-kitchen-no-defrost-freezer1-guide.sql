-- Gold Class Kitchen: no instruction line at the top of Defrost ("Check what's ready, then enter only what needs
-- defrosting. Blank means not needed.") or Freezer 1 ("Check the overflow stock here and enter the total needed from
-- downstairs. What was pulled for defrost is suggested at the top."). Only those two areas' instructions change;
-- nothing entered in a restock is touched. Safe to run more than once, and mid-restock.
update check_areas a set guide_text = ''
  from departments d
  where d.id = a.department_id and d.name = 'Gold Class Kitchen'
    and lower(a.name) in ('defrost', 'freezer 1')
    and coalesce(a.guide_text, '') <> '';
