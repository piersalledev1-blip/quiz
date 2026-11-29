alter table public.quizzes
  add column if not exists deleted_at timestamptz;

create index if not exists quizzes_active_share_code_idx
  on public.quizzes (share_code)
  where deleted_at is null and sharing_enabled = true and share_code is not null;

comment on column public.quizzes.deleted_at is
  'When set, the shared quiz is unavailable and its share code must not be accepted. The row is retained so existing attempt history can be preserved.';
