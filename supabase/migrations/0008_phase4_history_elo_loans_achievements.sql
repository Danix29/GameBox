-- GameBox, Phase 4: match history, Elo, loans, achievements and notifications.
-- Contract: docs/SCHEMA.md
-- Clients never write these tables directly: every write goes through the RPCs below.

-- ---------------------------------------------------------------------------
-- Phase 3 audit: M1, M2 and L1
-- ---------------------------------------------------------------------------

create or replace function private.lock_tinder_room(target_room_id uuid, host_only boolean default false)
returns public.tinder_rooms
language plpgsql security definer
set search_path = public
as $$
declare
  me uuid := public.require_profile_id();
  room public.tinder_rooms;
  current_status text;
begin
  select r.* into room from public.tinder_rooms r where r.id = target_room_id for update;
  if room.id is null or room.id not in (select public.my_tinder_room_ids()) then
    raise exception 'room_not_found';
  end if;
  if host_only and room.host_profile_id <> me then
    raise exception 'host_only';
  end if;
  current_status := private.tinder_status(room.status, room.expires_at);
  if current_status <> room.status then
    update public.tinder_rooms r set status = current_status where r.id = room.id
    returning r.* into room;
    if current_status = 'cancelled' then
      update public.tinder_filter_proposals p set status = 'expired', resolved_at = now()
      where p.room_id = room.id and p.status = 'open';
    end if;
  end if;
  return room;
end;
$$;

create or replace function public.vote_tinder_filter_proposal(proposal_id uuid, approve boolean)
returns text
language plpgsql security definer
set search_path = public
as $$
declare
  me uuid := public.require_profile_id();
  target_room_id uuid;
  room public.tinder_rooms;
  proposal public.tinder_filter_proposals;
  outcome text;
begin
  select p.room_id into target_room_id from public.tinder_filter_proposals p
  where p.id = vote_tinder_filter_proposal.proposal_id;
  room := private.lock_tinder_room(target_room_id);
  if room.status not in ('configuring', 'swiping', 'tiebreak') then
    raise exception 'voting_closed';
  end if;
  select p.* into proposal from public.tinder_filter_proposals p
  where p.id = vote_tinder_filter_proposal.proposal_id for update;
  if proposal.status <> 'open' or proposal.created_at <= now() - interval '1 day' then
    raise exception 'proposal_closed';
  end if;
  insert into public.tinder_proposal_votes (proposal_id, voter_profile_id, approve)
  values (proposal.id, me, vote_tinder_filter_proposal.approve)
  on conflict on constraint tinder_proposal_votes_pkey
  do update set approve = excluded.approve, created_at = now();
  outcome := private.resolve_tinder_proposal(proposal.id);
  perform private.notify_tinder_room(target_room_id);
  return outcome;
end;
$$;

create or replace function private.save_tinder_settings(
  target_room_id uuid, library_profile_ids uuid[], library_group_ids uuid[], filters jsonb,
  threshold_pct int, vetoes int, guests jsonb
)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  me uuid := public.require_profile_id();
begin
  if coalesce(cardinality(library_profile_ids), 0) + coalesce(cardinality(library_group_ids), 0) = 0 then
    raise exception 'no_libraries';
  end if;
  if cardinality(library_profile_ids) > 50 or cardinality(library_group_ids) > 20
    or jsonb_typeof(guests) is distinct from 'array' or jsonb_array_length(guests) > 10 then
    raise exception 'invalid_batch';
  end if;
  if (
    select count(*) from public.tinder_room_participants p
    where p.room_id = target_room_id and p.profile_id is not null
  ) + jsonb_array_length(guests) > 20 then
    raise exception 'room_full';
  end if;
  if exists (
    select 1 from unnest(library_profile_ids) x (id)
    where x.id is null or not (
      public.can_view_resource(x.id, 'friends') or public.can_view_resource(x.id, 'group')
    )
  ) or exists (
    select 1 from unnest(library_group_ids) x (id)
    where x.id is null or not public.is_group_member(x.id)
  ) then
    raise exception 'library_not_available';
  end if;

  delete from public.tinder_room_participants p
  where p.room_id = target_room_id and p.guest_name is not null;
  insert into public.tinder_room_participants (room_id, guest_name, age_tier, experience_level)
  select target_room_id, coalesce(btrim(x.name), ''), coalesce(x.age_tier, 'unknown'),
    coalesce(x.experience_level, 3)
  from jsonb_to_recordset(guests) x (name text, age_tier text, experience_level smallint);

  if not private.can_apply_tinder_patch(target_room_id, me, private.check_tinder_filters(filters)) then
    raise exception 'parental_locked';
  end if;
  update public.tinder_rooms r set
    selected_library_profile_ids = coalesce(library_profile_ids, '{}'),
    selected_library_group_ids = coalesce(library_group_ids, '{}'),
    active_filters = filters, match_threshold_pct = threshold_pct, vetoes_per_player = vetoes
  where r.id = target_room_id;
end;
$$;

create or replace function public.publish_tinder_deck(room_id uuid, deck_version int, game_ids uuid[])
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  room public.tinder_rooms := private.lock_tinder_room(publish_tinder_deck.room_id);
  hides_mature boolean;
  deck uuid[];
begin
  if room.status <> 'swiping' then
    raise exception 'voting_closed';
  end if;
  if room.deck_version is distinct from publish_tinder_deck.deck_version then
    raise exception 'deck_outdated';
  end if;
  if room.deck_ready then
    return;
  end if;
  if coalesce(cardinality(game_ids), 0) > 5000 then
    raise exception 'invalid_batch';
  end if;
  hides_mature := coalesce(
    (room.active_filters ->> 'parentalFilter')::boolean, private.tinder_has_minor(room.id));

  select coalesce(array_agg(d.id order by d.position), '{}') into deck
  from (
    select x.id, min(x.position) as position
    from unnest(game_ids) with ordinality x (id, position) group by x.id
  ) d
  join public.games g on g.id = d.id
  where g.id in (select c.game_id from private.tinder_copies(room.id) c)
    -- An expansion that needs its base game is not something to play tonight.
    and g.standalone_playable
    and not (hides_mature and (coalesce(g.pegi_rating, 0) >= 16 or coalesce(g.min_age, 0) >= 16))
    and not exists (
      select 1 from public.tinder_votes v
      where v.room_id = room.id and v.game_id = g.id and v.vote = 'veto'
    );

  update public.tinder_votes v set deck_version = room.deck_version
  where v.room_id = room.id and v.game_id = any (deck) and v.deck_version <> room.deck_version;
  update public.tinder_rooms r set deck_game_ids = deck, deck_ready = true where r.id = room.id;
  -- Votes that came along may already be enough.
  perform private.settle_tinder_room(room.id);
  perform private.notify_tinder_room(room.id);
