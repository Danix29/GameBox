-- GameBox, Phase 3: Tinder rooms, played live or over several days.
-- Contract: docs/SCHEMA.md

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.tinder_rooms (
  id uuid primary key default gen_random_uuid(),
  code text unique not null check (code ~ '^[A-HJ-NP-Z2-9]{10}$'),
  host_profile_id uuid not null references public.profiles (id) on delete cascade,
  group_id uuid references public.groups (id) on delete set null,
  -- `pass_and_play` is reserved: those games stay on the device that hosts them.
  mode text not null check (mode in ('live', 'async', 'pass_and_play')),
  status text not null default 'configuring' check (
    status in ('configuring', 'swiping', 'tiebreak', 'finished', 'cancelled')
  ),
  selected_library_profile_ids uuid[] not null default '{}'
    check (cardinality(selected_library_profile_ids) <= 50),
  selected_library_group_ids uuid[] not null default '{}'
    check (cardinality(selected_library_group_ids) <= 20),
  active_filters jsonb not null default '{}' check (jsonb_typeof(active_filters) = 'object'),
  deck_version int not null default 1,
  deck_game_ids uuid[] not null default '{}' check (cardinality(deck_game_ids) <= 5000),
  -- False from the moment the filters or the players change until someone publishes the new
  -- deck. An empty deck can also be a valid answer, so its size does not tell.
  deck_ready boolean not null default false,
  match_threshold_pct smallint not null default 100 check (match_threshold_pct between 51 and 100),
  vetoes_per_player smallint not null default 1 check (vetoes_per_player between 0 and 2),
  matched_game_id uuid references public.games (id) on delete set null,
  -- When the voting closes.
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index tinder_rooms_host_idx on public.tinder_rooms (host_profile_id);
create index tinder_rooms_group_idx on public.tinder_rooms (group_id);
create index tinder_rooms_matched_game_idx on public.tinder_rooms (matched_game_id);

-- Guests have no account: they count as players, not as voters.
create table public.tinder_room_participants (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.tinder_rooms (id) on delete cascade,
  profile_id uuid references public.profiles (id) on delete cascade,
  guest_name text check (char_length(btrim(guest_name)) between 1 and 40),
  age_tier text not null default 'unknown' check (age_tier in (
    'child_under_7', 'kid_7_11', 'teen_12_15', 'teen_16_17', 'adult_18_plus', 'unknown'
  )),
  experience_level smallint not null default 3 check (experience_level between 1 and 5),
  is_host boolean not null default false,
  joined_at timestamptz not null default now(),
  constraint tinder_room_participants_one_identity
    check ((profile_id is not null) <> (guest_name is not null))
);
create unique index tinder_room_participants_profile_key
  on public.tinder_room_participants (room_id, profile_id) where profile_id is not null;
create index tinder_room_participants_room_idx on public.tinder_room_participants (room_id);
create index tinder_room_participants_profile_idx on public.tinder_room_participants (profile_id);

create table public.tinder_filter_proposals (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.tinder_rooms (id) on delete cascade,
  proposer_profile_id uuid not null references public.profiles (id) on delete cascade,
  proposed_patch jsonb not null check (jsonb_typeof(proposed_patch) = 'object'),
  summary text check (char_length(summary) <= 200),
  status text not null default 'open' check (status in ('open', 'accepted', 'rejected', 'expired')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);
create index tinder_filter_proposals_room_idx on public.tinder_filter_proposals (room_id);
create index tinder_filter_proposals_proposer_idx
  on public.tinder_filter_proposals (proposer_profile_id);

create table public.tinder_proposal_votes (
  proposal_id uuid not null references public.tinder_filter_proposals (id) on delete cascade,
  voter_profile_id uuid not null references public.profiles (id) on delete cascade,
  approve boolean not null,
  created_at timestamptz not null default now(),
  primary key (proposal_id, voter_profile_id)
);
create index tinder_proposal_votes_voter_idx on public.tinder_proposal_votes (voter_profile_id);

-- A vote moves to the new deck version when its game is still in the deck, so there is only one
-- row per person and game.
create table public.tinder_votes (
  room_id uuid not null references public.tinder_rooms (id) on delete cascade,
  deck_version int not null default 1,
  game_id uuid not null references public.games (id) on delete cascade,
  participant_id uuid not null references public.tinder_room_participants (id) on delete cascade,
  vote text not null check (vote in ('no', 'yes', 'superlike', 'veto')),
  created_at timestamptz not null default now(),
  primary key (room_id, deck_version, game_id, participant_id)
);
create index tinder_votes_game_idx on public.tinder_votes (game_id);
create index tinder_votes_participant_idx on public.tinder_votes (participant_id);

create trigger tinder_rooms_updated_at before update on public.tinder_rooms
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Access
-- ---------------------------------------------------------------------------

create function private.is_blocked(p1 uuid, p2 uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from public.friendships f
    where f.status = 'blocked'
      and least(f.requester_id, f.addressee_id) = least(p1, p2)
      and greatest(f.requester_id, f.addressee_id) = greatest(p1, p2)
  );
$$;

-- Same rule as can_view_resource(), which only answers about the caller. A room shows what its
-- host may see, whoever asks.
create function private.can_view_as(viewer uuid, owner uuid, resource_visibility text)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select viewer = owner or (
    not private.is_blocked(viewer, owner) and case resource_visibility
      when 'friends' then exists (
        select 1 from public.friendships f
        where f.status = 'accepted'
          and least(f.requester_id, f.addressee_id) = least(viewer, owner)
          and greatest(f.requester_id, f.addressee_id) = greatest(viewer, owner)
      )
      when 'group' then exists (
        select 1 from public.group_members a
        join public.group_members b on b.group_id = a.group_id
        where a.profile_id = viewer and b.profile_id = owner
      )
      else false
    end
  );
$$;

create function private.can_see_game_as(viewer uuid, target_game_id uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from public.games g
    where g.id = target_game_id and (
      not g.is_custom
      or g.created_by_profile_id = viewer
      or exists (
        select 1 from public.user_library_items i
        where i.game_id = g.id and i.deleted_at is null and (
          private.can_view_as(viewer, i.owner_user_id, i.visibility)
          or exists (
            select 1 from public.group_members m
            where m.group_id = i.owner_group_id and m.profile_id = viewer
          )
        )
      )
    )
  );
$$;

-- Rooms the caller takes part in and may still enter: a block with the host or leaving the
-- group of the room closes it at once.
create function public.my_tinder_room_ids()
returns setof uuid
language sql stable security definer
set search_path = public
as $$
  select r.id
  from (select public.current_profile_id() as id) me
  join public.tinder_room_participants p on p.profile_id = me.id
  join public.tinder_rooms r on r.id = p.room_id
  where not private.is_blocked(me.id, r.host_profile_id)
    and (r.group_id is null or public.is_group_member(r.group_id));
$$;

alter table public.tinder_rooms enable row level security;
alter table public.tinder_room_participants enable row level security;
alter table public.tinder_filter_proposals enable row level security;
alter table public.tinder_proposal_votes enable row level security;
alter table public.tinder_votes enable row level security;

revoke all on
  public.tinder_rooms, public.tinder_room_participants, public.tinder_filter_proposals,
  public.tinder_proposal_votes, public.tinder_votes
from public, anon, authenticated;

-- The chosen libraries are left out: they would tell whose games are in the deck.
grant select (
  id, code, host_profile_id, group_id, mode, status, active_filters, deck_version, deck_game_ids,
  deck_ready, match_threshold_pct, vetoes_per_player, matched_game_id, expires_at, created_at,
  updated_at
) on public.tinder_rooms to authenticated;
-- So are age and experience: get_tinder_room() gives them only to those who may see them.
grant select (id, room_id, profile_id, guest_name, is_host, joined_at)
  on public.tinder_room_participants to authenticated;
grant select on public.tinder_filter_proposals, public.tinder_proposal_votes, public.tinder_votes
  to authenticated;

create policy tinder_rooms_select on public.tinder_rooms for select to authenticated
  using (id in (select public.my_tinder_room_ids()));

create policy tinder_room_participants_select on public.tinder_room_participants
  for select to authenticated using (room_id in (select public.my_tinder_room_ids()));

create policy tinder_filter_proposals_select on public.tinder_filter_proposals
  for select to authenticated using (room_id in (select public.my_tinder_room_ids()));

create policy tinder_proposal_votes_select on public.tinder_proposal_votes
  for select to authenticated using (voter_profile_id = (select public.current_profile_id()));

-- Secret ballot: until the room is finished, everyone reads only their own votes. Both
-- subqueries run under the policies above.
create policy tinder_votes_select on public.tinder_votes for select to authenticated
  using (
    participant_id in (
      select p.id from public.tinder_room_participants p
      where p.profile_id = (select public.current_profile_id())
    )
    or room_id in (select r.id from public.tinder_rooms r where r.status = 'finished')
  );

-- Private channel `tinder:<room id>`. The app only listens and shows who is there: every
-- broadcast comes from the functions below, so nobody can fake one.
create policy tinder_room_receive on realtime.messages for select to authenticated
  using (
    extension in ('broadcast', 'presence')
    and (select realtime.topic()) in (select 'tinder:' || x.id from public.my_tinder_room_ids() x (id))
  );
create policy tinder_room_presence on realtime.messages for insert to authenticated
  with check (
    extension = 'presence'
    and (select realtime.topic()) in (select 'tinder:' || x.id from public.my_tinder_room_ids() x (id))
  );

-- ---------------------------------------------------------------------------
-- Internal functions. All of them expect the room to be locked already.
-- ---------------------------------------------------------------------------

-- `room`: something other than the votes changed. `progress`: a vote. The message says nothing
-- else, because everyone in the room receives it.
create function private.notify_tinder_room(target_room_id uuid, event text default 'room')
returns void
language sql volatile security definer
set search_path = public
as $$
  select realtime.send('{}'::jsonb, event, 'tinder:' || target_room_id, true);
$$;

-- The deadline counts even if nobody has opened the room since.
create function private.tinder_status(stored text, expires_at timestamptz)
returns text
language sql stable
set search_path = public
as $$
  select case
    when expires_at > now() or expires_at is null then stored
    when stored = 'configuring' then 'cancelled'
    when stored = 'swiping' then 'tiebreak'
    else stored
  end;
$$;

-- Every change to a room starts here: the row lock makes them run one after another, so vetoes,
-- matches and majorities are always counted on settled data.
create function private.lock_tinder_room(target_room_id uuid, host_only boolean default false)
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
  end if;
  return room;
end;
$$;

create function private.is_minor_tier(age_tier text)
returns boolean
language sql immutable
set search_path = public
as $$
  select age_tier in ('child_under_7', 'kid_7_11', 'teen_12_15');
$$;

create function private.tinder_has_minor(target_room_id uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from public.tinder_room_participants p
    where p.room_id = target_room_id and private.is_minor_tier(p.age_tier)
  );
$$;

-- With a minor in the room, only an adult host may turn the parental filter off.
create function private.can_apply_tinder_patch(target_room_id uuid, author uuid, patch jsonb)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select not patch ? 'parentalFilter'
    or patch -> 'parentalFilter' = 'true'::jsonb
    or not private.tinder_has_minor(target_room_id)
    or exists (
      select 1 from public.tinder_room_participants p
      where p.room_id = target_room_id and p.profile_id = author and p.is_host
        and not private.is_minor_tier(p.age_tier)
    );
$$;

-- Same fields as recommenderFiltersSchema in packages/core, without playerCount: a room counts
-- its own players.
create function private.check_tinder_filters(patch jsonb)
returns jsonb
language plpgsql immutable
set search_path = public
as $$
declare
  field record;
  is_valid boolean;
begin
  if jsonb_typeof(patch) is distinct from 'object' then
    raise exception 'invalid_filters';
  end if;
  for field in select e.key, e.value, jsonb_typeof(e.value) as type from jsonb_each(patch) e loop
    is_valid := case
      when field.key in ('maxDurationMin', 'maxSetupMin') then
        field.value::text ~ '^(null|[0-9]{1,4}|10000)$'
      when field.key = 'experienceLevel' then field.value::text ~ '^(null|[1-5])$'
      when field.key = 'missingCopyPenalty' then field.value::text ~ '^([0-9]{1,2}|100)$'
      when field.key in (
        'requireKnowsRules', 'onlyCompleteCopies', 'includeSubscriptions', 'includeFamilyShared',
        'includeUnofficialLocal', 'showOutOfRange', 'pileOfShameMode'
      ) then field.type = 'boolean'
      when field.key = 'parentalFilter' then field.type in ('boolean', 'null')
      when field.key in ('tableSpace', 'noiseLevel', 'maxTextDependency') then
        field.type in ('string', 'null') and field.value <@ case field.key
          when 'tableSpace' then '[null, "none", "small", "medium", "large"]'::jsonb
          when 'noiseLevel' then '[null, "quiet", "talkative", "loud"]'::jsonb
          else '[null, "none", "low", "medium", "high"]'::jsonb
        end
      when field.key in ('motivations', 'kinds') and field.type = 'array' then
        jsonb_array_length(field.value) <= 10 and field.value <@ case field.key
          when 'kinds' then '["board", "video", "utility", "party"]'::jsonb
          else '["risas_caos", "estrategia_cerebro", "cooperativo_equipo", "historia_inmersion",
            "cozy_relax", "tension_competitiva", "reflejos_accion", "deduccion_faroleo",
            "creatividad_dibujo", "rapido_filler"]'::jsonb
        end
      else false
    end;
    if not is_valid then
      raise exception 'invalid_filters';
    end if;
  end loop;
  return patch;
end;
$$;

-- Copies that take part in a room: those its host may see in the chosen libraries, never the
-- ones marked `private`. Nothing from someone who has a block with any player, and a custom
-- game only when every player may see it.
create function private.tinder_copies(target_room_id uuid)
returns setof public.user_library_items
language sql stable security definer
set search_path = public
as $$
  with room as materialized (
    select r.* from public.tinder_rooms r where r.id = target_room_id
  ), players as materialized (
    select p.profile_id from public.tinder_room_participants p
    where p.room_id = target_room_id and p.profile_id is not null
  ), owners as materialized (
    select o.id,
      private.can_view_as(o.host, o.id, 'friends') as sees_friends,
      private.can_view_as(o.host, o.id, 'group') as sees_group
    from (
      select distinct x.id, r.host_profile_id as host
      from room r cross join unnest(r.selected_library_profile_ids) x (id)
    ) o
    where not exists (select 1 from players p where private.is_blocked(p.profile_id, o.id))
  ), copies as (
    select i.*
    from owners o join public.user_library_items i on i.owner_user_id = o.id
    where (i.visibility = 'friends' and o.sees_friends)
      or (i.visibility = 'group' and o.sees_group)
    union all
    select i.*
    from room r
    join public.group_members m
      on m.profile_id = r.host_profile_id and m.group_id = any (r.selected_library_group_ids)
    join public.user_library_items i on i.owner_group_id = m.group_id
  )
  select c.*
  from copies c join public.games g on g.id = c.game_id
  where c.deleted_at is null
    and c.status not in ('wishlist', 'sold_lost', 'lent_out')
    and (not g.is_custom or not exists (
      select 1 from players p where not private.can_see_game_as(p.profile_id, g.id)
    ));
$$;

create function private.finish_tinder_room(target_room_id uuid, new_status text, game uuid default null)
returns void
language plpgsql security definer
set search_path = public
as $$
begin
  update public.tinder_rooms r set status = new_status, matched_game_id = game
  where r.id = target_room_id;
  update public.tinder_filter_proposals p set status = 'expired', resolved_at = now()
  where p.room_id = target_room_id and p.status = 'open';
  perform private.notify_tinder_room(target_room_id);
end;
$$;

-- Ends the voting when a game reaches the threshold without vetoes, or when no card is left.
-- Mirrors evaluateGameVotes() in packages/core.
create function private.settle_tinder_room(target_room_id uuid)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  room public.tinder_rooms;
  voters int;
  winner uuid;
begin
  select r.* into room from public.tinder_rooms r where r.id = target_room_id;
  if room.status <> 'swiping' or not room.deck_ready then
    return;
  end if;
  select count(*) into voters from public.tinder_room_participants p
  where p.room_id = room.id and p.profile_id is not null;

  select v.game_id into winner
  from public.tinder_votes v
  where v.room_id = room.id and v.deck_version = room.deck_version
  group by v.game_id
  having bool_and(v.vote <> 'veto')
    and count(*) filter (where v.vote in ('yes', 'superlike'))
      >= ceil(voters * room.match_threshold_pct / 100.0)
  order by sum(case v.vote when 'superlike' then 2 when 'yes' then 1 else 0 end) desc,
    array_position(room.deck_game_ids, v.game_id)
  limit 1;
  if winner is not null then
    perform private.finish_tinder_room(room.id, 'finished', winner);
    return;
  end if;

  if not exists (
    select 1
    from unnest(room.deck_game_ids) d (id)
    join public.games g on g.id = d.id
    left join (
      select v.game_id, count(*) as votes, bool_or(v.vote = 'veto') as vetoed
      from public.tinder_votes v
      where v.room_id = room.id and v.deck_version = room.deck_version
      group by v.game_id
    ) t on t.game_id = d.id
    where not coalesce(t.vetoed, false) and coalesce(t.votes, 0) < voters
  ) then
    update public.tinder_rooms r set status = 'tiebreak' where r.id = room.id;
    perform private.notify_tinder_room(room.id);
  end if;
end;
$$;

-- New filters mean a new deck. After a tiebreak it also opens the voting again.
create function private.apply_tinder_filters(target_room_id uuid, patch jsonb)
returns void
language sql volatile security definer
set search_path = public
as $$
  update public.tinder_rooms r set
    active_filters = r.active_filters || patch,
    deck_version = r.deck_version + 1,
    deck_ready = false,
    status = case r.status when 'tiebreak' then 'swiping' else r.status end,
    expires_at = case r.status
      when 'tiebreak' then greatest(r.expires_at, now() + interval '1 day') else r.expires_at end
  where r.id = target_room_id;
$$;

-- Strict majority of the people with an account who are in the room now. Mirrors
-- evaluateProposalMajority() in packages/core.
create function private.resolve_tinder_proposal(target_proposal_id uuid)
returns text
language plpgsql security definer
set search_path = public
as $$
declare
  proposal public.tinder_filter_proposals;
  voters int;
  approvals int;
  rejections int;
  outcome text;
begin
  select p.* into proposal from public.tinder_filter_proposals p
  where p.id = target_proposal_id for update;
  if proposal.status is distinct from 'open' then
    return proposal.status;
  end if;
  select count(*), count(*) filter (where v.approve), count(*) filter (where not v.approve)
  into voters, approvals, rejections
  from public.tinder_room_participants p
  left join public.tinder_proposal_votes v
    on v.proposal_id = proposal.id and v.voter_profile_id = p.profile_id
  where p.room_id = proposal.room_id and p.profile_id is not null;

  if approvals * 2 > voters then
    -- Checked again: a minor may have joined after it was proposed.
    outcome := case when private.can_apply_tinder_patch(
      proposal.room_id, proposal.proposer_profile_id, proposal.proposed_patch
    ) then 'accepted' else 'rejected' end;
  elsif rejections * 2 >= voters then
    outcome := 'rejected';
  else
    return 'open';
  end if;
  update public.tinder_filter_proposals p set status = outcome, resolved_at = now()
  where p.id = proposal.id;
  if outcome = 'accepted' then
    perform private.apply_tinder_filters(proposal.room_id, proposal.proposed_patch);
  end if;
  return outcome;
end;
$$;

-- Someone came in or left: the deck depends on who plays, and majorities on how many vote.
create function private.on_tinder_people_changed(target_room_id uuid)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  proposal uuid;
begin
  update public.tinder_rooms r set deck_version = r.deck_version + 1, deck_ready = false
  where r.id = target_room_id and r.status = 'swiping';
  for proposal in
    select p.id from public.tinder_filter_proposals p
    where p.room_id = target_room_id and p.status = 'open' order by p.created_at
  loop
    perform private.resolve_tinder_proposal(proposal);
  end loop;
  perform private.notify_tinder_room(target_room_id);
end;
$$;

-- ---------------------------------------------------------------------------
-- Leaving a room, whatever the reason
-- ---------------------------------------------------------------------------

create function private.on_tinder_participant_deleted()
returns trigger
language plpgsql security definer
set search_path = public
as $$
declare
  room public.tinder_rooms;
begin
  select r.* into room from public.tinder_rooms r where r.id = old.room_id for update;
  -- No row when the whole room is being deleted.
  if room.id is null or room.status in ('finished', 'cancelled') then
    return null;
  end if;
  if old.is_host then
    perform private.finish_tinder_room(room.id, 'cancelled');
  else
    perform private.on_tinder_people_changed(room.id);
  end if;
  return null;
end;
$$;

create trigger tinder_room_participants_deleted after delete on public.tinder_room_participants
  for each row execute function private.on_tinder_participant_deleted();

-- Rooms are locked before their participants, as in every other function, to avoid deadlocks.
create function private.leave_open_tinder_rooms(room_ids uuid[], person uuid)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  open_rooms uuid[];
begin
  select array_agg(x.id) into open_rooms from (
    select r.id from public.tinder_rooms r
    where r.id = any (room_ids) and r.status in ('configuring', 'swiping', 'tiebreak')
    order by r.id for update
  ) x;
  delete from public.tinder_room_participants p
  where p.room_id = any (open_rooms) and p.profile_id = person;
end;
$$;

create function private.leave_tinder_rooms_on_block()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  perform private.leave_open_tinder_rooms(array(
    select r.id from public.tinder_rooms r where r.host_profile_id = new.requester_id
  ), new.addressee_id);
  perform private.leave_open_tinder_rooms(array(
    select r.id from public.tinder_rooms r where r.host_profile_id = new.addressee_id
  ), new.requester_id);
  return null;
end;
$$;

create trigger friendships_leave_tinder_rooms
  after insert or update of status on public.friendships
  for each row when (new.status = 'blocked')
  execute function private.leave_tinder_rooms_on_block();

create function private.leave_tinder_rooms_on_group_exit()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  -- When the whole group is deleted its row is already gone, and its rooms go on without it.
  if exists (select 1 from public.groups g where g.id = old.group_id) then
    perform private.leave_open_tinder_rooms(array(
      select r.id from public.tinder_rooms r where r.group_id = old.group_id
    ), old.profile_id);
  end if;
  return null;
end;
$$;

create trigger group_members_leave_tinder_rooms after delete on public.group_members
  for each row execute function private.leave_tinder_rooms_on_group_exit();

-- Arrays have no foreign keys: this keeps them free of accounts and groups that no longer exist.
create function private.forget_tinder_library()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  if tg_table_name = 'profiles' then
    update public.tinder_rooms r
    set selected_library_profile_ids = array_remove(r.selected_library_profile_ids, old.id)
    where old.id = any (r.selected_library_profile_ids);
  else
    update public.tinder_rooms r
    set selected_library_group_ids = array_remove(r.selected_library_group_ids, old.id)
    where old.id = any (r.selected_library_group_ids);
  end if;
  return null;
end;
$$;

create trigger profiles_forget_tinder_library after delete on public.profiles
  for each row execute function private.forget_tinder_library();
create trigger groups_forget_tinder_library after delete on public.groups
  for each row execute function private.forget_tinder_library();

-- ---------------------------------------------------------------------------
-- RPC: preparing a room
-- ---------------------------------------------------------------------------

-- Shared by creating and updating. The table constraints check the rest.
create function private.save_tinder_settings(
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

create function public.create_tinder_room(
  room_mode text, library_profile_ids uuid[], library_group_ids uuid[], filters jsonb default '{}',
  threshold_pct int default 100, vetoes int default 1, target_group_id uuid default null,
  guests jsonb default '[]', closes_at timestamptz default null
)
returns uuid
language plpgsql security definer
set search_path = public
as $$
declare
  me uuid := public.require_profile_id();
  created uuid;
begin
  if room_mode is null or room_mode not in ('live', 'async') then
    raise exception 'invalid_room';
  end if;
  if target_group_id is not null and not public.is_group_member(target_group_id) then
    raise exception 'group_not_found';
  end if;
  if closes_at not between now() + interval '5 minutes' and now() + interval '31 days' then
    raise exception 'invalid_room';
  end if;
  if (
    select count(*) from public.tinder_rooms r
    where r.host_profile_id = me
      and private.tinder_status(r.status, r.expires_at) in ('configuring', 'swiping', 'tiebreak')
  ) >= 20 then
    raise exception 'too_many_rooms';
  end if;

  insert into public.tinder_rooms (code, host_profile_id, group_id, mode, expires_at)
  values (public.generate_invite_code(), me, target_group_id, room_mode, coalesce(
    closes_at, now() + case room_mode when 'live' then interval '1 day' else interval '7 days' end))
  returning id into created;
  insert into public.tinder_room_participants (room_id, profile_id, age_tier, experience_level, is_host)
  select created, p.id, private.age_tier(p.birth_year), p.experience_level, true
  from public.profiles p where p.id = me;
  perform private.save_tinder_settings(
    created, library_profile_ids, library_group_ids, filters, threshold_pct, vetoes, guests);
  return created;
end;
$$;

-- Only in the lobby: once people vote, the filters belong to everyone.
create function public.update_tinder_room(
  room_id uuid, library_profile_ids uuid[], library_group_ids uuid[], filters jsonb,
  threshold_pct int, vetoes int, guests jsonb default '[]'
)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  room public.tinder_rooms := private.lock_tinder_room(update_tinder_room.room_id, true);
begin
  if room.status <> 'configuring' then
    raise exception 'room_already_started';
  end if;
  perform private.save_tinder_settings(
    room.id, library_profile_ids, library_group_ids, filters, threshold_pct, vetoes, guests);
  perform private.notify_tinder_room(room.id);
end;
$$;

-- One error for every refusal, so a block or a private group cannot be told from a wrong code.
create function public.join_tinder_room(code text)
returns uuid
language plpgsql security definer
set search_path = public
as $$
declare
  me uuid := public.require_profile_id();
  room public.tinder_rooms;
  my_tier text;
begin
  select r.* into room from public.tinder_rooms r
  where r.code = upper(btrim(join_tinder_room.code)) for update;
  if room.id in (select public.my_tinder_room_ids()) then
    return room.id;
  end if;
  if room.id is null
    or private.tinder_status(room.status, room.expires_at) not in ('configuring', 'swiping')
    or private.is_blocked(me, room.host_profile_id)
    or (room.group_id is not null and not public.is_group_member(room.group_id)) then
    raise exception 'room_not_available';
  end if;
  if (select count(*) from public.tinder_room_participants p where p.room_id = room.id) >= 20 then
    raise exception 'room_full';
  end if;

  insert into public.tinder_room_participants (room_id, profile_id, age_tier, experience_level)
  select room.id, p.id, private.age_tier(p.birth_year), p.experience_level
  from public.profiles p where p.id = me
  returning age_tier into my_tier;
  -- Turning the parental filter off was a decision about other people.
  if private.is_minor_tier(my_tier) then
    update public.tinder_rooms r set active_filters = r.active_filters - 'parentalFilter'
    where r.id = room.id and r.active_filters -> 'parentalFilter' = 'false'::jsonb;
  end if;
  perform private.on_tinder_people_changed(room.id);
  return room.id;
end;
$$;

-- To leave, or for the host to take someone out. When the host leaves, the room is cancelled.
create function public.remove_tinder_participant(participant_id uuid)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  me uuid := public.require_profile_id();
  room public.tinder_rooms;
  target public.tinder_room_participants;
begin
  select p.* into target from public.tinder_room_participants p
  where p.id = remove_tinder_participant.participant_id;
  room := private.lock_tinder_room(target.room_id);
  if room.host_profile_id <> me and target.profile_id is distinct from me then
    raise exception 'host_only';
  end if;
  if room.status in ('finished', 'cancelled') then
    raise exception 'voting_closed';
  end if;
  if target.is_host then
    perform private.finish_tinder_room(room.id, 'cancelled');
    return;
  end if;
  -- Whoever is taken out knows the code.
  if target.profile_id <> me then
    update public.tinder_rooms r set code = public.generate_invite_code() where r.id = room.id;
  end if;
  delete from public.tinder_room_participants p where p.id = target.id;
end;
$$;

create function public.start_tinder_room(room_id uuid)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  room public.tinder_rooms := private.lock_tinder_room(start_tinder_room.room_id, true);
begin
  if room.status <> 'configuring' then
    raise exception 'room_already_started';
  end if;
  if (
    select count(*) from public.tinder_room_participants p
    where p.room_id = room.id and p.profile_id is not null
  ) < 2 then
    raise exception 'not_enough_players';
  end if;
  update public.tinder_rooms r set status = 'swiping' where r.id = room.id;
  perform private.notify_tinder_room(room.id);
end;
$$;

-- ---------------------------------------------------------------------------
-- RPC: reading a room
-- ---------------------------------------------------------------------------

create function public.get_tinder_room(room_id uuid)
returns jsonb
language plpgsql stable security definer
set search_path = public
as $$
declare
  me uuid := public.require_profile_id();
  room public.tinder_rooms;
  mine public.tinder_room_participants;
begin
  select r.* into room from public.tinder_rooms r
  where r.id = get_tinder_room.room_id and r.id in (select public.my_tinder_room_ids());
  if room.id is null then
    raise exception 'room_not_found';
  end if;
  select p.* into mine from public.tinder_room_participants p
  where p.room_id = room.id and p.profile_id = me;

  return jsonb_build_object(
    'room', to_jsonb(room)
      - array['selected_library_profile_ids', 'selected_library_group_ids', 'host_profile_id']
      || jsonb_build_object('status', private.tinder_status(room.status, room.expires_at)),
    'group_name', (select g.name from public.groups g where g.id = room.group_id),
    'my_participant_id', mine.id,
    'is_host', mine.is_host,
    'has_minor', private.tinder_has_minor(room.id),
    -- Only for the host, who chose them.
    'libraries', case when mine.is_host then jsonb_build_object(
      'profile_ids', room.selected_library_profile_ids, 'group_ids', room.selected_library_group_ids) end,
    'participants', (
      select jsonb_agg(jsonb_build_object(
        'id', p.id, 'profile_id', p.profile_id, 'is_host', p.is_host, 'joined_at', p.joined_at,
        'name', case
          when p.guest_name is not null then p.guest_name
          when p.profile_id <> me and (
            q.privacy_default = 'private' or private.is_blocked(me, p.profile_id)
          ) then q.username
          else q.display_name
        end,
        -- Same people as get_participants_recommender_meta().
        'age_tier', case when seen.is_visible then p.age_tier else 'unknown' end,
        'experience_level', case when seen.is_visible then p.experience_level end
      ) order by p.joined_at, p.id)
      from public.tinder_room_participants p
      left join public.profiles q on q.id = p.profile_id
      cross join lateral (
        select p.guest_name is not null or p.profile_id = me or (
          q.privacy_default <> 'private' and (
            public.can_view_resource(p.profile_id, 'friends')
            or public.can_view_resource(p.profile_id, 'group')
          )
        ) as is_visible
      ) seen
      where p.room_id = room.id
    ),
    'proposals', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id, 'proposer_profile_id', p.proposer_profile_id, 'proposed_patch', p.proposed_patch,
        'summary', p.summary, 'status', p.status, 'created_at', p.created_at,
        'approve_count', t.approvals, 'reject_count', t.rejections, 'my_vote', t.my_vote
      ) order by p.created_at)
      from public.tinder_filter_proposals p
      cross join lateral (
        select count(*) filter (where v.approve) as approvals,
          count(*) filter (where not v.approve) as rejections,
          bool_or(v.approve) filter (where v.voter_profile_id = me) as my_vote
        from public.tinder_proposal_votes v
        join public.tinder_room_participants x
          on x.room_id = p.room_id and x.profile_id = v.voter_profile_id
        where v.proposal_id = p.id
      ) t
      where p.room_id = room.id and p.status = 'open'
        and p.created_at > now() - interval '1 day'
    ), '[]'::jsonb),
    'my_votes', coalesce((
      select jsonb_agg(jsonb_build_object('game_id', v.game_id, 'vote', v.vote))
      from public.tinder_votes v
      where v.participant_id = mine.id and v.deck_version = room.deck_version
    ), '[]'::jsonb),
    'vetoes_left', greatest(0, room.vetoes_per_player - (
      select count(*) from public.tinder_votes v where v.participant_id = mine.id and v.vote = 'veto'
    )),
    'matched_game', private.game_bundle(array[room.matched_game_id]) -> 'games' -> 0
  );
