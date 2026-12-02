-- Retrofit: this migration was applied to project pmltlbgaazgfkhgxsaxu directly
-- (version 20261130115016_ai_chat_live_progress_jobs) before the SQL was committed.
-- Reconstructed from the live schema on 2026-12-02 so local history matches
-- production. Safe to re-run; every statement is idempotent.

-- Short-lived "assistant is working on X" markers so a second device can show
-- live progress while a long AI chat request is still streaming.
create table if not exists public.ai_chat_jobs (
  job_id     text        not null,
  user_id    uuid        not null references auth.users (id) on delete cascade,
  stage      text        not null default 'Starting assistant',
  provider   text        not null default '',
  updated_at timestamptz not null default now(),
  constraint ai_chat_jobs_pkey primary key (job_id)
);

create index if not exists ai_chat_jobs_user_updated_idx
  on public.ai_chat_jobs (user_id, updated_at desc);

-- Reached only through the `account`/`quiz` Edge Functions via the service role.
-- Browser roles get no direct access and no policies exist, so RLS denies them.
alter table public.ai_chat_jobs enable row level security;

revoke all on public.ai_chat_jobs from anon, authenticated;
grant all on public.ai_chat_jobs to service_role;
