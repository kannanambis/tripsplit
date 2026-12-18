-- Friends join an invite by typing a name + email. No email verification: the invite link grants access,
-- the email is just a "this is me" label that also lets a returning friend (new phone, cleared browser)
-- get back into the SAME member row. The organiser's seat can never be taken this way.

create unique index trip_members_email_per_trip on public.trip_members (trip_id, lower(email)) where email is not null;

drop function public.accept_trip_invite(text, uuid);
create function public.accept_trip_invite(invite_token text, claim_member uuid default null, p_name text default null, p_email text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_trip uuid; v_email text := nullif(lower(btrim(p_email)), ''); v_name text; v_member uuid; v_label text;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  select i.trip_id into v_trip from trip_invites i where i.token = invite_token and i.expires_at > now();
  if v_trip is null then raise exception 'Invite link is invalid or expired'; end if;
  v_name := coalesce(nullif(btrim(p_name), ''), (select name from profiles where id = auth.uid()), 'Guest');

  if exists (select 1 from trip_members where trip_id = v_trip and user_id = auth.uid()) then
    update trip_members set status = 'accepted' where trip_id = v_trip and user_id = auth.uid();
    return v_trip;
  end if;

  if v_email is not null then
    if exists (select 1 from trip_members where trip_id = v_trip and lower(email) = v_email and role = 'admin') then
      raise exception 'That email belongs to the trip organiser. Use a different email.';
    end if;
    -- returning friend: same email as an existing member -> take over that seat (the old session loses access)
    select id, name into v_member, v_label from trip_members where trip_id = v_trip and lower(email) = v_email and role <> 'admin';
  end if;
  if v_member is null and claim_member is not null then
    select id, name into v_member, v_label from trip_members where id = claim_member and trip_id = v_trip and user_id is null;
  end if;

  if v_member is not null then
    update trip_members set user_id = auth.uid(), status = 'accepted', email = coalesce(v_email, email) where id = v_member;
  else
    insert into trip_members (trip_id, user_id, name, email, status, role) values (v_trip, auth.uid(), v_name, v_email, 'accepted', 'member');
  end if;
  insert into activity_logs (trip_id, actor_id, actor_name, action, summary)
  values (v_trip, auth.uid(), v_name, 'joined', coalesce(v_label, v_name) || ' joined the trip');
  return v_trip;
end $$;
grant execute on function public.accept_trip_invite(text, uuid, text, text) to authenticated;
