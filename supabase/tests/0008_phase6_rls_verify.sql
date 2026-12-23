-- RLS verification for Phase 6: party games of the app, word packs, live tables and hangouts.
-- Runs with simulated authenticated roles and always rolls back. Success prints RLS_VERIFY_OK.
begin;

do $$
declare
  ua uuid := gen_random_uuid(); ub uuid := gen_random_uuid(); uc uuid := gen_random_uuid();
  ud uuid := gen_random_uuid(); ue uuid := gen_random_uuid();
  a uuid; b uuid; c uuid; d uuid; e uuid; ghost uuid;
  ca text; cb text; cc text; cd text; ce text;
  s text := substr(replace(gen_random_uuid()::text, '-', ''), 1, 8);
  g uuid; invite text; secret_code text; room uuid; other uuid; topic text;
  words jsonb := '[{"text":"Playa","hint":"Verano"},{"text":"Cine"}]';
  many jsonb; bracket jsonb; person jsonb; claims text;
  p_friends uuid := gen_random_uuid(); p_group uuid := gen_random_uuid(); p_private uuid := gen_random_uuid();
  p_adult uuid := gen_random_uuid(); p_builtin uuid := gen_random_uuid();
  x1 uuid := gen_random_uuid(); x2 uuid := gen_random_uuid(); x3 uuid := gen_random_uuid();
  t1 uuid := gen_random_uuid(); poll uuid := gen_random_uuid(); list uuid := gen_random_uuid();
  item uuid := gen_random_uuid(); item2 uuid := gen_random_uuid();
  n int; n2 int; t text; j jsonb; r jsonb; failed boolean; stmt text; message text; sample record;
