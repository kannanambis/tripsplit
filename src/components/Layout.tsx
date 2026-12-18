import { Home, LogOut, Moon, Plug, Sun } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { hasSupabase, repo } from '../lib/db'
import { useAuth, useTheme } from '../state'
import { Button, Input, Modal, Select } from './ui'

export function Layout({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  const [dark, toggle] = useTheme()
  const [linking, setLinking] = useState(false), [email, setEmail] = useState(''), [msg, setMsg] = useState('')
  const loc = useLocation()
  const users = repo.demoUsers?.() ?? []
  // A guest has no password: signing out throws away their only way back in, so make that explicit.
  const signOut = () => {
    if (user?.isGuest && !confirm("You're signed in as a guest. If you sign out you lose access to your trips unless you link an email first (menu → Link email). Sign out anyway?")) return
    void repo.signOut()
  }
  return (
    <div className="min-h-screen md:pl-60">
      <aside className="fixed inset-y-0 left-0 hidden w-60 flex-col gap-1 border-r border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 md:flex">
        <Link to="/" className="mb-4 flex items-center gap-2 text-lg font-bold text-brand-600"><span className="grid size-8 place-items-center rounded-lg bg-brand-600 text-white">÷</span>TripSplit</Link>
        <Link to="/" className={`flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium ${loc.pathname === '/' ? 'bg-brand-50 text-brand-700 dark:bg-brand-700/20' : 'hover:bg-slate-100 dark:hover:bg-slate-800'}`}><Home size={16} />My trips</Link>
        <div className="mt-auto space-y-2">{Account()}</div>
      </aside>
      <header className="sticky top-0 z-30 flex items-center justify-between border-b border-slate-200 bg-white/90 px-4 py-2 backdrop-blur dark:border-slate-800 dark:bg-slate-900/90 md:hidden">
        <Link to="/" className="font-bold text-brand-600">TripSplit</Link>
        <div className="flex items-center gap-1"><Button variant="ghost" size="sm" aria-label="Toggle dark mode" onClick={toggle}>{dark ? <Sun size={16} /> : <Moon size={16} />}</Button>
          {user?.isGuest && <Button variant="secondary" size="sm" onClick={() => setLinking(true)}>Link email</Button>}{user && <Button variant="ghost" size="sm" aria-label="Sign out" onClick={signOut}><LogOut size={16} /></Button>}</div>
      </header>
      {!hasSupabase && (
        <div className="flex flex-wrap items-center gap-2 bg-amber-100 px-4 py-2 text-sm text-amber-900 dark:bg-amber-500/15 dark:text-amber-100">
          <Plug size={16} /><b>Local Demo Mode</b> — data lives only in this browser. Connect Supabase to share trips with friends: see <code>SETUP_FREE_24_7.md</code>.
        </div>
      )}
      <main className="mx-auto max-w-5xl p-4 pb-24 md:pb-8">{children}</main>
      <nav className="pb-safe fixed inset-x-0 bottom-0 z-30 flex border-t border-slate-200 bg-white md:hidden dark:border-slate-800 dark:bg-slate-900" aria-label="Primary">
        <Link to="/" className="flex flex-1 flex-col items-center gap-0.5 py-2 text-xs font-medium text-brand-600"><Home size={20} />Trips</Link>
      </nav>
      {linking && <Modal title="Keep your access" onClose={() => setLinking(false)}>
        <p className="mb-3 text-sm text-slate-600 dark:text-slate-400">Add an email so you can sign back in on other devices.</p>
        <div className="flex gap-2"><Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@email.com" />
          <Button onClick={() => void repo.linkEmail(email).then(() => setMsg('Check your inbox to confirm.')).catch((e: Error) => setMsg(e.message))}>Link</Button></div>
        {msg && <p className="mt-2 text-sm">{msg}</p>}
      </Modal>}
    </div>
  )
  function Account() {
    return (<>
      {users.length > 0 && (<div><span className="mb-1 block text-xs text-slate-500">Demo user</span>
        <Select value={user?.id ?? ''} onChange={(e) => repo.switchUser?.(e.target.value)} aria-label="Switch demo user">{!user && <option value="">—</option>}{users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</Select></div>)}
      {user && <p className="truncate px-1 text-sm font-medium">{user.name}{user.isGuest && <span className="ml-1 text-xs font-normal text-slate-500">(guest)</span>}</p>}
      {user?.isGuest && <Button variant="secondary" size="sm" className="w-full" onClick={() => setLinking(true)}>Link email</Button>}
      <div className="flex gap-2"><Button variant="ghost" size="sm" aria-label="Toggle dark mode" onClick={toggle}>{dark ? <Sun size={16} /> : <Moon size={16} />}</Button>
        {user && <Button variant="ghost" size="sm" onClick={signOut}><LogOut size={16} />Sign out</Button>}</div>
    </>)
  }
}
