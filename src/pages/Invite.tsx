import { useEffect, useState, type FormEvent } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Button, Card, ErrorText, Field, Input } from '../components/ui'
import { repo } from '../lib/db'
import type { Member, Trip } from '../lib/types'
import { useAuth } from '../state'

const looksLikeEmail = (s: string) => /^\S+@\S+\.\S+$/.test(s.trim())

/**
 * Friends join with a name + email. No email verification: the invite link is the key, and the email is a
 * label that lets the same person get back in later from another device (same email = same seat).
 */
export default function Invite() {
  const { token = '' } = useParams()
  const { user, loading } = useAuth()
  const nav = useNavigate()
  const [name, setName] = useState(''), [email, setEmail] = useState('')
  const [info, setInfo] = useState<{ trip: Trip; members: Member[] } | null | undefined>(undefined)
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  useEffect(() => { if (user) void repo.previewInvite(token).then(setInfo).catch((e: Error) => { setErr(e.message); setInfo(null) }) }, [user, token])

  const go = async (claimMemberId?: string) => {
    setBusy(true); setErr('')
    try { nav(`/trip/${await repo.acceptInvite(token, { claimMemberId, name: name || user?.name, email: email || undefined })}`) }
    catch (e) { setErr((e as Error).message); setBusy(false) }
  }
  // Step 1 (not signed in yet): create the guest session from the typed name, then fall through to step 2.
  const start = async (e: FormEvent) => {
    e.preventDefault(); setErr('')
    if (!name.trim()) return setErr('Please enter your name')
    if (!looksLikeEmail(email)) return setErr('Please enter a valid email')
    setBusy(true)
    try { await repo.signInGuest(name) } catch (x) { setErr((x as Error).message) } finally { setBusy(false) }
  }

  if (loading) return <p className="text-slate-500">Loading…</p>
  if (!user) return (
    <Card className="mx-auto max-w-sm space-y-4">
      <div><h1 className="text-xl font-semibold">You're invited 🎉</h1><p className="text-sm text-slate-500">Enter your name and email to join. No password and no verification email.</p></div>
      <form noValidate onSubmit={(e) => void start(e)} className="space-y-3">
        <Field label="Your name"><Input autoFocus value={name} onChange={(e) => setName(e.target.value)} aria-label="Your name" /></Field>
        <Field label="Your email" hint="Use the same email next time to get back into your account on any device."><Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} aria-label="Your email" /></Field>
        <ErrorText>{err}</ErrorText>
        <Button type="submit" className="w-full" disabled={busy}>Continue</Button>
      </form>
    </Card>
  )
  if (info === undefined) return <p className="text-slate-500">Checking invite…</p>
  if (!info) return <Card className="mx-auto max-w-md space-y-3 text-center"><ErrorText>{err || 'This invite link is invalid or has expired.'}</ErrorText></Card>
  const claimable = info.members.filter((m) => m.userId === null)
  return (
    <Card className="mx-auto max-w-md space-y-4">
      <div className="text-center"><div className="text-5xl">{info.trip.emoji}</div><h1 className="text-xl font-bold">{info.trip.title}</h1><p className="text-sm text-slate-500">{info.trip.startDate} → {info.trip.endDate}</p></div>
      {claimable.length > 0 && <div className="space-y-2"><p className="text-sm font-medium">Were you already added to this trip?</p>
        {claimable.map((m) => <Button key={m.id} variant="secondary" className="w-full" disabled={busy} onClick={() => void go(m.id)}>I'm {m.name}</Button>)}</div>}
      <Button className="w-full" disabled={busy} onClick={() => void go()}>Join as {name || user.name}</Button>
      <ErrorText>{err}</ErrorText>
    </Card>
  )
}
