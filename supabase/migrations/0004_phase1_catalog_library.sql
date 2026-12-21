-- GameBox, Phase 1: canonical catalog, cross-play, personal and group libraries.
-- Contract: docs/SCHEMA.md
-- Clients never write these tables directly: every write goes through the RPCs below.

-- ---------------------------------------------------------------------------
-- Pure helpers
-- ---------------------------------------------------------------------------

-- Mirrors normalizeTitle() in packages/core. Same steps, same order.
create function private.normalize_title(raw text)
returns text
language sql immutable
set search_path = public
as $$
  select coalesce(
    nullif(btrim(regexp_replace(
      lower(regexp_replace(
        normalize(translate(raw, '™®©', ''), NFKD), '[\u0300-\u036f]', '', 'g')),
      '[\u0001-\u002f\u003a-\u0060\u007b-\u00bf\u2000-\u206f\u3000-\u303f]+', ' ', 'g')), ''),
    lower(btrim(raw))
  );
$$;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.platforms (
  id text primary key check (id ~ '^[a-z0-9_]{2,40}$'),
  name text not null,
  family text not null check (family in ('pc', 'console', 'mobile', 'emulator', 'physical', 'other')),
  sort_order smallint not null default 0
);

insert into public.platforms (id, name, family, sort_order) values
  ('physical_board', 'Mesa (físico)', 'physical', 10),
  ('steam', 'Steam', 'pc', 20),
  ('epic', 'Epic Games', 'pc', 30),
  ('hydra', 'Hydra', 'pc', 40),
  ('xbox', 'Xbox', 'console', 50),
  ('nintendo_switch', 'Nintendo Switch', 'console', 60),
  ('ps5', 'PlayStation 5', 'console', 70),
  ('ps4', 'PlayStation 4', 'console', 80),
  ('ps3', 'PlayStation 3', 'console', 90),
  ('android', 'Android', 'mobile', 100),
  ('ios', 'iOS', 'mobile', 110),
  ('emulator_switch', 'Emulador de Switch', 'emulator', 120),
  ('emulator_ps3', 'Emulador de PS3', 'emulator', 130),
  ('emulator_retro', 'Emulador retro', 'emulator', 140),
  ('builtin_party', 'Incluido en GameBox', 'other', 150),
  ('other', 'Otra', 'other', 160);

create table public.games (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('board', 'video', 'utility', 'party')),
  parent_game_id uuid references public.games (id) on delete set null,
  standalone_playable boolean not null default true,
  title text not null check (char_length(btrim(title)) between 1 and 200),
  normalized_title text not null,
  -- Only known image hosts or our own bucket: any other host could track readers.
  cover_url text check (
    char_length(cover_url) <= 500 and (
      cover_url ~ '^https://(cdn\.(akamai|cloudflare)|shared\.(akamai|cloudflare|fastly))\.steamstatic\.com/'
      or cover_url ~ '^https://(images\.igdb\.com|cf\.geekdo-images\.com)/'
      or cover_url ~ '^manual-covers/[0-9a-f-]{36}/[0-9a-f-]{36}\.webp$'
    )
  ),
  external_ids jsonb not null default '{}' check (
    jsonb_typeof(external_ids) = 'object'
    and external_ids - array['bgg_id', 'igdb_id', 'steam_appid', 'android_pkg'] = '{}'::jsonb
    and coalesce(external_ids ->> 'bgg_id', '1') ~ '^[1-9][0-9]{0,9}$'
    and coalesce(external_ids ->> 'igdb_id', '1') ~ '^[1-9][0-9]{0,9}$'
    and coalesce(external_ids ->> 'steam_appid', '1') ~ '^[1-9][0-9]{0,9}$'
    and coalesce(external_ids ->> 'android_pkg', 'a.b') ~ '^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)+$'
  ),
  min_players smallint check (min_players between 1 and 999),
  max_players smallint check (max_players between 1 and 999),
  best_players smallint[] check (cardinality(best_players) <= 20 and 0 < all (best_players)),
  min_age smallint check (min_age between 0 and 21),
  pegi_rating smallint check (pegi_rating in (3, 7, 12, 16, 18)),
  duration_min smallint check (duration_min between 1 and 10000),
  setup_min smallint check (setup_min between 0 and 1000),
  weight numeric(3, 2) check (weight between 1.0 and 5.0),
  motivations text[] not null default '{}' check (motivations <@ array[
    'risas_caos', 'estrategia_cerebro', 'cooperativo_equipo', 'historia_inmersion', 'cozy_relax',
    'tension_competitiva', 'reflejos_accion', 'deduccion_faroleo', 'creatividad_dibujo',
    'rapido_filler'
  ]),
  table_space text check (table_space in ('none', 'small', 'medium', 'large')),
  noise_level text check (noise_level in ('quiet', 'talkative', 'loud')),
  multiplayer_mode text not null default 'single' check (multiplayer_mode in (
    'single', 'local_couch', 'online_each_copy', 'online_remote_play', 'physical_one_copy'
  )),
  rules_pdf_url text check (rules_pdf_url ~ '^https://' and char_length(rules_pdf_url) <= 500),
  tutorial_video_url text
    check (tutorial_video_url ~ '^https://' and char_length(tutorial_video_url) <= 500),
  quick_rules_md text check (char_length(quick_rules_md) <= 4000),
  is_custom boolean not null default false,
  created_by_profile_id uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint games_player_range check (max_players >= min_players),
  constraint games_not_own_parent check (parent_game_id <> id),
  -- A private entry must not squat on the identity of a canonical game.
  constraint games_custom_has_no_external_ids check (not is_custom or external_ids = '{}'::jsonb)
);

