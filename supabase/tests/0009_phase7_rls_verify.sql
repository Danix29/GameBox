-- RLS verification for Phase 7: playlists of each game and the daily count of photo scans.
-- Runs with simulated authenticated roles and always rolls back. Success prints RLS_VERIFY_OK.
begin;

do $$
declare
  ua uuid := gen_random_uuid(); ub uuid := gen_random_uuid(); uc uuid := gen_random_uuid();
  ud uuid := gen_random_uuid(); ue uuid := gen_random_uuid();
  a uuid; b uuid; c uuid; d uuid; e uuid; ghost uuid;
  ca text; cb text; cc text; cd text; ce text;
  s text := substr(replace(gen_random_uuid()::text, '-', ''), 1, 8);
  g uuid; invite text; secret_code text; claims text;
  game uuid; game2 uuid; mine uuid := gen_random_uuid();
  song jsonb := '{"provider":"youtube","external_id":"dQw4w9WgXcQ","title":"<b>Tema</b>","channel_or_artist":"Canal","duration_sec":212}';
  songs jsonb; list_id uuid; group_list uuid; shared uuid; again uuid;
  n int; t text; j jsonb; bad jsonb; failed boolean; stmt text; message text; sample record;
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
  update public.profiles set birth_year = extract(year from now())::int - 15 where id = e;
  songs := jsonb_build_array(song, song || '{"external_id":"abcdefghijk","title":"Dos","duration_sec":null}');

  -- Structure ---------------------------------------------------------------
  foreach t in array array['game_playlists', 'game_playlist_tracks'] loop
    assert (select relrowsecurity from pg_class where oid = ('public.' || t)::regclass), 'RLS on ' || t;
    assert not has_any_column_privilege('anon', 'public.' || t, 'select, insert, update')
      and not has_table_privilege('anon', 'public.' || t, 'delete'), 'nothing for anon on ' || t;
    assert not has_table_privilege('authenticated', 'public.' || t, 'delete')
      and not has_any_column_privilege('authenticated', 'public.' || t, 'insert, update'), 'read only: ' || t;
  end loop;
  foreach t in array array['daily_usage', 'daily_limits'] loop
    assert (select relrowsecurity from pg_class where oid = ('private.' || t)::regclass)
      and not has_any_column_privilege('authenticated', 'private.' || t, 'select, insert, update')
      and not has_any_column_privilege('anon', 'private.' || t, 'select, insert, update'), 'closed: ' || t;
  end loop;
  n := 0;
  for sample in
    select p.oid, p.oid::regprocedure::text as signature, p.prosecdef, p.proconfig, p.proacl
    from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.proname in (
      'register_shelf_scan', 'my_game_playlist_ids', 'get_game_playlists', 'save_game_playlist',
      'delete_game_playlist', 'cache_default_playlist', 'admin_merge_games', 'claim_ghost_profile',
      'export_my_data')
  loop
    n := n + 1;
    assert sample.prosecdef and sample.proconfig::text like '%search_path=public%'
      and has_function_privilege('authenticated', sample.oid, 'execute')
      and not has_function_privilege('anon', sample.oid, 'execute')
      and not exists (select 1 from aclexplode(sample.proacl) x where x.grantee = 0),
      'definer, pinned, only for authenticated: ' || sample.signature;
  end loop;
  assert n = 9, 'every public function is here: ' || n;
  assert not exists (
    select 1 from pg_proc p where p.pronamespace = 'private'::regnamespace and (
      has_function_privilege('authenticated', p.oid, 'execute')
      or has_function_privilege('anon', p.oid, 'execute')
      or p.proconfig::text not like '%search_path=public%' or p.proconfig is null)
  ), 'private functions are closed and pinned';
  assert not exists (
    select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace
      and (p.proname <> 'keepalive' and has_function_privilege('anon', p.oid, 'execute')
        or p.prosecdef and coalesce(p.proconfig::text, '') not like '%search_path=public%')
  ), 'anon runs keepalive and nothing else, and every definer is pinned';

  -- The table itself refuses what an RPC could let through --------------------
  game := (select x.id from public.games x where x.external_ids ->> 'builtin_slug' = 'tabu');
  foreach stmt in array array[
    'insert into public.game_playlists (game_id) values ($1)',
    'insert into public.game_playlists (game_id, is_default_cache, owner_user_id) values ($1, true, $2)',
    'insert into public.game_playlists (game_id, owner_user_id, spotify_url) values ($1, $2, ''javascript:alert(1)'')',
    'insert into public.game_playlists (game_id, owner_user_id, spotify_url) values ($1, $2, ''https://open.spotify.com.evil.example/playlist/37i9dQZF1DXcBWIGoYBM5M'')',
    'insert into public.game_playlists (game_id, owner_user_id, youtube_music_url) values ($1, $2, ''data:text/html,x'')',
    'insert into public.game_playlists (game_id, owner_user_id, youtube_music_url) values ($1, $2, ''https://evil.example/https://music.youtube.com/watch?v=dQw4w9WgXcQ'')',
    'insert into public.game_playlists (game_id, owner_user_id, melodice_slug) values ($1, $2, ''../../x'')'
  ] loop
    failed := false;
    begin execute stmt using game, a; exception when check_violation then failed := true; end;
    assert failed, 'refused: ' || stmt;
  end loop;

  -- anon ---------------------------------------------------------------------
  perform set_config('request.jwt.claims', '{"role":"anon"}', true), set_config('role', 'anon', true);
  foreach stmt in array array[
    'select id from public.game_playlists', 'select id from public.game_playlist_tracks',
    'select public.register_shelf_scan()', 'select public.get_game_playlists(gen_random_uuid())',
    'select public.save_game_playlist(''{}'')', 'select public.cache_default_playlist(gen_random_uuid(), ''[]'')',
    'select public.delete_game_playlist(gen_random_uuid())', 'select * from private.daily_usage'
  ] loop
    failed := false;
    begin execute stmt; exception when insufficient_privilege then failed := true; end;
    assert failed, 'anon denied: ' || stmt;
  end loop;

  -- A and B are friends; A, B and D share a group; D is no friend of A; C knows nobody.
  perform set_config('role', 'authenticated', true), set_config('request.jwt.claims', ca, true);
  perform public.request_friendship(b);
  select x.id, x.invite_code into g, invite from public.create_group('Casa ' || s) x;
  ghost := public.create_ghost_profile('Abuela ' || s, g);
  perform set_config('request.jwt.claims', cb, true);
  perform public.request_friendship(a), public.join_group_by_code(invite);
  perform set_config('request.jwt.claims', cd, true);
  perform public.join_group_by_code(invite);

  perform set_config('request.jwt.claims', ca, true);
  game := public.upsert_canonical_game(jsonb_build_object('kind', 'board', 'title', 'Juego ' || s,
    'external_ids', jsonb_build_object('bgg_id', '99' || lpad((random() * 9999999)::int::text, 7, '0'))));
  game2 := public.upsert_canonical_game(jsonb_build_object('kind', 'board', 'title', 'Otro ' || s,
    'external_ids', jsonb_build_object('bgg_id', '98' || lpad((random() * 9999999)::int::text, 7, '0'))));
  -- A game that only A can see.
  perform public.push_library_changes(jsonb_build_array(
    jsonb_build_object('id', mine, 'kind', 'board', 'title', 'Secreto ' || s, 'description', '')), '[]');

  -- Playlists of a person ----------------------------------------------------
  list_id := public.save_game_playlist(jsonb_build_object('game_id', game, 'title', ' Noche ', 'visibility', 'friends',
    'spotify_url', 'https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M',
    'youtube_music_url', 'https://www.youtube.com/playlist?list=PLabcdefghijklmnop',
    'melodice_slug', 'catan-1995', 'owner_user_id', b, 'is_default_cache', true, 'tracks', songs));
  assert (select x.owner_user_id = a and not x.is_default_cache and x.title = 'Noche' from public.game_playlists x
    where x.id = list_id), 'nobody signs with the name of another, nor writes the shared one';
  j := public.get_game_playlists(game);
  assert jsonb_array_length(j) = 1 and j #>> '{0,source}' = 'mine' and jsonb_array_length(j #> '{0,tracks}') = 2
    and j #>> '{0,tracks,0,title}' = '<b>Tema</b>' and j #>> '{0,tracks,1,external_id}' = 'abcdefghijk', 'in order, as text';
  assert public.save_game_playlist(jsonb_build_object('game_id', game, 'visibility', 'friends',
    'tracks', jsonb_build_array(songs -> 1, songs -> 0))) = list_id, 'saving again edits the same one';
  assert public.get_game_playlists(game) #>> '{0,tracks,0,external_id}' = 'abcdefghijk', 'and moves the songs';

  foreach bad in array array[
    jsonb_build_array(song || '{"external_id":"short"}'), jsonb_build_array(song || '{"external_id":"abc\"onload=x"}'),
    jsonb_build_array(song || '{"provider":"evil"}'), jsonb_build_array(song || '{"provider":"spotify"}'),
    jsonb_build_array(song || '{"title":" "}'), jsonb_build_array(song - 'title'),
    jsonb_build_array(song || '{"duration_sec":0}'), jsonb_build_array(song || '{"duration_sec":"x"}'),
    jsonb_build_array(song, song), '[5]'::jsonb, '{}'::jsonb, 'null'::jsonb,
    (select jsonb_agg(song || jsonb_build_object('external_id', 'song' || lpad(i::text, 7, '0'))) from generate_series(1, 101) i)
  ] loop
    message := '';
    begin perform public.save_game_playlist(jsonb_build_object('game_id', game, 'tracks', bad));
    exception when others then message := sqlerrm; end;
    assert message = 'invalid_playlist', 'refused: ' || left(bad::text, 80) || ' ' || message;
  end loop;
  foreach bad in array array[
    '{"spotify_url":"javascript:alert(1)"}'::jsonb, '{"youtube_music_url":"https://youtu.be/x"}', '{"visibility":"public"}',
    '{"melodice_slug":"a/b"}', jsonb_build_object('title', repeat('x', 81))
  ] loop
    message := '';
    begin perform public.save_game_playlist(jsonb_build_object('game_id', game, 'tracks', songs) || bad);
    exception when others then message := sqlerrm; end;
    assert message = 'invalid_playlist', 'refused: ' || bad::text || ' ' || message;
  end loop;
  assert jsonb_array_length(public.get_game_playlists(game) #> '{0,tracks}') = 2, 'a refusal leaves the list as it was';

  perform set_config('request.jwt.claims', cb, true);
  assert public.get_game_playlists(game) #>> '{0,source}' = 'friend' and (select count(*) = 1 from public.game_playlists)
    and (select count(*) = 2 from public.game_playlist_tracks), 'a friend listens';
  perform public.delete_game_playlist(list_id);
  assert (select count(*) = 1 from public.game_playlists), 'but does not delete';
  foreach claims in array array[cc, cd] loop
    perform set_config('request.jwt.claims', claims, true);
    assert public.get_game_playlists(game) = '[]'::jsonb and not exists (select 1 from public.game_playlists)
      and not exists (select 1 from public.game_playlist_tracks), 'others see nothing';
  end loop;

  -- `group`, then `private`, then a block.
  perform set_config('request.jwt.claims', ca, true);
  perform public.save_game_playlist(jsonb_build_object('game_id', game, 'visibility', 'group', 'tracks', songs));
  perform set_config('request.jwt.claims', cd, true);
  assert jsonb_array_length(public.get_game_playlists(game)) = 1, 'the people of my groups listen';
  perform set_config('request.jwt.claims', ca, true);
  perform public.save_game_playlist(jsonb_build_object('game_id', game, 'visibility', 'private', 'tracks', songs));
  foreach claims in array array[cb, cc, cd] loop
    perform set_config('request.jwt.claims', claims, true);
    assert public.get_game_playlists(game) = '[]'::jsonb and not exists (select 1 from public.game_playlist_tracks),
      'private is private';
  end loop;
  perform set_config('request.jwt.claims', ca, true);
  perform public.save_game_playlist(jsonb_build_object('game_id', game, 'visibility', 'group', 'tracks', songs));
  perform public.save_game_playlist(jsonb_build_object('game_id', mine, 'visibility', 'friends', 'tracks', songs));
  perform set_config('request.jwt.claims', cb, true);
  assert public.get_game_playlists(mine) = '[]'::jsonb, 'a list does not reveal a game that is hidden';
  foreach stmt in array array['save_game_playlist(jsonb_build_object(''game_id'', $1, ''tracks'', $2))', 'cache_default_playlist($1, $2)'] loop
    message := '';
    begin execute 'select public.' || stmt using mine, songs; exception when others then message := sqlerrm; end;
    assert message = 'game_not_found', 'no music for a game I cannot see: ' || message;
  end loop;
  perform set_config('request.jwt.claims', cd, true);
  perform public.block_profile(a);
  assert public.get_game_playlists(game) = '[]'::jsonb, 'blocking cuts it';
  perform set_config('request.jwt.claims', ca, true);
  assert jsonb_array_length(public.get_game_playlists(game)) = 1, 'not for the owner';
  perform set_config('request.jwt.claims', cd, true);
  perform public.save_game_playlist(jsonb_build_object('game_id', game2, 'visibility', 'group', 'tracks', songs));
  perform set_config('request.jwt.claims', ca, true);
  assert public.get_game_playlists(game2) = '[]'::jsonb, 'and in the other direction too';

  -- Playlists of a group -----------------------------------------------------
  perform set_config('request.jwt.claims', cb, true);
  group_list := public.save_game_playlist(jsonb_build_object('game_id', game, 'owner_group_id', g, 'visibility', 'private', 'tracks', songs));
  assert (select x.visibility = 'group' and x.owner_user_id is null from public.game_playlists x where x.id = group_list),
    'always for the whole group';
  perform set_config('request.jwt.claims', cc, true);
  message := '';
  begin perform public.save_game_playlist(jsonb_build_object('game_id', game, 'owner_group_id', g, 'tracks', '[]'::jsonb));
  exception when others then message := sqlerrm; end;
  assert message = 'group_not_found' and public.get_game_playlists(game) = '[]'::jsonb, 'an outsider neither reads nor writes';
  perform public.delete_game_playlist(group_list);
  perform set_config('request.jwt.claims', cd, true);
  assert public.save_game_playlist(jsonb_build_object('game_id', game, 'owner_group_id', g, 'tracks', jsonb_build_array(song))) = group_list,
    'any member edits it';
  assert jsonb_array_length(public.get_game_playlists(game) #> '{0,tracks}') = 1, 'and the rest hears it';
  perform set_config('request.jwt.claims', ca, true);
  delete from public.group_members m where m.group_id = g and m.profile_id = d;
  perform set_config('request.jwt.claims', cd, true);
  assert public.get_game_playlists(game) = '[]'::jsonb and not exists (
    select 1 from public.game_playlists x where x.id = group_list), 'expelled, it is over at once';
  message := '';
  begin perform public.save_game_playlist(jsonb_build_object('game_id', game, 'owner_group_id', g, 'tracks', songs));
  exception when others then message := sqlerrm; end;
  assert message = 'group_not_found', 'also for writing';

  -- Shared cache -------------------------------------------------------------
  perform set_config('request.jwt.claims', cc, true);
  shared := public.cache_default_playlist(game, songs);
  j := public.get_game_playlists(game);
  assert j #>> '{0,source}' = 'shared' and j #>> '{0,owner_name}' is null, 'and nobody knows who found it';
  perform set_config('request.jwt.claims', cd, true);
  again := public.cache_default_playlist(game, jsonb_build_array(song || '{"external_id":"vandalvanda","title":"Vandalismo"}'));
  assert again = shared and public.get_game_playlists(game)::text not like '%Vandalismo%', 'the first one stays';
  perform public.delete_game_playlist(shared);
  assert jsonb_array_length(public.get_game_playlists(game)) = 1, 'nobody deletes it';
  foreach bad in array array['[]'::jsonb, 'null', jsonb_build_array(song || '{"provider":"spotify","external_id":"37i9dQZF1DXcBWIGoYBM5M"}'),
    jsonb_build_array(song || '{"external_id":"x"}')] loop
    message := '';
    begin perform public.cache_default_playlist(game2, bad); exception when others then message := sqlerrm; end;
    assert message = 'invalid_playlist', 'refused: ' || bad::text;
  end loop;
  assert not exists (select 1 from public.game_playlists x where x.game_id = game2 and x.is_default_cache), 'and nothing half saved';

  perform set_config('role', 'postgres', true);
  update public.game_playlists set created_at = now() - interval '26 days' where id = shared;
  perform set_config('role', 'authenticated', true);
  assert public.get_game_playlists(game) = '[]'::jsonb and not exists (
    select 1 from public.game_playlists x where x.id = shared), 'YouTube data expires';
  assert public.cache_default_playlist(game, songs) <> shared, 'and is looked up again';
  perform set_config('role', 'postgres', true);
  assert not exists (select 1 from public.game_playlists x where x.id = shared), 'the old one is gone';
  update public.game_playlists set created_at = now() - interval '26 days' where game_id = game and is_default_cache;
  perform set_config('request.jwt.claims', '{"role":"anon"}', true), set_config('role', 'anon', true);
  assert public.keepalive() = 'ok', 'anon keepalive';
  perform set_config('role', 'postgres', true);
  assert not exists (select 1 from public.game_playlists x where x.game_id = game and x.is_default_cache)
    and exists (select 1 from public.game_playlists x where x.id = group_list), 'sweeps the cache and nothing else';
  update private.daily_usage set used = 40 where profile_id = d and kind = 'playlist_cache';
  perform set_config('role', 'authenticated', true), set_config('request.jwt.claims', cd, true);
  message := '';
  begin perform public.cache_default_playlist(game, songs); exception when others then message := sqlerrm; end;
  assert message = 'too_many_playlists', 'nobody fills the shared cache alone: ' || message;

  -- Photo scans --------------------------------------------------------------
  perform set_config('request.jwt.claims', cc, true);
  for n in 1..15 loop
    j := public.register_shelf_scan();
    assert (j ->> 'allowed')::boolean and (j ->> 'used')::int = n and (j ->> 'limit')::int = 15, 'free scans: ' || j::text;
  end loop;
  j := public.register_shelf_scan();
  assert j = '{"allowed":false,"used":15,"limit":15,"can_bypass":true}'::jsonb, 'then it asks: ' || j::text;
  j := public.register_shelf_scan(true);
  assert (j ->> 'allowed')::boolean and (j ->> 'used')::int = 16, 'and goes on if I say so';
  perform set_config('role', 'postgres', true);
  update private.daily_usage set used = 59 where profile_id = c and kind = 'shelf_scan';
  perform set_config('role', 'authenticated', true);
  assert (public.register_shelf_scan(true) ->> 'allowed')::boolean, 'the last one';
  j := public.register_shelf_scan(true);
  assert j = '{"allowed":false,"used":60,"limit":60,"can_bypass":false}'::jsonb, 'nobody jumps the hard limit: ' || j::text;
  perform set_config('role', 'postgres', true);
  update private.daily_usage set day = day - 1 where profile_id = c;
  update private.daily_limits set soft_limit = 1 where kind = 'shelf_scan';
  perform set_config('role', 'authenticated', true);
  assert (public.register_shelf_scan() ->> 'used')::int = 1 and not (public.register_shelf_scan() ->> 'allowed')::boolean,
    'every day starts again, and the limits can be changed';
  perform set_config('request.jwt.claims', ce, true);
  message := '';
  begin perform public.register_shelf_scan(true); exception when others then message := sqlerrm; end;
  assert message = 'adults_only', 'the terms of the provider leave minors out';

  -- Merging games, claiming a ghost, export and deletion ----------------------
  perform set_config('role', 'postgres', true);
  update public.profiles set is_admin = true where id = c;
  insert into public.game_playlists (game_id, owner_user_id) values (game2, ghost);
  perform set_config('role', 'authenticated', true), set_config('request.jwt.claims', cc, true);
  perform public.cache_default_playlist(game2, songs);
  perform public.admin_merge_games(game2, game);
  perform set_config('role', 'postgres', true);
  assert (select count(*) = 3 from public.game_playlists x where x.game_id = game and x.id not in (list_id, group_list)),
    'the music moves with the game';
  perform set_config('role', 'authenticated', true), set_config('request.jwt.claims', ca, true);
  secret_code := public.create_ghost_claim_code(ghost);
  perform set_config('request.jwt.claims', cc, true);
  perform public.claim_ghost_profile(secret_code);
  assert exists (select 1 from public.game_playlists x where x.owner_user_id = c), 'and with the ghost';
  -- H1: a code issued before leaving the group is worth nothing.
  perform set_config('request.jwt.claims', cb, true);
  ghost := public.create_ghost_profile('Primo ' || s, g);
  secret_code := public.create_ghost_claim_code(ghost);
  perform set_config('request.jwt.claims', ca, true);
  delete from public.group_members m where m.group_id = g and m.profile_id = b;
  perform set_config('request.jwt.claims', cd, true);
  message := '';
  begin perform public.claim_ghost_profile(secret_code); exception when others then message := sqlerrm; end;
  assert message = 'invalid_claim_code', 'H1 is still closed: ' || message;

  perform set_config('request.jwt.claims', ca, true);
  j := public.export_my_data();
  assert (j ->> 'schema_version')::int = 6 and jsonb_array_length(j -> 'game_playlists') = 2
    and j -> 'game_playlists' #>> '{0,tracks,0,title}' = '<b>Tema</b>' and j ? 'party_packs' and j ? 'library_items'
    and j ? 'daily_usage', 'the export has my music';
  assert not exists (select 1 from jsonb_array_elements(j -> 'game_playlists') x (p)
    where (x.p ->> 'id')::uuid = group_list), 'and not that of the group';
  perform public.delete_my_account();
  perform set_config('request.jwt.claims', cc, true);
  perform public.delete_my_account();
  perform set_config('role', 'postgres', true);
  assert not exists (select 1 from public.game_playlists x where x.owner_user_id in (a, c) or x.owner_group_id = g)
    and not exists (select 1 from public.game_playlist_tracks x where x.playlist_id in (list_id, group_list))
    and not exists (select 1 from private.daily_usage x where x.profile_id in (a, c)), 'nothing is left';
  assert exists (select 1 from public.game_playlists x where x.is_default_cache and x.game_id = game)
    and exists (select 1 from public.game_playlists x where x.owner_user_id = d), 'but the rest is still there';
end;
$$;

select 'RLS_VERIFY_OK' as result;

rollback;
