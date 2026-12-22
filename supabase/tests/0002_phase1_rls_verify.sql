-- RLS verification for Phase 1: catalog, libraries, group shelves and covers. Runs with
-- simulated authenticated roles and always rolls back. Success prints RLS_VERIFY_OK.
begin;

do $$
declare
  ua uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  uc uuid := gen_random_uuid(); ud uuid := gen_random_uuid();
  a uuid; b uuid; c uuid; d uuid;
  ca text; cb text; cc text; cd text;
  s text := substr(replace(gen_random_uuid()::text, '-', ''), 1, 8);
  bgg text := (100000000 + floor(random() * 899999999))::bigint::text;
  steam text := (100000000 + floor(random() * 899999999))::bigint::text;
  g uuid; code text; ghost uuid; claim text;
  catan uuid; expansion uuid; doom uuid; custom uuid := gen_random_uuid();
  secret uuid := gen_random_uuid(); lonely uuid := gen_random_uuid();
  i_friends uuid := gen_random_uuid(); i_group uuid := gen_random_uuid();
  i_private uuid := gen_random_uuid(); i_shelf uuid := gen_random_uuid();
  i_custom uuid := gen_random_uuid(); i_secret uuid := gen_random_uuid();
  mark timestamptz; edited timestamptz := now() - interval '1 hour';
  n int; t text; j jsonb; r jsonb; failed boolean; stmt text;
