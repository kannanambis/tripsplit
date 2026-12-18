-- TripSplit schema. Paste into Supabase Dashboard -> SQL Editor -> Run. Safe to run once on a fresh project.
create extension if not exists pgcrypto;

-- ───────── tables ─────────
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null default 'Traveller',
  email text
);

create table public.trips (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  emoji text not null default '✈️',
  start_date date not null,
  end_date date not null,
  base_currency text not null default 'USD',
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now()
);

create table public.trip_members (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,   -- null = placeholder
  name text not null,
  email text,
  status text not null default 'placeholder' check (status in ('invited','accepted','declined','placeholder')),
  role text not null default 'member' check (role in ('admin','member')),
  created_at timestamptz not null default now()
);
alter table public.trip_members add constraint trip_members_id_trip unique (id, trip_id);  -- target for composite FKs below
create unique index trip_members_one_user_per_trip on public.trip_members (trip_id, user_id) where user_id is not null;

create table public.trip_invites (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  token text not null unique default encode(gen_random_bytes(16), 'hex'),
  created_by uuid default auth.uid(),
  expires_at timestamptz not null default now() + interval '90 days'
);

create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  description text not null,
  category text not null default 'Other',
  expense_date date not null,
  notes text not null default '',
  currency text not null,
  amount bigint not null check (amount >= 0),               -- minor units of `currency`
  rate numeric not null default 1,                          -- units of base per 1 `currency`
  rate_date text not null default '',
  base_amount bigint not null,                              -- minor units of trip base currency
  split_mode text not null check (split_mode in ('equal','exact','percent','shares','itemized')),
  extras jsonb,                                             -- {tax, service, tip} for itemized
  recurring_group uuid,
  receipt_path text,
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  constraint expenses_id_trip unique (id, trip_id)
);
create table public.expense_payers (
  expense_id uuid not null,
  trip_id uuid not null references public.trips(id) on delete cascade,
  member_id uuid not null,
  amount bigint not null,
  primary key (expense_id, member_id),
  -- composite FKs: payer/split rows must belong to the SAME trip as the expense and the member
  foreign key (expense_id, trip_id) references public.expenses(id, trip_id) on delete cascade,
  foreign key (member_id, trip_id) references public.trip_members(id, trip_id) on delete cascade
);
create table public.expense_splits (
  expense_id uuid not null,
  trip_id uuid not null references public.trips(id) on delete cascade,
  member_id uuid not null,
  amount bigint not null,
  primary key (expense_id, member_id),
  -- composite FKs: payer/split rows must belong to the SAME trip as the expense and the member
  foreign key (expense_id, trip_id) references public.expenses(id, trip_id) on delete cascade,
  foreign key (member_id, trip_id) references public.trip_members(id, trip_id) on delete cascade
);
create table public.expense_items (
  id uuid primary key default gen_random_uuid(),
  expense_id uuid not null,
  trip_id uuid not null references public.trips(id) on delete cascade,
  name text not null,
  amount bigint not null,
  assignees uuid[] not null default '{}',
  foreign key (expense_id, trip_id) references public.expenses(id, trip_id) on delete cascade
);
create table public.settlements (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  from_member uuid not null,
  to_member uuid not null,
  amount bigint not null check (amount > 0),
  currency text not null,
  base_amount bigint not null,
  method text not null default 'cash',
  settled_on date not null default current_date,
  note text not null default '',
  created_at timestamptz not null default now(),
  foreign key (from_member, trip_id) references public.trip_members(id, trip_id) on delete cascade,
  foreign key (to_member, trip_id) references public.trip_members(id, trip_id) on delete cascade
);
create table public.activity_logs (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  actor_id uuid not null default auth.uid(),
  actor_name text not null,
  action text not null,
  summary text not null,
  diff text,
  created_at timestamptz not null default now()
);
create table public.heartbeat (id int primary key default 1, beat timestamptz not null default now(), check (id = 1));
insert into public.heartbeat default values;

create index on public.trip_members (user_id);
create index on public.trip_members (trip_id);
create index on public.expenses (trip_id, expense_date desc);
create index on public.settlements (trip_id);
create index on public.activity_logs (trip_id, created_at desc);

-- ───────── helpers (SECURITY DEFINER avoids RLS recursion on trip_members) ─────────
create function public.is_trip_member(p_trip uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from trip_members where trip_id = p_trip and user_id = auth.uid() and status = 'accepted');
$$;
create function public.is_trip_admin(p_trip uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from trip_members where trip_id = p_trip and user_id = auth.uid() and status = 'accepted' and role = 'admin');
$$;
create function public.shares_trip_with(p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from trip_members a join trip_members b on a.trip_id = b.trip_id
    where a.user_id = auth.uid() and a.status = 'accepted' and b.user_id = p_user);
$$;

