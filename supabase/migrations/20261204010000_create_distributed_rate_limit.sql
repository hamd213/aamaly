create table if not exists public.aamaly_rate_limits (
  user_id uuid not null references auth.users(id) on delete cascade,
  action text not null,
  window_started_at timestamptz not null default now(),
  request_count integer not null default 0 check (request_count >= 0),
  primary key (user_id, action)
);

alter table public.aamaly_rate_limits enable row level security;

revoke all on table public.aamaly_rate_limits from anon, authenticated;
grant all on table public.aamaly_rate_limits to service_role;

create or replace function public.consume_rate_limit(p_action text)
returns table (allowed boolean, retry_after_seconds integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_limit integer;
  v_count integer;
  v_window_started_at timestamptz;
begin
  v_user_id := auth.uid();

  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if p_action = 'assistant_chat' then
    v_limit := 12;
  elsif p_action = 'parse_receipt' then
    v_limit := 10;
  else
    raise exception 'Unsupported rate-limit action' using errcode = '22023';
  end if;

  insert into public.aamaly_rate_limits as current_limit
    (user_id, action, window_started_at, request_count)
  values
    (v_user_id, p_action, now(), 1)
  on conflict (user_id, action) do update
  set
    window_started_at = case
      when current_limit.window_started_at <= now() - interval '1 minute' then now()
      else current_limit.window_started_at
    end,
    request_count = case
      when current_limit.window_started_at <= now() - interval '1 minute' then 1
      else current_limit.request_count + 1
    end
  returning request_count, window_started_at
  into v_count, v_window_started_at;

  allowed := v_count <= v_limit;
  retry_after_seconds := case
    when allowed then 0
    else greatest(1, least(60, ceil(extract(epoch from (v_window_started_at + interval '1 minute' - now()))))::integer)
  end;

  return next;
end;
$$;

revoke all on function public.consume_rate_limit(text) from public, anon;
grant execute on function public.consume_rate_limit(text) to authenticated;
