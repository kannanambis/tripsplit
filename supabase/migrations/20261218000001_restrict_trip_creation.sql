-- Only allow-listed, signed-in (non-guest) emails may create trips. Everyone else can only join by invite.
-- The allowlist itself is NOT in this repo (it's public): add your email once in the SQL editor:
--   insert into public.trip_creators (email) values ('you@example.com');

create table public.trip_creators (email text primary key check (email = lower(email)));
alter table public.trip_creators enable row level security;   -- no policies: clients can never read or write it
revoke all on public.trip_creators from anon, authenticated;

create function public.can_create_trips() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false
     and exists (select 1 from trip_creators where email = lower(auth.jwt() ->> 'email'));
$$;
grant execute on function public.can_create_trips() to authenticated;

drop policy trips_insert on public.trips;
create policy trips_insert on public.trips for insert to authenticated
  with check (created_by = auth.uid() and public.can_create_trips());

-- Removing a member must never silently delete their payer/split rows (that would corrupt expenses).
-- NO ACTION blocks the delete if anything still references the member; deleting a whole trip still cascades.
alter table public.expense_payers drop constraint expense_payers_member_id_trip_id_fkey,
  add constraint expense_payers_member_id_trip_id_fkey foreign key (member_id, trip_id) references public.trip_members(id, trip_id);
alter table public.expense_splits drop constraint expense_splits_member_id_trip_id_fkey,
  add constraint expense_splits_member_id_trip_id_fkey foreign key (member_id, trip_id) references public.trip_members(id, trip_id);
alter table public.settlements drop constraint settlements_from_member_trip_id_fkey,
  add constraint settlements_from_member_trip_id_fkey foreign key (from_member, trip_id) references public.trip_members(id, trip_id);
alter table public.settlements drop constraint settlements_to_member_trip_id_fkey,
  add constraint settlements_to_member_trip_id_fkey foreign key (to_member, trip_id) references public.trip_members(id, trip_id);

-- Admin: turn a joined member back into a claimable placeholder (e.g. a guest who logged out and lost access).
-- Their expenses stay; the person re-opens the invite link and claims the name again.
create function public.release_member(p_member uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m trip_members;
begin
  select * into m from trip_members where id = p_member;
  if not found or not public.is_trip_admin(m.trip_id) then raise exception 'Not allowed'; end if;
  if m.user_id = auth.uid() or m.role = 'admin' then raise exception 'You cannot release an admin'; end if;
  update trip_members set user_id = null, status = 'placeholder' where id = p_member;
  insert into activity_logs (trip_id, actor_id, actor_name, action, summary)
  values (m.trip_id, auth.uid(), coalesce((select name from profiles where id = auth.uid()), 'Admin'), 'joined', m.name || ' was reset so they can re-join');
end $$;
grant execute on function public.release_member(uuid) to authenticated;
