-- GameBox, Phase 0: profiles, friendships, groups and ghost profiles.
-- Contract: docs/SCHEMA.md

-- New objects are closed to API roles unless this file grants access explicitly.
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on functions from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.profiles (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid unique references auth.users (id) on delete cascade,
  username text unique not null check (username ~ '^[a-z0-9_]{3,24}$'),
  display_name text not null check (char_length(btrim(display_name)) between 1 and 40),
  avatar_url text check (avatar_url ~ '^https://' and char_length(avatar_url) <= 500),
  birth_year smallint check (birth_year between 1920 and 2025),
  experience_level smallint not null default 3 check (experience_level between 1 and 5),
  ui_mode text not null default 'simple' check (ui_mode in ('simple', 'advanced')),
  theme text not null default 'light' check (theme in ('light', 'dark', 'oled')),
  parental_filter_default boolean not null default false,
  is_admin boolean not null default false,
  is_ghost boolean not null default false,
  created_by_profile_id uuid references public.profiles (id) on delete set null,
  privacy_default text not null default 'friends'
    check (privacy_default in ('friends', 'group', 'private')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint profiles_ghost_has_no_account check (is_ghost = (auth_user_id is null))
);

create index profiles_created_by_idx on public.profiles (created_by_profile_id);

create table public.friendships (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references public.profiles (id) on delete cascade,
  addressee_id uuid not null references public.profiles (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'blocked')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint friendships_not_self check (requester_id <> addressee_id)
);

create unique index friendships_pair_key on public.friendships (
  least(requester_id, addressee_id),
  greatest(requester_id, addressee_id)
);
create index friendships_requester_idx on public.friendships (requester_id);
create index friendships_addressee_idx on public.friendships (addressee_id);

create table public.groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 2 and 60),
  invite_code text unique not null check (invite_code ~ '^[A-HJ-NP-Z2-9]{10}$'),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index groups_owner_idx on public.groups (owner_id);

create table public.group_members (
  group_id uuid not null references public.groups (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'admin', 'member')),
  joined_at timestamptz not null default now(),
  primary key (group_id, profile_id)
);

create index group_members_profile_idx on public.group_members (profile_id);

-- Only the hash is stored, so a database leak does not expose usable codes.
create table private.ghost_claim_codes (
  ghost_profile_id uuid primary key references public.profiles (id) on delete cascade,
  code_hash bytea unique not null,
  expires_at timestamptz not null
);

-- ---------------------------------------------------------------------------
-- Row triggers
-- ---------------------------------------------------------------------------

create function public.set_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger profiles_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();
create trigger friendships_updated_at before update on public.friendships
  for each row execute function public.set_updated_at();
create trigger groups_updated_at before update on public.groups
  for each row execute function public.set_updated_at();

-- Second barrier behind column grants. SECURITY INVOKER on purpose: current_user
-- is the API role for direct writes and the function owner inside trusted RPCs.
create function public.protect_profile_columns()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if current_user in ('anon', 'authenticated') and (
    new.id is distinct from old.id
    or new.auth_user_id is distinct from old.auth_user_id
    or new.is_admin is distinct from old.is_admin
    or new.is_ghost is distinct from old.is_ghost
    or new.created_by_profile_id is distinct from old.created_by_profile_id
  ) then
    raise exception 'protected_column' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger profiles_protect_columns before update on public.profiles
  for each row execute function public.protect_profile_columns();

-- Signup metadata is user controlled: anything invalid or taken falls back to a
-- provisional username instead of failing the signup.
create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  wanted text := lower(btrim(coalesce(new.raw_user_meta_data ->> 'username', '')));
  fallback text := 'user_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 12);
  shown text := left(btrim(coalesce(new.raw_user_meta_data ->> 'display_name', '')), 40);
begin
  if wanted !~ '^[a-z0-9_]{3,24}$' then
    wanted := fallback;
  end if;

  insert into public.profiles (auth_user_id, username, display_name)
  values (new.id, wanted, coalesce(nullif(shown, ''), wanted))
  on conflict (username) do nothing;

  if not found then
    insert into public.profiles (auth_user_id, username, display_name)
    values (new.id, fallback, coalesce(nullif(shown, ''), fallback));
  end if;
  return new;
end;
$$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Access helpers. SECURITY DEFINER bypasses RLS and so prevents policy recursion.
-- ---------------------------------------------------------------------------