end;
$$;

-- What the recommender needs to build the deck. An owner is named only to those who could
-- already see that copy in the owner's library.
create function public.get_tinder_room_pool(room_id uuid)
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
        and o.game_id = any (game_ids) and public.is_group_member(o.group_id)), '[]'::jsonb)
  ) || (private.game_bundle(coalesce(game_ids, '{}')) - 'translations');
end;
$$;

-- Totals only. While people vote it tells how many have voted, never what: the count of yes
-- appears when the voting is over.
create function public.get_tinder_room_progress(room_id uuid)
returns jsonb
language plpgsql stable security definer
set search_path = public
as $$
declare
  room public.tinder_rooms;
  current_status text;
  is_open boolean;
begin
  perform public.require_profile_id();
  select r.* into room from public.tinder_rooms r
  where r.id = get_tinder_room_progress.room_id and r.id in (select public.my_tinder_room_ids());
  if room.id is null then
    raise exception 'room_not_found';
  end if;
  current_status := private.tinder_status(room.status, room.expires_at);
  is_open := current_status not in ('tiebreak', 'finished');

  return jsonb_build_object(
    'status', current_status,
    'deck_version', room.deck_version,
    'matched_game_id', room.matched_game_id,
    'total_participants', (
      select count(*) from public.tinder_room_participants p
      where p.room_id = room.id and p.profile_id is not null),
    'games', coalesce((
      select jsonb_agg(jsonb_build_object(
        'game_id', t.game_id, 'voted_count', t.votes, 'vetoed', t.vetoed,
        'matched', t.game_id is not distinct from room.matched_game_id,
        'yes_count', case when not is_open then t.yes end,
        'superlike_count', case when not is_open then t.superlike end))
      from (
        select v.game_id, count(*) as votes, bool_or(v.vote = 'veto') as vetoed,
          count(*) filter (where v.vote = 'yes') as yes,
          count(*) filter (where v.vote = 'superlike') as superlike
        from public.tinder_votes v
        where v.room_id = room.id and v.deck_version = room.deck_version
        group by v.game_id
      ) t), '[]'::jsonb),
    'people', coalesce((
      select jsonb_agg(jsonb_build_object('participant_id', t.participant_id, 'voted_count', t.votes))
      from (
        select v.participant_id, count(*) as votes from public.tinder_votes v
        where v.room_id = room.id and v.deck_version = room.deck_version
        group by v.participant_id
      ) t), '[]'::jsonb)
  );
