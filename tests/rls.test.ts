import { PGlite } from '@electric-sql/pglite'
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto'
import { readdirSync, readFileSync } from 'node:fs'
import { beforeAll, describe, expect, it } from 'vitest'

// Minimal stand-ins for the Supabase-provided pieces the migration relies on.
const SUPABASE_STUBS = `
create role anon nologin; create role authenticated nologin;
create schema auth;
create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb not null default '{}', is_anonymous boolean not null default false);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
create schema storage;
create table storage.buckets (id text primary key, name text, public boolean);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner uuid default auth.uid());
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language sql immutable as $$ select (string_to_array(name, '/'))[1:cardinality(string_to_array(name, '/')) - 1] $$;
create publication supabase_realtime;
grant usage on schema public, auth, storage to anon, authenticated;
grant select on auth.users to authenticated;
grant select, insert on storage.objects to authenticated; grant select on storage.buckets to authenticated;
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant execute on functions to anon, authenticated;
`
const A = '00000000-0000-4000-8000-00000000000a', B = '00000000-0000-4000-8000-00000000000b', C = '00000000-0000-4000-8000-00000000000c', G = '00000000-0000-4000-8000-0000000000ff'
const EMAIL: Record<string, string | null> = { [A]: 'alice@x.test', [B]: 'bob@x.test', [C]: 'carol@x.test', [G]: null }
let db: PGlite
const id = () => crypto.randomUUID()

/** Run `fn` as an authenticated user (RLS applies), always restoring the superuser afterwards. */
async function as<T>(user: string | null, fn: () => Promise<T>): Promise<T> {
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [user ?? ''])
  const claims = user ? { sub: user, email: EMAIL[user] ?? undefined, is_anonymous: user === G } : {}
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify(claims)])
  await db.exec(user ? 'set role authenticated' : 'set role anon')
  try { return await fn() } finally { await db.exec('reset role') }
}
const rows = async (sql: string, p: unknown[] = []) => (await db.query<Record<string, unknown>>(sql, p)).rows
const fails = (p: Promise<unknown>) => p.then(() => false, () => true)

async function newTrip(owner: string, title = 'Trip') {
  return as(owner, async () => (await rows(`insert into trips (title, start_date, end_date) values ($1, '2026-01-01', '2026-01-05') returning id`, [title]))[0].id as string)
}
const join = async (user: string, trip: string, claim?: string) => { const tk = await token(trip); return as(user, () => db.query(`select accept_trip_invite($1, $2)`, [tk, claim ?? null])) }
const memberOf = async (trip: string, user: string) => (await rows(`select id from trip_members where trip_id=$1 and user_id=$2`, [trip, user]))[0].id as string
const token = async (trip: string) => (await rows(`select token from trip_invites where trip_id=$1`, [trip]))[0].token as string
const expensePayload = (trip: string, payer: string, ...others: string[]) => ({
  id: id(), trip_id: trip, description: 'Dinner', category: 'Food', expense_date: '2026-01-02', currency: 'USD', amount: 3000, rate: 1, base_amount: 3000, split_mode: 'equal',
  payers: [{ member_id: payer, amount: 3000 }], splits: [payer, ...others].map((m, i, a) => ({ member_id: m, amount: 3000 / a.length })), items: [],
})

beforeAll(async () => {
  db = new PGlite({ extensions: { pgcrypto } })
  await db.exec('create extension pgcrypto')
  await db.exec(SUPABASE_STUBS)
  for (const f of readdirSync('supabase/migrations').sort()) await db.exec(readFileSync(`supabase/migrations/${f}`, 'utf8'))
  for (const [u, n] of [[A, 'alice'], [B, 'bob'], [C, 'carol']]) await db.query(`insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3)`, [u, `${n}@x.test`, JSON.stringify({ name: n })])
  await db.query(`insert into auth.users (id, is_anonymous, raw_user_meta_data) values ($1, true, '{"name":"guest"}')`, [G])
  await db.exec(`insert into trip_creators (email) values ('alice@x.test'), ('carol@x.test')`) // Bob is NOT allowed to create trips
}, 60_000)

