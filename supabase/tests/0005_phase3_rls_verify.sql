-- RLS verification for Phase 3: Tinder rooms. Runs with simulated authenticated roles and
-- always rolls back. Success prints RLS_VERIFY_OK.
begin;

do $$
declare
  ua uuid := gen_random_uuid(); ub uuid := gen_random_uuid(); uc uuid := gen_random_uuid();
  ud uuid := gen_random_uuid(); ue uuid := gen_random_uuid(); uk uuid := gen_random_uuid();
  a uuid; b uuid; c uuid; d uuid; e uuid; k uuid;
  ca text; cb text; cc text; cd text; ce text; ck text;
  s text := substr(replace(gen_random_uuid()::text, '-', ''), 1, 8);
  this_year int := extract(year from now())::int;
  g uuid; invite text; room uuid; other uuid; room_code text; old_code text;
  g1 uuid; g2 uuid; g3 uuid; g4 uuid; mature uuid; hidden uuid; wanted uuid; deleted uuid; foreign_game uuid;
  custom uuid := gen_random_uuid();
  pa uuid; pb uuid; pc uuid; proposal uuid; version int;
  n int; t text; j jsonb; r jsonb; failed boolean; stmt text; message text;
  sample record;
begin
  insert into auth.users (id, email, raw_user_meta_data)
  select x.id, x.letter || '_' || s || '@rls.test', jsonb_build_object('username', x.letter || '_' || s)
  from (values (ua, 'a'), (ub, 'b'), (uc, 'c'), (ud, 'd'), (ue, 'e'), (uk, 'k')) x (id, letter);
  select id into a from public.profiles where auth_user_id = ua;
  select id into b from public.profiles where auth_user_id = ub;
  select id into c from public.profiles where auth_user_id = uc;
  select id into d from public.profiles where auth_user_id = ud;
  select id into e from public.profiles where auth_user_id = ue;
  select id into k from public.profiles where auth_user_id = uk;
  ca := json_build_object('sub', ua, 'role', 'authenticated');
  cb := json_build_object('sub', ub, 'role', 'authenticated');
  cc := json_build_object('sub', uc, 'role', 'authenticated');
  cd := json_build_object('sub', ud, 'role', 'authenticated');
  ce := json_build_object('sub', ue, 'role', 'authenticated');
  ck := json_build_object('sub', uk, 'role', 'authenticated');

  -- Realtime creates its daily partitions when a client connects. Until then send() only warns.
  assert (select relkind = 'r' from pg_class where oid = 'realtime.messages'::regclass) or exists (
    select 1 from pg_inherits i join pg_class c on c.oid = i.inhrelid
    where i.inhparent = 'realtime.messages'::regclass
      and c.relname = 'messages_' || to_char(now() at time zone 'utc', 'YYYY_MM_DD')
  ), 'no partition for today: connect any client to Realtime and run this again';

  -- Structure ---------------------------------------------------------------
  select count(*) into n from pg_proc p
  where p.pronamespace = 'public'::regnamespace and p.proname like '%tinder%';
  assert n = 17, 'every public Tinder function is covered below: ' || n;
  for sample in
    select p.oid, p.oid::regprocedure::text as signature, p.prosecdef, p.proconfig, p.proacl
    from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.proname like '%tinder%'
  loop
    assert has_function_privilege('authenticated', sample.oid, 'execute')
      and not has_function_privilege('anon', sample.oid, 'execute')
      and sample.prosecdef and sample.proconfig::text like '%search_path=public%'
      and not exists (select 1 from aclexplode(sample.proacl) x where x.grantee = 0),
      'definer, pinned, closed to anon and PUBLIC: ' || sample.signature;
  end loop;
  assert not exists (
    select 1 from pg_proc p where p.pronamespace = 'private'::regnamespace and (
      has_function_privilege('authenticated', p.oid, 'execute')
      or has_function_privilege('anon', p.oid, 'execute')
      or p.proconfig::text not like '%search_path=public%' or p.proconfig is null)
  ), 'private functions are closed and pinned';
  assert (select prosrc like '%for update%' from pg_proc where proname = 'lock_tinder_room'),
    'changes to a room run one after another';
  foreach t in array array[
    'tinder_rooms', 'tinder_room_participants', 'tinder_filter_proposals', 'tinder_proposal_votes',
    'tinder_votes'
  ] loop
    assert (select relrowsecurity from pg_class where oid = ('public.' || t)::regclass), 'RLS on ' || t;
    assert not has_any_column_privilege('anon', 'public.' || t, 'select, insert, update'),
      'nothing for anon on ' || t;
    assert not has_table_privilege('authenticated', 'public.' || t, 'delete')
      and not has_any_column_privilege('authenticated', 'public.' || t, 'insert, update'),
      'read only: ' || t;
  end loop;
  assert not has_column_privilege('authenticated', 'public.tinder_rooms', 'selected_library_profile_ids', 'select')
    and not has_column_privilege('authenticated', 'public.tinder_rooms', 'selected_library_group_ids', 'select')
    and not has_column_privilege('authenticated', 'public.tinder_room_participants', 'age_tier', 'select')
    and not has_column_privilege('authenticated', 'public.tinder_room_participants', 'experience_level', 'select'),
    'whose games and which ages stay out of the tables';

  -- anon ---------------------------------------------------------------------
  perform set_config('request.jwt.claims', '{"role":"anon"}', true), set_config('role', 'anon', true);
  foreach stmt in array array[
    'select id from public.tinder_rooms', 'select vote from public.tinder_votes',
    'select public.join_tinder_room(''AAAAAAAAAA'')', 'select public.get_tinder_room(gen_random_uuid())',
    'select public.cast_tinder_vote(gen_random_uuid(), gen_random_uuid(), ''yes'')',
    'select public.create_tinder_room(''live'', ''{}'', ''{}'')', 'select * from public.my_tinder_room_ids()'
  ] loop
    failed := false;
    begin execute stmt; exception when insufficient_privilege then failed := true; end;
    assert failed, 'anon denied: ' || stmt;
  end loop;

  -- A and B are friends; A, B and D share a group; A has blocked E. C and K know nobody. K is 10.
  perform set_config('role', 'authenticated', true), set_config('request.jwt.claims', ca, true);
  perform public.request_friendship(b);
  perform public.block_profile(e);
  select x.id, x.invite_code into g, invite from public.create_group('Casa ' || s) x;
  g1 := public.upsert_canonical_game(jsonb_build_object('kind', 'board', 'title', 'Uno ' || s,
    'external_ids', jsonb_build_object('bgg_id', (100000000 + floor(random() * 899999999))::bigint::text)));
  g2 := public.upsert_canonical_game(jsonb_build_object('kind', 'board', 'title', 'Dos ' || s,
    'external_ids', jsonb_build_object('bgg_id', (100000000 + floor(random() * 899999999))::bigint::text)));
  g3 := public.upsert_canonical_game(jsonb_build_object('kind', 'board', 'title', 'Tres ' || s,
    'external_ids', jsonb_build_object('bgg_id', (100000000 + floor(random() * 899999999))::bigint::text)));
  g4 := public.upsert_canonical_game(jsonb_build_object('kind', 'board', 'title', 'Cuatro ' || s,
    'external_ids', jsonb_build_object('bgg_id', (100000000 + floor(random() * 899999999))::bigint::text)));
  mature := public.upsert_canonical_game(jsonb_build_object('kind', 'board', 'title', 'Adultos ' || s, 'min_age', 18,
    'external_ids', jsonb_build_object('bgg_id', (100000000 + floor(random() * 899999999))::bigint::text)));
  hidden := public.upsert_canonical_game(jsonb_build_object('kind', 'board', 'title', 'Privado ' || s,
    'external_ids', jsonb_build_object('bgg_id', (100000000 + floor(random() * 899999999))::bigint::text)));
  wanted := public.upsert_canonical_game(jsonb_build_object('kind', 'board', 'title', 'Deseado ' || s,
    'external_ids', jsonb_build_object('bgg_id', (100000000 + floor(random() * 899999999))::bigint::text)));
  deleted := public.upsert_canonical_game(jsonb_build_object('kind', 'board', 'title', 'Borrado ' || s,
    'external_ids', jsonb_build_object('bgg_id', (100000000 + floor(random() * 899999999))::bigint::text)));
  foreign_game := public.upsert_canonical_game(jsonb_build_object('kind', 'board', 'title', 'Ajeno ' || s,
    'external_ids', jsonb_build_object('bgg_id', (100000000 + floor(random() * 899999999))::bigint::text)));
  select jsonb_agg(jsonb_build_object('id', gen_random_uuid(), 'owner_user_id', a, 'game_id', x.game,
    'platform_id', 'physical_board', 'status', x.status, 'visibility', x.visibility, 'deleted_at', x.deleted))
  into j from (values (g1, 'owned_physical', 'friends', null), (g2, 'owned_physical', 'group', null),
    (mature, 'owned_physical', 'friends', null), (hidden, 'owned_physical', 'private', null),
    (wanted, 'wishlist', 'friends', null), (deleted, 'owned_physical', 'friends', now())
  ) x (game, status, visibility, deleted);
  perform public.push_library_changes('[]', j);
  perform set_config('request.jwt.claims', cb, true);
  perform public.request_friendship(a);
  perform public.join_group_by_code(invite);
  select jsonb_agg(jsonb_build_object('id', gen_random_uuid(), 'owner_user_id', b, 'game_id', x.game,
    'platform_id', 'physical_board', 'status', 'owned_physical', 'visibility', x.visibility))
  into j from (values (g3, 'friends'), (g4, 'group'), (hidden, 'private'), (custom, 'friends')) x (game, visibility);
  select public.push_library_changes(jsonb_build_array(jsonb_build_object(
    'id', custom, 'kind', 'party', 'title', 'Casero ' || s, 'standalone_playable', true)), j) into j;
  assert (select bool_and(x ->> 'status' = 'ok') from jsonb_array_elements(j) x), 'libraries saved: ' || j::text;
  perform set_config('request.jwt.claims', cd, true);
  perform public.join_group_by_code(invite);
  perform set_config('request.jwt.claims', ck, true);
  update public.profiles set birth_year = this_year - 10 where id = k;
  perform set_config('request.jwt.claims', ca, true);
  update public.profiles set birth_year = this_year - 30 where id = a;

  -- Creating a room ----------------------------------------------------------
  perform set_config('request.jwt.claims', ca, true);
  for sample in select * from (values
    (format('select public.create_tinder_room(''live'', array[%L]::uuid[], ''{}'')', c), 'library_not_available'),
    (format('select public.create_tinder_room(''live'', array[%L]::uuid[], ''{}'')', e), 'library_not_available'),
    (format('select public.create_tinder_room(''live'', array[%L]::uuid[], array[gen_random_uuid()])', a), 'library_not_available'),
    ('select public.create_tinder_room(''live'', ''{}'', ''{}'')', 'no_libraries'),
    ('select public.create_tinder_room(''live'', null, null)', 'no_libraries'),
    (format('select public.create_tinder_room(''pass_and_play'', array[%L]::uuid[], ''{}'')', a), 'invalid_room'),
    (format('select public.create_tinder_room(''async'', array[%L]::uuid[], ''{}'', closes_at => now() - interval ''1 day'')', a), 'invalid_room'),
    (format('select public.create_tinder_room(''live'', array[%L]::uuid[], ''{}'', target_group_id => gen_random_uuid())', a), 'group_not_found'),
    (format('select public.create_tinder_room(''live'', array[%L]::uuid[], ''{}'', ''{"other": 1}'')', a), 'invalid_filters'),
    (format('select public.create_tinder_room(''live'', array[%L]::uuid[], ''{}'', ''[]'')', a), 'invalid_filters'),
    (format('select public.create_tinder_room(''live'', array[%L]::uuid[], ''{}'', threshold_pct => 50)', a), '%tinder_rooms_match_threshold_pct_check%'),
    (format('select public.create_tinder_room(''live'', array[%L]::uuid[], ''{}'', vetoes => 3)', a), '%tinder_rooms_vetoes_per_player_check%'),
    (format('select public.create_tinder_room(''live'', array[%L]::uuid[], ''{}'', guests => ''[{"name": " "}]'')', a), '%guest_name_check%')
  ) v (statement, expected) loop
    message := null;
    begin execute sample.statement; exception when others then message := sqlerrm; end;
    assert message like sample.expected, sample.statement || ' gave ' || coalesce(message, 'no error');
  end loop;
  -- One by one: a wrong type must never pass because another field is right.
  foreach t in array array[
    '{"maxDurationMin": "60"}', '{"maxDurationMin": -5}', '{"maxDurationMin": 1.5}', '{"maxSetupMin": 10001}',
    '{"experienceLevel": 6}', '{"missingCopyPenalty": 101}', '{"requireKnowsRules": null}',
    '{"onlyCompleteCopies": "true"}', '{"parentalFilter": "false"}', '{"tableSpace": "huge"}',
    '{"tableSpace": ["small"]}', '{"noiseLevel": 3}', '{"motivations": "risas_caos"}',
    '{"motivations": ["nada"]}', '{"kinds": [["board"]]}', '{"playerCount": 3}', 'null'
  ] loop
    message := null;
    begin perform public.create_tinder_room('live', array[a], '{}', t::jsonb);
    exception when others then message := sqlerrm; end;
    assert message = 'invalid_filters', t || ' gave ' || coalesce(message, 'no error');
  end loop;

  room := public.create_tinder_room('live', array[a, b, a], array[g],
    '{"maxDurationMin": null, "maxSetupMin": 10, "motivations": ["risas_caos"], "kinds": ["board"], "tableSpace": null,
      "noiseLevel": "loud", "maxTextDependency": "low", "experienceLevel": 3, "missingCopyPenalty": 10,
      "requireKnowsRules": false, "parentalFilter": null}', 100, 1, null,
    '[{"name": "Abuela", "age_tier": "adult_18_plus", "experience_level": 1}]');
  j := public.get_tinder_room(room);
  room_code := j -> 'room' ->> 'code';
  assert room_code ~ '^[A-HJ-NP-Z2-9]{10}$' and (j ->> 'is_host')::boolean
    and j -> 'room' ->> 'status' = 'configuring' and jsonb_array_length(j -> 'participants') = 2
    and (j ->> 'vetoes_left')::int = 1 and j -> 'libraries' -> 'profile_ids' @> to_jsonb(b),
    'the host sees the room as it was set up: ' || j::text;

  -- Strangers and blocked people ----------------------------------------------
  foreach t in array array[cb, cc, cd, ce, ck] loop
    perform set_config('request.jwt.claims', t, true);
    assert not exists (select 1 from public.tinder_rooms)
      and not exists (select 1 from public.tinder_room_participants)
      and not exists (select 1 from public.my_tinder_room_ids()), 'nobody lists rooms of others';
    foreach stmt in array array[
      'select public.get_tinder_room(%L)', 'select public.get_tinder_room_pool(%L)',
      'select public.get_tinder_room_progress(%L)', 'select public.start_tinder_room(%L)',
      'select public.cast_tinder_vote(%L, gen_random_uuid(), ''yes'')',
      'select public.propose_tinder_filter_change(%L, ''{"maxDurationMin": 60}'')',
      'select public.publish_tinder_deck(%L, 1, ''{}'')', 'select public.close_tinder_voting(%L)',
      'select public.relax_tinder_filters(%L, ''{}'')',
      'select public.resolve_tinder_tiebreak(%L, gen_random_uuid())'
    ] loop
      message := null;
      begin execute format(stmt, room); exception when others then message := sqlerrm; end;
      assert message = 'room_not_found', stmt || ' gave ' || coalesce(message, 'no error');
    end loop;
  end loop;
  perform set_config('request.jwt.claims', ce, true);
  message := null;
  begin perform public.join_tinder_room(room_code); exception when others then message := sqlerrm; end;
  assert message = 'room_not_available', 'blocked by the host';
  message := null;
  begin perform public.join_tinder_room('ZZZZZZZZZZ'); exception when others then message := sqlerrm; end;
  assert message = 'room_not_available', 'a wrong code gives the same answer';

  -- Lobby --------------------------------------------------------------------
  perform set_config('request.jwt.claims', ca, true);
  message := null;
  begin perform public.start_tinder_room(room); exception when others then message := sqlerrm; end;
  assert message = 'not_enough_players', 'guests do not vote';
  perform set_config('request.jwt.claims', cb, true);
  assert public.join_tinder_room(' ' || lower(room_code) || ' ') = room
    and public.join_tinder_room(room_code) = room, 'joining twice changes nothing';
  select count(*) into n from public.tinder_room_participants;
  assert n = 3, 'host, guest and B';
  j := public.get_tinder_room(room);
  assert j -> 'libraries' = 'null'::jsonb and not (j -> 'room') ? 'selected_library_profile_ids'
    and not (j ->> 'is_host')::boolean, 'only the host sees which libraries were chosen';
  foreach stmt in array array[
    'select public.start_tinder_room(%L)', 'select public.close_tinder_voting(%L)',
    'select public.update_tinder_room(%L, ''{}'', ''{}'', ''{}'', 100, 1)',
    'select public.relax_tinder_filters(%L, ''{}'')',
    'select public.resolve_tinder_tiebreak(%L, gen_random_uuid())'
  ] loop
    message := null;
    begin execute format(stmt, room); exception when others then message := sqlerrm; end;
    assert message = 'host_only', stmt || ' gave ' || coalesce(message, 'no error');
  end loop;
  foreach stmt in array array[
    'insert into public.tinder_votes (room_id, game_id, participant_id, vote) values (%L, gen_random_uuid(), gen_random_uuid(), ''yes'')',
    'update public.tinder_rooms set status = ''finished'' where id = %L',
    'update public.tinder_rooms set matched_game_id = null where id = %L',
    'delete from public.tinder_room_participants where room_id = %L',
    'select selected_library_profile_ids from public.tinder_rooms where id = %L',
    'select age_tier from public.tinder_room_participants where room_id = %L'
  ] loop
    failed := false;
    begin execute format(stmt, room); exception when insufficient_privilege then failed := true; end;
    assert failed, 'denied: ' || stmt;
  end loop;
  -- C comes in with the code. Being in a room together does not open libraries or profiles.
  perform set_config('request.jwt.claims', cc, true);
  perform public.join_tinder_room(room_code);
  j := public.get_tinder_room(room);
  assert (select bool_and(x ->> 'age_tier' = 'unknown' and x -> 'experience_level' = 'null'::jsonb)
    from jsonb_array_elements(j -> 'participants') x where x ->> 'profile_id' in (a::text, b::text)),
    'age and experience of strangers are masked: ' || (j ->> 'participants');

  -- Pool ---------------------------------------------------------------------
  j := public.get_tinder_room_pool(room);
  assert (select array_agg(distinct (x ->> 'game_id')::uuid order by (x ->> 'game_id')::uuid) from jsonb_array_elements(j -> 'copies') x)
    = (select array_agg(x order by x) from unnest(array[g1, g2, g3, g4, mature]) x),
    'nothing private, wanted, nor custom that C cannot see: ' || (j ->> 'copies');
  assert jsonb_array_length(j -> 'copies') = 5, 'a library chosen twice counts once';
  assert (select bool_and(x -> 'owner_user_id' = 'null'::jsonb) from jsonb_array_elements(j -> 'copies') x)
    and j::text not like '%' || b || '%' and j::text not like '%Casero%' and j::text not like '%Privado%',
    'C does not learn whose games they are';
  perform set_config('request.jwt.claims', ca, true);
  j := public.get_tinder_room_pool(room);
  assert (select count(*) from jsonb_array_elements(j -> 'copies') x where x ->> 'owner_user_id' = b::text) = 2,
    'the host already sees that library';
  -- Without C, the custom game of B is for everyone here. Taking someone out changes the code.
  select id into pc from public.tinder_room_participants where profile_id = c;
  perform public.remove_tinder_participant(pc);
  old_code := room_code;
  select code into room_code from public.tinder_rooms where id = room;
  assert room_code <> old_code, 'who was taken out cannot come back with the old code';
  j := public.get_tinder_room_pool(room);
  assert j::text like '%Casero%', 'a custom game that every player may see';
  -- Someone in the room blocks the owner of a library: those games leave.
  perform set_config('request.jwt.claims', cc, true);
  perform public.block_profile(b);
  perform public.join_tinder_room(room_code);
  perform set_config('request.jwt.claims', ca, true);
  j := public.get_tinder_room_pool(room);
  assert (select array_agg(distinct x ->> 'game_id') from jsonb_array_elements(j -> 'copies') x)
    <@ array[g1::text, g2::text, mature::text], 'nothing from someone blocked by a player';
  j := public.get_tinder_room(room);
  perform set_config('request.jwt.claims', cb, true);
  r := public.get_tinder_room(room);
  assert (select x ->> 'name' from jsonb_array_elements(r -> 'participants') x where x ->> 'profile_id' = c::text)
    = 'c_' || s, 'a blocked player is only a username';
  perform set_config('request.jwt.claims', cc, true);
  select id into pc from public.tinder_room_participants where profile_id = c;
  message := null;
  select id into pa from public.tinder_room_participants where profile_id = a;
  begin perform public.remove_tinder_participant(pa); exception when others then message := sqlerrm; end;
  assert message = 'host_only', 'nobody takes the host out';
  perform public.remove_tinder_participant(pc);
  delete from public.friendships where requester_id = c;
  assert not exists (select 1 from public.tinder_rooms), 'leaving closes the room for me';

  -- Deck ---------------------------------------------------------------------
  perform set_config('request.jwt.claims', ca, true);
  perform public.update_tinder_room(room, array[a, b], array[g], '{"requireKnowsRules": true}', 100, 1, '[]');
  assert (select count(*) from public.tinder_room_participants) = 2, 'guests are replaced';
  perform public.start_tinder_room(room);
  message := null;
  begin perform public.update_tinder_room(room, array[a], '{}', '{}', 100, 1); exception when others then message := sqlerrm; end;
  assert message = 'room_already_started', 'settings are fixed once the voting starts';
  select deck_version into version from public.tinder_rooms;
  perform set_config('request.jwt.claims', cb, true);
  message := null;
  begin perform public.cast_tinder_vote(room, g1, 'yes'); exception when others then message := sqlerrm; end;
  assert message = 'deck_outdated', 'no votes before the deck';
  message := null;
  begin perform public.publish_tinder_deck(room, version + 1, array[g1]); exception when others then message := sqlerrm; end;
  assert message = 'deck_outdated', 'a deck for another version';
  perform public.publish_tinder_deck(room, version, array[g2, g1, foreign_game, hidden, wanted, g2, g3, g4, gen_random_uuid(), null]);
  assert (select deck_ready and deck_game_ids = array[g2, g1, g3, g4] from public.tinder_rooms),
    'only games of the chosen libraries, in the given order';
  perform public.publish_tinder_deck(room, version, array[g1]);
  assert (select cardinality(deck_game_ids) = 4 from public.tinder_rooms), 'the first deck stays';

  -- Secret ballot and vetoes ---------------------------------------------------
  message := null;
  begin perform public.cast_tinder_vote(room, foreign_game, 'yes'); exception when others then message := sqlerrm; end;
  assert message = 'card_not_in_deck', 'a card from outside';
  message := null;
  begin perform public.cast_tinder_vote(room, null, 'yes'); exception when others then message := sqlerrm; end;
  assert message = 'card_not_in_deck', 'no card';
  j := public.cast_tinder_vote(room, g1, 'no');
  assert j = '{"status": "swiping", "matched_game_id": null, "vetoes_left": 1}', 'first vote: ' || j::text;
  perform public.cast_tinder_vote(room, g1, 'yes');
  assert (select count(*) = 1 and min(vote) = 'yes' from public.tinder_votes), 'changing my mind keeps one vote';
  j := public.cast_tinder_vote(room, g2, 'veto');
  assert (j ->> 'vetoes_left')::int = 0, 'the veto is spent';
  message := null;
  begin perform public.cast_tinder_vote(room, g3, 'veto'); exception when others then message := sqlerrm; end;
  assert message = 'no_vetoes_left', 'one veto each';
  message := null;
  begin perform public.cast_tinder_vote(room, g2, 'no'); exception when others then message := sqlerrm; end;
  assert message = 'card_vetoed', 'a veto cannot be taken back to get another';

  perform set_config('request.jwt.claims', ca, true);
  assert not exists (select 1 from public.tinder_votes), 'A cannot read the votes of B';
  j := public.get_tinder_room_progress(room);
  assert (j ->> 'total_participants')::int = 2 and j::text not like '%"yes_count": 1%' and (
    select bool_and((x ->> 'voted_count')::int = 1 and (x ->> 'vetoed')::boolean = (x ->> 'game_id' = g2::text)
      and x -> 'yes_count' = 'null'::jsonb and x -> 'superlike_count' = 'null'::jsonb)
    from jsonb_array_elements(j -> 'games') x), 'progress tells how many, not what: ' || j::text;
  message := null;
  begin perform public.cast_tinder_vote(room, g2, 'superlike'); exception when others then message := sqlerrm; end;
  assert message = 'card_vetoed', 'a vetoed card is out for everyone';

  -- Democratic filters ---------------------------------------------------------
  for sample in select * from (values ('{}', 'invalid_filters'), ('{"x": 1}', 'invalid_filters')) v (patch, expected) loop
    message := null;
    begin perform public.propose_tinder_filter_change(room, sample.patch::jsonb); exception when others then message := sqlerrm; end;
    assert message = sample.expected, 'patch ' || sample.patch;
  end loop;
  proposal := public.propose_tinder_filter_change(room, '{"maxDurationMin": 60}', '  Una hora  ');
  j := public.get_tinder_room(room);
  assert j -> 'proposals' -> 0 @> '{"status": "open", "approve_count": 1, "reject_count": 0, "my_vote": true, "summary": "Una hora"}'
    and (select not active_filters ? 'maxDurationMin' from public.tinder_rooms), 'half is not a majority';
  perform set_config('request.jwt.claims', cc, true);
  message := null;
  begin perform public.vote_tinder_filter_proposal(proposal, true); exception when others then message := sqlerrm; end;
  assert message = 'room_not_found' and not exists (select 1 from public.tinder_filter_proposals),
    'strangers do not vote proposals';
  perform set_config('request.jwt.claims', cb, true);
  assert not exists (select 1 from public.tinder_proposal_votes), 'nor do I read how others voted them';
  assert public.vote_tinder_filter_proposal(proposal, true) = 'accepted', 'two of two';
  assert (select active_filters = '{"requireKnowsRules": true, "maxDurationMin": 60}' and not deck_ready
    and deck_version = version + 1 and status = 'swiping' from public.tinder_rooms), 'filters and version change together';
  message := null;
  begin perform public.vote_tinder_filter_proposal(proposal, false); exception when others then message := sqlerrm; end;
  assert message = 'proposal_closed', 'a resolved proposal';
  message := null;
  begin perform public.cast_tinder_vote(room, g1, 'yes'); exception when others then message := sqlerrm; end;
  assert message = 'deck_outdated', 'the old deck takes no votes';
  perform public.publish_tinder_deck(room, version + 1, array[g2, g1, g3]);
  assert (select deck_game_ids = array[g1, g3] from public.tinder_rooms), 'a vetoed card never comes back';
  assert (select count(*) from public.tinder_votes where deck_version = version + 1 and game_id = g1) = 1,
    'my vote comes along';
  message := null;
  begin perform public.cast_tinder_vote(room, g3, 'veto'); exception when others then message := sqlerrm; end;
  assert message = 'no_vetoes_left', 'a new deck does not give vetoes back';
  -- Half against is enough to make it impossible.
  proposal := public.propose_tinder_filter_change(room, '{"maxDurationMin": 30}');
  perform set_config('request.jwt.claims', ca, true);
  assert public.vote_tinder_filter_proposal(proposal, false) = 'rejected'
    and (select active_filters ->> 'maxDurationMin' = '60' from public.tinder_rooms), 'rejected changes nothing';

  -- Tiebreak -------------------------------------------------------------------
  perform public.cast_tinder_vote(room, g1, 'no');
  perform public.cast_tinder_vote(room, g3, 'superlike');
  assert (select status = 'swiping' from public.tinder_rooms), 'B still has a card';
  perform set_config('request.jwt.claims', cb, true);
  j := public.cast_tinder_vote(room, g3, 'no');
  assert j ->> 'status' = 'tiebreak', 'no cards left and no match: ' || j::text;
  assert (select count(*) from public.tinder_votes) = 3, 'votes stay secret in the tiebreak';
  j := public.get_tinder_room_progress(room);
  assert exists (select 1 from jsonb_array_elements(j -> 'games') x
    where x ->> 'game_id' = g3::text and (x ->> 'superlike_count')::int = 1 and (x ->> 'yes_count')::int = 0),
    'the totals open when the voting ends';
  message := null;
  begin perform public.cast_tinder_vote(room, g3, 'yes'); exception when others then message := sqlerrm; end;
  assert message = 'voting_closed', 'too late';
  perform set_config('request.jwt.claims', ca, true);
  foreach t in array array['{"parentalFilter": false}', '{"parentalFilter": true}'] loop
    message := null;
    begin perform public.relax_tinder_filters(room, t::jsonb); exception when others then message := sqlerrm; end;
    assert message = 'parental_locked', 'relaxing never touches the parental filter';
  end loop;
  perform public.relax_tinder_filters(room, '{"requireKnowsRules": false}');
  perform public.publish_tinder_deck(room, version + 2, array[g1, g3, g4]);
  assert (select status = 'swiping' and deck_game_ids = array[g1, g3, g4] from public.tinder_rooms),
    'relaxing opens the voting again';
  perform public.close_tinder_voting(room);
  message := null;
  begin perform public.resolve_tinder_tiebreak(room, g2); exception when others then message := sqlerrm; end;
  assert message = 'card_not_in_deck', 'a vetoed game does not win';
  perform public.resolve_tinder_tiebreak(room, g3);
  assert (select status = 'finished' and matched_game_id = g3 from public.tinder_rooms), 'the tiebreak has a winner';
  assert (select count(*) from public.tinder_votes where participant_id <> pa) = 3, 'finished: the votes open';
  j := public.get_tinder_room(room);
  assert j -> 'matched_game' ->> 'id' = g3::text, 'with the game to show';
  message := null;
  begin perform public.propose_tinder_filter_change(room, '{"maxDurationMin": 30}'); exception when others then message := sqlerrm; end;
  assert message = 'voting_closed', 'nothing changes in a finished room';

  -- Match by threshold -----------------------------------------------------------
  -- Four voters: 75 % needs three.
  other := public.create_tinder_room('async', array[a], '{}', '{}', 75, 1);
  select code into room_code from public.tinder_rooms where id = other;
  foreach t in array array[cb, cc, cd] loop
    perform set_config('request.jwt.claims', t, true);
    perform public.join_tinder_room(room_code);
  end loop;
  perform set_config('request.jwt.claims', ca, true);
  perform public.start_tinder_room(other);
  select deck_version into version from public.tinder_rooms where id = other;
  perform public.publish_tinder_deck(other, version, array[g1, g2]);
  perform public.cast_tinder_vote(other, g1, 'yes');
  perform public.cast_tinder_vote(other, g2, 'yes');
  perform set_config('request.jwt.claims', cb, true);
  perform public.cast_tinder_vote(other, g1, 'veto');
  perform public.cast_tinder_vote(other, g2, 'yes');
  -- Three of five are not a majority of 75 %. K is a minor, so the deck changes too.
  perform set_config('request.jwt.claims', ck, true);
  perform public.join_tinder_room(room_code);
  assert (select not deck_ready and deck_version = version + 1 from public.tinder_rooms where id = other),
    'someone new means a new deck';
  perform public.publish_tinder_deck(other, version + 1, array[mature, g1, g2]);
  assert (select deck_game_ids = array[g2] from public.tinder_rooms where id = other),
    'no game for adults with a minor in the room';
  perform set_config('request.jwt.claims', cc, true);
  j := public.cast_tinder_vote(other, g2, 'superlike');
  assert j ->> 'status' = 'swiping', 'three of five is 60 %';
  message := null;
  begin perform public.propose_tinder_filter_change(other, '{"parentalFilter": false}'); exception when others then message := sqlerrm; end;
  assert message = 'parental_locked', 'a guest cannot propose turning the parental filter off';
  message := null;
  begin perform public.propose_tinder_filter_change(other, '{"parentalFilter": null, "maxDurationMin": 60}'); exception when others then message := sqlerrm; end;
  assert message = 'parental_locked', 'nor leave it to chance';
  perform set_config('request.jwt.claims', ca, true);
  proposal := public.propose_tinder_filter_change(other, '{"parentalFilter": false}');
  assert (select status = 'open' from public.tinder_filter_proposals where id = proposal), 'an adult host may ask';
  -- K leaves: three of four are 75 %, and the vote that was missing is not needed.
  perform set_config('request.jwt.claims', ck, true);
  select x.id into pb from public.tinder_room_participants x where x.profile_id = k;
  perform public.remove_tinder_participant(pb);
  perform set_config('request.jwt.claims', cd, true);
  perform public.publish_tinder_deck(other, version + 2, array[g1, g2]);
  assert (select status = 'finished' and matched_game_id = g2 from public.tinder_rooms where id = other),
    'three of four make a match, and a vetoed game never does';
  assert (select status = 'expired' from public.tinder_filter_proposals where id = proposal),
    'open proposals end with the room';

  -- 100 % with one veto cannot match. A minor who comes in turns the filter back on.
  perform set_config('request.jwt.claims', ca, true);
  other := public.create_tinder_room('live', array[a], '{}', '{"parentalFilter": false}', 100, 2);
  select code into room_code from public.tinder_rooms where id = other;
  proposal := public.propose_tinder_filter_change(other, '{"maxDurationMin": 90}');
  assert (select status = 'accepted' from public.tinder_filter_proposals where id = proposal), 'alone, I decide';
  perform set_config('request.jwt.claims', cb, true);
  perform public.join_tinder_room(room_code);
  perform set_config('request.jwt.claims', ck, true);
  perform public.join_tinder_room(room_code);
  assert (select not active_filters ? 'parentalFilter' from public.tinder_rooms where id = other),
    'turning it off was about other people';
  assert (public.get_tinder_room(other) ->> 'has_minor')::boolean, 'the room knows, without saying who';
  perform set_config('request.jwt.claims', ca, true);
  perform public.start_tinder_room(other);
  select deck_version into version from public.tinder_rooms where id = other;
  perform public.publish_tinder_deck(other, version, array[g1, g2, mature]);
  perform public.cast_tinder_vote(other, g1, 'yes');
  perform public.cast_tinder_vote(other, g2, 'superlike');
  perform set_config('request.jwt.claims', cb, true);
  perform public.cast_tinder_vote(other, g1, 'yes');
  perform public.cast_tinder_vote(other, g2, 'yes');
  perform set_config('request.jwt.claims', ck, true);
  perform public.cast_tinder_vote(other, g1, 'veto');
  assert (select status = 'swiping' from public.tinder_rooms where id = other), 'a veto stops the match';
  j := public.cast_tinder_vote(other, g2, 'yes');
  assert j ->> 'status' = 'finished' and j ->> 'matched_game_id' = g2::text, 'everyone wants the other: ' || j::text;

  -- A minor who hosts cannot turn the filter off, not even alone.
  message := null;
  begin perform public.create_tinder_room('live', array[k], '{}', '{"parentalFilter": false}'); exception when others then message := sqlerrm; end;
  assert message = 'parental_locked', 'a minor cannot give that permission';

  -- Group rooms ------------------------------------------------------------------
  perform set_config('request.jwt.claims', ca, true);
  other := public.create_tinder_room('live', array[a, b], array[g], target_group_id => g);
  select code into room_code from public.tinder_rooms where id = other;
  perform set_config('request.jwt.claims', cc, true);
  message := null;
  begin perform public.join_tinder_room(room_code); exception when others then message := sqlerrm; end;
  assert message = 'room_not_available', 'only members enter the room of a group';
  perform set_config('request.jwt.claims', cd, true);
  perform public.join_tinder_room(room_code);
  perform set_config('request.jwt.claims', ca, true);
  delete from public.group_members where group_id = g and profile_id = d;
  assert (select count(*) from public.tinder_room_participants where room_id = other) = 1, 'expelled means out of the room';
  perform set_config('request.jwt.claims', cd, true);
  assert not exists (select 1 from public.tinder_rooms where id = other), 'and it cannot be read';
  message := null;
  begin perform public.join_tinder_room(room_code); exception when others then message := sqlerrm; end;
  assert message = 'room_not_available', 'nor entered again';

  -- A block closes the open rooms, and the finished ones stop being readable.
  perform set_config('request.jwt.claims', cb, true);
  perform public.join_tinder_room(room_code);
  assert exists (select 1 from public.tinder_rooms where id = room), 'B still reads the finished room';
  perform public.block_profile(a);
  assert not exists (select 1 from public.tinder_rooms), 'nothing of a host I blocked';
  perform set_config('request.jwt.claims', ca, true);
  assert (select count(*) from public.tinder_room_participants where room_id = other) = 1, 'the blocked player is out';
  assert (select count(*) from public.tinder_room_participants where room_id = room) = 2, 'history stays';

  -- Realtime ---------------------------------------------------------------------
  perform set_config('role', 'postgres', true);
  assert exists (select 1 from realtime.messages m where m.topic = 'tinder:' || room and m.event = 'progress')
    and exists (select 1 from realtime.messages m where m.topic = 'tinder:' || room and m.event = 'room')
    and not exists (select 1 from realtime.messages m where m.topic like 'tinder:%'
      and (not m.private or m.payload - 'id' <> '{}'::jsonb)),
    'the messages are private and say nothing';
  perform set_config('role', 'authenticated', true), set_config('realtime.topic', 'tinder:' || room, true);
  assert exists (select 1 from realtime.messages), 'players listen to their room';
  insert into realtime.messages (topic, extension, event) values ('tinder:' || room, 'presence', 'x');
  failed := false;
  begin insert into realtime.messages (topic, extension, event) values ('tinder:' || room, 'broadcast', 'progress');
  exception when insufficient_privilege then failed := true; end;
  assert failed, 'nobody fakes a message';
  perform set_config('request.jwt.claims', cc, true);
  assert not exists (select 1 from realtime.messages), 'strangers do not listen';
  failed := false;
  begin insert into realtime.messages (topic, extension, event) values ('tinder:' || room, 'presence', 'x');
  exception when insufficient_privilege then failed := true; end;
  assert failed, 'nor appear in it';

  -- Deadline ---------------------------------------------------------------------
  perform set_config('role', 'postgres', true);
  update public.tinder_rooms set expires_at = now() - interval '1 minute', status = 'swiping' where id = other;
  perform set_config('role', 'authenticated', true), set_config('request.jwt.claims', ca, true);
  assert public.get_tinder_room(other) -> 'room' ->> 'status' = 'tiebreak', 'the deadline ends the voting';
  message := null;
  begin perform public.cast_tinder_vote(other, g1, 'yes'); exception when others then message := sqlerrm; end;
  assert message = 'voting_closed', 'no votes after the deadline';
  perform public.relax_tinder_filters(other, '{"maxDurationMin": null}');
  assert (select status = 'swiping' and expires_at > now() from public.tinder_rooms where id = other),
    'opening it again gives more time';
  -- The host leaves.
  select x.id into pa from public.tinder_room_participants x where x.room_id = other and x.profile_id = a;
  perform public.remove_tinder_participant(pa);
  assert (select status = 'cancelled' from public.tinder_rooms where id = other), 'no host, no room';
  select count(*) into n from public.list_my_tinder_rooms() x
  where x.is_host and x.id in (room, other) and (x.matched_title = 'Tres ' || s or x.status = 'cancelled');
  assert n = 2, 'my rooms';

  -- Export and deletion ------------------------------------------------------------
  j := public.export_my_data();
  assert (j ->> 'schema_version')::int >= 3 and jsonb_array_length(j -> 'tinder_rooms') = 4
    and jsonb_array_length(j -> 'tinder_votes') = 6 and jsonb_array_length(j -> 'tinder_proposals') = 3
    and jsonb_array_length(j -> 'tinder_proposal_votes') = 4 and (j -> 'tinder_rooms')::text not like '%' || b || '%'
    and (j -> 'tinder_votes')::text like '%Tres %', 'the export has my part and only mine: '
    || jsonb_array_length(j -> 'tinder_rooms') || ' ' || jsonb_array_length(j -> 'tinder_votes') || ' '
    || jsonb_array_length(j -> 'tinder_proposals') || ' ' || jsonb_array_length(j -> 'tinder_proposal_votes');
  -- B hosts a room with A's library and A in it. When A goes, so does every trace.
  delete from public.friendships where requester_id = b;
  perform set_config('request.jwt.claims', cb, true);
  delete from public.friendships where requester_id = b;
  other := public.create_tinder_room('live', array[a, b], '{}');
  select code into room_code from public.tinder_rooms where id = other;
  perform set_config('request.jwt.claims', ca, true);
  perform public.join_tinder_room(room_code);
  perform public.delete_my_account();
  perform set_config('role', 'postgres', true);
  assert not exists (select 1 from public.tinder_rooms r where r.host_profile_id = a
      or a = any (r.selected_library_profile_ids) or g = any (r.selected_library_group_ids))
    and not exists (select 1 from public.tinder_room_participants p where p.profile_id = a)
    and not exists (select 1 from public.tinder_votes v where v.room_id = room)
    and not exists (select 1 from public.tinder_filter_proposals p where p.proposer_profile_id = a)
    and not exists (select 1 from public.tinder_proposal_votes v where v.voter_profile_id = a),
    'nothing is left of the account';
  assert (select r.status = 'configuring' and r.selected_library_profile_ids = array[b] from public.tinder_rooms r where r.id = other)
    and (select count(*) from public.tinder_room_participants p where p.room_id = other) = 1,
    'the room of B goes on without A';
end;
$$;

select 'RLS_VERIFY_OK' as result;

rollback;
