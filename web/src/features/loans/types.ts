export type LoanStatus = 'Active' | 'Overdue' | 'Paid' | 'Defaulted'
export type PaymentMethod = 'Cash' | 'Bank Transfer' | 'Cheque'

export interface Loan {
  id: number
  member_id: number
  principal_amount: number
  principal_owed: number
  interest_owed: number
  fines_owed: number
  purpose: string | null
  notes?: string | null
  date_issued: string
  status: LoanStatus
  is_migrated: number
  last_accrual_date: string | null
  disbursement_wallet_id: number | null
  created_at: string
  member_name?: string | null
  member_nic?: string | null
  member_society_id?: string | null
  disbursement_wallet_name?: string | null
  guarantor_count?: number
  // Where the balance is worked out from (lib/loanAccrual.js on the server):
  // the figures at opening_charge_date, then every payment entered since
  opening_principal?: number | null
  opening_interest?: number | null
  opening_fines?: number | null
  opening_charge_date?: string | null
  payments_since_count?: number
  payments_since_total?: number
  last_payment_date?: string | null
  /** Balance corrections entered by the office (loan_adjustments) */
  corrections_count?: number
  /** The paper book page this loan's payments are written on; office only */
  ledger_page?: string | null
  /** More money lent on this loan; principal_amount already includes it */
  topup_count?: number
  topup_total?: number
  topup_cash?: number
  last_topup_date?: string | null
}

/** More money lent on the same loan. The interest and fine owed that day were
 *  settled out of it; the member got cash_paid. */
export interface LoanTopup {
  id: number
  date: string
  amount: number
  arrears_interest: number
  arrears_fines: number
  cash_paid: number
  wallet_id: number | null
  wallet_name?: string | null
  settlement_payment_id: number | null
  reference: string | null
  notes: string | null
  guarantors_changed?: boolean
  created_by_name: string | null
  created_at: string
}

export interface LedgerPageChange {
  id: number
  page_from: string | null
  page_to: string | null
  changed_by_name: string | null
  changed_at: string
}

export interface TopupPayload {
  amount: number
  date: string
  wallet_id: number
  reference: string | null
  notes: string | null
  /** Only when a guarantor was replaced */
  guarantor_ids?: number[]
  client_ref: string
}

export interface TopupResult {
  success: boolean
  id: number
  cash_paid: number
  status: LoanStatus
  principal_owed: number
}

/** GET /loans/:id/topup-preview */
export interface TopupPreview {
  date: string
  amount: number
  before: { principal_owed: number; interest_owed: number; fines_owed: number }
  arrears: number
  cash_to_member: number
  new_principal: number
  next_charge: { date: string; amount: number }
  headroom: number | null
  later_payments: number
  error: string | null
  error_code: string | null
}

export interface Guarantor {
  id: number
  full_name: string | null
  nic: string | null
  phone: string | null
}

export interface LoanPayment {
  id: number
  loan_id: number
  date: string
  principal_paid: number
  interest_paid: number
  fines_paid: number
  bill_no?: string | null
  amount?: number | null
  /** 1 = already inside the starting figures: never re-split or undone */
  in_opening?: number
  /** Split by hand: the principal part the officer chose */
  chosen_principal?: number | null
  /** Split by hand in all three parts: the fine part chosen (null = the fine was paid first) */
  chosen_fines?: number | null
  /** Paid out of this top-up, not by the member; undone only with it */
  settles_topup_id?: number | null
  wallet_id: number | null
  income_ledger_id: number | null
}

/** A balance correction: the interest and/or fine owed set to the paper
 *  book's figure on a date. _from is what the system showed when it was saved;
 *  null on both sides means that figure was left as it was. */
export interface LoanAdjustment {
  id: number
  date: string
  interest_from: number | null
  interest_to: number | null
  fines_from: number | null
  fines_to: number | null
  reason: string
  created_by_name: string | null
  created_at: string
}