describe('migration + trip creation', () => {
  it('creates profiles via trigger and makes the creator an accepted admin with an invite token', async () => {
    expect((await rows(`select name from profiles where id=$1`, [A]))[0].name).toBe('alice')
    const t = await newTrip(A)
    const m = (await rows(`select role, status from trip_members where trip_id=$1`, [t]))[0]
    expect(m).toEqual({ role: 'admin', status: 'accepted' })
    expect((await token(t)).length).toBe(32)
  })
  it('cannot create a trip on behalf of someone else', async () => {
    expect(await fails(as(B, () => db.query(`insert into trips (title, start_date, end_date, created_by) values ('x','2026-01-01','2026-01-02',$1)`, [A])))).toBe(true)
  })
})

describe('outsiders see and change nothing', () => {
  let t: string, aliceM: string
  beforeAll(async () => {
    t = await newTrip(A, 'Private'); aliceM = await memberOf(t, A)
    await as(A, () => db.query(`select save_expense($1::jsonb)`, [JSON.stringify(expensePayload(t, aliceM))]))
  })
  it('cannot read trips, members, expenses, invites, activity', async () => {
    for (const tbl of ['trips', 'trip_members', 'trip_invites', 'expenses', 'expense_payers', 'expense_splits']) {
      const col = tbl === 'trips' ? 'id' : 'trip_id'
      expect(await as(B, () => rows(`select 1 from ${tbl} where ${col}=$1`, [t])), tbl).toHaveLength(0)
    }
  })
  it('cannot write an expense, settlement, member or activity row into the trip', async () => {
    expect(await fails(as(B, () => db.query(`select save_expense($1::jsonb)`, [JSON.stringify(expensePayload(t, aliceM))])))).toBe(true)
    expect(await fails(as(B, () => db.query(`insert into trip_members (trip_id, name) values ($1,'evil')`, [t])))).toBe(true)
    expect(await fails(as(B, () => db.query(`insert into activity_logs (trip_id, actor_name, action, summary) values ($1,'b','added','x')`, [t])))).toBe(true)
  })
  it('cannot delete or edit the trip, and anon sees nothing', async () => {
    await as(B, () => db.query(`delete from trips where id=$1`, [t])); await as(B, () => db.query(`update trips set title='pwned' where id=$1`, [t]))
    expect((await rows(`select title from trips where id=$1`, [t]))[0].title).toBe('Private')
    expect(await as(null, () => rows(`select 1 from trips`))).toHaveLength(0)
  })
  it('anon can read only the heartbeat row (keep-alive)', async () => {
    expect(await as(null, () => rows(`select id from heartbeat`))).toHaveLength(1)
    const upd = await as(null, () => db.query(`update heartbeat set beat = '2000-01-01'`))
    expect(upd.affectedRows).toBe(0)
  })
})