end;
$$;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.play_sessions (
  id uuid primary key default gen_random_uuid(),
  -- Made on the device: sending the same match twice never records it twice.
  client_id uuid not null,
  game_id uuid not null references public.games (id) on delete cascade,
  group_id uuid references public.groups (id) on delete set null,
  created_by_profile_id uuid not null references public.profiles (id) on delete cascade,
  played_at timestamptz not null default now(),
  duration_actual_min smallint check (duration_actual_min between 1 and 1440),
  difficulty_level text check (char_length(btrim(difficulty_level)) between 1 and 60),
  is_coop boolean not null default false,
  coop_won boolean,
  notes text check (char_length(notes) <= 2000),
  visibility text not null default 'friends' check (visibility in ('friends', 'group', 'private')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  constraint play_sessions_coop_result check (is_coop or coop_won is null)
);
create unique index play_sessions_client_key
  on public.play_sessions (created_by_profile_id, client_id);
create index play_sessions_game_idx on public.play_sessions (game_id, played_at, id);
create index play_sessions_group_idx on public.play_sessions (group_id, game_id);

create table public.session_participants (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.play_sessions (id) on delete cascade,
  profile_id uuid references public.profiles (id) on delete cascade,
  guest_name text check (char_length(btrim(guest_name)) between 1 and 40),
  rank smallint check (rank >= 1),
  score numeric(12, 2),
  is_winner boolean not null default false,
  faction_or_role text check (char_length(btrim(faction_or_role)) between 1 and 60),
  fun_rating smallint check (fun_rating between 1 and 5),
  perceived_weight numeric(3, 2) check (perceived_weight between 1.0 and 5.0),
  elo_before integer,
  elo_after integer,
  -- They had the game waiting in their backlog when the match was recorded.
  rescued_backlog boolean not null default false,
  constraint session_participants_one_identity
    check ((profile_id is not null) <> (guest_name is not null))
);
create unique index session_participants_profile_key
  on public.session_participants (session_id, profile_id) where profile_id is not null;
create index session_participants_session_idx on public.session_participants (session_id);
create index session_participants_profile_idx on public.session_participants (profile_id);

-- Always derived from the matches, never edited: see private.rebuild_ratings().
-- `games_played` and `wins` count competitive matches; cooperative ones have their own columns.
create table public.player_ratings (
  profile_id uuid not null references public.profiles (id) on delete cascade,
  game_id uuid not null references public.games (id) on delete cascade,
  elo integer not null default 1000,
  games_played int not null default 0,
  wins int not null default 0,
  coop_played int not null default 0,
  coop_wins int not null default 0,
  current_win_streak int not null default 0,
  best_win_streak int not null default 0,
  updated_at timestamptz not null default now(),
  primary key (profile_id, game_id)
);
create index player_ratings_game_idx on public.player_ratings (game_id);

create table public.borrow_requests (
  id uuid primary key default gen_random_uuid(),
  library_item_id uuid not null references public.user_library_items (id) on delete cascade,
  lender_profile_id uuid references public.profiles (id) on delete cascade,
  lender_group_id uuid references public.groups (id) on delete cascade,
  requester_profile_id uuid not null references public.profiles (id) on delete cascade,
  status text not null default 'requested' check (status in (
    'requested', 'approved', 'rejected', 'handed_over', 'returned', 'cancelled'
  )),
  previous_item_status text,
  due_date date,
  notes text check (char_length(notes) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint borrow_requests_one_lender
    check ((lender_profile_id is not null) <> (lender_group_id is not null))
);
create unique index borrow_requests_open_key
  on public.borrow_requests (library_item_id, requester_profile_id)
  where status in ('requested', 'approved', 'handed_over');
-- A copy can only be in one place at a time.
create unique index borrow_requests_handed_over_key
  on public.borrow_requests (library_item_id) where status = 'handed_over';
create index borrow_requests_lender_idx on public.borrow_requests (lender_profile_id);
create index borrow_requests_lender_group_idx on public.borrow_requests (lender_group_id);
create index borrow_requests_requester_idx on public.borrow_requests (requester_profile_id);

create table public.achievements (
  id uuid primary key default gen_random_uuid(),
  slug text unique,
  scope text not null check (scope in ('global', 'board', 'video', 'game_specific')),
  -- Null in a built-in `game_specific` one: it counts the best game of each person.
  game_id uuid references public.games (id) on delete cascade,
  group_id uuid references public.groups (id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 60),
  description text not null check (char_length(btrim(description)) between 1 and 200),
  icon text not null check (char_length(icon) between 1 and 16),
  tier text not null check (tier in ('bronze', 'silver', 'gold', 'platinum')),
  rule_json jsonb not null,
  is_builtin boolean not null default false,
  created_by_profile_id uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint achievements_custom_is_bound
    check (is_builtin or game_id is not null or group_id is not null)
);
create index achievements_game_idx on public.achievements (game_id);
create index achievements_group_idx on public.achievements (group_id);
create index achievements_created_by_idx on public.achievements (created_by_profile_id);

create table public.user_achievements (
  profile_id uuid not null references public.profiles (id) on delete cascade,
  achievement_id uuid not null references public.achievements (id) on delete cascade,
  unlocked_at timestamptz not null default now(),
  source_session_id uuid references public.play_sessions (id) on delete set null,
  primary key (profile_id, achievement_id)
);
create index user_achievements_achievement_idx on public.user_achievements (achievement_id);
create index user_achievements_session_idx on public.user_achievements (source_session_id);

create table public.notification_inbox (
  id uuid primary key default gen_random_uuid(),
  recipient_profile_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in (
    'friend_request', 'tinder_invite', 'tinder_match', 'borrow_request', 'borrow_update',
    'borrow_due', 'achievement', 'session_logged'
  )),
  title text not null,
  body text not null,
  payload jsonb not null default '{}' check (jsonb_typeof(payload) = 'object'),
  read_at timestamptz,
  pushed_at timestamptz,
  created_at timestamptz not null default now()
);
create index notification_inbox_recipient_idx
  on public.notification_inbox (recipient_profile_id, created_at desc);
create index notification_inbox_pending_idx
  on public.notification_inbox (created_at) where pushed_at is null;

create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  -- Only the push services of the browsers: the server sends a request to this address.
  endpoint text not null check (
    char_length(endpoint) <= 1000 and endpoint ~ (
      '^https://(fcm\.googleapis\.com|jmt17\.google\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com'
      || '|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*notify\.windows\.com)/')
  ),
  p256dh text not null check (p256dh ~ '^[A-Za-z0-9_-]{87}$'),
  auth text not null check (auth ~ '^[A-Za-z0-9_-]{22}$'),
  prefs jsonb not null
    default '{"tinder": true, "borrows": true, "friends": true, "achievements": true}'
    check (
      jsonb_typeof(prefs) = 'object'
      and prefs - array['tinder', 'borrows', 'friends', 'achievements'] = '{}'::jsonb
      and jsonb_typeof(prefs -> 'tinder') is not distinct from 'boolean'
      and jsonb_typeof(prefs -> 'borrows') is not distinct from 'boolean'
      and jsonb_typeof(prefs -> 'friends') is not distinct from 'boolean'
      and jsonb_typeof(prefs -> 'achievements') is not distinct from 'boolean'
    ),
  user_agent text check (char_length(user_agent) <= 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (profile_id, endpoint)
);

create trigger play_sessions_updated_at before update on public.play_sessions
  for each row execute function public.set_updated_at();
create trigger borrow_requests_updated_at before update on public.borrow_requests
  for each row execute function public.set_updated_at();
create trigger push_subscriptions_updated_at before update on public.push_subscriptions
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Access
-- ---------------------------------------------------------------------------

-- Matches the caller may see. `private` belongs only to whoever wrote it down, even if others
-- played. Nothing passes a block with the author. Everyone who played sees the match, and
-- otherwise it follows can_view_resource(), but `group` always means the group of the match.
create function public.my_play_session_ids()
returns setof uuid
language sql stable security definer
set search_path = public
as $$
  with me as materialized (select public.current_profile_id() as id),
  reachable as (
    select s.id, s.created_by_profile_id
    from me join public.session_participants p on p.profile_id = me.id
    join public.play_sessions s on s.id = p.session_id
    where s.deleted_at is null and s.visibility <> 'private'
    union
    select s.id, s.created_by_profile_id
    from me
    join public.friendships f on f.status = 'accepted' and me.id in (f.requester_id, f.addressee_id)
    join public.play_sessions s on s.created_by_profile_id =
      case when f.requester_id = me.id then f.addressee_id else f.requester_id end
    where s.deleted_at is null and s.visibility = 'friends'
    union
    select s.id, s.created_by_profile_id
    from me
    join public.group_members m on m.profile_id = me.id
    join public.play_sessions s on s.group_id = m.group_id
    join public.group_members author
      on author.group_id = s.group_id and author.profile_id = s.created_by_profile_id
    where s.deleted_at is null and s.visibility = 'group'
  )
  select s.id from me join public.play_sessions s on s.created_by_profile_id = me.id
  where s.deleted_at is null
  union
  select r.id from me cross join reachable r
  where r.created_by_profile_id = me.id
    or not private.is_blocked(me.id, r.created_by_profile_id);
$$;

alter table public.play_sessions enable row level security;
alter table public.session_participants enable row level security;
alter table public.player_ratings enable row level security;
alter table public.borrow_requests enable row level security;
alter table public.achievements enable row level security;
alter table public.user_achievements enable row level security;
alter table public.notification_inbox enable row level security;
alter table public.push_subscriptions enable row level security;

revoke all on
  public.play_sessions, public.session_participants, public.player_ratings, public.borrow_requests,
  public.achievements, public.user_achievements, public.notification_inbox,
  public.push_subscriptions
from public, anon, authenticated;

-- notes and client_id are left out: get_play_history() gives them to those who may read them.
grant select (
  id, game_id, group_id, created_by_profile_id, played_at, duration_actual_min, difficulty_level,
  is_coop, coop_won, visibility, created_at, updated_at, deleted_at
) on public.play_sessions to authenticated;
-- rescued_backlog would tell what a private library contains.
grant select (
  id, session_id, profile_id, guest_name, rank, score, is_winner, faction_or_role, fun_rating,
  perceived_weight, elo_before, elo_after
) on public.session_participants to authenticated;
grant select on public.player_ratings, public.borrow_requests, public.user_achievements,
  public.notification_inbox to authenticated;
grant select (
  id, slug, scope, game_id, group_id, title, description, icon, tier, rule_json, is_builtin,
  created_at
) on public.achievements to authenticated;
-- The keys of a subscription never come back, not even to their owner.
grant select (id, profile_id, endpoint, prefs, user_agent, created_at, updated_at)
  on public.push_subscriptions to authenticated;

create policy play_sessions_select on public.play_sessions for select to authenticated
  using (id in (select public.my_play_session_ids()));

create policy session_participants_select on public.session_participants
  for select to authenticated using (session_id in (select public.my_play_session_ids()));

-- Whoever may see a person may see their ratings: the subquery runs under profiles_select.
create policy player_ratings_select on public.player_ratings for select to authenticated
  using (exists (select 1 from public.profiles p where p.id = player_ratings.profile_id));

create policy borrow_requests_select on public.borrow_requests for select to authenticated
  using (
    requester_profile_id = (select public.current_profile_id())
    or lender_profile_id = (select public.current_profile_id())
    or (lender_group_id is not null and public.is_group_member(lender_group_id))
  );

create policy achievements_select on public.achievements for select to authenticated
  using (
    is_builtin
    or (group_id is null and created_by_profile_id = (select public.current_profile_id()))
    or (group_id is not null and public.is_group_member(group_id))
  );

create policy user_achievements_select on public.user_achievements for select to authenticated
  using (profile_id = (select public.current_profile_id()));

create policy notification_inbox_select on public.notification_inbox for select to authenticated
  using (recipient_profile_id = (select public.current_profile_id()));

create policy push_subscriptions_select on public.push_subscriptions for select to authenticated
  using (profile_id = (select public.current_profile_id()));

-- Private channel `inbox:<profile id>`. It says that something arrived, never what.
create policy inbox_receive on realtime.messages for select to authenticated
  using (
    extension = 'broadcast'
    and (select realtime.topic()) = 'inbox:' || (select public.current_profile_id())
  );

-- ---------------------------------------------------------------------------
-- Notifications
-- ---------------------------------------------------------------------------

create function private.shown_name(viewer uuid, person uuid)
returns text
language sql stable security definer
set search_path = public
as $$
  select case
    when p.id is distinct from viewer
      and (p.privacy_default = 'private' or private.is_blocked(viewer, p.id)) then p.username
    else p.display_name
  end
  from public.profiles p where p.id = person;
$$;

-- The only way into an inbox. `actor` is null for what the app itself says. Nobody hears from
-- someone they have a block with, and repeating an action does not repeat the notice that day.
create function private.enqueue_notification(
  recipient uuid, actor uuid, notice_kind text, notice_title text, notice_body text,
  details jsonb default '{}'
)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  full_payload jsonb := details || case
    when actor is null then '{}'::jsonb else jsonb_build_object('actor_id', actor) end;
begin
  if recipient is null or recipient = actor
    or (actor is not null and private.is_blocked(recipient, actor))
    or not exists (select 1 from public.profiles p where p.id = recipient and not p.is_ghost)
    or exists (
      select 1 from public.notification_inbox n
      where n.recipient_profile_id = recipient and n.kind = notice_kind
        and n.payload = full_payload and n.created_at > now() - interval '1 day'
    ) then
    return;
  end if;
  insert into public.notification_inbox (recipient_profile_id, kind, title, body, payload)
  values (recipient, notice_kind, left(notice_title, 120), left(notice_body, 300), full_payload);
  delete from public.notification_inbox n
  where n.recipient_profile_id = recipient and n.created_at < now() - interval '90 days';
  perform realtime.send('{}'::jsonb, 'inbox', 'inbox:' || recipient, true);
end;
$$;

create function private.notify_friendship()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  if new.status = 'pending' then
    perform private.enqueue_notification(new.addressee_id, new.requester_id, 'friend_request',
      'Nueva solicitud de amistad',
      private.shown_name(new.addressee_id, new.requester_id) || ' quiere añadirte a sus amistades.');
  elsif new.status = 'accepted' and tg_op = 'UPDATE' then
    perform private.enqueue_notification(new.requester_id, new.addressee_id, 'friend_request',
      'Solicitud aceptada',
      private.shown_name(new.requester_id, new.addressee_id) || ' ha aceptado tu solicitud.',
      '{"accepted": true}');
  elsif new.status = 'blocked' then
    -- What was only agreed is off, and neither keeps notices about the other. A game already
    -- handed over stays on the list: it still has to come back.
    update public.borrow_requests b set status = 'cancelled'
    where b.status in ('requested', 'approved') and (
      (b.requester_profile_id = new.requester_id and b.lender_profile_id = new.addressee_id)
      or (b.requester_profile_id = new.addressee_id and b.lender_profile_id = new.requester_id));
    delete from public.notification_inbox n
    where (n.recipient_profile_id = new.requester_id and n.payload ->> 'actor_id' = new.addressee_id::text)
      or (n.recipient_profile_id = new.addressee_id and n.payload ->> 'actor_id' = new.requester_id::text);
  end if;
  return null;
end;
$$;

create trigger friendships_notify after insert or update of status on public.friendships
  for each row execute function private.notify_friendship();

create function private.notify_tinder_event()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    perform private.enqueue_notification(m.profile_id, new.host_profile_id, 'tinder_invite',
      'Sala Tinder en ' || g.name,
      private.shown_name(m.profile_id, new.host_profile_id) || ' ha abierto una sala para elegir juego.',
      jsonb_build_object('room_id', new.id, 'code', new.code))
    from public.groups g join public.group_members m on m.group_id = g.id
    where g.id = new.group_id;
  else
    perform private.enqueue_notification(p.profile_id, null, 'tinder_match',
      '¡Match! ' || g.title, 'Ya hay juego: toca ' || g.title || '.',
      jsonb_build_object('room_id', new.id, 'game_id', g.id))
    from public.tinder_room_participants p
    join public.games g on g.id = new.matched_game_id
    where p.room_id = new.id and p.profile_id is distinct from public.current_profile_id();
  end if;
  return null;
end;
$$;

create trigger tinder_rooms_notify_invite after insert on public.tinder_rooms
  for each row when (new.group_id is not null) execute function private.notify_tinder_event();
create trigger tinder_rooms_notify_match after update of status on public.tinder_rooms
  for each row when (
    new.status = 'finished' and old.status <> 'finished' and new.matched_game_id is not null
  ) execute function private.notify_tinder_event();

create function public.mark_notifications_read(notification_ids uuid[] default null)
returns void
language sql volatile security definer
set search_path = public
as $$
  update public.notification_inbox n set read_at = now()
  where n.recipient_profile_id = public.require_profile_id() and n.read_at is null
    and (notification_ids is null or n.id = any (notification_ids));
$$;

-- ---------------------------------------------------------------------------
-- Ratings and group averages
-- ---------------------------------------------------------------------------

-- Writers of matches of the same game go one after another, so averages and Elo are always
-- worked out on settled data.
create function private.lock_game_history(target_game_id uuid)
returns void
language sql volatile security definer
set search_path = public
as $$
  select pg_advisory_xact_lock(hashtextextended('play:' || target_game_id, 0));
$$;

-- A private match never counts here: the average would tell that it exists.
create function private.refresh_group_averages(target_group_id uuid, target_game_id uuid)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  matches int;
begin
  -- Also runs while a group or a game is being deleted.
  if not exists (select 1 from public.groups g where g.id = target_group_id)
    or not exists (select 1 from public.games g where g.id = target_game_id) then
    return;
  end if;
  perform private.lock_game_history(target_game_id);
  select count(*) into matches from public.play_sessions s
  where s.group_id = target_group_id and s.game_id = target_game_id
    and s.deleted_at is null and s.visibility <> 'private';
  if matches = 0 then
    delete from public.game_community_overrides o
    where o.group_id = target_group_id and o.game_id = target_game_id;
    return;
  end if;
  insert into public.game_community_overrides as o
    (group_id, game_id, avg_duration_min, avg_weight, sample_count)
  select target_group_id, target_game_id,
    (select round(avg(s.duration_actual_min)) from public.play_sessions s
      where s.group_id = target_group_id and s.game_id = target_game_id
        and s.deleted_at is null and s.visibility <> 'private'),
    (select round(avg(p.perceived_weight), 2)
      from public.play_sessions s join public.session_participants p on p.session_id = s.id
      where s.group_id = target_group_id and s.game_id = target_game_id
        and s.deleted_at is null and s.visibility <> 'private'),
    matches
  on conflict (group_id, game_id) do update set
    avg_duration_min = excluded.avg_duration_min, avg_weight = excluded.avg_weight,
    sample_count = excluded.sample_count
  where (o.avg_duration_min, o.avg_weight, o.sample_count)
    is distinct from (excluded.avg_duration_min, excluded.avg_weight, excluded.sample_count);
end;
$$;

-- Elo of one match between the people with a profile. Every pair counts as a duel and the sum is
-- shared out, so a table of six moves as many points as a table of two. Returns whose rating
-- after the match has changed. Mirrors calculateMultiplayerElo() in packages/core.
create function private.rate_session(target_session_id uuid)
returns uuid[]
language plpgsql security definer
set search_path = public
as $$
declare
  match public.play_sessions;
  is_rated boolean;
  changed uuid[];
begin
  select s.* into match from public.play_sessions s where s.id = target_session_id;
  select match.deleted_at is null and match.visibility <> 'private' and not match.is_coop
    and count(p.profile_id) >= 2 and bool_or(p.rank is not null or p.is_winner)
  into is_rated
  from public.session_participants p where p.session_id = match.id;

  with players as (
    select p.id, p.profile_id,
      -- Without a rank, winning is first and the rest share the last place.
      coalesce(p.rank::int, case when p.is_winner then 1 else 100000 end) as place,
      coalesce((
        select q.elo_after
        from public.session_participants q join public.play_sessions s on s.id = q.session_id
        where q.profile_id = p.profile_id and q.elo_after is not null and s.game_id = match.game_id
          and (s.played_at, s.id) < (match.played_at, match.id)
        order by s.played_at desc, s.id desc limit 1
      ), 1000) as before
    from public.session_participants p
    where is_rated and p.session_id = match.id and p.profile_id is not null
  ), duels as (
    select a.id, a.before, 32.0::float8 / count(*) * sum(
      case when a.place < b.place then 1 when a.place = b.place then 0.5 else 0 end::float8
      - 1 / (1 + power(10::float8, (b.before - a.before) / 400.0::float8))
    ) as delta
    from players a join players b on b.id <> a.id
    group by a.id, a.before
  ), rated as (
    -- Rounds halves away from zero, as the client does.
    select d.id, d.before, d.before + (sign(d.delta) * floor(abs(d.delta) + 0.5))::int as after
    from duels d
  ), old as (
    select p.id, p.profile_id, p.elo_before, p.elo_after, r.before, r.after
    from public.session_participants p left join rated r on r.id = p.id
    where p.session_id = match.id and p.profile_id is not null
      and (p.elo_before, p.elo_after) is distinct from (r.before, r.after)
  ), written as (
    update public.session_participants p set elo_before = o.before, elo_after = o.after
    from old o where p.id = o.id
  )
  select array_agg(o.profile_id) filter (where o.elo_after is distinct from o.after)
  into changed from old o;

  if changed is not null then
    -- So that every device downloads it again.
    update public.play_sessions s set updated_at = now() where s.id = match.id;
  end if;
  return coalesce(changed, '{}');
end;
$$;

-- Elo depends on the order of the matches, and one can arrive days late or change. Follows, from
-- that moment on, only the matches of the people whose rating is moving.
create function private.rebuild_ratings(target_game_id uuid, since timestamptz, players uuid[])
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  affected uuid[] := players;
  position_at timestamptz := since;
  position_id uuid := '00000000-0000-0000-0000-000000000000';
begin
  if coalesce(cardinality(players), 0) = 0
    or not exists (select 1 from public.games g where g.id = target_game_id) then
    return;
  end if;
  loop
    select s.played_at, s.id into position_at, position_id
    from public.play_sessions s
    where s.game_id = target_game_id and s.deleted_at is null and not s.is_coop
      and s.visibility <> 'private' and (s.played_at, s.id) > (position_at, position_id)
      and exists (
        select 1 from public.session_participants p
        where p.session_id = s.id and p.profile_id = any (affected))
    order by s.played_at, s.id limit 1;
    exit when not found;
    affected := array(
      select distinct x from unnest(affected || private.rate_session(position_id)) x);
  end loop;

  delete from public.player_ratings r
  where r.game_id = target_game_id and r.profile_id = any (affected);
  insert into public.player_ratings (
    profile_id, game_id, elo, games_played, wins, coop_played, coop_wins, current_win_streak,
    best_win_streak
  )
  with played as (
    select p.profile_id, s.id, s.played_at, s.is_coop, coalesce(s.coop_won, false) as coop_won,
      p.is_winner, p.elo_after,
      not s.is_coop and (
        select count(*) from public.session_participants x where x.session_id = s.id
      ) >= 2 as is_versus
    from public.session_participants p
    join public.play_sessions s on s.id = p.session_id
    join public.profiles o on o.id = p.profile_id
    where p.profile_id = any (affected) and s.game_id = target_game_id
      and s.deleted_at is null and s.visibility <> 'private'
  ), streaks as (
    -- Every win carries the number of defeats before it: equal numbers are the same streak.
    select v.profile_id, v.lost, count(*) filter (where v.is_winner) as length
    from (
      select p.*, count(*) filter (where not p.is_winner)
        over (partition by p.profile_id order by p.played_at, p.id) as lost
      from played p where p.is_versus
    ) v
    group by v.profile_id, v.lost
  )
  select p.profile_id, target_game_id,
    coalesce((array_agg(p.elo_after order by p.played_at desc, p.id desc)
      filter (where p.elo_after is not null))[1], 1000),
    count(*) filter (where p.is_versus), count(*) filter (where p.is_versus and p.is_winner),
    count(*) filter (where p.is_coop), count(*) filter (where p.is_coop and p.coop_won),
    coalesce((select k.length from streaks k
      where k.profile_id = p.profile_id order by k.lost desc limit 1), 0),
    coalesce((select max(k.length) from streaks k where k.profile_id = p.profile_id), 0)
  from played p
  group by p.profile_id;
end;
$$;

-- Matches also change from outside the RPCs below: a deleted account, group or game takes them
-- along. These triggers keep averages and ratings right whatever the cause.
create function private.on_play_sessions_changed()
returns trigger
language plpgsql security definer
set search_path = public
as $$
declare
  target record;
begin
  if tg_op = 'UPDATE' then
    for target in
      select distinct x.group_id, x.game_id
      from before b join after a on a.id = b.id
      cross join lateral (values (b.group_id, b.game_id), (a.group_id, a.game_id)) x (group_id, game_id)
      where x.group_id is not null
        and (a.group_id, a.game_id, a.duration_actual_min, a.visibility, a.deleted_at)
          is distinct from (b.group_id, b.game_id, b.duration_actual_min, b.visibility, b.deleted_at)
    loop
      perform private.refresh_group_averages(target.group_id, target.game_id);
    end loop;
    return null;
  end if;
  if tg_op = 'INSERT' then
    for target in select distinct a.group_id, a.game_id from after a where a.group_id is not null loop
      perform private.refresh_group_averages(target.group_id, target.game_id);
    end loop;
    return null;
  end if;
  for target in select distinct b.group_id, b.game_id from before b where b.group_id is not null loop
    perform private.refresh_group_averages(target.group_id, target.game_id);
  end loop;
  -- Who played is already gone with the match, so everyone rated in the game is checked.
  for target in select b.game_id, min(b.played_at) as since from before b group by b.game_id loop
    perform private.lock_game_history(target.game_id);
    perform private.rebuild_ratings(target.game_id, target.since, array(
      select r.profile_id from public.player_ratings r where r.game_id = target.game_id));
  end loop;
  return null;
end;
$$;

create trigger play_sessions_inserted after insert on public.play_sessions
  referencing new table as after
  for each statement execute function private.on_play_sessions_changed();
create trigger play_sessions_updated after update on public.play_sessions
  referencing old table as before new table as after
  for each statement execute function private.on_play_sessions_changed();
create trigger play_sessions_deleted after delete on public.play_sessions
  referencing old table as before
  for each statement execute function private.on_play_sessions_changed();

create function private.on_session_people_changed()
returns trigger
language plpgsql security definer
set search_path = public
as $$
declare
  target record;
begin
  for target in
    select distinct s.group_id, s.game_id
    from changed c join public.play_sessions s on s.id = c.session_id
    where s.group_id is not null and c.perceived_weight is not null
  loop
    perform private.refresh_group_averages(target.group_id, target.game_id);
  end loop;
  return null;
end;
$$;

create trigger session_participants_inserted after insert on public.session_participants
  referencing new table as changed
  for each statement execute function private.on_session_people_changed();
create trigger session_participants_deleted after delete on public.session_participants
  referencing old table as changed
  for each statement execute function private.on_session_people_changed();

-- ---------------------------------------------------------------------------
-- Achievements: declarative rules, no code
-- ---------------------------------------------------------------------------

-- Same shape as achievementRuleSchema in packages/core.
create function private.is_achievement_rule(rule jsonb, depth int default 1)
returns boolean
language plpgsql immutable
set search_path = public
as $$
declare
  children jsonb := coalesce(rule -> 'all', rule -> 'any');
begin
  if jsonb_typeof(rule) is distinct from 'object' or depth > 3 then
    return false;
  end if;
  if rule ? 'metric' then
    return rule - array['metric', 'op', 'value'] = '{}'::jsonb
      and rule -> 'metric' <@ '["total_plays", "board_plays", "video_plays", "game_plays",
        "game_wins", "coop_wins", "coop_win_streak", "win_streak", "unique_games_played",
        "unique_video_games_played", "backlog_rescued", "heavy_game_played",
        "long_session_played", "lends_completed", "tinder_matches", "distinct_motivations",
        "knows_rules_count", "board_games_owned", "video_platforms"]'::jsonb
      and jsonb_typeof(rule -> 'metric') = 'string'
      and coalesce(rule -> 'op' in ('">="'::jsonb, '"=="'::jsonb, '"<="'::jsonb), false)
      and coalesce((rule -> 'value')::text ~ '^[0-9]{1,6}$', false);
  end if;
  if jsonb_typeof(children) is distinct from 'array'
    or jsonb_array_length(children) not between 1 and 5
    or (select count(*) from jsonb_object_keys(rule)) <> 1 then
    return false;
  end if;
  return (select bool_and(private.is_achievement_rule(c, depth + 1))
    from jsonb_array_elements(children) c);
