-- Retrofit: this migration was applied to project pmltlbgaazgfkhgxsaxu directly
-- (version 20261129054939_add_quiz_progress_revision) before the SQL was committed.
-- Reconstructed from the live schema on 2026-12-02 so local history matches
-- production. Safe to re-run; the statement is idempotent.

-- Optimistic-concurrency counter for cloud quiz progress. The frontend sends the
-- revision it last saw; a mismatch means another device wrote first.
alter table public.user_quizzes
  add column if not exists progress_revision bigint not null default 0;
