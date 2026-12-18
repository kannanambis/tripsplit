import { useEffect, useState } from 'react'
import { FALLBACK_CURRENCIES, listCurrencies } from '../lib/currency'
import { Select } from './ui'

export function CurrencySelect({ value, onChange, className }: { value: string; onChange: (c: string) => void; className?: string }) {
  const [list, setList] = useState(FALLBACK_CURRENCIES)
  useEffect(() => { void listCurrencies().then(setList) }, [])
  const opts = list.some((c) => c.code === value) ? list : [{ code: value, name: value }, ...list]
  return <Select className={className} value={value} onChange={(e) => onChange(e.target.value)} aria-label="Currency">
    {opts.map((c) => <option key={c.code} value={c.code}>{c.code}{c.name !== c.code ? ` — ${c.name}` : ''}</option>)}</Select>
}
