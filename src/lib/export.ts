import { fmt, toMajor } from './money'
import { computeBalances, simplifyDebts } from './debts'
import type { TripBundle } from './types'

/** Quote a CSV cell and neutralise spreadsheet formulas (=, +, -, @ at the start) so a hostile expense name can't run in Excel. */
export const esc = (v: string | number) => {
  let s = String(v)
  if (/^[=+@\t\r]/.test(s) || (/^-/.test(s) && !/^-?\d+(\.\d+)?$/.test(s))) s = `'${s}`
  return `"${s.replace(/"/g, '""')}"`
}
const names = (b: TripBundle) => Object.fromEntries(b.members.map((m) => [m.id, m.name]))

export function ledgerCsv(b: TripBundle): string {
  const n = names(b)
  const rows = [['Date', 'Description', 'Category', 'Currency', 'Amount', 'Rate to ' + b.trip.baseCurrency, 'Amount in ' + b.trip.baseCurrency, 'Paid by', 'Split between', 'Notes']]
  for (const e of b.expenses) rows.push([e.date, e.description, e.category, e.currency, toMajor(e.amount, e.currency).toFixed(2), String(e.rate),
    toMajor(e.baseAmount, b.trip.baseCurrency).toFixed(2), e.payers.map((p) => `${n[p.memberId]} (${toMajor(p.amount, e.currency)})`).join('; '),
    e.splits.map((s) => `${n[s.memberId]} (${toMajor(s.amount, e.currency)})`).join('; '), e.notes])
  rows.push([], ['SETTLEMENT PLAN'], ['From', 'To', 'Amount ' + b.trip.baseCurrency])
  for (const t of simplifyDebts(computeBalances(b.expenses, b.settlements, { kind: 'base' }))) rows.push([n[t.from], n[t.to], toMajor(t.amount, b.trip.baseCurrency).toFixed(2)])
  return '﻿' + rows.map((r) => r.map(esc).join(',')).join('\r\n') // BOM so Excel reads UTF-8
}

export function download(name: string, content: string, type = 'text/csv;charset=utf-8') {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([content], { type }))
  a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

/** Opens a print-ready report; choose "Save as PDF" in the print dialog. */
export function printReport(b: TripBundle) {
  const n = names(b), cur = b.trip.baseCurrency
  const bal = computeBalances(b.expenses, b.settlements, { kind: 'base' })
  const total = b.expenses.reduce((a, e) => a + e.baseAmount, 0)
  const h = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
  const html = `<!doctype html><meta charset="utf-8"><title>${h(b.trip.title)} — TripSplit report</title>
<style>body{font:14px Inter,system-ui,sans-serif;margin:32px;color:#0f172a}h1{margin:0}table{border-collapse:collapse;width:100%;margin:12px 0 24px}th,td{border-bottom:1px solid #e2e8f0;padding:6px 8px;text-align:left}th{background:#f1f5f9}td.r,th.r{text-align:right}</style>
<h1>${b.trip.emoji} ${h(b.trip.title)}</h1><p>${b.trip.startDate} → ${b.trip.endDate} · Total spend <b>${fmt(total, cur)}</b></p>
<h2>Who pays whom</h2><table><tr><th>From</th><th>To</th><th class="r">Amount</th></tr>${simplifyDebts(bal).map((t) => `<tr><td>${h(n[t.from])}</td><td>${h(n[t.to])}</td><td class="r">${fmt(t.amount, cur)}</td></tr>`).join('') || '<tr><td colspan=3>All settled up 🎉</td></tr>'}</table>
<h2>Net balances</h2><table>${b.members.map((m) => `<tr><td>${h(m.name)}</td><td class="r">${fmt(bal[m.id] ?? 0, cur)}</td></tr>`).join('')}</table>
<h2>Expenses</h2><table><tr><th>Date</th><th>Description</th><th>Paid by</th><th class="r">Amount</th><th class="r">In ${cur}</th></tr>
${b.expenses.map((e) => `<tr><td>${e.date}</td><td>${h(e.description)}</td><td>${h(e.payers.map((p) => n[p.memberId]).join(', '))}</td><td class="r">${fmt(e.amount, e.currency)}</td><td class="r">${fmt(e.baseAmount, cur)}</td></tr>`).join('')}</table>
<script>onload=()=>print()</script>`
  const w = window.open('', '_blank')
  if (!w) throw new Error('Allow pop-ups to print the report')
  w.document.write(html); w.document.close()
}
