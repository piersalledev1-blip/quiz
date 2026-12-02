-- Daily AI message quota, 20 per user per day (UTC).
--
-- Each assistant message costs money on the configured provider keys, so the
-- quota is enforced server-side, before any provider call, and atomically so
-- concurrent tabs cannot race past the limit.

create table if not exists public.ai_daily_usage (
  user_id    uuid        not null references auth.users (id) on delete cascade,
  usage_date date        not null default (now() at time zone 'utc')::date,
  messages   integer     not null default 0 check (messages >= 0),
  updated_at timestamptz not null default now(),
  constraint ai_daily_usage_pkey primary key (user_id, usage_date)
);
comment on table public.ai_daily_usage is
  'Per-user count of assistant messages per UTC day, enforced by consume_ai_quota.';
-- Only the Edge Functions touch this table, through the service role.
alter table public.ai_daily_usage enable row level security;
revoke all on public.ai_daily_usage from anon, authenticated;
grant all on public.ai_daily_usage to service_role;
-- Count one message against today's quota.
-- allowed = false means the caller must be refused; nothing is counted then.
create or replace function public.consume_ai_quota(p_user_id uuid, p_limit integer default 20)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_date    date := (now() at time zone 'utc')::date;
  v_used    integer;
  v_resets  timestamptz := ((v_date + 1)::timestamp at time zone 'utc');
begin
  if p_user_id is null then
    return jsonb_build_object('allowed', false, 'used', 0, 'limit', p_limit, 'resetsAt', v_resets);
  end if;

  insert into public.ai_daily_usage as usage (user_id, usage_date, messages)
  values (p_user_id, v_date, 1)
  on conflict (user_id, usage_date) do update
    set messages   = usage.messages + 1,
        updated_at = now()
    where usage.messages < p_limit
  returning usage.messages into v_used;

  if v_used is null then
    select messages into v_used
      from public.ai_daily_usage
     where user_id = p_user_id and usage_date = v_date;
    return jsonb_build_object('allowed', false, 'used', coalesce(v_used, p_limit), 'limit', p_limit, 'resetsAt', v_resets);
  end if;

  return jsonb_build_object('allowed', true, 'used', v_used, 'limit', p_limit, 'resetsAt', v_resets);
end;
$$;
revoke all on function public.consume_ai_quota(uuid, integer) from public, anon, authenticated;
grant execute on function public.consume_ai_quota(uuid, integer) to service_role;
-- Give the message back when every provider fails, so an outage does not cost
-- the learner part of their daily allowance.
create or replace function public.release_ai_quota(p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_date date := (now() at time zone 'utc')::date;
  v_used integer;
begin
  update public.ai_daily_usage
     set messages   = greatest(0, messages - 1),
         updated_at = now()
   where user_id = p_user_id and usage_date = v_date
  returning messages into v_used;

  return jsonb_build_object('used', coalesce(v_used, 0));
end;
$$;
revoke all on function public.release_ai_quota(uuid) from public, anon, authenticated;
grant execute on function public.release_ai_quota(uuid) to service_role;
