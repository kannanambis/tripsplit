import { Copy, Download, FileText, Mail, Pencil, QrCode, Search, Trash2, UserPlus } from 'lucide-react'
import { QRCodeSVG } from 'qrcode.react'
import { useMemo, useState } from 'react'
import { Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { getRate } from '../lib/currency'
import { repo } from '../lib/db'
import { uid } from '../lib/db/types'
import { computeBalances, directDebts, memberTotals, nativeCurrencies, simplifyDebts } from '../lib/debts'
import { download, ledgerCsv, printReport } from '../lib/export'
import { convert, fmt, toMajor, toMinor } from '../lib/money'
import { CATEGORIES, type Expense, type Member, type SettleMethod, type Transfer, type TripBundle, type View } from '../lib/types'
import { CurrencySelect } from './CurrencySelect'
import { Badge, Button, Card, ErrorText, Field, Input, Modal, Select, cn } from './ui'

interface PanelProps { b: TripBundle; me: Member; reload: () => void; onEdit?: (e: Expense) => void }
const nameMap = (b: TripBundle) => Object.fromEntries(b.members.map((m) => [m.id, m.name]))
const COLORS = ['#059669', '#0ea5e9', '#f59e0b', '#8b5cf6', '#ef4444', '#14b8a6', '#64748b', '#ec4899']

/* ───────────── Expenses: search + filters + export ───────────── */
export function ExpensesPanel({ b, me, reload, onEdit }: PanelProps) {
  const n = nameMap(b)
  const [f, setF] = useState({ q: '', payer: '', person: '', category: '', currency: '', from: '', to: '', min: '', max: '' })
  const [err, setErr] = useState('')
  const list = useMemo(() => b.expenses.filter((e) => {
    const q = f.q.toLowerCase()
    return (!q || `${e.description} ${e.notes} ${e.category}`.toLowerCase().includes(q))
      && (!f.payer || e.payers.some((p) => p.memberId === f.payer)) && (!f.person || e.splits.some((s) => s.memberId === f.person))
      && (!f.category || e.category === f.category) && (!f.currency || e.currency === f.currency)
      && (!f.from || e.date >= f.from) && (!f.to || e.date <= f.to)
      && (!f.min || e.amount >= toMinor(Number(f.min), e.currency)) && (!f.max || e.amount <= toMinor(Number(f.max), e.currency))
  }), [b.expenses, f])
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })
  const del = async (e: Expense) => { if (confirm(`Delete "${e.description}"?`)) { try { await repo.deleteExpense(e); reload() } catch (x) { setErr((x as Error).message) } } }
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <div className="relative min-w-48 flex-1"><Search size={14} className="absolute left-3 top-3 text-slate-400" /><Input className="pl-8" placeholder="Search expenses" aria-label="Search expenses" value={f.q} onChange={set('q')} /></div>
        <Button variant="secondary" size="sm" onClick={() => download(`${b.trip.title}.csv`, ledgerCsv(b))}><Download size={14} />CSV</Button>
        <Button variant="secondary" size="sm" onClick={() => { try { printReport(b) } catch (x) { setErr((x as Error).message) } }}><FileText size={14} />PDF report</Button>
      </div>
      <details className="rounded-lg border border-slate-200 p-3 text-sm dark:border-slate-800"><summary className="cursor-pointer font-medium">Filters</summary>
        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Select aria-label="Paid by" value={f.payer} onChange={set('payer')}><option value="">Any payer</option>{b.members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</Select>
          <Select aria-label="Participant" value={f.person} onChange={set('person')}><option value="">Any participant</option>{b.members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</Select>
          <Select aria-label="Category" value={f.category} onChange={set('category')}><option value="">Any category</option>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</Select>
          <Select aria-label="Currency" value={f.currency} onChange={set('currency')}><option value="">Any currency</option>{nativeCurrencies(b.expenses, []).map((c) => <option key={c}>{c}</option>)}</Select>
          <Input type="date" aria-label="From date" value={f.from} onChange={set('from')} /><Input type="date" aria-label="To date" value={f.to} onChange={set('to')} />
          <Input inputMode="decimal" placeholder="Min amount" aria-label="Min amount" value={f.min} onChange={set('min')} /><Input inputMode="decimal" placeholder="Max amount" aria-label="Max amount" value={f.max} onChange={set('max')} />
        </div></details>
      <ErrorText>{err}</ErrorText>
      {list.length === 0 ? <Card className="py-8 text-center text-slate-500">{b.expenses.length ? 'No expenses match those filters.' : 'No expenses yet — add the first one.'}</Card> : (
        <ul className="space-y-2">{list.map((e) => (
          <li key={e.id}><Card className="flex items-center gap-3 !p-3">
            <div className="grid size-10 shrink-0 place-items-center rounded-lg bg-brand-50 text-xs font-semibold text-brand-700 dark:bg-brand-700/20">{e.category.slice(0, 3)}</div>
            <div className="min-w-0 flex-1"><p className="truncate font-medium">{e.description}{e.recurringGroup && <span className="ml-2"><Badge>repeats</Badge></span>}</p>
              <p className="truncate text-xs text-slate-500">{e.date} · {e.payers.map((p) => n[p.memberId]).join(' + ')} paid · {e.splitMode}</p></div>
            <div className="text-right"><p className="font-semibold">{fmt(e.amount, e.currency)}</p>{e.currency !== b.trip.baseCurrency && <p className="text-xs text-slate-500">{fmt(e.baseAmount, b.trip.baseCurrency)}</p>}</div>
            {onEdit && <Button variant="ghost" size="sm" aria-label={`Edit ${e.description}`} onClick={() => onEdit(e)}><Pencil size={14} /></Button>}
            {(me.role === 'admin' || e.createdBy === me.userId) && <Button variant="ghost" size="sm" aria-label={`Delete ${e.description}`} onClick={() => void del(e)}><Trash2 size={14} /></Button>}
          </Card></li>))}</ul>)}
    </div>
  )
}

