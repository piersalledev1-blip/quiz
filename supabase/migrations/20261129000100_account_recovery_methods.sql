alter table public.profiles
  add column if not exists contact_email_verified boolean not null default false,
  add column if not exists pending_contact_email text;

create table if not exists public.account_recovery_questions (
  user_id uuid primary key references auth.users(id) on delete cascade,
  question_one text not null,
  answer_one_salt text not null,
  answer_one_hash text not null,
  question_two text not null,
  answer_two_salt text not null,
  answer_two_hash text not null,
  failed_attempts integer not null default 0 check (failed_attempts >= 0),
  locked_until timestamptz,
  reset_token_hash text,
  reset_token_expires timestamptz,
  updated_at timestamptz not null default now()
);

alter table public.account_recovery_questions enable row level security;
revoke all on public.account_recovery_questions from anon, authenticated;
grant all on public.account_recovery_questions to service_role;