end;
$$;

alter table public.achievements add constraint achievements_rule_is_valid
  check (private.is_achievement_rule(rule_json));

create function private.rule_holds(rule jsonb, metrics jsonb)
returns boolean
language plpgsql immutable
set search_path = public
as $$
declare
  current_value int;
  target int;
begin
  if rule ? 'all' then
    return (select bool_and(private.rule_holds(c, metrics)) from jsonb_array_elements(rule -> 'all') c);
  elsif rule ? 'any' then
    return (select bool_or(private.rule_holds(c, metrics)) from jsonb_array_elements(rule -> 'any') c);
  end if;
  current_value := coalesce((metrics ->> (rule ->> 'metric'))::int, 0);
  target := (rule ->> 'value')::int;
  return case rule ->> 'op'
    when '>=' then current_value >= target
    when '<=' then current_value <= target
    else current_value = target
  end;
end;
$$;

-- What a person has done. With a group, only the matches of that group count. `game_plays` and
-- `game_wins` look at the given game or, without one, at the best game of the person.
create function private.achievement_metrics(
  person uuid, target_game_id uuid default null, target_group_id uuid default null
)
returns jsonb
language sql stable security definer
set search_path = public
as $$
  with played as materialized (
    select s.id, s.game_id, s.played_at, s.duration_actual_min, s.is_coop,
      coalesce(s.coop_won, false) as coop_won, p.is_winner, p.rescued_backlog,
      g.kind, g.weight, g.motivations,
      not s.is_coop and (
        select count(*) from public.session_participants x where x.session_id = s.id
      ) >= 2 as is_versus
    from public.session_participants p
    join public.play_sessions s on s.id = p.session_id
    join public.games g on g.id = s.game_id
    where p.profile_id = person and s.deleted_at is null
      and (s.visibility <> 'private' or s.created_by_profile_id = person)
      and (target_group_id is null or s.group_id = target_group_id)
  ), per_game as (
    select count(*) as plays, count(*) filter (where p.is_winner) as wins
    from played p where target_game_id is null or p.game_id = target_game_id
    group by p.game_id
  ), versus as (
    select count(*) filter (where v.is_winner) as length from (
      select p.is_winner,
        count(*) filter (where not p.is_winner) over (order by p.played_at, p.id) as lost
      from played p where p.is_versus
    ) v group by v.lost
  ), coop as (
    select count(*) filter (where v.coop_won) as length from (
      select p.coop_won,
        count(*) filter (where not p.coop_won) over (order by p.played_at, p.id) as lost
      from played p where p.is_coop
    ) v group by v.lost
  ), owned as (
    select i.game_id, i.platform_id, i.knows_rules, g.kind
    from public.user_library_items i join public.games g on g.id = i.game_id
    where i.owner_user_id = person and i.deleted_at is null
      and i.status not in ('wishlist', 'sold_lost')
  )
  select jsonb_build_object(
    'total_plays', count(*),
    'board_plays', count(*) filter (where p.kind = 'board'),
    'video_plays', count(*) filter (where p.kind = 'video'),
    'game_plays', coalesce((select max(x.plays) from per_game x), 0),
    'game_wins', coalesce((select max(x.wins) from per_game x), 0),
    'coop_wins', count(*) filter (where p.is_coop and p.coop_won),
    'coop_win_streak', coalesce((select max(x.length) from coop x), 0),
    'win_streak', coalesce((select max(x.length) from versus x), 0),
    'unique_games_played', count(distinct p.game_id),
    'unique_video_games_played', count(distinct p.game_id) filter (where p.kind = 'video'),
    'backlog_rescued', count(distinct p.game_id) filter (where p.rescued_backlog),
    'heavy_game_played', count(*) filter (where p.weight >= 3.5),
    'long_session_played', count(*) filter (where p.duration_actual_min >= 120),
    'lends_completed', (select count(*) from public.borrow_requests b
      where b.lender_profile_id = person and b.status = 'returned'),
    'tinder_matches', (select count(*) from public.tinder_room_participants t
      join public.tinder_rooms r on r.id = t.room_id
      where t.profile_id = person and r.status = 'finished' and r.matched_game_id is not null),
    'distinct_motivations', (select count(distinct m) from played x, unnest(x.motivations) m),
    'knows_rules_count', (select count(distinct o.game_id) from owned o where o.knows_rules),
    'board_games_owned', (select count(distinct o.game_id) from owned o where o.kind = 'board'),
    'video_platforms', (select count(distinct o.platform_id) from owned o where o.kind = 'video')
  ) from played p;
