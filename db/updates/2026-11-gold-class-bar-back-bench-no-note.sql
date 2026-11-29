-- Gold Class Bar → Back bench: no "From the sink: liqueurs & vermouth, …" note at the top (the bench is already in
-- walking order, with its headings). Safe to run more than once. Only that wording is removed.
do $$
declare n int;
begin
  update check_areas set guide_text = ''
    where lower(name) = 'back bench' and guide_text like 'From the sink%'
      and department_id = (select id from departments where lower(name) = 'gold class bar');
  get diagnostics n = row_count;
  raise notice 'Back bench: note removed (% area)', n;
end $$;
