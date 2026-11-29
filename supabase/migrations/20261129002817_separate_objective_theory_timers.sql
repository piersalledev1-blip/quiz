alter table public.quizzes
  add column if not exists objective_time_limit_seconds integer not null default 1800,
  add column if not exists theory_time_limit_seconds integer not null default 0;
alter table public.user_quizzes
  add column if not exists objective_time_limit_seconds integer not null default 1800,
  add column if not exists theory_time_limit_seconds integer not null default 0,
  add column if not exists remaining_objective_seconds integer not null default 0,
  add column if not exists remaining_theory_seconds integer not null default 0,
  add column if not exists current_section text not null default 'objective';
alter table public.quizzes
  drop constraint if exists quizzes_objective_time_limit_seconds_check,
  add constraint quizzes_objective_time_limit_seconds_check check (objective_time_limit_seconds >= 0 and objective_time_limit_seconds <= 86400),
  drop constraint if exists quizzes_theory_time_limit_seconds_check,
  add constraint quizzes_theory_time_limit_seconds_check check (theory_time_limit_seconds >= 0 and theory_time_limit_seconds <= 86400);
alter table public.user_quizzes
  drop constraint if exists user_quizzes_objective_time_limit_seconds_check,
  add constraint user_quizzes_objective_time_limit_seconds_check check (objective_time_limit_seconds >= 0 and objective_time_limit_seconds <= 86400),
  drop constraint if exists user_quizzes_theory_time_limit_seconds_check,
  add constraint user_quizzes_theory_time_limit_seconds_check check (theory_time_limit_seconds >= 0 and theory_time_limit_seconds <= 86400),
  drop constraint if exists user_quizzes_remaining_objective_seconds_check,
  add constraint user_quizzes_remaining_objective_seconds_check check (remaining_objective_seconds >= 0 and remaining_objective_seconds <= objective_time_limit_seconds),
  drop constraint if exists user_quizzes_remaining_theory_seconds_check,
  add constraint user_quizzes_remaining_theory_seconds_check check (remaining_theory_seconds >= 0 and remaining_theory_seconds <= theory_time_limit_seconds),
  drop constraint if exists user_quizzes_current_section_check,
  add constraint user_quizzes_current_section_check check (current_section in ('objective','theory'));
update public.quizzes q
set objective_time_limit_seconds = case
      when exists (select 1 from jsonb_array_elements(q.questions) item where item->>'type' <> 'theory')
      then case when exists (select 1 from jsonb_array_elements(q.questions) item where item->>'type' = 'theory')
                then greatest(1, floor(q.time_limit_seconds / 2.0)::integer)
                else q.time_limit_seconds end
      else 0 end,
    theory_time_limit_seconds = case
      when exists (select 1 from jsonb_array_elements(q.questions) item where item->>'type' = 'theory')
      then case when exists (select 1 from jsonb_array_elements(q.questions) item where item->>'type' <> 'theory')
                then q.time_limit_seconds - greatest(1, floor(q.time_limit_seconds / 2.0)::integer)
                else q.time_limit_seconds end
      else 0 end;
update public.user_quizzes uq
set objective_time_limit_seconds = coalesce(src.objective_time_limit_seconds,
      case when exists (select 1 from jsonb_array_elements(uq.questions) item where item->>'type' <> 'theory')
           then case when exists (select 1 from jsonb_array_elements(uq.questions) item where item->>'type' = 'theory')
                     then greatest(1, floor(uq.time_limit_seconds / 2.0)::integer)
                     else uq.time_limit_seconds end else 0 end),
    theory_time_limit_seconds = coalesce(src.theory_time_limit_seconds,
      case when exists (select 1 from jsonb_array_elements(uq.questions) item where item->>'type' = 'theory')
           then case when exists (select 1 from jsonb_array_elements(uq.questions) item where item->>'type' <> 'theory')
                     then uq.time_limit_seconds - greatest(1, floor(uq.time_limit_seconds / 2.0)::integer)
                     else uq.time_limit_seconds end else 0 end)
from public.quizzes src
where uq.source_quiz_id = src.id;
update public.user_quizzes uq
set remaining_objective_seconds = case
      when uq.objective_time_limit_seconds = 0 then 0
      when uq.theory_time_limit_seconds = 0 then least(uq.remaining_seconds, uq.objective_time_limit_seconds)
      else least(uq.objective_time_limit_seconds, floor(uq.remaining_seconds * uq.objective_time_limit_seconds::numeric / nullif(uq.time_limit_seconds,0))::integer) end,
    remaining_theory_seconds = case
      when uq.theory_time_limit_seconds = 0 then 0
      when uq.objective_time_limit_seconds = 0 then least(uq.remaining_seconds, uq.theory_time_limit_seconds)
      else least(uq.theory_time_limit_seconds, uq.remaining_seconds - floor(uq.remaining_seconds * uq.objective_time_limit_seconds::numeric / nullif(uq.time_limit_seconds,0))::integer) end,
    current_section = case
      when uq.objective_time_limit_seconds > 0 and uq.current_question < (
        select count(*) from jsonb_array_elements(uq.questions) item where item->>'type' <> 'theory'
      ) then 'objective'
      else 'theory' end;
update public.user_quizzes
set remaining_objective_seconds = objective_time_limit_seconds
where status = 'not_started' and objective_time_limit_seconds > 0;
update public.user_quizzes
set remaining_theory_seconds = theory_time_limit_seconds
where status = 'not_started' and theory_time_limit_seconds > 0;
