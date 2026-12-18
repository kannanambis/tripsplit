import { allocate } from './money'
import type { Expense, Settlement, Transfer, View } from './types'

type Bal = Record<string, number>
const add = (b: Bal, id: string, v: number) => { b[id] = (b[id] ?? 0) + v }

/** Expense amounts expressed in the chosen view, with payer/split rows summing exactly to the total. */
function inView(e: Expense, view: View) {
  const pw = e.payers.map((p) => p.amount), sw = e.splits.map((s) => s.amount)
  if (view.kind === 'native') return { payers: e.payers, splits: e.splits }
  const pa = allocate(e.baseAmount, pw), sa = allocate(e.baseAmount, sw)
  return {
    payers: e.payers.map((p, i) => ({ memberId: p.memberId, amount: pa[i] })),
    splits: e.splits.map((s, i) => ({ memberId: s.memberId, amount: sa[i] })),
  }
}
const keep = (cur: string, view: View) => view.kind === 'base' || view.currency === cur
const sAmt = (s: Settlement, view: View) => (view.kind === 'base' ? s.baseAmount : s.amount)

/** Net balance per member: positive = is owed money, negative = owes. */
export function computeBalances(expenses: Expense[], settlements: Settlement[], view: View): Bal {
  const b: Bal = {}
  for (const e of expenses) {
    if (!keep(e.currency, view)) continue
    const v = inView(e, view)
    v.payers.forEach((p) => add(b, p.memberId, p.amount))
    v.splits.forEach((s) => add(b, s.memberId, -s.amount))
  }
  for (const s of settlements) {
    if (!keep(s.currency, view)) continue
    add(b, s.fromMember, sAmt(s, view)); add(b, s.toMember, -sAmt(s, view))
  }
  return b
}

export function nativeCurrencies(expenses: Expense[], settlements: Settlement[]): string[] {
  return [...new Set([...expenses.map((e) => e.currency), ...settlements.map((s) => s.currency)])].sort()
}

/** Who owes whom without netting across third parties ("Direct Debts"). */
export function directDebts(expenses: Expense[], settlements: Settlement[], view: View): Transfer[] {
  const d: Record<string, Record<string, number>> = {}
  const bump = (a: string, b: string, v: number) => { (d[a] ??= {})[b] = (d[a][b] ?? 0) + v }
  for (const e of expenses) {
    if (!keep(e.currency, view)) continue
    const v = inView(e, view)
    const w = v.payers.map((p) => p.amount)
    for (const s of v.splits) {
      const parts = allocate(s.amount, w)
      v.payers.forEach((p, i) => { if (p.memberId !== s.memberId) bump(s.memberId, p.memberId, parts[i]) })
    }
  }
  for (const s of settlements) if (keep(s.currency, view)) bump(s.fromMember, s.toMember, -sAmt(s, view))
  const out: Transfer[] = []
  const ids = Object.keys(d)
  const seen = new Set<string>()
  for (const a of ids) for (const b of Object.keys(d[a])) {
    const key = [a, b].sort().join('|')
    if (seen.has(key)) continue
    seen.add(key)
    const net = (d[a]?.[b] ?? 0) - (d[b]?.[a] ?? 0)
    if (net > 0) out.push({ from: a, to: b, amount: net })
    else if (net < 0) out.push({ from: b, to: a, amount: -net })
  }
  return out
}

function greedy(b: Bal): Transfer[] {
  const cr = Object.entries(b).filter(([, v]) => v > 0).map(([id, v]) => ({ id, v })).sort((x, y) => y.v - x.v)
  const de = Object.entries(b).filter(([, v]) => v < 0).map(([id, v]) => ({ id, v: -v })).sort((x, y) => y.v - x.v)
  const out: Transfer[] = []
  while (cr.length && de.length) {
    const c = cr[0], d = de[0], amt = Math.min(c.v, d.v)
    out.push({ from: d.id, to: c.id, amount: amt })
    c.v -= amt; d.v -= amt
    if (c.v === 0) cr.shift()
    if (d.v === 0) de.shift()
    cr.sort((x, y) => y.v - x.v); de.sort((x, y) => y.v - x.v)
  }
  return out
}

const EXACT_LIMIT = 16
/**
 * Minimum-transfer settlement. Min transfers = (people with a balance) - (max number of
 * zero-sum groups they can be partitioned into). Found exactly by bitmask DP for <= 16 people;
 * larger groups fall back to the greedy largest-creditor/largest-debtor heuristic.
 */
export function simplifyDebts(balances: Bal): Transfer[] {
  const people = Object.entries(balances).filter(([, v]) => v !== 0)
  if (people.reduce((a, [, v]) => a + v, 0) !== 0) throw new Error('Balances do not sum to zero')
  const n = people.length
  if (n === 0) return []
  if (n > EXACT_LIMIT) return greedy(Object.fromEntries(people))
  const size = 1 << n
  const total = new Array<number>(size).fill(0)
  for (let m = 1; m < size; m++) {
    const low = 31 - Math.clz32(m & -m)
    total[m] = total[m & (m - 1)] + people[low][1]
  }
  const dp = new Int8Array(size), pick = new Int8Array(size)
  for (let m = 1; m < size; m++) {
    let best = -1
    for (let i = 0; i < n; i++) if (m & (1 << i)) {
      const v = dp[m ^ (1 << i)]
      if (v > best) { best = v; pick[m] = i }
    }
    dp[m] = best + (total[m] === 0 ? 1 : 0)
  }
  // Walk the DP back; each time the running sum returns to zero a group closes.
  const groups: Bal[] = []
  let cur: Bal = {}, run = 0
  for (let m = size - 1; m > 0; m ^= 1 << pick[m]) {
    const [id, v] = people[pick[m]]
    cur[id] = v; run += v
    if (run === 0) { groups.push(cur); cur = {} }
  }
  return groups.flatMap(greedy)
}


/** Per-member totals in the trip base currency: what they paid vs. what they consumed. */
export function memberTotals(expenses: Expense[]): Record<string, { paid: number; owed: number }> {
  const t: Record<string, { paid: number; owed: number }> = {}
  const row = (id: string) => (t[id] ??= { paid: 0, owed: 0 })
  for (const e of expenses) {
    const v = inView(e, { kind: 'base' })
    v.payers.forEach((p) => { row(p.memberId).paid += p.amount })
    v.splits.forEach((s) => { row(s.memberId).owed += s.amount })
  }
  return t
}