-- profile row for every new auth user (incl. anonymous guests)
create function public.handle_new_user() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id, name, email)
  values (new.id, coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name', split_part(new.email, '@', 1), 'Guest'), new.email)
  on conflict do nothing;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- creator becomes admin member + gets an invite token
create function public.handle_new_trip() returns trigger language plpgsql security definer set search_path = public as $$
declare pname text; pemail text;
begin
  select name, email into pname, pemail from profiles where id = new.created_by;
  insert into trip_members (trip_id, user_id, name, email, status, role)
  values (new.id, new.created_by, coalesce(pname, 'Me'), pemail, 'accepted', 'admin');
  insert into trip_invites (trip_id, created_by) values (new.id, new.created_by);
  return new;
end $$;
create trigger on_trip_created after insert on public.trips for each row execute function public.handle_new_trip();

-- ───────── RLS ─────────
alter table public.profiles enable row level security;
alter table public.trips enable row level security;
alter table public.trip_members enable row level security;
alter table public.trip_invites enable row level security;
alter table public.expenses enable row level security;
alter table public.expense_payers enable row level security;
alter table public.expense_splits enable row level security;
alter table public.expense_items enable row level security;
alter table public.settlements enable row level security;
alter table public.activity_logs enable row level security;
alter table public.heartbeat enable row level security;

create policy profiles_read on public.profiles for select to authenticated using (id = auth.uid() or public.shares_trip_with(id));
create policy profiles_update on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

create policy trips_read on public.trips for select to authenticated using (public.is_trip_member(id) or created_by = auth.uid());
create policy trips_insert on public.trips for insert to authenticated with check (created_by = auth.uid());
create policy trips_update on public.trips for update to authenticated using (public.is_trip_admin(id));
create policy trips_delete on public.trips for delete to authenticated using (public.is_trip_admin(id));

create policy members_read on public.trip_members for select to authenticated using (public.is_trip_member(trip_id) or user_id = auth.uid());
create policy members_insert on public.trip_members for insert to authenticated with check (public.is_trip_admin(trip_id) and user_id is null);
create policy members_update on public.trip_members for update to authenticated
  using (public.is_trip_admin(trip_id) or user_id = auth.uid())
  with check (public.is_trip_admin(trip_id) or (user_id = auth.uid() and role = 'member'));
create policy members_delete on public.trip_members for delete to authenticated using (public.is_trip_admin(trip_id));

create policy invites_read on public.trip_invites for select to authenticated using (public.is_trip_member(trip_id));
create policy invites_write on public.trip_invites for all to authenticated using (public.is_trip_admin(trip_id)) with check (public.is_trip_admin(trip_id));

create policy expenses_read on public.expenses for select to authenticated using (public.is_trip_member(trip_id));
create policy expenses_insert on public.expenses for insert to authenticated with check (public.is_trip_member(trip_id) and created_by = auth.uid());
create policy expenses_update on public.expenses for update to authenticated using (public.is_trip_member(trip_id)) with check (public.is_trip_member(trip_id));
create policy expenses_delete on public.expenses for delete to authenticated using (created_by = auth.uid() or public.is_trip_admin(trip_id));

do $$ declare t text; begin
  foreach t in array array['expense_payers','expense_splits','expense_items'] loop
    execute format('create policy %I on public.%I for select to authenticated using (public.is_trip_member(trip_id))', t||'_read', t);
    execute format('create policy %I on public.%I for all to authenticated using (public.is_trip_member(trip_id)) with check (public.is_trip_member(trip_id))', t||'_write', t);
  end loop;
end $$;

create policy settlements_read on public.settlements for select to authenticated using (public.is_trip_member(trip_id));
create policy settlements_insert on public.settlements for insert to authenticated with check (public.is_trip_member(trip_id));
create policy settlements_delete on public.settlements for delete to authenticated using (public.is_trip_admin(trip_id));

create policy activity_read on public.activity_logs for select to authenticated using (public.is_trip_member(trip_id));
create policy activity_insert on public.activity_logs for insert to authenticated with check (public.is_trip_member(trip_id) and actor_id = auth.uid());

-- keep-alive: anyone may read the single heartbeat row (that GET is what stops the free-tier pause)
create policy heartbeat_read on public.heartbeat for select to anon, authenticated using (true);

-- Identity columns are immutable from the client. RLS only checks WHO may update a row, not WHICH columns,
-- so without this a member could move their membership row into any trip (trip_id) or take over an
-- expense's creator rights (created_by). Column-level grants close both.
revoke update on public.trip_members from anon, authenticated;
grant update (name, email, role, status) on public.trip_members to authenticated;
revoke update on public.expenses from anon, authenticated;
grant update (description, category, expense_date, notes, currency, amount, rate, rate_date, base_amount, split_mode, extras, receipt_path) on public.expenses to authenticated;
revoke update on public.trips from anon, authenticated;
grant update (title, emoji, start_date, end_date, base_currency) on public.trips to authenticated;

-- ───────── RPCs ─────────
-- Look at an invite before joining (the caller is not a member yet, so RLS would hide everything).
create function public.preview_trip_invite(invite_token text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare t trips; begin
  select tr.* into t from trips tr join trip_invites i on i.trip_id = tr.id where i.token = invite_token and i.expires_at > now();
  if not found then return null; end if;
  return jsonb_build_object(
    'trip', to_jsonb(t),
    'members', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name, 'status', m.status, 'claimable', m.user_id is null)), '[]'::jsonb)
                from trip_members m where m.trip_id = t.id));
