-- GameBox, Phase 1: only its creator decides which libraries show a custom game.
-- Before this, saving someone else's custom game, or using it as a base game, kept access to
-- it after the creator hid it or blocked that person, and passed it on to others.
-- Contract: docs/SCHEMA.md

create function private.can_use_game(target_game_id uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from public.games g
    where g.id = target_game_id
      and (not g.is_custom or g.created_by_profile_id = public.current_profile_id())
  );
$$;

revoke execute on function private.can_use_game(uuid) from public, anon, authenticated;

-- A removed shelf item stays readable for the group, but no longer shows its game.
alter policy games_select on public.games
  using (
    not is_custom
    or created_by_profile_id = (select public.current_profile_id())
    or exists (
      select 1 from public.user_library_items i where i.game_id = games.id and i.deleted_at is null
    )
  );

create or replace function private.can_see_game(target_game_id uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from public.games g
    where g.id = target_game_id and (
      not g.is_custom
      or g.created_by_profile_id = public.current_profile_id()
      or exists (
        select 1 from public.user_library_items i
        where i.game_id = g.id and i.deleted_at is null and (
          i.owner_user_id = public.current_profile_id()
          or (i.owner_group_id is not null and public.is_group_member(i.owner_group_id))
          or (i.owner_user_id is not null
            and public.can_view_resource(i.owner_user_id, i.visibility))
        )
      )
    )
  );
$$;

-- Everything a client needs to show the given games, without the custom ones it may not see:
-- the base game of a shared expansion can be private, and a removed item hides its game.
create or replace function private.game_bundle(game_ids uuid[])
returns jsonb
language sql stable security definer
set search_path = public
as $$
  with wanted as (
    select g.* from public.games g
    where (
      g.id = any (game_ids)
      or g.id in (select c.parent_game_id from public.games c where c.id = any (game_ids))
    ) and (not g.is_custom or private.can_see_game(g.id))
  )
  select jsonb_build_object(
    'games', coalesce((
      select jsonb_agg(
        to_jsonb(w) - 'created_by_profile_id' || jsonb_build_object(
          'is_mine', coalesce(w.created_by_profile_id = public.current_profile_id(), false))
      ) from wanted w), '[]'::jsonb),
    'crossplay', coalesce((
      select jsonb_agg(to_jsonb(m)) from public.game_crossplay_matrix m
      where m.game_id in (select w.id from wanted w)), '[]'::jsonb),
    'translations', coalesce((
      select jsonb_agg(to_jsonb(t)) from public.game_translations t
      where t.game_id in (select w.id from wanted w)), '[]'::jsonb)
  );
$$;

create or replace function private.save_custom_game(payload jsonb)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  me uuid := public.require_profile_id();
  target_id uuid := (payload ->> 'id')::uuid;
  incoming public.games := private.parse_game(payload);
  description text := left(btrim(payload ->> 'description'), 8000);
  owned boolean;
begin
  if target_id is null then
    raise exception 'invalid_game';
  end if;
  if incoming.parent_game_id is not null and not private.can_use_game(incoming.parent_game_id) then
    raise exception 'invalid_parent_game';
  end if;
  -- Otherwise pointing at someone else's file would grant access to it.
  if incoming.cover_url like 'manual-covers/%'
    and incoming.cover_url not like 'manual-covers/' || me::text || '/%' then
    raise exception 'invalid_cover';
  end if;

  select g.is_custom and g.created_by_profile_id is not distinct from me into owned
  from public.games g where g.id = target_id;
  if owned is false then
    raise exception 'game_not_editable';
  end if;

  insert into public.games as g (
    id, kind, parent_game_id, standalone_playable, title, cover_url, min_players, max_players,
    best_players, min_age, pegi_rating, duration_min, setup_min, weight, motivations, table_space,
    noise_level, multiplayer_mode, rules_pdf_url, tutorial_video_url, quick_rules_md, is_custom,
    created_by_profile_id
  ) values (
    target_id, incoming.kind, incoming.parent_game_id, coalesce(incoming.standalone_playable, true),
    incoming.title, incoming.cover_url, incoming.min_players, incoming.max_players,
    incoming.best_players, incoming.min_age, incoming.pegi_rating, incoming.duration_min,
    incoming.setup_min, incoming.weight, coalesce(incoming.motivations, '{}'),
    incoming.table_space, incoming.noise_level, coalesce(incoming.multiplayer_mode, 'single'),
    incoming.rules_pdf_url, incoming.tutorial_video_url, incoming.quick_rules_md, true, me
  )
  on conflict (id) do update set
    kind = excluded.kind, parent_game_id = excluded.parent_game_id,
    standalone_playable = excluded.standalone_playable, title = excluded.title,
    cover_url = excluded.cover_url, min_players = excluded.min_players,
    max_players = excluded.max_players, best_players = excluded.best_players,
    min_age = excluded.min_age, pegi_rating = excluded.pegi_rating,
    duration_min = excluded.duration_min, setup_min = excluded.setup_min, weight = excluded.weight,
    motivations = excluded.motivations, table_space = excluded.table_space,
    noise_level = excluded.noise_level, multiplayer_mode = excluded.multiplayer_mode,
    rules_pdf_url = excluded.rules_pdf_url, tutorial_video_url = excluded.tutorial_video_url,
    quick_rules_md = excluded.quick_rules_md
  where g.is_custom and g.created_by_profile_id = me;
  if not found then
    raise exception 'game_not_editable';
  end if;

  if payload ? 'crossplay' then
    perform private.replace_crossplay(target_id, payload -> 'crossplay');
  end if;
  if payload ? 'description' then
    delete from public.game_translations t where t.game_id = target_id;
    if description <> '' then
      insert into public.game_translations (game_id, lang, description)
      values (target_id, 'es', description);
    end if;
  end if;
