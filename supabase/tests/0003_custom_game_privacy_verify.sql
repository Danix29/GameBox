-- Privacy of custom games: only their creator decides which libraries show them, and hiding
-- one hides it at once. Always rolls back. Success prints RLS_VERIFY_OK.
begin;

do $$
declare
  ua uuid := gen_random_uuid(); ub uuid := gen_random_uuid(); uc uuid := gen_random_uuid();
  a uuid; b uuid; c uuid;
  ca text; cb text; cc text;
  s text := substr(replace(gen_random_uuid()::text, '-', ''), 1, 8);
  g uuid; code text; canonical uuid;
  base uuid := gen_random_uuid(); child uuid := gen_random_uuid(); own uuid := gen_random_uuid();
  i_base uuid := gen_random_uuid(); i_child uuid := gen_random_uuid(); i_shelf uuid := gen_random_uuid();
  cover text; shelf jsonb;
  n int; t text; j jsonb; r jsonb;
begin
  insert into auth.users (id, email, raw_user_meta_data) values
    (ua, 'a_' || s || '@rls.test', jsonb_build_object('username', 'a_' || s)),
    (ub, 'b_' || s || '@rls.test', jsonb_build_object('username', 'b_' || s)),
    (uc, 'c_' || s || '@rls.test', jsonb_build_object('username', 'c_' || s));
  select id into a from public.profiles where auth_user_id = ua;
  select id into b from public.profiles where auth_user_id = ub;
  select id into c from public.profiles where auth_user_id = uc;
  ca := json_build_object('sub', ua, 'role', 'authenticated');
  cb := json_build_object('sub', ub, 'role', 'authenticated');
  cc := json_build_object('sub', uc, 'role', 'authenticated');
  cover := 'manual-covers/' || a || '/' || base || '.webp';

  assert not has_function_privilege('authenticated', 'private.can_use_game(uuid)', 'execute')
    and not has_function_privilege('anon', 'private.can_use_game(uuid)', 'execute'),
    'the new function is closed';

  -- A and B are friends and share a group. C is a friend of B and a stranger to A.
  perform set_config('role', 'authenticated', true), set_config('request.jwt.claims', ca, true);
  perform public.request_friendship(b);
  select x.id, x.invite_code into g, code from public.create_group('Casa ' || s) x;
  perform set_config('request.jwt.claims', cc, true);
  perform public.request_friendship(b);
  perform set_config('request.jwt.claims', cb, true);
  perform public.request_friendship(a);
  perform public.request_friendship(c);
  perform public.join_group_by_code(code);

  -- A shares an expansion of a private base game.
  perform set_config('request.jwt.claims', ca, true);
  r := public.push_library_changes(
    jsonb_build_array(
      jsonb_build_object('id', base, 'kind', 'board', 'title', 'Base ' || s, 'cover_url', cover,
        'description', 'Texto base'),
      jsonb_build_object('id', child, 'kind', 'board', 'title', 'Extra ' || s, 'parent_game_id', base)),
    jsonb_build_array(
      jsonb_build_object('id', i_base, 'owner_user_id', a, 'game_id', base, 'platform_id', 'other',
        'status', 'playing', 'visibility', 'private'),
      jsonb_build_object('id', i_child, 'owner_user_id', a, 'game_id', child, 'platform_id', 'other',
        'status', 'playing', 'visibility', 'friends')));
  assert r::text not like '%rejected%', 'creators use their own games, also as base game';
  insert into storage.objects (bucket_id, name) values ('manual-covers', substr(cover, 15));
  assert jsonb_array_length(public.get_library_delta() -> 'games') = 2, 'the creator gets both';

  perform set_config('request.jwt.claims', cb, true);
  j := public.list_profile_library(a);
  assert jsonb_array_length(j -> 'games') = 1 and j #>> '{games,0,id}' = child::text
    and j::text not like '%Texto base%', 'a shared expansion does not reveal its private base game';

  -- B can look at a shared custom game but not build on it.
  r := public.push_library_changes(
    jsonb_build_array(jsonb_build_object('id', own, 'kind', 'board', 'title', 'Propio ' || s)),
    jsonb_build_array(
      jsonb_build_object('id', gen_random_uuid(), 'owner_user_id', b, 'game_id', child,
        'platform_id', 'other', 'status', 'playing'),
      jsonb_build_object('id', gen_random_uuid(), 'owner_group_id', g, 'game_id', child,
        'platform_id', 'other', 'status', 'playing'),
      jsonb_build_object('id', gen_random_uuid(), 'owner_user_id', b, 'game_id', own,
        'platform_id', 'other', 'status', 'playing')));
  select string_agg(coalesce(e ->> 'reason', e ->> 'status'), ',' order by o) into t
  from jsonb_array_elements(r) with ordinality x(e, o);
  assert t = 'ok,game_not_found,game_not_found,ok', 'only creators reuse: ' || t;
  canonical := public.upsert_canonical_game(jsonb_build_object('kind', 'board', 'title', 'Comun ' || s,
    'external_ids', jsonb_build_object('bgg_id', (100000000 + floor(random() * 899999999))::bigint::text)));

  -- The creator puts it on the shelf. Mates manage the item but do not decide who sees the game.
  perform set_config('request.jwt.claims', ca, true);
  shelf := jsonb_build_object('id', i_shelf, 'owner_group_id', g, 'game_id', base,
    'platform_id', 'other', 'status', 'owned_physical');
  assert public.push_library_changes('[]', jsonb_build_array(shelf)) #>> '{0,status}' = 'ok',
    'the creator shares with the group';
  perform set_config('request.jwt.claims', cb, true);
  assert public.push_library_changes('[]', jsonb_build_array(shelf || '{"status":"backlog"}'))
    #>> '{0,status}' = 'ok', 'a mate edits the shelf item';
  select count(*) into n from storage.objects where bucket_id = 'manual-covers';
  assert n = 1 and public.get_library_delta()::text like '%Texto base%', 'the group sees the game';
  assert public.push_library_changes(jsonb_build_array(jsonb_build_object('id', gen_random_uuid(),
    'kind', 'board', 'title', 'Hijo', 'parent_game_id', base))) #>> '{0,reason}' = 'invalid_parent_game',
    'a visible game of someone else cannot be a base game';

  -- Removed from the shelf: gone for the group, by any path.
  perform set_config('request.jwt.claims', ca, true);
  perform public.push_library_changes(
    jsonb_build_array(jsonb_build_object('id', base, 'kind', 'board', 'title', 'Oculto ' || s,
      'cover_url', cover, 'description', 'Texto nuevo')),
    jsonb_build_array(shelf || jsonb_build_object('deleted_at', now())));
  perform set_config('request.jwt.claims', cb, true);
  select count(*) into n from public.games where id = base;
  assert n = 0, 'a removed shelf item no longer shows its custom game';
  select count(*) into n from public.game_translations where game_id = base;
  assert n = 0, 'nor its description';
  select count(*) into n from storage.objects where bucket_id = 'manual-covers';
  assert n = 0, 'nor its cover';
  j := public.get_library_delta(now() - interval '1 day');
  assert j #>> '{items,0,deleted_at}' is not null or j #>> '{items,1,deleted_at}' is not null,
    'the delta still carries the removal';
  assert j::text not like '%Oculto%' and j::text not like '%Texto nuevo%', 'without the hidden game';
  assert public.push_library_changes('[]', jsonb_build_array(shelf)) #>> '{0,reason}' = 'game_not_found',
    'a mate cannot bring the item back';

  -- Shared games keep working as before, including undoing a removal.
  shelf := shelf || jsonb_build_object('id', gen_random_uuid(), 'game_id', canonical);
  r := public.push_library_changes('[]', jsonb_build_array(
    shelf, shelf || jsonb_build_object('deleted_at', now()), shelf));
  assert r::text not like '%rejected%', 'shared games are for everyone';

  -- Private and blocked: nothing left for B or for B's friends.
  perform set_config('request.jwt.claims', ca, true);
  perform public.push_library_changes('[]', jsonb_build_array(jsonb_build_object('id', i_child,
    'owner_user_id', a, 'game_id', child, 'platform_id', 'other', 'status', 'playing',
    'visibility', 'private')));
  perform public.block_profile(b);
  perform set_config('request.jwt.claims', cb, true);
  select count(*) into n from public.games where id in (base, child);
  assert n = 0 and public.get_library_delta()::text not like '%Extra ' || s || '%',
    'private and blocked games are gone for B';
  perform set_config('request.jwt.claims', cc, true);
  j := public.list_profile_library(b);
  assert jsonb_array_length(j -> 'games') = 1 and j #>> '{games,0,id}' = own::text,
    'a stranger to the creator only sees what B created';
end;
$$;

select 'RLS_VERIFY_OK' as result;
rollback;