export interface LoanDetail extends Loan {
  member_phone?: string | null
  guarantors: Guarantor[]
  payments: LoanPayment[]
  adjustments?: LoanAdjustment[]
  topups?: LoanTopup[]
  /** principal_amount without the top-ups */
  first_amount?: number
  ledger_pages?: LedgerPageChange[]
}

export type HistoryRow = { kind: 'payment'; payment: LoanPayment } | { kind: 'topup'; topup: LoanTopup }

/** Payments (newest first, as the server sends them) with each top-up in its
 *  place: just above the settlement it paid, else above the older payments. */
export function loanHistory(payments: LoanPayment[], topups: LoanTopup[] = []): HistoryRow[] {
  const rows: HistoryRow[] = []
  const left = [...topups]
  const put = (take: (u: LoanTopup) => boolean) => {
    for (let i = 0; i < left.length; ) {
      if (take(left[i])) rows.push({ kind: 'topup', topup: left.splice(i, 1)[0] })
      else i++
    }
  }
  for (const p of payments) {
    put((u) => (u.settlement_payment_id ? u.settlement_payment_id === p.id : u.date >= p.date))
    rows.push({ kind: 'payment', payment: p })
  }
  put(() => true)
  return rows
}

export interface AdjustPayload {
  date: string
  /** cents; omit to leave as it is */
  interest_owed?: number
  fines_owed?: number
  reason: string
}

export interface AdjustResult {
  success: boolean
  id: number
  status: LoanStatus
  principal_owed: number
  interest_owed: number
  fines_owed: number
  later_payments: number
}

export interface IssueLoanPayload {
  member_id: number
  principal_amount: number
  purpose: string
  notes?: string | null
  ledger_page?: string | null
  date_issued: string
  disbursement_wallet_id: number
  guarantor_ids: number[]
}

export interface MigrateLoanPayload {
  member_id: number
  principal_amount: number
  principal_owed: number
  interest_owed: number
  fines_owed: number
  date_issued: string | null
  as_of_date: string | null
  status?: 'Defaulted'
  guarantor_ids: number[]
  purpose: string | null
  ledger_page?: string | null
}

export interface RepayPayload {
  amount: number
  wallet_id: number
  payment_method: PaymentMethod
  date: string
  bill_no: string | null
  notes: string | null
  /** Split by hand: the principal part; leave out to split automatically */
  principal_part?: number | null
  /** Split by hand: the fine part (only with principal_part); the rest of the amount is interest */
  fine_part?: number | null
}

export interface RepayResult {
  success: boolean
  allocation: { fines_paid: number; interest_paid: number; principal_paid: number }
  status: LoanStatus
  later_payments?: number
}

/** GET /loans/:id/preview — the balance on a date and how a payment would split */
export interface RepayPreview {
  date: string
  before: { principal_owed: number; interest_owed: number; fines_owed: number }
  allocation: { fines_paid: number; interest_paid: number; principal_paid: number }
  by_hand?: boolean
  fine_by_hand?: boolean
  later_payments: number
  error: string | null
}

/** The treasurer's check list: one row per loan in society ID order — the
 *  starting figures, what has been paid since, and the balance now. Money in
 *  rupees with two decimals, so a spreadsheet reads it as numbers. */
export function loanCheckRows(loans: Loan[], compareIds: (a?: string | null, b?: string | null) => number): (string | number)[][] {
  const rs = (cents: number | null | undefined) => (cents == null ? '' : (cents / 100).toFixed(2))
  return [...loans]
    .sort((a, b) => compareIds(a.member_society_id, b.member_society_id) || a.date_issued.localeCompare(b.date_issued) || a.id - b.id)
    .map((l) => [
      l.member_society_id ?? '',
      l.member_name ?? '',
      String(l.date_issued).slice(0, 10),
      rs(l.principal_amount),
      l.opening_charge_date ?? '',
      rs(l.opening_principal),
      rs(l.opening_interest),
      rs(l.opening_fines),
      l.payments_since_count ?? 0,
      rs(l.payments_since_total ?? 0),
      l.last_payment_date ?? '',
      l.corrections_count ?? 0,
      l.topup_count ?? 0,
      rs(l.topup_total ?? 0),
      rs(l.topup_cash ?? 0),
      rs(l.principal_owed),
      rs(l.interest_owed),
      rs(l.fines_owed),
      rs(l.principal_owed + l.interest_owed + l.fines_owed),
      l.status,
      l.ledger_page ?? ''
    ])
}