create unique index games_bgg_id_key on public.games ((external_ids ->> 'bgg_id'))
  where external_ids ? 'bgg_id';
create unique index games_igdb_id_key on public.games ((external_ids ->> 'igdb_id'))
  where external_ids ? 'igdb_id';
create unique index games_steam_appid_key on public.games ((external_ids ->> 'steam_appid'))
  where external_ids ? 'steam_appid';
create unique index games_android_pkg_key on public.games ((external_ids ->> 'android_pkg'))
  where external_ids ? 'android_pkg';
create index games_normalized_title_idx on public.games (normalized_title);
create index games_parent_idx on public.games (parent_game_id);
create index games_created_by_idx on public.games (created_by_profile_id);
create index games_cover_idx on public.games (cover_url);

create table public.game_translations (
  game_id uuid not null references public.games (id) on delete cascade,
  lang text not null default 'es' check (lang ~ '^[a-z]{2}$'),
  description text check (char_length(description) <= 8000),
  quick_rules_md text check (char_length(quick_rules_md) <= 8000),
  source_hash text,
  translated_at timestamptz not null default now(),
  primary key (game_id, lang)
);

-- Platforms with the same platform_group_id can play together.
create table public.game_crossplay_matrix (
  game_id uuid not null references public.games (id) on delete cascade,
  platform_id text not null references public.platforms (id) on delete cascade,
  platform_group_id smallint not null check (platform_group_id between 1 and 50),
  primary key (game_id, platform_id)
);
create index game_crossplay_platform_idx on public.game_crossplay_matrix (platform_id);

create table public.user_library_items (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid references public.profiles (id) on delete cascade,
  owner_group_id uuid references public.groups (id) on delete cascade,
  game_id uuid not null references public.games (id) on delete cascade,
  platform_id text not null references public.platforms (id),
  status text not null check (status in (
    'installed', 'owned_digital', 'owned_physical', 'backlog', 'playing', 'completed', 'lent_out',
    'wishlist', 'sold_lost', 'subscription', 'family_shared', 'unofficial_local'
  )),
  subscription_source text check (
    subscription_source in ('gamepass', 'psplus', 'switch_online', 'ea_play', 'steam_family')
  ),
  edition_language text check (char_length(edition_language) <= 40),
  text_dependency text check (text_dependency in ('none', 'low', 'medium', 'high')),
  knows_rules boolean not null default false,
  lent_to_profile_id uuid references public.profiles (id) on delete set null,
  lent_to_name text check (char_length(lent_to_name) <= 60),
  visibility text not null default 'friends' check (visibility in ('friends', 'group', 'private')),
  personal_rating smallint check (personal_rating between 1 and 5),
  notes text check (char_length(notes) <= 2000),
  created_at timestamptz not null default now(),
  -- Server clock, used as the sync cursor.
  updated_at timestamptz not null default now(),
  -- When the person made the edit, used for last-write-wins between devices.
  client_updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  constraint user_library_items_one_owner
    check ((owner_user_id is not null) <> (owner_group_id is not null))
);
create index user_library_items_user_idx on public.user_library_items (owner_user_id, updated_at);
create index user_library_items_group_idx on public.user_library_items (owner_group_id, updated_at);
create index user_library_items_game_idx on public.user_library_items (game_id);
create index user_library_items_platform_idx on public.user_library_items (platform_id);
create index user_library_items_lent_to_idx on public.user_library_items (lent_to_profile_id);