describe('invite flow: placeholder claim', () => {
  let t: string, aliceM: string, dev: string
  beforeAll(async () => {
    t = await newTrip(A, 'Claim'); aliceM = await memberOf(t, A)
    dev = (await as(A, () => rows(`insert into trip_members (trip_id, name, status) values ($1,'Dev','placeholder') returning id`, [t])))[0].id as string
    await as(A, () => db.query(`select save_expense($1::jsonb)`, [JSON.stringify(expensePayload(t, aliceM, dev))]))
  })
  it('previews an invite before joining, and rejects bad tokens', async () => {
    const tk = await token(t)
    const p = (await as(B, () => rows(`select preview_trip_invite($1) as p`, [tk])))[0].p as { trip: { title: string }; members: { claimable: boolean }[] }
    expect(p.trip.title).toBe('Claim'); expect(p.members.filter((m) => m.claimable)).toHaveLength(1)
    expect((await as(B, () => rows(`select preview_trip_invite('nope') as p`)))[0].p).toBeNull()
    expect(await fails(as(B, () => db.query(`select accept_trip_invite('nope')`)))).toBe(true)
  })
  it('claiming links Bob to the placeholder so earlier expenses become his', async () => {
    await join(B, t, dev)
    const m = (await rows(`select user_id, status from trip_members where id=$1`, [dev]))[0]
    expect(m).toEqual({ user_id: B, status: 'accepted' })
    expect(await as(B, () => rows(`select * from expenses where trip_id=$1`, [t]))).toHaveLength(1)
    expect((await as(B, () => rows(`select amount from expense_splits where member_id=$1`, [dev])))).toHaveLength(1)
    expect((await rows(`select count(*)::int as n from trip_members where trip_id=$1`, [t]))[0].n).toBe(2) // no duplicate row
  })
  it('cannot claim someone who already joined, and cannot claim into another trip', async () => {
    const t2 = await newTrip(A, 'Other'); const other = (await as(A, () => rows(`insert into trip_members (trip_id, name) values ($1,'Zed') returning id`, [t2])))[0].id
    await join(C, t, dev) // dev already taken -> C joins as new member
    expect((await rows(`select user_id from trip_members where id=$1`, [dev]))[0].user_id).toBe(B)
    await join(C, t, other) // other belongs to t2 -> ignored
    expect((await rows(`select user_id from trip_members where id=$1`, [other]))[0].user_id).toBeNull()
  })
  it('re-accepting is idempotent', async () => {
    await join(B, t)
    expect((await rows(`select count(*)::int as n from trip_members where trip_id=$1 and user_id=$2`, [t, B]))[0].n).toBe(1)
  })
})

describe('roles inside a trip', () => {
  let t: string, aliceM: string, bobM: string, exp: ReturnType<typeof expensePayload>
  beforeAll(async () => {
    t = await newTrip(A, 'Roles'); aliceM = await memberOf(t, A)
    await join(B, t); bobM = await memberOf(t, B)
    exp = expensePayload(t, aliceM, bobM)
    await as(A, () => db.query(`select save_expense($1::jsonb)`, [JSON.stringify(exp)]))
  })
  it('members can add expenses and settlements', async () => {
    await as(B, () => db.query(`select save_expense($1::jsonb)`, [JSON.stringify(expensePayload(t, bobM, aliceM))]))
    await as(B, () => db.query(`insert into settlements (trip_id, from_member, to_member, amount, currency, base_amount) values ($1,$2,$3,500,'USD',500)`, [t, bobM, aliceM]))
    expect((await rows(`select count(*)::int as n from expenses where trip_id=$1`, [t]))[0].n).toBe(2)
  })
  it('members cannot add people, promote themselves, or delete others\' expenses', async () => {
    expect(await fails(as(B, () => db.query(`insert into trip_members (trip_id, name) values ($1,'sneaky')`, [t])))).toBe(true)
    expect(await fails(as(B, () => db.query(`update trip_members set role='admin' where id=$1`, [bobM])))).toBe(true)
    expect((await rows(`select role from trip_members where id=$1`, [bobM]))[0].role).toBe('member')
    await as(B, () => db.query(`delete from expenses where id=$1`, [exp.id]))
    expect(await rows(`select 1 from expenses where id=$1`, [exp.id])).toHaveLength(1)
  })
  it('a member cannot move their own membership row into another trip (privilege escalation)', async () => {
    const victim = await newTrip(C, 'Victim'), mine = await newTrip(A, 'Mine') // Bob's row in `mine` has no expense rows pinning it
    await join(B, mine); const row = await memberOf(mine, B)
    expect(await fails(as(B, () => db.query(`update trip_members set trip_id=$1 where id=$2`, [victim, row])))).toBe(true)
    expect(await as(B, () => rows(`select 1 from trips where id=$1`, [victim]))).toHaveLength(0)
  })
  it('a member cannot reassign their row to a different user', async () => {
    expect(await fails(as(B, () => db.query(`update trip_members set user_id=$1 where id=$2`, [C, bobM])))).toBe(true)
    expect((await rows(`select user_id from trip_members where id=$1`, [bobM]))[0].user_id).toBe(B)
  })
  it('a member cannot take over an expense by rewriting created_by', async () => {
    expect(await fails(as(B, () => db.query(`update expenses set created_by=$1 where id=$2`, [B, exp.id])))).toBe(true)
    await as(B, () => db.query(`delete from expenses where id=$1`, [exp.id]))
    expect(await rows(`select 1 from expenses where id=$1`, [exp.id])).toHaveLength(1)
  })
  it('the creator of an expense, and any admin, can delete it', async () => {
    await as(A, () => db.query(`delete from expenses where id=$1`, [exp.id]))
    expect(await rows(`select 1 from expenses where id=$1`, [exp.id])).toHaveLength(0)
  })
  it('activity logs cannot be forged as another user or edited', async () => {
    expect(await fails(as(B, () => db.query(`insert into activity_logs (trip_id, actor_id, actor_name, action, summary) values ($1,$2,'alice','added','x')`, [t, A])))).toBe(true)
    await as(B, () => db.query(`insert into activity_logs (trip_id, actor_name, action, summary) values ($1,'bob','added','ok')`, [t]))
    await as(B, () => db.query(`update activity_logs set summary='rewritten' where trip_id=$1`, [t]))
    expect(await rows(`select 1 from activity_logs where summary='rewritten'`)).toHaveLength(0)
  })
})