$$;

create function private.can_earn_achievement(person uuid, target public.achievements)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select target.is_builtin
    or (target.group_id is null and target.created_by_profile_id = person)
    or exists (
      select 1 from public.group_members m
      where m.group_id = target.group_id and m.profile_id = person);
$$;

-- Unlocks what is due and says what is new. Running it again changes nothing.
create function private.evaluate_achievements(person uuid, session_id uuid default null)
returns uuid[]
language plpgsql security definer
set search_path = public
as $$
declare
  overall jsonb := private.achievement_metrics(person);
  pending public.achievements;
  unlocked uuid[] := '{}';
begin
  for pending in
    select a.* from public.achievements a
    where private.can_earn_achievement(person, a) and not exists (
      select 1 from public.user_achievements u where u.profile_id = person and u.achievement_id = a.id)
    order by a.created_at, a.id
  loop
    continue when not private.rule_holds(pending.rule_json, case
      when pending.game_id is null and pending.group_id is null then overall
      else private.achievement_metrics(person, pending.game_id, pending.group_id) end);
    insert into public.user_achievements (profile_id, achievement_id, source_session_id)
    values (person, pending.id, evaluate_achievements.session_id)
    on conflict do nothing;
    if found then
      unlocked := unlocked || pending.id;
      perform private.enqueue_notification(person, null, 'achievement',
        'Logro conseguido: ' || pending.title, pending.description,
        jsonb_build_object('achievement_id', pending.id));
    end if;
  end loop;
  return unlocked;
end;
$$;

create function public.evaluate_my_achievements()
returns uuid[]
language sql volatile security definer
set search_path = public
as $$
  select private.evaluate_achievements(public.require_profile_id());
$$;

create function public.create_achievement(payload jsonb)
returns uuid
language plpgsql security definer
set search_path = public
as $$
declare
  me uuid := public.require_profile_id();
  incoming public.achievements := jsonb_populate_record(null::public.achievements, payload);
  created uuid;
begin
  if incoming.game_id is null and incoming.group_id is null then
    raise exception 'invalid_achievement';
  end if;
  if incoming.group_id is not null and not public.is_group_member(incoming.group_id) then
    raise exception 'group_not_found';
  end if;
  -- In a group, a game of my own would become known to people who may not see it.
  if incoming.game_id is not null and not (case
    when incoming.group_id is null then private.can_see_game(incoming.game_id)
    else exists (select 1 from public.games g where g.id = incoming.game_id and not g.is_custom)
  end) then
    raise exception 'game_not_found';
  end if;
  if (select count(*) from public.achievements a where a.created_by_profile_id = me) >= 100 then
    raise exception 'too_many_achievements';
  end if;
  insert into public.achievements (
    slug, scope, game_id, group_id, title, description, icon, tier, rule_json, created_by_profile_id
  ) values (
    'custom_' || replace(gen_random_uuid()::text, '-', ''),
    case when incoming.game_id is null then 'global' else 'game_specific' end,
    incoming.game_id, incoming.group_id, btrim(incoming.title), btrim(incoming.description),
    incoming.icon, incoming.tier, incoming.rule_json, me
  ) returning id into created;
  return created;
exception when data_exception or integrity_constraint_violation then
  raise exception 'invalid_achievement';
end;
$$;