-- Filled from match history in a later phase; Phase 1 only fixes who can read it.
create table public.game_community_overrides (
  group_id uuid not null references public.groups (id) on delete cascade,
  game_id uuid not null references public.games (id) on delete cascade,
  avg_duration_min smallint check (avg_duration_min between 1 and 10000),
  avg_weight numeric(3, 2) check (avg_weight between 1.0 and 5.0),
  sample_count int not null default 0 check (sample_count >= 0),
  updated_at timestamptz not null default now(),
  primary key (group_id, game_id)
);
create index game_community_overrides_game_idx on public.game_community_overrides (game_id);

-- ---------------------------------------------------------------------------
-- Row triggers
-- ---------------------------------------------------------------------------

create trigger games_updated_at before update on public.games
  for each row execute function public.set_updated_at();
create trigger user_library_items_updated_at before update on public.user_library_items
  for each row execute function public.set_updated_at();
create trigger game_community_overrides_updated_at before update on public.game_community_overrides
  for each row execute function public.set_updated_at();

-- Keeps the search key honest and expansions one level deep, so grouping never loops.
create function private.prepare_game()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  new.title := btrim(new.title);
  new.normalized_title := private.normalize_title(new.title);
  if new.parent_game_id is not null and (
    exists (
      select 1 from public.games p where p.id = new.parent_game_id and p.parent_game_id is not null
    ) or exists (select 1 from public.games c where c.parent_game_id = new.id)
  ) then
    raise exception 'invalid_parent_game';
  end if;
  return new;
end;
$$;

create trigger games_prepare before insert or update on public.games
  for each row execute function private.prepare_game();

-- ---------------------------------------------------------------------------
-- Row Level Security and column grants
-- ---------------------------------------------------------------------------

alter table public.platforms enable row level security;
alter table public.games enable row level security;
alter table public.game_translations enable row level security;
alter table public.game_crossplay_matrix enable row level security;
alter table public.user_library_items enable row level security;
alter table public.game_community_overrides enable row level security;

revoke all on
  public.platforms, public.games, public.game_translations, public.game_crossplay_matrix,
  public.user_library_items, public.game_community_overrides
from public, anon, authenticated;

grant select on public.platforms, public.game_translations, public.game_crossplay_matrix,
  public.game_community_overrides to authenticated;

-- created_by_profile_id is left out: it would reveal what a private library contains.
grant select (
  id, kind, parent_game_id, standalone_playable, title, normalized_title, cover_url, external_ids,
  min_players, max_players, best_players, min_age, pegi_rating, duration_min, setup_min, weight,
  motivations, table_space, noise_level, multiplayer_mode, rules_pdf_url, tutorial_video_url,
  quick_rules_md, is_custom, created_at, updated_at
) on public.games to authenticated;

-- notes, lent_to_* and client_updated_at are left out: owners read them through
-- get_library_delta(), and nobody else needs them.
grant select (
  id, owner_user_id, owner_group_id, game_id, platform_id, status, subscription_source,
  edition_language, text_dependency, knows_rules, visibility, personal_rating, created_at,
  updated_at, deleted_at
) on public.user_library_items to authenticated;

create policy platforms_select on public.platforms for select to authenticated using (true);

create policy user_library_items_select on public.user_library_items for select to authenticated
  using (
    owner_user_id = (select public.current_profile_id())
    or (owner_group_id is not null and public.is_group_member(owner_group_id))
    or (
      owner_user_id is not null and deleted_at is null
      and public.can_view_resource(owner_user_id, visibility)
    )
  );

-- A custom game is as visible as the libraries that contain it. The subquery runs
-- under the policy above, so it only counts items the reader may see.
create policy games_select on public.games for select to authenticated
  using (
    not is_custom
    or created_by_profile_id = (select public.current_profile_id())
    or exists (select 1 from public.user_library_items i where i.game_id = games.id)
  );

create policy game_translations_select on public.game_translations for select to authenticated
  using (exists (select 1 from public.games g where g.id = game_translations.game_id));

create policy game_crossplay_matrix_select on public.game_crossplay_matrix
  for select to authenticated
  using (exists (select 1 from public.games g where g.id = game_crossplay_matrix.game_id));

create policy game_community_overrides_select on public.game_community_overrides
  for select to authenticated using (public.is_group_member(group_id));