/* ───────────── Balances: simplified vs direct, flow diagram, settle up ───────────── */
function FlowDiagram({ transfers, b, cur }: { transfers: Transfer[]; b: TripBundle; cur: string }) {
  const people = b.members, n = people.length, R = 120, C = 150
  const pos = Object.fromEntries(people.map((m, i) => [m.id, { x: C + R * Math.cos((2 * Math.PI * i) / n - Math.PI / 2), y: C + R * Math.sin((2 * Math.PI * i) / n - Math.PI / 2) }]))
  return (
    <svg viewBox="0 0 300 300" className="mx-auto w-full max-w-sm" role="img" aria-label="Who pays whom">
      <defs><marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0L10 5L0 10z" fill="#059669" /></marker></defs>
      {transfers.map((t, i) => {
        const a = pos[t.from], z = pos[t.to]; if (!a || !z) return null
        const dx = z.x - a.x, dy = z.y - a.y, len = Math.hypot(dx, dy) || 1
        const x1 = a.x + (dx / len) * 20, y1 = a.y + (dy / len) * 20, x2 = z.x - (dx / len) * 22, y2 = z.y - (dy / len) * 22
        return <g key={i}><line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#059669" strokeWidth="2" markerEnd="url(#arr)" />
          <text x={(x1 + x2) / 2} y={(y1 + y2) / 2 - 4} textAnchor="middle" fontSize="9" className="fill-slate-700 dark:fill-slate-200" paintOrder="stroke" stroke="rgba(255,255,255,.0)">{fmt(t.amount, cur)}</text></g>
      })}
      {people.map((m) => <g key={m.id}><circle cx={pos[m.id].x} cy={pos[m.id].y} r="18" className="fill-brand-100 stroke-brand-600 dark:fill-brand-700/40" />
        <text x={pos[m.id].x} y={pos[m.id].y + 3} textAnchor="middle" fontSize="9" fontWeight="600" className="fill-slate-900 dark:fill-white">{m.name.slice(0, 7)}</text></g>)}
    </svg>
  )
}

