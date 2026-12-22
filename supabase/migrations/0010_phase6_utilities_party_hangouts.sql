-- GameBox, Phase 6: party games of the app, word packs, live tables and hangouts.
-- Contract: docs/SCHEMA.md
-- Clients never write these tables directly: every write goes through the RPCs below.

-- ---------------------------------------------------------------------------
-- The eight party games that come with the app
-- ---------------------------------------------------------------------------

alter table public.games drop constraint games_external_ids_check;
alter table public.games add constraint games_external_ids_check check (
  jsonb_typeof(external_ids) = 'object'
  and external_ids - array['bgg_id', 'igdb_id', 'steam_appid', 'android_pkg', 'builtin_slug'] = '{}'::jsonb
  and coalesce(external_ids ->> 'bgg_id', '1') ~ '^[1-9][0-9]{0,9}$'
  and coalesce(external_ids ->> 'igdb_id', '1') ~ '^[1-9][0-9]{0,9}$'
  and coalesce(external_ids ->> 'steam_appid', '1') ~ '^[1-9][0-9]{0,9}$'
  and coalesce(external_ids ->> 'android_pkg', 'a.b') ~ '^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)+$'
  and coalesce(external_ids ->> 'builtin_slug', 'impostor') in (
    'impostor', 'tabu', 'pictionary', 'mimica', 'quien_soy', 'espia', 'hombres_lobo', 'codenames'
  )
);
create unique index games_builtin_slug_key on public.games ((external_ids ->> 'builtin_slug'))
  where external_ids ? 'builtin_slug';

-- Only migrations add or change a game of the app: those run without a session.
create function private.guard_builtin_games()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and (new.external_ids -> 'builtin_slug') is distinct from
    (case when tg_op = 'UPDATE' then old.external_ids -> 'builtin_slug' end) then
    raise exception 'game_not_editable' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger games_guard_builtin before insert or update of external_ids on public.games
  for each row execute function private.guard_builtin_games();

-- Mirrored by BUILTIN_PARTY_GAMES in packages/core. They belong to the platform `builtin_party`
-- and nobody needs a copy, so there are no library items for them.
insert into public.games (
  id, kind, title, external_ids, min_players, max_players, best_players, min_age, pegi_rating,
  duration_min, setup_min, weight, motivations, table_space, noise_level, multiplayer_mode,
  quick_rules_md
)
select
  ('6a3eb0c5-0000-4000-8000-00000000000' || x.position)::uuid, 'party', x.title,
  jsonb_build_object('builtin_slug', x.slug), x.min_players, x.max_players, x.best, x.min_age, 7,
  x.minutes, 1, x.weight, x.motivations, 'none', x.noise, 'physical_one_copy', x.rules
from (values
  (1, 'impostor', 'Impostor', 3, 20, array[5, 6, 7, 8], 8, 15, 1.2,
    array['deduccion_faroleo', 'risas_caos', 'rapido_filler'], 'talkative',
    'Todos ven la misma palabra menos el impostor. Decid una pista por turnos y votad quién disimula.'),
  (2, 'tabu', 'Tabú', 4, 20, array[6, 8], 8, 30, 1.2,
    array['risas_caos', 'cooperativo_equipo'], 'loud',
    'Haz que tu equipo adivine la palabra sin decir ninguna de las prohibidas.'),
  (3, 'pictionary', 'Pictionary', 4, 20, array[4, 6, 8], 6, 30, 1.1,
    array['creatividad_dibujo', 'risas_caos', 'cooperativo_equipo'], 'loud',
    'Dibuja la palabra sin letras ni números para que tu equipo la adivine a tiempo.'),
  (4, 'mimica', 'Mímica', 4, 20, array[6, 8], 6, 25, 1,
    array['risas_caos', 'cooperativo_equipo'], 'loud',
    'Representa la palabra con gestos y sin hablar para que tu equipo la adivine.'),
  (5, 'quien_soy', 'Quién soy', 2, 20, array[4, 5, 6], 6, 20, 1,
    array['risas_caos', 'cozy_relax'], 'talkative',
    'Los demás ven tu personaje y tú no. Pregunta cosas de sí o no hasta descubrirlo.'),
  (6, 'espia', 'Espía', 3, 12, array[5, 6, 7], 10, 15, 1.4,
    array['deduccion_faroleo', 'risas_caos'], 'talkative',
    'Todos saben dónde están menos el espía. Haceos preguntas y descubridlo antes de que adivine el lugar.'),
  (7, 'hombres_lobo', 'Hombres Lobo', 5, 20, array[8, 9, 10, 11, 12], 10, 40, 1.6,
    array['deduccion_faroleo', 'historia_inmersion', 'tension_competitiva'], 'talkative',
    'De noche los lobos eligen víctima y de día el pueblo vota a quién echar. Gana el bando que quede.'),
  (8, 'codenames', 'Codenames', 4, 20, array[4, 6, 8], 10, 25, 1.3,
    array['deduccion_faroleo', 'cooperativo_equipo', 'estrategia_cerebro'], 'talkative',
    'Con una sola palabra, guía a tu equipo hacia sus casillas y lejos del asesino.')
) x (position, slug, title, min_players, max_players, best, min_age, minutes, weight, motivations, noise, rules);

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