-- ---------------------------------------------------------------------------
-- Internal functions. The private schema is not reachable from the API.
-- ---------------------------------------------------------------------------

create function private.is_admin()
returns boolean
language sql stable security definer
set search_path = public
as $$
  select coalesce(
    (select p.is_admin from public.profiles p where p.id = public.current_profile_id()), false);
$$;

create function private.can_see_game(target_game_id uuid)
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
        where i.game_id = g.id and (
          i.owner_user_id = public.current_profile_id()
          or (i.owner_group_id is not null and public.is_group_member(i.owner_group_id))
          or (i.owner_user_id is not null and i.deleted_at is null
            and public.can_view_resource(i.owner_user_id, i.visibility))
        )
      )
    )
  );
$$;

-- Descriptive fields only: identity, ownership and dates never come from the payload.
create function private.parse_game(payload jsonb)
returns public.games
language sql stable
set search_path = public
as $$
  select jsonb_populate_record(null::public.games, payload - array[
    'id', 'normalized_title', 'external_ids', 'is_custom', 'created_by_profile_id', 'created_at',
    'updated_at'
  ]);
$$;

create function private.replace_crossplay(target_game_id uuid, entries jsonb)
returns void
language plpgsql security definer
set search_path = public
as $$
begin
  if jsonb_typeof(entries) <> 'array' or jsonb_array_length(entries) > 50 then
    raise exception 'invalid_crossplay';
  end if;
  delete from public.game_crossplay_matrix m where m.game_id = target_game_id;
  insert into public.game_crossplay_matrix (game_id, platform_id, platform_group_id)
  select target_game_id, e ->> 'platform_id', (e ->> 'platform_group_id')::smallint
  from jsonb_array_elements(entries) e;
end;
$$;

