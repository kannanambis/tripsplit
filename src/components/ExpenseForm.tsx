import { Camera, Plus, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { getRate, type Rate } from '../lib/currency'
import { localDate } from '../lib/dates'
import { repo } from '../lib/db'
import { uid } from '../lib/db/types'
import { convert, decimals, fmt, toMajor, toMinor } from '../lib/money'
import { scanReceipt } from '../lib/receipt'
import { splitEqual, splitExact, splitItemized, splitPercent, splitShares, type Amounts } from '../lib/split'
import { CATEGORIES, type Category, type Expense, type Member, type SplitMode, type Trip } from '../lib/types'
import { CurrencySelect } from './CurrencySelect'
import { Badge, Button, ErrorText, Field, Input, Modal, Select, Textarea, cn } from './ui'

const MODES: { id: SplitMode; label: string }[] = [
  { id: 'equal', label: 'Equally' }, { id: 'exact', label: 'Exact' }, { id: 'percent', label: '%' },
  { id: 'shares', label: 'Shares' }, { id: 'itemized', label: 'Itemized' },
]
interface ItemDraft { id: string; name: string; amount: string; assignees: string[] }
const num = (s: string) => { const v = parseFloat(s.replace(',', '.')); return Number.isFinite(v) ? v : 0 }

interface Props { trip: Trip; members: Member[]; meId: string; initial?: Expense; onClose: () => void; onSaved: () => void }

export function ExpenseForm({ trip, members, meId, initial, onClose, onSaved }: Props) {
  const ids = members.map((m) => m.id)
  const nameOf = (id: string) => members.find((m) => m.id === id)?.name ?? '?'
  const today = localDate()
  // Percent/shares inputs are not stored, so editing those falls back to lossless exact amounts.
  const startMode: SplitMode = !initial ? 'equal' : initial.splitMode === 'percent' || initial.splitMode === 'shares' ? 'exact' : initial.splitMode
  const cur0 = initial?.currency ?? trip.baseCurrency
  const dec0 = decimals(cur0)
  const major = (minor: number) => String(toMajor(minor, cur0).toFixed(dec0))

  const [description, setDescription] = useState(initial?.description ?? '')
  const [category, setCategory] = useState<Category>(initial?.category ?? 'Food')
  const [date, setDate] = useState(initial?.date ?? today)
  const [notes, setNotes] = useState(initial?.notes ?? '')
  const [currency, setCurrency] = useState(cur0)
  const [amountStr, setAmountStr] = useState(initial ? major(initial.amount) : '')
  const [rate, setRate] = useState(initial?.rate ?? 1)
  const [rateInfo, setRateInfo] = useState<Rate | null>(null)
  const [rateTouched, setRateTouched] = useState(Boolean(initial))
  const [multiPay, setMultiPay] = useState((initial?.payers.length ?? 1) > 1)
  const [payer, setPayer] = useState(initial?.payers[0]?.memberId ?? meId)
  const [payAmts, setPayAmts] = useState<Record<string, string>>(Object.fromEntries((initial?.payers ?? []).map((p) => [p.memberId, major(p.amount)])))
  const [mode, setMode] = useState<SplitMode>(startMode)
  const [included, setIncluded] = useState<string[]>(initial?.splits.map((s) => s.memberId) ?? ids)
  const [exact, setExact] = useState<Record<string, string>>(Object.fromEntries((initial?.splits ?? []).map((s) => [s.memberId, major(s.amount)])))
  const [pcts, setPcts] = useState<Record<string, string>>({})
  const [shares, setShares] = useState<Record<string, string>>(Object.fromEntries(ids.map((i) => [i, '1'])))
  const [items, setItems] = useState<ItemDraft[]>(initial?.items?.map((i) => ({ id: i.id, name: i.name, amount: major(i.amount), assignees: i.assignees })) ?? [])
  const [extras, setExtras] = useState({ tax: initial?.extras ? major(initial.extras.tax) : '', service: initial?.extras ? major(initial.extras.service) : '', tip: initial?.extras ? major(initial.extras.tip) : '' })
  const [repeatUntil, setRepeatUntil] = useState('')
  const [receipt, setReceipt] = useState<Blob | null>(null)
  const [scanning, setScanning] = useState(false)
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  // Fetch a live rate whenever the currency changes, unless the user typed their own.
  useEffect(() => {
    if (currency === trip.baseCurrency) { setRate(1); setRateInfo(null); return }
    let live = true
    void getRate(currency, trip.baseCurrency).then((r) => { if (live) { setRateInfo(r); if (!rateTouched) setRate(r.rate) } })
    return () => { live = false }
  }, [currency, trip.baseCurrency, rateTouched])

  const itemsTotal = useMemo(() => items.reduce((a, i) => a + toMinor(num(i.amount), currency), 0), [items, currency])
  const extrasTotal = toMinor(num(extras.tax), currency) + toMinor(num(extras.service), currency) + toMinor(num(extras.tip), currency)
  const total = mode === 'itemized' ? itemsTotal + extrasTotal : toMinor(num(amountStr), currency)
  const fmtC = (n: number) => fmt(n, currency)
  const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id])

  const buildSplits = (): Amounts => {
    if (mode === 'equal') return splitEqual(total, included)
    if (mode === 'exact') return splitExact(total, Object.fromEntries(ids.filter((i) => num(exact[i] ?? '') > 0).map((i) => [i, toMinor(num(exact[i]), currency)])))
    if (mode === 'percent') return splitPercent(total, Object.fromEntries(ids.filter((i) => num(pcts[i] ?? '') > 0).map((i) => [i, num(pcts[i])])))
    if (mode === 'shares') return splitShares(total, Object.fromEntries(ids.map((i) => [i, num(shares[i] ?? '0')])))
    return splitItemized(items.map((i) => ({ amount: toMinor(num(i.amount), currency), assignees: i.assignees })),
      { tax: toMinor(num(extras.tax), currency), service: toMinor(num(extras.service), currency), tip: toMinor(num(extras.tip), currency) })
      .perPerson
  }
  const buildPayers = (): { memberId: string; amount: number }[] => {
    if (!multiPay) return [{ memberId: payer, amount: total }]
    const p = ids.filter((i) => num(payAmts[i] ?? '') > 0).map((i) => ({ memberId: i, amount: toMinor(num(payAmts[i]), currency) }))
    const paid = p.reduce((a, x) => a + x.amount, 0)
    if (paid !== total) throw new Error(`Payers add up to ${fmtC(paid)} but the bill is ${fmtC(total)}`)
    return p
  }

  // live "remaining" hints
  const remainingExact = total - ids.reduce((a, i) => a + toMinor(num(exact[i] ?? ''), currency), 0)
  const pctSum = ids.reduce((a, i) => a + num(pcts[i] ?? ''), 0)
  const paidSum = ids.reduce((a, i) => a + toMinor(num(payAmts[i] ?? ''), currency), 0)

  async function ocr(file: File) {
    setScanning(true); setErr(''); setReceipt(file)
    try {
      const r = await scanReceipt(file)
      if (r.merchant && !description) setDescription(r.merchant)
      if (r.date) setDate(r.date)
      if (r.items.length) {
        setMode('itemized')
        setItems(r.items.map((i) => ({ id: uid(), name: i.name, amount: i.amount.toFixed(dec0), assignees: [...ids] })))
        setExtras({ tax: r.tax ? r.tax.toFixed(dec0) : '', service: r.service ? r.service.toFixed(dec0) : '', tip: r.tip ? r.tip.toFixed(dec0) : '' })
      } else if (r.total) setAmountStr(r.total.toFixed(dec0))
      if (!r.items.length && !r.total) setErr('Could not read that receipt — please enter it manually.')
    } catch { setErr('Receipt scan failed (the OCR language file needs a connection the first time).') }
    finally { setScanning(false) }
  }

  async function save() {
    setErr('')
    try {
      if (!description.trim()) throw new Error('Add a description')
      if (total <= 0) throw new Error('Amount must be greater than zero')
      if (mode === 'itemized' && items.some((i) => !i.assignees.length)) throw new Error('Every item needs at least one person')
      const splits = buildSplits(), payers = buildPayers()
      setBusy(true)
      const receiptPath = receipt ? await repo.uploadReceipt(trip.id, receipt).catch(() => undefined) : initial?.receiptPath
      const base: Expense = {
        id: initial?.id ?? uid(), tripId: trip.id, description: description.trim(), category, date, notes, currency, amount: total,
        rate, rateDate: rateInfo?.date ?? today, baseAmount: convert(total, currency, trip.baseCurrency, rate), splitMode: mode,
        payers, splits: Object.entries(splits).map(([memberId, amount]) => ({ memberId, amount })), createdBy: initial?.createdBy ?? '', receiptPath,
        items: mode === 'itemized' ? items.map((i) => ({ id: i.id, name: i.name, amount: toMinor(num(i.amount), currency), assignees: i.assignees })) : undefined,
        extras: mode === 'itemized' ? { tax: toMinor(num(extras.tax), currency), service: toMinor(num(extras.service), currency), tip: toMinor(num(extras.tip), currency) } : undefined,
      }
      const dates = [date]
      if (!initial && repeatUntil > date) { // recurring: one expense per day, capped at 60
        for (let d = new Date(date); dates.length < 60; ) { d = new Date(d.getTime() + 864e5); const s = d.toISOString().slice(0, 10); if (s > repeatUntil) break; dates.push(s) }
      }
      const group = dates.length > 1 ? uid() : undefined
      for (const [i, d] of dates.entries()) await repo.saveExpense({ ...base, id: i === 0 ? base.id : uid(), date: d, recurringGroup: group, createdBy: base.createdBy }, i === 0 ? initial : undefined)
      onSaved()
    } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  }

  const row = (id: string, children: React.ReactNode) => (
    <div key={id} className="flex items-center justify-between gap-3 py-1"><span className="truncate text-sm">{nameOf(id)}</span>{children}</div>)

  return (
    <Modal title={initial ? 'Edit expense' : 'Add expense'} onClose={onClose} wide>
      <div className="space-y-4">
        <div className="flex items-center gap-2">
          <input ref={fileRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => e.target.files?.[0] && void ocr(e.target.files[0])} />
          <Button variant="secondary" size="sm" disabled={scanning} onClick={() => fileRef.current?.click()}><Camera size={14} />{scanning ? 'Reading receipt…' : 'Scan receipt'}</Button>
          <span className="text-xs text-slate-500">Free on-device OCR — fills the form for you to check.</span>
        </div>
        <Field label="Description"><Input autoFocus value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Dinner at Ichiran" /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Category"><Select value={category} onChange={(e) => setCategory(e.target.value as Category)}>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</Select></Field>
          <Field label="Date"><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        </div>
        <div className="grid grid-cols-[1fr_9rem] gap-3">
          <Field label={mode === 'itemized' ? 'Total (from items)' : 'Amount'}>
            <Input inputMode="decimal" value={mode === 'itemized' ? toMajor(total, currency).toFixed(dec0) : amountStr} readOnly={mode === 'itemized'} onChange={(e) => setAmountStr(e.target.value)} placeholder="0.00" /></Field>
          <Field label="Currency"><CurrencySelect value={currency} onChange={setCurrency} /></Field>
        </div>
        {currency !== trip.baseCurrency && (
          <div className="flex flex-wrap items-center gap-2 rounded-lg bg-slate-100 p-2 text-sm dark:bg-slate-800">
            <span>1 {currency} =</span>
            <Input className="w-28" inputMode="decimal" aria-label="Exchange rate" value={String(rate)} onChange={(e) => { setRateTouched(true); setRate(num(e.target.value)) }} />
            <span>{trip.baseCurrency}</span>
            {rateInfo && !rateTouched && <Badge tone={rateInfo.source === 'fallback' ? 'amber' : 'green'}>{rateInfo.source === 'fallback' ? 'offline estimate' : `${rateInfo.source} · ${rateInfo.date}`}</Badge>}
            {rateTouched && <><Badge tone="amber">manual</Badge><button className="text-xs underline" onClick={() => setRateTouched(false)}>use live</button></>}
            {total > 0 && <span className="ml-auto text-slate-600 dark:text-slate-400">≈ {fmt(convert(total, currency, trip.baseCurrency, rate), trip.baseCurrency)}</span>}
          </div>)}

        <fieldset className="space-y-2"><legend className="mb-1 text-xs font-medium text-slate-600 dark:text-slate-400">Paid by</legend>
          {!multiPay ? <Select value={payer} onChange={(e) => setPayer(e.target.value)} aria-label="Paid by">{members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</Select> : (
            <div className="rounded-lg border border-slate-200 px-3 py-1 dark:border-slate-700">
              {ids.map((i) => row(i, <Input className="w-28" inputMode="decimal" aria-label={`${nameOf(i)} paid`} value={payAmts[i] ?? ''} onChange={(e) => setPayAmts({ ...payAmts, [i]: e.target.value })} />))}
              <p className={cn('py-1 text-xs', paidSum === total ? 'text-brand-600' : 'text-amber-600')}>{paidSum === total ? 'Payments match the bill ✓' : `${fmtC(total - paidSum)} still to assign`}</p>
            </div>)}
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={multiPay} onChange={(e) => setMultiPay(e.target.checked)} />Multiple people paid</label>
        </fieldset>

        <fieldset className="space-y-2"><legend className="mb-1 text-xs font-medium text-slate-600 dark:text-slate-400">Split</legend>
          <div className="flex gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800" role="tablist">{MODES.map((m) => (
            <button key={m.id} role="tab" aria-selected={mode === m.id} onClick={() => setMode(m.id)} className={cn('flex-1 rounded-md px-2 py-1.5 text-sm font-medium', mode === m.id ? 'bg-white shadow dark:bg-slate-700' : 'text-slate-600 dark:text-slate-400')}>{m.label}</button>))}</div>
          <div className="rounded-lg border border-slate-200 px-3 py-1 dark:border-slate-700">
            {mode === 'equal' && ids.map((i) => row(i, <input type="checkbox" aria-label={`Include ${nameOf(i)}`} checked={included.includes(i)} onChange={() => setIncluded(toggle(included, i))} />))}
            {mode === 'exact' && <>{ids.map((i) => row(i, <Input className="w-28" inputMode="decimal" aria-label={`${nameOf(i)} owes`} value={exact[i] ?? ''} onChange={(e) => setExact({ ...exact, [i]: e.target.value })} />))}
              <p className={cn('py-1 text-xs', remainingExact === 0 ? 'text-brand-600' : 'text-amber-600')}>{remainingExact === 0 ? 'Fully allocated ✓' : `${fmtC(remainingExact)} left to allocate`}</p></>}
            {mode === 'percent' && <>{ids.map((i) => row(i, <span className="flex items-center gap-1"><Input className="w-24" inputMode="decimal" aria-label={`${nameOf(i)} percent`} value={pcts[i] ?? ''} onChange={(e) => setPcts({ ...pcts, [i]: e.target.value })} />%</span>))}
              <p className={cn('py-1 text-xs', Math.abs(pctSum - 100) < 0.001 ? 'text-brand-600' : 'text-amber-600')}>{pctSum.toFixed(2)}% of 100%</p></>}
            {mode === 'shares' && ids.map((i) => row(i, <span className="flex items-center gap-1"><Input className="w-20" inputMode="decimal" aria-label={`${nameOf(i)} shares`} value={shares[i] ?? ''} onChange={(e) => setShares({ ...shares, [i]: e.target.value })} />sh.</span>))}
            {mode === 'itemized' && (
              <div className="space-y-3 py-2">
                {items.map((it, n) => (
                  <div key={it.id} className="space-y-1 rounded-lg bg-slate-50 p-2 dark:bg-slate-800/60">
                    <div className="flex gap-2"><Input aria-label="Item name" value={it.name} placeholder="Item" onChange={(e) => setItems(items.map((x, k) => k === n ? { ...x, name: e.target.value } : x))} />
                      <Input className="w-24" inputMode="decimal" aria-label="Item amount" value={it.amount} onChange={(e) => setItems(items.map((x, k) => k === n ? { ...x, amount: e.target.value } : x))} />
                      <Button variant="ghost" size="sm" aria-label="Remove item" onClick={() => setItems(items.filter((_, k) => k !== n))}><Trash2 size={14} /></Button></div>
                    <div className="flex flex-wrap gap-1">{ids.map((i) => (
                      <button key={i} type="button" aria-pressed={it.assignees.includes(i)} onClick={() => setItems(items.map((x, k) => k === n ? { ...x, assignees: toggle(x.assignees, i) } : x))}
                        className={cn('rounded-full border px-2 py-0.5 text-xs', it.assignees.includes(i) ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-300 dark:border-slate-600')}>{nameOf(i)}</button>))}</div>
                  </div>))}
                <Button variant="secondary" size="sm" onClick={() => setItems([...items, { id: uid(), name: '', amount: '', assignees: [...ids] }])}><Plus size={14} />Add item</Button>
                <div className="grid grid-cols-3 gap-2">{(['tax', 'service', 'tip'] as const).map((k) => (
                  <Field key={k} label={k === 'service' ? 'Service charge' : k[0].toUpperCase() + k.slice(1)}><Input inputMode="decimal" value={extras[k]} onChange={(e) => setExtras({ ...extras, [k]: e.target.value })} /></Field>))}</div>
                <p className="text-xs text-slate-500">Tax, service and tip are shared in proportion to what each person ordered.</p>
              </div>)}
          </div>
        </fieldset>

        {!initial && <div className="flex flex-wrap items-center gap-2 text-sm"><span>Repeat daily until</span><Input className="w-40" type="date" min={date} value={repeatUntil} onChange={(e) => setRepeatUntil(e.target.value)} aria-label="Repeat until" /><span className="text-xs text-slate-500">(e.g. car rental, nightly hotel)</span></div>}
        <Field label="Notes"><Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
        <ErrorText>{err}</ErrorText>
        <div className="flex gap-2"><Button variant="secondary" className="flex-1" onClick={onClose}>Cancel</Button><Button className="flex-1" disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save expense'}</Button></div>
      </div>
    </Modal>
  )
}
