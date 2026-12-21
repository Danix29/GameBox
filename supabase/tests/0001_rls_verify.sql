-- RLS verification for Phase 0. Runs with simulated authenticated roles against a
-- real Postgres and always rolls back. Success prints RLS_VERIFY_OK.
begin;

do $$
declare
  ua uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  uc uuid := gen_random_uuid(); ud uuid := gen_random_uuid();
  a uuid; b uuid; c uuid; d uuid;
  s text := substr(replace(gen_random_uuid()::text, '-', ''), 1, 8);
  g uuid; code text; g2 uuid; ghost uuid; orphan uuid; claim text; expelled_ghost uuid; fid uuid;
  fresh text;
  n int; t text; j jsonb; failed boolean; stmt text;
begin
  insert into auth.users (id, email, raw_user_meta_data) values
    (ua, 'a_' || s || '@rls.test', jsonb_build_object('username', 'a_' || s, 'display_name', 'Ana')),
    (ub, 'b_' || s || '@rls.test', jsonb_build_object('username', 'b_' || s, 'display_name', 'Bruno')),
    (uc, 'c_' || s || '@rls.test', jsonb_build_object('username', 'c_' || s, 'display_name', 'Carla')),
    -- Taken username: signup must succeed with a provisional one.
    (ud, 'd_' || s || '@rls.test', jsonb_build_object('username', 'a_' || s, 'is_admin', true));
  select id into a from public.profiles where auth_user_id = ua;
  select id into b from public.profiles where auth_user_id = ub;
  select id into c from public.profiles where auth_user_id = uc;
  select id into d from public.profiles where auth_user_id = ud;
  assert a is not null and b is not null and c is not null and d is not null, 'signup creates profiles';
  assert (select username like 'user\_%' and not is_admin from public.profiles where id = d),
    'taken username falls back and metadata cannot grant admin';

  -- Structure ---------------------------------------------------------------
  assert not exists (
    select 1 from pg_class
    where relnamespace = 'public'::regnamespace and relkind = 'r' and not relrowsecurity
  ), 'RLS enabled on every public table';
  assert not exists (
    select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosecdef
      and not coalesce(p.proconfig::text like '%search_path=public%', false)
  ), 'every definer function pins search_path';
  assert (
    select coalesce(array_agg(p.proname::text), '{}') = array['keepalive']
    from pg_proc p
    where p.pronamespace = 'public'::regnamespace and has_function_privilege('anon', p.oid, 'execute')
  ), 'anon only executes keepalive';
  execute 'create function public.rls_probe() returns int language sql as ''select 1''';
  assert not has_function_privilege('anon', 'public.rls_probe()', 'execute')
    and not has_function_privilege('authenticated', 'public.rls_probe()', 'execute'),
    'future functions are closed by default';
  execute 'drop function public.rls_probe()';

  -- anon --------------------------------------------------------------------
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  set local role anon;
  foreach stmt in array array[
    'select id from public.profiles', 'select id from public.friendships',
    'select invite_code from public.groups', 'select group_id from public.group_members',
    'select public.export_my_data()', 'select public.join_group_by_code(''X'')'
  ] loop
    failed := false;
    begin execute stmt; exception when insufficient_privilege then failed := true; end;
    assert failed, 'anon denied: ' || stmt;
  end loop;
  assert public.keepalive() = 'ok', 'anon keepalive';
  reset role;

  -- Friend request flow -----------------------------------------------------
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  assert public.current_profile_id() = a, 'identity A';
  select count(*) into n from public.profiles;
  assert n = 1, 'A initially sees only A';
  select count(*) into n from public.find_profile_by_username('B_' || upper(s));
  assert n = 1, 'exact lookup finds B';
  assert public.request_friendship(b) = 'pending', 'A requests B';
  assert not public.are_friends(a, b), 'pending is not friendship';
  select id into fid from public.friendships;
  failed := false;
  begin perform public.accept_friendship(fid); exception when raise_exception then failed := true; end;
  assert failed, 'requester cannot self-accept';
  failed := false;
  begin execute format('update public.friendships set status = ''accepted'' where id = %L', fid);
  exception when insufficient_privilege then failed := true; end;
  assert failed, 'no direct friendship update';
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.accept_friendship(fid);
  assert public.are_friends(a, b), 'B accepted A';
  select count(*) into n from public.profiles where id = a;
  assert n = 1, 'friend B sees A';
  update public.profiles set display_name = 'hacked' where id = a;
  get diagnostics n = row_count;
  assert n = 0, 'friend cannot edit A';
  delete from public.profiles where id = a;
  get diagnostics n = row_count;
  assert n = 0, 'friend cannot delete A';
  foreach stmt in array array[
    'select birth_year from public.profiles', 'select auth_user_id from public.profiles',
    'select is_admin from public.profiles'
  ] loop
    failed := false;
    begin execute stmt; exception when insufficient_privilege then failed := true; end;
    assert failed, 'private column denied: ' || stmt;
  end loop;
  reset role;

  -- Stranger C --------------------------------------------------------------
  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.profiles where id in (a, b);
  assert n = 0, 'stranger sees no profiles';
  select count(*) into n from public.friendships;
  assert n = 0, 'stranger sees no friendships';
  assert not public.are_friends(a, b), 'stranger cannot probe friendships';
  reset role;

  -- private and group visibility --------------------------------------------
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  update public.profiles set privacy_default = 'private', birth_year = 2000 where id = a;
  assert (select birth_year = 2000 from public.get_my_profile()), 'owner reads private columns';
  select r.id, r.invite_code into g, code from public.create_group('Mesa ' || s) r;
  assert code ~ '^[A-HJ-NP-Z2-9]{10}$', 'invite code format';
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.groups;
  assert n = 0, 'invite codes are not enumerable';
  failed := false;
  begin execute format('insert into public.group_members (group_id, profile_id) values (%L, %L)', g, b);
  exception when insufficient_privilege then failed := true; end;
  assert failed, 'no direct join';
  failed := false;
  begin perform public.join_group_by_code('ZZZZZZZZZZ'); exception when raise_exception then failed := true; end;
  assert failed, 'wrong code rejected';
  assert public.join_group_by_code(' ' || lower(code) || ' ') = g, 'join by code';
  assert public.join_group_by_code(code) = g, 'joining twice is idempotent';
  select count(*) into n from public.group_members where group_id = g;
  assert n = 2, 'members readable without recursion';
  select count(*) into n from public.profiles where id = a;
  assert n = 0, 'private hides A from friend and group mate';
  assert not public.can_view_resource(a, 'private', g), 'private resource denied';
  assert public.can_view_resource(a, 'friends'), 'friends resource allowed';
  assert public.can_view_resource(a, 'group', g), 'group resource allowed';
  select display_name into t from public.list_group_members(g) where id = a;
  assert t = 'a_' || s, 'private card shows only the username';
  delete from public.group_members where group_id = g and profile_id = a;
  get diagnostics n = row_count;
  assert n = 0, 'member cannot expel the owner';
  delete from public.groups where id = g;
  get diagnostics n = row_count;
  assert n = 0, 'member cannot delete the group';
  reset role;

  -- Privilege escalation ----------------------------------------------------
  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated')::text, true);
  set local role authenticated;
  foreach stmt in array array[
    format('update public.profiles set is_admin = true where id = %L', c),
    format('update public.profiles set auth_user_id = %L where id = %L', ua, c),
    format('update public.profiles set is_ghost = true where id = %L', c),
    format('insert into public.profiles (username, display_name) values (%L, %L)', 'x_' || s, 'X')
  ] loop
    failed := false;
    begin execute stmt; exception when insufficient_privilege then failed := true; end;
    assert failed, 'escalation denied: ' || stmt;
  end loop;
  reset role;
  -- The trigger must hold even if a future migration grants the column by mistake.
  grant update (is_admin) on public.profiles to authenticated;
  set local role authenticated;
  failed := false;
  begin
    update public.profiles set is_admin = true where id = c;
  exception when insufficient_privilege then failed := true; end;
  assert failed, 'trigger blocks is_admin';
  reset role;

  -- Ghost profiles ----------------------------------------------------------
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  set local role authenticated;
  ghost := public.create_ghost_profile('Abuela', g);
  orphan := public.create_ghost_profile('Primo', g);
  claim := public.create_ghost_claim_code(ghost);
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.profiles where id = ghost;
  assert n = 1, 'group mate sees the ghost';
  failed := false;
  begin perform public.create_ghost_claim_code(ghost); exception when raise_exception then failed := true; end;
  assert failed, 'only the creator issues claim codes';
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated')::text, true);
  set local role authenticated;
  failed := false;
  begin perform public.create_ghost_profile('Intruso', g); exception when raise_exception then failed := true; end;
  assert failed, 'outsider cannot add ghosts';
  failed := false;
  begin perform public.claim_ghost_profile(ghost::text); exception when raise_exception then failed := true; end;
  assert failed, 'claim needs a valid code';
  assert public.claim_ghost_profile(claim) = c, 'C claims the ghost';
  select count(*) into n from public.group_members where group_id = g and profile_id = c;
  assert n = 1, 'claim transfers memberships';
  select count(*) into n from public.profiles where id = ghost;
  assert n = 0, 'claimed ghost is gone';
  failed := false;
  begin perform public.claim_ghost_profile(claim); exception when raise_exception then failed := true; end;
  assert failed, 'claim code is single use';
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  set local role authenticated;
  claim := public.create_ghost_claim_code(orphan);
  reset role;
  update private.ghost_claim_codes set expires_at = now() - interval '1 second'
  where ghost_profile_id = orphan;
  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated')::text, true);
  set local role authenticated;
  failed := false;
  begin perform public.claim_ghost_profile(claim); exception when raise_exception then failed := true; end;
  assert failed, 'expired code rejected';

  reset role;

  -- Expelled ghost creator --------------------------------------------------
  perform set_config('request.jwt.claims', json_build_object('sub', ud, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.join_group_by_code(code);
  expelled_ghost := public.create_ghost_profile('Vecino', g);
  update public.profiles set display_name = 'Vecina' where id = expelled_ghost;
  get diagnostics n = row_count;
  assert n = 1, 'member creator edits the ghost';
  claim := public.create_ghost_claim_code(expelled_ghost);
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  delete from public.group_members where group_id = g and profile_id = d;
  get diagnostics n = row_count;
  assert n = 1, 'owner expels D';
  select invite_code into fresh from public.groups where id = g;
  assert fresh <> code and fresh ~ '^[A-HJ-NP-Z2-9]{10}$', 'expulsion rotates the invite code';
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', ud, 'role', 'authenticated')::text, true);
  set local role authenticated;
  failed := false;
  begin perform public.claim_ghost_profile(claim); exception when raise_exception then failed := true; end;
  assert failed, 'expelled creator cannot redeem an earlier code';
  failed := false;
  begin perform public.create_ghost_claim_code(expelled_ghost);
  exception when raise_exception then failed := true; end;
  assert failed, 'expelled creator cannot issue claim codes';
  update public.profiles set display_name = 'hacked' where id = expelled_ghost;
  get diagnostics n = row_count;
  assert n = 0, 'expelled creator cannot edit the ghost';
  delete from public.profiles where id = expelled_ghost;
  get diagnostics n = row_count;
  assert n = 0, 'expelled creator cannot delete the ghost';
  select count(*) into n from public.groups where id = g;
  assert n = 0, 'expelled creator stays out of the group';
  failed := false;
  begin perform public.join_group_by_code(code); exception when raise_exception then failed := true; end;
  assert failed, 'expelled member cannot rejoin with the old code';
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated')::text, true);
  set local role authenticated;
  failed := false;
  begin perform public.claim_ghost_profile(claim); exception when raise_exception then failed := true; end;
  assert failed, 'nobody else can redeem the code of an expelled creator';
  reset role;
  assert (select display_name = 'Vecina' from public.profiles where id = expelled_ghost),
    'ghost survives the expulsion untouched';

  -- Only expelling a real member rotates the code ---------------------------
  perform set_config('request.jwt.claims', json_build_object('sub', ud, 'role', 'authenticated')::text, true);
  set local role authenticated;
  assert public.join_group_by_code(fresh) = g, 'a new invitation still works';
  delete from public.group_members where group_id = g and profile_id = d;
  get diagnostics n = row_count;
  assert n = 1, 'D leaves on their own';
  reset role;
  assert (select invite_code = fresh from public.groups where id = g), 'leaving keeps the code';
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  delete from public.group_members where group_id = g and profile_id = expelled_ghost;
  get diagnostics n = row_count;
  assert n = 1, 'owner removes a ghost';
  assert (select invite_code = fresh from public.groups where id = g), 'removing a ghost keeps the code';
  reset role;

  -- Blocking ----------------------------------------------------------------
  update public.profiles set avatar_url = 'https://rls.test/a.png' where id in (b, c);
  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated')::text, true);
  set local role authenticated;
  assert (select m.display_name = 'Bruno' and m.avatar_url is not null
    from public.list_group_members(g) m where m.id = b), 'full card before the block';
  perform public.block_profile(b);
  assert not public.can_view_resource(b, 'group', g), 'block overrides group visibility';
  assert (select m.display_name = m.username and m.avatar_url is null
    from public.list_group_members(g) m where m.id = b), 'blocker sees a masked card';
  assert (select m.display_name = 'Carla' and m.avatar_url is not null
    from public.list_group_members(g) m where m.id = c), 'own card stays complete';
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  assert (select count(*) = 2 from public.list_group_members(g) m
    where m.id in (b, c) and m.display_name <> m.username and m.avatar_url is not null),
    'third parties are unaffected by the block';
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  set local role authenticated;
  assert (select m.display_name = m.username and m.avatar_url is null
    from public.list_group_members(g) m where m.id = c), 'blocked person sees a masked card';
  select count(*) into n from public.list_my_connections() where id = c;
  assert n = 0, 'blocked person does not see the block';
  select count(*) into n from public.find_profile_by_username('c_' || s);
  assert n = 0, 'blocked person cannot find the blocker';
  perform public.block_profile(c);
  failed := false;
  begin perform public.request_friendship(c); exception when raise_exception then failed := true; end;
  assert failed, 'blocked person cannot request or take over the block';

  -- Export and account removal ----------------------------------------------
  g2 := (public.create_group('Propio ' || s)).id;
  perform public.create_ghost_profile('Solo mio', g2);
  j := public.export_my_data();
  assert j #>> '{profile,id}' = b::text, 'export contains own profile';
  assert jsonb_array_length(j -> 'connections') = 1, 'export contains connections';
  assert jsonb_array_length(j -> 'groups') = 2, 'export contains groups';
  assert jsonb_array_length(j -> 'ghost_profiles') = 2, 'export contains ghosts';
  assert position(ua::text in j::text) = 0, 'export has no foreign auth ids';
  perform public.delete_my_account();
  reset role;
  assert not exists (select 1 from auth.users where id = ub), 'auth user removed';
  assert not exists (select 1 from public.profiles where id = b), 'profile cascaded';
  assert (select invite_code = fresh from public.groups where id = g), 'account removal keeps the code';
  assert not exists (select 1 from public.groups where id = g2), 'owned group cascaded';
  assert not exists (
    select 1 from public.friendships where b in (requester_id, addressee_id)
  ), 'friendships cascaded';
  assert (select created_by_profile_id is null from public.profiles where id = orphan),
    'ghost in a foreign group survives without creator';
  assert not exists (
    select 1 from public.profiles
    where display_name = 'Solo mio' and is_ghost and created_by_profile_id is null
  ), 'own-group ghost removed';
end;
$$;

select 'RLS_VERIFY_OK' as result;
rollback;