-- Mirrors packCardSchema and problemOfCard() in packages/core. Bounded, so nobody can store a
-- huge pack for the others to download.
create function private.is_card_list(game text, cards jsonb)
returns boolean
language plpgsql immutable
set search_path = public
as $$
begin
  if jsonb_typeof(cards) is distinct from 'array' or octet_length(cards::text) > 98304
    or jsonb_array_length(cards) not between 1 and 500 then
    return false;
  end if;
  return not exists (
    select 1 from jsonb_array_elements(cards) c (card)
    where case
      when jsonb_typeof(c.card) <> 'object' or c.card - array['text', 'hint', 'list'] <> '{}'::jsonb
        or jsonb_typeof(c.card -> 'text') is distinct from 'string' then true
      when char_length(btrim(c.card ->> 'text')) not between 1
        and case game when 'hombres_lobo' then 160 else 60 end then true
      when c.card ? 'hint' and (jsonb_typeof(c.card -> 'hint') <> 'string'
        or char_length(btrim(c.card ->> 'hint')) not between 1 and 60) then true
      when c.card ? 'list' and jsonb_typeof(c.card -> 'list') <> 'array' then true
      when c.card ? 'list' and jsonb_array_length(c.card -> 'list') not between 1 and 12 then true
      when game in ('tabu', 'espia') and coalesce(jsonb_array_length(c.card -> 'list'), 0) < 3 then true
      else exists (
        select 1 from jsonb_array_elements(coalesce(c.card -> 'list', '[]'::jsonb)) w (word)
        where jsonb_typeof(w.word) <> 'string' or char_length(btrim(w.word #>> '{}')) not between 1 and 60)
    end
  );
end;
$$;

create table public.party_word_packs (
  id uuid primary key default gen_random_uuid(),
  game_type text not null check (game_type in (
    'impostor', 'tabu', 'pictionary', 'mimica', 'quien_soy', 'espia', 'hombres_lobo', 'codenames'
  )),
  title text not null check (char_length(btrim(title)) between 1 and 60),
  age_tier text not null check (age_tier in ('kids', 'family', 'adult')),
  words_json jsonb not null,
  -- Whoever wrote it. The group is only there when the pack is for that group.
  owner_user_id uuid references public.profiles (id) on delete cascade,
  owner_group_id uuid references public.groups (id) on delete cascade,
  visibility text not null default 'friends' check (visibility in ('friends', 'group', 'private')),
  is_builtin boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  constraint party_word_packs_words check (private.is_card_list(game_type, words_json)),
  constraint party_word_packs_owner check (is_builtin = (owner_user_id is null)),
  constraint party_word_packs_group check ((visibility = 'group') = (owner_group_id is not null))
);
create index party_word_packs_owner_idx on public.party_word_packs (owner_user_id);
create index party_word_packs_group_idx on public.party_word_packs (owner_group_id);

-- A table shared by code, for a utility or for a party game. What happens on it travels by
-- Broadcast between the devices: strokes, scores and dice are never written here.
create table public.live_table_rooms (
  id uuid primary key default gen_random_uuid(),
  code text unique not null check (code ~ '^[A-HJ-NP-Z2-9]{10}$'),
  host_profile_id uuid not null references public.profiles (id) on delete cascade,
  group_id uuid references public.groups (id) on delete cascade,
  game text not null check (game in (
    'dice', 'score', 'counters', 'clock',
    'impostor', 'tabu', 'pictionary', 'mimica', 'quien_soy', 'espia', 'hombres_lobo', 'codenames'
  )),
  round int not null default 0,
  -- Part of the name of the channel. It changes when someone leaves, because Realtime only checks
  -- permission on joining: whoever is out keeps an open channel where nobody speaks any more.
  channel_epoch int not null default 1,
  public_state jsonb not null default '{}' check (jsonb_typeof(public_state) = 'object'),
  -- Words to come and the Codenames key. Nobody has permission to read it.
  secret_state jsonb not null default '{}' check (jsonb_typeof(secret_state) = 'object'),
  is_revealed boolean not null default false,
  expires_at timestamptz not null default now() + interval '1 day',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index live_table_rooms_host_idx on public.live_table_rooms (host_profile_id);
create index live_table_rooms_group_idx on public.live_table_rooms (group_id);

create table public.live_table_members (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.live_table_rooms (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  -- The role of this round. Only get_live_table() gives it, and only to its owner.
  secret jsonb check (jsonb_typeof(secret) = 'object'),
  joined_at timestamptz not null default now(),
  unique (room_id, profile_id)
);
create index live_table_members_profile_idx on public.live_table_members (profile_id);

create table public.hangout_expenses (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups (id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 80),
  category text not null check (category in ('hangout', 'game')),
  kind text not null check (kind in ('expense', 'payment')),
  -- Whole cents: a float would lose some.
  amount_cents int not null check (amount_cents between 1 and 10000000),
  split text not null check (split in ('equal', 'custom')),
  payer_profile_id uuid references public.profiles (id) on delete set null,
  payer_guest_name text check (char_length(btrim(payer_guest_name)) between 1 and 40),
  spent_at timestamptz not null,
  created_by_profile_id uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint hangout_expenses_one_payer check ((payer_profile_id is null) <> (payer_guest_name is null))
);
create index hangout_expenses_group_idx on public.hangout_expenses (group_id);
create index hangout_expenses_payer_idx on public.hangout_expenses (payer_profile_id);
create index hangout_expenses_creator_idx on public.hangout_expenses (created_by_profile_id);

create table public.hangout_expense_shares (
  id uuid primary key default gen_random_uuid(),
  expense_id uuid not null references public.hangout_expenses (id) on delete cascade,
  -- The order in which they were written down.
  seat smallint not null,
  profile_id uuid references public.profiles (id) on delete set null,
  guest_name text check (char_length(btrim(guest_name)) between 1 and 40),
  amount_cents int not null check (amount_cents between 0 and 10000000),
  settled_at timestamptz,
  constraint hangout_expense_shares_one_person check ((profile_id is null) <> (guest_name is null))
);
create unique index hangout_expense_shares_profile_key
  on public.hangout_expense_shares (expense_id, profile_id) where profile_id is not null;
create unique index hangout_expense_shares_guest_key
  on public.hangout_expense_shares (expense_id, lower(btrim(guest_name))) where guest_name is not null;
create index hangout_expense_shares_profile_idx on public.hangout_expense_shares (profile_id);

-- Mirrors bracketSchema in packages/core. Every match only names people of the list.
create function private.is_bracket(bracket jsonb)
returns boolean
language plpgsql immutable
set search_path = public
as $$
declare
  ids text[];
begin
  if jsonb_typeof(bracket) is distinct from 'object' or octet_length(bracket::text) > 65536
    or bracket - array['format', 'players', 'matches'] <> '{}'::jsonb
    or coalesce(bracket ->> 'format', '') not in ('knockout', 'league')
    or jsonb_typeof(bracket -> 'players') is distinct from 'array'
    or jsonb_typeof(bracket -> 'matches') is distinct from 'array'
    or jsonb_array_length(bracket -> 'players') not between 2 and 64
    or jsonb_array_length(bracket -> 'matches') not between 1 and 190 then
    return false;
  end if;
  if exists (
    select 1 from jsonb_array_elements(bracket -> 'players') x (p)
    where jsonb_typeof(x.p) <> 'object' or x.p - array['id', 'profile_id', 'name'] <> '{}'::jsonb
      or coalesce(x.p ->> 'id', '') !~ '^p[0-9]{1,2}$'
      or jsonb_typeof(x.p -> 'name') is distinct from 'string'
      or char_length(btrim(x.p ->> 'name')) not between 1 and 40
      or coalesce(x.p ->> 'profile_id', '00000000-0000-0000-0000-000000000000')
        !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
  ) then
    return false;
  end if;
  select array_agg(x.p ->> 'id') into ids from jsonb_array_elements(bracket -> 'players') x (p);
  return cardinality(ids) = (select count(distinct i.id) from unnest(ids) i (id)) and not exists (
    select 1 from jsonb_array_elements(bracket -> 'matches') x (m)
    where jsonb_typeof(x.m) <> 'object'
      or x.m - array['id', 'round', 'home', 'away', 'home_score', 'away_score', 'winner'] <> '{}'::jsonb
      or coalesce(x.m ->> 'id', '') !~ '^r[0-9]{1,2}m[0-9]{1,2}$'
      or coalesce(x.m ->> 'round', '') !~ '^[1-9][0-9]?$'
      or coalesce(x.m ->> 'home_score', '0') !~ '^[0-9]{1,4}$'
      or coalesce(x.m ->> 'away_score', '0') !~ '^[0-9]{1,4}$'
      or (x.m ->> 'home_score' is null) <> (x.m ->> 'away_score' is null)
      or not coalesce(x.m ->> 'home', ids[1]) = any (ids)
      or not coalesce(x.m ->> 'away', ids[1]) = any (ids)
      or (x.m ->> 'winner' is not null and (x.m ->> 'winner') is distinct from (x.m ->> 'home')
        and (x.m ->> 'winner') is distinct from (x.m ->> 'away'))
  );
end;
$$;

create table public.hangout_tournaments (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups (id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 80),
  bracket_json jsonb not null check (private.is_bracket(bracket_json)),
  created_by_profile_id uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index hangout_tournaments_group_idx on public.hangout_tournaments (group_id);
create index hangout_tournaments_creator_idx on public.hangout_tournaments (created_by_profile_id);

create function private.is_poll_options(options jsonb)
returns boolean
language plpgsql immutable
set search_path = public
as $$
begin
  if jsonb_typeof(options) is distinct from 'array' or jsonb_array_length(options) not between 2 and 12 then
    return false;
  end if;
  return not exists (
    select 1 from jsonb_array_elements(options) x (o)
    where jsonb_typeof(x.o) <> 'object' or x.o - array['id', 'text'] <> '{}'::jsonb
      or coalesce(x.o ->> 'id', '') !~ '^o[0-9]{1,2}$'
      or jsonb_typeof(x.o -> 'text') is distinct from 'string'
      or char_length(btrim(x.o ->> 'text')) not between 1 and 80
  ) and jsonb_array_length(options) = (
    select count(distinct x.o ->> 'id') from jsonb_array_elements(options) x (o));
end;
$$;

create table public.hangout_polls (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups (id) on delete cascade,
  question text not null check (char_length(btrim(question)) between 1 and 120),
  topic text not null check (topic in ('date', 'food', 'place', 'other')),
  options jsonb not null check (private.is_poll_options(options)),
  is_multiple boolean not null default false,
  closed_at timestamptz,
  created_by_profile_id uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index hangout_polls_group_idx on public.hangout_polls (group_id);
create index hangout_polls_creator_idx on public.hangout_polls (created_by_profile_id);

create table public.hangout_poll_votes (
  poll_id uuid not null references public.hangout_polls (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  option_ids text[] not null check (cardinality(option_ids) between 1 and 12),
  created_at timestamptz not null default now(),
  primary key (poll_id, profile_id)
);
create index hangout_poll_votes_profile_idx on public.hangout_poll_votes (profile_id);

create table public.hangout_bring_lists (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups (id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 80),
  created_by_profile_id uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index hangout_bring_lists_group_idx on public.hangout_bring_lists (group_id);
create index hangout_bring_lists_creator_idx on public.hangout_bring_lists (created_by_profile_id);

create table public.hangout_bring_items (
  id uuid primary key default gen_random_uuid(),
  list_id uuid not null references public.hangout_bring_lists (id) on delete cascade,
  text text not null check (char_length(btrim(text)) between 1 and 80),
  assigned_profile_id uuid references public.profiles (id) on delete set null,
  is_done boolean not null default false,
  created_at timestamptz not null default clock_timestamp()
);
create index hangout_bring_items_list_idx on public.hangout_bring_items (list_id);
create index hangout_bring_items_assigned_idx on public.hangout_bring_items (assigned_profile_id);

create trigger party_word_packs_updated_at before update on public.party_word_packs
  for each row execute function public.set_updated_at();
create trigger live_table_rooms_updated_at before update on public.live_table_rooms
  for each row execute function public.set_updated_at();
create trigger hangout_expenses_updated_at before update on public.hangout_expenses
  for each row execute function public.set_updated_at();
create trigger hangout_tournaments_updated_at before update on public.hangout_tournaments
  for each row execute function public.set_updated_at();
create trigger hangout_polls_updated_at before update on public.hangout_polls
  for each row execute function public.set_updated_at();
create trigger hangout_bring_lists_updated_at before update on public.hangout_bring_lists
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Access
-- ---------------------------------------------------------------------------

-- Without a year of birth nobody is treated as a minor: the parental filter is there for that.
create function private.is_under_18(person uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select coalesce((
    select private.age_tier(p.birth_year) not in ('adult_18_plus', 'unknown')
    from public.profiles p where p.id = person), false);
$$;

-- Packs the caller may read: those of the app, their own, and those that friends or a group of
-- theirs share. `private`, a block and leaving the group cut the access at once.
create function public.my_party_pack_ids()
returns setof uuid
language sql stable security definer
set search_path = public
as $$
  with me as materialized (
    select x.id, private.is_under_18(x.id) as is_minor from (select public.current_profile_id() as id) x
    where x.id is not null
  )
  select p.id
  from me cross join public.party_word_packs p
  where p.deleted_at is null and (
    p.owner_user_id = me.id
    or ((p.age_tier <> 'adult' or not me.is_minor) and (
      p.is_builtin
      or (p.visibility <> 'private'
        and public.can_view_resource(p.owner_user_id, p.visibility, p.owner_group_id)
        and (p.owner_group_id is null or public.is_group_member(p.owner_group_id)))
    ))
  );
$$;

-- Tables the caller sits at and may still use: a block with the host or leaving the group of the
-- table closes it at once.
create function public.my_live_table_ids()
returns setof uuid
language sql stable security definer
set search_path = public
as $$
  select r.id
  from (select public.current_profile_id() as id) me
  join public.live_table_members m on m.profile_id = me.id
  join public.live_table_rooms r on r.id = m.room_id
  where r.expires_at > now()
    and not private.is_blocked(me.id, r.host_profile_id)
    and (r.group_id is null or public.is_group_member(r.group_id));
$$;

create function public.my_live_table_topics()
returns setof text
language sql stable security definer
set search_path = public
as $$
  select 'table:' || r.id || ':' || r.channel_epoch
  from public.live_table_rooms r where r.id in (select public.my_live_table_ids());
$$;

alter table public.party_word_packs enable row level security;
alter table public.live_table_rooms enable row level security;
alter table public.live_table_members enable row level security;
alter table public.hangout_expenses enable row level security;
alter table public.hangout_expense_shares enable row level security;
alter table public.hangout_tournaments enable row level security;
alter table public.hangout_polls enable row level security;
alter table public.hangout_poll_votes enable row level security;
alter table public.hangout_bring_lists enable row level security;
alter table public.hangout_bring_items enable row level security;

revoke all on
  public.party_word_packs, public.live_table_rooms, public.live_table_members,
  public.hangout_expenses, public.hangout_expense_shares, public.hangout_tournaments,
  public.hangout_polls, public.hangout_poll_votes, public.hangout_bring_lists,
  public.hangout_bring_items
from public, anon, authenticated;

grant select on public.party_word_packs to authenticated;
-- Without the secrets: not even the host may read them here.
grant select (
  id, code, host_profile_id, group_id, game, round, channel_epoch, public_state, is_revealed,
  expires_at, created_at, updated_at
) on public.live_table_rooms to authenticated;
grant select (id, room_id, profile_id, joined_at) on public.live_table_members to authenticated;
grant select on
  public.hangout_expenses, public.hangout_expense_shares, public.hangout_tournaments,
  public.hangout_polls, public.hangout_poll_votes, public.hangout_bring_lists,
  public.hangout_bring_items
to authenticated;

create policy party_word_packs_select on public.party_word_packs for select to authenticated
  using (id in (select public.my_party_pack_ids()));

create policy live_table_rooms_select on public.live_table_rooms for select to authenticated
  using (id in (select public.my_live_table_ids()));
create policy live_table_members_select on public.live_table_members for select to authenticated
  using (room_id in (select public.my_live_table_ids()));

-- Hangouts belong to the group. The subqueries run under the policies of their parents.
create policy hangout_expenses_select on public.hangout_expenses for select to authenticated
  using (public.is_group_member(group_id));
create policy hangout_expense_shares_select on public.hangout_expense_shares for select to authenticated
  using (expense_id in (select e.id from public.hangout_expenses e));
create policy hangout_tournaments_select on public.hangout_tournaments for select to authenticated
  using (public.is_group_member(group_id));
create policy hangout_polls_select on public.hangout_polls for select to authenticated
  using (public.is_group_member(group_id));
create policy hangout_poll_votes_select on public.hangout_poll_votes for select to authenticated
  using (poll_id in (select p.id from public.hangout_polls p));
create policy hangout_bring_lists_select on public.hangout_bring_lists for select to authenticated
  using (public.is_group_member(group_id));
create policy hangout_bring_items_select on public.hangout_bring_items for select to authenticated
  using (list_id in (select l.id from public.hangout_bring_lists l));

-- Private channel `table:<room id>:<epoch>`. Here members do speak: it is how a stroke or a
-- score gets to the others. Secrets never travel through it.
create policy live_table_receive on realtime.messages for select to authenticated
  using (
    extension in ('broadcast', 'presence')
    and (select realtime.topic()) in (select public.my_live_table_topics())
  );
create policy live_table_send on realtime.messages for insert to authenticated
  with check (
    extension in ('broadcast', 'presence')
    and (select realtime.topic()) in (select public.my_live_table_topics())
  );
-- Private channel `hangouts:<group id>`. Only the database speaks, to say that something changed.
create policy hangouts_receive on realtime.messages for select to authenticated
  using (
    extension = 'broadcast'
    and (select realtime.topic()) in (
      select 'hangouts:' || m.group_id from public.group_members m
      where m.profile_id = (select public.current_profile_id())
    )
  );

-- ---------------------------------------------------------------------------
-- RPC: word packs
-- ---------------------------------------------------------------------------

create function public.save_party_pack(payload jsonb)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  me uuid := public.require_profile_id();
  target_group uuid;
begin
  if jsonb_typeof(payload) is distinct from 'object'
    or coalesce(payload ->> 'id', '') !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    or coalesce(payload ->> 'age_tier', '') not in ('kids', 'family', 'adult')
    or coalesce(payload ->> 'visibility', '') not in ('friends', 'group', 'private')
    or not exists (
      select 1 from public.games g where g.external_ids ->> 'builtin_slug' = payload ->> 'game_type')
    or char_length(btrim(coalesce(payload ->> 'title', ''))) not between 1 and 60
    or not private.is_card_list(payload ->> 'game_type', payload -> 'words') then
    raise exception 'invalid_pack';
  end if;
  if payload ->> 'visibility' = 'group' then
    target_group := nullif(payload ->> 'owner_group_id', '')::uuid;
    if target_group is null or not public.is_group_member(target_group) then
      raise exception 'group_not_found';
    end if;
  end if;

  delete from public.party_word_packs p
  where p.owner_user_id = me and p.deleted_at < now() - interval '30 days';
  if (
    select count(*) from public.party_word_packs p
    where p.owner_user_id = me and p.id <> (payload ->> 'id')::uuid
  ) >= 100 then
    raise exception 'too_many_packs';
  end if;

  insert into public.party_word_packs as p (
    id, game_type, title, age_tier, words_json, owner_user_id, owner_group_id, visibility
  ) values (
    (payload ->> 'id')::uuid, payload ->> 'game_type', btrim(payload ->> 'title'),
    payload ->> 'age_tier', payload -> 'words', me, target_group, payload ->> 'visibility'
  )
  on conflict (id) do update set
    game_type = excluded.game_type, title = excluded.title, age_tier = excluded.age_tier,
    words_json = excluded.words_json, owner_group_id = excluded.owner_group_id,
    visibility = excluded.visibility, deleted_at = null
  where p.owner_user_id = me;
  if not found then
    raise exception 'pack_not_found';
  end if;
exception
  when invalid_text_representation then raise exception 'invalid_pack';
end;
$$;

create function public.delete_party_pack(pack_id uuid)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  me uuid := public.require_profile_id();
begin
  -- Idempotent, so a repeated try from a bad connection does not fail.
  update public.party_word_packs p set deleted_at = now()
  where p.id = delete_party_pack.pack_id and p.owner_user_id = me and p.deleted_at is null;
end;
$$;

create function public.list_party_packs()
returns jsonb
language plpgsql stable security definer
set search_path = public
as $$
declare
  me uuid := public.require_profile_id();
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', p.id, 'game_type', p.game_type, 'title', p.title, 'age_tier', p.age_tier,
      'words', p.words_json, 'owner_group_id', p.owner_group_id, 'visibility', p.visibility,
      'is_mine', p.owner_user_id is not distinct from me,
      'owner_name', private.shown_name(me, p.owner_user_id), 'updated_at', p.updated_at
    ) order by p.title, p.id)
    from public.party_word_packs p where p.id in (select public.my_party_pack_ids())
  ), '[]'::jsonb);
end;
$$;

-- The group goes, but what someone wrote stays with them.
create function private.keep_packs_of_group()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  -- Those of an account that is being deleted go with it.
  update public.party_word_packs p set visibility = 'private', owner_group_id = null
  where p.owner_group_id = old.id and p.owner_user_id in (select x.id from public.profiles x);
  return old;
end;
$$;
create trigger groups_keep_packs before delete on public.groups
  for each row execute function private.keep_packs_of_group();

-- ---------------------------------------------------------------------------
-- Live tables
-- ---------------------------------------------------------------------------

-- The message says nothing: everyone reads the room again, each with their own secret.
create function private.notify_live_table(target_room_id uuid, epoch int)
returns void
language sql volatile security definer
set search_path = public
as $$
  select realtime.send('{}'::jsonb, 'room', 'table:' || target_room_id || ':' || epoch, true);
$$;

create function private.lock_live_table(target_room_id uuid, host_only boolean default false)
returns public.live_table_rooms
language plpgsql security definer
set search_path = public
as $$
declare
  me uuid := public.require_profile_id();
  room public.live_table_rooms;
begin
  select r.* into room from public.live_table_rooms r where r.id = target_room_id for update;
  if room.id is null or room.id not in (select public.my_live_table_ids()) then
    raise exception 'room_not_found';
  end if;
  if host_only and room.host_profile_id <> me then
    raise exception 'host_only';
  end if;
  return room;
end;
$$;

-- Everyone else is told on the old channel and moves to the new one.
create function private.on_live_table_member_deleted()
returns trigger
language plpgsql security definer
set search_path = public
as $$
declare
  epoch int;
begin
  update public.live_table_rooms r set channel_epoch = r.channel_epoch + 1
  where r.id = old.room_id returning r.channel_epoch - 1 into epoch;
  if epoch is not null then
    perform private.notify_live_table(old.room_id, epoch);
  end if;
  return null;
end;
$$;
create trigger live_table_members_deleted after delete on public.live_table_members
  for each row execute function private.on_live_table_member_deleted();

create function private.leave_live_tables_on_block()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  delete from public.live_table_members m using public.live_table_rooms r
  where r.id = m.room_id and (
    (r.host_profile_id = new.requester_id and m.profile_id = new.addressee_id)
    or (r.host_profile_id = new.addressee_id and m.profile_id = new.requester_id));
  return null;
end;
$$;
create trigger friendships_leave_live_tables
  after insert or update of status on public.friendships
  for each row when (new.status = 'blocked')
  execute function private.leave_live_tables_on_block();

create function private.leave_live_tables_on_group_exit()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  -- Without its host a table has nobody to deal.
  delete from public.live_table_rooms r
  where r.group_id = old.group_id and r.host_profile_id = old.profile_id;
  delete from public.live_table_members m using public.live_table_rooms r
  where r.id = m.room_id and r.group_id = old.group_id and m.profile_id = old.profile_id;
  return null;
end;
$$;
create trigger group_members_leave_live_tables after delete on public.group_members
  for each row execute function private.leave_live_tables_on_group_exit();

create function public.create_live_table(game text, target_group_id uuid default null)
returns uuid
language plpgsql security definer
set search_path = public
as $$
declare
  me uuid := public.require_profile_id();
  created uuid;
begin
  if game is null or game not in (
    'dice', 'score', 'counters', 'clock',
    'impostor', 'tabu', 'pictionary', 'mimica', 'quien_soy', 'espia', 'hombres_lobo', 'codenames'
  ) then
    raise exception 'invalid_room';
  end if;
  if target_group_id is not null and not public.is_group_member(target_group_id) then
    raise exception 'group_not_found';
  end if;
  -- Tables last one evening, so nothing old is kept.
  delete from public.live_table_rooms r where r.host_profile_id = me and r.expires_at <= now();
  if (select count(*) from public.live_table_rooms r where r.host_profile_id = me) >= 20 then
    raise exception 'too_many_rooms';
  end if;
  insert into public.live_table_rooms (code, host_profile_id, group_id, game)
  values (public.generate_invite_code(), me, target_group_id, create_live_table.game)
  returning id into created;
  insert into public.live_table_members (room_id, profile_id) values (created, me);
  return created;
end;
$$;

-- One error for every refusal, so a block or a private group cannot be told from a wrong code.
create function public.join_live_table(code text)
returns uuid
language plpgsql security definer
set search_path = public
as $$
declare
  me uuid := public.require_profile_id();
  room public.live_table_rooms;
begin
  select r.* into room from public.live_table_rooms r
  where r.code = upper(btrim(join_live_table.code)) for update;
  if room.id in (select public.my_live_table_ids()) then
    return room.id;
  end if;
  if room.id is null or room.expires_at <= now() or private.is_blocked(me, room.host_profile_id)
    or (room.group_id is not null and not public.is_group_member(room.group_id)) then
    raise exception 'room_not_available';
  end if;
  if (select count(*) from public.live_table_members m where m.room_id = room.id) >= 20 then
    raise exception 'room_full';
  end if;
  if room.public_state ->> 'tier' = 'adult' and private.is_under_18(me) then
    raise exception 'adult_pack_not_allowed';
  end if;
  insert into public.live_table_members (room_id, profile_id) values (room.id, me)
  on conflict do nothing;
  perform private.notify_live_table(room.id, room.channel_epoch);
  return room.id;
end;
$$;

-- To leave, or for the host to take someone out. When the host leaves, the table is gone.
create function public.remove_live_table_member(member_id uuid)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  me uuid := public.require_profile_id();
  room public.live_table_rooms;
  target public.live_table_members;
begin
  select m.* into target from public.live_table_members m
  where m.id = remove_live_table_member.member_id;
  room := private.lock_live_table(target.room_id);
  if me not in (room.host_profile_id, target.profile_id) then
    raise exception 'host_only';
  end if;
  if target.profile_id = room.host_profile_id then
    perform private.notify_live_table(room.id, room.channel_epoch);
    delete from public.live_table_rooms r where r.id = room.id;
    return;
  end if;
  -- Whoever is taken out knows the code.
  if target.profile_id <> me then
    update public.live_table_rooms r set code = public.generate_invite_code() where r.id = room.id;
  end if;
  delete from public.live_table_members m where m.id = target.id;
end;
$$;

create function public.get_live_table(room_id uuid)
returns jsonb
language plpgsql stable security definer
set search_path = public
as $$
declare
  me uuid := public.require_profile_id();
  room public.live_table_rooms;
begin
  select r.* into room from public.live_table_rooms r
  where r.id = get_live_table.room_id and r.id in (select public.my_live_table_ids());
  if room.id is null then
    raise exception 'room_not_found';
  end if;
  return jsonb_build_object(
    'room', to_jsonb(room) - array['host_profile_id', 'secret_state', 'created_at', 'updated_at'],
    'group_name', (select g.name from public.groups g where g.id = room.group_id),
    'is_host', room.host_profile_id = me,
    'has_minor', exists (
      select 1 from public.live_table_members m
      where m.room_id = room.id and private.is_under_18(m.profile_id)),
    'my_member_id', (
      select m.id from public.live_table_members m where m.room_id = room.id and m.profile_id = me),
    'my_secret', (
      select m.secret from public.live_table_members m where m.room_id = room.id and m.profile_id = me),
    'members', (
      select jsonb_agg(jsonb_build_object(
        'id', m.id, 'name', private.shown_name(me, m.profile_id),
        'is_host', m.profile_id = room.host_profile_id, 'plays', m.secret is not null
      ) order by m.joined_at, m.id)
      from public.live_table_members m where m.room_id = room.id),
    -- Everybody's, once the round is over.
    'secrets', case when room.is_revealed then (
      select jsonb_object_agg(m.id, m.secret) from public.live_table_members m
      where m.room_id = room.id and m.secret is not null) end
  );
end;
$$;

-- Mirrors balancedRoles() in packages/core.
create function private.werewolf_roles(players int)
returns text[]
language sql immutable
set search_path = public
as $$
  with special as (
    select array_fill('wolf'::text, array[case
        when players < 7 then 1 when players < 12 then 2 when players < 16 then 3 else 4 end])
      || array['seer']
      || case when players >= 6 then array['guard'] else '{}'::text[] end
      || case when players >= 8 then array['witch'] else '{}'::text[] end as roles
  )
  select roles || array_fill('villager'::text, array[greatest(0, players - cardinality(roles))])
  from special;
$$;

-- Deals a round on the server, so not even the device of the host knows who got what. The host
-- sends the cards of a pack; which one comes up, and to whom, is decided here.
create function public.deal_table_round(room_id uuid, setup jsonb)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  room public.live_table_rooms := private.lock_live_table(deal_table_round.room_id, true);
  cards jsonb := setup -> 'cards';
  options jsonb := coalesce(setup -> 'options', '{}'::jsonb);
  -- In random order: the position decides the role.
  seats uuid[];
  players int;
  card jsonb;
  words text[];
  roles text[];
  culprits int;
  first_team text;
  board_key text[];
  red uuid[];
  blue uuid[];
  shown jsonb := '{}';
  hidden jsonb := '{}';
begin
  if room.game in ('dice', 'score', 'counters', 'clock') then
    raise exception 'invalid_room';
  end if;
  if coalesce(setup ->> 'tier', '') not in ('kids', 'family', 'adult')
    or jsonb_typeof(options) <> 'object' or not private.is_card_list(room.game, cards) then
    raise exception 'invalid_pack';
  end if;
  if setup ->> 'tier' = 'adult' and exists (
    select 1 from public.live_table_members m
    where m.room_id = room.id and private.is_under_18(m.profile_id)
  ) then
    raise exception 'adult_pack_not_allowed';
  end if;

  select array_agg(m.id order by gen_random_uuid()) into seats
  from public.live_table_members m
  where m.room_id = room.id
    -- The host tells the story of the werewolves, and does not play.
    and (room.game <> 'hombres_lobo' or m.profile_id <> room.host_profile_id);
  players := coalesce(cardinality(seats), 0);
  if players < (case room.game
    when 'quien_soy' then 2 when 'impostor' then 3 when 'espia' then 3 when 'hombres_lobo' then 5
    else 4 end) then
    raise exception 'not_enough_players';
  end if;
  if room.game = 'espia' and players > 12 then
    raise exception 'too_many_players';
  end if;

  update public.live_table_members m set secret = null where m.room_id = room.id;
  select x.value into card from jsonb_array_elements(cards) x order by gen_random_uuid() limit 1;
  select array_agg(x.word order by gen_random_uuid()) into words
  from (select distinct btrim(c.value ->> 'text') as word from jsonb_array_elements(cards) c) x;

  case room.game
  when 'impostor' then
    culprits := case when players >= 6 and options -> 'impostors' = '2'::jsonb then 2 else 1 end;
    update public.live_table_members m set secret = case
      when array_position(seats, m.id) <= culprits then jsonb_build_object(
        'game', 'impostor', 'role', 'impostor',
        'hint', case when options -> 'showsHint' = 'true'::jsonb then card ->> 'hint' end)
      else jsonb_build_object('game', 'impostor', 'role', 'crew', 'word', btrim(card ->> 'text'))
    end
    where m.room_id = room.id;
    shown := jsonb_build_object('culprits', culprits);
  when 'espia' then
    select array_agg(x.value order by gen_random_uuid()) into roles
    from jsonb_array_elements_text(card -> 'list') x;
    update public.live_table_members m set secret = case
      when array_position(seats, m.id) = 1 then jsonb_build_object('game', 'espia', 'role', 'spy')
      else jsonb_build_object('game', 'espia', 'role', 'guest', 'place', btrim(card ->> 'text'),
        'job', roles[1 + (array_position(seats, m.id) - 2) % cardinality(roles)])
    end
    where m.room_id = room.id;
    -- The spy needs to know which places there are.
    shown := jsonb_build_object('places', (
      select jsonb_agg(x.word order by x.word)
      from (select unnest(words[1:60]) union select btrim(card ->> 'text')) x (word)));
  when 'hombres_lobo' then
    roles := private.werewolf_roles(players);
    culprits := (select count(*) from unnest(roles) r (role) where r.role = 'wolf');
    update public.live_table_members m set secret = case
      when m.profile_id = room.host_profile_id then jsonb_build_object(
        'game', 'hombres_lobo', 'role', 'narrator', 'roles', (
          select jsonb_object_agg(s.id, roles[s.position])
          from unnest(seats) with ordinality s (id, position)))
      else jsonb_build_object(
        'game', 'hombres_lobo', 'role', roles[array_position(seats, m.id)],
        'partners', case when array_position(seats, m.id) <= culprits
          then to_jsonb(array_remove(seats[1:culprits], m.id)) else '[]'::jsonb end)
    end
    where m.room_id = room.id;
  when 'quien_soy' then
    if cardinality(words) < players then
      raise exception 'invalid_pack';
    end if;
    update public.live_table_members m set secret = jsonb_build_object('game', 'quien_soy', 'others', (
      select jsonb_object_agg(s.id, words[s.position])
      from unnest(seats) with ordinality s (id, position) where s.id <> m.id))
    where m.room_id = room.id;
  when 'codenames' then
    if cardinality(words) < 25 then
      raise exception 'invalid_pack';
    end if;
    red := array(select m.id from public.live_table_members m
      where m.room_id = room.id and options -> 'red' ? m.id::text
      order by m.id::text = options -> 'red' ->> 0 desc);
    blue := array(select m.id from public.live_table_members m
      where m.room_id = room.id and options -> 'blue' ? m.id::text and m.id <> all (red)
      order by m.id::text = options -> 'blue' ->> 0 desc);
    if cardinality(red) < 2 or cardinality(blue) < 2 then
      raise exception 'not_enough_players';
    end if;
    first_team := case when random() < 0.5 then 'red' else 'blue' end;
    select array_agg(x.color order by gen_random_uuid()) into board_key from (
      select case
        when n <= 9 then first_team
        when n <= 17 then case first_team when 'red' then 'blue' else 'red' end
        when n <= 24 then 'neutral' else 'assassin' end as color
      from generate_series(1, 25) n) x;
    -- The first one of each list gives the clues.
    update public.live_table_members m set secret = case
      when m.id in (red[1], blue[1]) then jsonb_build_object('game', 'codenames', 'role', 'spymaster',
        'team', case when m.id = red[1] then 'red' else 'blue' end, 'key', to_jsonb(board_key))
      else jsonb_build_object('game', 'codenames', 'role', 'agent',
        'team', case when m.id = any (red) then 'red' else 'blue' end)
    end
    where m.room_id = room.id and m.id = any (red || blue);
    shown := jsonb_build_object('words', to_jsonb(words[1:25]), 'starts', first_team,
      'revealed', to_jsonb(array_fill(null::text, array[25])), 'red', to_jsonb(red), 'blue', to_jsonb(blue));
    hidden := jsonb_build_object('key', to_jsonb(board_key));
  else
    -- Taboo, Pictionary and Mime: whoever performs asks for the cards one by one.
    hidden := jsonb_build_object('next', 0, 'deck', (
      select jsonb_agg(x.value order by gen_random_uuid()) from jsonb_array_elements(cards) x));
  end case;

  update public.live_table_rooms r set
    round = r.round + 1, is_revealed = false, secret_state = hidden,
    public_state = shown || jsonb_build_object(
      -- Someone under 18 cannot come in while a pack for adults is on the table.
      'tier', setup ->> 'tier',
      'starter_id', seats[1 + floor(random() * players)::int])
  where r.id = room.id;
  perform private.notify_live_table(room.id, room.channel_epoch);
end;
$$;

-- The next card, only for whoever asks. When the deck ends it starts again.
create function public.draw_table_card(room_id uuid)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  room public.live_table_rooms := private.lock_live_table(draw_table_card.room_id);
  position int := (room.secret_state ->> 'next')::int;
  deck jsonb := room.secret_state -> 'deck';
begin
  if deck is null then
    raise exception 'round_not_started';
  end if;
  update public.live_table_rooms r
  set secret_state = jsonb_set(r.secret_state, '{next}', to_jsonb(position + 1))
  where r.id = room.id;
  return deck -> (position % jsonb_array_length(deck));
end;
$$;

-- Codenames: turns a word over and says its color. Those who know the key may not.
create function public.reveal_table_card(room_id uuid, card_index int)
returns text
language plpgsql security definer
set search_path = public
as $$
declare
  me uuid := public.require_profile_id();
  room public.live_table_rooms := private.lock_live_table(reveal_table_card.room_id);
  color text;
begin
  color := room.secret_state -> 'key' ->> card_index;
  if color is null or card_index < 0 then
    raise exception 'round_not_started';
  end if;
  if not exists (
    select 1 from public.live_table_members m
    where m.room_id = room.id and m.profile_id = me and m.secret ->> 'role' = 'agent'
  ) then
    raise exception 'not_your_turn';
  end if;
  update public.live_table_rooms r
  set public_state = jsonb_set(r.public_state, array['revealed', card_index::text], to_jsonb(color))
  where r.id = room.id;
  return color;
end;
$$;

-- The round is over and everyone sees every card.
create function public.reveal_table_round(room_id uuid)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  room public.live_table_rooms := private.lock_live_table(reveal_table_round.room_id, true);
begin
  update public.live_table_rooms r set is_revealed = true where r.id = room.id;
  perform private.notify_live_table(room.id, room.channel_epoch);
end;
$$;

-- ---------------------------------------------------------------------------
-- Hangouts
-- ---------------------------------------------------------------------------

create function private.can_manage_hangout(person uuid, target_group_id uuid, creator uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select person is not distinct from creator or exists (
    select 1 from public.group_members m
    where m.group_id = target_group_id and m.profile_id = person and m.role in ('owner', 'admin'));
$$;

create function private.person_ref(viewer uuid, person uuid, guest text)
returns jsonb
language sql stable security definer
set search_path = public
as $$
  select jsonb_build_object(
    'profile_id', person, 'name', coalesce(guest, private.shown_name(viewer, person), '?'));
$$;

-- Names inside a bracket are the ones of today, as everywhere else.
create function private.shown_bracket(viewer uuid, bracket jsonb)
returns jsonb
language sql stable security definer
set search_path = public
as $$
  select jsonb_set(bracket, '{players}', (
    select jsonb_agg(x.p || jsonb_build_object('name',
      coalesce(left(private.shown_name(viewer, (x.p ->> 'profile_id')::uuid), 40), x.p ->> 'name'))
      order by x.position)
    from jsonb_array_elements(bracket -> 'players') with ordinality x (p, position)));
$$;

create function public.get_hangouts(target_group_id uuid)
returns jsonb
language plpgsql stable security definer
set search_path = public
as $$
declare
  me uuid := public.require_profile_id();
begin
  if not public.is_group_member(target_group_id) then
    raise exception 'group_not_found';
  end if;
  return jsonb_build_object(
    'expenses', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', e.id, 'title', e.title, 'category', e.category, 'kind', e.kind,
        'amount_cents', e.amount_cents, 'split', e.split, 'spent_at', e.spent_at,
        'paid_by', private.person_ref(me, e.payer_profile_id, e.payer_guest_name),
        'shares', (
          select jsonb_agg(private.person_ref(me, s.profile_id, s.guest_name) || jsonb_build_object(
            'amount_cents', s.amount_cents, 'settled_at', s.settled_at) order by s.seat)
          from public.hangout_expense_shares s where s.expense_id = e.id),
        'created_by', e.created_by_profile_id, 'created_at', e.created_at, 'updated_at', e.updated_at,
        'can_manage', private.can_manage_hangout(me, e.group_id, e.created_by_profile_id)
      ) order by e.spent_at desc, e.id)
      from public.hangout_expenses e where e.group_id = target_group_id), '[]'::jsonb),
    'tournaments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', t.id, 'title', t.title, 'bracket', private.shown_bracket(me, t.bracket_json),
        'created_by', t.created_by_profile_id, 'created_at', t.created_at, 'updated_at', t.updated_at,
        'can_manage', private.can_manage_hangout(me, t.group_id, t.created_by_profile_id)
      ) order by t.created_at desc, t.id)
      from public.hangout_tournaments t where t.group_id = target_group_id), '[]'::jsonb),
    'polls', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id, 'question', p.question, 'topic', p.topic, 'options', p.options,
        'is_multiple', p.is_multiple, 'closed_at', p.closed_at,
        'votes', coalesce((
          select jsonb_agg(jsonb_build_object(
            'voter', private.person_ref(me, v.profile_id, null), 'option_ids', v.option_ids
          ) order by v.created_at, v.profile_id)
          from public.hangout_poll_votes v where v.poll_id = p.id), '[]'::jsonb),
        'created_by', p.created_by_profile_id, 'created_at', p.created_at, 'updated_at', p.updated_at,
        'can_manage', private.can_manage_hangout(me, p.group_id, p.created_by_profile_id)
      ) order by p.created_at desc, p.id)
      from public.hangout_polls p where p.group_id = target_group_id), '[]'::jsonb),
    'lists', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', l.id, 'title', l.title,
        'items', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', i.id, 'text', i.text, 'is_done', i.is_done,
            'assigned_to', case when i.assigned_profile_id is not null
              then private.person_ref(me, i.assigned_profile_id, null) end
          ) order by i.created_at, i.id)
          from public.hangout_bring_items i where i.list_id = l.id), '[]'::jsonb),
        'created_by', l.created_by_profile_id, 'created_at', l.created_at, 'updated_at', l.updated_at,
        'can_manage', private.can_manage_hangout(me, l.group_id, l.created_by_profile_id)
      ) order by l.created_at desc, l.id)
      from public.hangout_bring_lists l where l.group_id = target_group_id), '[]'::jsonb)
  );
