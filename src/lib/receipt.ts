export interface ParsedReceipt {
  merchant?: string; date?: string; total?: number
  tax?: number; service?: number; tip?: number
  items: { name: string; amount: number }[]
}
const MONEY = /(\d{1,3}(?:[,.\s]\d{3})*[.,]\d{2}|\d+[.,]\d{2})\s*$/
const num = (s: string) => {
  const t = s.replace(/\s/g, '')
  // last separator is the decimal point; earlier ones are thousands separators
  const i = Math.max(t.lastIndexOf('.'), t.lastIndexOf(','))
  return parseFloat(t.slice(0, i).replace(/[.,]/g, '') + '.' + t.slice(i + 1))
}
const SKIP = /sub\s*-?total|total|change|cash|visa|master|card|amount|balance|tender|rounding|^qty|thank/i
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

/** Pure text -> fields parser for OCR output. Best-effort: the UI always lets the user correct it. */
export function parseReceipt(text: string): ParsedReceipt {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  const r: ParsedReceipt = { items: [] }
  r.merchant = lines.find((l) => /[A-Za-z]{3,}/.test(l) && !MONEY.test(l))
  const d = text.match(/\b(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/) ?? undefined
  const d2 = text.match(/\b(\d{1,2})[-/.](\d{1,2})[-/.](20\d{2})\b/)
  const d3 = text.match(/\b(\d{1,2})\s+([A-Za-z]{3})[a-z]*\.?,?\s+(20\d{2})\b/)
  const pad = (n: string | number) => String(n).padStart(2, '0')
  if (d) r.date = `${d[1]}-${pad(d[2])}-${pad(d[3])}`
  else if (d2) r.date = `${d2[3]}-${pad(d2[2])}-${pad(d2[1])}` // day-first: the common non-US layout
  else if (d3 && MONTHS.includes(d3[2].toLowerCase())) r.date = `${d3[3]}-${pad(MONTHS.indexOf(d3[2].toLowerCase()) + 1)}-${pad(d3[1])}`
  let total: number | undefined
  for (const l of lines) {
    const m = l.match(MONEY); if (!m) continue
    const v = num(m[1])
    if (/sub\s*-?total/i.test(l)) continue
    if (/\b(tax|gst|vat)\b/i.test(l)) r.tax = (r.tax ?? 0) + v
    else if (/service|svc/i.test(l)) r.service = (r.service ?? 0) + v
    else if (/\btip|gratuity/i.test(l)) r.tip = (r.tip ?? 0) + v
    else if (/total|amount due|balance due/i.test(l)) total = v // keep the last one: grand total prints last
    else if (!SKIP.test(l)) {
      const name = l.slice(0, m.index).replace(/^\d+\s*[xX]?\s+/, '').replace(/[^\w\s&'().-]/g, '').trim()
      if (name.length >= 2) r.items.push({ name, amount: v })
    }
  }
  r.total = total
  return r
}

/** Runs fully in the browser; the language file downloads once from a public CDN, then is cached. */
export async function scanReceipt(file: Blob): Promise<ParsedReceipt> {
  const { createWorker } = await import('tesseract.js')
  const w = await createWorker('eng')
  try { const { data } = await w.recognize(file); return parseReceipt(data.text) } finally { await w.terminate() }
}
