create or replace function public.record_recovery_failure(p_user_id uuid)
returns table(failed_attempts integer, locked_until timestamptz)
language sql
security definer
set search_path = ''
as $$
  update public.account_recovery_questions
  set failed_attempts = case
        when locked_until is not null and locked_until <= pg_catalog.now() then 1
        else failed_attempts + 1
      end,
      locked_until = case
        when (case
          when locked_until is not null and locked_until <= pg_catalog.now() then 1
          else failed_attempts + 1
        end) >= 5
        then pg_catalog.now() + interval '30 minutes'
        else null
      end,
      updated_at = pg_catalog.now()
  where user_id = p_user_id
  returning account_recovery_questions.failed_attempts,
            account_recovery_questions.locked_until;
$$;

revoke all on function public.record_recovery_failure(uuid) from public, anon, authenticated;
grant execute on function public.record_recovery_failure(uuid) to service_role;
