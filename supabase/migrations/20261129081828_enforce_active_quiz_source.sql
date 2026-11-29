create or replace function public.assert_quiz_source_active()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  source_id uuid;
begin
  if tg_table_name = 'user_quizzes' then
    source_id := new.source_quiz_id;
  elsif tg_table_name = 'quiz_attempts' then
    select uq.source_quiz_id
      into source_id
      from public.user_quizzes uq
     where uq.id = new.user_quiz_id
       and uq.user_id = new.user_id;
  else
    raise exception using errcode = 'P0001', message = 'QUIZ_UNAVAILABLE';
  end if;

  if source_id is null then
    raise exception using errcode = 'P0001', message = 'QUIZ_UNAVAILABLE';
  end if;

  perform 1
    from public.quizzes q
   where q.id = source_id
     and q.deleted_at is null
   for share;

  if not found then
    raise exception using errcode = 'P0001', message = 'QUIZ_UNAVAILABLE';
  end if;

  return new;
end;
$$;

revoke all on function public.assert_quiz_source_active() from public, anon, authenticated;

drop trigger if exists user_quizzes_require_active_source on public.user_quizzes;
create trigger user_quizzes_require_active_source
before insert or update on public.user_quizzes
for each row execute function public.assert_quiz_source_active();

drop trigger if exists quiz_attempts_require_active_source on public.quiz_attempts;
create trigger quiz_attempts_require_active_source
before insert on public.quiz_attempts
for each row execute function public.assert_quiz_source_active();