/** The money columns of loanCheckRows added up, under the same headers. The
 *  first line is the loans not paid off, as on the printed loan ledger; loans
 *  paid off only add a second line for the whole list. */
export function loanCheckTotals(loans: Loan[], label: (kind: 'open' | 'all', count: number) => string): (string | number)[][] {
  const line = (kind: 'open' | 'all', of: Loan[]) => {
    const rs = (pick: (l: Loan) => number | undefined) => (of.reduce((s, l) => s + (pick(l) ?? 0), 0) / 100).toFixed(2)
    return [
      '', label(kind, of.length), '', rs((l) => l.principal_amount), '', '', '', '', '', rs((l) => l.payments_since_total), '', '', '', rs((l) => l.topup_total), rs((l) => l.topup_cash),
      rs((l) => l.principal_owed), rs((l) => l.interest_owed), rs((l) => l.fines_owed), rs(balanceOf), '', ''
    ]
  }
  const unpaid = loans.filter((l) => l.status !== 'Paid')
  return [line('open', unpaid), ...(unpaid.length < loans.length ? [line('all', loans)] : [])]
}

const DAY_MS = 86_400_000

/** The newest payment date across all loans, when it is more than `days` old
 *  while loans are still open — the sign that paper bills are not being
 *  entered, and that the fines the system charges are not real. */
export function staleEntrySince(loans: Loan[], today: string, days = 35): string | null {
  if (!loans.some(isOpen)) return null
  const latest = loans.reduce<string>((m, l) => (l.last_payment_date && l.last_payment_date > m ? l.last_payment_date : m), '')
  if (!latest) return null
  const age = (Date.parse(today) - Date.parse(latest.slice(0, 10))) / DAY_MS
  return age > days ? latest.slice(0, 10) : null
}

export const isOpen = (l: Pick<Loan, 'status'>): boolean => l.status === 'Active' || l.status === 'Overdue'
export const balanceOf = (l: Pick<Loan, 'principal_owed' | 'interest_owed' | 'fines_owed'>): number => l.principal_owed + l.interest_owed + l.fines_owed

// The server's rule, mirrored exactly: the limit caps a member's TOTAL
// outstanding PRINCIPAL, so interest and fines never consume borrowing room
// and repayments free headroom up again. maxLimit 0 disables the cap.
export function exposureOf(loans: Loan[], memberId: number | null): number {
  if (!memberId) return 0
  return loans.filter((l) => l.member_id === memberId && isOpen(l)).reduce((s, l) => s + l.principal_owed, 0)
}
export function headroomOf(loans: Loan[], memberId: number | null, maxLimit: number): number | null {
  if (maxLimit <= 0) return null
  return maxLimit - exposureOf(loans, memberId)
}

// Interest resumes on the same day-of-month, clamped to short months
export function nextChargePreview(asOfDate: string, principalOwed: number, monthlyRatePct: number): { date: string; amount: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(asOfDate || '')
  if (!m || principalOwed <= 0 || !(monthlyRatePct > 0)) return null
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const nextMonth = mo === 12 ? 1 : mo + 1
  const nextYear = mo === 12 ? y + 1 : y
  const daysInNext = new Date(nextYear, nextMonth, 0).getDate()
  const day = Math.min(d, daysInNext)
  return { date: `${nextYear}-${String(nextMonth).padStart(2, '0')}-${String(day).padStart(2, '0')}`, amount: Math.round(principalOwed * (monthlyRatePct / 100)) }
}
