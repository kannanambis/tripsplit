import { describe, expect, it } from 'vitest'
import { parseReceipt } from './receipt'

describe('parseReceipt', () => {
  const text = `Ichiran Ramen Shibuya
12/03/2026 19:42
2 x Tonkotsu Ramen   24.00
Gyoza               6.50
Beer                8.00
Subtotal           38.50
Service Charge 10%  3.85
GST 9%              3.81
Total              46.16
Cash               50.00`
  const r = parseReceipt(text)
  it('reads merchant, day-first date and totals', () => {
    expect(r.merchant).toBe('Ichiran Ramen Shibuya'); expect(r.date).toBe('2026-03-12')
    expect(r.total).toBe(46.16); expect(r.tax).toBe(3.81); expect(r.service).toBe(3.85)
  })
  it('extracts line items but not totals/payment lines', () => {
    expect(r.items.map((i) => i.amount)).toEqual([24, 6.5, 8]); expect(r.items[0].name).toBe('Tonkotsu Ramen')
  })
  it('handles thousands separators', () => expect(parseReceipt('Hotel\nTotal 1,234.50').total).toBe(1234.5))
  it('handles ISO and "12 Mar 2026" dates', () => {
    expect(parseReceipt('Shop\n2026-03-05\nTotal 1.00').date).toBe('2026-03-05')
    expect(parseReceipt('Shop\n5 Mar 2026\nTotal 1.00').date).toBe('2026-03-05')
  })
})

import { esc } from './export'
import { localDate } from './dates'
describe('CSV safety and dates', () => {
  it('neutralises spreadsheet formulas but leaves numbers and normal text alone', () => {
    expect(esc('=HYPERLINK("http://evil","x")')).toBe(`"'=HYPERLINK(""http://evil"",""x"")"`)
    expect(esc('+1+1')).toBe(`"'+1+1"`); expect(esc('@SUM(A1)')).toBe(`"'@SUM(A1)"`); expect(esc('-cmd|calc')).toBe(`"'-cmd|calc"`)
    expect(esc('-12.50')).toBe('"-12.50"'); expect(esc('Dinner, "late"')).toBe('"Dinner, ""late"""')
  })
  it('localDate uses the local calendar day, not UTC', () => {
    expect(localDate(new Date(2026, 2, 5, 0, 30))).toBe('2026-03-05') // 00:30 local is still the 5th even if UTC says the 4th
    expect(localDate(new Date(2026, 11, 31, 23, 59))).toBe('2026-12-31')
  })
})
