-- Verification of 0012: a minor cannot change their birth year to skip the limits by age.
-- Runs with simulated authenticated roles and always rolls back. Success prints RLS_VERIFY_OK.
begin;

do $$
declare
  um uuid := gen_random_uuid(); ua uuid := gen_random_uuid(); un uuid := gen_random_uuid(); ux uuid := gen_random_uuid();
  minor uuid; adult uuid; unset uuid; admin uuid; ghost uuid;
  cm text; ca text; cn text; cx text;
  s text := substr(replace(gen_random_uuid()::text, '-', ''), 1, 8);
  this_year int := extract(year from now());
  g uuid; secret_code text; stmt text; message text; code text; n int; sample record;
begin
  insert into auth.users (id, email, raw_user_meta_data)
  select x.id, x.letter || '_' || s || '@rls.test', jsonb_build_object('username', x.letter || '_' || s)
  from (values (um, 'm'), (ua, 'a'), (un, 'n'), (ux, 'x')) x (id, letter);
  select id into minor from public.profiles where auth_user_id = um;
  select id into adult from public.profiles where auth_user_id = ua;
  select id into unset from public.profiles where auth_user_id = un;
  select id into admin from public.profiles where auth_user_id = ux;
  cm := json_build_object('sub', um, 'role', 'authenticated');
  ca := json_build_object('sub', ua, 'role', 'authenticated');
  cn := json_build_object('sub', un, 'role', 'authenticated');
  cx := json_build_object('sub', ux, 'role', 'authenticated');
  update public.profiles set is_admin = true, birth_year = 2010 where id = admin;

  -- Structure ---------------------------------------------------------------
  select p.oid, p.prosecdef, p.proconfig, p.proacl into strict sample
  from pg_proc p where p.oid = 'private.guard_minor_birth_year()'::regprocedure;
  assert sample.prosecdef and sample.proconfig::text like '%search_path=public%'
    and not has_function_privilege('authenticated', sample.oid, 'execute')
    and not has_function_privilege('anon', sample.oid, 'execute')
    and not exists (select 1 from aclexplode(sample.proacl) x where x.grantee = 0), 'closed and pinned';
  assert exists (
    select 1 from pg_trigger t where t.tgrelid = 'public.profiles'::regclass and t.tgfoid = sample.oid
      and t.tgenabled = 'O' and pg_get_triggerdef(t.oid) like '%BEFORE UPDATE ON public.profiles FOR EACH ROW%'
  ), 'the trigger is there';

  -- A minor ------------------------------------------------------------------
  perform set_config('role', 'authenticated', true), set_config('request.jwt.claims', cm, true);
  update public.profiles set birth_year = this_year - 15 where id = minor;
  assert (public.get_my_profile()).birth_year = this_year - 15, 'the first time anyone can say it';
  foreach stmt in array array[
    'update public.profiles set birth_year = null where id = $1',
    'update public.profiles set birth_year = 1990 where id = $1',
    format('update public.profiles set birth_year = %s where id = $1', this_year - 16),
    format('update public.profiles set birth_year = %s where id = $1', this_year - 14),
    'update public.profiles set display_name = ''Otro'', birth_year = 1990 where id = $1'
  ] loop
    message := ''; code := '';
    begin execute stmt using minor;
    exception when others then message := sqlerrm; code := sqlstate; end;
    assert message = 'birth_year_locked' and code = '42501', 'refused: ' || stmt || ' ' || message;
  end loop;
  assert (public.get_my_profile()).birth_year = this_year - 15, 'and it stays';
  message := '';
  begin perform public.register_shelf_scan(true); exception when others then message := sqlerrm; end;
  assert message = 'adults_only', 'so the scanner is still closed: ' || message;
  update public.profiles set display_name = 'Nombre nuevo', birth_year = this_year - 15 where id = minor;
  assert (public.get_my_profile()).display_name = 'Nombre nuevo', 'the rest of the profile can be saved';

  -- The last year that counts as a minor, and the first that does not.
  perform set_config('role', 'postgres', true);
  update public.profiles set birth_year = this_year - 18 where id = minor;
  perform set_config('role', 'authenticated', true);
  message := '';
  begin update public.profiles set birth_year = 1990 where id = minor; exception when others then message := sqlerrm; end;
  assert message = 'birth_year_locked', 'they may still be 17';
  perform set_config('role', 'postgres', true);
  update public.profiles set birth_year = this_year - 19 where id = minor;
  perform set_config('role', 'authenticated', true);
  update public.profiles set birth_year = this_year - 20 where id = minor;
  assert (public.get_my_profile()).birth_year = this_year - 20, 'growing up opens it';

  -- Everyone else ------------------------------------------------------------
  perform set_config('request.jwt.claims', ca, true);
  update public.profiles set birth_year = 1990 where id = adult;
  update public.profiles set birth_year = 1991 where id = adult;
  update public.profiles set birth_year = null where id = adult;
  update public.profiles set birth_year = 1992 where id = adult;
  assert (public.get_my_profile()).birth_year = 1992, 'an adult corrects it';
  assert (public.register_shelf_scan(true) ->> 'allowed')::boolean, 'and scans';
  perform set_config('request.jwt.claims', cn, true);
  update public.profiles set birth_year = 1985 where id = unset;
  assert (public.get_my_profile()).birth_year = 1985, 'from nothing to a year';
  perform set_config('request.jwt.claims', cx, true);
  update public.profiles set birth_year = 1980 where id = admin;
  assert (public.get_my_profile()).birth_year = 1980, 'an admin is not locked';

  -- Nobody corrects the year of another account from the API, admins included.
  perform set_config('role', 'postgres', true);
  update public.profiles set birth_year = this_year - 15 where id = minor;
  perform set_config('role', 'authenticated', true);
  update public.profiles set birth_year = 1990 where id = minor;
  get diagnostics n = row_count;
  assert n = 0, 'RLS leaves the row out';

  -- Ghosts: whoever made them looks after their data, whatever their age.
  perform set_config('request.jwt.claims', ca, true);
  select x.id into g from public.create_group('Casa ' || s) x;
  ghost := public.create_ghost_profile('Peque ' || s, g);
  update public.profiles set birth_year = this_year - 9 where id = ghost;
  update public.profiles set birth_year = this_year - 10 where id = ghost;
  update public.profiles set birth_year = null where id = ghost;
  update public.profiles set birth_year = this_year - 10 where id = ghost;
  get diagnostics n = row_count;
  assert n = 1, 'the year of a ghost can be corrected';

  -- Claiming a ghost and deleting the account, being a minor -------------------
  secret_code := public.create_ghost_claim_code(ghost);
  perform set_config('request.jwt.claims', cm, true);
  assert public.claim_ghost_profile(secret_code) = minor, 'a minor claims their ghost';
  assert (public.get_my_profile()).birth_year = this_year - 15, 'and keeps their year';
  perform public.delete_my_account();
  perform set_config('role', 'postgres', true);
  assert not exists (select 1 from public.profiles x where x.id in (minor, ghost)), 'a minor can leave';

  -- Maintenance: no API role, no lock.
  update public.profiles set birth_year = this_year - 15 where id = unset;
  update public.profiles set birth_year = 1985 where id = unset;
  assert (select x.birth_year = 1985 from public.profiles x where x.id = unset), 'the owner of the project can correct it';
end;
$$;

select 'RLS_VERIFY_OK' as result;

rollback;
