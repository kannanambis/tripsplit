import { Mail, UserRound } from 'lucide-react'
import { useState } from 'react'
import { repo } from '../lib/db'
import { Button, Card, ErrorText, Input } from './ui'

/** Google 1-click, passwordless email (magic link or 6-digit code) and Quick Guest Join. */
export function SignIn({ title = 'Sign in to TripSplit' }: { title?: string }) {
  const [email, setEmail] = useState(''), [code, setCode] = useState(''), [sent, setSent] = useState(false)
  const [guest, setGuest] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  const run = async (fn: () => Promise<void>) => { setErr(''); setBusy(true); try { await fn() } catch (e) { setErr((e as Error).message) } finally { setBusy(false) } }
  const remember = () => sessionStorage.setItem('tripsplit:next', location.hash || '#/')
  const demo = repo.mode === 'demo'
  return (
    <Card className="mx-auto w-full max-w-sm space-y-4">
      <h1 className="text-xl font-semibold">{title}</h1>
      <Button className="w-full" variant="secondary" disabled={busy} onClick={() => { remember(); void run(() => repo.signInGoogle()) }}>
        <span className="font-bold text-blue-600" aria-hidden>G</span>
        Continue with Google{demo && ' (demo)'}
      </Button>
      <div className="space-y-2">
        <div className="flex gap-2"><Input type="email" placeholder="you@email.com" value={email} onChange={(e) => setEmail(e.target.value)} aria-label="Email" />
          <Button disabled={busy || !email} onClick={() => { remember(); void run(async () => { await repo.sendMagicLink(email); setSent(true) }) }}><Mail size={16} />Send</Button></div>
        {sent && demo && <div className="flex gap-2"><Input inputMode="numeric" maxLength={6} placeholder="6-digit code" value={code} onChange={(e) => setCode(e.target.value)} aria-label="6-digit code" />
          <Button disabled={busy || code.length !== 6} onClick={() => void run(() => repo.verifyOtp(email, code))}>Verify</Button></div>}
        {sent && <p className="text-xs text-slate-500">{demo ? 'Demo mode: type any 6 digits.' : 'Check your inbox and click the sign-in link. Open it in this same browser.'}</p>}
      </div>
      <div className="space-y-2 border-t border-slate-200 pt-4 dark:border-slate-800">
        <p className="text-sm font-medium">Just joining a friend's trip?</p>
        <div className="flex gap-2"><Input placeholder="Your name" value={guest} onChange={(e) => setGuest(e.target.value)} aria-label="Guest name" />
          <Button variant="secondary" disabled={busy || !guest.trim()} onClick={() => void run(() => repo.signInGuest(guest))}><UserRound size={16} />Join</Button></div>
        <p className="text-xs text-slate-500">No account needed. Add an email later from the menu to keep access on other devices.</p>
      </div>
      <ErrorText>{err}</ErrorText>
    </Card>
  )
}
