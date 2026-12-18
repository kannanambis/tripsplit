import type { Expense, Member, Settlement, Trip, TripBundle, User } from '../types'

export interface Repo {
  mode: 'demo' | 'supabase'
  getUser(): Promise<User | null>
  onAuth(cb: (u: User | null) => void): () => void
  signInGoogle(): Promise<void>
  sendMagicLink(email: string): Promise<void>
  verifyOtp(email: string, code: string): Promise<void>
  signInGuest(name: string): Promise<void>
  signOut(): Promise<void>
  /** Attach an email to a guest account so they can sign back in later. */
  linkEmail(email: string): Promise<void>
  listTrips(): Promise<Trip[]>
  createTrip(t: Omit<Trip, 'id' | 'createdBy' | 'inviteToken'>, creatorName: string): Promise<Trip>
  getBundle(tripId: string): Promise<TripBundle>
  addPlaceholder(tripId: string, name: string, email?: string): Promise<Member>
  saveExpense(e: Expense, prev?: Expense): Promise<void>
  deleteExpense(e: Expense): Promise<void>
  addSettlement(s: Settlement): Promise<void>
  /** Resolve an invite token to a preview without joining. */
  previewInvite(token: string): Promise<{ trip: Trip; members: Member[] } | null>
  /** Join via token; claimMemberId links the caller to an existing placeholder. Returns trip id. */
  acceptInvite(token: string, claimMemberId?: string): Promise<string>
  uploadReceipt(tripId: string, file: Blob): Promise<string>
  subscribe(tripId: string, cb: () => void): () => void
  /** Demo mode only: switchable mock users. */
  demoUsers?(): User[]
  switchUser?(id: string): void
}
export const uid = () => crypto.randomUUID()