export function BalancesPanel({ b, reload }: PanelProps) {
  const base = b.trip.baseCurrency, n = nameMap(b)
  const currencies = nativeCurrencies(b.expenses, b.settlements)
  const [mode, setMode] = useState<'base' | 'native'>('base')
  const [nat, setNat] = useState(currencies[0] ?? base)
  const [plan, setPlan] = useState<'simple' | 'direct'>('simple')
  const [settle, setSettle] = useState<{ t?: Transfer } | null>(null)
  const view: View = mode === 'base' ? { kind: 'base' } : { kind: 'native', currency: nat }
  const cur = mode === 'base' ? base : nat
  const bal = useMemo(() => computeBalances(b.expenses, b.settlements, view), [b, mode, nat]) // eslint-disable-line react-hooks/exhaustive-deps
  const simple = useMemo(() => simplifyDebts(bal), [bal])
  const direct = useMemo(() => directDebts(b.expenses, b.settlements, view), [b, mode, nat]) // eslint-disable-line react-hooks/exhaustive-deps
  const shown = plan === 'simple' ? simple : direct
  const Toggle = <T extends string>({ value, set, opts }: { value: T; set: (v: T) => void; opts: [T, string][] }) => (
    <div className="inline-flex rounded-lg bg-slate-100 p-1 dark:bg-slate-800">{opts.map(([v, l]) => <button key={v} aria-pressed={value === v} onClick={() => set(v)} className={cn('rounded-md px-3 py-1 text-sm font-medium', value === v ? 'bg-white shadow dark:bg-slate-700' : 'text-slate-600 dark:text-slate-400')}>{l}</button>)}</div>)
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Toggle value={mode} set={setMode} opts={[['base', `In ${base}`], ['native', 'Per currency']]} />
        {mode === 'native' && <Select className="w-28" aria-label="Currency" value={nat} onChange={(e) => setNat(e.target.value)}>{currencies.map((c) => <option key={c}>{c}</option>)}</Select>}
        <Toggle value={plan} set={setPlan} opts={[['simple', 'Simplified'], ['direct', 'Direct debts']]} />
      </div>
      <Card className="space-y-3">
        <div className="flex items-center justify-between"><h3 className="font-semibold">{plan === 'simple' ? 'Simplified settlements' : 'Direct debts'}</h3>
          <Badge tone="green">{simple.length} vs {direct.length} payments</Badge></div>
        {shown.length === 0 ? <p className="py-4 text-center text-slate-500">All settled up 🎉</p> : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">{shown.map((t, i) => (
            <li key={i} className="flex items-center justify-between gap-2 py-2"><span><b>{n[t.from]}</b> pays <b>{n[t.to]}</b></span>
              <span className="flex items-center gap-2"><span className="font-semibold">{fmt(t.amount, cur)}</span><Button size="sm" variant="secondary" onClick={() => setSettle({ t })}>Settle</Button></span></li>))}</ul>)}
        {shown.length > 0 && <FlowDiagram transfers={shown} b={b} cur={cur} />}
      </Card>
      <Card><h3 className="mb-2 font-semibold">Net balances</h3>
        <ul>{b.members.map((m) => { const v = bal[m.id] ?? 0; return (
          <li key={m.id} className="flex justify-between py-1 text-sm"><span>{m.name}</span>
            <span className={cn('font-medium', v > 0 ? 'text-brand-600' : v < 0 ? 'text-red-600' : 'text-slate-500')}>{v > 0 ? 'gets back ' : v < 0 ? 'owes ' : 'settled '}{v !== 0 && fmt(Math.abs(v), cur)}</span></li>) })}</ul></Card>
      <div className="flex items-center justify-between"><h3 className="font-semibold">Payments recorded</h3><Button size="sm" variant="secondary" onClick={() => setSettle({})}>Record a payment</Button></div>
      {b.settlements.length === 0 ? <p className="text-sm text-slate-500">None yet.</p> : (
        <ul className="space-y-1 text-sm">{[...b.settlements].reverse().map((s) => <li key={s.id} className="flex justify-between rounded-lg bg-white px-3 py-2 dark:bg-slate-900"><span>{n[s.fromMember]} → {n[s.toMember]} · {s.method} · {s.date}</span><b>{fmt(s.amount, s.currency)}</b></li>)}</ul>)}
      {settle && <SettleModal b={b} initial={settle.t} cur={cur} lockedCur={mode === 'native'} onClose={() => setSettle(null)} onDone={() => { setSettle(null); reload() }} />}
    </div>
  )
}

