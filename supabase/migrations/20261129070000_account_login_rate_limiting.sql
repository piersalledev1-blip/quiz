create table if not exists public.account_rate_limits (
  key_hash text primary key,
  window_started_at timestamptz not null default now(),
  attempts integer not null default 0,
  blocked_until timestamptz
);
alter table public.account_rate_limits enable row level security;
revoke all on public.account_rate_limits from public, anon, authenticated;
grant all on public.account_rate_limits to service_role;

create or replace function public.consume_account_rate_limit(
  p_key_hash text,
  p_max_attempts integer default 8,
  p_window_seconds integer default 900
)
returns table(allowed boolean, retry_after_seconds integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.account_rate_limits%rowtype;
  v_now timestamptz := clock_timestamp();
begin
  if p_key_hash is null or length(p_key_hash) <> 64
     or p_max_attempts < 1 or p_max_attempts > 100
     or p_window_seconds < 1 or p_window_seconds > 86400 then
    raise exception 'invalid rate limit parameters';
  end if;

  insert into public.account_rate_limits(key_hash, window_started_at, attempts, blocked_until)
  values (p_key_hash, v_now, 0, null)
  on conflict (key_hash) do nothing;

  select * into v_row
  from public.account_rate_limits
  where key_hash = p_key_hash
  for update;

  if v_row.blocked_until is not null and v_row.blocked_until > v_now then
    return query select false, greatest(1, ceil(extract(epoch from (v_row.blocked_until - v_now)))::integer);
    return;
  end if;

  if v_row.window_started_at + make_interval(secs => p_window_seconds) <= v_now
     or (v_row.blocked_until is not null and v_row.blocked_until <= v_now) then
    update public.account_rate_limits
    set window_started_at = v_now, attempts = 1, blocked_until = null
    where key_hash = p_key_hash;
    return query select true, 0;
    return;
  end if;

  update public.account_rate_limits
  set attempts = attempts + 1,
      blocked_until = case when attempts + 1 > p_max_attempts
        then v_now + make_interval(secs => p_window_seconds) else null end
  where key_hash = p_key_hash
  returning * into v_row;

  if v_row.blocked_until is not null then
    return query select false, p_window_seconds;
  else
    return query select true, 0;
  end if;
end;
$$;

revoke all on function public.consume_account_rate_limit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.consume_account_rate_limit(text, integer, integer) to service_role;