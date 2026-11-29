create unique index if not exists profiles_display_name_ci_unique
on public.profiles (lower(btrim(display_name)))
where display_name is not null and btrim(display_name) <> '';
