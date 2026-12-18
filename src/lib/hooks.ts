import { useCallback, useEffect, useState } from 'react'
import { repo } from './db'
import type { TripBundle } from './types'

export function useBundle(tripId: string) {
  const [bundle, setBundle] = useState<TripBundle | null>(null)
  const [error, setError] = useState('')
  const load = useCallback(() => repo.getBundle(tripId).then((b) => { setBundle(b); setError('') }).catch((e: Error) => setError(e.message)), [tripId])
  useEffect(() => { void load(); return repo.subscribe(tripId, () => void load()) }, [tripId, load])
  return { bundle, error, reload: load }
}
