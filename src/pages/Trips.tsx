import { Plus } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { CurrencySelect } from '../components/CurrencySelect'
import { Button, Card, ErrorText, Field, Input, Modal } from '../components/ui'
import { repo } from '../lib/db'
import { localDate } from '../lib/dates'
import type { Trip } from '../lib/types'
import { useAuth } from '../state'

const EMOJIS = ['🗼', '🏝️', '🏔️', '🚗', '🏕️', '🌆', '🎿', '✈️']
export default function Trips() {
  const [trips, setTrips] = useState<Trip[] | null>(null)
  const [open, setOpen] = useState(false), [canCreate, setCanCreate] = useState(false)
  const { user } = useAuth()
  useEffect(() => { void repo.listTrips().then(setTrips); void repo.canCreateTrips().then(setCanCreate) }, [user?.id])
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between"><h1 className="text-2xl font-bold">My trips</h1>{canCreate && <Button onClick={() => setOpen(true)}><Plus size={16} />New trip</Button>}</div>
      {trips === null ? <p className="text-slate-500">Loading…</p> : trips.length === 0 ? (
        <Card className="py-10 text-center text-slate-500">{canCreate ? 'No trips yet. Create one, then share the invite link with your friends.' : 'You have no trips yet. Ask the trip organiser to send you an invite link.'}</Card>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">{trips.map((t) => (
          <Link key={t.id} to={`/trip/${t.id}`}><Card className="flex items-center gap-4 transition-shadow hover:shadow-md">
            <span className="text-4xl">{t.emoji}</span>
            <div><p className="font-semibold">{t.title}</p><p className="text-sm text-slate-500">{t.startDate} → {t.endDate} · {t.baseCurrency}</p></div>
          </Card></Link>))}</div>
      )}
      {open && <NewTrip onClose={() => setOpen(false)} />}
    </div>
  )
}

function NewTrip({ onClose }: { onClose: () => void }) {
  const nav = useNavigate(), { user } = useAuth()
  const today = localDate()
  const [f, setF] = useState({ title: '', emoji: '🗼', startDate: today, endDate: today, baseCurrency: 'USD' })
  const [err, setErr] = useState('')
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (f.endDate < f.startDate) return setErr('End date is before the start date')
    try { const t = await repo.createTrip(f, user?.name ?? ''); nav(`/trip/${t.id}`) } catch (x) { setErr((x as Error).message) }
  }
  return (
    <Modal title="New trip" onClose={onClose}>
      <form onSubmit={(e) => void submit(e)} className="space-y-3">
        <Field label="Trip name"><Input required autoFocus value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="Bali 2026" /></Field>
        <div className="flex flex-wrap gap-1" role="radiogroup" aria-label="Cover emoji">{EMOJIS.map((em) => (
          <button type="button" key={em} role="radio" aria-checked={f.emoji === em} onClick={() => setF({ ...f, emoji: em })} className={`rounded-lg p-2 text-2xl ${f.emoji === em ? 'bg-brand-100 ring-2 ring-brand-500 dark:bg-brand-700/30' : 'hover:bg-slate-100 dark:hover:bg-slate-800'}`}>{em}</button>))}</div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Start"><Input type="date" value={f.startDate} onChange={(e) => setF({ ...f, startDate: e.target.value })} /></Field>
          <Field label="End"><Input type="date" value={f.endDate} onChange={(e) => setF({ ...f, endDate: e.target.value })} /></Field>
        </div>
        <Field label="Home currency" hint="Everyone settles up in this currency (you can still view per-currency balances)."><CurrencySelect value={f.baseCurrency} onChange={(c) => setF({ ...f, baseCurrency: c })} /></Field>
        <ErrorText>{err}</ErrorText>
        <Button type="submit" className="w-full">Create trip</Button>
      </form>
    </Modal>
  )
}
