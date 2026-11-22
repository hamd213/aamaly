create table if not exists public.user_backups (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  label text not null default 'Manual backup',
  data jsonb not null default '{}'::jsonb,
  byte_size integer not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists user_backups_user_created_idx
  on public.user_backups (user_id, created_at desc);

alter table public.user_backups enable row level security;

drop policy if exists "Users can read their own Aamaly backups" on public.user_backups;
create policy "Users can read their own Aamaly backups"
  on public.user_backups
  for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users can insert their own Aamaly backups" on public.user_backups;
create policy "Users can insert their own Aamaly backups"
  on public.user_backups
  for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "Users can delete their own Aamaly backups" on public.user_backups;
create policy "Users can delete their own Aamaly backups"
  on public.user_backups
  for delete
  to authenticated
  using (auth.uid() = user_id);