-- Its author or the owner of its group.
create function public.delete_achievement(achievement_id uuid)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  me uuid := public.require_profile_id();
begin
  delete from public.achievements a
  where a.id = delete_achievement.achievement_id and not a.is_builtin and (
    a.created_by_profile_id = me
    or exists (select 1 from public.groups g where g.id = a.group_id and g.owner_id = me));
  if not found then
    raise exception 'achievement_not_found';
  end if;
end;
$$;

insert into public.achievements (slug, scope, title, description, icon, tier, rule_json, is_builtin)
select x.slug, x.scope, x.title, x.description, x.icon, x.tier,
  case when x.rule like '{%' then x.rule::jsonb else jsonb_build_object(
    'metric', split_part(x.rule, ' ', 1), 'op', '>=', 'value', split_part(x.rule, ' ', 2)::int) end,
  true
from (values
  ('first_play', 'global', 'Primera partida', 'Apunta tu primera partida.', '🎉', 'bronze', 'total_plays 1'),
  ('plays_10', 'global', 'Ya es costumbre', 'Juega 10 partidas.', '🎲', 'bronze', 'total_plays 10'),
  ('plays_50', 'global', 'Medio centenar', 'Juega 50 partidas.', '🏅', 'silver', 'total_plays 50'),
  ('plays_200', 'global', 'Vida de juego', 'Juega 200 partidas.', '👑', 'platinum', 'total_plays 200'),
  ('streak_3', 'global', 'En racha', 'Gana 3 partidas competitivas seguidas.', '🔥', 'silver', 'win_streak 3'),
  ('streak_7', 'global', 'Imparable', 'Gana 7 partidas competitivas seguidas.', '☄️', 'gold', 'win_streak 7'),
  ('backlog_1', 'global', 'Al rescate', 'Estrena un juego que tenías pendiente.', '🛟', 'bronze', 'backlog_rescued 1'),
  ('backlog_10', 'global', 'Adiós, pila de la vergüenza', 'Estrena 10 juegos que tenías pendientes.', '🧹', 'gold', 'backlog_rescued 10'),
  ('variety_10', 'global', 'Paladar curioso', 'Prueba 10 juegos distintos.', '🧭', 'silver', 'unique_games_played 10'),
  ('variety_30', 'global', 'Trotamundos', 'Prueba 30 juegos distintos.', '🗺️', 'gold', 'unique_games_played 30'),
  ('moods_6', 'global', 'De todo un poco', 'Juega a juegos de 6 ánimos distintos.', '🎭', 'silver', 'distinct_motivations 6'),
  ('tinder_1', 'global', 'Flechazo', 'Consigue un match en una sala Tinder.', '💘', 'bronze', 'tinder_matches 1'),
  ('tinder_10', 'global', 'Casamentero', 'Consigue 10 matches en salas Tinder.', '💞', 'gold', 'tinder_matches 10'),
  ('coop_10', 'global', 'Todos a una', 'Gana 10 partidas cooperativas.', '🤝', 'silver', 'coop_wins 10'),
  ('lender_1', 'board', 'Buen vecino', 'Presta un juego y recupéralo.', '📦', 'bronze', 'lends_completed 1'),
  ('lender_10', 'board', 'Prestamista generoso', 'Completa 10 préstamos.', '🎁', 'gold', 'lends_completed 10'),
  ('collector_10', 'board', 'Primera estantería', 'Reúne 10 juegos de mesa.', '🗄️', 'bronze', 'board_games_owned 10'),
  ('collector_50', 'board', 'Coleccionista', 'Reúne 50 juegos de mesa.', '🏛️', 'gold', 'board_games_owned 50'),
  ('rules_10', 'board', 'Maestro de reglas', 'Marca que te sabes las reglas de 10 juegos.', '📜', 'silver', 'knows_rules_count 10'),
  ('heavy_1', 'board', 'Peso pesado', 'Juega a un juego de dificultad 3,5 o más.', '🏋️', 'silver', 'heavy_game_played 1'),
  ('long_1', 'board', 'Sobremesa eterna', 'Juega una partida de dos horas o más.', '🕰️', 'bronze', 'long_session_played 1'),
  ('board_25', 'board', 'Culo de mesa', 'Juega 25 partidas de mesa.', '♟️', 'silver', 'board_plays 25'),
  ('platforms_3', 'video', 'Multiplataforma', 'Ten videojuegos en 3 plataformas.', '🕹️', 'silver', 'video_platforms 3'),
  ('video_25', 'video', 'Maratón de sofá', 'Juega 25 partidas de videojuegos.', '🎮', 'silver', 'video_plays 25'),
  ('video_variety_10', 'video', 'Catálogo andante', 'Prueba 10 videojuegos distintos.', '💿', 'silver', 'unique_video_games_played 10'),
  ('coop_unbeaten_5', 'video', 'Cooperativo invicto', 'Gana 5 partidas cooperativas seguidas, con algún videojuego jugado.', '🛡️', 'gold',
    '{"all": [{"metric": "coop_win_streak", "op": ">=", "value": 5}, {"metric": "video_plays", "op": ">=", "value": 1}]}'),
  ('favorite_5', 'game_specific', 'Juego favorito', 'Juega 5 partidas a un mismo juego.', '❤️', 'bronze', 'game_plays 5'),
  ('specialist_25', 'game_specific', 'Especialista', 'Juega 25 partidas a un mismo juego.', '🎓', 'gold', 'game_plays 25'),
  ('dominator_10', 'game_specific', 'Imbatible', 'Gana 10 partidas a un mismo juego.', '🏆', 'gold', 'game_wins 10')
) x (slug, scope, title, description, icon, tier, rule);

-- ---------------------------------------------------------------------------
-- RPC: matches
-- ---------------------------------------------------------------------------

-- Writes who played. People already in the match may stay even if we have since lost touch; new
-- ones must be me or someone I know, and never across a block.
create function private.save_session_people(target_session_id uuid, people jsonb)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  match public.play_sessions;
begin
  if jsonb_typeof(people) is distinct from 'array' or jsonb_array_length(people) not between 1 and 30 then
    raise exception 'invalid_session';
  end if;
  select s.* into match from public.play_sessions s where s.id = target_session_id;
  if exists (
    select 1 from jsonb_to_recordset(people) x (profile_id uuid)
    where x.profile_id is not null and x.profile_id <> match.created_by_profile_id
      and not exists (
        select 1 from public.session_participants p
        where p.session_id = match.id and p.profile_id = x.profile_id)
      and not private.can_view_as(match.created_by_profile_id, x.profile_id, 'friends')
      and not private.can_view_as(match.created_by_profile_id, x.profile_id, 'group')
  ) then
    raise exception 'player_not_available';
  end if;

  with previous as (
    delete from public.session_participants p where p.session_id = match.id
    returning p.profile_id, p.fun_rating, p.perceived_weight, p.rescued_backlog
  )
  insert into public.session_participants (
    session_id, profile_id, guest_name, rank, score, is_winner, faction_or_role, fun_rating,
    perceived_weight, rescued_backlog
  )
  select match.id, x.profile_id, btrim(x.guest_name), case when not match.is_coop then x.rank end,
    x.score,
    case when match.is_coop then coalesce(match.coop_won, false)
      else coalesce(x.is_winner, x.rank = 1, false) end,
    nullif(btrim(x.faction_or_role), ''),
    -- What people said about their own evening wins over what the author wrote for them.
    case when x.profile_id = match.created_by_profile_id then x.fun_rating
      else coalesce(o.fun_rating, x.fun_rating) end,
    case when x.profile_id = match.created_by_profile_id then x.perceived_weight
      else coalesce(o.perceived_weight, x.perceived_weight) end,
    coalesce(o.rescued_backlog, false) or exists (
      select 1 from public.user_library_items i
      where i.owner_user_id = x.profile_id and i.game_id = match.game_id
        and i.status = 'backlog' and i.deleted_at is null)
  from jsonb_to_recordset(people) x (
    profile_id uuid, guest_name text, rank smallint, score numeric, is_winner boolean,
    faction_or_role text, fun_rating smallint, perceived_weight numeric
  )
  left join previous o on o.profile_id = x.profile_id;
end;
$$;

-- Reads the fields of a match and checks what the table cannot. The author never changes.
create function private.parse_session(payload jsonb, existing public.play_sessions)
returns public.play_sessions
language plpgsql stable security definer
set search_path = public
as $$
declare
  match public.play_sessions := jsonb_populate_record(null::public.play_sessions, payload);
begin
  match.is_coop := coalesce(match.is_coop, false);
  match.visibility := coalesce(match.visibility, 'friends');
  match.played_at := coalesce(match.played_at, now());
  -- A phone with a fast clock may be a little ahead.
  if match.game_id is null or match.played_at > now() + interval '1 day'
    or match.played_at < '1970-01-01' then
    raise exception 'invalid_session';
  end if;
  match.played_at := least(match.played_at, now());
  if match.group_id is distinct from existing.group_id and match.group_id is not null
    and not public.is_group_member(match.group_id) then
    raise exception 'group_not_found';
  end if;
  if match.visibility = 'group' and match.group_id is null then
    raise exception 'invalid_session';
  end if;
  if match.game_id is distinct from existing.game_id and not private.can_see_game(match.game_id) then
    raise exception 'game_not_found';
  end if;
  return match;
end;
$$;

-- Records a match. Sending the same `client_id` again returns the first one untouched, so the
-- offline queue may repeat a call whose answer was lost.
create function public.log_play_session(payload jsonb)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  me uuid := public.require_profile_id();
  sent_id uuid := (payload ->> 'client_id')::uuid;
  match public.play_sessions;
  known uuid;
  people uuid[];
  person uuid;
  mine uuid[] := '{}';
  unlocked uuid[];