create function public.current_profile_id()
returns uuid
language sql stable security definer
set search_path = public
as $$
  select p.id from public.profiles p where p.auth_user_id = (select auth.uid());
$$;

-- Answers only about the caller's own relationships, so it cannot be used to
-- probe the social graph of other people.
create function public.are_friends(p1 uuid, p2 uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select coalesce(public.current_profile_id() in (p1, p2), false) and exists (
    select 1 from public.friendships f
    where f.status = 'accepted'
      and least(f.requester_id, f.addressee_id) = least(p1, p2)
      and greatest(f.requester_id, f.addressee_id) = greatest(p1, p2)
  );
$$;

create function public.share_group(p1 uuid, p2 uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select coalesce(public.current_profile_id() in (p1, p2), false) and exists (
    select 1
    from public.group_members a
    join public.group_members b on b.group_id = a.group_id
    where a.profile_id = p1 and b.profile_id = p2
  );
$$;

create function public.is_group_member(target_group_id uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from public.group_members m
    where m.group_id = target_group_id and m.profile_id = public.current_profile_id()
  );
$$;

create function public.can_view_resource(
  owner_profile_id uuid,
  resource_visibility text,
  resource_group_id uuid default null
)
returns boolean
language plpgsql stable security definer
set search_path = public
as $$
declare
  me uuid := public.current_profile_id();
begin
  if me is null or owner_profile_id is null then
    return false;
  end if;
  if me = owner_profile_id then
    return true;
  end if;
  if resource_visibility is null or resource_visibility = 'private' then
    return false;
  end if;
  if exists (
    select 1 from public.friendships f
    where f.status = 'blocked'
      and least(f.requester_id, f.addressee_id) = least(me, owner_profile_id)
      and greatest(f.requester_id, f.addressee_id) = greatest(me, owner_profile_id)
  ) then
    return false;
  end if;

  if resource_visibility = 'friends' then
    return public.are_friends(me, owner_profile_id);
  end if;
  if resource_visibility = 'group' then
    if resource_group_id is null then
      return public.share_group(me, owner_profile_id);
    end if;
    return public.is_group_member(resource_group_id) and exists (
      select 1 from public.group_members m
      where m.group_id = resource_group_id and m.profile_id = owner_profile_id
    );
  end if;
  return false;
end;
$$;

-- ---------------------------------------------------------------------------
-- Row Level Security and column grants
-- ---------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.friendships enable row level security;
alter table public.groups enable row level security;
alter table public.group_members enable row level security;
alter table private.ghost_claim_codes enable row level security;

revoke all on public.profiles, public.friendships, public.groups, public.group_members
  from public, anon, authenticated;
revoke all on private.ghost_claim_codes from public, anon, authenticated;

-- birth_year, auth_user_id, is_admin and personal settings are left out: owners
-- read them through get_my_profile().
grant select (
  id, username, display_name, avatar_url, experience_level, is_ghost,
  created_by_profile_id, privacy_default, created_at, updated_at
) on public.profiles to authenticated;
grant update (
  username, display_name, avatar_url, birth_year, experience_level, ui_mode, theme,
  parental_filter_default, privacy_default
) on public.profiles to authenticated;
grant delete on public.profiles to authenticated;
grant select, delete on public.friendships to authenticated;
grant select, delete on public.groups to authenticated;
grant select, delete on public.group_members to authenticated;

create policy profiles_select on public.profiles for select to authenticated
  using (
    id = (select public.current_profile_id())
    or created_by_profile_id = (select public.current_profile_id())
    or public.can_view_resource(id, privacy_default)
  );

create policy profiles_update on public.profiles for update to authenticated
  using (
    id = (select public.current_profile_id())
    or (is_ghost and created_by_profile_id = (select public.current_profile_id()))
  )
  with check (
    id = (select public.current_profile_id())
    or (is_ghost and created_by_profile_id = (select public.current_profile_id()))
  );

-- Real accounts are deleted only through delete_my_account().
create policy profiles_delete_own_ghosts on public.profiles for delete to authenticated
  using (is_ghost and created_by_profile_id = (select public.current_profile_id()));

-- In a blocked row the requester is the blocker; the blocked side never sees it.
create policy friendships_select on public.friendships for select to authenticated
  using (
    requester_id = (select public.current_profile_id())
    or (addressee_id = (select public.current_profile_id()) and status <> 'blocked')
  );

create policy friendships_delete on public.friendships for delete to authenticated
  using (
    requester_id = (select public.current_profile_id())
    or (addressee_id = (select public.current_profile_id()) and status <> 'blocked')
  );

create policy groups_select on public.groups for select to authenticated
  using (public.is_group_member(id));

create policy groups_delete on public.groups for delete to authenticated
  using (owner_id = (select public.current_profile_id()));

create policy group_members_select on public.group_members for select to authenticated
  using (public.is_group_member(group_id));

create policy group_members_delete on public.group_members for delete to authenticated
  using (
    role <> 'owner'
    and (
      profile_id = (select public.current_profile_id())
      or exists (
        select 1 from public.groups g
        where g.id = group_members.group_id
          and g.owner_id = (select public.current_profile_id())
      )
    )
  );

-- ---------------------------------------------------------------------------
-- RPC: profile lookup
-- ---------------------------------------------------------------------------

create function public.require_profile_id()
returns uuid
language plpgsql stable security definer
set search_path = public
as $$
declare
  me uuid := public.current_profile_id();
begin
  if me is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  return me;
end;
$$;

create function public.get_my_profile()
returns setof public.profiles
language sql stable security definer
set search_path = public
as $$
  select p.* from public.profiles p where p.id = public.current_profile_id();
$$;

create function public.find_profile_by_username(lookup_username text)
returns table (id uuid, username text, display_name text, avatar_url text, is_ghost boolean)
language sql stable security definer
set search_path = public
as $$
  select
    p.id,
    p.username,
    case when p.privacy_default = 'private' then p.username else p.display_name end,
    case when p.privacy_default = 'private' then null else p.avatar_url end,
    p.is_ghost
  from public.profiles p
  where p.username = lower(btrim(lookup_username))
    and not p.is_ghost
    and p.id <> public.current_profile_id()
    and not exists (
      select 1 from public.friendships f
      where f.status = 'blocked'
        and f.requester_id = p.id
        and f.addressee_id = public.current_profile_id()
    );
$$;

create function public.list_my_connections()
returns table (
  friendship_id uuid, status text, is_incoming boolean,
  id uuid, username text, display_name text, avatar_url text
)
language sql stable security definer
set search_path = public
as $$
  with me as (select public.current_profile_id() as id)
  select
    f.id,
    f.status,
    f.addressee_id = me.id,
    p.id,
    p.username,
    case when p.privacy_default = 'private' then p.username else p.display_name end,
    case when p.privacy_default = 'private' then null else p.avatar_url end
  from me
  join public.friendships f
    on f.requester_id = me.id or (f.addressee_id = me.id and f.status <> 'blocked')
  join public.profiles p
    on p.id = case when f.requester_id = me.id then f.addressee_id else f.requester_id end
  order by p.username;
$$;

create function public.list_group_members(target_group_id uuid)
returns table (
  id uuid, username text, display_name text, avatar_url text,
  is_ghost boolean, role text, is_my_ghost boolean
)
language sql stable security definer
set search_path = public
as $$
  select
    p.id,
    p.username,
    case when p.privacy_default = 'private' and p.id <> public.current_profile_id()
      then p.username else p.display_name end,
    case when p.privacy_default = 'private' and p.id <> public.current_profile_id()
      then null else p.avatar_url end,
    p.is_ghost,
    m.role,
    coalesce(p.is_ghost and p.created_by_profile_id = public.current_profile_id(), false)
  from public.group_members m
  join public.profiles p on p.id = m.profile_id
  where m.group_id = target_group_id and public.is_group_member(target_group_id)
  order by m.joined_at, p.username;
$$;

-- ---------------------------------------------------------------------------
-- RPC: friendships
-- ---------------------------------------------------------------------------

-- Blocked, missing and ghost targets share one error so blocks are not revealed.
create function public.request_friendship(target_profile_id uuid)
returns text
language plpgsql security definer
set search_path = public
as $$
declare
  me uuid := public.require_profile_id();
  pair public.friendships;
begin
  if target_profile_id = me then
    raise exception 'cannot_befriend_self';
  end if;
  if not exists (
    select 1 from public.profiles p where p.id = target_profile_id and not p.is_ghost
  ) then
    raise exception 'profile_not_found';
  end if;

  insert into public.friendships (requester_id, addressee_id)
  values (me, target_profile_id)
  on conflict (least(requester_id, addressee_id), greatest(requester_id, addressee_id)) do nothing;
  if found then
    return 'pending';
  end if;

  select f.* into pair from public.friendships f
  where least(f.requester_id, f.addressee_id) = least(me, target_profile_id)
    and greatest(f.requester_id, f.addressee_id) = greatest(me, target_profile_id)
  for update;

  if pair.status = 'blocked' then
    if pair.requester_id = me then
      raise exception 'profile_blocked_by_you';
    end if;
    raise exception 'profile_not_found';
  end if;
  if pair.status = 'pending' and pair.addressee_id = me then
    update public.friendships f set status = 'accepted' where f.id = pair.id;
    return 'accepted';
  end if;
  return pair.status;
end;
$$;

create function public.accept_friendship(friendship_id uuid)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  me uuid := public.require_profile_id();
begin
  update public.friendships f set status = 'accepted'
  where f.id = accept_friendship.friendship_id
    and f.addressee_id = me
    and f.status = 'pending';
  if not found then
    raise exception 'request_not_found';
  end if;
end;
$$;

create function public.block_profile(target_profile_id uuid)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  me uuid := public.require_profile_id();
begin
  if target_profile_id = me then
    raise exception 'cannot_block_self';
  end if;
  if not exists (
    select 1 from public.profiles p where p.id = target_profile_id and not p.is_ghost
  ) then
    raise exception 'profile_not_found';
  end if;

  -- An existing block by the other side is kept: overwriting it would let the
  -- blocked person take ownership of the row and lift the block.
  insert into public.friendships as f (requester_id, addressee_id, status)
  values (me, target_profile_id, 'blocked')
  on conflict (least(requester_id, addressee_id), greatest(requester_id, addressee_id))
  do update set requester_id = me, addressee_id = target_profile_id, status = 'blocked'
  where f.status <> 'blocked';
end;
$$;

-- ---------------------------------------------------------------------------
-- RPC: groups
-- ---------------------------------------------------------------------------

-- 32 symbols without 0/O/1/I: 5 bits per byte with no modulo bias.
create function public.generate_invite_code()
returns text
language sql volatile
set search_path = public
as $$
  select string_agg(
    substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', (get_byte(r.bytes, i) & 31) + 1, 1), ''
  )
  from (select extensions.gen_random_bytes(10) as bytes) r, generate_series(0, 9) i;
$$;

create function public.create_group(group_name text)
returns public.groups
language plpgsql security definer
set search_path = public
as $$
declare
  me uuid := public.require_profile_id();
  created public.groups;
begin
  if group_name is null or char_length(btrim(group_name)) not between 2 and 60 then
    raise exception 'invalid_group_name';
  end if;
  insert into public.groups (name, invite_code, owner_id)
  values (btrim(group_name), public.generate_invite_code(), me)
  returning * into created;
  insert into public.group_members (group_id, profile_id, role) values (created.id, me, 'owner');
  return created;
end;
$$;

create function public.join_group_by_code(code text)
returns uuid
language plpgsql security definer
set search_path = public
as $$
declare
  me uuid := public.require_profile_id();
  target uuid;
begin
  select g.id into target from public.groups g where g.invite_code = upper(btrim(code));
  if target is null then
    raise exception 'invalid_invite_code';
  end if;
  insert into public.group_members (group_id, profile_id) values (target, me)
  on conflict do nothing;
  return target;
end;
$$;

-- ---------------------------------------------------------------------------
-- RPC: ghost profiles
-- ---------------------------------------------------------------------------

create function public.create_ghost_profile(ghost_display_name text, target_group_id uuid)
returns uuid
language plpgsql security definer
set search_path = public
as $$
declare
  me uuid := public.require_profile_id();
  ghost uuid;
begin
  if ghost_display_name is null or char_length(btrim(ghost_display_name)) not between 1 and 40 then
    raise exception 'invalid_display_name';
  end if;
  if not public.is_group_member(target_group_id) then
    raise exception 'group_not_found';
  end if;
  insert into public.profiles (
    username, display_name, is_ghost, created_by_profile_id, privacy_default
  )
  values (
    'ghost_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 12),
    btrim(ghost_display_name), true, me, 'group'
  )
  returning id into ghost;
  insert into public.group_members (group_id, profile_id) values (target_group_id, ghost);
  return ghost;
end;
$$;

create function public.create_ghost_claim_code(ghost_id uuid)
returns text
language plpgsql security definer
set search_path = public
as $$
declare
  me uuid := public.require_profile_id();
  code text := encode(extensions.gen_random_bytes(16), 'hex');
begin
  if not exists (
    select 1 from public.profiles p
    where p.id = ghost_id and p.is_ghost and p.created_by_profile_id = me
  ) then
    raise exception 'ghost_not_found';
  end if;
  insert into private.ghost_claim_codes (ghost_profile_id, code_hash, expires_at)
  values (ghost_id, sha256(convert_to(code, 'UTF8')), now() + interval '7 days')
  on conflict (ghost_profile_id)
  do update set code_hash = excluded.code_hash, expires_at = excluded.expires_at;
  return code;
end;
$$;

-- The caller already owns a profile, so claiming merges the ghost into it.
-- Later phases must repoint their own references to the ghost here.
create function public.claim_ghost_profile(claim_code text)
returns uuid
language plpgsql security definer
set search_path = public
as $$
declare
  me uuid := public.require_profile_id();
  ghost uuid;
begin
  -- DELETE ... RETURNING makes the code single use under concurrency.
  delete from private.ghost_claim_codes c
  where c.code_hash = sha256(convert_to(lower(btrim(claim_code)), 'UTF8'))
    and c.expires_at > now()
  returning c.ghost_profile_id into ghost;
  if ghost is null then
    raise exception 'invalid_claim_code';
  end if;

  insert into public.group_members (group_id, profile_id)
  select m.group_id, me from public.group_members m where m.profile_id = ghost
  on conflict do nothing;
  delete from public.profiles p where p.id = ghost and p.is_ghost;
  return me;
end;
$$;

-- ---------------------------------------------------------------------------
-- RPC: data portability and account removal
-- ---------------------------------------------------------------------------

create function public.export_my_data()
returns jsonb
language plpgsql stable security definer
set search_path = public
as $$
declare
  me uuid := public.require_profile_id();
begin
  return jsonb_build_object(
    'schema_version', 1,
    'exported_at', now(),
    'profile', (select to_jsonb(p) from public.profiles p where p.id = me),
    'connections', coalesce(
      (select jsonb_agg(to_jsonb(c)) from public.list_my_connections() c), '[]'::jsonb),
    'groups', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', g.id, 'name', g.name, 'invite_code', g.invite_code,
        'is_owner', g.owner_id = me, 'role', m.role, 'joined_at', m.joined_at
      ) order by m.joined_at)
      from public.group_members m join public.groups g on g.id = m.group_id
      where m.profile_id = me), '[]'::jsonb),
    'ghost_profiles', coalesce((
      select jsonb_agg(to_jsonb(p) order by p.created_at)
      from public.profiles p where p.is_ghost and p.created_by_profile_id = me), '[]'::jsonb)
  );
