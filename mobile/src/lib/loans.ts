import type { LoanPayment, LoanTopup, StatementLoan } from '../api/hooks'

// Repaid fraction of the original principal (0..1); migrated loans may have
// odd principal_amounts, so clamp and guard the division.
export function repaidFraction(loan: Pick<StatementLoan, 'principal_amount' | 'principal_owed'>): number | null {
  if (loan.principal_amount <= 0) return null
  return Math.max(0, Math.min(1, (loan.principal_amount - loan.principal_owed) / loan.principal_amount))
}

// Everything still to pay on a loan: principal + interest + fines (cents)
export function loanOwed(loan: Pick<StatementLoan, 'principal_owed' | 'interest_owed' | 'fines_owed'>): number {
  return loan.principal_owed + loan.interest_owed + loan.fines_owed
}

export const isOpenLoan = (loan: Pick<StatementLoan, 'status'>): boolean => loan.status === 'Active' || loan.status === 'Overdue'

export type LoanHistoryRow = { kind: 'payment'; payment: LoanPayment } | { kind: 'topup'; topup: LoanTopup }

// Repayments and top-ups as one list, newest first (both arrive that way). A
// top-up sits just above the interest and fine it settled.
export function loanHistory(payments: LoanPayment[], topups: LoanTopup[] = []): LoanHistoryRow[] {
  const settledHere = new Set(payments.map((x) => x.settles_topup_id).filter(Boolean))
  const left = [...topups]
  const rows: LoanHistoryRow[] = []
  for (const payment of payments) {
    for (let i = 0; i < left.length; ) {
      const u = left[i]
      if (settledHere.has(u.id) ? payment.settles_topup_id === u.id : u.date >= payment.date) rows.push({ kind: 'topup', topup: left.splice(i, 1)[0] })
      else i++
    }
    rows.push({ kind: 'payment', payment })
  }
  return rows.concat(left.map((topup) => ({ kind: 'topup', topup })))
}
