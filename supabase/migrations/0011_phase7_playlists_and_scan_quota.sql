-- GameBox, Phase 7: music for each game and the daily count of photo scans.
-- Contract: docs/SCHEMA.md

-- ---------------------------------------------------------------------------
-- Playlists
-- ---------------------------------------------------------------------------

create table public.game_playlists (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games (id) on delete cascade,
  owner_user_id uuid references public.profiles (id) on delete cascade,
  owner_group_id uuid references public.groups (id) on delete cascade,
  -- Found once on YouTube and shared by everybody, so that nobody spends the quota again.
  is_default_cache boolean not null default false,
  visibility text not null default 'friends' check (visibility in ('friends', 'group', 'private')),
  title text check (char_length(btrim(title)) between 1 and 80),
  spotify_url text check (
    spotify_url ~ '^https://open\.spotify\.com/(playlist|album|track|artist|show|episode)/[A-Za-z0-9]{22}$'),
  youtube_music_url text check (
    youtube_music_url ~ '^https://music\.youtube\.com/(playlist\?list=[A-Za-z0-9_-]{10,64}|watch\?v=[A-Za-z0-9_-]{11})$'
    or youtube_music_url ~ '^https://www\.youtube\.com/playlist\?list=[A-Za-z0-9_-]{10,64}$'),
  melodice_slug text check (
    char_length(melodice_slug) <= 120 and melodice_slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  constraint game_playlists_owner check (
    case when is_default_cache then owner_user_id is null and owner_group_id is null
    else (owner_user_id is not null) <> (owner_group_id is not null) end),
  -- Like a shelf: what belongs to a group is seen by the group and nobody else.
  constraint game_playlists_group check (owner_group_id is null or visibility = 'group')
);

-- One live playlist per game and owner.
create unique index game_playlists_default_key on public.game_playlists (game_id)
  where is_default_cache and deleted_at is null;
create unique index game_playlists_user_key on public.game_playlists (game_id, owner_user_id)
  where owner_user_id is not null and deleted_at is null;
create unique index game_playlists_group_key on public.game_playlists (game_id, owner_group_id)
  where owner_group_id is not null and deleted_at is null;
create index game_playlists_owner_idx on public.game_playlists (owner_user_id);
create index game_playlists_owner_group_idx on public.game_playlists (owner_group_id);

create trigger game_playlists_updated_at before update on public.game_playlists
  for each row execute function public.set_updated_at();

create table public.game_playlist_tracks (
  id uuid primary key default gen_random_uuid(),
  playlist_id uuid not null references public.game_playlists (id) on delete cascade,
  position smallint not null check (position between 0 and 100),
  provider text not null check (provider in ('youtube', 'spotify', 'youtube_music')),
  external_id text not null,
  title text not null check (char_length(btrim(title)) between 1 and 200),
  channel_or_artist text check (char_length(channel_or_artist) <= 200),
  duration_sec int check (duration_sec between 1 and 43200),
  created_at timestamptz not null default now(),
  -- It ends up inside the address of an embedded player.
  constraint game_playlist_tracks_external_id check (
    case provider when 'spotify' then external_id ~ '^[A-Za-z0-9]{22}$'
    else external_id ~ '^[A-Za-z0-9_-]{11}$' end),
  constraint game_playlist_tracks_position_key unique (playlist_id, position),
  constraint game_playlist_tracks_song_key unique (playlist_id, provider, external_id)
);

-- ---------------------------------------------------------------------------
-- Daily counters. Nobody reads them from the API: only the functions below.
-- ---------------------------------------------------------------------------

create table private.daily_limits (
  kind text primary key,
  -- From here on, the person has to confirm. Null when there is nothing to confirm.
  soft_limit int check (soft_limit > 0),
  hard_limit int not null check (hard_limit > 0),
  check (soft_limit <= hard_limit)
);
insert into private.daily_limits (kind, soft_limit, hard_limit) values
  ('shelf_scan', 15, 60),
  ('playlist_cache', null, 40);

create table private.daily_usage (
  profile_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null references private.daily_limits (kind) on delete cascade,
  day date not null,
  used int not null default 0 check (used >= 0),
  primary key (profile_id, kind, day)
);
alter table private.daily_limits enable row level security;
alter table private.daily_usage enable row level security;
revoke all on private.daily_limits, private.daily_usage from public, anon, authenticated;

-- Counts one use unless a limit says otherwise. The row lock keeps parallel calls honest.
create function private.count_daily_use(person uuid, use_kind text, bypass_soft boolean)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  today date := (now() at time zone 'Europe/Madrid')::date;
  limits private.daily_limits;
  so_far int;
  allowed boolean;
begin
  select l.* into strict limits from private.daily_limits l where l.kind = use_kind;
  delete from private.daily_usage u where u.profile_id = person and u.day < today - 30;
  insert into private.daily_usage (profile_id, kind, day) values (person, use_kind, today)
  on conflict do nothing;
  select u.used into so_far from private.daily_usage u
  where u.profile_id = person and u.kind = use_kind and u.day = today for update;

  allowed := so_far < limits.hard_limit
    and (limits.soft_limit is null or so_far < limits.soft_limit or coalesce(bypass_soft, false));
  if allowed then
    update private.daily_usage u set used = u.used + 1
    where u.profile_id = person and u.kind = use_kind and u.day = today;
    so_far := so_far + 1;
  end if;
  return jsonb_build_object(
    'allowed', allowed, 'used', so_far,
    'limit', case when so_far >= limits.hard_limit then limits.hard_limit
      else coalesce(limits.soft_limit, limits.hard_limit) end,
    'can_bypass', not allowed and so_far < limits.hard_limit);
end;
$$;

-- The proxy asks before it spends the shared quota of the vision provider, whose terms leave
-- minors out.
create function public.register_shelf_scan(bypass_soft_limit boolean default false)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  me uuid := public.require_profile_id();
begin
  if private.is_under_18(me) then
    raise exception 'adults_only';
  end if;
  return private.count_daily_use(me, 'shelf_scan', bypass_soft_limit);
end;
$$;

-- ---------------------------------------------------------------------------
-- Access
-- ---------------------------------------------------------------------------

-- YouTube does not let anyone keep its data for more than 30 days. keepalive() runs every four.
create function private.is_fresh_cache(found_at timestamptz)
returns boolean
language sql stable
set search_path = public
as $$
  select found_at > now() - interval '25 days';
$$;

create function private.can_view_playlist(playlist public.game_playlists)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select playlist.deleted_at is null and (
    coalesce(playlist.owner_user_id = public.current_profile_id(), false)
    or (private.can_see_game(playlist.game_id) and case
      when playlist.is_default_cache then private.is_fresh_cache(playlist.created_at)
      when playlist.owner_group_id is not null then public.is_group_member(playlist.owner_group_id)
      else public.can_view_resource(playlist.owner_user_id, playlist.visibility)
    end)
  );
$$;

create function public.my_game_playlist_ids()
returns setof uuid
language sql stable security definer
set search_path = public
as $$
  select p.id from public.game_playlists p where private.can_view_playlist(p);
$$;

alter table public.game_playlists enable row level security;
alter table public.game_playlist_tracks enable row level security;
revoke all on public.game_playlists, public.game_playlist_tracks from public, anon, authenticated;
grant select on public.game_playlists, public.game_playlist_tracks to authenticated;

create policy game_playlists_select on public.game_playlists for select to authenticated
  using (id in (select public.my_game_playlist_ids()));
create policy game_playlist_tracks_select on public.game_playlist_tracks for select to authenticated
  using (playlist_id in (select public.my_game_playlist_ids()));

-- ---------------------------------------------------------------------------
-- RPC
-- ---------------------------------------------------------------------------

-- The constraints of the table say what a good track is; here only the size of the list.
create function private.save_tracks(target_playlist_id uuid, tracks jsonb)
returns void
language plpgsql security definer
set search_path = public
as $$
begin
  if jsonb_typeof(tracks) is distinct from 'array' or jsonb_array_length(tracks) > 100 then
    raise exception 'invalid_playlist';
  end if;
  delete from public.game_playlist_tracks t where t.playlist_id = target_playlist_id;
  insert into public.game_playlist_tracks (
    playlist_id, position, provider, external_id, title, channel_or_artist, duration_sec
  )
  select target_playlist_id, x.at - 1, x.track ->> 'provider', x.track ->> 'external_id',
    btrim(x.track ->> 'title'), nullif(btrim(x.track ->> 'channel_or_artist'), ''),
    (x.track ->> 'duration_sec')::int
  from jsonb_array_elements(tracks) with ordinality x (track, at);
exception
  when integrity_constraint_violation or data_exception then raise exception 'invalid_playlist';
end;
$$;

create function private.playlist_tracks(target_playlist_id uuid)
returns jsonb
language sql stable security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'provider', t.provider, 'external_id', t.external_id, 'title', t.title,
    'channel_or_artist', t.channel_or_artist, 'duration_sec', t.duration_sec) order by t.position), '[]'::jsonb)
  from public.game_playlist_tracks t where t.playlist_id = target_playlist_id;
