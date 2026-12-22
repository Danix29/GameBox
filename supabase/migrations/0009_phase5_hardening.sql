-- Phase 5: hardening found by the audit of Phase 4. No new tables, columns or public functions.

-- ---------------------------------------------------------------------------
-- M2: whoever leaves a group stops seeing the ghosts they made there, and so their ratings
-- ---------------------------------------------------------------------------

alter policy profiles_select on public.profiles
  using (
    id = (select public.current_profile_id())
    or (
      created_by_profile_id = (select public.current_profile_id())
      and public.share_group((select public.current_profile_id()), id)
    )
    or public.can_view_resource(id, privacy_default)
  );

create or replace function public.get_activity()
returns jsonb
language plpgsql volatile security definer
set search_path = public
as $$
declare
  me uuid := public.require_profile_id();
begin
  perform private.remind_due_borrows(me);
  return jsonb_build_object(
    'ratings', coalesce((
      select jsonb_agg(to_jsonb(r)) from public.player_ratings r
      join public.profiles p on p.id = r.profile_id
      where (p.created_by_profile_id = me and public.share_group(me, p.id))
        or public.can_view_resource(p.id, p.privacy_default)), '[]'::jsonb),
    'metrics', private.achievement_metrics(me),
    'achievements', coalesce((
      select jsonb_agg(to_jsonb(a) - 'created_by_profile_id' || jsonb_build_object(
        'is_mine', a.created_by_profile_id is not distinct from me,
        'game_title', case when private.can_see_game(a.game_id) then g.title end,
        'game_kind', case when private.can_see_game(a.game_id) then g.kind end,
        'group_name', o.name,
        -- Only when they count something else than the general figures.
        'metrics', case when a.game_id is not null or a.group_id is not null
          then private.achievement_metrics(me, a.game_id, a.group_id) end
      ) order by a.created_at, a.id)
      from public.achievements a
      left join public.games g on g.id = a.game_id
      left join public.groups o on o.id = a.group_id
      where private.can_earn_achievement(me, a)), '[]'::jsonb),
    'unlocked', coalesce((
      select jsonb_agg(to_jsonb(u) - 'profile_id') from public.user_achievements u
      where u.profile_id = me), '[]'::jsonb),
    'borrow_requests', coalesce((
      select jsonb_agg(to_jsonb(b) - 'previous_item_status' || jsonb_build_object(
        'is_lender', b.requester_profile_id <> me,
        'requester_name', private.shown_name(me, b.requester_profile_id),
        'lender_name', coalesce(o.name, private.shown_name(me, b.lender_profile_id)),
        'game', case when private.can_see_game(g.id) then jsonb_build_object(
          'id', g.id, 'title', g.title, 'kind', g.kind, 'cover_url', g.cover_url) end
      ) order by b.updated_at desc)
      from public.borrow_requests b
      join public.user_library_items i on i.id = b.library_item_id
      join public.games g on g.id = i.game_id
      left join public.groups o on o.id = b.lender_group_id
      where b.requester_profile_id = me or b.lender_profile_id = me
        or public.is_group_member(b.lender_group_id)), '[]'::jsonb),
    'notifications', coalesce((
      select jsonb_agg(to_jsonb(n) - array['recipient_profile_id', 'pushed_at'] order by n.created_at desc)
      from (
        select x.* from public.notification_inbox x
        where x.recipient_profile_id = me order by x.created_at desc limit 100
      ) n), '[]'::jsonb)
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- L1: a deleted account does not rewrite the Elo of the people it played with
-- ---------------------------------------------------------------------------

-- In the matches that others wrote down, the person becomes a nameless guest. Their place and
-- rating stay, because the points of their rivals came from them; what they thought does not.
create function private.leave_history(person uuid)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  played record;
begin
  -- Always in the same order, so two deletions cannot wait for each other.
  for played in
    select distinct s.game_id
    from public.session_participants p join public.play_sessions s on s.id = p.session_id
    where p.profile_id = person and s.created_by_profile_id <> person
    order by s.game_id
  loop
    perform private.lock_game_history(played.game_id);
  end loop;
  -- The devices of the others must learn that the name is gone.
  update public.play_sessions s set updated_at = now()
  where s.created_by_profile_id <> person and s.id in (
    select p.session_id from public.session_participants p where p.profile_id = person);
  for played in
    with gone as (
      update public.session_participants p set
        profile_id = null, guest_name = 'Jugador eliminado', fun_rating = null,
        perceived_weight = null, rescued_backlog = false
      from public.play_sessions s
      where s.id = p.session_id and p.profile_id = person and s.created_by_profile_id <> person
      returning s.group_id, s.game_id
    )
    select distinct g.group_id, g.game_id from gone g where g.group_id is not null
    order by g.game_id, g.group_id
  loop
    perform private.refresh_group_averages(played.group_id, played.game_id);
  end loop;
end;
$$;

-- A guest with `elo_before` is someone who deleted their account: they still count as a rival,
-- with the rating they had. Other guests never have one.
create or replace function private.rate_session(target_session_id uuid)
returns uuid[]
language plpgsql security definer
set search_path = public
as $$
declare
  match public.play_sessions;
  is_rated boolean;
  changed uuid[];
begin
  select s.* into match from public.play_sessions s where s.id = target_session_id;
  select match.deleted_at is null and match.visibility <> 'private' and not match.is_coop
    and count(p.profile_id) >= 1 and count(coalesce(p.profile_id::text, p.elo_before::text)) >= 2
    and bool_or(p.rank is not null or p.is_winner)
  into is_rated
  from public.session_participants p where p.session_id = match.id;

  with players as (
    select p.id, p.profile_id,
      -- Without a rank, winning is first and the rest share the last place.
      coalesce(p.rank::int, case when p.is_winner then 1 else 100000 end) as place,
      case when p.profile_id is null then p.elo_before else coalesce((
        select q.elo_after
        from public.session_participants q join public.play_sessions s on s.id = q.session_id
        where q.profile_id = p.profile_id and q.elo_after is not null and s.game_id = match.game_id
          and (s.played_at, s.id) < (match.played_at, match.id)
        order by s.played_at desc, s.id desc limit 1
      ), 1000) end as before
    from public.session_participants p
    where is_rated and p.session_id = match.id
      and (p.profile_id is not null or p.elo_before is not null)
  ), duels as (
    select a.id, a.before, 32.0::float8 / count(*) * sum(
      case when a.place < b.place then 1 when a.place = b.place then 0.5 else 0 end::float8
      - 1 / (1 + power(10::float8, (b.before - a.before) / 400.0::float8))
    ) as delta
    from players a join players b on b.id <> a.id
    group by a.id, a.before
  ), rated as (
    -- Rounds halves away from zero, as the client does.
    select d.id, d.before, d.before + (sign(d.delta) * floor(abs(d.delta) + 0.5))::int as after
    from duels d
  ), old as (
    select p.id, p.profile_id, p.elo_before, p.elo_after, r.before, r.after
    from public.session_participants p left join rated r on r.id = p.id
    where p.session_id = match.id and p.profile_id is not null
      and (p.elo_before, p.elo_after) is distinct from (r.before, r.after)
  ), written as (
    update public.session_participants p set elo_before = o.before, elo_after = o.after
    from old o where p.id = o.id
  )
  select array_agg(o.profile_id) filter (where o.elo_after is distinct from o.after)
  into changed from old o;

  if changed is not null then
    -- So that every device downloads it again.
    update public.play_sessions s set updated_at = now() where s.id = match.id;
  end if;
  return coalesce(changed, '{}');
end;
$$;

-- Editing a match writes its people again: those who are gone keep their rating.
create or replace function private.save_session_people(target_session_id uuid, people jsonb)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  match public.play_sessions;
begin
  if jsonb_typeof(people) is distinct from 'array' or jsonb_array_length(people) not between 1 and 30 then
    raise exception 'invalid_session';
  end if;
  select s.* into match from public.play_sessions s where s.id = target_session_id;
  if exists (
    select 1 from jsonb_to_recordset(people) x (profile_id uuid)
    where x.profile_id is not null and x.profile_id <> match.created_by_profile_id
      and not exists (
        select 1 from public.session_participants p
        where p.session_id = match.id and p.profile_id = x.profile_id)
      and not private.can_view_as(match.created_by_profile_id, x.profile_id, 'friends')
      and not private.can_view_as(match.created_by_profile_id, x.profile_id, 'group')
  ) then
    raise exception 'player_not_available';
  end if;

  with previous as (
    delete from public.session_participants p where p.session_id = match.id
    returning p.profile_id, p.guest_name, p.rank, p.fun_rating, p.perceived_weight,
      p.rescued_backlog, p.elo_before, p.elo_after
  ), gone as (
    select p.guest_name, p.elo_before, p.elo_after,
      row_number() over (partition by p.guest_name order by p.rank nulls last) as seat
    from previous p where p.profile_id is null and p.elo_before is not null
  ), incoming as (
    select x.*, row_number() over (
      partition by x.profile_id, btrim(x.guest_name) order by x.rank nulls last) as seat
    from jsonb_to_recordset(people) x (
      profile_id uuid, guest_name text, rank smallint, score numeric, is_winner boolean,
      faction_or_role text, fun_rating smallint, perceived_weight numeric
    )
  )
  insert into public.session_participants (
    session_id, profile_id, guest_name, rank, score, is_winner, faction_or_role, fun_rating,
    perceived_weight, rescued_backlog, elo_before, elo_after
  )
  select match.id, x.profile_id, btrim(x.guest_name), case when not match.is_coop then x.rank end,
    x.score,
    case when match.is_coop then coalesce(match.coop_won, false)
      else coalesce(x.is_winner, x.rank = 1, false) end,
    nullif(btrim(x.faction_or_role), ''),
    -- What people said about their own evening wins over what the author wrote for them.
    case when x.profile_id = match.created_by_profile_id then x.fun_rating
      else coalesce(o.fun_rating, x.fun_rating) end,
    case when x.profile_id = match.created_by_profile_id then x.perceived_weight
      else coalesce(o.perceived_weight, x.perceived_weight) end,
    coalesce(o.rescued_backlog, false) or exists (
      select 1 from public.user_library_items i
      where i.owner_user_id = x.profile_id and i.game_id = match.game_id
        and i.status = 'backlog' and i.deleted_at is null),
    gone.elo_before, gone.elo_after
  from incoming x
  left join previous o on o.profile_id = x.profile_id
  left join gone on x.profile_id is null and gone.guest_name = btrim(x.guest_name) and gone.seat = x.seat;
end;
$$;

create or replace function public.delete_my_account()
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  me uuid := public.require_profile_id();
begin
  -- Ghosts still playing in someone else's group survive without a creator.
  delete from public.profiles p
  where p.is_ghost and p.created_by_profile_id = me and not exists (
    select 1 from public.group_members m join public.groups g on g.id = m.group_id
    where m.profile_id = p.id and g.owner_id <> me
  );
  -- So do custom games that someone else keeps in their library.
  delete from public.games c
  where c.is_custom and c.created_by_profile_id = me and not exists (
    select 1 from public.user_library_items i
    left join public.groups g on g.id = i.owner_group_id
    where i.game_id = c.id and coalesce(i.owner_user_id, g.owner_id) <> me
  );
  -- Those of a group stay with it; the rest would be left without anyone who can see them.
  delete from public.achievements a
  where a.created_by_profile_id = me and not a.is_builtin and a.group_id is null;
  perform private.leave_history(me);
  delete from auth.users u where u.id = (select auth.uid());
end;
$$;

-- Ghosts can also be deleted one by one. Claiming one leaves nothing here to do.
create function private.on_ghost_deleted()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  perform private.leave_history(old.id);
  return old;
end;
$$;

create trigger profiles_ghost_deleted before delete on public.profiles
  for each row when (old.is_ghost) execute function private.on_ghost_deleted();

revoke execute on all functions in schema private from public, anon, authenticated;
revoke execute on function public.get_activity(), public.delete_my_account()
  from public, anon, authenticated;
grant execute on function public.get_activity(), public.delete_my_account() to authenticated;