-- Everything a client needs to show the given games, in one document.
create function private.game_bundle(game_ids uuid[])
returns jsonb
language sql stable security definer
set search_path = public
as $$
  with wanted as (
    select g.* from public.games g
    where g.id = any (game_ids)
      or g.id in (select c.parent_game_id from public.games c where c.id = any (game_ids))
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

-- ---------------------------------------------------------------------------
-- RPC: catalog
-- ---------------------------------------------------------------------------

-- Returns the existing game when any external id matches. Only its creator or an admin
-- may complete it, and only the empty fields, so nobody can rewrite a shared entry.
create function public.upsert_canonical_game(game jsonb)
returns uuid
language plpgsql security definer
set search_path = public
as $$
declare
  me uuid := public.require_profile_id();
  ids jsonb := jsonb_strip_nulls(coalesce(game -> 'external_ids', '{}'::jsonb));
  incoming public.games := private.parse_game(game);
  found_game public.games;
  merged public.games;
  description text := left(btrim(game ->> 'description'), 4000);
  id_key text;
  attempt int;
begin
  if jsonb_typeof(ids) <> 'object' or ids = '{}'::jsonb then
    raise exception 'missing_external_id';
  end if;
  -- Text ids, so 13 and "13" are the same game.
  select jsonb_object_agg(e.key, e.value) into ids from jsonb_each_text(ids) e;

  if incoming.parent_game_id is not null and not exists (
    select 1 from public.games p
    where p.id = incoming.parent_game_id and not p.is_custom and p.parent_game_id is null
  ) then
    incoming.parent_game_id := null;
  end if;
  -- Links and rules are shown to everyone, so only admins publish them on shared entries.
  if not private.is_admin() then
    incoming.rules_pdf_url := null;
    incoming.tutorial_video_url := null;
    incoming.quick_rules_md := null;
  end if;
  if incoming.cover_url like 'manual-covers/%' then
    incoming.cover_url := null;
  end if;

  -- The second attempt only happens when another session inserts the same game first.
  for attempt in 1..2 loop
    foreach id_key in array array['bgg_id', 'igdb_id', 'steam_appid', 'android_pkg'] loop
      continue when not ids ? id_key;
      select g.* into found_game from public.games g
      where g.external_ids ? id_key and g.external_ids ->> id_key = ids ->> id_key;
      exit when found;
    end loop;
    exit when found_game.id is not null;

    insert into public.games (
      kind, parent_game_id, standalone_playable, title, cover_url, external_ids, min_players,
      max_players, best_players, min_age, pegi_rating, duration_min, setup_min, weight, motivations,
      table_space, noise_level, multiplayer_mode, rules_pdf_url, tutorial_video_url,
      quick_rules_md, created_by_profile_id
    ) values (
      incoming.kind, incoming.parent_game_id, coalesce(incoming.standalone_playable, true),
      incoming.title, incoming.cover_url, ids, incoming.min_players, incoming.max_players,
      incoming.best_players, incoming.min_age, incoming.pegi_rating, incoming.duration_min,
      incoming.setup_min, incoming.weight, coalesce(incoming.motivations, '{}'),
      incoming.table_space, incoming.noise_level, coalesce(incoming.multiplayer_mode, 'single'),
      incoming.rules_pdf_url, incoming.tutorial_video_url, incoming.quick_rules_md, me
    )
    on conflict do nothing
    returning * into found_game;
    if found_game.id is not null then
      if description <> '' then
        insert into public.game_translations (game_id, lang, description, source_hash)
        values (found_game.id, 'en', description,
          encode(sha256(convert_to(description, 'UTF8')), 'hex'));
      end if;
      return found_game.id;
    end if;
  end loop;
  if found_game.id is null then
    raise exception 'game_conflict';
  end if;

  if found_game.created_by_profile_id is distinct from me and not private.is_admin() then
    return found_game.id;
  end if;

  merged := found_game;
  foreach id_key in array array['bgg_id', 'igdb_id', 'steam_appid', 'android_pkg'] loop
    if ids ? id_key and not merged.external_ids ? id_key and not exists (
      select 1 from public.games g
      where g.external_ids ? id_key and g.external_ids ->> id_key = ids ->> id_key
    ) then
      merged.external_ids := merged.external_ids || jsonb_build_object(id_key, ids ->> id_key);
    end if;
  end loop;
  if merged.parent_game_id is null and incoming.parent_game_id <> merged.id and not exists (
    select 1 from public.games c where c.parent_game_id = merged.id
  ) then
    merged.parent_game_id := incoming.parent_game_id;
    merged.standalone_playable := coalesce(incoming.standalone_playable, merged.standalone_playable);
  end if;
  if merged.min_players is null and merged.max_players is null then
    merged.min_players := incoming.min_players;
    merged.max_players := incoming.max_players;
  end if;
  if merged.motivations = '{}' then
    merged.motivations := coalesce(incoming.motivations, '{}');
  end if;
  if merged.multiplayer_mode = 'single' then
    merged.multiplayer_mode := coalesce(incoming.multiplayer_mode, 'single');
  end if;
  merged.cover_url := coalesce(merged.cover_url, incoming.cover_url);
  merged.best_players := coalesce(merged.best_players, incoming.best_players);
  merged.min_age := coalesce(merged.min_age, incoming.min_age);
  merged.pegi_rating := coalesce(merged.pegi_rating, incoming.pegi_rating);
  merged.duration_min := coalesce(merged.duration_min, incoming.duration_min);
  merged.weight := coalesce(merged.weight, incoming.weight);

  if merged is distinct from found_game then
    update public.games g set
      external_ids = merged.external_ids, parent_game_id = merged.parent_game_id,
      standalone_playable = merged.standalone_playable, min_players = merged.min_players,
      max_players = merged.max_players, motivations = merged.motivations,
      multiplayer_mode = merged.multiplayer_mode, cover_url = merged.cover_url,
      best_players = merged.best_players, min_age = merged.min_age,
      pegi_rating = merged.pegi_rating, duration_min = merged.duration_min, weight = merged.weight
    where g.id = merged.id;
  end if;
  if description <> '' then
    insert into public.game_translations (game_id, lang, description, source_hash)
    values (merged.id, 'en', description, encode(sha256(convert_to(description, 'UTF8')), 'hex'))
    on conflict do nothing;
    if found then
      update public.games g set updated_at = now() where g.id = merged.id;
    end if;
  end if;
  return merged.id;
end;
$$;

-- Same order as the input, so an importer can match rows to ids.
create function public.upsert_canonical_games(games jsonb)
returns uuid[]
language plpgsql security definer
set search_path = public
as $$
declare
  entry jsonb;
  ids uuid[] := '{}';
begin
  if jsonb_typeof(games) <> 'array' or jsonb_array_length(games) > 200 then
    raise exception 'invalid_batch';
  end if;
  for entry in select value from jsonb_array_elements(games) with ordinality order by ordinality loop
    ids := ids || public.upsert_canonical_game(entry);
  end loop;
  return ids;
end;
$$;

create function public.set_crossplay_matrix(target_game_id uuid, entries jsonb)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  me uuid := public.require_profile_id();
begin
  -- Creators fill in a shared game once; after that only admins change it.
  if not private.is_admin() and not exists (
    select 1 from public.games g
    where g.id = target_game_id and g.created_by_profile_id = me and (
      g.is_custom
      or not exists (select 1 from public.game_crossplay_matrix m where m.game_id = g.id)
    )
  ) then
    raise exception 'game_not_editable' using errcode = '42501';
  end if;
  perform private.replace_crossplay(target_game_id, entries);
  update public.games g set updated_at = now() where g.id = target_game_id;
end;
$$;

-- Fills the shared Spanish cache. The hash ties the text to the stored original and a
-- current translation is never replaced, so it cannot be rewritten later.
create function public.save_game_translation(
  target_game_id uuid, translated_description text, original_hash text
)
returns boolean
language plpgsql security definer
set search_path = public
as $$
begin
  perform public.require_profile_id();
  if not private.can_see_game(target_game_id) then
    raise exception 'game_not_found';
  end if;
  if btrim(coalesce(translated_description, '')) = '' then
    raise exception 'invalid_translation';
  end if;
  if not exists (
    select 1 from public.game_translations t
    where t.game_id = target_game_id and t.lang = 'en' and t.source_hash = original_hash
  ) then
    raise exception 'stale_translation';
  end if;
  insert into public.game_translations as t (game_id, lang, description, source_hash)
  values (target_game_id, 'es', btrim(translated_description), original_hash)
  on conflict (game_id, lang) do update
    set description = excluded.description, source_hash = excluded.source_hash, translated_at = now()
    where t.source_hash is distinct from excluded.source_hash or private.is_admin();
  if not found then
    return false;
  end if;
  update public.games g set updated_at = now() where g.id = target_game_id;
  return true;
end;
$$;

create function public.admin_update_game(target_game_id uuid, patch jsonb)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  current_game public.games;
  next_game public.games;
begin
  if not private.is_admin() then
    raise exception 'admin_only' using errcode = '42501';
  end if;
  select g.* into current_game from public.games g where g.id = target_game_id for update;
  if not found then
    raise exception 'game_not_found';
  end if;
  next_game := jsonb_populate_record(current_game, patch - array[
    'id', 'normalized_title', 'is_custom', 'created_by_profile_id', 'created_at', 'updated_at']);
  update public.games g set
    kind = next_game.kind, parent_game_id = next_game.parent_game_id,
    standalone_playable = next_game.standalone_playable, title = next_game.title,
    cover_url = next_game.cover_url, external_ids = next_game.external_ids,
    min_players = next_game.min_players, max_players = next_game.max_players,
    best_players = next_game.best_players, min_age = next_game.min_age,
    pegi_rating = next_game.pegi_rating, duration_min = next_game.duration_min,
    setup_min = next_game.setup_min, weight = next_game.weight,
    motivations = next_game.motivations, table_space = next_game.table_space,
    noise_level = next_game.noise_level, multiplayer_mode = next_game.multiplayer_mode,
    rules_pdf_url = next_game.rules_pdf_url, tutorial_video_url = next_game.tutorial_video_url,
    quick_rules_md = next_game.quick_rules_md
  where g.id = target_game_id;
end;
$$;

create function public.admin_merge_games(source_game_id uuid, target_game_id uuid)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  source_ids jsonb;
begin
  if not private.is_admin() then
    raise exception 'admin_only' using errcode = '42501';
  end if;
  select g.external_ids into source_ids from public.games g where g.id = source_game_id;
  if source_ids is null or source_game_id = target_game_id
    or not exists (select 1 from public.games g where g.id = target_game_id) then
    raise exception 'game_not_found';
  end if;
  update public.games g set parent_game_id = null
  where g.id = target_game_id and g.parent_game_id = source_game_id;
  update public.games g set parent_game_id = target_game_id where g.parent_game_id = source_game_id;
  update public.user_library_items i set game_id = target_game_id where i.game_id = source_game_id;
  update public.game_translations t set game_id = target_game_id
  where t.game_id = source_game_id and not exists (
    select 1 from public.game_translations o where o.game_id = target_game_id and o.lang = t.lang);
  update public.game_community_overrides c set game_id = target_game_id
  where c.game_id = source_game_id and not exists (
    select 1 from public.game_community_overrides o
    where o.game_id = target_game_id and o.group_id = c.group_id);
  if not exists (select 1 from public.game_crossplay_matrix m where m.game_id = target_game_id) then
    update public.game_crossplay_matrix m set game_id = target_game_id
    where m.game_id = source_game_id;
  end if;
  delete from public.games g where g.id = source_game_id;
  update public.games g set
    external_ids = case when g.is_custom then g.external_ids else source_ids || g.external_ids end,
    updated_at = now()
  where g.id = target_game_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- RPC: library sync
-- ---------------------------------------------------------------------------

create function private.save_custom_game(payload jsonb)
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
  if incoming.parent_game_id is not null and not private.can_see_game(incoming.parent_game_id) then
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
create function private.save_library_item(payload jsonb)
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

  if existing.game_id is distinct from incoming.game_id
    and not private.can_see_game(incoming.game_id) then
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

-- Empties the offline queue. One bad entry is reported and does not block the others.
-- Transient errors are not caught: the whole call fails and the client retries.
create function public.push_library_changes(games jsonb default '[]', items jsonb default '[]')
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  entry jsonb;
  outcome text;
  reason text;
  results jsonb := '[]';
begin
  perform public.require_profile_id();
  if jsonb_typeof(games) <> 'array' or jsonb_typeof(items) <> 'array'
    or jsonb_array_length(games) + jsonb_array_length(items) > 500 then
    raise exception 'invalid_batch';
  end if;

  for entry in select value from jsonb_array_elements(games) loop
    begin
      perform private.save_custom_game(entry);
      outcome := 'ok';
      reason := null;
    exception when raise_exception or data_exception or integrity_constraint_violation then
      outcome := 'rejected';
      reason := case when sqlstate = 'P0001' then sqlerrm else 'invalid_game' end;
    end;
    results := results || jsonb_build_object(
      'type', 'game', 'id', entry -> 'id', 'status', outcome, 'reason', reason);
  end loop;

  for entry in select value from jsonb_array_elements(items) loop
    begin
      outcome := private.save_library_item(entry);
      reason := null;
    exception when raise_exception or data_exception or integrity_constraint_violation then
      outcome := 'rejected';
      reason := case when sqlstate = 'P0001' then sqlerrm else 'invalid_item' end;
    end;
    results := results || jsonb_build_object(
      'type', 'item', 'id', entry -> 'id', 'status', outcome, 'reason', reason);
  end loop;
  return results;
end;
$$;

-- `cursor` overlaps by a few seconds because rows are stamped when a transaction starts
-- but become visible when it commits. Applying a row twice is harmless.
-- `group_ids` lets the client drop shelves it can no longer read.
create function public.get_library_delta(since timestamptz default null)
returns jsonb
language plpgsql stable security definer
set search_path = public
as $$
declare
  me uuid := public.require_profile_id();
  changed jsonb;
  game_ids uuid[];
begin
  select
    coalesce(jsonb_agg(to_jsonb(i)) filter (
      where since is null or i.updated_at >= since or m.joined_at >= since), '[]'::jsonb),
    array_agg(distinct i.game_id) filter (
      where since is null or i.updated_at >= since or m.joined_at >= since
        or g.updated_at >= since or parent.updated_at >= since)
  into changed, game_ids
  from public.user_library_items i
  join public.games g on g.id = i.game_id
  left join public.games parent on parent.id = g.parent_game_id
  left join public.group_members m on m.group_id = i.owner_group_id and m.profile_id = me
  where (i.owner_user_id = me or m.profile_id is not null)
    and (since is not null or i.deleted_at is null);

  return jsonb_build_object(
    'cursor', now() - interval '10 seconds',
    'group_ids', coalesce(
      (select jsonb_agg(m.group_id) from public.group_members m where m.profile_id = me), '[]'::jsonb),
    'platforms', (select jsonb_agg(to_jsonb(p) order by p.sort_order) from public.platforms p),
    'items', changed
  ) || private.game_bundle(coalesce(game_ids, '{}'));
end;
$$;

-- Read-only view of someone else's library, without notes or loans.
create function public.list_profile_library(target_profile_id uuid)
returns jsonb
language plpgsql stable security definer
set search_path = public
as $$
declare
  me uuid := public.require_profile_id();
  sees_friends boolean := public.can_view_resource(target_profile_id, 'friends');
  sees_group boolean := public.can_view_resource(target_profile_id, 'group');
  visible jsonb;
  game_ids uuid[];
begin
  select
    coalesce(jsonb_agg(
      to_jsonb(i) - array['notes', 'lent_to_profile_id', 'lent_to_name', 'client_updated_at']
    ), '[]'::jsonb),
    array_agg(distinct i.game_id)
  into visible, game_ids
  from public.user_library_items i
  where i.owner_user_id = target_profile_id and i.deleted_at is null and (
    target_profile_id = me
    or (i.visibility = 'friends' and sees_friends)
    or (i.visibility = 'group' and sees_group)
  );
  return jsonb_build_object('items', visible)
    || private.game_bundle(coalesce(game_ids, '{}'));
end;
$$;

-- ---------------------------------------------------------------------------
-- Phase 0 functions that must know about the new tables
-- ---------------------------------------------------------------------------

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
  -- Loans recorded against the ghost now point to the real person.
  update public.user_library_items i set lent_to_profile_id = me where i.lent_to_profile_id = ghost;
  update public.user_library_items i set owner_user_id = me where i.owner_user_id = ghost;
  delete from public.profiles p where p.id = ghost and p.is_ghost;
  return me;
end;
$$;

create or replace function public.export_my_data()
returns jsonb
language plpgsql stable security definer
set search_path = public
as $$
declare
  me uuid := public.require_profile_id();
begin
  return jsonb_build_object(
    'schema_version', 2,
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
      from public.profiles p where p.is_ghost and p.created_by_profile_id = me), '[]'::jsonb),
    'library_items', coalesce((
      select jsonb_agg(to_jsonb(i) || jsonb_build_object('game', jsonb_build_object(
        'title', g.title, 'kind', g.kind, 'external_ids', g.external_ids
      )) order by i.created_at)
      from public.user_library_items i join public.games g on g.id = i.game_id
      where i.owner_user_id = me), '[]'::jsonb),
    'custom_games', coalesce((
      select jsonb_agg(to_jsonb(g) order by g.created_at)
      from public.games g where g.is_custom and g.created_by_profile_id = me), '[]'::jsonb)
  );