end;
$$;

-- A person of the group, someone who was already in that expense, or a name typed by hand.
create function private.read_person(target_group_id uuid, person jsonb, known uuid[])
returns table (profile_id uuid, guest_name text)
language plpgsql stable security definer
set search_path = public
as $$
declare
  id uuid := (person ->> 'profile_id')::uuid;
begin
  if id is not null and id <> all (known) and not exists (
    select 1 from public.group_members m where m.group_id = target_group_id and m.profile_id = id
  ) then
    raise exception 'player_not_available';
  end if;
  return query select id, case when id is null then btrim(person ->> 'name') end;
end;
$$;

create function private.save_expense(me uuid, target_group_id uuid, data jsonb)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  existing public.hangout_expenses;
  known uuid[] := '{}';
  payer record;
begin
  if jsonb_typeof(data -> 'shares') is distinct from 'array'
    or jsonb_array_length(data -> 'shares') not between 1 and 30 then
    raise exception 'invalid_hangout';
  end if;
  select e.* into existing from public.hangout_expenses e where e.id = (data ->> 'id')::uuid for update;
  if existing.id is not null then
    if existing.group_id <> target_group_id
      or not private.can_manage_hangout(me, target_group_id, existing.created_by_profile_id) then
      raise exception 'hangout_not_found';
    end if;
    known := array(select s.profile_id from public.hangout_expense_shares s
      where s.expense_id = existing.id and s.profile_id is not null) || existing.payer_profile_id;
    known := array_remove(known, null);
  elsif (select count(*) from public.hangout_expenses e where e.group_id = target_group_id) >= 1000 then
    raise exception 'too_many_hangouts';
  end if;
  if (
    select sum((s.value ->> 'amount_cents')::int) from jsonb_array_elements(data -> 'shares') s
  ) is distinct from (data ->> 'amount_cents')::bigint then
    raise exception 'invalid_hangout';
  end if;

  select * into payer from private.read_person(target_group_id, data -> 'paid_by', known);
  insert into public.hangout_expenses as e (
    id, group_id, title, category, kind, amount_cents, split, payer_profile_id, payer_guest_name,
    spent_at, created_by_profile_id
  ) values (
    (data ->> 'id')::uuid, target_group_id, btrim(data ->> 'title'), data ->> 'category', data ->> 'kind',
    (data ->> 'amount_cents')::int, data ->> 'split', payer.profile_id, payer.guest_name,
    (data ->> 'spent_at')::timestamptz, me
  )
  on conflict (id) do update set
    title = excluded.title, category = excluded.category, kind = excluded.kind,
    amount_cents = excluded.amount_cents, split = excluded.split, spent_at = excluded.spent_at,
    payer_profile_id = excluded.payer_profile_id, payer_guest_name = excluded.payer_guest_name;
  delete from public.hangout_expense_shares s where s.expense_id = (data ->> 'id')::uuid;
  insert into public.hangout_expense_shares (expense_id, seat, profile_id, guest_name, amount_cents, settled_at)
  select (data ->> 'id')::uuid, s.seat, p.profile_id, p.guest_name, (s.value ->> 'amount_cents')::int,
    case when s.value ->> 'settled_at' is not null then least(now(), (s.value ->> 'settled_at')::timestamptz) end
  from jsonb_array_elements(data -> 'shares') with ordinality s (value, seat)
  cross join lateral private.read_person(target_group_id, s.value, known) p;
