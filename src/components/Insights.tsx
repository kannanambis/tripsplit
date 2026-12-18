import { Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { memberTotals } from '../lib/debts'
import { fmt, toMajor, toMinor } from '../lib/money'
import { CATEGORIES } from '../lib/types'
import { Card } from './ui'
import { nameMap, type PanelProps } from './Panels'

const COLORS = ['#059669', '#0ea5e9', '#f59e0b', '#8b5cf6', '#ef4444', '#14b8a6', '#64748b', '#ec4899']
export default function InsightsPanel({ b }: PanelProps) {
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

