-- GameBox, Phase 0: audit fixes H1, M1 and M2.
-- Contract: docs/SCHEMA.md

-- ---------------------------------------------------------------------------
-- M1: future functions are closed by default
-- ---------------------------------------------------------------------------

-- Without IN SCHEMA on purpose: PUBLIC gets EXECUTE from a global default, and
-- Postgres ignores a per-schema revoke of a globally granted privilege.
alter default privileges revoke execute on functions from public;

-- ---------------------------------------------------------------------------
-- H1: ghost control ends when the creator leaves the group
-- ---------------------------------------------------------------------------

-- share_group() only answers about the caller, and the person claiming a ghost
-- is not its creator, so the creator's membership needs its own check.
create function private.creator_controls_ghost(ghost_id uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from public.group_members m where m.profile_id = ghost_id
  ) and not exists (
    select 1
    from public.group_members m
    join public.profiles p on p.id = m.profile_id
    where m.profile_id = ghost_id and not exists (
      select 1 from public.group_members c
      where c.group_id = m.group_id and c.profile_id = p.created_by_profile_id
    )
  );
$$;

revoke execute on function private.creator_controls_ghost(uuid) from public, anon, authenticated;

create or replace function public.create_ghost_claim_code(ghost_id uuid)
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
  ) or not private.creator_controls_ghost(ghost_id) then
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
create or replace function public.claim_ghost_profile(claim_code text)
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
  -- Codes issued before an expulsion would otherwise be a way back into the group.
  if ghost is null or not private.creator_controls_ghost(ghost) then
    raise exception 'invalid_claim_code';
  end if;

  insert into public.group_members (group_id, profile_id)
  select m.group_id, me from public.group_members m where m.profile_id = ghost
  on conflict do nothing;
  delete from public.profiles p where p.id = ghost and p.is_ghost;
  return me;
end;
$$;

alter policy profiles_update on public.profiles
  using (
    id = (select public.current_profile_id())
    or (
      is_ghost
      and created_by_profile_id = (select public.current_profile_id())
      and public.share_group((select public.current_profile_id()), id)
    )
  )
  with check (
    id = (select public.current_profile_id())
    or (
      is_ghost
      and created_by_profile_id = (select public.current_profile_id())
      and public.share_group((select public.current_profile_id()), id)
    )
  );

alter policy profiles_delete_own_ghosts on public.profiles
  using (
    is_ghost
    and created_by_profile_id = (select public.current_profile_id())
    and public.share_group((select public.current_profile_id()), id)
  );

-- ---------------------------------------------------------------------------
-- M2: a block in either direction reduces the member card to the username
-- ---------------------------------------------------------------------------

create or replace function public.list_group_members(target_group_id uuid)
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
    case when card.masked then p.username else p.display_name end,
    case when card.masked then null else p.avatar_url end,
    p.is_ghost,
    m.role,
    coalesce(p.is_ghost and p.created_by_profile_id = me.id, false)
  from (select public.current_profile_id() as id) me
  join public.group_members m on m.group_id = target_group_id
  join public.profiles p on p.id = m.profile_id
  cross join lateral (
    select p.id <> me.id and (
      p.privacy_default = 'private'
      or exists (
        select 1 from public.friendships f
        where f.status = 'blocked'
          and least(f.requester_id, f.addressee_id) = least(me.id, p.id)
          and greatest(f.requester_id, f.addressee_id) = greatest(me.id, p.id)
      )
    ) as masked
  ) card
  where public.is_group_member(target_group_id)
  order by m.joined_at, p.username;
$$;

-- ---------------------------------------------------------------------------
-- Function privileges: same allowlist as 0001 for the replaced functions
-- ---------------------------------------------------------------------------

revoke execute on function
  public.create_ghost_claim_code(uuid),
  public.claim_ghost_profile(text),
  public.list_group_members(uuid)
from public, anon, authenticated;

grant execute on function
  public.create_ghost_claim_code(uuid),
  public.claim_ghost_profile(text),
  public.list_group_members(uuid)
to authenticated;
