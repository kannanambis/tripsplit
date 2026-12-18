/** All amounts are integers in minor units (cents, yen...). Floats never touch ledgers. */
export function decimals(currency: string): number {
  try {
    return new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2
  } catch { return 2 }
}
export const toMinor = (major: number, cur: string) => Math.round(major * 10 ** decimals(cur))
export const toMajor = (minor: number, cur: string) => minor / 10 ** decimals(cur)
export function fmt(minor: number, cur: string): string {
  try { return new Intl.NumberFormat('en', { style: 'currency', currency: cur }).format(toMajor(minor, cur)) }
  catch { return `${toMajor(minor, cur).toFixed(2)} ${cur}` }
}
/** rate = units of `to` per 1 `from`. */
export function convert(minor: number, from: string, to: string, rate: number): number {
  if (from === to) return minor
  return Math.round(toMajor(minor, from) * rate * 10 ** decimals(to))
}
/** Largest-remainder split: result always sums to exactly `total`. */
export function allocate(total: number, weights: number[]): number[] {
  if (!weights.length) return []
  const sum = weights.reduce((a, b) => a + b, 0)
  if (!(sum > 0)) throw new Error('allocate: weights must sum to > 0')
  const sign = total < 0 ? -1 : 1
  const t = Math.abs(total)
  const exact = weights.map((w) => (t * w) / sum)
  const out = exact.map(Math.floor)
  let left = t - out.reduce((a, b) => a + b, 0)
  const order = exact.map((e, i) => ({ i, f: e - Math.floor(e) })).sort((a, b) => b.f - a.f || a.i - b.i)
  for (let k = 0; left > 0; k++, left--) out[order[k % order.length].i]++
  return out.map((v) => v * sign)
}
