import { allocate } from './money'

export type Amounts = Record<string, number>
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)
const zip = (ids: string[], vals: number[]): Amounts => Object.fromEntries(ids.map((id, i) => [id, vals[i]]))

export function splitEqual(total: number, ids: string[]): Amounts {
  if (!ids.length) throw new Error('Select at least one person')
  return zip(ids, allocate(total, ids.map(() => 1)))
}
export function splitExact(total: number, amounts: Amounts): Amounts {
  const diff = total - sum(Object.values(amounts))
  if (diff !== 0) throw new Error(`Exact amounts are off by ${diff} minor units`)
  return { ...amounts }
}
export function splitPercent(total: number, pcts: Amounts): Amounts {
  const ids = Object.keys(pcts)
  if (Math.abs(sum(Object.values(pcts)) - 100) > 0.001) throw new Error('Percentages must sum to 100')
  return zip(ids, allocate(total, ids.map((i) => pcts[i])))
}
export function splitShares(total: number, shares: Amounts): Amounts {
  const ids = Object.keys(shares).filter((i) => shares[i] > 0)
  if (!ids.length) throw new Error('Give at least one person a share')
  return zip(ids, allocate(total, ids.map((i) => shares[i])))
}
export interface ItemInput { amount: number; assignees: string[] }
/**
 * Each item is split equally among its assignees; tax + service + tip are then spread
 * in proportion to each person's item subtotal. Returns per-person amounts and the grand total.
 */
export function splitItemized(items: ItemInput[], extras: { tax: number; service: number; tip: number }) {
  const sub: Amounts = {}
  for (const it of items) {
    if (!it.assignees.length) throw new Error('Every item needs at least one person')
    const parts = allocate(it.amount, it.assignees.map(() => 1))
    it.assignees.forEach((id, i) => { sub[id] = (sub[id] ?? 0) + parts[i] })
  }
  const ids = Object.keys(sub)
  const extra = extras.tax + extras.service + extras.tip
  const subtotal = sum(Object.values(sub))
  const extraShares = ids.length && subtotal > 0 ? allocate(extra, ids.map((i) => sub[i])) : ids.map(() => 0)
  const perPerson = zip(ids, ids.map((id, i) => sub[id] + extraShares[i]))
  return { perPerson, total: subtotal + extra }
}