end;
$$;

-- One change of a hangout. Raises when it is not allowed; the caller turns that into an answer.
create function private.apply_hangout_change(me uuid, target_group_id uuid, change jsonb)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  data jsonb := change -> 'data';
  target uuid := coalesce(change ->> 'id', data ->> 'id')::uuid;
  creator uuid;
  saved_at timestamptz;
  is_closed boolean;
  chosen text[];
  poll public.hangout_polls;
begin
  if target is null then
    raise exception 'invalid_hangout';
  end if;
  case change ->> 'type'
  when 'expense' then
    perform private.save_expense(me, target_group_id, data);

  when 'settle' then
    -- Whoever owes, whoever is owed, or whoever runs it.
    update public.hangout_expense_shares s
    set settled_at = case when (change ->> 'is_settled')::boolean then coalesce(s.settled_at, now()) end
    from public.hangout_expenses e
    where e.id = target and s.expense_id = e.id and e.group_id = target_group_id
      and case when change -> 'person' ->> 'profile_id' is not null
        then s.profile_id = (change -> 'person' ->> 'profile_id')::uuid
        else lower(btrim(s.guest_name)) = lower(btrim(change -> 'person' ->> 'name')) end
      and (me in (s.profile_id, e.payer_profile_id)
        or private.can_manage_hangout(me, target_group_id, e.created_by_profile_id));
    if not found then
      raise exception 'hangout_not_found';
    end if;
    update public.hangout_expenses e set updated_at = now() where e.id = target;

  when 'tournament' then
    select t.updated_at into saved_at from public.hangout_tournaments t
    where t.id = target and t.group_id = target_group_id for update;
    if saved_at is null then
      if (select count(*) from public.hangout_tournaments t where t.group_id = target_group_id) >= 100 then
        raise exception 'too_many_hangouts';
      end if;
      -- Everyone in the list with an account is from the group.
      perform p.profile_id from jsonb_array_elements(data -> 'bracket' -> 'players') x
      cross join lateral private.read_person(target_group_id, x.value, '{}') p;
      insert into public.hangout_tournaments (id, group_id, title, bracket_json, created_by_profile_id)
      values (target, target_group_id, btrim(data ->> 'title'), data -> 'bracket', me);
    else
      -- Someone wrote another result down meanwhile: nothing of theirs is lost in silence.
      if saved_at is distinct from (change ->> 'base')::timestamptz then
        raise exception 'stale_hangout';
      end if;
      -- Any member may write results down, but the list of players stays as it was.
      update public.hangout_tournaments t set bracket_json = jsonb_build_object(
        'format', t.bracket_json -> 'format', 'players', t.bracket_json -> 'players',
        'matches', data -> 'bracket' -> 'matches')
      where t.id = target;
    end if;

  when 'poll' then
    if (select count(*) from public.hangout_polls p where p.group_id = target_group_id) >= 200 then
      raise exception 'too_many_hangouts';
    end if;
    -- Its options do not change once people may have voted. Sent twice, it is the same poll.
    insert into public.hangout_polls (id, group_id, question, topic, options, is_multiple, created_by_profile_id)
    values (target, target_group_id, btrim(data ->> 'question'), data ->> 'topic', data -> 'options',
      (data ->> 'is_multiple')::boolean, me)
    on conflict (id) do nothing;

  when 'vote' then
    select p.* into poll from public.hangout_polls p
    where p.id = target and p.group_id = target_group_id for share;
    if poll.id is null then
      raise exception 'hangout_not_found';
    end if;
    if poll.closed_at is not null then
      raise exception 'voting_closed';
    end if;
    chosen := array(
      select distinct x.value from jsonb_array_elements_text(change -> 'option_ids') x order by x.value);
    if exists (
      select 1 from unnest(chosen) c (id)
      where c.id not in (select o.value ->> 'id' from jsonb_array_elements(poll.options) o)
    ) or (cardinality(chosen) > 1 and not poll.is_multiple) then
      raise exception 'invalid_hangout';
    end if;
    if cardinality(chosen) = 0 then
      delete from public.hangout_poll_votes v where v.poll_id = poll.id and v.profile_id = me;
    else
      insert into public.hangout_poll_votes (poll_id, profile_id, option_ids) values (poll.id, me, chosen)
      on conflict (poll_id, profile_id) do update set option_ids = excluded.option_ids;
    end if;

  when 'close_poll' then
    is_closed := (change ->> 'is_closed')::boolean;
    update public.hangout_polls p set closed_at = case when is_closed then coalesce(p.closed_at, now()) end
    where p.id = target and p.group_id = target_group_id
      and private.can_manage_hangout(me, target_group_id, p.created_by_profile_id);
    if not found then
      raise exception 'hangout_not_found';
    end if;

  when 'list' then
    if (select count(*) from public.hangout_bring_lists l where l.group_id = target_group_id) >= 100 then
      raise exception 'too_many_hangouts';
    end if;
    insert into public.hangout_bring_lists (id, group_id, title, created_by_profile_id)
    values (target, target_group_id, btrim(data ->> 'title'), me)
    on conflict (id) do nothing;

  when 'item' then
    perform 1 from public.hangout_bring_lists l
    where l.id = (change ->> 'list_id')::uuid and l.group_id = target_group_id for update;
    if not found then
      raise exception 'hangout_not_found';
    end if;
    if (select count(*) from public.hangout_bring_items i where i.list_id = (change ->> 'list_id')::uuid) >= 60 then
      raise exception 'too_many_hangouts';
    end if;
    insert into public.hangout_bring_items (id, list_id, text)
    values (target, (change ->> 'list_id')::uuid, btrim(data ->> 'text'))
    on conflict (id) do nothing;

  when 'assign' then
    -- Each one for themselves. Whoever runs the list may also free something.
    update public.hangout_bring_items i
    set assigned_profile_id = case when (change ->> 'is_mine')::boolean then me end
    from public.hangout_bring_lists l
    where i.id = target and l.id = i.list_id and l.group_id = target_group_id and (
      i.assigned_profile_id is null or i.assigned_profile_id = me
      or (not (change ->> 'is_mine')::boolean
        and private.can_manage_hangout(me, target_group_id, l.created_by_profile_id)));
    if not found then
      raise exception 'already_taken';
    end if;

  when 'done' then
    update public.hangout_bring_items i set is_done = (change ->> 'is_done')::boolean
    from public.hangout_bring_lists l
    where i.id = target and l.id = i.list_id and l.group_id = target_group_id;
    if not found then
      raise exception 'hangout_not_found';
    end if;

  when 'delete' then
    case change ->> 'kind'
    when 'expense' then
      select e.created_by_profile_id into creator from public.hangout_expenses e
      where e.id = target and e.group_id = target_group_id;
    when 'tournament' then
      select t.created_by_profile_id into creator from public.hangout_tournaments t
      where t.id = target and t.group_id = target_group_id;
    when 'poll' then
      select p.created_by_profile_id into creator from public.hangout_polls p
      where p.id = target and p.group_id = target_group_id;
    when 'list' then
      select l.created_by_profile_id into creator from public.hangout_bring_lists l
      where l.id = target and l.group_id = target_group_id;
    when 'item' then
      -- Anyone may cross out what is not needed, unless someone else is bringing it.
      delete from public.hangout_bring_items i using public.hangout_bring_lists l
      where i.id = target and l.id = i.list_id and l.group_id = target_group_id
        and (i.assigned_profile_id is null or i.assigned_profile_id = me
          or private.can_manage_hangout(me, target_group_id, l.created_by_profile_id));
      return;
    else raise exception 'invalid_hangout';
    end case;
    -- Already gone: a second try finds what it wanted.
    if not found then
      return;
    end if;
    if not private.can_manage_hangout(me, target_group_id, creator) then
      raise exception 'hangout_not_found';
    end if;
    delete from public.hangout_expenses e where e.id = target and change ->> 'kind' = 'expense';
    delete from public.hangout_tournaments t where t.id = target and change ->> 'kind' = 'tournament';
    delete from public.hangout_polls p where p.id = target and change ->> 'kind' = 'poll';
    delete from public.hangout_bring_lists l where l.id = target and change ->> 'kind' = 'list';

  else
    raise exception 'invalid_hangout';
  end case;