end $$;

-- Join a trip. claim_member links the caller to an existing placeholder so past expenses become theirs.
create function public.accept_trip_invite(invite_token text, claim_member uuid default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_trip uuid; v_name text; v_email text; v_claimed text;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  select i.trip_id into v_trip from trip_invites i where i.token = invite_token and i.expires_at > now();
  if v_trip is null then raise exception 'Invite link is invalid or expired'; end if;
  select name, email into v_name, v_email from profiles where id = auth.uid();

  if exists (select 1 from trip_members where trip_id = v_trip and user_id = auth.uid()) then
    update trip_members set status = 'accepted' where trip_id = v_trip and user_id = auth.uid();
  else
    update trip_members set user_id = auth.uid(), status = 'accepted', email = coalesce(email, v_email)
      where id = claim_member and trip_id = v_trip and user_id is null returning name into v_claimed;
    if v_claimed is null then
      insert into trip_members (trip_id, user_id, name, email, status, role)
      values (v_trip, auth.uid(), coalesce(v_name, 'Guest'), v_email, 'accepted', 'member');
    end if;
    insert into activity_logs (trip_id, actor_id, actor_name, action, summary)
    values (v_trip, auth.uid(), coalesce(v_name, 'Guest'), 'joined', coalesce(v_claimed, v_name, 'Guest') || ' joined the trip');
  end if;
  return v_trip;
end $$;

-- Atomic expense save (invoker rights: RLS still applies). p = full expense incl. payers/splits/items.
create function public.save_expense(p jsonb) returns void
language plpgsql security invoker set search_path = public as $$
declare e_id uuid := (p->>'id')::uuid; t_id uuid := (p->>'trip_id')::uuid; x jsonb;
begin
  insert into expenses (id, trip_id, description, category, expense_date, notes, currency, amount, rate, rate_date, base_amount, split_mode, extras, recurring_group, receipt_path, created_by)
  values (e_id, t_id, p->>'description', p->>'category', (p->>'expense_date')::date, coalesce(p->>'notes',''), p->>'currency', (p->>'amount')::bigint,
          (p->>'rate')::numeric, coalesce(p->>'rate_date',''), (p->>'base_amount')::bigint, p->>'split_mode', p->'extras',
          nullif(p->>'recurring_group','')::uuid, nullif(p->>'receipt_path',''), auth.uid())
  on conflict (id) do update set description = excluded.description, category = excluded.category, expense_date = excluded.expense_date,
    notes = excluded.notes, currency = excluded.currency, amount = excluded.amount, rate = excluded.rate, rate_date = excluded.rate_date,
    base_amount = excluded.base_amount, split_mode = excluded.split_mode, extras = excluded.extras, receipt_path = excluded.receipt_path;
  delete from expense_payers where expense_id = e_id;
  delete from expense_splits where expense_id = e_id;
  delete from expense_items where expense_id = e_id;
  for x in select * from jsonb_array_elements(p->'payers') loop
    insert into expense_payers values (e_id, t_id, (x->>'member_id')::uuid, (x->>'amount')::bigint); end loop;
  for x in select * from jsonb_array_elements(p->'splits') loop
    insert into expense_splits values (e_id, t_id, (x->>'member_id')::uuid, (x->>'amount')::bigint); end loop;
  for x in select * from jsonb_array_elements(coalesce(p->'items','[]'::jsonb)) loop
    insert into expense_items (id, expense_id, trip_id, name, amount, assignees)
    values ((x->>'id')::uuid, e_id, t_id, x->>'name', (x->>'amount')::bigint, array(select jsonb_array_elements_text(x->'assignees')::uuid)); end loop;
end $$;

-- ───────── Storage: private receipts bucket, files live under <trip_id>/<file> ─────────
insert into storage.buckets (id, name, public) values ('receipts', 'receipts', false) on conflict do nothing;
create policy receipts_read on storage.objects for select to authenticated
  using (bucket_id = 'receipts' and public.is_trip_member(((storage.foldername(name))[1])::uuid));
create policy receipts_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'receipts' and public.is_trip_member(((storage.foldername(name))[1])::uuid));
create policy receipts_delete on storage.objects for delete to authenticated
  using (bucket_id = 'receipts' and public.is_trip_admin(((storage.foldername(name))[1])::uuid));

-- ───────── Realtime ─────────
alter publication supabase_realtime add table public.trip_members, public.expenses, public.expense_payers,
  public.expense_splits, public.settlements, public.activity_logs;

grant execute on function public.preview_trip_invite(text) to authenticated;
grant execute on function public.accept_trip_invite(text, uuid) to authenticated;
grant execute on function public.save_expense(jsonb) to authenticated;
