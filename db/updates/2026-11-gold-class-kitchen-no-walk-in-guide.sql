-- Gold Class Kitchen: no instruction line at the top of the upstairs Walk in fridge ("The upstairs walk-in fridge. Add
-- only what needs topping up; prep tubs and sauces go to the morning team.") or under its spare sauces shelf ("Bottom
-- sauce shelf: unportioned sauces and sauce ingredients. …"). Also Defrost and Freezer 1, as in
-- 2026-11-gold-class-kitchen-no-defrost-freezer1-guide.sql. Only those areas' instructions change; nothing entered in
-- a restock is touched. Safe to run more than once, and mid-restock.
update check_areas a set guide_text = ''
  from departments d
  where d.id = a.department_id and d.name = 'Gold Class Kitchen'
    and (lower(a.name) in ('defrost', 'freezer 1', 'walk in fridge')
      or (a.name ilike 'Walk in fridge · %' and a.guide_text ilike 'Bottom sauce shelf: unportioned sauces%'))
    and coalesce(a.guide_text, '') <> '';