end;
$$;

-- What a device wrote down, maybe without connection. Each change stands on its own: one that is
-- refused does not stop the rest.
create function public.push_hangout_changes(target_group_id uuid, changes jsonb)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  me uuid := public.require_profile_id();
  change jsonb;
  results jsonb := '[]';
begin
  if not public.is_group_member(target_group_id) then
    raise exception 'group_not_found';
  end if;
  if jsonb_typeof(changes) is distinct from 'array' or jsonb_array_length(changes) > 200
    or octet_length(changes::text) > 2097152 then
    raise exception 'invalid_batch';
  end if;
  for change in select x.value from jsonb_array_elements(changes) with ordinality x (value, position)
    order by x.position
  loop
    begin
      perform private.apply_hangout_change(me, target_group_id, change);
      results := results || jsonb_build_object('status', 'ok', 'reason', null);
    exception
      when raise_exception then
        results := results || jsonb_build_object('status', 'rejected', 'reason', sqlerrm);
      -- Wrong types, impossible dates, text that is too long or an id that belongs to someone else.
      when data_exception or integrity_constraint_violation then
        results := results || jsonb_build_object('status', 'rejected', 'reason', 'invalid_hangout');
    end;
  end loop;
  perform realtime.send('{}'::jsonb, 'hangouts', 'hangouts:' || target_group_id, true);
  return results;
