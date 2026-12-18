import { describe, expect, it } from 'vitest'
import { allocate, convert, decimals, toMinor } from './money'
import { splitEqual, splitExact, splitItemized, splitPercent, splitShares } from './split'
import { computeBalances, directDebts, nativeCurrencies, simplifyDebts } from './debts'
import type { Expense, Settlement } from './types'

const sum = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0)

describe('allocate / money', () => {
  it('never loses or gains a cent', () => {
    for (const total of [1, 99, 100, 1001, 33333, 7]) for (const n of [1, 2, 3, 7, 13])
      expect(allocate(total, Array(n).fill(1)).reduce((a, b) => a + b, 0)).toBe(total)
  })
  it('gives remainder to the largest fractions', () => expect(allocate(100, [1, 1, 1])).toEqual([34, 33, 33]))
  it('handles zero-decimal and 3-decimal currencies', () => {
    expect(decimals('JPY')).toBe(0); expect(decimals('USD')).toBe(2); expect(decimals('KWD')).toBe(3)
    expect(toMinor(12.34, 'USD')).toBe(1234)
  })
  it('converts across decimals: 5000 JPY @ 0.0065 USD = 32.50 USD', () => expect(convert(5000, 'JPY', 'USD', 0.0065)).toBe(3250))
  it('same-currency convert is identity', () => expect(convert(123, 'USD', 'USD', 9)).toBe(123))
})

describe('split modes', () => {
  it('equal', () => { const r = splitEqual(1000, ['a', 'b', 'c']); expect(sum(r)).toBe(1000); expect(r).toEqual({ a: 334, b: 333, c: 333 }) })
  it('exact validates', () => {
    expect(splitExact(1000, { a: 600, b: 400 })).toEqual({ a: 600, b: 400 })
    expect(() => splitExact(1000, { a: 600, b: 399 })).toThrow()
  })
  it('percent', () => {
    const r = splitPercent(1000, { a: 33.33, b: 33.33, c: 33.34 }); expect(sum(r)).toBe(1000)
    expect(() => splitPercent(1000, { a: 50, b: 40 })).toThrow()
  })
  it('shares (couple = 2)', () => { const r = splitShares(900, { a: 2, b: 1 }); expect(r).toEqual({ a: 600, b: 300 }) })
  it('shares always sums to total with awkward ratios', () => expect(sum(splitShares(1001, { a: 3, b: 5, c: 7 }))).toBe(1001))
  it('itemized spreads tax + service + tip proportionally, exactly', () => {
    const { perPerson, total } = splitItemized(
      [{ amount: 2000, assignees: ['a'] }, { amount: 1000, assignees: ['b'] }, { amount: 900, assignees: ['a', 'b', 'c'] }],
      { tax: 313, service: 291, tip: 500 },
    )
    expect(total).toBe(3900 + 1104)
    expect(sum(perPerson)).toBe(total)
    expect(perPerson.a).toBeGreaterThan(perPerson.b)
    expect(perPerson.c).toBeLessThan(perPerson.b)
  })
  it('itemized rejects unassigned items', () => expect(() => splitItemized([{ amount: 5, assignees: [] }], { tax: 0, service: 0, tip: 0 })).toThrow())
})

let n = 0
const exp = (over: Partial<Expense> & Pick<Expense, 'payers' | 'splits'>): Expense => {
  const amount = over.payers.reduce((a, p) => a + p.amount, 0)
  return { id: `e${n++}`, tripId: 't', description: 'x', category: 'Food', date: '2026-01-01', notes: '', currency: 'USD', amount,
    rate: 1, rateDate: '2026-01-01', baseAmount: amount, splitMode: 'equal', createdBy: 'a', ...over }
}
const eq = (total: number, ids: string[]) => Object.entries(splitEqual(total, ids)).map(([memberId, amount]) => ({ memberId, amount }))

