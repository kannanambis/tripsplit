# Recon map — group expense sharing ("TripSplit")

**Method / clean-room statement.** Built from general public knowledge of how expense-splitting apps work (their widely documented feature set). No site was scraped, no accounts used, no source/assets copied. Brand, copy, palette, icons and code are original. This map was written from memory, not from a live walkthrough, so treat parity claims as approximate.

**Slice:** trips/groups, expenses with 5 split modes, multi-currency, simplify debts, settle up, analytics, search, export, receipt scan, offline.
**Audience:** friends on a trip. **Platform:** mobile-first web (PWA). **Size:** M.

## Screens
| ID | Screen | Route | Purpose |
|---|---|---|---|
| S01 | Sign in | `#/` (signed out) | Google, email code/link, guest |
| S02 | Trips | `#/` | List + create trip |
| S03 | Trip › Expenses | `#/trip/:id` | Ledger, search, filters, export |
| S04 | Add/Edit expense | modal | Amount, payers, split modes, OCR, recurring |
| S05 | Trip › Balances | tab | Simplified/direct debts, flow diagram, net balances |
| S06 | Record payment | modal | Full/partial settle, method memo |
| S07 | Trip › Insights | tab | Totals, category donut, daily bars, paid vs consumed |
| S08 | Trip › Activity | tab | Audit feed with diffs |
| S09 | Trip › People | tab | Invite link, QR, placeholders, status |
| S10 | Invite | `#/invite/:token` | Claim a placeholder or join as new |

States recorded: empty, loading, error, offline (queued write), demo banner, mobile bottom nav, dark mode.

## Flows
- **F01 Add shared bill:** S03 → S04 (3 required taps: description, amount, Save; defaults = you paid, equal, everyone).
- **F02 Settle up:** S05 → Settle on a suggested payment → S06 → balances update.
- **F03 Join a trip:** S10 → sign in/guest → claim name → S03.
- **F04 Itemised receipt:** S04 → Scan receipt → assign items → Save.

## Data model (inferred)
Profile · Trip · TripMember(status, role, user nullable) · TripInvite · Expense(original + base amount, rate) · ExpensePayer · ExpenseSplit · ExpenseItem · Settlement · ActivityLog. Money = integer minor units. Confidence: high (standard for the domain).

## Cannot be cloned / out of scope
Bank-linked payments and in-app money movement (regulated), the original's user network, server-side push email reminders (needs paid infra), exact proprietary receipt-OCR accuracy.
