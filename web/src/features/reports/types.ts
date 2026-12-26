export interface CategoryRow {
  name: string
  code: string | null
  entry_count: number
  total: number
}
export interface Summary {
  income: CategoryRow[]
  expenses: CategoryRow[]
  totals: { income: number; expenses: number; net: number }
}
export interface MonthlyReport extends Summary {
  year: number
  month: number
  from: string
  to: string
}
export interface AnnualReport extends Summary {
  year: number
  position: {
    members: number
    walletBalance: number
    fdPrincipal: number
    fdCount: number
    loansOutstanding: number
    activeLoans: number
  }
}
export interface ArrearsReport {
  overdueLoans: Array<{ id: number; principal_owed: number; interest_owed: number; fines_owed: number; date_issued: string; ledger_page?: string | null; member_name: string; society_id: string; phone: string | null }>
  fdsMaturing: Array<{ id: number; fd_number: string; bank_name: string; principal: number; maturity_date: string }>
  // null in Migration Mode — historical fee payments were never entered
  membersWithoutFee: Array<{ id: number; society_id: string; full_name: string; phone: string | null }> | null
}

export interface LoanArrearsRow {
  id: number
  member_id: number
  member_name: string | null
  society_id: string | null
  phone: string | null
  ledger_page: string | null
  last_payment_date: string | null
  /** Monthly interest charges not fully paid */
  months_unpaid: number
  unpaid_since: string
  /** What is left of the oldest month when part of it was paid; null = all of it */
  oldest_part: number | null
  principal_owed: number
  interest_owed: number
  fines_owed: number
  guarantors: Array<{ full_name: string | null; society_id: string | null; phone: string | null }>
}
/** GET /reports/loan-arrears */
export interface LoanArrearsReport {
  months: number
  as_of: string
  open_loans: number
  defaulted_loans: number
  last_payment_entered: string | null
  loans: LoanArrearsRow[]
}

export interface LoanLedgerEntry {
  kind: 'charge' | 'payment' | 'correction' | 'topup'
  date: string
  /** charge: what was added */
  interest?: number
  fines?: number
  /** payment: money paid; topup: money lent */
  amount?: number
  bill_no?: string | null
  balance: { principal: number; interest: number; fines: number }
}
export interface LoanLedgerLoan {
  id: number
  society_id: string | null
  member_name: string | null
  ledger_page: string | null
  date_issued: string
  status: 'Active' | 'Overdue' | 'Defaulted'
  principal_amount: number
  principal_owed: number
  interest_owed: number
  fines_owed: number
  last_payment_date: string | null
  /** The figures the entries start from */
  opening: { date: string; principal: number; interest: number; fines: number }
  entries: LoanLedgerEntry[]
}
/** GET /reports/loan-ledger */
export interface LoanLedgerReport {
  as_of: string
  loans: LoanLedgerLoan[]
}

export type AppUsageStatus = 'online' | 'active' | 'occasional' | 'dormant' | 'not_enrolled' | 'blocked'
export interface AppUsageMember {
  id: number
  society_id: string
  full_name: string | null
  phone: string | null
  status: AppUsageStatus
  enrolled: boolean
  enrolled_at: string | null
  first_seen_at: string | null
  last_seen_at: string | null
  platform: string | null
  app_version: string | null
  push_enabled: boolean
  pin_locked: boolean
}
export interface AppUsageReport {
  generated_at: string
  thresholds: { online_minutes: number; active_days: number; occasional_days: number }
  counts: Record<AppUsageStatus | 'total' | 'enrolled', number>
  members: AppUsageMember[]
}