end;
$$;

-- The accounts of the others must still add up without this person, so they become a name that
-- says nothing. The code tells apart two people who left the same expense.
create function private.leave_hangouts(person uuid)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  gone text := 'Persona eliminada ' || substr(md5(gen_random_uuid()::text), 1, 4);
begin
  update public.hangout_expenses e set payer_profile_id = null, payer_guest_name = gone
  where e.payer_profile_id = person;
  update public.hangout_expense_shares s set profile_id = null, guest_name = gone
  where s.profile_id = person;
  update public.hangout_tournaments t set bracket_json = jsonb_set(t.bracket_json, '{players}', (
    select jsonb_agg(case when x.p ->> 'profile_id' = person::text
      then x.p || jsonb_build_object('profile_id', null, 'name', gone) else x.p end order by x.position)
    from jsonb_array_elements(t.bracket_json -> 'players') with ordinality x (p, position)))
  where t.bracket_json -> 'players' @> jsonb_build_array(jsonb_build_object('profile_id', person));
end;
$$;

-- However the profile goes: by its owner, a deleted ghost or the dashboard.
create function private.on_profile_leaves_hangouts()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  perform private.leave_hangouts(old.id);
  return old;
end;
$$;
create trigger profiles_leave_hangouts before delete on public.profiles
  for each row execute function private.on_profile_leaves_hangouts();

