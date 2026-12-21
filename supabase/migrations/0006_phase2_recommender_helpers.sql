-- GameBox, Phase 2: what the recommender needs to know about the people who play and
-- the libraries they bring. Read only, no new tables.
-- Contract: docs/SCHEMA.md

-- Uses the youngest age possible that year: on 1 January nobody has had their birthday yet,
-- and counting someone as older would switch the parental filter off too soon.
-- Mirrors ageTierFromBirthYear() in packages/core.
create function private.age_tier(birth_year smallint)
returns text
language sql stable
set search_path = public
as $$
  select case
    when birth_year is null then 'unknown'
    when age < 7 then 'child_under_7'
    when age < 12 then 'kid_7_11'
    when age < 16 then 'teen_12_15'
    when age < 18 then 'teen_16_17'
    else 'adult_18_plus'
  end
  from (select extract(year from now())::int - birth_year - 1 as age) x;
$$;

-- Coarse on purpose: neither birth_year nor the exact age leaves the database, whoever asks
-- and however few people they ask about. `private` profiles answer only to themselves.
create function public.get_participants_recommender_meta(profile_ids uuid[])
returns table (profile_id uuid, experience_level smallint, age_tier text)
language plpgsql stable security definer
set search_path = public
as $$
declare
  me uuid := public.require_profile_id();
begin
  if cardinality(profile_ids) > 50 then
    raise exception 'invalid_batch';
  end if;
  return query
  select p.id, p.experience_level, private.age_tier(p.birth_year)
  from public.profiles p
  where p.id = any (profile_ids) and (
    p.id = me
    or (
      p.privacy_default <> 'private'
      -- Both are false when either person has blocked the other.
      and (public.can_view_resource(p.id, 'friends') or public.can_view_resource(p.id, 'group'))
    )
  );
end;
$$;

-- Several libraries and shelves in one call, with the privacy of list_profile_library().
create function public.get_recommender_pool(profile_ids uuid[], group_ids uuid[])
returns jsonb
language plpgsql stable security definer
set search_path = public
as $$
declare
  me uuid := public.require_profile_id();
  visible jsonb;
  game_ids uuid[];
  shelves uuid[];
begin
  if cardinality(profile_ids) > 50 or cardinality(group_ids) > 20 then
    raise exception 'invalid_batch';
  end if;
  select coalesce(array_agg(m.group_id), '{}') into shelves
  from public.group_members m
  where m.profile_id = me and m.group_id = any (group_ids);

  with people as materialized (
    select p.id,
      public.can_view_resource(p.id, 'friends') as sees_friends,
      public.can_view_resource(p.id, 'group') as sees_group
    from public.profiles p
    where p.id = any (profile_ids)
  ), items as (
    select i.*
    from people p
    join public.user_library_items i on i.owner_user_id = p.id
    where p.id = me
      or (i.visibility = 'friends' and p.sees_friends)
      or (i.visibility = 'group' and p.sees_group)
    union all
    select i.* from public.user_library_items i where i.owner_group_id = any (shelves)
  )
  select
    coalesce(jsonb_agg(
      to_jsonb(i) - array['notes', 'lent_to_profile_id', 'lent_to_name', 'client_updated_at']
    ), '[]'::jsonb),
    array_agg(distinct i.game_id)
  into visible, game_ids
  from items i
  where i.deleted_at is null;

  return jsonb_build_object(
    'items', visible,
    'overrides', coalesce((
      select jsonb_agg(to_jsonb(o)) from public.game_community_overrides o
      where o.group_id = any (shelves)), '[]'::jsonb)
  ) || (private.game_bundle(coalesce(game_ids, '{}')) - 'translations');
end;
$$;

-- Closed by default since 0002; repeated so this file does not depend on who runs it.
revoke execute on function
  private.age_tier(smallint),
  public.get_participants_recommender_meta(uuid[]),
  public.get_recommender_pool(uuid[], uuid[])
from public, anon, authenticated;

grant execute on function
  public.get_participants_recommender_meta(uuid[]),
  public.get_recommender_pool(uuid[], uuid[])
to authenticated;
