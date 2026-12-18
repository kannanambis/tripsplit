import { createClient, type SupabaseClient, type User as SbUser } from '@supabase/supabase-js'
import { fmt } from '../money'
import { idbGet, idbSet } from '../idb'
import type { Activity, Category, Expense, Member, Settlement, SettleMethod, SplitMode, Trip, TripBundle, User } from '../types'
import { describeDiff } from './activity'
import { uid, type Repo } from './types'

export const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string | undefined
export const SUPABASE_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
export const hasSupabase = Boolean(SUPABASE_URL && SUPABASE_KEY)

interface TripRow { id: string; title: string; emoji: string; start_date: string; end_date: string; base_currency: string; created_by: string; trip_invites?: { token: string }[] }
interface MemberRow { id: string; trip_id: string; user_id: string | null; name: string; email: string | null; status: Member['status']; role: Member['role'] }
interface ExpenseRow { id: string; trip_id: string; description: string; category: string; expense_date: string; notes: string; currency: string; amount: number; rate: number; rate_date: string; base_amount: number; split_mode: string; extras: Expense['extras'] | null; recurring_group: string | null; receipt_path: string | null; created_by: string }
interface ShareRow { expense_id: string; member_id: string; amount: number }
interface ItemRow { id: string; expense_id: string; name: string; amount: number; assignees: string[] }
interface SettlementRow { id: string; trip_id: string; from_member: string; to_member: string; amount: number; currency: string; base_amount: number; method: string; settled_on: string; note: string }
interface ActivityRow { id: string; trip_id: string; actor_name: string; action: Activity['action']; summary: string; diff: string | null; created_at: string }
type Queued = { kind: 'expense'; value: Expense } | { kind: 'settlement'; value: Settlement }

const toTrip = (r: TripRow, token = r.trip_invites?.[0]?.token ?? ''): Trip =>
  ({ id: r.id, title: r.title, emoji: r.emoji, startDate: r.start_date, endDate: r.end_date, baseCurrency: r.base_currency, createdBy: r.created_by, inviteToken: token })
const toMember = (r: MemberRow): Member => ({ id: r.id, tripId: r.trip_id, userId: r.user_id, name: r.name, email: r.email ?? undefined, status: r.status, role: r.role })
const toSettlement = (r: SettlementRow): Settlement => ({ id: r.id, tripId: r.trip_id, fromMember: r.from_member, toMember: r.to_member, amount: r.amount, currency: r.currency, baseAmount: r.base_amount, method: r.method as SettleMethod, date: r.settled_on, note: r.note })
const mapUser = (u: SbUser): User => ({
  id: u.id, isGuest: u.is_anonymous, email: u.email || undefined,
  name: (u.user_metadata?.full_name as string) || (u.user_metadata?.name as string) || u.email?.split('@')[0] || 'Guest',
})
async function q<T>(p: PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await p
  if (error) throw new Error(error.message)
  return data as T
}

