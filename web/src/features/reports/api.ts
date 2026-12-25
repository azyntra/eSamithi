import { api } from '@/lib/api/client'
import type { AnnualReport, AppUsageReport, ArrearsReport, LoanArrearsReport, LoanLedgerReport, MonthlyReport } from './types'

export const reportsApi = {
  monthly: (year: number, month: number) => api.get<MonthlyReport>('/reports/monthly', { year, month }),
  annual: (year: number) => api.get<AnnualReport>('/reports/annual', { year }),
  arrears: () => api.get<ArrearsReport>('/reports/arrears'),
  loanArrears: (months: number, asOf: string) => api.get<LoanArrearsReport>('/reports/loan-arrears', { months, as_of: asOf }),
  loanLedger: () => api.get<LoanLedgerReport>('/reports/loan-ledger'),
  appUsage: () => api.get<AppUsageReport>('/reports/app-usage')
}