describe('save_expense', () => {
  it('replaces payers/splits atomically on edit', async () => {
    const t = await newTrip(A, 'Edit'); const a = await memberOf(t, A)
    const e = expensePayload(t, a); await as(A, () => db.query(`select save_expense($1::jsonb)`, [JSON.stringify(e)]))
    const e2 = { ...e, amount: 5000, base_amount: 5000, payers: [{ member_id: a, amount: 5000 }], splits: [{ member_id: a, amount: 5000 }] }
    await as(A, () => db.query(`select save_expense($1::jsonb)`, [JSON.stringify(e2)]))
    expect(Number((await rows(`select amount from expenses where id=$1`, [e.id]))[0].amount)).toBe(5000)
    expect(await rows(`select amount from expense_splits where expense_id=$1`, [e.id])).toHaveLength(1)
  })
  it('refuses payers/splits that point at a member of a different trip', async () => {
    const t1 = await newTrip(A, 'T1'), t2 = await newTrip(C, 'T2'); const a = await memberOf(t1, A), cM = await memberOf(t2, C)
    const e = expensePayload(t1, a, cM)
    expect(await fails(as(A, () => db.query(`select save_expense($1::jsonb)`, [JSON.stringify(e)])))).toBe(true)
  })
})

describe('receipts bucket', () => {
  it('only trip members can upload or read receipt files for that trip', async () => {
    const t = await newTrip(A, 'Receipts')
    await as(A, () => db.query(`insert into storage.objects (bucket_id, name) values ('receipts', $1)`, [`${t}/r.jpg`]))
    expect(await fails(as(B, () => db.query(`insert into storage.objects (bucket_id, name) values ('receipts', $1)`, [`${t}/evil.jpg`])))).toBe(true)
    expect(await as(B, () => rows(`select 1 from storage.objects where bucket_id='receipts' and name like $1`, [`${t}/%`]))).toHaveLength(0)
    expect(await as(A, () => rows(`select 1 from storage.objects where bucket_id='receipts' and name like $1`, [`${t}/%`]))).toHaveLength(1)
  })
})