end;
$$;

create function public.list_my_tinder_rooms()
returns table (
  id uuid, mode text, status text, is_host boolean, host_name text, group_name text, players int,
  deck_size int, my_votes int, matched_title text, expires_at timestamptz, updated_at timestamptz
)
language sql stable security definer
set search_path = public
as $$
  select r.id, r.mode, private.tinder_status(r.status, r.expires_at), mine.is_host,
    case when h.privacy_default = 'private' and not mine.is_host then h.username else h.display_name end,
    g.name,
    (select count(*)::int from public.tinder_room_participants p where p.room_id = r.id),
    cardinality(r.deck_game_ids),
    (select count(*)::int from public.tinder_votes v
      where v.participant_id = mine.id and v.deck_version = r.deck_version),
    m.title, r.expires_at, r.updated_at
  from public.tinder_rooms r
  join public.tinder_room_participants mine
    on mine.room_id = r.id and mine.profile_id = (select public.current_profile_id())
  join public.profiles h on h.id = r.host_profile_id
  left join public.groups g on g.id = r.group_id
  left join public.games m on m.id = r.matched_game_id and private.can_see_game(m.id)
  where r.id in (select public.my_tinder_room_ids())
  order by r.updated_at desc
  limit 30;
$$;

-- ---------------------------------------------------------------------------
-- RPC: voting
-- ---------------------------------------------------------------------------

