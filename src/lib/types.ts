export type MemberStatus = 'invited' | 'accepted' | 'declined' | 'placeholder'
export type Role = 'admin' | 'member'
export type SplitMode = 'equal' | 'exact' | 'percent' | 'shares' | 'itemized'
export const CATEGORIES = ['Food', 'Flights', 'Hotel', 'Transport', 'Activities', 'Drinks', 'Shopping', 'Other'] as const
export type Category = (typeof CATEGORIES)[number]
export type SettleMethod = 'cash' | 'paynow' | 'venmo' | 'paypal' | 'revolut' | 'bank'

export interface User { id: string; name: string; email?: string; isGuest?: boolean }
export interface Trip {
  id: string; title: string; emoji: string; startDate: string; endDate: string
  baseCurrency: string; createdBy: string; inviteToken: string
}
export interface Member {
  id: string; tripId: string; userId: string | null; name: string; email?: string
  status: MemberStatus; role: Role
}
export interface Share { memberId: string; amount: number } // minor units of expense currency
export interface ExpenseItem { id: string; name: string; amount: number; assignees: string[] }
export interface Expense {
  id: string; tripId: string; description: string; category: Category; date: string; notes: string
  currency: string; amount: number            // minor units of `currency`
  rate: number; rateDate: string; baseAmount: number // base minor units
  splitMode: SplitMode; payers: Share[]; splits: Share[]
  items?: ExpenseItem[]; extras?: { tax: number; service: number; tip: number }
  recurringGroup?: string; receiptPath?: string; createdBy: string
}
export interface Settlement {
  id: string; tripId: string; fromMember: string; toMember: string
  amount: number; currency: string; baseAmount: number; method: SettleMethod; date: string; note: string
}
export interface Activity {
  id: string; tripId: string; actor: string; action: 'added' | 'edited' | 'deleted' | 'settled' | 'joined'
  summary: string; diff?: string; at: string
}
export interface TripBundle {
  trip: Trip; members: Member[]; expenses: Expense[]; settlements: Settlement[]; activity: Activity[]
}
export interface Transfer { from: string; to: string; amount: number }
export type View = { kind: 'base' } | { kind: 'native'; currency: string }
