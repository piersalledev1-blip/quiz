-- Email-based authentication and race-safe quiz sharing.
alter table public.profiles alter column username drop not null;

create unique index if not exists user_quizzes_user_source_unique
  on public.user_quizzes(user_id, source_quiz_id)
  where source_quiz_id is not null;

create unique index if not exists profiles_username_unique_nonnull
  on public.profiles(username)
  where username is not null;
