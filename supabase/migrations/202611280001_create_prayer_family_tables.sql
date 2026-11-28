-- Stage 5: Family Prayer Groups with strict multi-user RLS, explicit consent, and privacy controls.

create table if not exists public.prayer_family_groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 1 and 60),
  invite_code text not null unique check (invite_code ~ '^[A-Z0-9]{6,12}$'),
  owner_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.prayer_family_members (
  group_id uuid not null references public.prayer_family_groups (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  display_name text not null check (char_length(trim(display_name)) between 1 and 50),
  role text not null default 'member' check (role in ('owner', 'member')),
  privacy_level text not null default 'summary' check (privacy_level in ('summary', 'detailed', 'private')),
  consent_given boolean not null default false check (consent_given = true),
  joined_at timestamptz not null default now(),
  primary key (group_id, user_id)
);

create table if not exists public.prayer_family_checkins (
  group_id uuid not null references public.prayer_family_groups (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  day_key text not null check (day_key ~ '^\d{4}-\d{2}-\d{2}$'),
  prayers_done jsonb not null default '[]'::jsonb check (jsonb_typeof(prayers_done) = 'array'),
  completed_count integer not null default 0 check (completed_count between 0 and 5),
  updated_at timestamptz not null default now(),
  primary key (group_id, user_id, day_key)
);

create table if not exists public.prayer_family_nudges (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.prayer_family_groups (id) on delete cascade,
  sender_id uuid not null references auth.users (id) on delete cascade,
  sender_name text not null check (char_length(trim(sender_name)) between 1 and 50),
  recipient_id uuid null references auth.users (id) on delete set null,
  prayer_key text not null check (prayer_key in ('Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha')),
  message text not null check (char_length(trim(message)) between 1 and 180),
  created_at timestamptz not null default now()
);

create index if not exists prayer_family_members_user_idx
  on public.prayer_family_members (user_id);

create index if not exists prayer_family_checkins_group_day_idx
  on public.prayer_family_checkins (group_id, day_key);

create index if not exists prayer_family_nudges_group_created_idx
  on public.prayer_family_nudges (group_id, created_at desc);

-- Security-definer membership helper to avoid recursive RLS lookups
create or replace function public.is_prayer_family_member(target_group_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1
    from public.prayer_family_members m
    where m.group_id = target_group_id
      and m.user_id = auth.uid()
  );
$$;

-- Controlled invite-code join RPC (never exposes other groups via SELECT)
create or replace function public.join_prayer_family_by_code(
  p_invite_code text,
  p_display_name text,
  p_privacy_level text default 'summary'
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_group_id uuid;
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if p_privacy_level not in ('summary', 'detailed', 'private') then
    raise exception 'Invalid privacy level';
  end if;

  select id into v_group_id
  from public.prayer_family_groups
  where invite_code = upper(trim(p_invite_code))
  limit 1;

  if v_group_id is null then
    raise exception 'Invite code not found';
  end if;

  insert into public.prayer_family_members (group_id, user_id, display_name, role, privacy_level, consent_given)
  values (v_group_id, v_uid, left(trim(p_display_name), 50), 'member', p_privacy_level, true)
  on conflict (group_id, user_id) do update
    set display_name = excluded.display_name,
        privacy_level = excluded.privacy_level,
        consent_given = true;

  return v_group_id;
end;
$$;

revoke all on function public.is_prayer_family_member(uuid) from public;
grant execute on function public.is_prayer_family_member(uuid) to authenticated;

revoke all on function public.join_prayer_family_by_code(text, text, text) from public;
grant execute on function public.join_prayer_family_by_code(text, text, text) to authenticated;

-- Enable & Force RLS across all family prayer tables
alter table public.prayer_family_groups enable row level security;
alter table public.prayer_family_groups force row level security;

alter table public.prayer_family_members enable row level security;
alter table public.prayer_family_members force row level security;

alter table public.prayer_family_checkins enable row level security;
alter table public.prayer_family_checkins force row level security;

alter table public.prayer_family_nudges enable row level security;
alter table public.prayer_family_nudges force row level security;

-- Groups policies
drop policy if exists "Family members can read their groups" on public.prayer_family_groups;
create policy "Family members can read their groups"
  on public.prayer_family_groups for select to authenticated
  using (owner_id = auth.uid() or public.is_prayer_family_member(id));

drop policy if exists "Authenticated users can create their own family group" on public.prayer_family_groups;
create policy "Authenticated users can create their own family group"
  on public.prayer_family_groups for insert to authenticated
  with check (owner_id = auth.uid());

drop policy if exists "Owners can update or delete their family group" on public.prayer_family_groups;
create policy "Owners can update or delete their family group"
  on public.prayer_family_groups for delete to authenticated
  using (owner_id = auth.uid());

-- Members policies
drop policy if exists "Family members can view co-members" on public.prayer_family_members;
create policy "Family members can view co-members"
  on public.prayer_family_members for select to authenticated
  using (user_id = auth.uid() or public.is_prayer_family_member(group_id));

drop policy if exists "Group owners can add themselves as initial owner" on public.prayer_family_members;
create policy "Group owners can add themselves as initial owner"
  on public.prayer_family_members for insert to authenticated
  with check (
    user_id = auth.uid()
    and consent_given = true
    and exists (
      select 1 from public.prayer_family_groups g
      where g.id = group_id and g.owner_id = auth.uid()
    )
  );

drop policy if exists "Members can update their own privacy and display name" on public.prayer_family_members;
create policy "Members can update their own privacy and display name"
  on public.prayer_family_members for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists "Members can leave or owners can remove members" on public.prayer_family_members;
create policy "Members can leave or owners can remove members"
  on public.prayer_family_members for delete to authenticated
  using (
    user_id = auth.uid()
    or exists (
      select 1 from public.prayer_family_groups g
      where g.id = group_id and g.owner_id = auth.uid()
    )
  );

-- Check-ins policies (privacy-respecting: only visible to group members and never when member is private)
drop policy if exists "Family members can read non-private checkins" on public.prayer_family_checkins;
create policy "Family members can read non-private checkins"
  on public.prayer_family_checkins for select to authenticated
  using (
    user_id = auth.uid()
    or (
      public.is_prayer_family_member(group_id)
      and exists (
        select 1 from public.prayer_family_members m
        where m.group_id = prayer_family_checkins.group_id
          and m.user_id = prayer_family_checkins.user_id
          and m.privacy_level <> 'private'
      )
    )
  );

drop policy if exists "Members can upsert their own checkins" on public.prayer_family_checkins;
create policy "Members can upsert their own checkins"
  on public.prayer_family_checkins for insert to authenticated
  with check (user_id = auth.uid() and public.is_prayer_family_member(group_id));

drop policy if exists "Members can update their own checkins" on public.prayer_family_checkins;
create policy "Members can update their own checkins"
  on public.prayer_family_checkins for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and public.is_prayer_family_member(group_id));

-- Nudges policies
drop policy if exists "Family members can read group nudges" on public.prayer_family_nudges;
create policy "Family members can read group nudges"
  on public.prayer_family_nudges for select to authenticated
  using (public.is_prayer_family_member(group_id));

drop policy if exists "Family members can send nudges to their group" on public.prayer_family_nudges;
create policy "Family members can send nudges to their group"
  on public.prayer_family_nudges for insert to authenticated
  with check (sender_id = auth.uid() and public.is_prayer_family_member(group_id));