end;
$$;

-- Returns 'ok' or 'stale' (a newer edit already won).
create or replace function private.save_library_item(payload jsonb)
returns text
language plpgsql security definer
set search_path = public
as $$
declare
  me uuid := public.require_profile_id();
  incoming public.user_library_items :=
    jsonb_populate_record(null::public.user_library_items, payload);
  existing public.user_library_items;
  -- A device with a fast clock must not win every future conflict.
  edited_at timestamptz := least(coalesce(incoming.client_updated_at, now()), now());
begin
  if incoming.id is null then
    raise exception 'invalid_item';
  end if;
  select i.* into existing from public.user_library_items i where i.id = incoming.id for update;

  if existing.id is not null then
    -- Same answer for missing and foreign rows. The owner of a row never changes.
    if existing.owner_user_id is distinct from incoming.owner_user_id
      or existing.owner_group_id is distinct from incoming.owner_group_id then
      raise exception 'item_not_found';
    end if;
    if edited_at < existing.client_updated_at then
      if existing.owner_user_id = me or public.is_group_member(existing.owner_group_id) then
        return 'stale';
      end if;
      raise exception 'item_not_found';
    end if;
  end if;
  if incoming.owner_group_id is null then
    if incoming.owner_user_id is distinct from me then
      raise exception 'item_not_found';
    end if;
  else
    if incoming.owner_user_id is not null or not public.is_group_member(incoming.owner_group_id) then
      raise exception 'item_not_found';
    end if;
    incoming.visibility := 'group';
  end if;

  -- Bringing back a removed item shows its game again, so it counts as adding it.
  if (existing.game_id is distinct from incoming.game_id
      or (existing.deleted_at is not null and incoming.deleted_at is null))
    and not private.can_use_game(incoming.game_id) then
    raise exception 'game_not_found';
  end if;
  if incoming.lent_to_profile_id is distinct from existing.lent_to_profile_id
    and incoming.lent_to_profile_id is not null
    and not public.are_friends(me, incoming.lent_to_profile_id)
    and not public.share_group(me, incoming.lent_to_profile_id) then
    raise exception 'invalid_borrower';
  end if;

  insert into public.user_library_items as i (
    id, owner_user_id, owner_group_id, game_id, platform_id, status, subscription_source,
    edition_language, text_dependency, knows_rules, lent_to_profile_id, lent_to_name, visibility,
    personal_rating, notes, client_updated_at, deleted_at
  ) values (
    incoming.id, incoming.owner_user_id, incoming.owner_group_id, incoming.game_id,
    incoming.platform_id, incoming.status, incoming.subscription_source, incoming.edition_language,
    incoming.text_dependency, coalesce(incoming.knows_rules, false), incoming.lent_to_profile_id,
    incoming.lent_to_name, coalesce(incoming.visibility, 'friends'), incoming.personal_rating,
    incoming.notes, edited_at, case when incoming.deleted_at is not null then now() end
  )
  on conflict (id) do update set
    game_id = excluded.game_id, platform_id = excluded.platform_id, status = excluded.status,
    subscription_source = excluded.subscription_source,
    edition_language = excluded.edition_language, text_dependency = excluded.text_dependency,
    knows_rules = excluded.knows_rules, lent_to_profile_id = excluded.lent_to_profile_id,
    lent_to_name = excluded.lent_to_name, visibility = excluded.visibility,
    personal_rating = excluded.personal_rating, notes = excluded.notes,
    client_updated_at = excluded.client_updated_at, deleted_at = excluded.deleted_at
  where i.owner_user_id is not distinct from excluded.owner_user_id
    and i.owner_group_id is not distinct from excluded.owner_group_id;
  if not found then
    raise exception 'item_not_found';
  end if;
  return 'ok';
end;
$$;
