-- 027: "One of each" areas (e.g. Gold Class Bar → Back shelves, one bottle per spot): each product is a tap chip,
-- tap = needs 1, tap again = not needed. Set per area in Admin → Departments & areas. Safe to run more than once.
alter table check_areas add column if not exists one_each boolean not null default false;