$$;

-- Everything the caller can play with a game: theirs, of their groups, shared cache and friends.
create function public.get_game_playlists(target_game_id uuid)
returns jsonb
language plpgsql stable security definer
set search_path = public
as $$
declare
  me uuid := public.require_profile_id();
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', p.id, 'game_id', p.game_id, 'owner_group_id', p.owner_group_id,
      'source', case when p.is_default_cache then 'shared' when p.owner_group_id is not null then 'group'
        when p.owner_user_id = me then 'mine' else 'friend' end,
      'owner_name', case when p.owner_group_id is not null
        then (select g.name from public.groups g where g.id = p.owner_group_id)
        else private.shown_name(me, p.owner_user_id) end,
      'visibility', p.visibility, 'title', p.title, 'spotify_url', p.spotify_url,
      'youtube_music_url', p.youtube_music_url, 'melodice_slug', p.melodice_slug,
      'tracks', private.playlist_tracks(p.id), 'updated_at', p.updated_at
    ) order by p.updated_at desc, p.id)
    from public.game_playlists p
    where p.game_id = target_game_id and private.can_view_playlist(p)
  ), '[]'::jsonb);
end;
$$;

-- One playlist per game for me and for each of my groups. As on a shelf, any member edits it.
create function public.save_game_playlist(payload jsonb)
returns uuid
language plpgsql security definer
set search_path = public
as $$
declare
  me uuid := public.require_profile_id();
  incoming public.game_playlists;
  saved_id uuid;
