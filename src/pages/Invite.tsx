import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { SignIn } from '../components/SignIn'
import { Button, Card, ErrorText } from '../components/ui'
import { repo } from '../lib/db'
import type { Member, Trip } from '../lib/types'
import { useAuth } from '../state'

/** Accept an invite: sign in (or Quick Guest Join), then claim a placeholder name or join as new. */
export default function Invite() {
  const { token = '' } = useParams()
  const { user, loading } = useAuth()
  const nav = useNavigate()
  const [info, setInfo] = useState<{ trip: Trip; members: Member[] } | null | undefined>(undefined)
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  useEffect(() => { if (user) void repo.previewInvite(token).then(setInfo).catch((e: Error) => { setErr(e.message); setInfo(null) }) }, [user, token])
  const join = async (claim?: string) => { setBusy(true); setErr(''); try { nav(`/trip/${await repo.acceptInvite(token, claim)}`) } catch (e) { setErr((e as Error).message); setBusy(false) } }
  if (loading) return <p className="text-slate-500">Loading…</p>
  if (!user) return <div className="space-y-3"><p className="text-center text-slate-600 dark:text-slate-400">You've been invited to split a trip. Sign in or join as a guest to continue.</p><SignIn title="Join the trip" /></div>
  if (info === undefined) return <p className="text-slate-500">Checking invite…</p>
  if (!info) return <Card className="mx-auto max-w-md space-y-3 text-center"><ErrorText>{err || 'This invite link is invalid or has expired.'}</ErrorText></Card>
  const claimable = info.members.filter((m) => m.userId === null)
  return (
    <Card className="mx-auto max-w-md space-y-4">
      <div className="text-center"><div className="text-5xl">{info.trip.emoji}</div><h1 className="text-xl font-bold">{info.trip.title}</h1><p className="text-sm text-slate-500">{info.trip.startDate} → {info.trip.endDate}</p></div>
      {claimable.length > 0 && <div className="space-y-2"><p className="text-sm font-medium">Are you one of these people?</p>
        {claimable.map((m) => <Button key={m.id} variant="secondary" className="w-full" disabled={busy} onClick={() => void join(m.id)}>I'm {m.name}</Button>)}</div>}
      <Button className="w-full" disabled={busy} onClick={() => void join()}>Join as {user.name}</Button>
      <ErrorText>{err}</ErrorText>
    </Card>
  )
}