begin
  if sent_id is null then
    raise exception 'invalid_session';
  end if;
  select s.id into known from public.play_sessions s
  where s.created_by_profile_id = me and s.client_id = sent_id;
  if known is not null then
    return jsonb_build_object('session_id', known, 'created', false, 'unlocked', '[]'::jsonb);
  end if;
  if (
    select count(*) from public.play_sessions s
    where s.created_by_profile_id = me and s.created_at > now() - interval '1 day'
  ) >= 300 then
    raise exception 'too_many_sessions';
  end if;

  match := private.parse_session(payload, null);
  perform private.lock_game_history(match.game_id);
  insert into public.play_sessions (
    client_id, game_id, group_id, created_by_profile_id, played_at, duration_actual_min,
    difficulty_level, is_coop, coop_won, notes, visibility
  ) values (
    sent_id, match.game_id, match.group_id, me, match.played_at, match.duration_actual_min,
    nullif(btrim(match.difficulty_level), ''), match.is_coop,
    match.coop_won, nullif(btrim(match.notes), ''), match.visibility
  )
  on conflict (created_by_profile_id, client_id) do nothing
  returning id into match.id;
  if match.id is null then
    -- Two tabs sent it at the same time.
    select s.id into known from public.play_sessions s
    where s.created_by_profile_id = me and s.client_id = sent_id;
    return jsonb_build_object('session_id', known, 'created', false, 'unlocked', '[]'::jsonb);
  end if;
  perform private.save_session_people(match.id, payload -> 'participants');

  people := array(
    select p.profile_id from public.session_participants p
    where p.session_id = match.id and p.profile_id is not null order by p.profile_id);
  if match.visibility <> 'private' then
    perform private.rebuild_ratings(match.game_id, match.played_at, people);
  end if;
  foreach person in array people loop
    -- A private match is nobody else's business.
    continue when match.visibility = 'private' and person <> me;
    unlocked := private.evaluate_achievements(person, match.id);
    if person = me then
      mine := unlocked;
    end if;
    perform private.enqueue_notification(person, me, 'session_logged', 'Partida apuntada',
      private.shown_name(person, me) || ' ha apuntado una partida en la que jugaste. ¿Qué tal estuvo?',
      jsonb_build_object('session_id', match.id));
  end loop;
  return jsonb_build_object('session_id', match.id, 'created', true, 'unlocked', to_jsonb(mine));
exception when data_exception or integrity_constraint_violation then
  raise exception 'invalid_session';
end;
$$;

create function private.lock_my_session(target_session_id uuid)
returns public.play_sessions
language plpgsql security definer
set search_path = public
as $$
declare
  match public.play_sessions;
begin
  select s.* into match from public.play_sessions s
  where s.id = target_session_id and s.created_by_profile_id = public.require_profile_id()
    and s.deleted_at is null for update;
  if match.id is null then
    raise exception 'session_not_found';
  end if;
  return match;
end;
$$;

create function private.session_people(target_session_id uuid)
returns uuid[]
language sql stable security definer
set search_path = public
as $$
  select coalesce(array_agg(p.profile_id), '{}') from public.session_participants p
  where p.session_id = target_session_id and p.profile_id is not null;
$$;

-- Only whoever wrote it down. Achievements already won are kept.
create function public.update_play_session(session_id uuid, payload jsonb)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  existing public.play_sessions := private.lock_my_session(update_play_session.session_id);
  match public.play_sessions;
  people uuid[] := private.session_people(existing.id);
begin
  match := private.parse_session(payload, existing);
  -- Always in the same order, so two edits cannot wait for each other.
  perform private.lock_game_history(least(existing.game_id, match.game_id));
  perform private.lock_game_history(greatest(existing.game_id, match.game_id));
  update public.play_sessions s set
    game_id = match.game_id, group_id = match.group_id, played_at = match.played_at,
    duration_actual_min = match.duration_actual_min,
    difficulty_level = nullif(btrim(match.difficulty_level), ''), is_coop = match.is_coop,
    coop_won = match.coop_won, notes = nullif(btrim(match.notes), ''),
    visibility = match.visibility
  where s.id = existing.id;
  perform private.save_session_people(existing.id, payload -> 'participants');
  people := people || private.session_people(existing.id);
  if match.game_id <> existing.game_id then
    perform private.rebuild_ratings(existing.game_id, existing.played_at, people);
  end if;
  perform private.rebuild_ratings(match.game_id, least(existing.played_at, match.played_at), people);
exception when data_exception or integrity_constraint_violation then
  raise exception 'invalid_session';
end;
$$;

create function public.delete_play_session(session_id uuid)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  existing public.play_sessions := private.lock_my_session(delete_play_session.session_id);
begin
  perform private.lock_game_history(existing.game_id);
  update public.play_sessions s set deleted_at = now() where s.id = existing.id;
  update public.session_participants p set elo_before = null, elo_after = null
  where p.session_id = existing.id;
  perform private.rebuild_ratings(
    existing.game_id, existing.played_at, private.session_people(existing.id));
end;
$$;

-- My opinion about a match I played, whoever wrote it down.
create function public.rate_play_session(session_id uuid, fun_rating int, perceived_weight numeric)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  me uuid := public.require_profile_id();
  match public.play_sessions;
begin
  select s.* into match from public.play_sessions s
  where s.id = rate_play_session.session_id and s.id in (select public.my_play_session_ids());
  update public.session_participants p
  set fun_rating = rate_play_session.fun_rating, perceived_weight = rate_play_session.perceived_weight
  where p.session_id = match.id and p.profile_id = me;
  if not found then
    raise exception 'session_not_found';
  end if;
  update public.play_sessions s set updated_at = now() where s.id = match.id;
  if match.group_id is not null then
    perform private.refresh_group_averages(match.group_id, match.game_id);
  end if;
exception when data_exception or integrity_constraint_violation then
  raise exception 'invalid_session';
end;
$$;

-- Matches I may see that changed since the last visit. `total` and `checksum` describe all of
-- them: when they do not add up on the device, something disappeared (deleted, blocked, out of
-- the group) and it reads everything again.
create function public.get_play_history(since timestamptz default null)
returns jsonb
language plpgsql stable security definer
set search_path = public
as $$
declare
  me uuid := public.require_profile_id();
  visible uuid[] := array(select public.my_play_session_ids());
begin
  return jsonb_build_object(
    'cursor', now() - interval '10 seconds',
    'total', cardinality(visible),
    'checksum', (
      select coalesce(sum(('x' || left(x::text, 8))::bit(32)::bigint), 0) from unnest(visible) x),
    'sessions', coalesce((
      select jsonb_agg(
        to_jsonb(s) - array['client_id', 'notes', 'deleted_at', 'created_at'] || jsonb_build_object(
          'client_id', case when s.created_by_profile_id = me then s.client_id end,
          'notes', case when s.created_by_profile_id = me or people.i_played then s.notes end,
          'game', (
            select jsonb_build_object('id', g.id, 'title', g.title, 'kind', g.kind,
              'cover_url', g.cover_url, 'weight', g.weight, 'motivations', g.motivations)
            from public.games g where g.id = s.game_id and seen.is_visible),
          'participants', people.list))
      from public.play_sessions s
      join (
        select x.id, private.can_see_game(x.id) as is_visible
        from (select distinct p.game_id as id from public.play_sessions p where p.id = any (visible)) x
      ) seen on seen.id = s.game_id
      cross join lateral (
        select coalesce(bool_or(p.profile_id = me), false) as i_played,
          coalesce(jsonb_agg(to_jsonb(p) - 'rescued_backlog' || jsonb_build_object(
            'name', coalesce(p.guest_name, private.shown_name(me, p.profile_id))
          ) order by p.rank nulls last, p.is_winner desc, p.id), '[]'::jsonb) as list
        from public.session_participants p where p.session_id = s.id
      ) people
      where s.id = any (visible) and (since is null or s.updated_at >= since)
    ), '[]'::jsonb)
  );
end;
$$;

-- What the people at the table, or their group, have done with some games. Only counts matches
-- the caller may see.
create function public.get_play_summaries(
  game_ids uuid[], profile_ids uuid[], group_id uuid default null
)
returns table (game_id uuid, play_count int, avg_fun_rating numeric, last_played_at timestamptz)
language plpgsql stable security definer
set search_path = public
as $$
begin
  perform public.require_profile_id();
  if cardinality(game_ids) > 5000 or cardinality(profile_ids) > 50 then
    raise exception 'invalid_batch';
  end if;
  return query
  select s.game_id, count(*)::int, round(avg(fun.rating), 2), max(s.played_at)
  from public.play_sessions s
  left join lateral (
    select avg(p.fun_rating) as rating from public.session_participants p where p.session_id = s.id
  ) fun on true
  where s.id in (select public.my_play_session_ids()) and s.game_id = any (game_ids)
    and (s.group_id = get_play_summaries.group_id or exists (
      select 1 from public.session_participants p
      where p.session_id = s.id and p.profile_id = any (profile_ids)))
  group by s.game_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- RPC: loans
-- ---------------------------------------------------------------------------

create function private.notify_lender(request public.borrow_requests, notice_kind text, title text, body text)
returns void
language sql volatile security definer
set search_path = public
as $$
  select private.enqueue_notification(x.id, request.requester_profile_id, notice_kind, title, body,
    jsonb_build_object('request_id', request.id, 'status', request.status))
  from (
    select request.lender_profile_id as id
    union all
    select m.profile_id from public.group_members m where m.group_id = request.lender_group_id
  ) x;
$$;

create function public.request_borrow(
  library_item_id uuid, due_date date default null, notes text default null
)
returns uuid
language plpgsql security definer
set search_path = public
as $$
declare
  me uuid := public.require_profile_id();
  item public.user_library_items;
  request public.borrow_requests;
  game_title text;
begin
  select i.* into item from public.user_library_items i
  where i.id = request_borrow.library_item_id for update;
  -- One answer for missing, hidden and blocked, so none can be told from the others.
  if item.id is null or item.deleted_at is not null or item.owner_user_id = me
    or not (case
      when item.owner_group_id is not null then public.is_group_member(item.owner_group_id)
      else public.can_view_resource(item.owner_user_id, item.visibility) end) then
    raise exception 'item_not_found';
  end if;
  if item.status in (
    'lent_out', 'wishlist', 'sold_lost', 'subscription', 'family_shared', 'unofficial_local'
  ) or item.lent_to_profile_id is not null or item.lent_to_name is not null then
    raise exception 'item_not_available';
  end if;
  if request_borrow.due_date not between current_date and current_date + 366 then
    raise exception 'invalid_due_date';
  end if;
  insert into public.borrow_requests (
    library_item_id, lender_profile_id, lender_group_id, requester_profile_id, due_date, notes
  ) values (
    item.id, item.owner_user_id, item.owner_group_id, me, request_borrow.due_date,
    nullif(btrim(left(request_borrow.notes, 500)), '')
  )
  on conflict do nothing
  returning * into request;
  if request.id is null then
    raise exception 'already_requested';
  end if;
  select g.title into game_title from public.games g where g.id = item.game_id;
  perform private.notify_lender(request, 'borrow_request', 'Te piden un juego',
    (select p.username from public.profiles p where p.id = me) || ' te pide prestado ' || game_title || '.');
  return request.id;
end;
$$;

-- requested -> approved | rejected, approved -> handed_over -> returned: whoever lends.
-- requested | approved -> cancelled: whoever asked, and the lender once approved.
create function public.transition_borrow_request(
  request_id uuid, next_status text, due_date date default null
)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  me uuid := public.require_profile_id();
  request public.borrow_requests;
  item public.user_library_items;
  game_title text;
  is_lender boolean;
  is_allowed boolean;