-- The order comes from the recommender, which runs on the phones. The first deck published for
-- a version wins. What counts is decided here: only games of the chosen libraries get in, never
-- a vetoed one nor, with the parental filter on, one for people over 16.
create function public.publish_tinder_deck(room_id uuid, deck_version int, game_ids uuid[])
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

create function public.cast_tinder_vote(room_id uuid, game_id uuid, vote text)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  me uuid := public.require_profile_id();
  room public.tinder_rooms := private.lock_tinder_room(cast_tinder_vote.room_id);
  mine uuid;
  vetoes_left int;
begin
  if room.status <> 'swiping' then
    raise exception 'voting_closed';
  end if;
  if not room.deck_ready then
    raise exception 'deck_outdated';
  end if;
  if cast_tinder_vote.game_id is null or cast_tinder_vote.game_id <> all (room.deck_game_ids) then
    raise exception 'card_not_in_deck';
  end if;
  if exists (
    select 1 from public.tinder_votes v
    where v.room_id = room.id and v.game_id = cast_tinder_vote.game_id and v.vote = 'veto'
  ) then
    raise exception 'card_vetoed';
  end if;
  select p.id into mine from public.tinder_room_participants p
  where p.room_id = room.id and p.profile_id = me;
  -- Counted in the whole room, so a new deck does not give vetoes back.
  select room.vetoes_per_player - count(*) into vetoes_left
  from public.tinder_votes v where v.participant_id = mine and v.vote = 'veto';
  if cast_tinder_vote.vote = 'veto' then
    if vetoes_left <= 0 then
      raise exception 'no_vetoes_left';
    end if;
    vetoes_left := vetoes_left - 1;
  end if;

  insert into public.tinder_votes (room_id, deck_version, game_id, participant_id, vote)
  values (room.id, room.deck_version, cast_tinder_vote.game_id, mine, cast_tinder_vote.vote)
  on conflict on constraint tinder_votes_pkey do update set vote = excluded.vote, created_at = now();
  perform private.settle_tinder_room(room.id);
  perform private.notify_tinder_room(room.id, 'progress');

  return (
    select jsonb_build_object(
      'status', r.status, 'matched_game_id', r.matched_game_id, 'vetoes_left', greatest(0, vetoes_left))
    from public.tinder_rooms r where r.id = room.id
  );