begin
  insert into auth.users (id, email, raw_user_meta_data)
  select x.id, x.letter || '_' || s || '@rls.test', jsonb_build_object('username', x.letter || '_' || s)
  from (values (ua, 'a'), (ub, 'b'), (uc, 'c'), (ud, 'd'), (ue, 'e')) x (id, letter);
  select id into a from public.profiles where auth_user_id = ua;
  select id into b from public.profiles where auth_user_id = ub;
  select id into c from public.profiles where auth_user_id = uc;
  select id into d from public.profiles where auth_user_id = ud;
  select id into e from public.profiles where auth_user_id = ue;
  ca := json_build_object('sub', ua, 'role', 'authenticated');
  cb := json_build_object('sub', ub, 'role', 'authenticated');
  cc := json_build_object('sub', uc, 'role', 'authenticated');
  cd := json_build_object('sub', ud, 'role', 'authenticated');
  ce := json_build_object('sub', ue, 'role', 'authenticated');
  -- D is 14.
  update public.profiles set birth_year = extract(year from now())::int - 15 where id = d;

  -- Structure ---------------------------------------------------------------
  foreach t in array array[
    'party_word_packs', 'live_table_rooms', 'live_table_members', 'hangout_expenses',
    'hangout_expense_shares', 'hangout_tournaments', 'hangout_polls', 'hangout_poll_votes',
    'hangout_bring_lists', 'hangout_bring_items'
  ] loop
    assert (select relrowsecurity from pg_class where oid = ('public.' || t)::regclass), 'RLS on ' || t;
    assert not has_any_column_privilege('anon', 'public.' || t, 'select, insert, update')
      and not has_table_privilege('anon', 'public.' || t, 'delete'), 'nothing for anon on ' || t;
    assert not has_table_privilege('authenticated', 'public.' || t, 'delete')
      and not has_any_column_privilege('authenticated', 'public.' || t, 'insert, update'),
      'read only: ' || t;
  end loop;
  assert not has_column_privilege('authenticated', 'public.live_table_members', 'secret', 'select')
    and not has_column_privilege('authenticated', 'public.live_table_rooms', 'secret_state', 'select'),
    'secrets cannot be read from the tables';
  n := 0;
  for sample in
    select p.oid, p.oid::regprocedure::text as signature, p.prosecdef, p.proconfig, p.proacl
    from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.proname in (
      'my_party_pack_ids', 'my_live_table_ids', 'my_live_table_topics', 'save_party_pack',
      'delete_party_pack', 'list_party_packs', 'create_live_table', 'join_live_table',
      'remove_live_table_member', 'get_live_table', 'deal_table_round', 'draw_table_card',
      'reveal_table_card', 'reveal_table_round', 'get_hangouts', 'push_hangout_changes',
      'publish_tinder_deck', 'get_tinder_room_pool', 'claim_ghost_profile', 'export_my_data')
  loop
    n := n + 1;
    assert sample.prosecdef and sample.proconfig::text like '%search_path=public%'
      and has_function_privilege('authenticated', sample.oid, 'execute')
      and not has_function_privilege('anon', sample.oid, 'execute')
      and not exists (select 1 from aclexplode(sample.proacl) x where x.grantee = 0),
      'definer, pinned, only for authenticated: ' || sample.signature;
  end loop;
  assert n = 20, 'every public function is here: ' || n;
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

  -- anon ---------------------------------------------------------------------
  perform set_config('request.jwt.claims', '{"role":"anon"}', true), set_config('role', 'anon', true);
  foreach stmt in array array[
    'select id from public.party_word_packs', 'select id from public.live_table_rooms',
    'select id from public.live_table_members', 'select id from public.hangout_expenses',
    'select id from public.hangout_expense_shares', 'select id from public.hangout_tournaments',
    'select id from public.hangout_polls', 'select poll_id from public.hangout_poll_votes',
    'select id from public.hangout_bring_lists', 'select id from public.hangout_bring_items',
    'select public.list_party_packs()', 'select public.save_party_pack(''{}'')',
    'select public.create_live_table(''dice'')', 'select public.join_live_table(''ABCDEFGHJK'')',
    'select public.get_live_table(gen_random_uuid())', 'select public.draw_table_card(gen_random_uuid())',
    'select public.get_hangouts(gen_random_uuid())',
    'select public.push_hangout_changes(gen_random_uuid(), ''[]'')', 'select public.export_my_data()'
  ] loop
    failed := false;
    begin execute stmt; exception when insufficient_privilege then failed := true; end;
    assert failed, 'anon denied: ' || stmt;
  end loop;
  perform set_config('realtime.topic', 'table:' || gen_random_uuid() || ':1', true);
  failed := false;
  begin
    insert into realtime.messages (topic, extension, event, private)
    values (current_setting('realtime.topic'), 'broadcast', 'state', true);
  exception when insufficient_privilege then failed := true; end;
  assert failed, 'anon cannot speak at a table';

  -- A and B are friends; A, B and D (14) share a group; C knows nobody; E is a friend of A.
  perform set_config('role', 'authenticated', true), set_config('request.jwt.claims', ca, true);
  perform public.request_friendship(b), public.request_friendship(e), public.request_friendship(d);
  select x.id, x.invite_code into g, invite from public.create_group('Casa ' || s) x;
  ghost := public.create_ghost_profile('Abuela ' || s, g);
  foreach claims in array array[cb, cd] loop
    perform set_config('request.jwt.claims', claims, true);
    perform public.request_friendship(a), public.join_group_by_code(invite);
  end loop;
  perform set_config('request.jwt.claims', ce, true);
  perform public.request_friendship(a);

  -- Games of the app --------------------------------------------------------
  assert (select count(*) = 8 and bool_and(x.kind = 'party' and x.multiplayer_mode = 'physical_one_copy'
      and x.pegi_rating < 16 and not x.is_custom)
    from public.games x where x.external_ids ? 'builtin_slug'), 'the eight games are in the catalog';
  foreach r in array array[
    '{"kind":"party","title":"Falso","external_ids":{"builtin_slug":"impostor"}}'::jsonb,
    '{"kind":"party","title":"Falso","external_ids":{"builtin_slug":"inventado"}}'::jsonb,
    jsonb_build_object('kind', 'party', 'title', 'Falso', 'external_ids', jsonb_build_object('builtin_slug', 'tabu', 'bgg_id', '999999998'))
  ] loop
    failed := false;
    begin perform public.upsert_canonical_game(r); exception when others then failed := true; end;
    assert failed, 'nobody adds a game of the app: ' || r::text;
  end loop;

  -- Word packs --------------------------------------------------------------
  perform set_config('request.jwt.claims', ca, true);
  perform public.save_party_pack(jsonb_build_object('id', x.id, 'game_type', 'impostor', 'title', x.visibility || ' ' || x.tier,
    'age_tier', x.tier, 'words', words, 'visibility', x.visibility, 'owner_group_id', g))
  from (values (p_friends, 'friends', 'family'), (p_group, 'group', 'kids'), (p_private, 'private', 'family'),
    (p_adult, 'friends', 'adult')) x (id, visibility, tier);
  assert (select count(*) from public.party_word_packs) = 4, 'the author reads all of theirs';
  assert (select x.owner_group_id is null from public.party_word_packs x where x.id = p_friends), 'the group only counts for `group`';
  foreach r in array array[
    jsonb_build_object('words', '[]'::jsonb), jsonb_build_object('words', '[{"text":""}]'::jsonb),
    jsonb_build_object('words', '[{"text":"a","html":"b"}]'::jsonb), jsonb_build_object('words', '["a"]'::jsonb),
    jsonb_build_object('words', jsonb_build_array(jsonb_build_object('text', repeat('a', 61)))),
    jsonb_build_object('words', (select jsonb_agg(jsonb_build_object('text', 'w' || i)) from generate_series(1, 501) i)),
    jsonb_build_object('words', (select jsonb_agg(jsonb_build_object('text', repeat('á', 60), 'list',
      (select jsonb_agg(repeat('é', 60)) from generate_series(1, 12)))) from generate_series(1, 400) i)),
    '{"game_type":"tabu"}'::jsonb, '{"game_type":"ajedrez"}'::jsonb, '{"age_tier":"todos"}'::jsonb,
    '{"visibility":"public"}'::jsonb, '{"title":" "}'::jsonb, '{"id":"no"}'::jsonb
  ] loop
    message := '';
    begin
      perform public.save_party_pack(jsonb_build_object('id', gen_random_uuid(), 'game_type', 'impostor', 'title', 'x',
        'age_tier', 'kids', 'words', words, 'visibility', 'private') || r);
    exception when raise_exception then message := sqlerrm; end;
    assert message = 'invalid_pack', 'refused: ' || left(r::text, 60) || ' ' || message;
  end loop;
  perform set_config('role', 'postgres', true);
  insert into public.party_word_packs (id, game_type, title, age_tier, words_json, is_builtin)
  values (p_builtin, 'mimica', 'De la app', 'kids', words, true);
  perform set_config('role', 'authenticated', true), set_config('request.jwt.claims', cb, true);
  assert (select array_agg(x.id order by x.id) from public.party_word_packs x)
    = (select array_agg(i order by i) from unnest(array[p_friends, p_group, p_adult, p_builtin]) i),
    'a friend of the group reads all but the private one';
  assert jsonb_array_length(public.list_party_packs()) = 4
    and not exists (select 1 from jsonb_array_elements(public.list_party_packs()) x where (x ->> 'is_mine')::boolean),
    'and the RPC agrees';
  message := '';
  begin
    perform public.save_party_pack(jsonb_build_object('id', p_friends, 'game_type', 'impostor', 'title', 'Robado',
      'age_tier', 'kids', 'words', words, 'visibility', 'private'));
  exception when raise_exception then message := sqlerrm; end;
  assert message = 'pack_not_found', 'nobody rewrites the pack of another: ' || message;
  perform public.delete_party_pack(p_friends);
  assert exists (select 1 from public.party_word_packs x where x.id = p_friends), 'nor deletes it';
  perform set_config('request.jwt.claims', cd, true);
  assert not exists (select 1 from public.party_word_packs x where x.age_tier = 'adult'), 'no adult packs for a minor';
  perform set_config('request.jwt.claims', ce, true);
  assert not exists (select 1 from public.party_word_packs x where x.id in (p_group, p_private))
    and exists (select 1 from public.party_word_packs x where x.id = p_friends), 'a friend outside the group';
  message := '';
  begin
    perform public.save_party_pack(jsonb_build_object('id', gen_random_uuid(), 'game_type', 'impostor', 'title', 'x',
      'age_tier', 'kids', 'words', words, 'visibility', 'group', 'owner_group_id', g));
  exception when raise_exception then message := sqlerrm; end;
  assert message = 'group_not_found', 'packs only for a group of mine: ' || message;
  perform set_config('request.jwt.claims', cc, true);
  assert (select array_agg(x.id) from public.party_word_packs x) = array[p_builtin], 'a stranger reads those of the app';
  -- A block hides everything at once.
  perform set_config('request.jwt.claims', ca, true);
  perform public.block_profile(e);
  perform set_config('request.jwt.claims', ce, true);
  assert not exists (select 1 from public.party_word_packs x where x.id = p_friends), 'a block hides the packs';

  -- Live tables --------------------------------------------------------------
  perform set_config('request.jwt.claims', ca, true);
  room := public.create_live_table('impostor');
  select x.code into secret_code from public.live_table_rooms x where x.id = room;
  topic := 'table:' || room || ':1';
  foreach claims in array array[cb, cc] loop
    perform set_config('request.jwt.claims', claims, true);
    perform public.join_live_table(' ' || lower(secret_code) || ' ');
  end loop;
  perform set_config('request.jwt.claims', ce, true);
  message := '';
  begin perform public.join_live_table(secret_code); exception when raise_exception then message := sqlerrm; end;
  assert message = 'room_not_available', 'blocked by the host: ' || message;
  message := '';
  begin perform public.join_live_table('AAAAAAAAAA'); exception when raise_exception then message := sqlerrm; end;
  assert message = 'room_not_available', 'same answer as a wrong code';
  message := '';
  begin perform public.get_live_table(room); exception when raise_exception then message := sqlerrm; end;
  assert message = 'room_not_found' and not exists (select 1 from public.live_table_rooms)
    and not exists (select 1 from public.live_table_members), 'nothing for a stranger';

  -- The channel: members hear and speak, nobody else does either.
  perform set_config('realtime.topic', topic, true);
  foreach claims in array array[ca, cb, cc] loop
    perform set_config('request.jwt.claims', claims, true);
    insert into realtime.messages (topic, extension, event, private) values (topic, 'broadcast', 'stroke', true);
    insert into realtime.messages (topic, extension, event, private) values (topic, 'presence', 'track', true);
    assert exists (select 1 from realtime.messages m where m.event = 'stroke'), 'a member hears';
  end loop;
  perform set_config('request.jwt.claims', ce, true);
  assert not exists (select 1 from realtime.messages), 'a stranger hears nothing';
  foreach t in array array['broadcast', 'presence'] loop
    failed := false;
    begin insert into realtime.messages (topic, extension, event, private) values (topic, t, 'x', true);
    exception when insufficient_privilege then failed := true; end;
    assert failed, 'a stranger cannot speak: ' || t;
  end loop;
  foreach t in array array['table:' || room, 'table:' || room || ':2', 'table:', 'table:%'] loop
    perform set_config('request.jwt.claims', ca, true), set_config('realtime.topic', t, true);
    failed := false;
    begin insert into realtime.messages (topic, extension, event, private) values (t, 'broadcast', 'x', true);
    exception when insufficient_privilege then failed := true; end;
    assert failed, 'only the exact channel: ' || t;
  end loop;

  -- Secrets: only one's own, from the server.
  perform set_config('request.jwt.claims', cb, true);
  message := '';
  begin perform public.deal_table_round(room, jsonb_build_object('tier', 'family', 'cards', words));
  exception when raise_exception then message := sqlerrm; end;
  assert message = 'host_only', 'only the host deals: ' || message;
  perform set_config('request.jwt.claims', ca, true);
  perform public.deal_table_round(room, jsonb_build_object('tier', 'family', 'cards', words, 'options', '{"showsHint":true}'::jsonb));
  n := 0;
  foreach claims in array array[ca, cb, cc] loop
    perform set_config('request.jwt.claims', claims, true);
    j := public.get_live_table(room);
    assert j -> 'my_secret' ->> 'game' = 'impostor' and j -> 'secrets' = 'null'::jsonb
      and not j -> 'room' ? 'secret_state' and not j -> 'room' ? 'host_profile_id', 'my card and no other: ' || j::text;
    assert not exists (select 1 from jsonb_array_elements(j -> 'members') m where m ? 'secret'), 'none in the list';
    if j -> 'my_secret' ->> 'role' = 'impostor' then
      n := n + 1;
      assert not j -> 'my_secret' ? 'word' and j::text not like '%Playa%' and j::text not like '%Cine%', 'the impostor does not get the word';
    end if;
    foreach stmt in array array['select secret from public.live_table_members', 'select secret_state from public.live_table_rooms',
      'select * from public.live_table_members'] loop
      failed := false;
      begin execute stmt; exception when insufficient_privilege then failed := true; end;
      assert failed, 'denied: ' || stmt;
    end loop;
  end loop;
  assert n = 1, 'one impostor among three: ' || n;
  message := '';
  begin perform public.reveal_table_round(room); exception when raise_exception then message := sqlerrm; end;
  assert message = 'host_only', 'only the host reveals';
  perform set_config('request.jwt.claims', ca, true);
  perform public.reveal_table_round(room);
  perform set_config('request.jwt.claims', cb, true);
  assert (select count(*) from jsonb_object_keys(public.get_live_table(room) -> 'secrets')) = 3, 'at the end everyone sees everything';
  perform set_config('role', 'postgres', true);
  assert not exists (select 1 from realtime.messages m where m.topic like 'table:%' and m.event = 'room' and m.payload - 'id' <> '{}'::jsonb),
    'what the server says on the channel is empty (Supabase adds a random id)';

  -- Leaving moves the others to a new channel.
  perform set_config('role', 'authenticated', true), set_config('request.jwt.claims', ca, true);
  select m.id into other from public.live_table_members m where m.room_id = room and m.profile_id = c;
  perform public.remove_live_table_member(other);
  assert (select x.channel_epoch = 2 and x.code <> secret_code from public.live_table_rooms x where x.id = room), 'new channel and new code';
  perform set_config('request.jwt.claims', cc, true), set_config('realtime.topic', 'table:' || room || ':2', true);
  failed := false;
  begin insert into realtime.messages (topic, extension, event, private) values ('table:' || room || ':2', 'broadcast', 'x', true);
  exception when insufficient_privilege then failed := true; end;
  assert failed and not exists (select 1 from public.live_table_rooms), 'whoever was taken out is out';
  perform set_config('request.jwt.claims', cb, true);
  message := '';
  begin
    perform public.remove_live_table_member((select m.id from public.live_table_members m where m.profile_id = a));
  exception when raise_exception then message := sqlerrm; end;
  assert message = 'host_only', 'a guest takes nobody out: ' || message;
  perform set_config('request.jwt.claims', ca, true);
  perform public.block_profile(b);
  assert (select count(*) from public.live_table_members m where m.room_id = room) = 1, 'a block empties the seat';
  delete from public.friendships f where a in (f.requester_id, f.addressee_id) and b in (f.requester_id, f.addressee_id);
  perform public.request_friendship(b);
  perform set_config('request.jwt.claims', cb, true);
  perform public.request_friendship(a);

  -- Tables of a group, with a minor in it.
  perform set_config('request.jwt.claims', ca, true);
  room := public.create_live_table('codenames', g);
  select x.code into secret_code from public.live_table_rooms x where x.id = room;
  perform set_config('request.jwt.claims', cc, true);
  message := '';
  begin perform public.join_live_table(secret_code); exception when raise_exception then message := sqlerrm; end;
  assert message = 'room_not_available', 'only for the group: ' || message;
  message := '';
  begin perform public.create_live_table('dice', g); exception when raise_exception then message := sqlerrm; end;
  assert message = 'group_not_found', 'nor can a stranger open one for it';
  perform public.join_group_by_code(invite);
  foreach claims in array array[cb, cc, cd] loop
    perform set_config('request.jwt.claims', claims, true);
    perform public.join_live_table(secret_code);
  end loop;
  perform set_config('request.jwt.claims', ca, true);
  select jsonb_agg(jsonb_build_object('text', 'Palabra ' || i)) into many from generate_series(1, 30) i;
  message := '';
  begin perform public.deal_table_round(room, jsonb_build_object('tier', 'adult', 'cards', many));
  exception when raise_exception then message := sqlerrm; end;
  assert message = 'adult_pack_not_allowed', 'no adult words with a minor: ' || message;
  select jsonb_build_object('red', jsonb_agg(m.id) filter (where m.profile_id in (a, b)),
    'blue', jsonb_agg(m.id) filter (where m.profile_id in (c, d))) into r from public.live_table_members m where m.room_id = room;
  perform public.deal_table_round(room, jsonb_build_object('tier', 'kids', 'cards', many, 'options', r));
  n := 0; n2 := 0;
  foreach claims in array array[ca, cb, cc, cd] loop
    perform set_config('request.jwt.claims', claims, true);
    j := public.get_live_table(room);
    if j -> 'my_secret' ->> 'role' = 'spymaster' then
      n := n + 1;
      assert jsonb_array_length(j -> 'my_secret' -> 'key') = 25, 'the key';
      message := '';
      begin perform public.reveal_table_card(room, 0); exception when raise_exception then message := sqlerrm; end;
      assert message = 'not_your_turn', 'whoever knows the key turns nothing over: ' || message;
    else
      n2 := n2 + 1;
      assert not j -> 'my_secret' ? 'key', 'an agent does not see the key';
      t := public.reveal_table_card(room, n2);
      assert public.get_live_table(room) -> 'room' -> 'public_state' -> 'revealed' ->> n2 = t, 'turned over for everyone';
    end if;
  end loop;
  assert n = 2 and n2 = 2, 'a spymaster for each team';
  foreach n in array array[-1, 25] loop
    message := '';
    begin perform public.reveal_table_card(room, n); exception when raise_exception then message := sqlerrm; end;
    assert message in ('round_not_started', 'not_your_turn'), 'outside the board: ' || message;
  end loop;

  -- Cards one by one: only whoever asks gets it.
  perform set_config('request.jwt.claims', cb, true);
  other := public.create_live_table('pictionary');
  message := '';
  begin perform public.draw_table_card(other); exception when raise_exception then message := sqlerrm; end;
  assert message = 'round_not_started', 'nothing dealt yet: ' || message;
  message := '';
  begin perform public.deal_table_round(other, jsonb_build_object('tier', 'kids', 'cards', many)); exception when raise_exception then message := sqlerrm; end;
  assert message = 'not_enough_players', 'one is not enough: ' || message;
  select x.code into t from public.live_table_rooms x where x.id = other;
  foreach claims in array array[ca, cc, cd] loop
    perform set_config('request.jwt.claims', claims, true);
    perform public.join_live_table(t);
  end loop;
  perform set_config('request.jwt.claims', cb, true);
  perform public.deal_table_round(other, jsonb_build_object('tier', 'kids', 'cards', words));
  assert public.draw_table_card(other) <> public.draw_table_card(other), 'a different card each time';
  assert public.draw_table_card(other) ? 'text', 'and it starts over when they end';
  assert public.get_live_table(other)::text not like '%Playa%', 'the deck does not travel with the table';
  -- Someone under 18 can neither be there when it is dealt nor come in later.
  perform public.remove_live_table_member((
    select m.id from public.live_table_members m where m.room_id = other and m.profile_id = d));
  select x.code into t from public.live_table_rooms x where x.id = other;
  assert public.get_live_table(other) -> 'room' -> 'public_state' ->> 'tier' = 'kids', 'the round says for whom it is';
  perform set_config('role', 'postgres', true);
  update public.live_table_rooms x set public_state = x.public_state || '{"tier":"adult"}' where x.id = other;
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', cd, true);
  message := '';
  begin perform public.join_live_table(t); exception when raise_exception then message := sqlerrm; end;
  assert message = 'adult_pack_not_allowed', 'nobody under 18 joins an adult round: ' || message;

  -- Hangouts --------------------------------------------------------------------
  perform set_config('request.jwt.claims', ca, true);
  person := jsonb_build_object('profile_id', a, 'name', 'A');
  bracket := jsonb_build_object('format', 'knockout', 'players', jsonb_build_array(
      person || '{"id":"p1"}'::jsonb, jsonb_build_object('id', 'p2', 'profile_id', b, 'name', 'B'),
      jsonb_build_object('id', 'p3', 'profile_id', ghost, 'name', 'Abuela')),
    'matches', '[{"id":"r1m1","round":1,"home":"p1","away":null,"home_score":null,"away_score":null,"winner":"p1"},
      {"id":"r1m2","round":1,"home":"p2","away":"p3","home_score":null,"away_score":null,"winner":null},
      {"id":"r2m1","round":2,"home":"p1","away":null,"home_score":null,"away_score":null,"winner":null}]'::jsonb);
  j := public.push_hangout_changes(g, jsonb_build_array(
    jsonb_build_object('type', 'expense', 'data', jsonb_build_object('id', x1, 'title', 'Pizza', 'category', 'hangout',
      'kind', 'expense', 'amount_cents', 3000, 'split', 'custom', 'spent_at', now(), 'paid_by', person,
      'shares', jsonb_build_array(person || '{"amount_cents":1000}'::jsonb,
        jsonb_build_object('profile_id', b, 'name', 'B', 'amount_cents', 1500),
        jsonb_build_object('profile_id', ghost, 'name', 'Abuela', 'amount_cents', 500)))),
    -- Does not add up, repeats someone, or names someone from outside.
    jsonb_build_object('type', 'expense', 'data', jsonb_build_object('id', x2, 'title', 'Mal', 'category', 'game',
      'kind', 'expense', 'amount_cents', 3000, 'split', 'custom', 'spent_at', now(), 'paid_by', person,
      'shares', jsonb_build_array(person || '{"amount_cents":2999}'::jsonb))),
    jsonb_build_object('type', 'expense', 'data', jsonb_build_object('id', x2, 'title', 'Mal', 'category', 'game',
      'kind', 'expense', 'amount_cents', 2, 'split', 'custom', 'spent_at', now(), 'paid_by', person,
      'shares', jsonb_build_array(person || '{"amount_cents":1}'::jsonb, person || '{"amount_cents":1}'::jsonb))),
    jsonb_build_object('type', 'expense', 'data', jsonb_build_object('id', x2, 'title', 'Mal', 'category', 'game',
      'kind', 'expense', 'amount_cents', 1, 'split', 'custom', 'spent_at', now(), 'paid_by', person,
      'shares', jsonb_build_array(jsonb_build_object('profile_id', e, 'name', 'E', 'amount_cents', 1)))),
    jsonb_build_object('type', 'tournament', 'data', jsonb_build_object('id', t1, 'title', 'Copa', 'bracket', bracket)),
    jsonb_build_object('type', 'tournament', 'data', jsonb_build_object('id', x2, 'title', 'Mal',
      'bracket', jsonb_set(bracket, '{matches,0,winner}', '"p2"'))),
    jsonb_build_object('type', 'poll', 'data', jsonb_build_object('id', poll, 'question', '¿Cuándo?', 'topic', 'date',
      'options', '[{"id":"o1","text":"Viernes"},{"id":"o2","text":"Sábado"}]'::jsonb, 'is_multiple', false)),
    jsonb_build_object('type', 'poll', 'data', jsonb_build_object('id', x2, 'question', '¿Mal?', 'topic', 'date',
      'options', '[{"id":"o1","text":"Solo una"}]'::jsonb, 'is_multiple', false)),
    jsonb_build_object('type', 'list', 'data', jsonb_build_object('id', list, 'title', 'Cena')),
    jsonb_build_object('type', 'item', 'list_id', list, 'data', jsonb_build_object('id', item, 'text', 'Hielo')),
    jsonb_build_object('type', 'item', 'list_id', list, 'data', jsonb_build_object('id', item2, 'text', 'Pan')),
    '{"type":"drop"}'::jsonb, '"x"'::jsonb));
  select string_agg(x ->> 'status', ' ' order by position) into t from jsonb_array_elements(j) with ordinality y (x, position);
  assert t = 'ok rejected rejected rejected ok rejected ok rejected ok ok ok rejected rejected', 'each on its own: ' || j::text;

  perform set_config('request.jwt.claims', cb, true);
  j := public.get_hangouts(g);
  assert jsonb_array_length(j -> 'expenses') = 1 and jsonb_array_length(j -> 'tournaments') = 1
    and jsonb_array_length(j -> 'polls') = 1 and jsonb_array_length(j -> 'lists' -> 0 -> 'items') = 2
    and not (j -> 'expenses' -> 0 ->> 'can_manage')::boolean, 'a member reads everything: ' || j::text;
  j := public.push_hangout_changes(g, jsonb_build_array(
    jsonb_build_object('type', 'settle', 'id', x1, 'person', jsonb_build_object('profile_id', b, 'name', 'B'), 'is_settled', true),
    jsonb_build_object('type', 'settle', 'id', x1, 'person', jsonb_build_object('profile_id', ghost, 'name', 'x'), 'is_settled', true),
    jsonb_build_object('type', 'vote', 'id', poll, 'option_ids', '["o2"]'::jsonb),
    jsonb_build_object('type', 'vote', 'id', poll, 'option_ids', '["o1","o2"]'::jsonb),
    jsonb_build_object('type', 'vote', 'id', poll, 'option_ids', '["o9"]'::jsonb),
    jsonb_build_object('type', 'close_poll', 'id', poll, 'is_closed', true),
    jsonb_build_object('type', 'assign', 'id', item, 'is_mine', true),
    jsonb_build_object('type', 'done', 'id', item, 'is_done', true),
    jsonb_build_object('type', 'delete', 'kind', 'expense', 'id', x1),
    jsonb_build_object('type', 'tournament', 'base', '2020-01-01T00:00:00Z', 'data', jsonb_build_object('id', t1, 'title', 'Otra', 'bracket', bracket)),
    jsonb_build_object('type', 'tournament', 'base', (select x.updated_at from public.hangout_tournaments x where x.id = t1),
      'data', jsonb_build_object('id', t1, 'title', 'Otra', 'bracket', jsonb_set(jsonb_set(bracket, '{matches,1}',
        '{"id":"r1m2","round":1,"home":"p2","away":"p3","home_score":2,"away_score":1,"winner":"p2"}'), '{players,0,name}', '"Cambiado"')))));
  select string_agg(coalesce(x ->> 'reason', 'ok'), ' ' order by position) into t from jsonb_array_elements(j) with ordinality y (x, position);
  assert t = 'ok hangout_not_found ok invalid_hangout invalid_hangout hangout_not_found ok ok hangout_not_found stale_hangout ok',
    'what a member may do: ' || t;
  assert (select x.title = 'Copa' and x.bracket_json -> 'players' = bracket -> 'players'
      and x.bracket_json -> 'matches' -> 1 ->> 'winner' = 'p2' from public.hangout_tournaments x where x.id = t1),
    'only the results change';
  perform set_config('request.jwt.claims', cc, true);
  j := public.push_hangout_changes(g, jsonb_build_array(
    jsonb_build_object('type', 'assign', 'id', item, 'is_mine', true), jsonb_build_object('type', 'assign', 'id', item, 'is_mine', false),
    jsonb_build_object('type', 'delete', 'kind', 'item', 'id', item), jsonb_build_object('type', 'assign', 'id', item2, 'is_mine', true)));
  assert j -> 0 ->> 'reason' = 'already_taken' and j -> 1 ->> 'reason' = 'already_taken' and j -> 3 ->> 'status' = 'ok'
    and exists (select 1 from public.hangout_bring_items i where i.id = item), 'nobody takes the item of another: ' || j::text;
  perform set_config('request.jwt.claims', ca, true);
  j := public.push_hangout_changes(g, jsonb_build_array(
    jsonb_build_object('type', 'close_poll', 'id', poll, 'is_closed', true), jsonb_build_object('type', 'vote', 'id', poll, 'option_ids', '["o1"]'::jsonb)));
  assert j -> 0 ->> 'status' = 'ok' and j -> 1 ->> 'reason' = 'voting_closed', 'closed: ' || j::text;

  -- Outside the group there is nothing, and leaving it ends everything at once.
  perform set_config('realtime.topic', 'hangouts:' || g, true);
  assert exists (select 1 from realtime.messages m where m.event = 'hangouts'), 'the group hears that something changed';
  failed := false;
  begin insert into realtime.messages (topic, extension, event, private) values ('hangouts:' || g, 'broadcast', 'x', true);
  exception when insufficient_privilege then failed := true; end;
  assert failed, 'only the server speaks there';
  delete from public.group_members where group_id = g and profile_id = c;
  foreach claims in array array[cc, ce] loop
    perform set_config('request.jwt.claims', claims, true);
    foreach t in array array['hangout_expenses', 'hangout_expense_shares', 'hangout_tournaments', 'hangout_polls',
      'hangout_poll_votes', 'hangout_bring_lists', 'hangout_bring_items'] loop
      execute format('select count(*) from public.%I', t) into n;
      assert n = 0, 'nothing outside the group: ' || t || ' ' || n;
    end loop;
    foreach stmt in array array[format('select public.get_hangouts(%L)', g), format('select public.push_hangout_changes(%L, ''[]'')', g)] loop
      message := '';
      begin execute stmt; exception when raise_exception then message := sqlerrm; end;
      assert message = 'group_not_found', 'refused: ' || stmt;
    end loop;
    assert not exists (select 1 from public.live_table_rooms x where x.group_id = g)
      and not exists (select 1 from public.live_table_members x where x.room_id = room), 'nor its tables';
    assert not exists (select 1 from realtime.messages), 'and nothing is heard';
  end loop;

  -- Tinder with the games of the app ---------------------------------------------
  perform set_config('request.jwt.claims', ca, true);
  room := public.create_tinder_room('live', array[a], '{}', '{"includeBuiltinParty": true}');
  select x.code into secret_code from public.tinder_rooms x where x.id = room;
  perform set_config('request.jwt.claims', cb, true);
  perform public.join_tinder_room(secret_code);
  perform set_config('request.jwt.claims', ca, true);
  perform public.start_tinder_room(room);
  assert jsonb_array_length(public.get_tinder_room_pool(room) -> 'games') = 8, 'the eight are in the pool';
  perform public.publish_tinder_deck(room, (select x.deck_version from public.tinder_rooms x where x.id = room),
    array['6a3eb0c5-0000-4000-8000-000000000001', '6a3eb0c5-0000-4000-8000-000000000008']::uuid[]);
  assert (select cardinality(x.deck_game_ids) from public.tinder_rooms x where x.id = room) = 2, 'and in the deck without a copy';
  room := public.create_tinder_room('live', array[a], '{}');
  select x.code into secret_code from public.tinder_rooms x where x.id = room;
  perform set_config('request.jwt.claims', cb, true);
  perform public.join_tinder_room(secret_code);
  perform set_config('request.jwt.claims', ca, true);
  perform public.start_tinder_room(room);
  perform public.publish_tinder_deck(room, (select x.deck_version from public.tinder_rooms x where x.id = room),
    array['6a3eb0c5-0000-4000-8000-000000000001']::uuid[]);
  assert (select cardinality(x.deck_game_ids) from public.tinder_rooms x where x.id = room) = 0, 'unless nobody asked for them';
  room := public.create_tinder_room('async', '{}', '{}', '{"includeBuiltinParty": true}');
  assert room is not null, 'they need no library';

  -- Claiming a ghost keeps H1 and takes its hangouts ---------------------------------
  secret_code := public.create_ghost_claim_code(ghost);
  perform set_config('request.jwt.claims', cc, true);
  -- C comes back to the group with the ghost.
  perform public.claim_ghost_profile(secret_code);
  assert (select s2.amount_cents = 500 from public.hangout_expense_shares s2 where s2.expense_id = x1 and s2.profile_id = c)
    and (select x.bracket_json -> 'players' -> 2 ->> 'profile_id' = c::text from public.hangout_tournaments x where x.id = t1),
    'its debts and matches are now of C';
  perform set_config('request.jwt.claims', cb, true);
  ghost := public.create_ghost_profile('Primo ' || s, g);
  bracket := jsonb_set(jsonb_set(bracket, '{players,2}', jsonb_build_object('id', 'p3', 'profile_id', ghost, 'name', 'Primo')),
    '{players,0}', jsonb_build_object('id', 'p1', 'profile_id', d, 'name', 'D'));
  j := public.push_hangout_changes(g, jsonb_build_array(
    jsonb_build_object('type', 'expense', 'data', jsonb_build_object('id', x3, 'title', 'Cine', 'category', 'hangout',
      'kind', 'expense', 'amount_cents', 200, 'split', 'equal', 'spent_at', now(), 'paid_by', jsonb_build_object('profile_id', ghost, 'name', 'x'),
      'shares', jsonb_build_array(jsonb_build_object('profile_id', d, 'name', 'D', 'amount_cents', 100),
        jsonb_build_object('profile_id', ghost, 'name', 'x', 'amount_cents', 100)))),
    jsonb_build_object('type', 'tournament', 'data', jsonb_build_object('id', x2, 'title', 'Otra copa', 'bracket', bracket))));
  assert j -> 0 ->> 'status' = 'ok' and j -> 1 ->> 'status' = 'ok', 'saved: ' || j::text;
  secret_code := public.create_ghost_claim_code(ghost);
  perform set_config('request.jwt.claims', ca, true);
  delete from public.group_members where group_id = g and profile_id = b;
  perform set_config('request.jwt.claims', cd, true);
  message := '';
  begin perform public.claim_ghost_profile(secret_code); exception when raise_exception then message := sqlerrm; end;
  assert message = 'invalid_claim_code', 'H1 holds: ' || message;
  perform set_config('request.jwt.claims', ca, true);
  select x.invite_code into invite from public.groups x where x.id = g;
  perform set_config('request.jwt.claims', cb, true);
  perform public.join_group_by_code(invite);
  secret_code := public.create_ghost_claim_code(ghost);
  perform set_config('request.jwt.claims', cd, true);
  perform public.claim_ghost_profile(secret_code);
  assert (select x.payer_guest_name = 'Primo ' || s from public.hangout_expenses x where x.id = x3)
    and (select count(*) = 2 and count(s2.profile_id) = 1 from public.hangout_expense_shares s2 where s2.expense_id = x3)
    and (select x.bracket_json -> 'players' -> 2 ->> 'name' = 'Primo ' || s and x.bracket_json -> 'players' -> 2 ->> 'profile_id' is null
      from public.hangout_tournaments x where x.id = x2),
    'two people in one expense stay two people';

  -- Export and deletion ---------------------------------------------------------------
  perform set_config('request.jwt.claims', ca, true);
  j := public.export_my_data();
  assert (j ->> 'schema_version')::int >= 5 and jsonb_array_length(j -> 'party_packs') = 4
    and jsonb_array_length(j -> 'hangout_expenses') = 1 and jsonb_array_length(j -> 'hangout_tournaments') = 1
    and jsonb_array_length(j -> 'hangout_polls') = 1 and jsonb_array_length(j -> 'hangout_lists') = 1
    and jsonb_array_length(j -> 'live_tables') >= 1 and j ? 'play_sessions' and j ? 'library_items', 'the export has everything: ' || (select string_agg(k, ' ') from jsonb_object_keys(j) k);
  t := (j -> 'hangout_expenses')::text || (j -> 'hangout_tournaments')::text || (j -> 'hangout_polls')::text || (j -> 'live_tables')::text;
  assert t not like '%' || b || '%' and t not like '%1500%' and j::text not like '%secret%', 'and nothing of the others';
  perform set_config('request.jwt.claims', cb, true);
  perform public.delete_my_account();
  perform set_config('role', 'postgres', true);
  assert (select s2.guest_name like 'Persona eliminada %' and s2.amount_cents = 1500 and s2.settled_at is not null
      from public.hangout_expense_shares s2 where s2.expense_id = x1 and s2.profile_id is null)
    and (select sum(s2.amount_cents) = 3000 from public.hangout_expense_shares s2 where s2.expense_id = x1)
    and (select x.bracket_json -> 'players' -> 1 ->> 'profile_id' is null and x.bracket_json::text not like '%"B"%'
      from public.hangout_tournaments x where x.id = t1), 'the accounts still add up without the person';
  assert not exists (select 1 from public.live_table_rooms x where x.host_profile_id = b)
    and not exists (select 1 from public.live_table_members x where x.profile_id = b)
    and not exists (select 1 from public.hangout_poll_votes x where x.profile_id = b)
    and not exists (select 1 from public.hangout_bring_items x where x.assigned_profile_id = b)
    and (select x.created_by_profile_id is null from public.hangout_expenses x where x.id = x3), 'nothing is left of B';
  -- A owns the group: everything in it goes along.
  perform set_config('role', 'authenticated', true), set_config('request.jwt.claims', cd, true);
  perform public.save_party_pack(jsonb_build_object('id', x3, 'game_type', 'mimica', 'title', 'De D', 'age_tier', 'kids',
    'words', words, 'visibility', 'group', 'owner_group_id', g));
  perform set_config('request.jwt.claims', ca, true);
  perform public.delete_my_account();
  perform set_config('role', 'postgres', true);
  assert not exists (select 1 from public.party_word_packs x where x.owner_user_id = a or x.owner_group_id = g)
    and not exists (select 1 from public.live_table_rooms x where x.host_profile_id = a or x.group_id = g)
    and not exists (select 1 from public.hangout_expenses x where x.group_id = g)
    and not exists (select 1 from public.hangout_expense_shares x where x.expense_id in (x1, x3))
    and not exists (select 1 from public.hangout_tournaments x where x.group_id = g)
    and not exists (select 1 from public.hangout_polls x where x.group_id = g)
    and not exists (select 1 from public.hangout_bring_lists x where x.group_id = g)
    and not exists (select 1 from public.hangout_bring_items x where x.list_id = list), 'nothing is left of the group';
  assert (select x.visibility = 'private' and x.owner_group_id is null from public.party_word_packs x where x.id = x3),
    'but the pack of D is still of D';
end;
$$;

select 'RLS_VERIFY_OK' as result;

rollback;
