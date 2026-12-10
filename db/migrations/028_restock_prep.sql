-- Gold Class Kitchen restock: the Prep step ("Tap anything that needs prep tomorrow") and "+ Add prep" on Finish.
-- Safe to run more than once. Until it runs, the app still works: the Prep step groups tasks as on the morning
-- handover (Vegetables, Proteins, Sauces, Other).
--
-- * prep_tasks.restock_group: the section on the restock's prep checklist (e.g. "Salad bar"). Blank = not on it.
-- * prep_tasks.restock_name: the short label there (e.g. "Cut carrot"). Blank = the task name. The Finish summary
--   and the morning handover always use the full task name (e.g. "Cut carrots for Harvest Hommus").
-- * prep_tasks.restock_sort: the order on that checklist (sections in the order of their first task).
-- Flags still go on the restock's morning handover (prep_handovers), the same list the freezer checks fill.
alter table prep_tasks add column if not exists restock_group text;
alter table prep_tasks add column if not exists restock_name text;
alter table prep_tasks add column if not exists restock_sort int;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'prep_tasks_restock_text') then
    alter table prep_tasks add constraint prep_tasks_restock_text check ((restock_group is null or length(restock_group) <= 60) and (restock_name is null or length(restock_name) <= 80));
  end if;
end $$;