end;
$$;

create function public.propose_tinder_filter_change(room_id uuid, patch jsonb, summary text default null)
returns uuid
language plpgsql security definer
set search_path = public
as $$
declare
  me uuid := public.require_profile_id();
  room public.tinder_rooms := private.lock_tinder_room(propose_tinder_filter_change.room_id);
  created uuid;
begin
  if room.status not in ('configuring', 'swiping', 'tiebreak') then
    raise exception 'voting_closed';
  end if;
  if private.check_tinder_filters(patch) = '{}'::jsonb then
    raise exception 'invalid_filters';
  end if;
  if not private.can_apply_tinder_patch(room.id, me, patch) then
    raise exception 'parental_locked';
  end if;
  -- One open proposal each, and none for longer than a day.
  update public.tinder_filter_proposals p set status = 'expired', resolved_at = now()
  where p.room_id = room.id and p.status = 'open'
    and (p.proposer_profile_id = me or p.created_at <= now() - interval '1 day');
  insert into public.tinder_filter_proposals (room_id, proposer_profile_id, proposed_patch, summary)
  values (room.id, me, patch,
    nullif(left(btrim(propose_tinder_filter_change.summary), 200), ''))
  returning id into created;
  insert into public.tinder_proposal_votes (proposal_id, voter_profile_id, approve)
  values (created, me, true);
  perform private.resolve_tinder_proposal(created);
  perform private.notify_tinder_room(room.id);
  return created;