begin
  if jsonb_typeof(payload) is distinct from 'object' then
    raise exception 'invalid_playlist';
  end if;
  begin
    incoming := jsonb_populate_record(null::public.game_playlists, payload - 'tracks');
  exception when data_exception then raise exception 'invalid_playlist';
  end;
  if incoming.game_id is null or not private.can_see_game(incoming.game_id) then
    raise exception 'game_not_found';
  end if;
  if incoming.owner_group_id is not null and not public.is_group_member(incoming.owner_group_id) then
    raise exception 'group_not_found';
  end if;
  incoming.owner_user_id := case when incoming.owner_group_id is null then me end;
  incoming.visibility := case when incoming.owner_group_id is null
    then coalesce(incoming.visibility, 'friends') else 'group' end;

  -- Two devices saving the first playlist of a game at once would collide.
  perform pg_advisory_xact_lock(hashtextextended(
    'playlist ' || incoming.game_id || coalesce(incoming.owner_group_id, me), 0));
  delete from public.game_playlists p
  where p.deleted_at < now() - interval '30 days'
    and (p.owner_user_id = me or p.owner_group_id = incoming.owner_group_id);
  if (select count(*) from public.game_playlists p
      where p.owner_user_id = me or p.owner_group_id = incoming.owner_group_id) >= 2000 then
    raise exception 'too_many_playlists';
  end if;

  begin
    update public.game_playlists p set
      visibility = incoming.visibility, title = nullif(btrim(incoming.title), ''),
      spotify_url = incoming.spotify_url, youtube_music_url = incoming.youtube_music_url,
      melodice_slug = incoming.melodice_slug
    where p.game_id = incoming.game_id and p.deleted_at is null
      and p.owner_user_id is not distinct from incoming.owner_user_id
      and p.owner_group_id is not distinct from incoming.owner_group_id
      and not p.is_default_cache
    returning p.id into saved_id;
    if saved_id is null then
      insert into public.game_playlists (
        game_id, owner_user_id, owner_group_id, visibility, title, spotify_url, youtube_music_url, melodice_slug
      ) values (
        incoming.game_id, incoming.owner_user_id, incoming.owner_group_id, incoming.visibility,
        nullif(btrim(incoming.title), ''), incoming.spotify_url, incoming.youtube_music_url, incoming.melodice_slug
      ) returning id into saved_id;
    end if;
  exception when check_violation then raise exception 'invalid_playlist';
  end;
  perform private.save_tracks(saved_id, payload -> 'tracks');
  return saved_id;
end;
$$;

create function public.delete_game_playlist(playlist_id uuid)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  me uuid := public.require_profile_id();
begin
  -- Idempotent, and says nothing about playlists of others. Only an admin removes a shared one.
  update public.game_playlists p set deleted_at = now()
  where p.id = delete_game_playlist.playlist_id and p.deleted_at is null and (
    p.owner_user_id = me
    or (p.owner_group_id is not null and public.is_group_member(p.owner_group_id))
    or (p.is_default_cache and private.is_admin())
  );