begin
  insert into auth.users (id, email, raw_user_meta_data) values
    (ua, 'a_' || s || '@rls.test', jsonb_build_object('username', 'a_' || s)),
    (ub, 'b_' || s || '@rls.test', jsonb_build_object('username', 'b_' || s)),
    (uc, 'c_' || s || '@rls.test', jsonb_build_object('username', 'c_' || s)),
    (ud, 'd_' || s || '@rls.test', jsonb_build_object('username', 'd_' || s));
  select id into a from public.profiles where auth_user_id = ua;
  select id into b from public.profiles where auth_user_id = ub;
  select id into c from public.profiles where auth_user_id = uc;
  select id into d from public.profiles where auth_user_id = ud;
  ca := json_build_object('sub', ua, 'role', 'authenticated');
  cb := json_build_object('sub', ub, 'role', 'authenticated');
  cc := json_build_object('sub', uc, 'role', 'authenticated');
  cd := json_build_object('sub', ud, 'role', 'authenticated');

  -- Structure ---------------------------------------------------------------
  assert not exists (
    select 1 from pg_class
    where relnamespace = 'public'::regnamespace and relkind = 'r' and not relrowsecurity
  ), 'RLS enabled on every public table';
  assert not exists (
    select 1 from pg_class c, unnest(array['select', 'insert', 'update', 'delete']) p
    where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
      and has_any_column_privilege('anon', c.oid, case p when 'delete' then 'select' else p end)
  ), 'anon has no table privileges';
  assert (
    select array_agg(p.proname::text) = array['keepalive'] from pg_proc p
    where p.pronamespace = 'public'::regnamespace and has_function_privilege('anon', p.oid, 'execute')
  ), 'anon only executes keepalive';
  assert not exists (
    select 1 from pg_proc p where p.pronamespace = 'private'::regnamespace
      and (has_function_privilege('anon', p.oid, 'execute')
        or has_function_privilege('authenticated', p.oid, 'execute'))
  ), 'private functions are closed';
  assert not exists (
    select 1 from pg_proc p
    where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace)
      and not coalesce(p.proconfig::text like '%search_path=public%', false)
  ), 'every function pins search_path';
  assert (select count(*) = 16 from public.platforms), 'platform seed';
  assert (select not public and file_size_limit <= 81920
    and allowed_mime_types = array['image/webp'] from storage.buckets where id = 'manual-covers'),
    'private bucket, webp only, 80 KB';
  assert private.normalize_title('  Pokémon™: Édition—Spéciale! ') = 'pokemon edition speciale'
    and private.normalize_title('カタン') = 'カタン' and private.normalize_title('!!!') = '!!!',
    'title normalization matches packages/core';

  perform set_config('request.jwt.claims', '{"role":"anon"}', true), set_config('role', 'anon', true);
  foreach stmt in array array[
    'select id from public.games', 'select id from public.user_library_items',
    'select id from public.platforms', 'select public.get_library_delta()',
    'select public.upsert_canonical_game(''{}'')'
  ] loop
    failed := false;
    begin execute stmt; exception when insufficient_privilege then failed := true; end;
    assert failed, 'anon denied: ' || stmt;
  end loop;

  -- Relationships: A and B are friends; A, B and D share a group; C is a stranger.
  perform set_config('role', 'authenticated', true), set_config('request.jwt.claims', ca, true);
  perform public.request_friendship(b);
  select x.id, x.invite_code into g, code from public.create_group('Casa ' || s) x;
  ghost := public.create_ghost_profile('Abuela', g);
  claim := public.create_ghost_claim_code(ghost);
  perform set_config('request.jwt.claims', cb, true);
  perform public.request_friendship(a);
  perform public.join_group_by_code(code);
  perform set_config('request.jwt.claims', cd, true);
  perform public.join_group_by_code(code);

  -- Catalog: deduplication and vandalism ------------------------------------
  perform set_config('request.jwt.claims', ca, true);
  catan := public.upsert_canonical_game(jsonb_build_object(
    'kind', 'board', 'title', ' Catan ' || s, 'min_players', 3, 'max_players', 4,
    'external_ids', jsonb_build_object('bgg_id', bgg::int), 'description', 'Trade and build.',
    'rules_pdf_url', 'https://evil.example/x.pdf', 'is_custom', true, 'motivations', '["cozy_relax"]'::jsonb));
  assert (select not is_custom and title = 'Catan ' || s and normalized_title = 'catan ' || s
    and rules_pdf_url is null and external_ids ->> 'bgg_id' = bgg from public.games where id = catan),
    'canonical entry is clean';
  expansion := public.upsert_canonical_game(jsonb_build_object(
    'kind', 'board', 'title', 'Navegantes ' || s, 'parent_game_id', catan, 'standalone_playable', false,
    'max_players', 6, 'external_ids', jsonb_build_object('bgg_id', (bgg::bigint + 1)::text)));
  assert (select parent_game_id = catan from public.games where id = expansion), 'expansion has a parent';

  perform set_config('request.jwt.claims', cc, true);
  assert public.upsert_canonical_game(jsonb_build_object(
    'kind', 'video', 'title', 'HACKED', 'weight', 5, 'external_ids', jsonb_build_object('bgg_id', bgg)
  )) = catan, 'same external id returns the same game';
  select title, weight::text into t, stmt from public.games where id = catan;
  assert t = 'Catan ' || s and stmt is null, 'a stranger cannot change a canonical game';
  foreach stmt in array array[
    format('update public.games set title = ''hacked'' where id = %L', catan),
    format('delete from public.games where id = %L', catan),
    'insert into public.games (kind, title, normalized_title) values (''board'', ''x'', ''x'')',
    format('select created_by_profile_id from public.games where id = %L', catan),
    format('select public.admin_update_game(%L, ''{"title":"hacked"}'')', catan),
    format('select public.admin_merge_games(%L, %L)', expansion, catan),
    format('select public.set_crossplay_matrix(%L, ''[]'')', catan),
    format('insert into public.game_translations (game_id, description) values (%L, ''x'')', catan),
    format('insert into public.game_crossplay_matrix values (%L, ''steam'', 1)', catan),
    'insert into public.platforms (id, name, family) values (''x1'', ''x'', ''other'')',
    format('insert into public.game_community_overrides (group_id, game_id) values (%L, %L)', g, catan)
  ] loop
    failed := false;
    begin execute stmt; exception when insufficient_privilege then failed := true; end;
    assert failed, 'catalog write denied: ' || stmt;
  end loop;
  r := public.push_library_changes(jsonb_build_array(jsonb_build_object(
    'id', catan, 'kind', 'board', 'title', 'hacked')));
  assert r #>> '{0,reason}' = 'game_not_editable', 'a canonical game cannot be saved as custom';
  foreach stmt in array array[
    '{"kind":"board","title":"x"}', '{"kind":"board","title":"x","external_ids":{"other":"1"}}',
    '{"kind":"board","title":"x","external_ids":{"bgg_id":"1 or 1"}}',
    '{"kind":"board","title":"x","external_ids":{"bgg_id":"999999999"},"cover_url":"https://evil.example/a.jpg"}'
  ] loop
    failed := false;
    begin perform public.upsert_canonical_game(stmt::jsonb);
    exception when raise_exception or check_violation then failed := true; end;
    assert failed, 'invalid canonical game: ' || stmt;
  end loop;

  -- The creator completes empty fields once, never overwrites.
  perform set_config('request.jwt.claims', ca, true);
  perform public.upsert_canonical_game(jsonb_build_object('kind', 'board', 'title', 'Otro',
    'weight', 2.3, 'max_players', 99, 'external_ids', jsonb_build_object('bgg_id', bgg)));
  assert (select weight = 2.3 and max_players = 4 and title = 'Catan ' || s
    from public.games where id = catan), 'creator fills only the gaps';
  perform public.set_crossplay_matrix(catan, '[{"platform_id":"steam","platform_group_id":1}]');
  failed := false;
  begin perform public.set_crossplay_matrix(catan, '[]');
  exception when insufficient_privilege then failed := true; end;
  assert failed, 'a filled shared matrix is admin only';

  -- Translations ------------------------------------------------------------
  select source_hash into t from public.game_translations where game_id = catan and lang = 'en';
  failed := false;
  begin perform public.save_game_translation(catan, 'Falso', 'bad');
  exception when raise_exception then failed := true; end;
  assert failed, 'translation needs the hash of the original';
  assert public.save_game_translation(catan, 'Comercia y construye.', t), 'first translation is cached';
  perform set_config('request.jwt.claims', cc, true);
  assert not public.save_game_translation(catan, 'Vandalismo', t), 'a cached translation stays';
  assert (select description = 'Comercia y construye.' from public.game_translations
    where game_id = catan and lang = 'es'), 'translation intact';

  -- Personal library --------------------------------------------------------
  perform set_config('request.jwt.claims', ca, true);
  r := public.push_library_changes(
    jsonb_build_array(
      jsonb_build_object('id', custom, 'kind', 'party', 'title', 'Inventado ' || s,
        'external_ids', jsonb_build_object('bgg_id', '1'), 'description', 'Reglas de casa',
        'crossplay', '[{"platform_id":"ios","platform_group_id":2}]'::jsonb,
        'cover_url', 'manual-covers/' || a || '/' || custom || '.webp'),
      jsonb_build_object('id', secret, 'kind', 'video', 'title', 'Secreto ' || s),
      jsonb_build_object('id', gen_random_uuid(), 'kind', 'board', 'title', 'Robo',
        'cover_url', 'manual-covers/' || b || '/' || custom || '.webp')),
    jsonb_build_array(
      jsonb_build_object('id', i_friends, 'owner_user_id', a, 'game_id', catan, 'platform_id', 'physical_board',
        'status', 'lent_out', 'visibility', 'friends', 'notes', 'nota privada', 'lent_to_profile_id', ghost),
      jsonb_build_object('id', i_group, 'owner_user_id', a, 'game_id', expansion, 'platform_id', 'physical_board',
        'status', 'owned_physical', 'visibility', 'group'),
      jsonb_build_object('id', i_private, 'owner_user_id', a, 'game_id', catan, 'platform_id', 'steam',
        'status', 'wishlist', 'visibility', 'private'),
      jsonb_build_object('id', i_custom, 'owner_user_id', a, 'game_id', custom, 'platform_id', 'other',
        'status', 'owned_physical', 'visibility', 'friends'),
      jsonb_build_object('id', i_secret, 'owner_user_id', a, 'game_id', secret, 'platform_id', 'steam',
        'status', 'playing', 'visibility', 'private', 'client_updated_at', edited),
      jsonb_build_object('id', i_shelf, 'owner_group_id', g, 'game_id', catan, 'platform_id', 'physical_board',
        'status', 'owned_physical', 'visibility', 'private'),
      jsonb_build_object('id', gen_random_uuid(), 'owner_user_id', b, 'game_id', catan,
        'platform_id', 'steam', 'status', 'playing'),
      jsonb_build_object('id', gen_random_uuid(), 'owner_user_id', a, 'game_id', catan,
        'platform_id', 'steam', 'status', 'nope'),
      jsonb_build_object('id', gen_random_uuid(), 'owner_user_id', a, 'game_id', catan,
        'platform_id', 'steam', 'status', 'lent_out', 'lent_to_profile_id', c)));
  select string_agg(e ->> 'status', ',' order by o) into t
  from jsonb_array_elements(r) with ordinality x(e, o);
  assert t = 'ok,ok,rejected,ok,ok,ok,ok,ok,ok,rejected,rejected,rejected', 'push results: ' || t;
  assert r #>> '{2,reason}' = 'invalid_cover' and r #>> '{9,reason}' = 'item_not_found'
    and r #>> '{10,reason}' = 'invalid_item' and r #>> '{11,reason}' = 'invalid_borrower',
    'rejections explain why';
  assert (select external_ids = '{}' and is_custom from public.games where id = custom),
    'custom games cannot claim external ids';
  foreach stmt in array array[
    format('insert into public.user_library_items (owner_user_id, game_id, platform_id, status)
      values (%L, %L, ''steam'', ''playing'')', a, catan),
    format('update public.user_library_items set visibility = ''friends'' where id = %L', i_private),
    format('delete from public.user_library_items where id = %L', i_private),
    'select notes from public.user_library_items', 'select lent_to_name from public.user_library_items'
  ] loop
    failed := false;
    begin execute stmt; exception when insufficient_privilege then failed := true; end;
    assert failed, 'direct access denied: ' || stmt;
  end loop;

  -- Last write wins ---------------------------------------------------------
  r := public.push_library_changes('[]', jsonb_build_array(jsonb_build_object(
    'id', i_secret, 'owner_user_id', a, 'game_id', secret, 'platform_id', 'steam', 'status', 'backlog',
    'visibility', 'private', 'client_updated_at', edited - interval '1 minute')));
  assert r #>> '{0,status}' = 'stale', 'an older edit loses';
  r := public.push_library_changes('[]', jsonb_build_array(jsonb_build_object(
    'id', i_secret, 'owner_user_id', a, 'game_id', secret, 'platform_id', 'steam', 'status', 'completed',
    'visibility', 'private', 'client_updated_at', now() + interval '10 years')));
  assert r #>> '{0,status}' = 'ok', 'a newer edit wins';
  reset role;
  assert (select client_updated_at <= now() and status = 'completed' from public.user_library_items
    where id = i_secret), 'a clock in the future is clamped';

  insert into public.game_community_overrides (group_id, game_id, avg_weight) values (g, catan, 2.5);

  -- Friend B ----------------------------------------------------------------
  perform set_config('role', 'authenticated', true), set_config('request.jwt.claims', cb, true);
  select count(*) into n from public.user_library_items where id in (i_friends, i_group, i_custom, i_shelf);
  assert n = 4, 'friend and group mate sees what is shared';
  select count(*) into n from public.user_library_items where id in (i_private, i_secret);
  assert n = 0, 'private items are hidden from friends and group mates';
  select count(*) into n from public.games where id = custom;
  assert n = 1, 'a shared custom game is readable';
  select count(*) into n from public.games where id = secret;
  assert n = 0, 'a custom game in a private item is hidden';
  j := public.list_profile_library(a);
  assert jsonb_array_length(j -> 'items') = 3 and j::text not like '%nota privada%'
    and j::text not like '%Secreto%' and not (j #> '{items,0}' ? 'lent_to_profile_id'),
    'the friend view has no private items, notes or loans';
  r := public.push_library_changes('[]', jsonb_build_array(
    jsonb_build_object('id', i_friends, 'owner_user_id', a, 'game_id', catan, 'platform_id', 'steam', 'status', 'playing'),
    jsonb_build_object('id', i_friends, 'owner_user_id', b, 'game_id', catan, 'platform_id', 'steam', 'status', 'playing'),
    jsonb_build_object('id', i_friends, 'owner_group_id', g, 'game_id', catan, 'platform_id', 'steam', 'status', 'playing'),
    jsonb_build_object('id', gen_random_uuid(), 'owner_user_id', b, 'game_id', secret, 'platform_id', 'steam', 'status', 'playing')));
  assert r #>> '{0,reason}' = 'item_not_found' and r #>> '{1,reason}' = 'item_not_found'
    and r #>> '{2,reason}' = 'item_not_found' and r #>> '{3,reason}' = 'game_not_found',
    'nobody edits, steals or probes other libraries';
  r := public.push_library_changes(jsonb_build_array(jsonb_build_object(
    'id', custom, 'kind', 'party', 'title', 'hacked')));
  assert r #>> '{0,reason}' = 'game_not_editable', 'custom games belong to their creator';

  -- Group mate D, not a friend ----------------------------------------------
  perform set_config('request.jwt.claims', cd, true);
  select count(*) into n from public.user_library_items where id in (i_friends, i_private, i_custom);
  assert n = 0, 'group mate does not see friends-only items';
  select count(*) into n from public.user_library_items where id in (i_group, i_shelf);
  assert n = 2, 'group mate sees group items and the shelf';
  select count(*) into n from public.game_community_overrides;
  assert n = 1, 'members read the group averages';
  r := public.push_library_changes('[]', jsonb_build_array(jsonb_build_object(
    'id', i_shelf, 'owner_group_id', g, 'game_id', catan, 'platform_id', 'physical_board',
    'status', 'lent_out', 'lent_to_profile_id', ghost)));
  assert r #>> '{0,status}' = 'ok', 'any member manages the shelf';

  -- Stranger C --------------------------------------------------------------
  perform set_config('request.jwt.claims', cc, true);
  select count(*) into n from public.user_library_items;
  assert n = 0, 'stranger sees no libraries';
  select count(*) into n from public.game_community_overrides;
  assert n = 0, 'stranger sees no group averages';
  select count(*) into n from public.games where id in (custom, secret);
  assert n = 0, 'stranger sees no custom games';
  select count(*) into n from public.game_translations where game_id = custom;
  assert n = 0, 'stranger sees no custom translations';
  select count(*) into n from public.game_crossplay_matrix where game_id = custom;
  assert n = 0, 'stranger sees no custom matrix';
  assert jsonb_array_length(public.list_profile_library(a) -> 'items') = 0, 'stranger view is empty';
  assert jsonb_array_length(public.get_library_delta() -> 'items') = 0, 'stranger delta is empty';
  r := public.push_library_changes('[]', jsonb_build_array(jsonb_build_object(
    'id', gen_random_uuid(), 'owner_group_id', g, 'game_id', catan, 'platform_id', 'steam', 'status', 'playing')));
  assert r #>> '{0,reason}' = 'item_not_found', 'stranger cannot write to a shelf';

  -- Storage -----------------------------------------------------------------
  perform set_config('request.jwt.claims', ca, true);
  insert into storage.objects (bucket_id, name) values
    ('manual-covers', a || '/' || custom || '.webp'), ('manual-covers', a || '/' || secret || '.webp');
  perform set_config('request.jwt.claims', cb, true);
  select count(*) into n from storage.objects where bucket_id = 'manual-covers';
  assert n = 1, 'friend reads only the cover of a visible game';
  foreach stmt in array array[
    format('insert into storage.objects (bucket_id, name) values (''manual-covers'', %L)', a || '/' || gen_random_uuid() || '.webp'),
    format('insert into storage.objects (bucket_id, name) values (''manual-covers'', %L)', b || '/evil.svg')
  ] loop
    failed := false;
    begin execute stmt; exception when insufficient_privilege then failed := true; end;
    assert failed, 'cover upload denied: ' || stmt;
  end loop;
  perform set_config('request.jwt.claims', cc, true);
  select count(*) into n from storage.objects where bucket_id = 'manual-covers';
  assert n = 0, 'stranger reads no covers';

  -- Blocking hides libraries in both directions ------------------------------
  perform set_config('request.jwt.claims', cb, true);
  r := public.push_library_changes('[]', jsonb_build_array(jsonb_build_object(
    'id', gen_random_uuid(), 'owner_user_id', b, 'game_id', catan, 'platform_id', 'steam',
    'status', 'playing', 'visibility', 'group'), jsonb_build_object(
    'id', gen_random_uuid(), 'owner_user_id', b, 'game_id', catan, 'platform_id', 'steam',
    'status', 'playing', 'visibility', 'group', 'deleted_at', now())));
  perform set_config('request.jwt.claims', ca, true);
  select count(*) into n from public.user_library_items where owner_user_id = b;
  assert n = 1, 'deleted items are hidden from everyone else';
  assert jsonb_array_length(public.list_profile_library(b) -> 'items') = 1, 'visible before the block';
  perform public.block_profile(b);
  select count(*) into n from public.user_library_items where owner_user_id = b;
  assert n = 0, 'the blocker no longer sees the library';
  perform set_config('request.jwt.claims', cb, true);
  select count(*) into n from public.user_library_items where owner_user_id = a;
  assert n = 0, 'the blocked person no longer sees the library';
  assert jsonb_array_length(public.list_profile_library(a) -> 'items') = 0, 'nor through the RPC';
  select count(*) into n from public.games where id = custom;
  assert n = 0, 'nor its custom games';

  -- Delta sync --------------------------------------------------------------
  reset role;
  update public.group_members set joined_at = now() - interval '1 day' where group_id = g;
  alter table public.user_library_items disable trigger user_library_items_updated_at;
  alter table public.games disable trigger games_updated_at;
  update public.user_library_items set updated_at = now() - interval '1 day';
  update public.games set updated_at = now() - interval '1 day' where id in (catan, expansion, custom, secret);
  alter table public.user_library_items enable trigger user_library_items_updated_at;
  alter table public.games enable trigger games_updated_at;
  mark := now() - interval '1 minute';
  perform set_config('role', 'authenticated', true), set_config('request.jwt.claims', ca, true);
  j := public.get_library_delta();
  assert jsonb_array_length(j -> 'items') = 6 and jsonb_array_length(j -> 'games') = 4
    and jsonb_array_length(j -> 'platforms') = 16 and j -> 'group_ids' ? g::text
    and j::text like '%nota privada%', 'full delta';
  assert (j ->> 'cursor')::timestamptz < now(), 'cursor overlaps';
  assert j::text not like '%created_by_profile_id%', 'delta does not reveal creators';
  j := public.get_library_delta(mark);
  assert jsonb_array_length(j -> 'items') = 0 and jsonb_array_length(j -> 'games') = 0, 'nothing new';
  perform public.push_library_changes('[]', jsonb_build_array(jsonb_build_object(
    'id', i_private, 'owner_user_id', a, 'game_id', catan, 'platform_id', 'steam', 'status', 'wishlist',
    'visibility', 'private', 'deleted_at', now())));
  j := public.get_library_delta(mark);
  assert jsonb_array_length(j -> 'items') = 1 and j #>> '{items,0,deleted_at}' is not null,
    'the delta carries soft deletes';
  assert jsonb_array_length(public.get_library_delta() -> 'items') = 5, 'a first load skips them';
  reset role;
  update public.group_members set joined_at = now() where group_id = g and profile_id = d;
  perform set_config('role', 'authenticated', true), set_config('request.jwt.claims', cd, true);
  assert jsonb_array_length(public.get_library_delta(mark) -> 'items') = 1, 'a new member gets the old shelf';

  -- Ghost loans follow the real person --------------------------------------
  perform set_config('request.jwt.claims', cc, true);
  perform public.claim_ghost_profile(claim);
  reset role;
  assert (select count(*) = 2 from public.user_library_items where lent_to_profile_id = c),
    'loans move to the claimed profile';

  -- Expulsion ---------------------------------------------------------------
  perform set_config('role', 'authenticated', true), set_config('request.jwt.claims', ca, true);
  delete from public.group_members where group_id = g and profile_id = d;
  get diagnostics n = row_count;
  assert n = 1, 'owner expels D';
  perform set_config('request.jwt.claims', cd, true);
  select count(*) into n from public.user_library_items;
  assert n = 0, 'expelled member loses the shelf and group items at once';
  j := public.get_library_delta();
  assert jsonb_array_length(j -> 'items') = 0 and j -> 'group_ids' = '[]'::jsonb, 'also in the delta';
  r := public.push_library_changes('[]', jsonb_build_array(jsonb_build_object(
    'id', i_shelf, 'owner_group_id', g, 'game_id', catan, 'platform_id', 'physical_board', 'status', 'sold_lost',
    'client_updated_at', '2000-01-01T00:00:00Z')));
  assert r #>> '{0,reason}' = 'item_not_found', 'expelled member cannot write to the shelf';

  -- Admin -------------------------------------------------------------------
  reset role;
  update public.profiles set is_admin = true where id = b;
  perform set_config('role', 'authenticated', true), set_config('request.jwt.claims', cb, true);
  perform public.admin_update_game(catan, '{"title": "Catan corregido", "is_custom": true}');
  assert (select title = 'Catan corregido' and not is_custom from public.games where id = catan), 'admin edits';
  doom := public.upsert_canonical_game(jsonb_build_object('kind', 'board', 'title', 'Duplicado',
    'external_ids', jsonb_build_object('steam_appid', steam)));
  perform public.push_library_changes('[]', jsonb_build_array(jsonb_build_object(
    'id', lonely, 'owner_user_id', b, 'game_id', doom, 'platform_id', 'steam', 'status', 'playing')));
  perform public.admin_merge_games(doom, catan);
  assert (select external_ids = jsonb_build_object('bgg_id', bgg, 'steam_appid', steam)
    from public.games where id = catan), 'merge keeps both ids';
  assert (select game_id = catan from public.user_library_items where id = lonely), 'merge moves items';

  -- Export and account removal ----------------------------------------------
  perform set_config('request.jwt.claims', ca, true);
  j := public.export_my_data();
  assert (j ->> 'schema_version')::int >= 2 and jsonb_array_length(j -> 'library_items') = 5
    and jsonb_array_length(j -> 'custom_games') = 2 and j::text like '%nota privada%',
    'export contains the whole library';
  reset role;
  insert into public.user_library_items (owner_user_id, game_id, platform_id, status)
  values (c, custom, 'other', 'owned_physical');
  perform set_config('role', 'authenticated', true), set_config('request.jwt.claims', ca, true);
  perform public.delete_my_account();
  reset role;
  assert not exists (select 1 from public.user_library_items where owner_user_id = a), 'items cascaded';
  assert not exists (select 1 from public.games where id = secret), 'unused custom game removed';
  assert (select created_by_profile_id is null from public.games where id = custom),
    'a custom game used by someone else survives without creator';
  assert exists (select 1 from public.games where id = catan), 'canonical game survives';
end;
$$;

select 'RLS_VERIFY_OK' as result;
rollback;
