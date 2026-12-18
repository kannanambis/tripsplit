import { convert, fmt } from '../money'
import type { Activity, Expense, Member, Settlement, Trip, TripBundle, User } from '../types'
import { describeDiff } from './activity'
import { uid, type Repo } from './types'

interface Store {
  users: User[]; currentUserId: string | null
  trips: Trip[]; members: Member[]; expenses: Expense[]; settlements: Settlement[]; activity: Activity[]
}
const KEY = 'tripsplit:demo:v1'
const EVT = 'tripsplit:change'

function seed(): Store {
  const users: User[] = [
    { id: 'u-alice', name: 'Alice', email: 'alice@demo.test' },
    { id: 'u-bob', name: 'Bob', email: 'bob@demo.test' },
    { id: 'u-chloe', name: 'Chloe', email: 'chloe@demo.test' },
  ]
  const tripId = 'trip-tokyo'
  const m = (id: string, userId: string | null, name: string, status: Member['status'], role: Member['role'] = 'member'): Member =>
    ({ id, tripId, userId, name, status, role })
  const members = [m('m-alice', 'u-alice', 'Alice', 'accepted', 'admin'), m('m-bob', 'u-bob', 'Bob', 'accepted'),
    m('m-chloe', 'u-chloe', 'Chloe', 'accepted'), m('m-dev', null, 'Dev (not joined yet)', 'placeholder')]
  const split = (ids: string[], amt: number) => ids.map((memberId, i) => ({ memberId, amount: Math.floor(amt / ids.length) + (i < amt % ids.length ? 1 : 0) }))
  const all = members.map((x) => x.id)
  const ex = (id: string, description: string, category: Expense['category'], currency: string, amount: number, rate: number, payer: string, date: string): Expense => ({
    id, tripId, description, category, date, notes: '', currency, amount, rate, rateDate: date,
    baseAmount: convert(amount, currency, 'USD', rate), splitMode: 'equal', payers: [{ memberId: payer, amount }],
    splits: split(all, amount), createdBy: 'u-alice',
  })
  const expenses = [
    ex('e1', 'Flights SIN→NRT', 'Flights', 'USD', 118000, 1, 'm-alice', '2026-03-01'),
    ex('e2', 'Ramen dinner', 'Food', 'JPY', 14800, 0.0065, 'm-bob', '2026-03-02'),
    ex('e3', 'Shinkansen to Kyoto', 'Transport', 'JPY', 56000, 0.0065, 'm-chloe', '2026-03-03'),
    ex('e4', 'Airbnb Kyoto (3 nights)', 'Hotel', 'EUR', 45000, 1.07, 'm-bob', '2026-03-03'),
  ]
  return { users, currentUserId: 'u-alice', members, expenses, settlements: [], activity: [],
    trips: [{ id: tripId, title: 'Tokyo & Kyoto 2026', emoji: '🗼', startDate: '2026-03-01', endDate: '2026-03-08', baseCurrency: 'USD', createdBy: 'u-alice', inviteToken: 'demo-invite-tokyo' }] }
}
const load = (): Store => { try { const s = localStorage.getItem(KEY); if (s) return JSON.parse(s) as Store } catch { /* corrupt */ } const s = seed(); save(s); return s }
const save = (s: Store) => { localStorage.setItem(KEY, JSON.stringify(s)); window.dispatchEvent(new Event(EVT)) }

