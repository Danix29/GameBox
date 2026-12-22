-- RLS verification for Phase 4: matches, Elo, loans, achievements and notifications. Runs with
-- simulated authenticated roles and always rolls back. Success prints RLS_VERIFY_OK.
begin;

do $$
declare
  ua uuid := gen_random_uuid(); ub uuid := gen_random_uuid(); uc uuid := gen_random_uuid();
  ud uuid := gen_random_uuid(); ue uuid := gen_random_uuid(); uf uuid := gen_random_uuid();
  a uuid; b uuid; c uuid; d uuid; e uuid; f uuid; ghost uuid;
  ca text; cb text; cc text; cd text; ce text; cf text;
  s text := substr(replace(gen_random_uuid()::text, '-', ''), 1, 8);
  g uuid; invite text; g1 uuid; g2 uuid; g3 uuid; heavy uuid; extra uuid;
  secret_game uuid := gen_random_uuid(); shared_game uuid := gen_random_uuid();
  room uuid; room_code text; proposal uuid; extra_user uuid;
  i1 uuid := gen_random_uuid(); i2 uuid := gen_random_uuid(); i3 uuid := gen_random_uuid();
  i4 uuid := gen_random_uuid(); i5 uuid := gen_random_uuid(); i6 uuid := gen_random_uuid();
  m1 uuid; m2 uuid; m3 uuid; m4 uuid; own uuid; loan uuid; other uuid; badge uuid;
  key1 uuid := gen_random_uuid(); code text; since timestamptz;
  n int; n2 int; t text; j jsonb; r jsonb; failed boolean; stmt text; message text;
  sample record; before_elo int; endpoint1 text := 'https://fcm.googleapis.com/fcm/send/' || s;
