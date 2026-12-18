import { idbGet, idbSet } from './idb'

const API = 'https://api.frankfurter.dev/v2'
const TTL = 12 * 3600_000

/** Approximate USD-based rates, only used when offline AND nothing has ever been cached. */
const FALLBACK_PER_USD: Record<string, number> = {
  USD: 1, EUR: 0.93, GBP: 0.79, JPY: 154, SGD: 1.34, THB: 35.5, INR: 83.5, AUD: 1.52, CAD: 1.36, CHF: 0.88,
  CNY: 7.2, HKD: 7.8, KRW: 1350, MYR: 4.7, IDR: 15800, PHP: 57, VND: 25000, NZD: 1.65, MXN: 17, BRL: 5.1,
  AED: 3.67, TRY: 32, ZAR: 18.5, SEK: 10.6, NOK: 10.8, DKK: 6.9, PLN: 4.0, CZK: 23, HUF: 360, TWD: 32,
}
export const FALLBACK_CURRENCIES = Object.keys(FALLBACK_PER_USD).map((code) => ({ code, name: code }))

interface RateCache { at: number; date: string; rates: Record<string, number> }
export interface Rate { rate: number; date: string; source: 'live' | 'cache' | 'fallback' }

async function ratesFor(base: string): Promise<{ c: RateCache; source: Rate['source'] }> {
  const cached = await idbGet<RateCache>(`rates:${base}`).catch(() => undefined)
  if (cached && Date.now() - cached.at < TTL) return { c: cached, source: 'cache' }
  try {
    const r = await fetch(`${API}/rates?base=${base}`)
    if (!r.ok) throw new Error(String(r.status))
    const rows = (await r.json()) as { date: string; quote: string; rate: number }[]
    const c: RateCache = { at: Date.now(), date: rows[0]?.date ?? new Date().toISOString().slice(0, 10), rates: Object.fromEntries(rows.map((x) => [x.quote, x.rate])) }
    await idbSet(`rates:${base}`, c).catch(() => undefined)
    return { c, source: 'live' }
  } catch {
    if (cached) return { c: cached, source: 'cache' } // stale beats nothing
    const per = FALLBACK_PER_USD[base] ?? 1
    return { c: { at: 0, date: 'fallback', rates: Object.fromEntries(Object.entries(FALLBACK_PER_USD).map(([k, v]) => [k, v / per])) }, source: 'fallback' }
  }
}

/** Units of `to` per 1 `from`. Never throws: live -> cache -> built-in fallback. */
export async function getRate(from: string, to: string): Promise<Rate> {
  if (from === to) return { rate: 1, date: new Date().toISOString().slice(0, 10), source: 'live' }
  const { c, source } = await ratesFor(from)
  const rate = c.rates[to]
  if (rate) return { rate, date: c.date, source }
  const fb = (FALLBACK_PER_USD[to] ?? 1) / (FALLBACK_PER_USD[from] ?? 1)
  return { rate: fb, date: 'fallback', source: 'fallback' }
}

export async function listCurrencies(): Promise<{ code: string; name: string }[]> {
  const cached = await idbGet<{ code: string; name: string }[]>('currencies').catch(() => undefined)
  if (cached?.length) return cached
  try {
    const r = await fetch(`${API}/currencies`)
    const rows = (await r.json()) as { iso_code: string; name: string; type?: string }[]
    const list = rows.filter((x) => x.type !== 'crypto').map((x) => ({ code: x.iso_code, name: x.name })).sort((a, b) => a.code.localeCompare(b.code))
    if (list.length) { await idbSet('currencies', list).catch(() => undefined); return list }
  } catch { /* offline */ }
  return FALLBACK_CURRENCIES
}