end;
$$;

create function public.delete_my_account()
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  me uuid := public.require_profile_id();
begin
  -- Ghosts still playing in someone else's group survive without a creator.
  delete from public.profiles p
  where p.is_ghost and p.created_by_profile_id = me and not exists (
    select 1 from public.group_members m join public.groups g on g.id = m.group_id
    where m.profile_id = p.id and g.owner_id <> me
  );
  delete from auth.users u where u.id = (select auth.uid());
end;
$$;

-- Lets the scheduled workflow reach Postgres with the anon key without data access.
create function public.keepalive()
returns text
language sql stable
set search_path = public
as $$
  select 'ok'::text;
$$;

-- ---------------------------------------------------------------------------
-- Function privileges: closed by default, then an explicit allowlist
-- ---------------------------------------------------------------------------

revoke execute on all functions in schema public from public, anon, authenticated;

grant execute on function
  public.current_profile_id(),
  public.are_friends(uuid, uuid),
  public.share_group(uuid, uuid),
  public.is_group_member(uuid),
  public.can_view_resource(uuid, text, uuid),
  public.get_my_profile(),
  public.find_profile_by_username(text),
  public.list_my_connections(),
  public.list_group_members(uuid),
  public.request_friendship(uuid),
  public.accept_friendship(uuid),
  public.block_profile(uuid),
  public.create_group(text),
  public.join_group_by_code(text),
  public.create_ghost_profile(text, uuid),
  public.create_ghost_claim_code(uuid),
  public.claim_ghost_profile(text),
  public.export_my_data(),
  public.delete_my_account()
to authenticated;

grant execute on function public.keepalive() to anon, authenticated;