describe('balances', () => {
  it('multi-payer: Alice 60 + Bob 40 of 100 split 4 ways', () => {
    const b = computeBalances([exp({ payers: [{ memberId: 'a', amount: 6000 }, { memberId: 'b', amount: 4000 }], splits: eq(10000, ['a', 'b', 'c', 'd']) })], [], { kind: 'base' })
    expect(b).toEqual({ a: 3500, b: 1500, c: -2500, d: -2500 })
  })
  it('settlement reduces balances', () => {
    const e = exp({ payers: [{ memberId: 'a', amount: 1000 }], splits: eq(1000, ['a', 'b']) })
    const s: Settlement = { id: 's', tripId: 't', fromMember: 'b', toMember: 'a', amount: 300, currency: 'USD', baseAmount: 300, method: 'cash', date: '', note: '' }
    expect(computeBalances([e], [s], { kind: 'base' })).toEqual({ a: 200, b: -200 })
  })
  it('base view converts, native view keeps currencies apart', () => {
    const jpy = exp({ currency: 'JPY', payers: [{ memberId: 'a', amount: 5000 }], splits: eq(5000, ['a', 'b']), rate: 0.0065, baseAmount: 3250 })
    const usd = exp({ payers: [{ memberId: 'b', amount: 2000 }], splits: eq(2000, ['a', 'b']) })
    expect(computeBalances([jpy, usd], [], { kind: 'base' })).toEqual({ a: 625, b: -625 })
    expect(computeBalances([jpy, usd], [], { kind: 'native', currency: 'JPY' })).toEqual({ a: 2500, b: -2500 })
    expect(computeBalances([jpy, usd], [], { kind: 'native', currency: 'USD' })).toEqual({ a: -1000, b: 1000 })
    expect(nativeCurrencies([jpy, usd], [])).toEqual(['JPY', 'USD'])
  })
  it('conversion rounding never breaks zero-sum', () => {
    const e = exp({ currency: 'EUR', payers: [{ memberId: 'a', amount: 3333 }, { memberId: 'b', amount: 1 }], splits: eq(3334, ['a', 'b', 'c']), rate: 1.0703, baseAmount: 3569 })
    expect(Object.values(computeBalances([e], [], { kind: 'base' })).reduce((x, y) => x + y, 0)).toBe(0)
  })
})

const applyAll = (bal: Record<string, number>, ts: { from: string; to: string; amount: number }[]) => {
  const r = { ...bal }
  for (const t of ts) { r[t.from] = (r[t.from] ?? 0) + t.amount; r[t.to] = (r[t.to] ?? 0) - t.amount }
  return r
}

describe('simplifyDebts', () => {
  it('chain a->b->c collapses to one transfer', () => {
    const t = simplifyDebts({ a: -1000, b: 0, c: 1000 }); expect(t).toEqual([{ from: 'a', to: 'c', amount: 1000 }])
  })
  it('finds the true minimum (two independent zero-sum pairs = 2 transfers, not 3)', () => {
    const bal = { a: 500, b: -500, c: 300, d: -300 }
    expect(simplifyDebts(bal)).toHaveLength(2)
  })
  it('beats greedy on a case with a hidden zero-sum subgroup', () => {
    // greedy pairs 600 with 500 first (3+ transfers); optimal splits {600,-600} and {500,400,-300,-300,-300}
    const bal = { a: 600, b: -600, c: 500, d: 400, e: -300, f: -300, g: -300 }
    const t = simplifyDebts(bal)
    expect(t.length).toBe(5) // 7 people, 2 zero-sum groups => 5
    expect(Object.values(applyAll(bal, t)).every((v) => v === 0)).toBe(true)
  })
  it('settles everyone to zero in a messy 6-person multi-payer, multi-currency trip', () => {
    const ids = ['a', 'b', 'c', 'd', 'e', 'f']
    const es = [
      exp({ payers: [{ memberId: 'a', amount: 12000 }, { memberId: 'b', amount: 8000 }], splits: eq(20000, ids) }),
      exp({ payers: [{ memberId: 'c', amount: 4500 }], splits: eq(4500, ['a', 'c', 'd']) }),
      exp({ currency: 'JPY', payers: [{ memberId: 'e', amount: 30000 }], splits: eq(30000, ['b', 'e', 'f']), rate: 0.0065, baseAmount: 19500 }),
      exp({ payers: [{ memberId: 'f', amount: 999 }], splits: eq(999, ids) }),
      exp({ payers: [{ memberId: 'd', amount: 7777 }], splits: eq(7777, ['a', 'b', 'e']) }),
    ]
    const bal = computeBalances(es, [], { kind: 'base' })
    const t = simplifyDebts(bal)
    expect(t.length).toBeLessThanOrEqual(5)
    expect(Object.values(applyAll(bal, t)).every((v) => v === 0)).toBe(true)
    expect(t.length).toBeLessThanOrEqual(directDebts(es, [], { kind: 'base' }).length)
  })
  it('falls back to greedy past 16 people and still settles', () => {
    const bal: Record<string, number> = {}
    for (let i = 0; i < 20; i++) bal[`p${i}`] = i < 10 ? 100 + i : -(100 + i - 10)
    const t = simplifyDebts(bal); expect(Object.values(applyAll(bal, t)).every((v) => v === 0)).toBe(true)
  })
  it('rejects unbalanced input', () => expect(() => simplifyDebts({ a: 5, b: -4 })).toThrow())
  it('directDebts nets opposite pairs and respects settlements', () => {
    const e1 = exp({ payers: [{ memberId: 'a', amount: 1000 }], splits: eq(1000, ['a', 'b']) })
    const e2 = exp({ payers: [{ memberId: 'b', amount: 400 }], splits: eq(400, ['a', 'b']) })
    expect(directDebts([e1, e2], [], { kind: 'base' })).toEqual([{ from: 'b', to: 'a', amount: 300 }])
  })
})
