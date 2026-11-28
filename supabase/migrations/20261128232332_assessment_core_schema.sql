-- Assessment Studio: core account, quiz, progress and attempt storage.
create extension if not exists pgcrypto;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null unique,
  display_name text,
  created_at timestamptz not null default now(),
  constraint profiles_username_format check (username = lower(username) and username ~ '^[a-z0-9][a-z0-9._-]{2,23}$')
);
alter table public.profiles enable row level security;
create policy "Profiles are readable by their owner" on public.profiles
  for select to authenticated using ((select auth.uid()) = id);
create policy "Profiles are editable by their owner" on public.profiles
  for update to authenticated using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);
grant select, update on public.profiles to authenticated;
revoke all on public.profiles from anon;

create table public.quizzes (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(trim(title)) between 1 and 140),
  course text,
  questions jsonb not null,
  question_count integer generated always as (jsonb_array_length(questions)) stored,
  time_limit_seconds integer not null check (time_limit_seconds between 60 and 86400),
  share_code text unique,
  sharing_enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint quizzes_questions_array check (jsonb_typeof(questions) = 'array' and jsonb_array_length(questions) between 1 and 500),
  constraint quizzes_share_code_format check (share_code is null or share_code ~ '^[A-HJ-NP-Z2-9]{6,8}$')
);
create index quizzes_owner_created_idx on public.quizzes(owner_id, created_at desc);
alter table public.quizzes enable row level security;
create policy "Owners can view their source quizzes" on public.quizzes
  for select to authenticated using ((select auth.uid()) = owner_id);
create policy "Owners can create source quizzes" on public.quizzes
  for insert to authenticated with check ((select auth.uid()) = owner_id);
create policy "Owners can update their source quizzes" on public.quizzes
  for update to authenticated using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);
create policy "Owners can delete their source quizzes" on public.quizzes
  for delete to authenticated using ((select auth.uid()) = owner_id);
grant select, insert, update, delete on public.quizzes to authenticated;
revoke all on public.quizzes from anon;

create table public.user_quizzes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  source_quiz_id uuid references public.quizzes(id) on delete set null,
  title text not null check (char_length(trim(title)) between 1 and 140),
  course text,
  questions jsonb not null,
  time_limit_seconds integer not null check (time_limit_seconds between 60 and 86400),
  status text not null default 'not_started' check (status in ('not_started','in_progress','completed')),
  answers jsonb not null default '{}'::jsonb,
  current_question integer not null default 0 check (current_question >= 0),
  remaining_seconds integer not null check (remaining_seconds between 0 and 86400),
  score integer,
  graded_count integer,
  percentage numeric(5,2),
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint user_quizzes_questions_array check (jsonb_typeof(questions) = 'array' and jsonb_array_length(questions) between 1 and 500),
  constraint user_quizzes_score_valid check (
    (score is null and graded_count is null and percentage is null)
    or (score >= 0 and graded_count >= score and graded_count > 0 and percentage between 0 and 100)
  ),
  constraint user_quizzes_remaining_within_limit check (remaining_seconds <= time_limit_seconds)
);
create index user_quizzes_user_created_idx on public.user_quizzes(user_id, created_at desc);
create index user_quizzes_source_idx on public.user_quizzes(source_quiz_id);
alter table public.user_quizzes enable row level security;
create policy "Users can view their own quiz copies" on public.user_quizzes
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "Users can create their own quiz copies" on public.user_quizzes
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "Users can update their own quiz copies" on public.user_quizzes
  for update to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy "Users can delete their own quiz copies" on public.user_quizzes
  for delete to authenticated using ((select auth.uid()) = user_id);
grant select, insert, update, delete on public.user_quizzes to authenticated;
revoke all on public.user_quizzes from anon;

create table public.quiz_attempts (
  id uuid primary key default gen_random_uuid(),
  user_quiz_id uuid not null references public.user_quizzes(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  attempt_number integer not null check (attempt_number > 0),
  questions_snapshot jsonb not null,
  answers jsonb not null default '{}'::jsonb,
  score integer,
  graded_count integer,
  percentage numeric(5,2),
  duration_seconds integer not null default 0 check (duration_seconds >= 0),
  started_at timestamptz,
  completed_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (user_quiz_id, attempt_number),
  constraint quiz_attempts_questions_array check (jsonb_typeof(questions_snapshot) = 'array' and jsonb_array_length(questions_snapshot) between 1 and 500),
  constraint quiz_attempts_score_valid check (
    (score is null and graded_count is null and percentage is null)
    or (score >= 0 and graded_count >= score and graded_count > 0 and percentage between 0 and 100)
  )
);
create index quiz_attempts_user_created_idx on public.quiz_attempts(user_id, created_at desc);
create index quiz_attempts_quiz_idx on public.quiz_attempts(user_quiz_id, attempt_number desc);
alter table public.quiz_attempts enable row level security;
create policy "Users can view their own attempts" on public.quiz_attempts
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "Users can create their own attempts" on public.quiz_attempts
  for insert to authenticated with check (
    (select auth.uid()) = user_id and exists (
      select 1 from public.user_quizzes uq
      where uq.id = user_quiz_id and uq.user_id = (select auth.uid())
    )
  );
create policy "Users can delete their own attempts" on public.quiz_attempts
  for delete to authenticated using ((select auth.uid()) = user_id);
grant select, insert, delete on public.quiz_attempts to authenticated;
revoke all on public.quiz_attempts from anon;

create or replace function public.touch_updated_at()
returns trigger language plpgsql set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;
revoke all on function public.touch_updated_at() from public, anon, authenticated;
create trigger quizzes_touch_updated_at before update on public.quizzes
  for each row execute function public.touch_updated_at();
create trigger user_quizzes_touch_updated_at before update on public.user_quizzes
  for each row execute function public.touch_updated_at();
