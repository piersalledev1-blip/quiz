alter table public.quizzes add column if not exists tags text[] not null default '{}'::text[];
alter table public.user_quizzes add column if not exists tags text[] not null default '{}'::text[];
alter table public.quizzes drop constraint if exists quizzes_tags_check;
alter table public.quizzes add constraint quizzes_tags_check check (cardinality(tags) <= 10 and array_position(tags, null) is null);
alter table public.user_quizzes drop constraint if exists user_quizzes_tags_check;
alter table public.user_quizzes add constraint user_quizzes_tags_check check (cardinality(tags) <= 10 and array_position(tags, null) is null);