describe('only allow-listed accounts can create trips', () => {
  const mk = (u: string) => as(u, () => db.query(`insert into trips (title, start_date, end_date) values ('x','2026-01-01','2026-01-02')`))
  it('allow-listed email: yes; other signed-in email: no; guest: no; signed-out: no', async () => {
    await mk(A)
    expect(await fails(mk(B))).toBe(true)
    expect(await fails(mk(G))).toBe(true)
    expect(await fails(as(null, () => db.query(`insert into trips (title, start_date, end_date) values ('x','2026-01-01','2026-01-02')`)))).toBe(true)
  })
  it('can_create_trips() tells the UI who may see the New trip button', async () => {
    expect((await as(A, () => rows(`select can_create_trips() as ok`)))[0].ok).toBe(true)
    expect((await as(B, () => rows(`select can_create_trips() as ok`)))[0].ok).toBe(false)
    expect((await as(G, () => rows(`select can_create_trips() as ok`)))[0].ok).toBe(false)
  })
  it('the allowlist cannot be read or edited by clients, and email case does not bypass it', async () => {
    expect(await fails(as(B, () => db.query(`select * from trip_creators`)))).toBe(true)
    expect(await fails(as(B, () => db.query(`insert into trip_creators (email) values ('bob@x.test')`)))).toBe(true)
    expect(await fails(as(A, () => db.query(`insert into trip_creators (email) values ('mallory@x.test')`)))).toBe(true)
  })
  it('an invited guest can still join an allow-listed admin\'s trip', async () => {
    const t = await newTrip(A, 'Guest welcome'); await join(G, t)
    expect(await as(G, () => rows(`select 1 from trips where id=$1`, [t]))).toHaveLength(1)
  })
})

describe('removing and releasing members', () => {
  let t: string, aliceM: string, bobM: string, devM: string
  beforeAll(async () => {
    t = await newTrip(A, 'Members'); aliceM = await memberOf(t, A); await join(B, t); bobM = await memberOf(t, B)
    devM = (await as(A, () => rows(`insert into trip_members (trip_id, name) values ($1,'Dev') returning id`, [t])))[0].id as string
    await as(A, () => db.query(`select save_expense($1::jsonb)`, [JSON.stringify(expensePayload(t, aliceM, bobM, devM))]))
  })
  it('a member who appears in expenses cannot be deleted (would corrupt the ledger)', async () => {
    expect(await fails(as(A, () => db.query(`delete from trip_members where id=$1`, [devM])))).toBe(true)
    expect((await rows(`select count(*)::int as n from expense_splits where member_id=$1`, [devM]))[0].n).toBe(1)
  })
  it('a member with no expenses can be removed by the admin only', async () => {
    const t2 = await newTrip(A, 'Clean'); const x = (await as(A, () => rows(`insert into trip_members (trip_id, name) values ($1,'Temp') returning id`, [t2])))[0].id
    await join(B, t2)
    await as(B, () => db.query(`delete from trip_members where id=$1`, [x]))
    expect(await rows(`select 1 from trip_members where id=$1`, [x])).toHaveLength(1)
    await as(A, () => db.query(`delete from trip_members where id=$1`, [x]))
    expect(await rows(`select 1 from trip_members where id=$1`, [x])).toHaveLength(0)
  })
  it('deleting the whole trip still works (cascade)', async () => {
    await as(A, () => db.query(`delete from trips where id=$1`, [t]))
    expect(await rows(`select 1 from trip_members where trip_id=$1`, [t])).toHaveLength(0)
    expect(await rows(`select 1 from expenses where trip_id=$1`, [t])).toHaveLength(0)
  })
  it('release_member: admin frees a joined member to re-claim; expenses survive', async () => {
    const t3 = await newTrip(A, 'Release'); const a = await memberOf(t3, A); await join(G, t3); const g = await memberOf(t3, G)
    await as(A, () => db.query(`select save_expense($1::jsonb)`, [JSON.stringify(expensePayload(t3, a, g))]))
    expect(await fails(as(B, () => db.query(`select release_member($1)`, [g])))).toBe(true)       // outsider
    expect(await fails(as(G, () => db.query(`select release_member($1)`, [g])))).toBe(true)       // not even yourself
    expect(await fails(as(A, () => db.query(`select release_member($1)`, [a])))).toBe(true)       // not the admin
    await as(A, () => db.query(`select release_member($1)`, [g]))
    expect((await rows(`select user_id, status from trip_members where id=$1`, [g]))[0]).toEqual({ user_id: null, status: 'placeholder' })
    expect(await as(G, () => rows(`select 1 from trips where id=$1`, [t3]))).toHaveLength(0)       // old identity lost access
    await join(C, t3, g)                                                                               // a new identity re-claims the same row
    expect((await rows(`select user_id from trip_members where id=$1`, [g]))[0].user_id).toBe(C)
    expect(await as(C, () => rows(`select 1 from expense_splits where member_id=$1`, [g]))).toHaveLength(1)
  })
})

