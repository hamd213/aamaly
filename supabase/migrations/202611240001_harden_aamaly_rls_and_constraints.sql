-- Security hardening migration for Aamaly cloud storage tables.
-- Idempotent: safe to run multiple times on existing Supabase projects.

-- 1. Enforce least-privilege table grants (deny anon/public, allow authenticated only).
revoke all on table public.user_data from public, anon;
grant select, insert, update, delete on table public.user_data to authenticated;

revoke all on table public.user_backups from public, anon;
grant select, insert, delete on table public.user_backups to authenticated;

-- 2. Force RLS even for table owners / non-bypass roles.
alter table public.user_data enable row level security;
alter table public.user_data force row level security;

alter table public.user_backups enable row level security;
alter table public.user_backups force row level security;

-- 3. Optimize RLS policies with (select auth.uid()) InitPlan evaluation
--    and add an explicit DELETE policy on public.user_data.
drop policy if exists "Users can read own data" on public.user_data;
drop policy if exists "Users can insert own data" on public.user_data;
drop policy if exists "Users can update own data" on public.user_data;
drop policy if exists "Users can delete own data" on public.user_data;

create policy "Users can read own data"
  on public.user_data for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "Users can insert own data"
  on public.user_data for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

create policy "Users can update own data"
  on public.user_data for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Users can delete own data"
  on public.user_data for delete
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users can read own backups" on public.user_backups;
drop policy if exists "Users can insert own backups" on public.user_backups;
drop policy if exists "Users can delete own backups" on public.user_backups;

create policy "Users can read own backups"
  on public.user_backups for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "Users can insert own backups"
  on public.user_backups for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

create policy "Users can delete own backups"
  on public.user_backups for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- 4. Data integrity & payload size constraints (defense-in-depth).
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'user_data_data_is_object_check'
  ) then
    alter table public.user_data
      add constraint user_data_data_is_object_check
      check (jsonb_typeof(data) = 'object');
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'user_data_payload_size_check'
  ) then
    alter table public.user_data
      add constraint user_data_payload_size_check
      check (pg_column_size(data) <= 26214400);
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'user_backups_data_is_object_check'
  ) then
    alter table public.user_backups
      add constraint user_backups_data_is_object_check
      check (jsonb_typeof(data) = 'object');
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'user_backups_byte_size_check'
  ) then
    alter table public.user_backups
      add constraint user_backups_byte_size_check
      check (byte_size >= 0 and byte_size <= 26214400 and pg_column_size(data) <= 26214400);
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'user_backups_label_length_check'
  ) then
    alter table public.user_backups
      add constraint user_backups_label_length_check
      check (char_length(label) <= 200);
  end if;
end $$;