-- If both were in the same expense or tournament they were two people, and the ghost stays there
-- as a name.
create function private.claim_hangouts(ghost uuid, me uuid)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  ghost_name text := (select left(p.display_name, 40) from public.profiles p where p.id = ghost);
begin
  update public.hangout_expenses e set payer_profile_id = null, payer_guest_name = ghost_name
  where e.payer_profile_id = ghost and exists (
    select 1 from public.hangout_expense_shares a
    join public.hangout_expense_shares b on b.expense_id = a.expense_id
    where a.expense_id = e.id and a.profile_id = ghost and b.profile_id = me);
  update public.hangout_expense_shares s set profile_id = null, guest_name = ghost_name
  where s.profile_id = ghost and exists (
    select 1 from public.hangout_expense_shares x where x.expense_id = s.expense_id and x.profile_id = me);
  update public.hangout_expenses e set payer_profile_id = me where e.payer_profile_id = ghost;
  update public.hangout_expense_shares s set profile_id = me where s.profile_id = ghost;
  update public.hangout_tournaments t set bracket_json = jsonb_set(t.bracket_json, '{players}', (
    select jsonb_agg(case when x.p ->> 'profile_id' = ghost::text
      then x.p || jsonb_build_object('name', ghost_name, 'profile_id', case
        when not t.bracket_json -> 'players' @> jsonb_build_array(jsonb_build_object('profile_id', me)) then me end)
      else x.p end order by x.position)
    from jsonb_array_elements(t.bracket_json -> 'players') with ordinality x (p, position)))
  where t.bracket_json -> 'players' @> jsonb_build_array(jsonb_build_object('profile_id', ghost));