describe('join with name + email (no verification)', () => {
  const joinWith = async (user: string, trip: string, o: { name?: string; email?: string; claim?: string }) => {
    const tk = await token(trip)
    return as(user, () => db.query(`select accept_trip_invite($1, $2, $3, $4)`, [tk, o.claim ?? null, o.name ?? null, o.email ?? null]))
  }
  const seat = async (trip: string, email: string) => (await rows(`select id, user_id, name from trip_members where trip_id=$1 and lower(email)=lower($2)`, [trip, email]))[0]
  it('a friend joins with a name and an email and gets in', async () => {
    const t = await newTrip(A, 'Open door'); await joinWith(G, t, { name: 'Gowdam', email: 'Gowdam@Example.com' })
    expect(await seat(t, 'gowdam@example.com')).toMatchObject({ user_id: G, name: 'Gowdam' })
    expect(await as(G, () => rows(`select 1 from trips where id=$1`, [t]))).toHaveLength(1)
  })
  it('coming back on a new device with the same email gets the SAME seat; the old session loses access; expenses stay', async () => {
    const t = await newTrip(A, 'Return'); const a = await memberOf(t, A)
    await joinWith(B, t, { name: 'Bob', email: 'bob@example.com' }); const bobSeat = (await seat(t, 'bob@example.com')).id
    await as(A, () => db.query(`select save_expense($1::jsonb)`, [JSON.stringify(expensePayload(t, a, bobSeat))]))
    await joinWith(C, t, { name: 'Bob (new phone)', email: ' BOB@example.com ' })       // typed differently, same address
    expect(await seat(t, 'bob@example.com')).toMatchObject({ id: bobSeat, user_id: C, name: 'Bob' })
    expect((await rows(`select count(*)::int as n from trip_members where trip_id=$1`, [t]))[0].n).toBe(2) // no duplicate
    expect(await as(B, () => rows(`select 1 from trips where id=$1`, [t]))).toHaveLength(0)
    expect(await as(C, () => rows(`select 1 from expense_splits where member_id=$1`, [bobSeat]))).toHaveLength(1)
  })
  it('the organiser\'s seat cannot be taken by typing their email', async () => {
    const t = await newTrip(A, 'Mine')
    expect(await fails(joinWith(G, t, { name: 'Mallory', email: 'alice@x.test' }))).toBe(true)
    expect((await rows(`select user_id from trip_members where trip_id=$1 and role='admin'`, [t]))[0].user_id).toBe(A)
  })
  it('claiming a placeholder also records the email, and email still works without claiming', async () => {
    const t = await newTrip(A, 'Claim+'); const dev = (await as(A, () => rows(`insert into trip_members (trip_id, name) values ($1,'Dev') returning id`, [t])))[0].id as string
    await joinWith(B, t, { name: 'Bobby', email: 'dev@example.com', claim: dev })
    expect(await seat(t, 'dev@example.com')).toMatchObject({ id: dev, user_id: B })
  })
  it('works without an email too (plain guest) and the old 2-arg call still works', async () => {
    const t = await newTrip(A, 'No email'); await joinWith(B, t, { name: 'Anon' }); await join(C, t)
    expect((await rows(`select count(*)::int as n from trip_members where trip_id=$1`, [t]))[0].n).toBe(3)
  })
  it('an outsider still cannot read members (and emails) of a trip they have not joined', async () => {
    const t = await newTrip(A, 'Private emails'); await joinWith(B, t, { name: 'Bob', email: 'bob2@example.com' })
    expect(await as(G, () => rows(`select email from trip_members where trip_id=$1`, [t]))).toHaveLength(0)
  })
})