end;
$$;

create function public.vote_tinder_filter_proposal(proposal_id uuid, approve boolean)
returns text
language plpgsql security definer
set search_path = public
as $$
declare
  me uuid := public.require_profile_id();
  target_room_id uuid;
  proposal public.tinder_filter_proposals;
  outcome text;
begin
  select p.room_id into target_room_id from public.tinder_filter_proposals p
  where p.id = vote_tinder_filter_proposal.proposal_id;
  perform private.lock_tinder_room(target_room_id);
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

-- ---------------------------------------------------------------------------
-- RPC: ending without a match
-- ---------------------------------------------------------------------------

create function public.close_tinder_voting(room_id uuid)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  room public.tinder_rooms := private.lock_tinder_room(close_tinder_voting.room_id, true);
begin
  if room.status <> 'swiping' then
    raise exception 'voting_closed';
  end if;
  update public.tinder_rooms r set status = 'tiebreak' where r.id = room.id;
  perform private.notify_tinder_room(room.id);
end;
$$;

-- Never touches the parental filter, not even for the host.
create function public.relax_tinder_filters(room_id uuid, patch jsonb)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  room public.tinder_rooms := private.lock_tinder_room(relax_tinder_filters.room_id, true);
begin
  if room.status <> 'tiebreak' then
    raise exception 'voting_closed';
  end if;
  if private.check_tinder_filters(patch) ? 'parentalFilter' then
    raise exception 'parental_locked';
  end if;
  perform private.apply_tinder_filters(room.id, patch);
  perform private.notify_tinder_room(room.id);