end;
$$;

-- The first one to look for the music of a game leaves it for the rest. Whoever comes later
-- gets that one back: a shared playlist is never overwritten, it only expires.
create function public.cache_default_playlist(target_game_id uuid, tracks jsonb)
returns uuid
language plpgsql security definer
set search_path = public
as $$
declare
  me uuid := public.require_profile_id();
  saved_id uuid;
begin
  if not private.can_see_game(target_game_id) then
    raise exception 'game_not_found';
  end if;
  if jsonb_typeof(tracks) is distinct from 'array' or jsonb_array_length(tracks) not between 1 and 50
    or exists (select 1 from jsonb_array_elements(tracks) x (t) where x.t ->> 'provider' is distinct from 'youtube') then
    raise exception 'invalid_playlist';
  end if;
  delete from public.game_playlists p
  where p.game_id = target_game_id and p.is_default_cache and not private.is_fresh_cache(p.created_at);

  insert into public.game_playlists (game_id, is_default_cache) values (target_game_id, true)
  on conflict (game_id) where is_default_cache and deleted_at is null do nothing
  returning id into saved_id;
  if saved_id is null then
    select p.id into saved_id from public.game_playlists p
    where p.game_id = target_game_id and p.is_default_cache and p.deleted_at is null;
    return saved_id;
  end if;
  if not (private.count_daily_use(me, 'playlist_cache', false) ->> 'allowed')::boolean then
    raise exception 'too_many_playlists';
  end if;
  perform private.save_tracks(saved_id, tracks);
  return saved_id;
end;
$$;

-- Also the broom of what YouTube only lends for 30 days. It still tells nothing to anon.
drop function public.keepalive();
create function public.keepalive()
returns text
language plpgsql security definer
set search_path = public
as $$
begin
  delete from public.game_playlists p
  where p.is_default_cache and not private.is_fresh_cache(p.created_at);
  return 'ok';
end;
$$;

-- ---------------------------------------------------------------------------
-- Functions of other phases that must know about the new tables
-- ---------------------------------------------------------------------------

-- A list for a game that the other side already has would collide, and goes with the source.
create function private.merge_playlists(source_game_id uuid, target_game_id uuid)
returns void
language sql security definer
set search_path = public
as $$
  update public.game_playlists p set game_id = target_game_id
  where p.game_id = source_game_id and p.deleted_at is null and not exists (
    select 1 from public.game_playlists o
    where o.game_id = target_game_id and o.deleted_at is null
      and o.is_default_cache = p.is_default_cache
      and o.owner_user_id is not distinct from p.owner_user_id
      and o.owner_group_id is not distinct from p.owner_group_id);
$$;

create function private.claim_playlists(ghost uuid, person uuid)
returns void
language sql security definer
set search_path = public
as $$
  update public.game_playlists p set owner_user_id = person
  where p.owner_user_id = ghost and not exists (
    select 1 from public.game_playlists o
    where o.game_id = p.game_id and o.owner_user_id = person and o.deleted_at is null);
$$;

-- As in 0008, plus the music.
create or replace function public.admin_merge_games(source_game_id uuid, target_game_id uuid)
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
  perform private.lock_game_history(least(source_game_id, target_game_id));
  perform private.lock_game_history(greatest(source_game_id, target_game_id));
  update public.play_sessions s set game_id = target_game_id where s.game_id = source_game_id;
  update public.achievements a set game_id = target_game_id where a.game_id = source_game_id;
  perform private.rebuild_ratings(target_game_id, '-infinity', array(
    select r.profile_id from public.player_ratings r
    where r.game_id in (source_game_id, target_game_id)));
  update public.game_translations t set game_id = target_game_id
  where t.game_id = source_game_id and not exists (
    select 1 from public.game_translations o where o.game_id = target_game_id and o.lang = t.lang);
  if not exists (select 1 from public.game_crossplay_matrix m where m.game_id = target_game_id) then
    update public.game_crossplay_matrix m set game_id = target_game_id
    where m.game_id = source_game_id;
  end if;
  perform private.merge_playlists(source_game_id, target_game_id);
  delete from public.games g where g.id = source_game_id;
  update public.games g set
    external_ids = case when g.is_custom then g.external_ids else source_ids || g.external_ids end,
    updated_at = now()
  where g.id = target_game_id;
