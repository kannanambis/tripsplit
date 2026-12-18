import { Mail } from 'lucide-react'
import { useState } from 'react'
import { repo } from '../lib/db'
import { Button, Card, ErrorText, Input } from './ui'

/** Google 1-click, passwordless email (magic link or 6-digit code) and Quick Guest Join. */
export function SignIn({ title = 'Organiser sign-in' }: { title?: string }) {
  const [email, setEmail] = useState(''), [code, setCode] = useState(''), [sent, setSent] = useState(false)
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  const run = async (fn: () => Promise<void>) => { setErr(''); setBusy(true); try { await fn() } catch (e) { setErr((e as Error).message) } finally { setBusy(false) } }
  const remember = () => sessionStorage.setItem('tripsplit:next', location.hash || '#/')
  const demo = repo.mode === 'demo'
  return (
    <Card className="mx-auto w-full max-w-sm space-y-4">
      <h1 className="text-xl font-semibold">{title}</h1>
      <div className="space-y-2">
        <div className="flex gap-2"><Input type="email" placeholder="you@email.com" value={email} onChange={(e) => setEmail(e.target.value)} aria-label="Email" />
          <Button disabled={busy || !email} onClick={() => { remember(); void run(async () => { await repo.sendMagicLink(email); setSent(true) }) }}><Mail size={16} />Send</Button></div>
        {sent && demo && <div className="flex gap-2"><Input inputMode="numeric" maxLength={6} placeholder="6-digit code" value={code} onChange={(e) => setCode(e.target.value)} aria-label="6-digit code" />
          <Button disabled={busy || code.length !== 6} onClick={() => void run(() => repo.verifyOtp(email, code))}>Verify</Button></div>}
        {sent && <p className="text-xs text-slate-500">{demo ? 'Demo mode: type any 6 digits.' : 'Check your inbox and click the sign-in link. Open it in this same browser.'}</p>}
      </div>
      <p className="border-t border-slate-200 pt-3 text-sm text-slate-500 dark:border-slate-800">Joining a friend's trip? Open the invite link they sent you — no sign-in needed.</p>
      <ErrorText>{err}</ErrorText>
    </Card>
  )
}
