-- RLS verification for Phase 2: the two recommender helpers. Runs with simulated
-- authenticated roles and always rolls back. Success prints RLS_VERIFY_OK.
begin;

do $$
declare
  ua uuid := gen_random_uuid(); ub uuid := gen_random_uuid(); uc uuid := gen_random_uuid();
  ud uuid := gen_random_uuid(); ue uuid := gen_random_uuid();
  a uuid; b uuid; c uuid; d uuid; e uuid;
  ca text; cb text; cc text; cd text; ce text;
  s text := substr(replace(gen_random_uuid()::text, '-', ''), 1, 8);
  this_year int := extract(year from now())::int;
  g uuid; g_other uuid; code text; ghost uuid; foreign_ghost uuid;
  shared_game uuid; hidden_base uuid := gen_random_uuid(); custom_shared uuid := gen_random_uuid();
  custom_private uuid := gen_random_uuid();
  i_friends uuid := gen_random_uuid(); i_group uuid := gen_random_uuid();
  i_private uuid := gen_random_uuid(); i_deleted uuid := gen_random_uuid();
  i_custom uuid := gen_random_uuid(); i_custom_private uuid := gen_random_uuid();
  i_shelf uuid := gen_random_uuid(); i_mine uuid := gen_random_uuid();
  everyone uuid[];
  n int; t text; j jsonb; r jsonb; failed boolean; stmt text;
  sample record;