begin
  -- The item first, as request_borrow() does, so the two cannot wait for each other.
  select i.* into item from public.user_library_items i
  where i.id = (select b.library_item_id from public.borrow_requests b
    where b.id = transition_borrow_request.request_id) for update;
  select b.* into request from public.borrow_requests b
  where b.id = transition_borrow_request.request_id for update;
  is_lender := request.requester_profile_id <> me and (
    request.lender_profile_id = me or public.is_group_member(request.lender_group_id));
  if request.id is null or not (request.requester_profile_id = me or coalesce(is_lender, false)) then
    raise exception 'request_not_found';
  end if;
  is_lender := coalesce(is_lender, false);
  is_allowed := case next_status
    when 'approved' then is_lender and request.status = 'requested'
    when 'rejected' then is_lender and request.status = 'requested'
    when 'handed_over' then is_lender and request.status = 'approved'
    when 'returned' then is_lender and request.status = 'handed_over'
    when 'cancelled' then request.status = 'approved'
      or (request.status = 'requested' and not is_lender)
    else false
  end;
  if not coalesce(is_allowed, false) then
    raise exception 'invalid_transition';
  end if;
  if transition_borrow_request.due_date not between current_date and current_date + 366 then
    raise exception 'invalid_due_date';
  end if;
  if next_status in ('approved', 'handed_over')
    and private.is_blocked(me, request.requester_profile_id) then
    raise exception 'request_not_found';
  end if;

  if next_status = 'handed_over' then
    if item.deleted_at is not null or item.status in ('lent_out', 'wishlist', 'sold_lost') then
      raise exception 'item_not_available';
    end if;
    request.previous_item_status := item.status;
    -- The edit time makes an older edit still queued on a phone lose against this one.
    update public.user_library_items i set status = 'lent_out',
      lent_to_profile_id = request.requester_profile_id, lent_to_name = null,
      client_updated_at = greatest(now(), i.client_updated_at)
    where i.id = item.id;
  elsif next_status = 'returned' and item.status = 'lent_out'
    -- The owner may have sorted it out by hand in the meantime.
    and item.lent_to_profile_id = request.requester_profile_id then
    update public.user_library_items i set
      status = coalesce(request.previous_item_status, 'owned_physical'),
      lent_to_profile_id = null, lent_to_name = null,
      client_updated_at = greatest(now(), i.client_updated_at)
    where i.id = item.id;
  end if;
  update public.borrow_requests b set status = next_status,
    previous_item_status = request.previous_item_status,
    due_date = case when is_lender then coalesce(transition_borrow_request.due_date, b.due_date)
      else b.due_date end
  where b.id = request.id
  returning b.* into request;

  select g.title into game_title from public.games g where g.id = item.game_id;
  if is_lender then
    perform private.enqueue_notification(request.requester_profile_id, me, 'borrow_update',
      case next_status
        when 'approved' then 'Préstamo aceptado'
        when 'rejected' then 'Préstamo rechazado'
        when 'handed_over' then 'Ya tienes el juego'
        when 'returned' then 'Juego devuelto'
        else 'Préstamo cancelado' end,
      private.shown_name(request.requester_profile_id, me) || case next_status
        when 'approved' then ' te presta ' || game_title || '.'
        when 'rejected' then ' no puede prestarte ' || game_title || '.'
        when 'handed_over' then ' te ha dejado ' || game_title || '.'
        when 'returned' then ' ya tiene de vuelta ' || game_title || '.'
        else ' ha cancelado el préstamo de ' || game_title || '.' end,
      jsonb_build_object('request_id', request.id, 'status', next_status));
  else
    perform private.notify_lender(request, 'borrow_update', 'Préstamo cancelado',
      (select p.username from public.profiles p where p.id = me) || ' ya no necesita ' || game_title || '.');
  end if;
  if next_status = 'returned' and request.lender_profile_id is not null then
    perform private.evaluate_achievements(request.lender_profile_id);
  end if;
end;
$$;

-- Once per loan and date, the day before it is due. Null checks everybody.
create function private.remind_due_borrows(person uuid default null)
returns void
language sql volatile security definer
set search_path = public
as $$
  select private.enqueue_notification(x.recipient, null, 'borrow_due', 'Toca devolver un juego',
    g.title || case when b.due_date < current_date then ' tenía que volver el ' else ' vuelve el ' end
      || to_char(b.due_date, 'DD/MM/YYYY') || '.',
    jsonb_build_object('request_id', b.id, 'due_date', b.due_date))
  from public.borrow_requests b
  join public.user_library_items i on i.id = b.library_item_id
  join public.games g on g.id = i.game_id
  cross join lateral (values (b.requester_profile_id), (b.lender_profile_id)) x (recipient)
  where b.status = 'handed_over' and b.due_date <= current_date + 1
    and (person is null or x.recipient = person)
    and not exists (
      select 1 from public.notification_inbox n
      where n.recipient_profile_id = x.recipient and n.kind = 'borrow_due'
        and n.payload = jsonb_build_object('request_id', b.id, 'due_date', b.due_date));
$$;

-- Everything the sections of this phase show, except the matches.
create function public.get_activity()
returns jsonb
language plpgsql volatile security definer
set search_path = public
as $$
declare
  me uuid := public.require_profile_id();
begin
  perform private.remind_due_borrows(me);
  return jsonb_build_object(
    'ratings', coalesce((
      select jsonb_agg(to_jsonb(r)) from public.player_ratings r
      join public.profiles p on p.id = r.profile_id
      where p.created_by_profile_id = me or public.can_view_resource(p.id, p.privacy_default)), '[]'::jsonb),
    'metrics', private.achievement_metrics(me),
    'achievements', coalesce((
      select jsonb_agg(to_jsonb(a) - 'created_by_profile_id' || jsonb_build_object(
        'is_mine', a.created_by_profile_id is not distinct from me,
        'game_title', case when private.can_see_game(a.game_id) then g.title end,
        'game_kind', case when private.can_see_game(a.game_id) then g.kind end,
        'group_name', o.name,
        -- Only when they count something else than the general figures.
        'metrics', case when a.game_id is not null or a.group_id is not null
          then private.achievement_metrics(me, a.game_id, a.group_id) end
      ) order by a.created_at, a.id)
      from public.achievements a
      left join public.games g on g.id = a.game_id
      left join public.groups o on o.id = a.group_id
      where private.can_earn_achievement(me, a)), '[]'::jsonb),
    'unlocked', coalesce((
      select jsonb_agg(to_jsonb(u) - 'profile_id') from public.user_achievements u
      where u.profile_id = me), '[]'::jsonb),
    'borrow_requests', coalesce((
      select jsonb_agg(to_jsonb(b) - 'previous_item_status' || jsonb_build_object(
        'is_lender', b.requester_profile_id <> me,
        'requester_name', private.shown_name(me, b.requester_profile_id),
        'lender_name', coalesce(o.name, private.shown_name(me, b.lender_profile_id)),
        'game', case when private.can_see_game(g.id) then jsonb_build_object(
          'id', g.id, 'title', g.title, 'kind', g.kind, 'cover_url', g.cover_url) end
      ) order by b.updated_at desc)
      from public.borrow_requests b
      join public.user_library_items i on i.id = b.library_item_id
      join public.games g on g.id = i.game_id
      left join public.groups o on o.id = b.lender_group_id
      where b.requester_profile_id = me or b.lender_profile_id = me
        or public.is_group_member(b.lender_group_id)), '[]'::jsonb),
    'notifications', coalesce((
      select jsonb_agg(to_jsonb(n) - array['recipient_profile_id', 'pushed_at'] order by n.created_at desc)
      from (
        select x.* from public.notification_inbox x
        where x.recipient_profile_id = me order by x.created_at desc limit 100
      ) n), '[]'::jsonb)
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- RPC: Web Push
-- ---------------------------------------------------------------------------

-- Saves this device or changes what it wants to hear. Null keeps the current choices.
create function public.save_push_subscription(
  endpoint text, p256dh text, auth text, prefs jsonb default null, user_agent text default null
)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  me uuid := public.require_profile_id();
begin
  -- The same browser with another account: the previous one stops being told here.
  delete from public.push_subscriptions s
  where s.endpoint = save_push_subscription.endpoint and s.auth = save_push_subscription.auth
    and s.profile_id <> me;
  insert into public.push_subscriptions as s (profile_id, endpoint, p256dh, auth, prefs, user_agent)
  values (
    me, save_push_subscription.endpoint, save_push_subscription.p256dh, save_push_subscription.auth,
    coalesce(save_push_subscription.prefs,
      '{"tinder": true, "borrows": true, "friends": true, "achievements": true}'),
    left(save_push_subscription.user_agent, 300)
  )
  on conflict on constraint push_subscriptions_profile_id_endpoint_key do update set
    p256dh = excluded.p256dh, auth = excluded.auth,
    prefs = coalesce(save_push_subscription.prefs, s.prefs), user_agent = excluded.user_agent;
  -- Ten devices each: the ones unused for longest go.
  delete from public.push_subscriptions s where s.profile_id = me and s.id not in (
    select x.id from public.push_subscriptions x where x.profile_id = me
    order by x.updated_at desc, x.id limit 10);
exception when data_exception or integrity_constraint_violation then
  raise exception 'invalid_subscription';
end;
$$;

create function public.delete_push_subscription(endpoint text)
returns void
language sql volatile security definer
set search_path = public
as $$
  delete from public.push_subscriptions s
  where s.profile_id = public.require_profile_id() and s.endpoint = delete_push_subscription.endpoint;
$$;

-- Only for the `push-dispatch` function on the server: it returns the keys of other people.
-- Marking and reading in one step keeps two runs from sending the same notice twice.
create function public.claim_push_notifications(batch_size int default 100)
returns jsonb
language plpgsql volatile security definer
set search_path = public
as $$
declare
  claimed jsonb;
begin
  perform private.remind_due_borrows();
  with marked as (
    update public.notification_inbox n set pushed_at = now()
    where n.id in (
      select x.id from public.notification_inbox x
      where x.pushed_at is null and x.read_at is null and x.created_at > now() - interval '1 day'
      order by x.created_at limit least(greatest(batch_size, 1), 500)
      for update skip locked
    )
    returning n.*
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', m.id, 'kind', m.kind, 'title', m.title, 'body', m.body, 'payload', m.payload,
    'subscriptions', d.devices
  ) order by m.created_at), '[]'::jsonb) into claimed
  from marked m
  cross join lateral (
    select jsonb_agg(jsonb_build_object(
      'id', s.id, 'endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth, 'prefs', s.prefs)) as devices
    from public.push_subscriptions s where s.profile_id = m.recipient_profile_id
  ) d
  where d.devices is not null;
  return claimed;
end;
$$;

-- Afterwards: forgets the devices that no longer exist and leaves for later what failed.
create function public.settle_push_notifications(expired_subscription_ids uuid[], retry_ids uuid[])
returns void
language sql volatile security definer
set search_path = public
as $$
  delete from public.push_subscriptions s where s.id = any (expired_subscription_ids);
  update public.notification_inbox n set pushed_at = null where n.id = any (retry_ids);
$$;

-- ---------------------------------------------------------------------------
-- Earlier functions that must know about the new tables
-- ---------------------------------------------------------------------------

create or replace function public.get_tinder_room_pool(room_id uuid)
returns jsonb
language plpgsql stable security definer
set search_path = public
as $$
declare
  me uuid := public.require_profile_id();
  room public.tinder_rooms;
  copies jsonb;
  game_ids uuid[];
begin
  select r.* into room from public.tinder_rooms r
  where r.id = get_tinder_room_pool.room_id and r.id in (select public.my_tinder_room_ids());
  if room.id is null then
    raise exception 'room_not_found';
  end if;

  with items as materialized (
    select * from private.tinder_copies(room.id)
  ), known as materialized (
    select x.owner_user_id, x.visibility
    from (select distinct i.owner_user_id, i.visibility from items i) x
    where public.can_view_resource(x.owner_user_id, x.visibility)
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'game_id', i.game_id, 'owner_user_id', k.owner_user_id, 'platform_id', i.platform_id,
      'status', i.status, 'subscription_source', i.subscription_source,
      'text_dependency', i.text_dependency, 'knows_rules', i.knows_rules
    )), '[]'::jsonb), array_agg(distinct i.game_id)
  into copies, game_ids
  from items i
  left join known k on k.owner_user_id = i.owner_user_id and k.visibility = i.visibility;

  return jsonb_build_object(
    'copies', copies,
    'overrides', coalesce((
      select jsonb_agg(to_jsonb(o)) from public.game_community_overrides o
      where o.group_id = any (room.selected_library_group_ids || room.group_id)
        and o.game_id = any (game_ids) and public.is_group_member(o.group_id)), '[]'::jsonb),
    -- Matches the caller could already see, of the people in the room or of their group.
    'plays', coalesce((
      select jsonb_agg(to_jsonb(x)) from public.get_play_summaries(game_ids, array(
        select p.profile_id from public.tinder_room_participants p
        where p.room_id = room.id and p.profile_id is not null
      ), room.group_id) x), '[]'::jsonb)
  ) || (private.game_bundle(coalesce(game_ids, '{}')) - 'translations');
