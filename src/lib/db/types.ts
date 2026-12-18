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
  /** Only allow-listed, signed-in (non-guest) accounts may create trips; everyone else joins by invite. */
  canCreateTrips(): Promise<boolean>
  listTrips(): Promise<Trip[]>
  createTrip(t: Omit<Trip, 'id' | 'createdBy' | 'inviteToken'>, creatorName: string): Promise<Trip>
  getBundle(tripId: string): Promise<TripBundle>
  /** Admin: delete a member. Refused by the database if they appear in any expense or payment. */
  removeMember(memberId: string): Promise<void>
  /** Admin: turn a joined member back into a claimable placeholder so they can re-join. */
  releaseMember(memberId: string): Promise<void>
  addPlaceholder(tripId: string, name: string, email?: string): Promise<Member>
  saveExpense(e: Expense, prev?: Expense): Promise<void>
  deleteExpense(e: Expense): Promise<void>
  addSettlement(s: Settlement): Promise<void>
  /** Resolve an invite token to a preview without joining. */
  previewInvite(token: string): Promise<{ trip: Trip; members: Member[] } | null>
  /**
   * Join via invite token. No email verification: the link grants access; the email is only a "this is me" label,
   * so a returning friend who types the same email gets back into the same member seat. Returns the trip id.
   */
  acceptInvite(token: string, opts?: { claimMemberId?: string; name?: string; email?: string }): Promise<string>
  uploadReceipt(tripId: string, file: Blob): Promise<string>
  subscribe(tripId: string, cb: () => void): () => void
  /** Demo mode only: switchable mock users. */
  demoUsers?(): User[]
  switchUser?(id: string): void
}
export const uid = () => crypto.randomUUID()