export function createLocalRepo(): Repo {
  const authCbs = new Set<(u: User | null) => void>()
  const cur = (s = load()) => s.users.find((u) => u.id === s.currentUserId) ?? null
  const emitAuth = () => authCbs.forEach((cb) => cb(cur()))
  const need = (s: Store) => { const u = cur(s); if (!u) throw new Error('Sign in first'); return u }
  const mine = (s: Store, tripId: string) => s.members.find((x) => x.tripId === tripId && x.userId === cur(s)?.id && x.status === 'accepted')
  const guard = (s: Store, tripId: string) => { const me = mine(s, tripId); if (!me) throw new Error('Not a member of this trip'); return me }
  const log = (s: Store, a: Omit<Activity, 'id' | 'at' | 'actor'>) =>
    s.activity.unshift({ id: uid(), at: new Date().toISOString(), actor: cur(s)?.name ?? 'Someone', ...a })
  const signInAs = (name: string, email?: string, isGuest?: boolean) => {
    const s = load()
    let u = email ? s.users.find((x) => x.email === email) : undefined
    if (!u) { u = { id: uid(), name, email, isGuest }; s.users.push(u) }
    s.currentUserId = u.id; save(s); emitAuth()
  }

  return {
    mode: 'demo',
    demoUsers: () => load().users,
    switchUser(id) { const s = load(); s.currentUserId = id; save(s); emitAuth() },
    async getUser() { return cur() },
    onAuth(cb) { authCbs.add(cb); return () => { authCbs.delete(cb) } },
    async signInGoogle() { signInAs('Demo Google User', 'google@demo.test') },
    async sendMagicLink() { /* demo: any 6 digits verify */ },
    async verifyOtp(email, code) {
      if (!/^\d{6}$/.test(code)) throw new Error('Enter any 6 digits in demo mode')
      signInAs(email.split('@')[0], email)
    },
    async signInGuest(name) { signInAs(name.trim() || 'Guest', undefined, true) },
    async linkEmail(email) { const s = load(), u = need(s); u.email = email; u.isGuest = false; save(s); emitAuth() },
    async signOut() { const s = load(); s.currentUserId = null; save(s); emitAuth() },

    async canCreateTrips() { return true }, // demo mode: everyone is their own admin
    async removeMember(id) {
      const s = load(), m = s.members.find((x) => x.id === id); if (!m) return
      if (guard(s, m.tripId).role !== 'admin') throw new Error('Only the trip admin can remove people')
      const used = s.expenses.some((e) => e.payers.some((p) => p.memberId === id) || e.splits.some((p) => p.memberId === id)) || s.settlements.some((x) => x.fromMember === id || x.toMember === id)
      if (used) throw new Error('This person appears in expenses or payments, so they cannot be deleted. Use "Let them re-join" instead.')
      s.members = s.members.filter((x) => x.id !== id); save(s)
    },
    async releaseMember(id) {
      const s = load(), m = s.members.find((x) => x.id === id); if (!m) return
      if (guard(s, m.tripId).role !== 'admin') throw new Error('Only the trip admin can do this')
      if (m.role === 'admin') throw new Error('You cannot release an admin')
      m.userId = null; m.status = 'placeholder'; log(s, { tripId: m.tripId, action: 'joined', summary: `${m.name} was reset so they can re-join` }); save(s)
    },
    async listTrips() {
      const s = load(), u = cur(s)
      const ids = new Set(s.members.filter((x) => x.userId === u?.id && x.status === 'accepted').map((x) => x.tripId))
      return s.trips.filter((t) => ids.has(t.id))
    },
    async createTrip(t, creatorName) {
      const s = load(), u = need(s)
      const trip: Trip = { ...t, id: uid(), createdBy: u.id, inviteToken: uid().replace(/-/g, '') }
      s.trips.push(trip)
      s.members.push({ id: uid(), tripId: trip.id, userId: u.id, name: creatorName || u.name, email: u.email, status: 'accepted', role: 'admin' })
      save(s); return trip
    },
    async getBundle(tripId): Promise<TripBundle> {
      const s = load(); guard(s, tripId)
      return { trip: s.trips.find((t) => t.id === tripId)!, members: s.members.filter((m) => m.tripId === tripId),
        expenses: s.expenses.filter((e) => e.tripId === tripId).sort((a, b) => b.date.localeCompare(a.date)),
        settlements: s.settlements.filter((x) => x.tripId === tripId), activity: s.activity.filter((a) => a.tripId === tripId) }
    },
    async addPlaceholder(tripId, name, email) {
      const s = load(); if (guard(s, tripId).role !== 'admin') throw new Error('Only the trip admin can add people')
      const member: Member = { id: uid(), tripId, userId: null, name, email, status: email ? 'invited' : 'placeholder', role: 'member' }
      s.members.push(member); log(s, { tripId, action: 'joined', summary: `added ${name} as a placeholder` }); save(s); return member
    },
    async saveExpense(e, prev) {
      const s = load(); guard(s, e.tripId)
      e = { ...e, createdBy: e.createdBy || cur(s)?.id || '' }
      const i = s.expenses.findIndex((x) => x.id === e.id)
      if (i >= 0) s.expenses[i] = e; else s.expenses.push(e)
      log(s, prev ? { tripId: e.tripId, action: 'edited', summary: `edited "${e.description}"`, diff: describeDiff(prev, e) }
        : { tripId: e.tripId, action: 'added', summary: `added "${e.description}" (${fmt(e.amount, e.currency)})` })
      save(s)
    },
    async deleteExpense(e) {
      const s = load(), me = guard(s, e.tripId)
      if (me.role !== 'admin' && e.createdBy !== cur(s)?.id) throw new Error('Only the creator or an admin can delete this')
      s.expenses = s.expenses.filter((x) => x.id !== e.id)
      log(s, { tripId: e.tripId, action: 'deleted', summary: `deleted "${e.description}" (${fmt(e.amount, e.currency)})` }); save(s)
    },
    async addSettlement(x) {
      const s = load(); guard(s, x.tripId); s.settlements.push(x)
      const n = (id: string) => s.members.find((m) => m.id === id)?.name ?? '?'
      log(s, { tripId: x.tripId, action: 'settled', summary: `${n(x.fromMember)} paid ${n(x.toMember)} ${fmt(x.amount, x.currency)} (${x.method})` }); save(s)
    },
    async previewInvite(token) {
      const s = load(), trip = s.trips.find((t) => t.inviteToken === token)
      return trip ? { trip, members: s.members.filter((m) => m.tripId === trip.id) } : null
    },
    async acceptInvite(token, o) {
      const s = load(), u = need(s), trip = s.trips.find((t) => t.inviteToken === token)
      if (!trip) throw new Error('Invite link is invalid or expired')
      const email = o?.email?.trim().toLowerCase() || undefined, name = o?.name?.trim() || u.name
      const mine = s.members.find((m) => m.tripId === trip.id && m.userId === u.id)
      if (mine) { mine.status = 'accepted'; save(s); return trip.id }
      if (email && s.members.some((m) => m.tripId === trip.id && m.role === 'admin' && m.email?.toLowerCase() === email)) throw new Error('That email belongs to the trip organiser. Use a different email.')
      // same email as an existing seat = returning friend: take that seat over (the old session loses access)
      const seat = (email ? s.members.find((m) => m.tripId === trip.id && m.role !== 'admin' && m.email?.toLowerCase() === email) : undefined)
        ?? (o?.claimMemberId ? s.members.find((m) => m.id === o.claimMemberId && m.tripId === trip.id && m.userId === null) : undefined)
      if (seat) { seat.userId = u.id; seat.status = 'accepted'; seat.email = email ?? seat.email }
      else s.members.push({ id: uid(), tripId: trip.id, userId: u.id, name, email, status: 'accepted', role: 'member' })
      log(s, { tripId: trip.id, action: 'joined', summary: `${seat?.name ?? name} joined the trip` })
      save(s); return trip.id
    },
    async uploadReceipt() { return '' }, // demo mode keeps no image blobs
    subscribe(_tripId, cb) {
      window.addEventListener(EVT, cb); window.addEventListener('storage', cb)
      return () => { window.removeEventListener(EVT, cb); window.removeEventListener('storage', cb) }
    },
  }
}