const METHODS: [SettleMethod, string][] = [['cash', 'Cash'], ['paynow', 'PayNow'], ['venmo', 'Venmo'], ['paypal', 'PayPal'], ['revolut', 'Revolut'], ['bank', 'Bank transfer']]
function SettleModal({ b, initial, cur, lockedCur, onClose, onDone }: { b: TripBundle; initial?: Transfer; cur: string; lockedCur: boolean; onClose: () => void; onDone: () => void }) {
  const [from, setFrom] = useState(initial?.from ?? b.members[0]?.id ?? ''), [to, setTo] = useState(initial?.to ?? b.members[1]?.id ?? '')
  const [currency, setCurrency] = useState(cur), [amt, setAmt] = useState(initial ? String(toMajor(initial.amount, cur)) : '')
  const [method, setMethod] = useState<SettleMethod>('cash'), [note, setNote] = useState(''), [err, setErr] = useState(''), [copied, setCopied] = useState(false)
  const n = nameMap(b)
  const memo = `TripSplit · ${b.trip.title} · ${n[from]} → ${n[to]} · ${amt} ${currency}`
  const venmo = `https://venmo.com/?txn=pay&amount=${encodeURIComponent(amt)}&note=${encodeURIComponent(memo)}`
  async function save() {
    try {
      const amount = toMinor(Number(amt), currency)
      if (from === to) throw new Error('Pick two different people')
      if (!(amount > 0)) throw new Error('Enter an amount')
      const rate = currency === b.trip.baseCurrency ? 1 : (await getRate(currency, b.trip.baseCurrency)).rate
      await repo.addSettlement({ id: uid(), tripId: b.trip.id, fromMember: from, toMember: to, amount, currency, baseAmount: convert(amount, currency, b.trip.baseCurrency, rate), method, date: new Date().toISOString().slice(0, 10), note })
      onDone()
    } catch (e) { setErr((e as Error).message) }
  }
  const people = b.members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)
  return (
    <Modal title="Record a payment" onClose={onClose}><div className="space-y-3">
      <div className="grid grid-cols-2 gap-3"><Field label="From"><Select value={from} onChange={(e) => setFrom(e.target.value)}>{people}</Select></Field><Field label="To"><Select value={to} onChange={(e) => setTo(e.target.value)}>{people}</Select></Field></div>
      <div className="grid grid-cols-[1fr_9rem] gap-3"><Field label="Amount" hint="Partial payments are fine."><Input inputMode="decimal" value={amt} onChange={(e) => setAmt(e.target.value)} /></Field>
        <Field label="Currency">{lockedCur ? <Input readOnly value={currency} /> : <CurrencySelect value={currency} onChange={setCurrency} />}</Field></div>
      <Field label="Method"><Select value={method} onChange={(e) => setMethod(e.target.value as SettleMethod)}>{METHODS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field>
      {method !== 'cash' && method !== 'bank' && <div className="flex flex-wrap items-center gap-2 rounded-lg bg-slate-100 p-2 text-sm dark:bg-slate-800">
        <Button size="sm" variant="secondary" onClick={() => void navigator.clipboard.writeText(memo).then(() => setCopied(true))}><Copy size={14} />{copied ? 'Copied' : 'Copy payment memo'}</Button>
        {method === 'venmo' && <a className="text-brand-600 underline" href={venmo} target="_blank" rel="noreferrer">Open Venmo</a>}
        <span className="text-xs text-slate-500">Paste it as the note in your {METHODS.find(([v]) => v === method)?.[1]} app, then record it here.</span></div>}
      <Field label="Note (optional)"><Input value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      <ErrorText>{err}</ErrorText><Button className="w-full" onClick={() => void save()}>Save payment</Button>
    </div></Modal>
  )
}