begin
  insert into auth.users (id, email, raw_user_meta_data)
  select x.id, x.letter || '_' || s || '@rls.test', jsonb_build_object('username', x.letter || '_' || s)
  from (values (ua, 'a'), (ub, 'b'), (uc, 'c'), (ud, 'd'), (ue, 'e'), (uf, 'f')) x (id, letter);
  select id into a from public.profiles where auth_user_id = ua;
  select id into b from public.profiles where auth_user_id = ub;
  select id into c from public.profiles where auth_user_id = uc;
  select id into d from public.profiles where auth_user_id = ud;
  select id into e from public.profiles where auth_user_id = ue;
  select id into f from public.profiles where auth_user_id = uf;
  ca := json_build_object('sub', ua, 'role', 'authenticated');
  cb := json_build_object('sub', ub, 'role', 'authenticated');
  cc := json_build_object('sub', uc, 'role', 'authenticated');
  cd := json_build_object('sub', ud, 'role', 'authenticated');
  ce := json_build_object('sub', ue, 'role', 'authenticated');
  cf := json_build_object('sub', uf, 'role', 'authenticated');

  -- Structure ---------------------------------------------------------------
  foreach t in array array[
    'play_sessions', 'session_participants', 'player_ratings', 'borrow_requests', 'achievements',
    'user_achievements', 'notification_inbox', 'push_subscriptions'
  ] loop
    assert (select relrowsecurity from pg_class where oid = ('public.' || t)::regclass), 'RLS on ' || t;
    assert not has_any_column_privilege('anon', 'public.' || t, 'select, insert, update')
      and not has_table_privilege('anon', 'public.' || t, 'delete'), 'nothing for anon on ' || t;
    assert not has_table_privilege('authenticated', 'public.' || t, 'delete')
      and not has_any_column_privilege('authenticated', 'public.' || t, 'insert, update'),
      'read only: ' || t;
  end loop;
  assert not has_column_privilege('authenticated', 'public.push_subscriptions', 'p256dh', 'select')
    and not has_column_privilege('authenticated', 'public.push_subscriptions', 'auth', 'select')
    and not has_column_privilege('authenticated', 'public.play_sessions', 'notes', 'select')
    and not has_column_privilege('authenticated', 'public.session_participants', 'rescued_backlog', 'select')
    and not has_column_privilege('authenticated', 'public.achievements', 'created_by_profile_id', 'select'),
    'keys, notes, backlogs and authors stay out of the tables';
  n := 0;
  for sample in
    select p.oid, p.oid::regprocedure::text as signature, p.proname, p.prosecdef, p.proconfig, p.proacl
    from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.proname in (
      'my_play_session_ids', 'mark_notifications_read', 'evaluate_my_achievements',
      'create_achievement', 'delete_achievement', 'log_play_session', 'update_play_session',
      'delete_play_session', 'rate_play_session', 'get_play_history', 'get_play_summaries',
      'request_borrow', 'transition_borrow_request', 'get_activity', 'save_push_subscription',
      'delete_push_subscription', 'claim_push_notifications', 'settle_push_notifications')
  loop
    n := n + 1;
    assert sample.prosecdef and sample.proconfig::text like '%search_path=public%'
      and not has_function_privilege('anon', sample.oid, 'execute')
      and not exists (select 1 from aclexplode(sample.proacl) x where x.grantee = 0),
      'definer, pinned, closed to anon and PUBLIC: ' || sample.signature;
    assert has_function_privilege('authenticated', sample.oid, 'execute')
      = (sample.proname not in ('claim_push_notifications', 'settle_push_notifications')),
      'open to people, except the two of the server: ' || sample.signature;
  end loop;
  assert n = 18, 'every new public function is here: ' || n;
  assert not exists (
    select 1 from pg_proc p where p.pronamespace = 'private'::regnamespace and (
      has_function_privilege('authenticated', p.oid, 'execute')
      or has_function_privilege('anon', p.oid, 'execute')
      or p.proconfig::text not like '%search_path=public%' or p.proconfig is null)
  ), 'private functions are closed and pinned';
  assert not exists (
    select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace
      and p.proname <> 'keepalive' and has_function_privilege('anon', p.oid, 'execute')
  ), 'anon runs keepalive and nothing else';
  select count(*), count(*) filter (where not private.is_achievement_rule(x.rule_json))
  into n, n2 from public.achievements x where x.is_builtin;
  assert n >= 24 and n2 = 0, 'built-in achievements: ' || n;

  -- anon ---------------------------------------------------------------------
  perform set_config('request.jwt.claims', '{"role":"anon"}', true), set_config('role', 'anon', true);
  foreach stmt in array array[
    'select id from public.play_sessions', 'select id from public.session_participants',
    'select elo from public.player_ratings', 'select id from public.borrow_requests',
    'select id from public.achievements', 'select unlocked_at from public.user_achievements',
    'select id from public.notification_inbox', 'select endpoint from public.push_subscriptions',
    'select public.log_play_session(''{}'')', 'select public.get_play_history()',
    'select public.get_activity()', 'select public.evaluate_my_achievements()',
    'select public.request_borrow(gen_random_uuid())', 'select public.claim_push_notifications()',
    'select public.settle_push_notifications(''{}'', ''{}'')'
  ] loop
    failed := false;
    begin execute stmt; exception when insufficient_privilege then failed := true; end;
    assert failed, 'anon denied: ' || stmt;
  end loop;

  -- A and B are friends; A, B and D share a group with a ghost; A has blocked E. C knows nobody.
  -- F is a friend of A outside the group.
  perform set_config('role', 'authenticated', true), set_config('request.jwt.claims', ca, true);
  perform public.request_friendship(b);
  perform public.request_friendship(f);
  perform public.block_profile(e);
  select x.id, x.invite_code into g, invite from public.create_group('Casa ' || s) x;
  ghost := public.create_ghost_profile('Abuela ' || s, g);
  foreach t in array array['Uno', 'Dos', 'Tres', 'Pesado'] loop
    other := public.upsert_canonical_game(jsonb_build_object('kind', case t when 'Tres' then 'video' else 'board' end,
      'title', t || ' ' || s, 'weight', case t when 'Pesado' then 4 else 2 end,
      'motivations', case t when 'Uno' then '["estrategia_cerebro"]'::jsonb else '["risas_caos"]'::jsonb end,
      'external_ids', jsonb_build_object('bgg_id', (100000000 + floor(random() * 899999999))::bigint::text)));
    case t when 'Uno' then g1 := other; when 'Dos' then g2 := other; when 'Tres' then g3 := other; else heavy := other; end case;
  end loop;
  extra := public.upsert_canonical_game(jsonb_build_object('kind', 'board', 'title', 'Ampliación ' || s,
    'parent_game_id', g1, 'standalone_playable', false,
    'external_ids', jsonb_build_object('bgg_id', (100000000 + floor(random() * 899999999))::bigint::text)));
  j := public.push_library_changes(
    jsonb_build_array(
      jsonb_build_object('id', secret_game, 'kind', 'party', 'title', 'Secreto ' || s, 'standalone_playable', true),
      jsonb_build_object('id', shared_game, 'kind', 'party', 'title', 'Casero ' || s, 'standalone_playable', true)),
    (select jsonb_agg(jsonb_build_object('id', x.id, 'owner_user_id', a, 'game_id', x.game,
      'platform_id', 'physical_board', 'status', x.status, 'visibility', x.visibility))
    from (values (i1, g1, 'owned_physical', 'friends'), (i2, g2, 'backlog', 'friends'),
      (i3, heavy, 'owned_physical', 'private'), (i4, g3, 'wishlist', 'friends'),
      (gen_random_uuid(), extra, 'owned_physical', 'friends'),
      (gen_random_uuid(), secret_game, 'owned_physical', 'private'),
      (gen_random_uuid(), shared_game, 'owned_physical', 'friends')) x (id, game, status, visibility)));
  assert (select bool_and(x ->> 'status' = 'ok') from jsonb_array_elements(j) x), 'library saved: ' || j::text;
  j := public.push_library_changes('[]', jsonb_build_array(
    jsonb_build_object('id', i5, 'owner_group_id', g, 'game_id', g1, 'platform_id', 'physical_board', 'status', 'owned_physical')));
  perform set_config('request.jwt.claims', cb, true);
  perform public.request_friendship(a);
  perform public.join_group_by_code(invite);
  perform set_config('request.jwt.claims', cf, true);
  perform public.request_friendship(a);
  perform set_config('request.jwt.claims', cd, true);
  perform public.join_group_by_code(invite);

  -- Phase 3 audit: M2, M1 and L1 -----------------------------------------------
  perform set_config('request.jwt.claims', ca, true);
  room := public.create_tinder_room('live', array[a], '{}');
  select x.code into room_code from public.tinder_rooms x where x.id = room;
  perform set_config('request.jwt.claims', cb, true);
  perform public.join_tinder_room(room_code);
  perform set_config('request.jwt.claims', ca, true);
  perform public.start_tinder_room(room);
  perform public.publish_tinder_deck(room, (select x.deck_version from public.tinder_rooms x where x.id = room), array[extra, g1, g2]);
  assert (select x.deck_game_ids = array[g1, g2] from public.tinder_rooms x where x.id = room),
    'M2: an expansion that needs its base game stays out of the deck';

  room := public.create_tinder_room('live', array[a], '{}', closes_at => now() + interval '10 minutes');
  select x.code into room_code from public.tinder_rooms x where x.id = room;
  perform set_config('request.jwt.claims', cb, true);
  perform public.join_tinder_room(room_code);
  proposal := public.propose_tinder_filter_change(room, '{"maxDurationMin": 60}');
  perform set_config('role', 'postgres', true);
  update public.tinder_rooms set expires_at = now() - interval '1 minute' where id = room;
  perform set_config('role', 'authenticated', true), set_config('request.jwt.claims', ca, true);
  message := '';
  begin perform public.vote_tinder_filter_proposal(proposal, true); exception when raise_exception then message := sqlerrm; end;
  assert message = 'voting_closed', 'M1: no votes in an expired room: ' || message;
  perform set_config('role', 'postgres', true);
  t := (private.lock_tinder_room(room)).status;
  assert t = 'cancelled'
    and (select p.status = 'expired' and p.resolved_at is not null from public.tinder_filter_proposals p where p.id = proposal),
    'M1: an expired room takes its proposals along';

  perform set_config('role', 'authenticated', true);
  room := public.create_tinder_room('live', array[a], '{}');
  perform set_config('role', 'postgres', true);
  for n in 1..10 loop
    extra_user := gen_random_uuid();
    insert into auth.users (id, email, raw_user_meta_data) values
      (extra_user, 'x' || n || '_' || s || '@rls.test', jsonb_build_object('username', 'x' || n || '_' || s));
    insert into public.tinder_room_participants (room_id, profile_id)
    select room, p.id from public.profiles p where p.auth_user_id = extra_user;
  end loop;
  perform set_config('role', 'authenticated', true);
  select jsonb_agg(jsonb_build_object('name', 'Inv ' || x)) into j from generate_series(1, 10) x;
  message := '';
  begin perform public.update_tinder_room(room, array[a], '{}', '{}', 100, 1, j); exception when raise_exception then message := sqlerrm; end;
  assert message = 'room_full', 'L1: 11 accounts and 10 guests do not fit: ' || message;
  perform public.update_tinder_room(room, array[a], '{}', '{}', 100, 1, j - 0);
  select count(*) into n from public.tinder_room_participants p where p.room_id = room;
  assert n = 20, 'L1: 11 and 9 do: ' || n;

  -- Recording: who and what ------------------------------------------------------
  foreach stmt in array array[
    format('{"client_id": "%s", "game_id": "%s", "participants": [{"profile_id": "%s"}, {"profile_id": "%s"}]}', gen_random_uuid(), g1, a, c),
    format('{"client_id": "%s", "game_id": "%s", "participants": [{"profile_id": "%s"}, {"profile_id": "%s"}]}', gen_random_uuid(), g1, a, e)
  ] loop
    message := '';
    begin perform public.log_play_session(stmt::jsonb); exception when raise_exception then message := sqlerrm; end;
    assert message = 'player_not_available', 'no strangers nor blocked people: ' || message;
  end loop;
  foreach stmt in array array[
    format('{"game_id": "%s", "participants": [{"profile_id": "%s"}]}', g1, a),
    format('{"client_id": "%s", "game_id": "%s", "participants": []}', gen_random_uuid(), g1),
    format('{"client_id": "%s", "game_id": "%s"}', gen_random_uuid(), g1),
    format('{"client_id": "%s", "game_id": "%s", "participants": [{"profile_id": "%s"}, {"profile_id": "%s"}]}', gen_random_uuid(), g1, a, a),
    format('{"client_id": "%s", "game_id": "%s", "participants": [{"profile_id": "%s", "guest_name": "X"}]}', gen_random_uuid(), g1, a),
    format('{"client_id": "%s", "game_id": "%s", "duration_actual_min": 1441, "participants": [{"profile_id": "%s"}]}', gen_random_uuid(), g1, a),
    format('{"client_id": "%s", "game_id": "%s", "participants": [{"profile_id": "%s", "fun_rating": 6}]}', gen_random_uuid(), g1, a),
    format('{"client_id": "%s", "game_id": "%s", "participants": [{"profile_id": "%s", "perceived_weight": 5.5}]}', gen_random_uuid(), g1, a),
    format('{"client_id": "%s", "game_id": "%s", "played_at": "%s", "participants": [{"profile_id": "%s"}]}', gen_random_uuid(), g1, now() + interval '3 days', a),
    format('{"client_id": "%s", "game_id": "%s", "visibility": "group", "participants": [{"profile_id": "%s"}]}', gen_random_uuid(), g1, a),
    format('{"client_id": "%s", "game_id": "%s", "coop_won": true, "participants": [{"profile_id": "%s"}]}', gen_random_uuid(), g1, a)
  ] loop
    message := '';
    begin perform public.log_play_session(stmt::jsonb); exception when raise_exception then message := sqlerrm; end;
    assert message = 'invalid_session', 'refused: ' || stmt || ' -> ' || message;
  end loop;
  perform set_config('request.jwt.claims', cb, true);
  message := '';
  begin perform public.log_play_session(jsonb_build_object('client_id', gen_random_uuid(), 'game_id', secret_game,
    'participants', jsonb_build_array(jsonb_build_object('profile_id', b)))); exception when raise_exception then message := sqlerrm; end;
  assert message = 'game_not_found', 'not with a private game of someone else: ' || message;
  perform set_config('request.jwt.claims', cc, true);
  message := '';
  begin perform public.log_play_session(jsonb_build_object('client_id', gen_random_uuid(), 'game_id', g1, 'group_id', g,
    'participants', jsonb_build_array(jsonb_build_object('profile_id', c)))); exception when raise_exception then message := sqlerrm; end;
  assert message = 'group_not_found', 'not in a group of others: ' || message;

  -- Idempotent, with Elo, averages, achievements and notices -------------------------
  perform set_config('request.jwt.claims', ca, true);
  j := jsonb_build_object('client_id', key1, 'game_id', g1, 'group_id', g, 'visibility', 'group',
    'played_at', now() - interval '10 days', 'duration_actual_min', 90, 'notes', 'Nota ' || s,
    'participants', jsonb_build_array(
      jsonb_build_object('profile_id', a, 'rank', 1, 'fun_rating', 5, 'perceived_weight', 3),
      jsonb_build_object('profile_id', b, 'rank', 2),
      jsonb_build_object('profile_id', ghost, 'rank', 2),
      jsonb_build_object('guest_name', 'Vecino', 'rank', 4)));
  r := public.log_play_session(j);
  m1 := (r ->> 'session_id')::uuid;
  assert (r ->> 'created')::boolean and exists (
    select 1 from public.achievements x where x.slug = 'first_play' and r -> 'unlocked' ? x.id::text),
    'recorded, with the first achievement: ' || r::text;
  r := public.log_play_session(j);
  assert (r ->> 'session_id')::uuid = m1 and not (r ->> 'created')::boolean and r -> 'unlocked' = '[]'::jsonb,
    'the same match twice is one match';
  r := public.log_play_session(j || jsonb_build_object('duration_actual_min', 10));
  assert (r ->> 'session_id')::uuid = m1 and (select x.duration_actual_min = 90 from public.play_sessions x where x.id = m1),
    'a repeated call changes nothing';
  select count(*) into n from public.play_sessions; assert n = 1, 'one row: ' || n;
  -- Three rated players: 16 points for each duel, shared between two rivals.
  assert (select array_agg(p.elo_after order by p.elo_after desc) = array[1016, 992, 992]
    from public.session_participants p where p.session_id = m1 and p.profile_id is not null),
    'Elo by pairs, with a draw: ' || (select array_agg(p.elo_after)::text from public.session_participants p where p.session_id = m1);
  assert (select p.elo_after is null from public.session_participants p where p.session_id = m1 and p.guest_name = 'Vecino'), 'guests have no Elo';
  assert (select x.elo = 1016 and x.games_played = 1 and x.wins = 1 and x.current_win_streak = 1 and x.best_win_streak = 1
    from public.player_ratings x where x.profile_id = a and x.game_id = g1), 'my rating';
  assert (select o.avg_duration_min = 90 and o.avg_weight = 3 and o.sample_count = 1
    from public.game_community_overrides o where o.group_id = g and o.game_id = g1), 'averages after one match';

  perform set_config('request.jwt.claims', cb, true);
  select count(*) into n from public.notification_inbox x where x.kind = 'session_logged' and x.payload ->> 'session_id' = m1::text;
  assert n = 1, 'B hears about it once';
  perform public.rate_play_session(m1, 3, 4);
  assert (select o.avg_weight = 3.5 from public.game_community_overrides o where o.group_id = g and o.game_id = g1),
    'the opinion of B counts in the average';
  -- An older match that arrives late moves every later one.
  r := public.log_play_session(jsonb_build_object('client_id', gen_random_uuid(), 'game_id', g1, 'group_id', g,
    'played_at', now() - interval '20 days', 'duration_actual_min', 31, 'visibility', 'group',
    'participants', jsonb_build_array(jsonb_build_object('profile_id', b, 'is_winner', true), jsonb_build_object('profile_id', a))));
  m2 := (r ->> 'session_id')::uuid;
  assert (select p.elo_before = 984 from public.session_participants p where p.session_id = m1 and p.profile_id = a)
    and (select p.elo_before = 1016 from public.session_participants p where p.session_id = m1 and p.profile_id = b)
    and (select p.elo_before = 1000 from public.session_participants p where p.session_id = m1 and p.profile_id = ghost),
    'the later match starts from the new ratings';
  assert (select o.avg_duration_min = 61 and o.sample_count = 2 from public.game_community_overrides o
    where o.group_id = g and o.game_id = g1), 'averages after two matches';
  assert (select x.current_win_streak = 0 and x.best_win_streak = 1 and x.games_played = 2 and x.wins = 1
    from public.player_ratings x where x.profile_id = b and x.game_id = g1), 'streaks follow the date';
  message := '';
  begin perform public.update_play_session(m1, j); exception when raise_exception then message := sqlerrm; end;
  assert message = 'session_not_found', 'only the author edits: ' || message;
  message := '';
  begin perform public.delete_play_session(m1); exception when raise_exception then message := sqlerrm; end;
  assert message = 'session_not_found', 'only the author deletes: ' || message;
  perform public.delete_play_session(m2);
  assert (select p.elo_before = 1000 and p.elo_after = 1016 from public.session_participants p where p.session_id = m1 and p.profile_id = a)
    and (select o.avg_duration_min = 90 and o.sample_count = 1 from public.game_community_overrides o
      where o.group_id = g and o.game_id = g1)
    and not exists (select 1 from public.play_sessions x where x.id = m2), 'deleting puts everything back';

  -- Editing: another game, other people, and the opinion of B stays.
  perform set_config('request.jwt.claims', ca, true);
  perform public.update_play_session(m1, (j || jsonb_build_object('game_id', g2, 'participants', jsonb_build_array(
    jsonb_build_object('profile_id', a, 'rank', 2), jsonb_build_object('profile_id', b, 'rank', 1, 'fun_rating', 1)))) - 'client_id');
  assert not exists (select 1 from public.player_ratings x where x.game_id = g1)
    and (select x.elo = 984 from public.player_ratings x where x.profile_id = a and x.game_id = g2)
    and not exists (select 1 from public.game_community_overrides o where o.group_id = g and o.game_id = g1)
    and (select o.avg_weight = 4 from public.game_community_overrides o where o.group_id = g and o.game_id = g2)
    and (select p.fun_rating = 3 from public.session_participants p where p.session_id = m1 and p.profile_id = b),
    'ratings and averages move to the other game';
  perform public.update_play_session(m1, j);
  perform set_config('role', 'postgres', true);
  assert (select p.rescued_backlog from public.session_participants p where p.session_id = m1 and p.profile_id = a),
    'a game rescued from the backlog is remembered';
  perform set_config('role', 'authenticated', true);
  assert (select x.elo = 1016 from public.player_ratings x where x.profile_id = a and x.game_id = g1), 'and back';

  -- Privacy ------------------------------------------------------------------------
  r := public.log_play_session(jsonb_build_object('client_id', gen_random_uuid(), 'game_id', g1, 'group_id', g,
    'visibility', 'private', 'duration_actual_min', 500, 'participants', jsonb_build_array(
      jsonb_build_object('profile_id', a, 'rank', 1), jsonb_build_object('profile_id', b, 'rank', 2, 'perceived_weight', 1))));
  own := (r ->> 'session_id')::uuid;
  assert (select o.sample_count = 1 and o.avg_duration_min = 90 from public.game_community_overrides o where o.group_id = g and o.game_id = g1)
    and (select x.games_played = 1 from public.player_ratings x where x.profile_id = a and x.game_id = g1),
    'a private match leaves no trace in averages nor ratings';
  m3 := (public.log_play_session(jsonb_build_object('client_id', gen_random_uuid(), 'game_id', shared_game,
    'participants', jsonb_build_array(jsonb_build_object('profile_id', a)))) ->> 'session_id')::uuid;
  assert (select count(*) from public.play_sessions) = 3, 'the author sees all three';
  perform set_config('request.jwt.claims', cb, true);
  j := public.get_play_history();
  assert not exists (select 1 from public.play_sessions x where x.id = own)
    and not exists (select 1 from public.session_participants x where x.session_id = own)
    and j::text not like '%' || own || '%' and (j ->> 'total')::int = 2 and jsonb_array_length(j -> 'sessions') = 2
    and not exists (select 1 from public.notification_inbox x where x.payload ->> 'session_id' = own::text)
    and not exists (select 1 from public.get_play_summaries(array[g1], array[a, b], g) x where x.play_count <> 1),
    'nobody else knows about a private match, not even who played';
  assert (j ->> 'checksum')::bigint = (select sum(('x' || left(x.id::text, 8))::bit(32)::bigint) from public.play_sessions x), 'checksum';
  assert (select x -> 'game' ->> 'title' = 'Casero ' || s from jsonb_array_elements(j -> 'sessions') x where x ->> 'id' = m3::text)
    and (select x ->> 'notes' = 'Nota ' || s and x -> 'client_id' = 'null'::jsonb
      from jsonb_array_elements(j -> 'sessions') x where x ->> 'id' = m1::text), 'a player reads the notes, not the client id';
  -- D shares the group: sees its match but not the one for friends, and is not a player.
  perform set_config('request.jwt.claims', cd, true);
  j := public.get_play_history();
  assert (select array_agg(x.id) = array[m1] from public.play_sessions x) and j::text not like '%Nota %',
    'the group sees its match, without the notes';
  assert (select x.play_count = 1 and x.avg_fun_rating = 4 and x.last_played_at < now() - interval '9 days'
    from public.get_play_summaries(array[g1, g2], '{}', g) x), 'summary of the group';
  perform set_config('role', 'postgres', true);
  update public.play_sessions set visibility = 'friends' where id = m1;
  perform set_config('role', 'authenticated', true);
  assert not exists (select 1 from public.play_sessions), 'one for friends stays with friends, even if it was with the group';
  perform set_config('role', 'postgres', true);
  update public.play_sessions set visibility = 'group' where id = m1;
  perform set_config('role', 'authenticated', true);
  -- F is a friend outside the group.
  perform set_config('request.jwt.claims', cf, true);
  assert (select array_agg(x.id) = array[m3] from public.play_sessions x), 'a friend sees the one for friends';
  assert exists (select 1 from public.player_ratings x where x.profile_id = a), 'and the ratings of A';
  -- C is a stranger and E is blocked.
  foreach t in array array[cc, ce] loop
    perform set_config('request.jwt.claims', t, true);
    j := public.get_play_history();
    assert not exists (select 1 from public.play_sessions) and not exists (select 1 from public.session_participants)
      and not exists (select 1 from public.player_ratings) and (j ->> 'total')::int = 0
      and not exists (select 1 from public.get_play_summaries(array[g1, shared_game], array[a, b], g))
      and (public.get_activity() -> 'ratings') = '[]'::jsonb, 'strangers and blocked people see nothing';
  end loop;
  perform set_config('request.jwt.claims', cc, true);
  perform public.request_friendship(a);
  assert not exists (select 1 from public.play_sessions) and (public.get_play_history() ->> 'total')::int = 0,
    'asking to be friends opens nothing';
  delete from public.friendships where requester_id = c;
  perform set_config('request.jwt.claims', ce, true);
  message := '';
  begin perform public.rate_play_session(m1, 1, 1); exception when raise_exception then message := sqlerrm; end;
  assert message = 'session_not_found', 'only players rate: ' || message;
  -- A custom game that is hidden again loses its name in the history of others.
  perform set_config('role', 'postgres', true);
  update public.user_library_items set visibility = 'private' where game_id = shared_game;
  perform set_config('role', 'authenticated', true), set_config('request.jwt.claims', cf, true);
  assert (public.get_play_history() -> 'sessions' -> 0 -> 'game') = 'null'::jsonb, 'a hidden game has no name';

  -- A block between author and player, both ways, and leaving the group.
  perform set_config('request.jwt.claims', cb, true);
  perform public.block_profile(a);
  assert not exists (select 1 from public.play_sessions), 'the blocker stops seeing them';
  message := '';
  begin perform public.log_play_session(jsonb_build_object('client_id', gen_random_uuid(), 'game_id', g1, 'group_id', g,
    'participants', jsonb_build_array(jsonb_build_object('profile_id', b), jsonb_build_object('profile_id', a))));
  exception when raise_exception then message := sqlerrm; end;
  assert message = 'player_not_available', 'a common group does not beat a block: ' || message;
  delete from public.friendships where requester_id = b;
  assert exists (select 1 from public.play_sessions x where x.id = m1), 'they come back with the block lifted';
  perform public.request_friendship(a);
  perform set_config('request.jwt.claims', ca, true);
  perform public.request_friendship(b);
  delete from public.group_members where profile_id = d and group_id = g;
  perform set_config('request.jwt.claims', cd, true);
  assert not exists (select 1 from public.play_sessions), 'an expelled person sees nothing';
  select x.invite_code into invite from public.groups x;
  perform set_config('request.jwt.claims', ca, true);
  select x.invite_code into invite from public.groups x where x.id = g;

  -- Tinder reads the same history ----------------------------------------------------
  room := public.create_tinder_room('live', array[a], '{}');
  j := public.get_tinder_room_pool(room);
  assert (select (x ->> 'play_count')::int = 2 from jsonb_array_elements(j -> 'plays') x where x ->> 'game_id' = g1::text),
    'the host counts their private match too: ' || (j -> 'plays')::text;
  select x.code into room_code from public.tinder_rooms x where x.id = room;
  perform set_config('request.jwt.claims', cb, true);
  perform public.join_tinder_room(room_code);
  assert (select (x ->> 'play_count')::int = 1 from jsonb_array_elements(public.get_tinder_room_pool(room) -> 'plays') x
    where x ->> 'game_id' = g1::text), 'and B does not';

  -- Loans ----------------------------------------------------------------------------
  message := '';
  foreach other in array array[i3, gen_random_uuid()] loop
    message := '';
    begin perform public.request_borrow(other); exception when raise_exception then message := sqlerrm; end;
    assert message = 'item_not_found', 'private and missing look the same: ' || message;
  end loop;
  message := '';
  begin perform public.request_borrow(i4); exception when raise_exception then message := sqlerrm; end;
  assert message = 'item_not_available', 'a wish cannot be lent: ' || message;
  foreach t in array array[cc, ce, ca] loop
    perform set_config('request.jwt.claims', t, true);
    message := '';
    begin perform public.request_borrow(i2); exception when raise_exception then message := sqlerrm; end;
    assert message = 'item_not_found', 'strangers, blocked and the owner: ' || message;
  end loop;
  perform set_config('request.jwt.claims', cb, true);
  message := '';
  begin perform public.request_borrow(i2, current_date - 1); exception when raise_exception then message := sqlerrm; end;
  assert message = 'invalid_due_date', 'due in the past: ' || message;
  loan := public.request_borrow(i2, current_date + 1, 'Para el sábado');
  message := '';
  begin perform public.request_borrow(i2); exception when raise_exception then message := sqlerrm; end;
  assert message = 'already_requested', 'once at a time: ' || message;
  foreach t in array array['approved', 'handed_over', 'returned', 'rejected', 'requested', 'x'] loop
    message := '';
    begin perform public.transition_borrow_request(loan, t); exception when raise_exception then message := sqlerrm; end;
    assert message = 'invalid_transition', 'the borrower cannot ' || t || ': ' || message;
  end loop;
  perform set_config('request.jwt.claims', cf, true);
  assert not exists (select 1 from public.borrow_requests), 'a loan is between two';
  message := '';
  begin perform public.transition_borrow_request(loan, 'approved'); exception when raise_exception then message := sqlerrm; end;
  assert message = 'request_not_found', 'nobody else decides: ' || message;
  other := public.request_borrow(i2);
  perform set_config('request.jwt.claims', ca, true);
  assert (select count(*) from public.notification_inbox x where x.kind = 'borrow_request') = 2, 'the lender hears about both';
  foreach t in array array['handed_over', 'returned', 'cancelled'] loop
    message := '';
    begin perform public.transition_borrow_request(loan, t); exception when raise_exception then message := sqlerrm; end;
    assert message = 'invalid_transition', 'not before approving: ' || t || ' ' || message;
  end loop;
  perform public.transition_borrow_request(loan, 'approved');
  assert (select x.status = 'backlog' from public.user_library_items x where x.id = i2), 'approving moves nothing';
  perform public.transition_borrow_request(loan, 'handed_over');
  perform set_config('role', 'postgres', true);
  assert (select x.status = 'lent_out' and x.lent_to_profile_id = b from public.user_library_items x where x.id = i2)
    and (select x.previous_item_status = 'backlog' and x.status = 'handed_over' from public.borrow_requests x where x.id = loan), 'handed over';
  perform set_config('role', 'authenticated', true);
  perform public.transition_borrow_request(other, 'approved');
  message := '';
  begin perform public.transition_borrow_request(other, 'handed_over'); exception when raise_exception then message := sqlerrm; end;
  assert message = 'item_not_available', 'one copy, one borrower: ' || message;
  perform public.transition_borrow_request(other, 'cancelled');
  perform set_config('request.jwt.claims', cf, true);
  message := '';
  begin perform public.request_borrow(i2); exception when raise_exception then message := sqlerrm; end;
  assert message = 'item_not_available', 'already lent: ' || message;
  -- Due tomorrow: one reminder each, however many times the app asks.
  perform set_config('request.jwt.claims', cb, true);
  perform public.get_activity(); perform public.get_activity();
  assert (select count(*) from public.notification_inbox x where x.kind = 'borrow_due') = 1, 'one reminder';
  perform set_config('role', 'postgres', true);
  update public.notification_inbox set created_at = now() - interval '2 days' where kind = 'borrow_due';
  perform set_config('role', 'authenticated', true);
  perform public.get_activity();
  assert (select count(*) from public.notification_inbox x where x.kind = 'borrow_due') = 1, 'nor another one days later';
  -- A block does not lose the game: the lender can still take it back.
  perform public.block_profile(a);
  perform set_config('request.jwt.claims', ca, true);
  assert not exists (select 1 from public.notification_inbox x where x.payload ->> 'actor_id' = b::text), 'no notices from a blocked person';
  perform public.transition_borrow_request(loan, 'returned');
  perform set_config('role', 'postgres', true);
  assert (select x.status = 'backlog' and x.lent_to_profile_id is null from public.user_library_items x where x.id = i2), 'back where it was';
  assert exists (select 1 from public.user_achievements u join public.achievements x on x.id = u.achievement_id
    where u.profile_id = a and x.slug = 'lender_1'), 'the lender earns it';
  assert not exists (select 1 from public.notification_inbox x where x.recipient_profile_id = b and x.payload ->> 'status' = 'returned'),
    'the blocked person is not told';
  perform set_config('role', 'authenticated', true), set_config('request.jwt.claims', cb, true);
  message := '';
  begin perform public.request_borrow(i2); exception when raise_exception then message := sqlerrm; end;
  assert message = 'item_not_found', 'a blocked friend cannot ask, whoever blocked: ' || message;
  delete from public.friendships where requester_id = b;
  -- An open request falls with the block, and a shelf of the group is lent by the others.
  loan := public.request_borrow(i5);
  perform set_config('request.jwt.claims', ca, true);
  perform public.transition_borrow_request(loan, 'approved', current_date + 30);
  perform public.transition_borrow_request(loan, 'handed_over');
  assert (select x.due_date = current_date + 30 from public.borrow_requests x where x.id = loan), 'the lender sets the date';
  perform public.transition_borrow_request(loan, 'returned');
  perform set_config('request.jwt.claims', cf, true);
  loan := public.request_borrow(i1);
  perform public.block_profile(a);
  assert (select x.status = 'cancelled' from public.borrow_requests x where x.id = loan), 'a block cancels what was open';
  delete from public.friendships where requester_id = f;

  -- Achievements ------------------------------------------------------------------------
  perform set_config('request.jwt.claims', ca, true);
  perform public.evaluate_my_achievements();
  select count(*) into n from public.user_achievements;
  select count(*) into n2 from public.notification_inbox x where x.kind = 'achievement';
  assert n > 0 and n = n2 and cardinality(public.evaluate_my_achievements()) = 0
    and n = (select count(*) from public.user_achievements)
    and n2 = (select count(*) from public.notification_inbox x where x.kind = 'achievement'), 'evaluating again changes nothing';
  assert exists (select 1 from public.user_achievements u join public.achievements x on x.id = u.achievement_id where x.slug = 'backlog_1'),
    'the backlog one counts';
  foreach stmt in array array[
    '{"metric": "total_plays", "op": ">", "value": 1}', '{"metric": "x", "op": ">=", "value": 1}',
    '{"metric": "total_plays", "op": ">=", "value": -1}', '{"metric": "total_plays", "op": ">=", "value": "1"}',
    '{"metric": "total_plays", "op": ">=", "value": 1, "code": "x"}', '{"all": []}', '[]', '{}', 'null',
    '{"metric": ["total_plays"], "op": ">=", "value": 1}', '{"metric": "total_plays"}',
    '{"all": [{"all": [{"all": [{"metric": "total_plays", "op": ">=", "value": 1}]}]}]}',
    '{"all": [{"metric": "total_plays", "op": ">=", "value": 1}], "any": [{"metric": "total_plays", "op": ">=", "value": 1}]}'
  ] loop
    message := '';
    begin perform public.create_achievement(jsonb_build_object('title', 'T', 'description', 'D', 'icon', '⭐', 'tier', 'gold',
      'game_id', g1, 'rule_json', stmt::jsonb)); exception when raise_exception then message := sqlerrm; end;
    assert message = 'invalid_achievement', 'bad rule: ' || stmt || ' -> ' || message;
  end loop;
  j := '{"title": "Propio", "description": "Dos veces", "icon": "⭐", "tier": "gold", "rule_json": {"metric": "game_plays", "op": ">=", "value": 2}}';
  message := '';
  begin perform public.create_achievement(j); exception when raise_exception then message := sqlerrm; end;
  assert message = 'invalid_achievement', 'tied to a game or a group: ' || message;
  message := '';
  begin perform public.create_achievement(j || jsonb_build_object('game_id', secret_game, 'group_id', g)); exception when raise_exception then message := sqlerrm; end;
  assert message = 'game_not_found', 'a game of my own is not shown to the group: ' || message;
  badge := public.create_achievement(j || jsonb_build_object('game_id', g1, 'is_builtin', true, 'scope', 'global'));
  assert (select x.scope = 'game_specific' and not x.is_builtin from public.achievements x where x.id = badge), 'the server decides the scope';
  assert public.evaluate_my_achievements() = array[badge], 'two matches of that game';
  other := public.create_achievement(j || jsonb_build_object('group_id', g, 'title', 'Del grupo'));
  perform set_config('request.jwt.claims', cb, true);
  assert not exists (select 1 from public.achievements x where x.id = badge)
    and exists (select 1 from public.achievements x where x.id = other), 'mine is mine, the one of the group is for the group';
  assert not exists (select 1 from public.user_achievements u where u.profile_id <> b), 'medals are personal';
  message := '';
  begin perform public.delete_achievement(other); exception when raise_exception then message := sqlerrm; end;
  assert message = 'achievement_not_found', 'only the author or the owner: ' || message;
  perform set_config('request.jwt.claims', cc, true);
  assert not exists (select 1 from public.achievements x where not x.is_builtin), 'strangers see only the built-in ones';
  message := '';
  begin perform public.create_achievement(j || jsonb_build_object('group_id', g)); exception when raise_exception then message := sqlerrm; end;
  assert message = 'group_not_found', 'not in a group of others: ' || message;
  message := '';
  begin perform public.delete_achievement((select x.id from public.achievements x limit 1)); exception when raise_exception then message := sqlerrm; end;
  assert message = 'achievement_not_found', 'built-in ones stay: ' || message;

  -- Inbox and push -------------------------------------------------------------------------
  perform set_config('request.jwt.claims', ca, true);
  message := '';
  begin perform public.save_push_subscription('https://evil.example/fcm.googleapis.com/', repeat('A', 87), repeat('B', 22));
  exception when raise_exception then message := sqlerrm; end;
  assert message = 'invalid_subscription', 'only real push services: ' || message;
  begin perform public.save_push_subscription('https://fcm.googleapis.com@evil.example/', repeat('A', 87), repeat('B', 22));
    message := ''; exception when raise_exception then message := sqlerrm; end;
  assert message = 'invalid_subscription', 'nor a disguised one: ' || message;
  perform public.save_push_subscription(endpoint1, repeat('A', 87), repeat('B', 22));
  perform public.save_push_subscription(endpoint1, repeat('A', 87), repeat('B', 22), '{"tinder": false, "borrows": true, "friends": true, "achievements": true}');
  perform public.save_push_subscription(endpoint1, repeat('A', 87), repeat('B', 22));
  assert (select count(*) = 1 and not bool_or((x.prefs ->> 'tinder')::boolean) from public.push_subscriptions x), 'one row per device, and it keeps its choices';
  message := '';
  begin perform public.save_push_subscription(endpoint1, repeat('A', 87), repeat('B', 22), '{"tinder": true}'); exception when raise_exception then message := sqlerrm; end;
  assert message = 'invalid_subscription', 'every choice is needed: ' || message;
  foreach t in array array[cb, cc, ce, cf] loop
    perform set_config('request.jwt.claims', t, true);
    assert not exists (select 1 from public.push_subscriptions), 'devices are nobody else''s business';
    assert not exists (select 1 from public.notification_inbox x where x.recipient_profile_id <> public.current_profile_id()),
      'nor the inbox';
  end loop;
  perform set_config('request.jwt.claims', cb, true);
  perform public.delete_push_subscription(endpoint1);
  foreach stmt in array array[
    'select p256dh from public.push_subscriptions', 'select public.claim_push_notifications()',
    'select public.settle_push_notifications(''{}'', ''{}'')',
    format('insert into public.notification_inbox (recipient_profile_id, kind, title, body) values (%L, ''achievement'', ''x'', ''x'')', a),
    format('select private.enqueue_notification(%L, null, ''achievement'', ''x'', ''x'')', a),
    'update public.notification_inbox set read_at = now()', 'delete from public.play_sessions',
    format('insert into public.user_achievements (profile_id, achievement_id) values (%L, %L)', b, badge),
    'update public.player_ratings set elo = 3000'
  ] loop
    failed := false;
    begin execute stmt; exception when insufficient_privilege then failed := true; end;
    assert failed, 'not allowed: ' || stmt;
  end loop;
  perform public.mark_notifications_read((select array_agg(x.id) from public.notification_inbox x));
  assert not exists (select 1 from public.notification_inbox x where x.read_at is null), 'B reads theirs';
  perform set_config('request.jwt.claims', ca, true);
  assert exists (select 1 from public.push_subscriptions) and exists (select 1 from public.notification_inbox x where x.read_at is null),
    'and that changes nothing for A';
  -- The server side.
  perform set_config('role', 'service_role', true);
  j := public.claim_push_notifications(500);
  assert jsonb_array_length(j) > 0 and (select bool_and(x -> 'subscriptions' -> 0 ->> 'endpoint' = endpoint1) from jsonb_array_elements(j) x)
    and public.claim_push_notifications(500) = '[]'::jsonb, 'each notice goes out once: ' || jsonb_array_length(j);
  other := (j -> 0 ->> 'id')::uuid;
  perform public.settle_push_notifications('{}', array[other]);
  assert jsonb_array_length(public.claim_push_notifications(500)) = 1, 'what failed goes out later';
  perform public.settle_push_notifications(array[(j -> 0 -> 'subscriptions' -> 0 ->> 'id')::uuid], '{}');
  perform set_config('role', 'authenticated', true);
  assert not exists (select 1 from public.push_subscriptions), 'dead devices are forgotten';
  -- The same browser with another account.
  perform public.save_push_subscription(endpoint1, repeat('A', 87), repeat('B', 22));
  perform set_config('request.jwt.claims', cc, true);
  perform public.save_push_subscription(endpoint1, repeat('A', 87), repeat('C', 22));
  perform set_config('request.jwt.claims', ca, true);
  assert exists (select 1 from public.push_subscriptions), 'knowing the address is not enough';
  perform set_config('request.jwt.claims', cc, true);
  perform public.save_push_subscription(endpoint1, repeat('A', 87), repeat('B', 22));
  perform set_config('request.jwt.claims', ca, true);
  assert not exists (select 1 from public.push_subscriptions), 'a device tells only its current account';
  -- Realtime: my channel and no other.
  perform set_config('realtime.topic', 'inbox:' || a, true);
  assert exists (select 1 from realtime.messages x where x.topic = 'inbox:' || a), 'I listen to my inbox';
  failed := false;
  begin insert into realtime.messages (topic, extension, event) values ('inbox:' || a, 'broadcast', 'inbox');
  exception when insufficient_privilege then failed := true; end;
  assert failed, 'nobody announces anything there';
  perform set_config('request.jwt.claims', cb, true);
  assert not exists (select 1 from realtime.messages), 'B does not listen to mine';

  -- Friends and Tinder tell people too. Asking again and again does not.
  perform set_config('request.jwt.claims', ca, true);
  for n in 1..3 loop
    perform public.request_friendship(c);
    delete from public.friendships where addressee_id = c;
  end loop;
  perform set_config('role', 'postgres', true);
  assert (select count(*) from public.notification_inbox x where x.recipient_profile_id = c and x.kind = 'friend_request') = 1
    and not exists (select 1 from public.notification_inbox x where x.recipient_profile_id in (e, ghost)), 'requests are told; blocks and ghosts are not';
  perform set_config('role', 'authenticated', true), set_config('request.jwt.claims', ca, true);
  room := public.create_tinder_room('async', array[a], '{}', target_group_id => g);
  perform set_config('request.jwt.claims', cb, true);
  select x.payload ->> 'code' into room_code from public.notification_inbox x where x.kind = 'tinder_invite';
  assert public.join_tinder_room(room_code) = room, 'the invitation opens the room';
  perform set_config('request.jwt.claims', ca, true);
  perform public.start_tinder_room(room);
  perform public.publish_tinder_deck(room, (select x.deck_version from public.tinder_rooms x where x.id = room), array[g1, g2]);
  perform public.cast_tinder_vote(room, g1, 'yes');
  perform set_config('request.jwt.claims', cb, true);
  perform public.cast_tinder_vote(room, g1, 'yes');
  assert not exists (select 1 from public.notification_inbox x where x.kind = 'tinder_match'), 'whoever votes last already knows';
  perform set_config('request.jwt.claims', ca, true);
  assert (select count(*) from public.notification_inbox x where x.kind = 'tinder_match') = 1, 'the other one is told';

  -- Claiming a ghost: history, Elo and achievements move -------------------------------------
  m4 := (public.log_play_session(jsonb_build_object('client_id', gen_random_uuid(), 'game_id', g2, 'group_id', g, 'visibility', 'group',
    'participants', jsonb_build_array(jsonb_build_object('profile_id', ghost, 'is_winner', true), jsonb_build_object('profile_id', a),
      jsonb_build_object('profile_id', b)))) ->> 'session_id')::uuid;
  perform set_config('role', 'postgres', true);
  select x.elo into before_elo from public.player_ratings x where x.profile_id = ghost and x.game_id = g1;
  assert exists (select 1 from public.user_achievements u where u.profile_id = ghost), 'ghosts earn achievements';
  perform set_config('role', 'authenticated', true);
  code := public.create_ghost_claim_code(ghost);
  perform set_config('request.jwt.claims', cd, true);
  perform public.join_group_by_code(invite);
  perform public.log_play_session(jsonb_build_object('client_id', gen_random_uuid(), 'game_id', g3,
    'participants', jsonb_build_array(jsonb_build_object('profile_id', d))));
  perform public.claim_ghost_profile(code);
  assert (select x.elo = before_elo from public.player_ratings x where x.profile_id = d and x.game_id = g1)
    and (select x.wins = 1 and x.elo = 1016 from public.player_ratings x where x.profile_id = d and x.game_id = g2)
    and (select count(*) from public.session_participants p where p.profile_id = d and p.session_id in (m1, m4)) = 2,
    'history and ratings are now of D: ' || (select x.elo from public.player_ratings x where x.profile_id = d and x.game_id = g2);
  assert (select count(*) = count(distinct u.achievement_id) and count(*) >= 1 from public.user_achievements u), 'achievements without repeating any';
  perform set_config('role', 'postgres', true);
  assert not exists (select 1 from public.profiles x where x.id = ghost)
    and not exists (select 1 from public.player_ratings x where x.profile_id = ghost), 'nothing is left of the ghost';
  perform set_config('role', 'authenticated', true), set_config('request.jwt.claims', cb, true);
  message := '';
  begin perform public.claim_ghost_profile(code); exception when raise_exception then message := sqlerrm; end;
  assert message = 'invalid_claim_code', 'single use: ' || message;
  -- H1: an expelled creator cannot hand over a ghost of the group.
  ghost := public.create_ghost_profile('Primo ' || s, g);
  code := public.create_ghost_claim_code(ghost);
  -- And someone who played next to the ghost is not merged with it in that match.
  m2 := (public.log_play_session(jsonb_build_object('client_id', gen_random_uuid(), 'game_id', g3, 'group_id', g, 'visibility', 'group',
    'participants', jsonb_build_array(jsonb_build_object('profile_id', ghost, 'rank', 1), jsonb_build_object('profile_id', b, 'rank', 2),
      jsonb_build_object('profile_id', d, 'rank', 3)))) ->> 'session_id')::uuid;
  perform set_config('request.jwt.claims', ca, true);
  delete from public.group_members where profile_id = b and group_id = g;
  select x.invite_code into invite from public.groups x where x.id = g;
  perform set_config('request.jwt.claims', cd, true);
  message := '';
  begin perform public.claim_ghost_profile(code); exception when raise_exception then message := sqlerrm; end;
  assert message = 'invalid_claim_code', 'H1 holds: ' || message;
  perform set_config('request.jwt.claims', cb, true);
  perform public.join_group_by_code(invite);
  code := public.create_ghost_claim_code(ghost);
  perform set_config('request.jwt.claims', cd, true);
  perform public.claim_ghost_profile(code);
  assert (select count(*) from public.session_participants p where p.session_id = m2) = 3
    and (select p.guest_name = 'Primo ' || s and p.elo_after is null from public.session_participants p where p.session_id = m2 and p.profile_id is null)
    and (select p.elo_after = 984 from public.session_participants p where p.session_id = m2 and p.profile_id = d),
    'two people in one match stay two people';

  -- Merging duplicates keeps the matches ----------------------------------------------------------
  perform set_config('role', 'postgres', true);
  update public.profiles set is_admin = true where id = a;
  perform set_config('role', 'authenticated', true), set_config('request.jwt.claims', ca, true);
  select count(*) into n from public.play_sessions;
  perform public.admin_merge_games(g2, g1);
  assert (select count(*) from public.play_sessions) = n and not exists (select 1 from public.player_ratings x where x.game_id = g2)
    and (select x.games_played = 2 from public.player_ratings x where x.profile_id = a and x.game_id = g1)
    and (select o.sample_count = 2 from public.game_community_overrides o where o.group_id = g and o.game_id = g1), 'merged with its history';

  -- Export and deletion -----------------------------------------------------------------------------
  perform public.save_push_subscription('https://web.push.apple.com/' || s, repeat('A', 87), repeat('B', 22));
  j := public.export_my_data();
  assert (j ->> 'schema_version')::int >= 4 and jsonb_array_length(j -> 'play_sessions') = 4
    and jsonb_array_length(j -> 'player_ratings') >= 1 and jsonb_array_length(j -> 'borrow_requests') = 3
    and jsonb_array_length(j -> 'custom_achievements') = 2 and jsonb_array_length(j -> 'unlocked_achievements') > 0
    and jsonb_array_length(j -> 'notifications') > 0 and jsonb_array_length(j -> 'push_devices') = 1
    and j::text not like '%push.apple.com%' and j::text not like '%' || repeat('B', 22) || '%'
    and (j -> 'play_sessions')::text not like '%' || b || '%', 'everything of mine and nothing of others: '
    || jsonb_array_length(j -> 'play_sessions') || ' ' || jsonb_array_length(j -> 'borrow_requests');
  perform public.delete_my_account();
  perform set_config('role', 'postgres', true);
  assert not exists (select 1 from public.play_sessions x where x.created_by_profile_id = a)
    and not exists (select 1 from public.session_participants x where x.profile_id = a)
    and not exists (select 1 from public.session_participants x where not exists (select 1 from public.play_sessions p where p.id = x.session_id))
    and not exists (select 1 from public.player_ratings x where x.profile_id = a)
    and not exists (select 1 from public.borrow_requests x where a in (x.lender_profile_id, x.requester_profile_id))
    and not exists (select 1 from public.user_achievements x where x.profile_id = a)
    and not exists (select 1 from public.achievements x where x.id = badge)
    and not exists (select 1 from public.notification_inbox x where x.recipient_profile_id = a)
    and not exists (select 1 from public.push_subscriptions x where x.profile_id = a), 'nothing is left of the account';
  assert not exists (select 1 from public.player_ratings x where x.game_id = g1), 'ratings that came from those matches go too';
end;
$$;

select 'RLS_VERIFY_OK' as result;

rollback;