end;
$$;

-- ---------------------------------------------------------------------------
-- Earlier functions that learn about Phase 6
-- ---------------------------------------------------------------------------

-- As in 0007, plus `includeBuiltinParty`.
create or replace function private.check_tinder_filters(patch jsonb)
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
        'includeUnofficialLocal', 'showOutOfRange', 'pileOfShameMode',
        'includeBuiltinParty'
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

create function private.takes_builtin_party(room public.tinder_rooms)
returns boolean
language sql immutable
set search_path = public
as $$
  select coalesce((room.active_filters -> 'includeBuiltinParty')::boolean, false);
$$;

-- As in 0008, but nobody needs a library to play with the games of the app.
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
  if coalesce(cardinality(library_profile_ids), 0) + coalesce(cardinality(library_group_ids), 0) = 0
    and filters -> 'includeBuiltinParty' is distinct from 'true'::jsonb then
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

-- As in 0008, plus the party games of the app when the room asks for them: they need no copy.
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
  where (
      g.id in (select c.game_id from private.tinder_copies(room.id) c)
      or (private.takes_builtin_party(room) and g.external_ids ? 'builtin_slug')
    )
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

  if private.takes_builtin_party(room) then
    game_ids := game_ids || array(select g.id from public.games g where g.external_ids ? 'builtin_slug');
  end if;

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

-- As in 0008, plus the hangouts of the ghost. The check of H1 is the same.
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
  delete from public.profiles p where p.id = ghost and p.is_ghost;
  return me;
end;
$$;

-- Everything until Phase 4 stays as it was, now behind a door of its own.
alter function public.export_my_data() set schema private;
alter function private.export_my_data() rename to export_until_phase4;

create function public.export_my_data()
returns jsonb
language plpgsql stable security definer
set search_path = public
as $$
declare
  me uuid := public.require_profile_id();
begin
  return private.export_until_phase4() || jsonb_build_object(
    'schema_version', 5,
    'party_packs', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id, 'game_type', p.game_type, 'title', p.title, 'age_tier', p.age_tier,
        'words', p.words_json, 'visibility', p.visibility, 'owner_group_id', p.owner_group_id,
        'created_at', p.created_at, 'updated_at', p.updated_at) order by p.created_at)
      from public.party_word_packs p where p.owner_user_id = me and p.deleted_at is null), '[]'::jsonb),
    'live_tables', coalesce((
      select jsonb_agg(jsonb_build_object(
        'game', r.game, 'is_host', r.host_profile_id = me, 'joined_at', m.joined_at,
        'expires_at', r.expires_at) order by m.joined_at)
      from public.live_table_members m join public.live_table_rooms r on r.id = m.room_id
      where m.profile_id = me), '[]'::jsonb),
    -- Only my part: what the others paid or owe is theirs.
    'hangout_expenses', coalesce((
      select jsonb_agg(jsonb_build_object(
        'title', e.title, 'category', e.category, 'kind', e.kind, 'spent_at', e.spent_at,
        'amount_cents', e.amount_cents, 'i_paid', e.payer_profile_id is not distinct from me,
        'i_wrote_it', e.created_by_profile_id is not distinct from me,
        'my_share_cents', s.amount_cents, 'settled_at', s.settled_at) order by e.spent_at)
      from public.hangout_expenses e
      left join public.hangout_expense_shares s on s.expense_id = e.id and s.profile_id = me
      where s.id is not null or me in (e.payer_profile_id, e.created_by_profile_id)), '[]'::jsonb),
    'hangout_tournaments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'title', t.title, 'format', t.bracket_json -> 'format', 'created_at', t.created_at,
        'i_wrote_it', t.created_by_profile_id is not distinct from me,
        'my_matches', (
          select coalesce(jsonb_agg(jsonb_build_object(
            'round', x.m -> 'round',
            'my_score', case when x.m ->> 'home' = p.id then x.m -> 'home_score' else x.m -> 'away_score' end,
            'rival_score', case when x.m ->> 'home' = p.id then x.m -> 'away_score' else x.m -> 'home_score' end,
            'won', x.m ->> 'winner' is not distinct from p.id)), '[]'::jsonb)
          from jsonb_array_elements(t.bracket_json -> 'matches') x (m)
          where p.id in (x.m ->> 'home', x.m ->> 'away'))) order by t.created_at)
      from public.hangout_tournaments t
      left join lateral (
        select y.p ->> 'id' as id from jsonb_array_elements(t.bracket_json -> 'players') y (p)
        where y.p ->> 'profile_id' = me::text limit 1
      ) p on true
      where p.id is not null or t.created_by_profile_id = me), '[]'::jsonb),
    'hangout_polls', coalesce((
      select jsonb_agg(jsonb_build_object(
        'question', p.question, 'i_wrote_it', p.created_by_profile_id is not distinct from me,
        'my_vote', (
          select jsonb_agg(o.value ->> 'text') from jsonb_array_elements(p.options) o
          where o.value ->> 'id' = any (v.option_ids)),
        'created_at', p.created_at) order by p.created_at)
      from public.hangout_polls p
      left join public.hangout_poll_votes v on v.poll_id = p.id and v.profile_id = me
      where v.profile_id is not null or p.created_by_profile_id = me), '[]'::jsonb),
    'hangout_lists', coalesce((
      select jsonb_agg(jsonb_build_object(
        'title', l.title, 'i_wrote_it', l.created_by_profile_id is not distinct from me,
        'i_bring', (
          select coalesce(jsonb_agg(jsonb_build_object('text', i.text, 'is_done', i.is_done)), '[]'::jsonb)
          from public.hangout_bring_items i where i.list_id = l.id and i.assigned_profile_id = me)
      ) order by l.created_at)
      from public.hangout_bring_lists l
      where l.created_by_profile_id = me or exists (
        select 1 from public.hangout_bring_items i where i.list_id = l.id and i.assigned_profile_id = me)
    ), '[]'::jsonb)
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Function privileges. Closed by default since 0002; repeated so this file does not depend on
-- who runs it.
-- ---------------------------------------------------------------------------

revoke execute on all functions in schema private from public, anon, authenticated;

revoke execute on function
  public.my_party_pack_ids(),
  public.my_live_table_ids(),
  public.my_live_table_topics(),
  public.save_party_pack(jsonb),
  public.delete_party_pack(uuid),
  public.list_party_packs(),
  public.create_live_table(text, uuid),
  public.join_live_table(text),
  public.remove_live_table_member(uuid),
  public.get_live_table(uuid),
  public.deal_table_round(uuid, jsonb),
  public.draw_table_card(uuid),
  public.reveal_table_card(uuid, int),
  public.reveal_table_round(uuid),
  public.get_hangouts(uuid),
  public.push_hangout_changes(uuid, jsonb),
  public.publish_tinder_deck(uuid, int, uuid[]),
  public.get_tinder_room_pool(uuid),
  public.claim_ghost_profile(text),
  public.export_my_data()
from public, anon, authenticated;

grant execute on function
  public.my_party_pack_ids(),
  public.my_live_table_ids(),
  public.my_live_table_topics(),
  public.save_party_pack(jsonb),
  public.delete_party_pack(uuid),
  public.list_party_packs(),
  public.create_live_table(text, uuid),
  public.join_live_table(text),
  public.remove_live_table_member(uuid),
  public.get_live_table(uuid),
  public.deal_table_round(uuid, jsonb),
  public.draw_table_card(uuid),
  public.reveal_table_card(uuid, int),
  public.reveal_table_round(uuid),
  public.get_hangouts(uuid),
  public.push_hangout_changes(uuid, jsonb),
  public.publish_tinder_deck(uuid, int, uuid[]),
  public.get_tinder_room_pool(uuid),
  public.claim_ghost_profile(text),
  public.export_my_data()
to authenticated;