begin
  insert into auth.users (id, email, raw_user_meta_data) values
    (ua, 'a_' || s || '@rls.test', jsonb_build_object('username', 'a_' || s)),
    (ub, 'b_' || s || '@rls.test', jsonb_build_object('username', 'b_' || s)),
    (uc, 'c_' || s || '@rls.test', jsonb_build_object('username', 'c_' || s)),
    (ud, 'd_' || s || '@rls.test', jsonb_build_object('username', 'd_' || s)),
    (ue, 'e_' || s || '@rls.test', jsonb_build_object('username', 'e_' || s));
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

  -- Structure ---------------------------------------------------------------
  foreach stmt in array array[
    'public.get_participants_recommender_meta(uuid[])', 'public.get_recommender_pool(uuid[], uuid[])'
  ] loop
    assert has_function_privilege('authenticated', stmt, 'execute'), 'authenticated runs ' || stmt;
    assert not has_function_privilege('anon', stmt, 'execute'), 'anon does not run ' || stmt;
    assert (select p.prosecdef and p.proconfig::text like '%search_path=public%'
      and not exists (select 1 from aclexplode(p.proacl) x where x.grantee = 0)
      from pg_proc p where p.oid = stmt::regprocedure), 'definer, pinned and closed to PUBLIC: ' || stmt;
  end loop;
  assert not has_function_privilege('authenticated', 'private.age_tier(smallint)', 'execute')
    and not has_function_privilege('anon', 'private.age_tier(smallint)', 'execute'),
    'the tier helper is private';
  assert (
    select array_agg(x order by o) = array['profile_id', 'experience_level', 'age_tier']
    from pg_proc p, unnest(p.proargnames, p.proargmodes) with ordinality u(x, mode, o)
    where p.oid = 'public.get_participants_recommender_meta(uuid[])'::regprocedure and mode = 't'
  ), 'the answer has no other column';

  -- Tiers use the youngest age possible that year, so nobody counts as older than they are.
  for sample in
    select * from (values
      (null::int, 'unknown'), (1, 'child_under_7'), (7, 'child_under_7'), (8, 'kid_7_11'),
      (12, 'kid_7_11'), (13, 'teen_12_15'), (16, 'teen_12_15'), (17, 'teen_16_17'),
      (18, 'teen_16_17'), (19, 'adult_18_plus'), (90, 'adult_18_plus')
    ) v (turns, tier)
  loop
    t := private.age_tier((this_year - sample.turns)::smallint);
    assert t = sample.tier, format('turning %s is %s, not %s', sample.turns, sample.tier, t);
  end loop;

  -- anon ---------------------------------------------------------------------
  perform set_config('request.jwt.claims', '{"role":"anon"}', true), set_config('role', 'anon', true);
  foreach stmt in array array[
    'select * from public.get_participants_recommender_meta(''{}'')',
    'select public.get_recommender_pool(''{}'', ''{}'')'
  ] loop
    failed := false;
    begin execute stmt; exception when insufficient_privilege then failed := true; end;
    assert failed, 'anon denied: ' || stmt;
  end loop;

  -- A and B are friends. A, B and D share a group. C is a stranger with a ghost of their own.
  -- E is a friend of A.
  perform set_config('role', 'authenticated', true), set_config('request.jwt.claims', ca, true);
  perform public.request_friendship(b);
  perform public.request_friendship(e);
  select x.id, x.invite_code into g, code from public.create_group('Casa ' || s) x;
  ghost := public.create_ghost_profile('Abuela', g);
  update public.profiles set birth_year = this_year - 80, experience_level = 1 where id = ghost;
  update public.profiles set experience_level = 4 where id = a;
  perform set_config('request.jwt.claims', cb, true);
  perform public.request_friendship(a);
  perform public.join_group_by_code(code);
  update public.profiles set birth_year = this_year - 10, experience_level = 2 where id = b;
  perform set_config('request.jwt.claims', cd, true);
  perform public.join_group_by_code(code);
  update public.profiles set birth_year = this_year - 40, experience_level = 5 where id = d;
  perform set_config('request.jwt.claims', ce, true);
  perform public.request_friendship(a);
  update public.profiles set birth_year = this_year - 30 where id = e;
  perform set_config('request.jwt.claims', cc, true);
  update public.profiles set birth_year = this_year - 30 where id = c;
  select x.id into g_other from public.create_group('Otra ' || s) x;
  foreign_ghost := public.create_ghost_profile('Vecino', g_other);
  everyone := array[a, b, c, d, e, ghost, foreign_ghost, gen_random_uuid(), null, b, b];

  -- Metadata ----------------------------------------------------------------
  perform set_config('request.jwt.claims', ca, true);
  select count(*), string_agg(m.experience_level || ':' || m.age_tier, ' ' order by m.experience_level, m.age_tier)
  into n, t from public.get_participants_recommender_meta(everyone) m;
  assert n = 5 and t = '1:adult_18_plus 2:kid_7_11 3:adult_18_plus 4:unknown 5:adult_18_plus',
    'me, a friend, a mate, my ghost and nobody else, each once: ' || coalesce(t, 'nothing');
  assert not exists (
    select 1 from public.get_participants_recommender_meta(everyone) m
    where m.profile_id in (c, foreign_ghost)
  ), 'strangers and their ghosts give nothing';
  select to_jsonb(m) into j from public.get_participants_recommender_meta(array[b]) m;
  assert j = jsonb_build_object('profile_id', b, 'experience_level', 2, 'age_tier', 'kid_7_11'),
    'asking for a single friend is no oracle: ' || j;
  failed := false;
  begin perform birth_year from public.profiles where id = b;
  exception when insufficient_privilege then failed := true; end;
  assert failed, 'birth_year stays unreadable';
  select count(*) into n from public.get_participants_recommender_meta('{}');
  assert n = 0, 'empty list';
  select count(*) into n from public.get_participants_recommender_meta(null);
  assert n = 0, 'null list';

  perform set_config('request.jwt.claims', cc, true);
  select count(*) into n from public.get_participants_recommender_meta(everyone);
  assert n = 2, 'a stranger only gets their own profile and ghost';

  -- `private` beats friendship and groups.
  perform set_config('request.jwt.claims', cd, true);
  update public.profiles set privacy_default = 'private' where id = d;
  select count(*) into n from public.get_participants_recommender_meta(array[d]);
  assert n = 1, 'a private person still sees their own';
  perform set_config('request.jwt.claims', ca, true);
  select count(*) into n from public.get_participants_recommender_meta(array[d]);
  assert n = 0, 'a private profile gives nothing to a mate';

  -- Libraries ---------------------------------------------------------------
  shared_game := public.upsert_canonical_game(jsonb_build_object('kind', 'board', 'title', 'Comun ' || s,
    'external_ids', jsonb_build_object('bgg_id', (100000000 + floor(random() * 899999999))::bigint::text)));
  perform public.push_library_changes('[]', jsonb_build_array(
    jsonb_build_object('id', i_mine, 'owner_user_id', a, 'game_id', shared_game,
      'platform_id', 'other', 'status', 'owned_physical', 'visibility', 'private', 'notes', 'MI NOTA'),
    jsonb_build_object('id', i_shelf, 'owner_group_id', g, 'game_id', shared_game,
      'platform_id', 'physical_board', 'status', 'lent_out', 'lent_to_name', 'EL VECINO',
      'knows_rules', true)));

  perform set_config('request.jwt.claims', cb, true);
  r := public.push_library_changes(
    jsonb_build_array(
      jsonb_build_object('id', hidden_base, 'kind', 'board', 'title', 'BaseSecreta ' || s),
      jsonb_build_object('id', custom_shared, 'kind', 'board', 'title', 'Compartido ' || s,
        'parent_game_id', hidden_base),
      jsonb_build_object('id', custom_private, 'kind', 'board', 'title', 'Oculto ' || s)),
    jsonb_build_array(
      jsonb_build_object('id', i_friends, 'owner_user_id', b, 'game_id', shared_game,
        'platform_id', 'physical_board', 'status', 'owned_physical', 'visibility', 'friends',
        'notes', 'NOTA DE B'),
      jsonb_build_object('id', i_group, 'owner_user_id', b, 'game_id', shared_game,
        'platform_id', 'steam', 'status', 'installed', 'visibility', 'group'),
      jsonb_build_object('id', i_private, 'owner_user_id', b, 'game_id', shared_game,
        'platform_id', 'ps5', 'status', 'installed', 'visibility', 'private'),
      jsonb_build_object('id', i_deleted, 'owner_user_id', b, 'game_id', shared_game,
        'platform_id', 'ps4', 'status', 'installed', 'visibility', 'friends'),
      jsonb_build_object('id', i_custom, 'owner_user_id', b, 'game_id', custom_shared,
        'platform_id', 'other', 'status', 'owned_physical', 'visibility', 'friends'),
      jsonb_build_object('id', i_custom_private, 'owner_user_id', b, 'game_id', custom_private,
        'platform_id', 'other', 'status', 'owned_physical', 'visibility', 'private')));
  assert r::text not like '%rejected%', 'B fills the library: ' || r;
  perform public.push_library_changes('[]', jsonb_build_array(
    jsonb_build_object('id', i_deleted, 'owner_user_id', b, 'game_id', shared_game,
      'platform_id', 'ps4', 'status', 'installed', 'visibility', 'friends', 'deleted_at', now())));

  -- Nobody can write overrides through the API; Phase 4 will fill them.
  perform set_config('role', 'none', true);
  insert into public.game_community_overrides (group_id, game_id, avg_duration_min, avg_weight, sample_count)
  values (g, shared_game, 95, 2.5, 3), (g_other, shared_game, 10, 1.5, 9);
  perform set_config('role', 'authenticated', true), set_config('request.jwt.claims', ca, true);

  j := public.get_recommender_pool(everyone, array[g, g_other, null, g]);
  select string_agg(x ->> 'id', ',' order by x ->> 'id') into t from jsonb_array_elements(j -> 'items') x;
  assert t = (select string_agg(x::text, ',' order by x::text)
    from unnest(array[i_mine, i_shelf, i_friends, i_group, i_custom]) x),
    'own items, shelf and what B shares, each once; never private, removed or foreign ones: ' || t;
  assert j::text not like '%NOTA%' and j::text not like '%VECINO%' and j::text not like '%lent_to%'
    and j::text not like '%client_updated_at%' and j::text not like '%created_by_profile_id%',
    'no notes, loans or authorship';
  assert j::text not like '%Oculto%' and j::text not like '%BaseSecreta%',
    'no custom game that its creator keeps private';
  assert (select count(*) from jsonb_array_elements(j -> 'games')) = 2, 'only the games in use';
  assert jsonb_array_length(j -> 'overrides') = 1
    and j #> '{overrides,0}' @> jsonb_build_object('group_id', g, 'game_id', shared_game,
      'avg_duration_min', 95, 'avg_weight', 2.5, 'sample_count', 3), 'overrides of my groups only';
  assert not j ? 'translations' and jsonb_typeof(j -> 'crossplay') = 'array', 'only what the engine reads';
  assert public.get_recommender_pool(null, null) = public.get_recommender_pool('{}', '{}')
    and jsonb_array_length(public.get_recommender_pool('{}', '{}') -> 'items') = 0, 'nothing asked, nothing given';

  -- Same privacy as the library screen, person by person.
  assert (select jsonb_agg(x order by x ->> 'id') from jsonb_array_elements(
      public.get_recommender_pool(array[b], '{}') -> 'items') x)
    = (select jsonb_agg(x order by x ->> 'id') from jsonb_array_elements(
      public.list_profile_library(b) -> 'items') x), 'same items as list_profile_library';

  -- A mate who is not a friend only gets what is shared with groups.
  perform set_config('request.jwt.claims', cd, true);
  j := public.get_recommender_pool(array[b], '{}');
  assert jsonb_array_length(j -> 'items') = 1 and j #>> '{items,0,id}' = i_group::text
    and j::text not like '%Compartido%', 'a mate sees the group item and not the custom game';

  -- A stranger gets nothing, not even by naming the group.
  perform set_config('request.jwt.claims', cc, true);
  j := public.get_recommender_pool(array[a, b, d], array[g]);
  assert jsonb_array_length(j -> 'items') = 0 and jsonb_array_length(j -> 'games') = 0
    and jsonb_array_length(j -> 'overrides') = 0, 'a stranger gets nothing';

  -- Too much at once.
  foreach stmt in array array[
    'select * from public.get_participants_recommender_meta(array_fill(gen_random_uuid(), array[51]))',
    'select public.get_recommender_pool(array_fill(gen_random_uuid(), array[51]), ''{}'')',
    'select public.get_recommender_pool(''{}'', array_fill(gen_random_uuid(), array[21]))'
  ] loop
    failed := false;
    begin execute stmt; exception when raise_exception then failed := sqlerrm = 'invalid_batch'; end;
    assert failed, 'limited: ' || stmt;
  end loop;

  -- Expelled: the shelf and its overrides close at once.
  perform set_config('request.jwt.claims', ca, true);
  delete from public.group_members where group_id = g and profile_id = d;
  perform set_config('request.jwt.claims', cd, true);
  j := public.get_recommender_pool(array[a, b], array[g]);
  assert jsonb_array_length(j -> 'items') = 0 and jsonb_array_length(j -> 'overrides') = 0,
    'an expelled person gets nothing';
  select count(*) into n from public.get_participants_recommender_meta(array[a, b, ghost]);
  assert n = 0, 'nor any metadata';

  -- A block hides both people from each other, also inside a shared group.
  perform set_config('request.jwt.claims', cb, true);
  perform public.block_profile(a);
  select count(*) into n from public.get_participants_recommender_meta(array[a]);
  assert n = 0, 'the blocker loses the metadata';
  assert jsonb_array_length(public.get_recommender_pool(array[a], '{}') -> 'items') = 0,
    'and the library';
  perform set_config('request.jwt.claims', ca, true);
  select count(*) into n from public.get_participants_recommender_meta(array[b]);
  assert n = 0, 'the blocked person too';
  j := public.get_recommender_pool(array[b], '{}');
  assert jsonb_array_length(j -> 'items') = 0 and jsonb_array_length(j -> 'games') = 0,
    'a blocked library is empty';

  -- Leaving the group ends the control over its ghosts.
  perform set_config('request.jwt.claims', cc, true);
  select x.invite_code into code from public.groups x where x.id = g_other;
  perform set_config('request.jwt.claims', ce, true);
  perform public.join_group_by_code(code);
  ghost := public.create_ghost_profile('Primo', g_other);
  select count(*) into n from public.get_participants_recommender_meta(array[ghost]);
  assert n = 1, 'the creator reads the ghost';
  delete from public.group_members where group_id = g_other and profile_id = e;
  select count(*) into n from public.get_participants_recommender_meta(array[ghost]);
  assert n = 0, 'and stops on leaving the group';
end;
$$;

select 'RLS_VERIFY_OK' as result;
rollback;