end;
$$;

create or replace function public.delete_my_account()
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
  -- So do custom games that someone else keeps in their library.
  delete from public.games c
  where c.is_custom and c.created_by_profile_id = me and not exists (
    select 1 from public.user_library_items i
    left join public.groups g on g.id = i.owner_group_id
    where i.game_id = c.id and coalesce(i.owner_user_id, g.owner_id) <> me
  );
  delete from auth.users u where u.id = (select auth.uid());
end;
$$;

-- ---------------------------------------------------------------------------
-- Storage: manual covers
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('manual-covers', 'manual-covers', false, 81920, array['image/webp'])
on conflict (id) do update set
  public = excluded.public, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- A cover is as visible as the game that shows it.
create policy manual_covers_select on storage.objects for select to authenticated
  using (
    bucket_id = 'manual-covers' and (
      (storage.foldername(name))[1] = (select public.current_profile_id())::text
      or exists (select 1 from public.games g where g.cover_url = 'manual-covers/' || objects.name)
    )
  );

create policy manual_covers_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'manual-covers'
    and (storage.foldername(name))[1] = (select public.current_profile_id())::text
    and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.webp$'
  );

create policy manual_covers_delete on storage.objects for delete to authenticated
  using (
    bucket_id = 'manual-covers'
    and (storage.foldername(name))[1] = (select public.current_profile_id())::text
  );

