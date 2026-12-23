-- GameBox, audit of Phase 7 (H1): a minor could rewrite their birth year from the API and skip
-- every limit by age.
-- Contract: docs/SCHEMA.md

-- The `role` setting still names the API role inside a SECURITY DEFINER function, so no RPC is a
-- way around. Migrations and the SQL editor have none of the two.
create function private.guard_minor_birth_year()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  if not old.is_ghost
    and old.birth_year is not null
    and private.age_tier(old.birth_year) not in ('adult_18_plus', 'unknown')
    and new.birth_year is distinct from old.birth_year
    and current_setting('role', true) in ('authenticated', 'anon')
    and not private.is_admin() then
    raise exception 'birth_year_locked' using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke execute on function private.guard_minor_birth_year() from public, anon, authenticated;

create trigger profiles_guard_birth_year before update on public.profiles
  for each row execute function private.guard_minor_birth_year();
