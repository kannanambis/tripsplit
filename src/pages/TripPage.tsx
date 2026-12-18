import { ArrowLeft, Plus } from 'lucide-react'
import { lazy, Suspense, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ExpenseForm } from '../components/ExpenseForm'
import { ActivityPanel, BalancesPanel, ExpensesPanel, PeoplePanel } from '../components/Panels'
import { Button, ErrorText, cn } from '../components/ui'
import { useBundle } from '../lib/hooks'
import type { Expense } from '../lib/types'
import { useAuth } from '../state'

const InsightsPanel = lazy(() => import('../components/Insights')) // keeps Recharts out of the first load
const TABS = [['expenses', 'Expenses'], ['balances', 'Balances'], ['insights', 'Insights'], ['activity', 'Activity'], ['people', 'People']] as const
type Tab = (typeof TABS)[number][0]

export default function TripPage() {
  const { id = '' } = useParams()
  const { user } = useAuth()
  const { bundle, error, reload } = useBundle(id)
  const [tab, setTab] = useState<Tab>('expenses')
  const [form, setForm] = useState<{ edit?: Expense } | null>(null)
  if (error) return <div className="space-y-3"><ErrorText>{error}</ErrorText><Link to="/" className="text-brand-600 underline">Back to trips</Link></div>
  if (!bundle) return <p className="text-slate-500">Loading…</p>
  const me = bundle.members.find((m) => m.userId === user?.id)
  if (!me) return <ErrorText>You are not a member of this trip.</ErrorText>
  const props = { b: bundle, me, reload }
  return (
    <div className="space-y-4">
      <Link to="/" className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"><ArrowLeft size={14} />All trips</Link>
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3"><span className="text-4xl">{bundle.trip.emoji}</span><div><h1 className="text-2xl font-bold">{bundle.trip.title}</h1>
          <p className="text-sm text-slate-500">{bundle.trip.startDate} → {bundle.trip.endDate} · {bundle.members.length} people · {bundle.trip.baseCurrency}</p></div></div>
        <Button onClick={() => setForm({})}><Plus size={16} />Add expense</Button>
      </div>
      <div className="flex gap-1 overflow-x-auto border-b border-slate-200 dark:border-slate-800" role="tablist">{TABS.map(([k, l]) => (
        <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={cn('flex-1 whitespace-nowrap border-b-2 px-0.5 py-2 text-center text-xs font-medium min-[360px]:text-[13px] sm:flex-none sm:px-3 sm:text-sm', tab === k ? 'border-brand-600 text-brand-700 dark:text-brand-500' : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200')}>{l}</button>))}</div>
      {tab === 'expenses' && <ExpensesPanel {...props} onEdit={(e) => setForm({ edit: e })} />}
      {tab === 'balances' && <BalancesPanel {...props} />}
      {tab === 'insights' && <Suspense fallback={<p className="text-slate-500">Loading charts…</p>}><InsightsPanel {...props} /></Suspense>}
      {tab === 'activity' && <ActivityPanel {...props} />}
      {tab === 'people' && <PeoplePanel {...props} />}
      {form && <ExpenseForm trip={bundle.trip} members={bundle.members} meId={me.id} initial={form.edit} onClose={() => setForm(null)} onSaved={() => { setForm(null); reload() }} />}
    </div>
  )
}