/* ───────────── Insights (Recharts) ───────────── */
export function InsightsPanel({ b }: PanelProps) {
  const base = b.trip.baseCurrency, n = nameMap(b)
  const major = (v: number) => toMajor(v, base)
  const total = b.expenses.reduce((a, e) => a + e.baseAmount, 0)
  const byCat = CATEGORIES.map((c) => ({ name: c, value: major(b.expenses.filter((e) => e.category === c).reduce((a, e) => a + e.baseAmount, 0)) })).filter((x) => x.value > 0)
  const byDay = Object.entries(b.expenses.reduce<Record<string, number>>((a, e) => ({ ...a, [e.date]: (a[e.date] ?? 0) + e.baseAmount }), {})).sort().map(([d, v]) => ({ day: d.slice(5), spend: major(v) }))
  const totals = memberTotals(b.expenses)
  const people = b.members.map((m) => ({ name: m.name, Paid: major(totals[m.id]?.paid ?? 0), Consumed: major(totals[m.id]?.owed ?? 0) }))
  if (!b.expenses.length) return <Card className="py-8 text-center text-slate-500">Charts appear once you add expenses.</Card>
  const tip = { contentStyle: { borderRadius: 8, fontSize: 12 }, formatter: (v: unknown) => fmt(toMinor(Number(v), base), base) }
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <Card className="md:col-span-2"><p className="text-sm text-slate-500">Total trip spend</p><p className="text-3xl font-bold">{fmt(total, base)}</p>
        <p className="text-sm text-slate-500">{fmt(Math.round(total / Math.max(1, b.members.length)), base)} per person · {b.expenses.length} expenses</p></Card>
      <Card><h3 className="mb-2 font-semibold">By category</h3><div className="h-64"><ResponsiveContainer><PieChart><Pie data={byCat} dataKey="value" nameKey="name" innerRadius={55} outerRadius={90} paddingAngle={2}>{byCat.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}</Pie><Tooltip {...tip} /><Legend /></PieChart></ResponsiveContainer></div></Card>
      <Card><h3 className="mb-2 font-semibold">Spend per day</h3><div className="h-64"><ResponsiveContainer><BarChart data={byDay}><CartesianGrid strokeDasharray="3 3" opacity={0.3} /><XAxis dataKey="day" fontSize={11} /><YAxis fontSize={11} width={44} /><Tooltip {...tip} /><Bar dataKey="spend" fill="#059669" radius={[4, 4, 0, 0]} /></BarChart></ResponsiveContainer></div></Card>
      <Card className="md:col-span-2"><h3 className="mb-2 font-semibold">Paid vs. consumed per person</h3><div className="h-64"><ResponsiveContainer><BarChart data={people}><CartesianGrid strokeDasharray="3 3" opacity={0.3} /><XAxis dataKey="name" fontSize={11} /><YAxis fontSize={11} width={44} /><Tooltip {...tip} /><Legend /><Bar dataKey="Paid" fill="#059669" radius={[4, 4, 0, 0]} /><Bar dataKey="Consumed" fill="#f59e0b" radius={[4, 4, 0, 0]} /></BarChart></ResponsiveContainer></div>
        <p className="text-xs text-slate-500">{b.members.map((m) => n[m.id]).join(', ')} · in {base}</p></Card>
    </div>
  )
}