end;
$$;

-- As in 0010, plus the music. The check of H1 is the same.
create or replace function public.claim_ghost_profile(claim_code text)
returns uuid
language plpgsql security definer
set search_path = public
as $$
declare
  me uuid := public.require_profile_id();
  ghost uuid;
  played record;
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
  update public.tinder_rooms r
  set selected_library_profile_ids = array_replace(r.selected_library_profile_ids, ghost, me)
  where ghost = any (r.selected_library_profile_ids);

  -- History. If both played the same match they were two people, so the ghost stays as a guest.
  -- The devices of the others must learn who it was.
  update public.play_sessions s set updated_at = now()
  where s.id in (select p.session_id from public.session_participants p where p.profile_id = ghost);
  for played in
    select s.game_id, min(s.played_at) as since
    from public.session_participants p join public.play_sessions s on s.id = p.session_id
    where p.profile_id = ghost group by s.game_id order by s.game_id
  loop
    perform private.lock_game_history(played.game_id);
    update public.session_participants p set
      profile_id = null, elo_before = null, elo_after = null,
      guest_name = (select g.display_name from public.profiles g where g.id = ghost)
    from public.play_sessions s
    where s.id = p.session_id and s.game_id = played.game_id and p.profile_id = ghost and exists (
      select 1 from public.session_participants x where x.session_id = s.id and x.profile_id = me);
    update public.session_participants p set profile_id = me
    from public.play_sessions s
    where s.id = p.session_id and s.game_id = played.game_id and p.profile_id = ghost;
    -- Adds the matches of both up, in order, instead of choosing one of the two ratings.
    perform private.rebuild_ratings(played.game_id, played.since, array[me]);
  end loop;
  insert into public.user_achievements as mine (profile_id, achievement_id, unlocked_at, source_session_id)
  select me, u.achievement_id, u.unlocked_at, u.source_session_id
  from public.user_achievements u where u.profile_id = ghost
  on conflict (profile_id, achievement_id) do update
  set unlocked_at = least(mine.unlocked_at, excluded.unlocked_at);

  perform private.claim_hangouts(ghost, me);
  perform private.claim_playlists(ghost, me);
  delete from public.profiles p where p.id = ghost and p.is_ghost;
  return me;
end;
$$;

alter function public.export_my_data() set schema private;
alter function private.export_my_data() rename to export_until_phase6;

create function public.export_my_data()
returns jsonb
language plpgsql stable security definer
set search_path = public
as $$
declare
  me uuid := public.require_profile_id();
begin
  return private.export_until_phase6() || jsonb_build_object(
    'schema_version', 6,
    'game_playlists', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id, 'game_id', p.game_id, 'game', g.title, 'title', p.title, 'visibility', p.visibility,
        'spotify_url', p.spotify_url, 'youtube_music_url', p.youtube_music_url,
        'melodice_slug', p.melodice_slug, 'tracks', private.playlist_tracks(p.id),
        'created_at', p.created_at, 'updated_at', p.updated_at) order by p.created_at)
      from public.game_playlists p join public.games g on g.id = p.game_id
      where p.owner_user_id = me and p.deleted_at is null), '[]'::jsonb),
    'daily_usage', coalesce((
      select jsonb_agg(jsonb_build_object('kind', u.kind, 'day', u.day, 'used', u.used) order by u.day, u.kind)
      from private.daily_usage u where u.profile_id = me), '[]'::jsonb)
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Function privileges
-- ---------------------------------------------------------------------------

revoke execute on all functions in schema private from public, anon, authenticated;

revoke execute on function
  public.register_shelf_scan(boolean),
  public.my_game_playlist_ids(),
  public.get_game_playlists(uuid),
  public.save_game_playlist(jsonb),
  public.delete_game_playlist(uuid),
  public.cache_default_playlist(uuid, jsonb),
  public.admin_merge_games(uuid, uuid),
  public.claim_ghost_profile(text),
  public.export_my_data(),
  public.keepalive()
from public, anon, authenticated;

grant execute on function
  public.register_shelf_scan(boolean),
  public.my_game_playlist_ids(),
  public.get_game_playlists(uuid),
  public.save_game_playlist(jsonb),
  public.delete_game_playlist(uuid),
  public.cache_default_playlist(uuid, jsonb),
  public.admin_merge_games(uuid, uuid),
  public.claim_ghost_profile(text),
  public.export_my_data()
to authenticated;
grant execute on function public.keepalive() to anon, authenticated;