end;
$$;

-- Deleting the duplicate would take its matches along.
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
  delete from public.games g where g.id = source_game_id;
  update public.games g set
    external_ids = case when g.is_custom then g.external_ids else source_ids || g.external_ids end,
    updated_at = now()
  where g.id = target_game_id;
end;
$$;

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
    'schema_version', 4,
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
      from public.games g where g.is_custom and g.created_by_profile_id = me), '[]'::jsonb),
    -- Only my part: who else was there and what they voted is theirs.
    'tinder_rooms', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id, 'mode', r.mode, 'status', r.status, 'is_host', p.is_host,
        'joined_at', p.joined_at, 'created_at', r.created_at, 'expires_at', r.expires_at,
        'age_tier', p.age_tier, 'experience_level', p.experience_level,
        'matched_title', (
          select g.title from public.games g
          where g.id = r.matched_game_id and private.can_see_game(g.id)),
        'settings', case when p.is_host then jsonb_build_object(
          'code', r.code, 'active_filters', r.active_filters,
          'match_threshold_pct', r.match_threshold_pct, 'vetoes_per_player', r.vetoes_per_player,
          'guests', (
            select coalesce(jsonb_agg(jsonb_build_object('name', x.guest_name, 'age_tier', x.age_tier,
              'experience_level', x.experience_level)), '[]'::jsonb)
            from public.tinder_room_participants x
            where x.room_id = r.id and x.guest_name is not null)) end
      ) order by p.joined_at)
      from public.tinder_room_participants p join public.tinder_rooms r on r.id = p.room_id
      where p.profile_id = me), '[]'::jsonb),
    'tinder_votes', coalesce((
      select jsonb_agg(jsonb_build_object(
        'room_id', v.room_id, 'game_id', v.game_id, 'vote', v.vote, 'created_at', v.created_at,
        'title', (
          select g.title from public.games g where g.id = v.game_id and private.can_see_game(g.id))
      ) order by v.created_at)
      from public.tinder_votes v join public.tinder_room_participants p on p.id = v.participant_id
      where p.profile_id = me), '[]'::jsonb),
    'tinder_proposals', coalesce((
      select jsonb_agg(to_jsonb(p) - 'proposer_profile_id' order by p.created_at)
      from public.tinder_filter_proposals p where p.proposer_profile_id = me), '[]'::jsonb),
    'tinder_proposal_votes', coalesce((
      select jsonb_agg(to_jsonb(v) - 'voter_profile_id' order by v.created_at)
      from public.tinder_proposal_votes v where v.voter_profile_id = me), '[]'::jsonb),
    -- Whole when I wrote it down; otherwise only my own result. Opinions of others stay out.
    'play_sessions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id, 'played_at', s.played_at, 'is_mine', s.created_by_profile_id = me,
        'game', (
          select jsonb_build_object('title', g.title, 'kind', g.kind, 'external_ids', g.external_ids)
          from public.games g where g.id = s.game_id and private.can_see_game(g.id)),
        'details', case when s.created_by_profile_id = me then to_jsonb(s)
          - array['id', 'played_at', 'created_by_profile_id'] end,
        'my_result', (
          select to_jsonb(p) - array['id', 'session_id', 'profile_id', 'guest_name']
          from public.session_participants p where p.session_id = s.id and p.profile_id = me),
        'others', case when s.created_by_profile_id = me then (
          select jsonb_agg(jsonb_build_object(
            'name', coalesce(p.guest_name, private.shown_name(me, p.profile_id)), 'rank', p.rank,
            'score', p.score, 'is_winner', p.is_winner, 'faction_or_role', p.faction_or_role))
          from public.session_participants p
          where p.session_id = s.id and p.profile_id is distinct from me) end
      ) order by s.played_at)
      from public.play_sessions s
      where s.id in (select public.my_play_session_ids()) and (
        s.created_by_profile_id = me or exists (
          select 1 from public.session_participants p where p.session_id = s.id and p.profile_id = me))
    ), '[]'::jsonb),
    'player_ratings', coalesce((
      select jsonb_agg(to_jsonb(r) - 'profile_id') from public.player_ratings r
      where r.profile_id = me), '[]'::jsonb),
    'borrow_requests', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', b.id, 'status', b.status, 'due_date', b.due_date, 'notes', b.notes,
        'created_at', b.created_at, 'updated_at', b.updated_at,
        'i_lend', b.lender_profile_id is not distinct from me,
        'other', case when b.requester_profile_id = me
          then coalesce(o.name, private.shown_name(me, b.lender_profile_id))
          else private.shown_name(me, b.requester_profile_id) end,
        'title', case when private.can_see_game(g.id) then g.title end
      ) order by b.created_at)
      from public.borrow_requests b
      join public.user_library_items i on i.id = b.library_item_id
      join public.games g on g.id = i.game_id
      left join public.groups o on o.id = b.lender_group_id
      where me in (b.requester_profile_id, b.lender_profile_id)), '[]'::jsonb),
    'custom_achievements', coalesce((
      select jsonb_agg(to_jsonb(a) - 'created_by_profile_id' order by a.created_at)
      from public.achievements a where a.created_by_profile_id = me), '[]'::jsonb),
    'unlocked_achievements', coalesce((
      select jsonb_agg(jsonb_build_object(
        'title', a.title, 'tier', a.tier, 'unlocked_at', u.unlocked_at) order by u.unlocked_at)
      from public.user_achievements u join public.achievements a on a.id = u.achievement_id
      where u.profile_id = me), '[]'::jsonb),
    'notifications', coalesce((
      select jsonb_agg(to_jsonb(n) - 'recipient_profile_id' order by n.created_at)
      from public.notification_inbox n where n.recipient_profile_id = me), '[]'::jsonb),
    -- Without the address or the keys: with them anyone could send notices to the device.
    'push_devices', coalesce((
      select jsonb_agg(jsonb_build_object(
        'user_agent', s.user_agent, 'prefs', s.prefs, 'created_at', s.created_at) order by s.created_at)
      from public.push_subscriptions s where s.profile_id = me), '[]'::jsonb)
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
  -- Those of a group stay with it; the rest would be left without anyone who can see them.
  delete from public.achievements a
  where a.created_by_profile_id = me and not a.is_builtin and a.group_id is null;
  delete from auth.users u where u.id = (select auth.uid());
end;
$$;

-- ---------------------------------------------------------------------------
-- Function privileges. Closed by default since 0002; repeated so this file does not depend on
-- who runs it.
-- ---------------------------------------------------------------------------

revoke execute on all functions in schema private from public, anon, authenticated;

revoke execute on function
  public.vote_tinder_filter_proposal(uuid, boolean),
  public.publish_tinder_deck(uuid, int, uuid[]),
  public.my_play_session_ids(),
  public.mark_notifications_read(uuid[]),
  public.evaluate_my_achievements(),
  public.create_achievement(jsonb),
  public.delete_achievement(uuid),
  public.log_play_session(jsonb),
  public.update_play_session(uuid, jsonb),
  public.delete_play_session(uuid),
  public.rate_play_session(uuid, int, numeric),
  public.get_play_history(timestamptz),
  public.get_play_summaries(uuid[], uuid[], uuid),
  public.request_borrow(uuid, date, text),
  public.transition_borrow_request(uuid, text, date),
  public.get_activity(),
  public.save_push_subscription(text, text, text, jsonb, text),
  public.delete_push_subscription(text),
  public.claim_push_notifications(int),
  public.settle_push_notifications(uuid[], uuid[]),
  public.get_tinder_room_pool(uuid),
  public.admin_merge_games(uuid, uuid),
  public.claim_ghost_profile(text),
  public.export_my_data(),
  public.delete_my_account()
from public, anon, authenticated;

grant execute on function
  public.vote_tinder_filter_proposal(uuid, boolean),
  public.publish_tinder_deck(uuid, int, uuid[]),
  public.my_play_session_ids(),
  public.mark_notifications_read(uuid[]),
  public.evaluate_my_achievements(),
  public.create_achievement(jsonb),
  public.delete_achievement(uuid),
  public.log_play_session(jsonb),
  public.update_play_session(uuid, jsonb),
  public.delete_play_session(uuid),
  public.rate_play_session(uuid, int, numeric),
  public.get_play_history(timestamptz),
  public.get_play_summaries(uuid[], uuid[], uuid),
  public.request_borrow(uuid, date, text),
  public.transition_borrow_request(uuid, text, date),
  public.get_activity(),
  public.save_push_subscription(text, text, text, jsonb, text),
  public.delete_push_subscription(text),
  public.get_tinder_room_pool(uuid),
  public.admin_merge_games(uuid, uuid),
  public.claim_ghost_profile(text),
  public.export_my_data(),
  public.delete_my_account()
to authenticated;

-- Never for people: only the server function that sends the notices.
grant execute on function
  public.claim_push_notifications(int),
  public.settle_push_notifications(uuid[], uuid[])
to service_role;