end;
$$;

-- The winner of the top 3 or of the roulette.
create function public.resolve_tinder_tiebreak(room_id uuid, game_id uuid)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  room public.tinder_rooms := private.lock_tinder_room(resolve_tinder_tiebreak.room_id, true);
begin
  if room.status <> 'tiebreak' then
    raise exception 'voting_closed';
  end if;
  if resolve_tinder_tiebreak.game_id is null
    or resolve_tinder_tiebreak.game_id <> all (room.deck_game_ids)
    or exists (
      select 1 from public.tinder_votes v
      where v.room_id = room.id and v.game_id = resolve_tinder_tiebreak.game_id and v.vote = 'veto'
    ) then
    raise exception 'card_not_in_deck';
  end if;
  perform private.finish_tinder_room(room.id, 'finished', resolve_tinder_tiebreak.game_id);
end;
$$;

-- ---------------------------------------------------------------------------
-- Earlier functions that must know about the new tables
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
  update public.tinder_rooms r
  set selected_library_profile_ids = array_replace(r.selected_library_profile_ids, ghost, me)
  where ghost = any (r.selected_library_profile_ids);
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
    'schema_version', 3,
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
      from public.tinder_proposal_votes v where v.voter_profile_id = me), '[]'::jsonb)
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Function privileges. Closed by default since 0002; repeated so this file does not depend on
-- who runs it.
-- ---------------------------------------------------------------------------

