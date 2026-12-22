-- RLS verification for the hardening of Phase 5. Runs with simulated authenticated roles and
-- always rolls back. Success prints RLS_VERIFY_OK.
begin;

do $$
declare
  ua uuid := gen_random_uuid(); ub uuid := gen_random_uuid(); uc uuid := gen_random_uuid();
  a uuid; b uuid; c uuid; ghost uuid; spare uuid;
  ca text; cb text; cc text; invite text; g uuid; g1 uuid; m1 uuid; m2 uuid; m3 uuid; early uuid; own uuid;
  s text := substr(replace(gen_random_uuid()::text, '-', ''), 1, 8);
  j jsonb; n int; before_elo jsonb; after_elo jsonb; since timestamptz;
begin
  insert into auth.users (id, email, raw_user_meta_data)
  select x.id, x.letter || '_' || s || '@rls.test', jsonb_build_object('username', x.letter || '_' || s)
  from (values (ua, 'a'), (ub, 'b'), (uc, 'c')) x (id, letter);
  select id into a from public.profiles where auth_user_id = ua;
  select id into b from public.profiles where auth_user_id = ub;
  select id into c from public.profiles where auth_user_id = uc;
  ca := json_build_object('sub', ua, 'role', 'authenticated');
  cb := json_build_object('sub', ub, 'role', 'authenticated');
  cc := json_build_object('sub', uc, 'role', 'authenticated');

  select count(*) into n from pg_proc p
  where p.pronamespace = 'private'::regnamespace and p.proname in ('leave_history', 'on_ghost_deleted', 'rate_session', 'save_session_people')
    and p.prosecdef and p.proconfig::text like '%search_path=public%'
    and not has_function_privilege('authenticated', p.oid, 'execute') and not has_function_privilege('anon', p.oid, 'execute');
  assert n = 4, 'private functions stay private';
  assert has_function_privilege('authenticated', 'public.get_activity()', 'execute')
    and not has_function_privilege('anon', 'public.get_activity()', 'execute')
    and not has_function_privilege('anon', 'public.delete_my_account()', 'execute'), 'public ones keep their grants';

  perform set_config('role', 'authenticated', true), set_config('request.jwt.claims', ca, true);
  select x.id, x.invite_code into g, invite from public.create_group('Casa ' || s) x;
  g1 := public.upsert_canonical_game(jsonb_build_object('kind', 'board', 'title', 'Uno ' || s,
    'external_ids', jsonb_build_object('bgg_id', (100000000 + floor(random() * 899999999))::bigint::text)));
  perform set_config('request.jwt.claims', cc, true);
  perform public.join_group_by_code(invite);
  perform set_config('request.jwt.claims', cb, true);
  perform public.join_group_by_code(invite);
  ghost := public.create_ghost_profile('Primo ' || s, g);
  spare := public.create_ghost_profile('Vecino ' || s, g);

  -- A writes down three matches; B plays all of them and gives an opinion ----------------------
  perform set_config('request.jwt.claims', ca, true);
  m1 := (public.log_play_session(jsonb_build_object('client_id', gen_random_uuid(), 'game_id', g1, 'group_id', g, 'visibility', 'group',
    'played_at', now() - interval '5 days', 'participants', jsonb_build_array(jsonb_build_object('profile_id', b, 'rank', 1),
      jsonb_build_object('profile_id', a, 'rank', 2, 'perceived_weight', 2)))) ->> 'session_id')::uuid;
  m2 := (public.log_play_session(jsonb_build_object('client_id', gen_random_uuid(), 'game_id', g1, 'group_id', g, 'visibility', 'group',
    'played_at', now() - interval '4 days', 'participants', jsonb_build_array(jsonb_build_object('profile_id', a, 'rank', 1),
      jsonb_build_object('profile_id', b, 'rank', 2), jsonb_build_object('profile_id', c, 'rank', 3),
      jsonb_build_object('guest_name', 'Jugador eliminado', 'rank', 4)))) ->> 'session_id')::uuid;
  m3 := (public.log_play_session(jsonb_build_object('client_id', gen_random_uuid(), 'game_id', g1, 'group_id', g, 'visibility', 'group',
    'played_at', now() - interval '3 days', 'participants', jsonb_build_array(jsonb_build_object('profile_id', ghost, 'rank', 1),
      jsonb_build_object('profile_id', spare, 'rank', 2)))) ->> 'session_id')::uuid;
  perform set_config('request.jwt.claims', cb, true);
  perform public.rate_play_session(m1, 1, 5);
  own := (public.log_play_session(jsonb_build_object('client_id', gen_random_uuid(), 'game_id', g1, 'visibility', 'friends',
    'participants', jsonb_build_array(jsonb_build_object('profile_id', b)))) ->> 'session_id')::uuid;

  -- M2: the ghosts of someone who is no longer in the group ------------------------------------
  assert (select count(*) from public.player_ratings x where x.profile_id in (ghost, spare)) = 2
    and (select count(*) from public.profiles x where x.id in (ghost, spare)) = 2, 'their creator sees them while in the group';
  perform set_config('request.jwt.claims', ca, true);
  delete from public.group_members where group_id = g and profile_id = b;
  perform public.log_play_session(jsonb_build_object('client_id', gen_random_uuid(), 'game_id', g1, 'group_id', g, 'visibility', 'group',
    'played_at', now() - interval '2 days', 'participants', jsonb_build_array(jsonb_build_object('profile_id', ghost, 'rank', 1),
      jsonb_build_object('profile_id', spare, 'rank', 2))));
  assert (select count(*) from public.player_ratings x where x.profile_id in (ghost, spare)) = 2, 'the group still sees them';
  perform set_config('request.jwt.claims', cb, true);
  assert not exists (select 1 from public.profiles x where x.id in (ghost, spare)), 'expelled: no card of the ghosts';
  assert not exists (select 1 from public.player_ratings x where x.profile_id in (ghost, spare)), 'expelled: no ratings of the ghosts';
  j := public.get_activity() -> 'ratings';
  assert j::text not like '%' || ghost || '%' and j::text not like '%' || spare || '%'
    and j::text like '%' || b || '%', 'nor through get_activity, which still gives their own';

  -- L1: a ghost that is deleted leaves the points of its rivals -----------------------------------
  perform set_config('role', 'postgres', true);
  select x.elo into n from public.player_ratings x where x.profile_id = ghost and x.game_id = g1;
  delete from public.profiles where id = spare;
  perform private.rebuild_ratings(g1, now() - interval '9 days', array[ghost]);
  assert (select x.elo = n and n > 1000 from public.player_ratings x where x.profile_id = ghost and x.game_id = g1), 'a deleted ghost too';

  -- L1: B deletes the account ----------------------------------------------------------------------
  select jsonb_agg(jsonb_build_array(p.session_id, p.profile_id, p.elo_before, p.elo_after) order by p.session_id, p.profile_id)
  into before_elo from public.session_participants p where p.session_id in (m1, m2) and p.profile_id in (a, c);
  assert (select o.avg_weight = 3.5 from public.game_community_overrides o where o.group_id = g and o.game_id = g1), 'both opinions count';
  alter table public.play_sessions disable trigger play_sessions_updated_at;
  update public.play_sessions set updated_at = now() - interval '1 hour' where id in (m1, m2);
  alter table public.play_sessions enable trigger play_sessions_updated_at;
  perform set_config('role', 'authenticated', true), set_config('request.jwt.claims', cb, true);
  perform public.delete_my_account();
  perform set_config('role', 'postgres', true);
  assert not exists (select 1 from public.profiles x where x.id = b) and not exists (select 1 from public.play_sessions x where x.id = own)
    and not exists (select 1 from public.player_ratings x where x.profile_id = b), 'the account and what it wrote are gone';
  assert (select count(*) from public.session_participants p where p.session_id = m1) = 2
    and (select p.guest_name = 'Jugador eliminado' and p.rank = 1 and p.elo_before = 1000 and p.elo_after = 1016
      and p.fun_rating is null and p.perceived_weight is null
      from public.session_participants p where p.session_id = m1 and p.profile_id is null), 'a nameless rival, without opinions';
  assert (select o.avg_weight = 2 from public.game_community_overrides o where o.group_id = g and o.game_id = g1), 'nor in the averages';
  assert not exists (select 1 from public.play_sessions x where x.id in (m1, m2) and x.updated_at < now()), 'every device will hear about it';

  -- Whatever happens later, their rivals keep the points they won or lost -------------------------
  perform private.rebuild_ratings(g1, now() - interval '9 days', array[a, c]);
  select jsonb_agg(jsonb_build_array(p.session_id, p.profile_id, p.elo_before, p.elo_after) order by p.session_id, p.profile_id)
  into after_elo from public.session_participants p where p.session_id in (m1, m2) and p.profile_id in (a, c);
  assert before_elo = after_elo, 'nothing moves: ' || before_elo || ' ' || after_elo;
  perform set_config('role', 'authenticated', true), set_config('request.jwt.claims', ca, true);
  perform public.update_play_session(m1, jsonb_build_object('client_id', gen_random_uuid(), 'game_id', g1, 'group_id', g, 'visibility', 'group',
    'played_at', now() - interval '5 days', 'notes', 'Corregida', 'participants', jsonb_build_array(
      jsonb_build_object('guest_name', 'Jugador eliminado', 'rank', 1), jsonb_build_object('profile_id', a, 'rank', 2))));
  assert (select p.elo_after = 984 from public.session_participants p where p.session_id = m1 and p.profile_id = a), 'not even when it is edited';
  -- A guest who happens to have that name is nobody's rival.
  assert (select count(*) = 1 from public.session_participants p where p.session_id = m2 and p.profile_id is null and p.elo_before is null)
    and (select count(*) = 1 from public.session_participants p where p.session_id = m2 and p.profile_id is null and p.elo_before = 1016), 'guests stay guests';
  early := (public.log_play_session(jsonb_build_object('client_id', gen_random_uuid(), 'game_id', g1, 'group_id', g, 'visibility', 'group',
    'participants', jsonb_build_array(jsonb_build_object('profile_id', a, 'rank', 1),
      jsonb_build_object('guest_name', 'Jugador eliminado', 'rank', 2)))) ->> 'session_id')::uuid;
  assert (select p.elo_after is null from public.session_participants p where p.session_id = early and p.profile_id = a), 'the name alone gives no points';
  j := public.get_play_history();
  assert (j -> 'sessions')::text like '%Jugador eliminado%' and j::text not like '%' || b || '%', 'no trace of the id';
end;
$$;

select 'RLS_VERIFY_OK' as result;

rollback;