/* ───────────── Activity feed ───────────── */
export function ActivityPanel({ b }: PanelProps) {
  if (!b.activity.length) return <Card className="py-8 text-center text-slate-500">No activity yet.</Card>
  return <ul className="space-y-2">{b.activity.map((a) => (
    <li key={a.id}><Card className="!p-3"><p className="text-sm"><b>{a.actor}</b> {a.summary}</p>
      {a.diff && <p className="mt-1 rounded bg-slate-100 px-2 py-1 text-xs text-slate-600 dark:bg-slate-800 dark:text-slate-300">{a.diff}</p>}
      <p className="mt-1 text-xs text-slate-400">{new Date(a.at).toLocaleString()}</p></Card></li>))}</ul>
}

/* ───────────── People: invite link, QR, placeholders ───────────── */
export function PeoplePanel({ b, me, reload }: PanelProps) {
  const link = `${location.origin}${location.pathname}#/invite/${b.trip.inviteToken}`
  const [qr, setQr] = useState(false), [copied, setCopied] = useState(false), [name, setName] = useState(''), [email, setEmail] = useState(''), [err, setErr] = useState('')
  const tone = { accepted: 'green', invited: 'amber', placeholder: 'slate', declined: 'red' } as const
  const add = async () => { try { await repo.addPlaceholder(b.trip.id, name.trim(), email.trim() || undefined); setName(''); setEmail(''); reload() } catch (e) { setErr((e as Error).message) } }
  return (
    <div className="space-y-4">
      <Card className="space-y-3"><h3 className="font-semibold">Invite friends</h3>
        <div className="flex gap-2"><Input readOnly value={link} aria-label="Invite link" onFocus={(e) => e.target.select()} />
          <Button variant="secondary" onClick={() => void navigator.clipboard.writeText(link).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500) })}><Copy size={14} />{copied ? 'Copied' : 'Copy'}</Button></div>
        <div className="flex gap-2"><Button variant="secondary" size="sm" onClick={() => setQr(true)}><QrCode size={14} />QR code</Button>
          <a href={`mailto:?subject=${encodeURIComponent(`Join ${b.trip.title} on TripSplit`)}&body=${encodeURIComponent(`Join our trip expenses: ${link}`)}`}><Button variant="secondary" size="sm"><Mail size={14} />Email invite</Button></a></div></Card>
      <Card><h3 className="mb-2 font-semibold">Members</h3>
        <ul className="divide-y divide-slate-100 dark:divide-slate-800">{b.members.map((m) => (
          <li key={m.id} className="flex items-center justify-between py-2"><span>{m.name}{m.role === 'admin' && <span className="ml-2 text-xs text-slate-500">admin</span>}{m.id === me.id && <span className="ml-1 text-xs text-slate-500">(you)</span>}</span><Badge tone={tone[m.status]}>{m.status}</Badge></li>))}</ul></Card>
      {me.role === 'admin' && <Card className="space-y-3"><h3 className="font-semibold">Add someone who hasn't joined yet</h3>
        <p className="text-sm text-slate-500">Log expenses for them now. When they open the invite link they can claim this name and everything is already theirs.</p>
        <div className="flex flex-wrap gap-2"><Input className="flex-1" placeholder="Name" aria-label="Placeholder name" value={name} onChange={(e) => setName(e.target.value)} /><Input className="flex-1" type="email" placeholder="Email (optional)" aria-label="Placeholder email" value={email} onChange={(e) => setEmail(e.target.value)} />
          <Button disabled={!name.trim()} onClick={() => void add()}><UserPlus size={14} />Add</Button></div><ErrorText>{err}</ErrorText></Card>}
      {qr && <Modal title="Scan to join" onClose={() => setQr(false)}><div className="grid place-items-center gap-3 p-2"><div className="rounded-xl bg-white p-4"><QRCodeSVG value={link} size={220} /></div><p className="break-all text-center text-xs text-slate-500">{link}</p></div></Modal>}
    </div>
  )
}