-- ---------------------------------------------------------------------------
-- Function privileges. New functions are closed by default since 0002; the revoke
-- repeats it on purpose so this file does not depend on who runs it.
-- ---------------------------------------------------------------------------

revoke execute on all functions in schema private from public, anon, authenticated;

revoke execute on function
  public.upsert_canonical_game(jsonb),
  public.upsert_canonical_games(jsonb),
  public.set_crossplay_matrix(uuid, jsonb),
  public.save_game_translation(uuid, text, text),
  public.admin_update_game(uuid, jsonb),
  public.admin_merge_games(uuid, uuid),
  public.push_library_changes(jsonb, jsonb),
  public.get_library_delta(timestamptz),
  public.list_profile_library(uuid),
  public.claim_ghost_profile(text),
  public.export_my_data(),
  public.delete_my_account()
from public, anon, authenticated;

grant execute on function
  public.upsert_canonical_game(jsonb),
  public.upsert_canonical_games(jsonb),
  public.set_crossplay_matrix(uuid, jsonb),
  public.save_game_translation(uuid, text, text),
  public.admin_update_game(uuid, jsonb),
  public.admin_merge_games(uuid, uuid),
  public.push_library_changes(jsonb, jsonb),
  public.get_library_delta(timestamptz),
  public.list_profile_library(uuid),
  public.claim_ghost_profile(text),
  public.export_my_data(),
  public.delete_my_account()
to authenticated;
