import { fmt } from '../money'
import type { Expense } from '../types'

/** Human-readable diff so nobody argues about what changed. */
export function describeDiff(a: Expense, b: Expense): string {
  const out: string[] = []
  if (a.description !== b.description) out.push(`description "${a.description}" → "${b.description}"`)
  if (a.amount !== b.amount || a.currency !== b.currency) out.push(`amount ${fmt(a.amount, a.currency)} → ${fmt(b.amount, b.currency)}`)
  if (a.category !== b.category) out.push(`category ${a.category} → ${b.category}`)
  if (a.date !== b.date) out.push(`date ${a.date} → ${b.date}`)
  if (a.splitMode !== b.splitMode) out.push(`split ${a.splitMode} → ${b.splitMode}`)
  if (JSON.stringify(a.splits) !== JSON.stringify(b.splits)) out.push('split amounts changed')
  if (JSON.stringify(a.payers) !== JSON.stringify(b.payers)) out.push('payers changed')
  if (a.notes !== b.notes) out.push('notes changed')
  return out.join('; ') || 'no visible change'
}
