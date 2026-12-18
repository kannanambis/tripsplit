import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { repo } from './lib/db'
import type { User } from './lib/types'

const Auth = createContext<{ user: User | null; loading: boolean }>({ user: null, loading: true })
export const useAuth = () => useContext(Auth)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState(true)
  const nav = useNavigate()
  useEffect(() => {
    void repo.getUser().then((u) => { setUser(u); setLoading(false) })
    return repo.onAuth(setUser)
  }, [])
  // OAuth / magic-link round-trips drop the #/route, so SignIn stashes it and we resume here.
  useEffect(() => {
    const next = sessionStorage.getItem('tripsplit:next')
    if (user && next) { sessionStorage.removeItem('tripsplit:next'); nav(next.replace(/^#/, '')) }
  }, [user, nav])
  return <Auth.Provider value={{ user, loading }}>{children}</Auth.Provider>
}

export function useTheme() {
  const [dark, setDark] = useState(() => localStorage.getItem('tripsplit:theme') ? localStorage.getItem('tripsplit:theme') === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches)
  useEffect(() => { document.documentElement.classList.toggle('dark', dark); localStorage.setItem('tripsplit:theme', dark ? 'dark' : 'light') }, [dark])
  return [dark, () => setDark((d) => !d)] as const
}
