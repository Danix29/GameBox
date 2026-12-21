-- GameBox, Phase 0: expelling a member invalidates the invite code they know.
-- Contract: docs/SCHEMA.md

-- Ghosts never knew the code and leaving is voluntary, so neither rotates it. When
-- a profile or group is being deleted its row is already gone, so cascades do not
-- rotate either.
create function private.rotate_invite_code_on_expulsion()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  if old.profile_id is distinct from public.current_profile_id() and exists (
    select 1 from public.profiles p where p.id = old.profile_id and not p.is_ghost
  ) then
    update public.groups g set invite_code = public.generate_invite_code()
    where g.id = old.group_id;
  end if;
  return null;
end;
$$;

revoke execute on function private.rotate_invite_code_on_expulsion()
  from public, anon, authenticated;

create trigger group_members_rotate_invite_code after delete on public.group_members
  for each row execute function private.rotate_invite_code_on_expulsion();