revoke execute on all functions in schema private from public, anon, authenticated;

revoke execute on function
  public.my_tinder_room_ids(),
  public.create_tinder_room(text, uuid[], uuid[], jsonb, int, int, uuid, jsonb, timestamptz),
  public.update_tinder_room(uuid, uuid[], uuid[], jsonb, int, int, jsonb),
  public.join_tinder_room(text),
  public.remove_tinder_participant(uuid),
  public.start_tinder_room(uuid),
  public.get_tinder_room(uuid),
  public.get_tinder_room_pool(uuid),
  public.get_tinder_room_progress(uuid),
  public.list_my_tinder_rooms(),
  public.publish_tinder_deck(uuid, int, uuid[]),
  public.cast_tinder_vote(uuid, uuid, text),
  public.propose_tinder_filter_change(uuid, jsonb, text),
  public.vote_tinder_filter_proposal(uuid, boolean),
  public.close_tinder_voting(uuid),
  public.relax_tinder_filters(uuid, jsonb),
  public.resolve_tinder_tiebreak(uuid, uuid),
  public.claim_ghost_profile(text),
  public.export_my_data()
from public, anon, authenticated;

grant execute on function
  public.my_tinder_room_ids(),
  public.create_tinder_room(text, uuid[], uuid[], jsonb, int, int, uuid, jsonb, timestamptz),
  public.update_tinder_room(uuid, uuid[], uuid[], jsonb, int, int, jsonb),
  public.join_tinder_room(text),
  public.remove_tinder_participant(uuid),
  public.start_tinder_room(uuid),
  public.get_tinder_room(uuid),
  public.get_tinder_room_pool(uuid),
  public.get_tinder_room_progress(uuid),
  public.list_my_tinder_rooms(),
  public.publish_tinder_deck(uuid, int, uuid[]),
  public.cast_tinder_vote(uuid, uuid, text),
  public.propose_tinder_filter_change(uuid, jsonb, text),
  public.vote_tinder_filter_proposal(uuid, boolean),
  public.close_tinder_voting(uuid),
  public.relax_tinder_filters(uuid, jsonb),
  public.resolve_tinder_tiebreak(uuid, uuid),
  public.claim_ghost_profile(text),
  public.export_my_data()
to authenticated;