export function createSupabaseRepo(): Repo {
  const sb: SupabaseClient = createClient(SUPABASE_URL!, SUPABASE_KEY!, { auth: { flowType: 'pkce', detectSessionInUrl: true, persistSession: true } })
  const redirect = () => location.origin + location.pathname // HashRouter-safe: PKCE returns ?code=, never a #fragment
  const me = async () => { const { data } = await sb.auth.getUser(); if (!data.user) throw new Error('Sign in first'); return mapUser(data.user) }

  // ── offline queue: writes made without a connection are kept in IndexedDB and replayed on reconnect ──
  const getQueue = async () => (await idbGet<Queued[]>('queue').catch(() => undefined)) ?? []
  const enqueue = async (item: Queued) => idbSet('queue', [...(await getQueue()), item])
  const isNetworkError = (e: unknown) => !navigator.onLine || (e instanceof TypeError) || /fetch|network/i.test(String((e as Error)?.message))
  const sendExpense = async (e: Expense) => {
    await q(sb.rpc('save_expense', { p: {
      id: e.id, trip_id: e.tripId, description: e.description, category: e.category, expense_date: e.date, notes: e.notes,
      currency: e.currency, amount: e.amount, rate: e.rate, rate_date: e.rateDate, base_amount: e.baseAmount, split_mode: e.splitMode,
      extras: e.extras ?? null, recurring_group: e.recurringGroup ?? null, receipt_path: e.receiptPath ?? null,
      payers: e.payers.map((x) => ({ member_id: x.memberId, amount: x.amount })),
      splits: e.splits.map((x) => ({ member_id: x.memberId, amount: x.amount })),
      items: (e.items ?? []).map((i) => ({ id: i.id, name: i.name, amount: i.amount, assignees: i.assignees })),
    } }))
  }
  const sendSettlement = async (s: Settlement) => {
    await q(sb.from('settlements').insert({ id: s.id, trip_id: s.tripId, from_member: s.fromMember, to_member: s.toMember, amount: s.amount,
      currency: s.currency, base_amount: s.baseAmount, method: s.method, settled_on: s.date, note: s.note }))
  }
  let flushing = false
  const flush = async () => {
    if (flushing) return
    flushing = true
    try {
      let queue = await getQueue()
      while (queue.length) {
        const [head, ...rest] = queue
        try { await (head.kind === 'expense' ? sendExpense(head.value) : sendSettlement(head.value)) }
        catch (e) { if (isNetworkError(e)) break } // still offline: keep it; a hard error drops that one item
        queue = rest; await idbSet('queue', queue)
      }
    } finally { flushing = false }
  }
  window.addEventListener('online', () => void flush())
  void flush()

  const log = async (a: Omit<Activity, 'id' | 'at' | 'actor'>) => {
    const u = await me()
    await q(sb.from('activity_logs').insert({ trip_id: a.tripId, actor_name: u.name, action: a.action, summary: a.summary, diff: a.diff ?? null }))
  }

  return {
    mode: 'supabase',
    async getUser() { const { data } = await sb.auth.getUser(); return data.user ? mapUser(data.user) : null },
    onAuth(cb) { const { data } = sb.auth.onAuthStateChange((_e, s) => cb(s?.user ? mapUser(s.user) : null)); return () => data.subscription.unsubscribe() },
    async signInGoogle() { const { error } = await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: redirect() } }); if (error) throw error },
    async sendMagicLink(email) { const { error } = await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: redirect() } }); if (error) throw error },
    async verifyOtp(email, token) { const { error } = await sb.auth.verifyOtp({ email, token, type: 'email' }); if (error) throw error },
    async signInGuest(name) { const { error } = await sb.auth.signInAnonymously({ options: { data: { name: name.trim() || 'Guest' } } }); if (error) throw error },
    async linkEmail(email) { const { error } = await sb.auth.updateUser({ email }); if (error) throw error },
    async signOut() { await sb.auth.signOut() },

    async canCreateTrips() { try { return (await q<boolean>(sb.rpc('can_create_trips'))) === true } catch { return false } },
    async removeMember(id) {
      const { error } = await sb.from('trip_members').delete().eq('id', id)
      if (error) throw new Error(/foreign key|violates/i.test(error.message) ? 'This person appears in expenses or payments, so they cannot be deleted. Use "Let them re-join" instead.' : error.message)
    },
    async releaseMember(id) { await q(sb.rpc('release_member', { p_member: id })) },
    async listTrips() {
      const rows = await q<TripRow[]>(sb.from('trips').select('*, trip_invites(token)').order('created_at', { ascending: false }))
      return rows.map((r) => toTrip(r))
    },
    async createTrip(t, creatorName) {
      const row = await q<TripRow>(sb.from('trips').insert({ title: t.title, emoji: t.emoji, start_date: t.startDate, end_date: t.endDate, base_currency: t.baseCurrency }).select('*, trip_invites(token)').single())
      const u = await me()
      if (creatorName && creatorName !== u.name) await q(sb.from('trip_members').update({ name: creatorName }).eq('trip_id', row.id).eq('user_id', u.id))
      return toTrip(row)
    },
    async getBundle(tripId): Promise<TripBundle> {
      const [trip, members, ex, pay, spl, items, set, act] = await Promise.all([
        q<TripRow>(sb.from('trips').select('*, trip_invites(token)').eq('id', tripId).single()),
        q<MemberRow[]>(sb.from('trip_members').select('*').eq('trip_id', tripId)),
        q<ExpenseRow[]>(sb.from('expenses').select('*').eq('trip_id', tripId).order('expense_date', { ascending: false })),
        q<ShareRow[]>(sb.from('expense_payers').select('expense_id, member_id, amount').eq('trip_id', tripId)),
        q<ShareRow[]>(sb.from('expense_splits').select('expense_id, member_id, amount').eq('trip_id', tripId)),
        q<ItemRow[]>(sb.from('expense_items').select('id, expense_id, name, amount, assignees').eq('trip_id', tripId)),
        q<SettlementRow[]>(sb.from('settlements').select('*').eq('trip_id', tripId)),
        q<ActivityRow[]>(sb.from('activity_logs').select('*').eq('trip_id', tripId).order('created_at', { ascending: false }).limit(200)),
      ])
      const shares = (rows: ShareRow[], id: string) => rows.filter((r) => r.expense_id === id).map((r) => ({ memberId: r.member_id, amount: r.amount }))
      let expenses: Expense[] = ex.map((r) => {
        const its = items.filter((i) => i.expense_id === r.id).map((i) => ({ id: i.id, name: i.name, amount: i.amount, assignees: i.assignees }))
        return { id: r.id, tripId: r.trip_id, description: r.description, category: r.category as Category, date: r.expense_date, notes: r.notes,
          currency: r.currency, amount: r.amount, rate: Number(r.rate), rateDate: r.rate_date, baseAmount: r.base_amount, splitMode: r.split_mode as SplitMode,
          payers: shares(pay, r.id), splits: shares(spl, r.id), items: its.length ? its : undefined, extras: r.extras ?? undefined,
          recurringGroup: r.recurring_group ?? undefined, receiptPath: r.receipt_path ?? undefined, createdBy: r.created_by }
      })
      let settlements = set.map(toSettlement)
      // show writes still waiting for a connection, so offline work is visible straight away
      for (const item of await getQueue()) {
        if (item.kind === 'expense' && item.value.tripId === tripId) expenses = [item.value, ...expenses.filter((x) => x.id !== item.value.id)]
        if (item.kind === 'settlement' && item.value.tripId === tripId) settlements = [...settlements, item.value]
      }
      return { trip: toTrip(trip), members: members.map(toMember), expenses, settlements,
        activity: act.map((a) => ({ id: a.id, tripId: a.trip_id, actor: a.actor_name, action: a.action, summary: a.summary, diff: a.diff ?? undefined, at: a.created_at })) }
    },
    async addPlaceholder(tripId, name, email) {
      const row = await q<MemberRow>(sb.from('trip_members').insert({ trip_id: tripId, name, email: email || null, status: email ? 'invited' : 'placeholder', role: 'member' }).select().single())
      await log({ tripId, action: 'joined', summary: `added ${name} as a placeholder` })
      return toMember(row)
    },
    async saveExpense(e, prev) {
      try { await sendExpense(e) } catch (err) { if (isNetworkError(err)) { await enqueue({ kind: 'expense', value: e }); return } throw err }
      await log(prev ? { tripId: e.tripId, action: 'edited', summary: `edited "${e.description}"`, diff: describeDiff(prev, e) }
        : { tripId: e.tripId, action: 'added', summary: `added "${e.description}" (${fmt(e.amount, e.currency)})` })
    },
    async deleteExpense(e) {
      await q(sb.from('expenses').delete().eq('id', e.id))
      await log({ tripId: e.tripId, action: 'deleted', summary: `deleted "${e.description}" (${fmt(e.amount, e.currency)})` })
    },
    async addSettlement(s) {
      try { await sendSettlement(s) } catch (err) { if (isNetworkError(err)) { await enqueue({ kind: 'settlement', value: s }); return } throw err }
      await log({ tripId: s.tripId, action: 'settled', summary: `settled ${fmt(s.amount, s.currency)} via ${s.method}` })
    },
    async previewInvite(token) {
      const r = await q<{ trip: TripRow; members: { id: string; name: string; status: Member['status']; claimable: boolean }[] } | null>(sb.rpc('preview_trip_invite', { invite_token: token }))
      if (!r) return null
      const trip = toTrip(r.trip, token)
      return { trip, members: r.members.map((m) => ({ id: m.id, tripId: trip.id, userId: m.claimable ? null : 'x', name: m.name, status: m.status, role: 'member' as const })) }
    },
    async acceptInvite(token, o) { return q<string>(sb.rpc('accept_trip_invite', { invite_token: token, claim_member: o?.claimMemberId ?? null, p_name: o?.name ?? null, p_email: o?.email ?? null })) },
    async uploadReceipt(tripId, file) {
      const path = `${tripId}/${uid()}.jpg`
      const { error } = await sb.storage.from('receipts').upload(path, file, { contentType: file.type || 'image/jpeg' })
      if (error) throw new Error(error.message)
      return path
    },
    subscribe(tripId, cb) {
      let t: ReturnType<typeof setTimeout> | undefined
      const ping = () => { clearTimeout(t); t = setTimeout(cb, 200) } // one save fires several table events
      let ch = sb.channel(`trip:${tripId}`)
      for (const table of ['trip_members', 'expenses', 'expense_payers', 'expense_splits', 'settlements', 'activity_logs'])
        ch = ch.on('postgres_changes', { event: '*', schema: 'public', table, filter: `trip_id=eq.${tripId}` }, ping)
      ch.subscribe()
      return () => { clearTimeout(t); void sb.removeChannel(ch) }
    },
  }
}
