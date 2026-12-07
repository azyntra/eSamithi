import { api } from '@/lib/api/client'
import type { IssueLoanPayload, Loan, LoanDetail, LoanPayment, MigrateLoanPayload, RepayPayload, RepayPreview, RepayResult } from './types'

export const loansApi = {
  // Listing accrues interest and fines server-side, so it is never refetched
  // on window focus (see queries.ts).
  list: () => api.get<Loan[]>('/loans'),
  get: (id: number) => api.get<LoanDetail>(`/loans/${id}`),
  payments: (id: number) => api.get<LoanPayment[]>(`/loans/${id}/payments`),
  issue: (p: IssueLoanPayload) => api.post<{ success: boolean; id: number }>('/loans', p),
  migrate: (p: MigrateLoanPayload) => api.post<{ success: boolean; id: number }>('/loans/migrate', p),
  repay: (id: number, p: RepayPayload) => api.post<RepayResult>(`/loans/${id}/repay`, p),
  preview: (id: number, date: string, amount: number) => api.get<RepayPreview>(`/loans/${id}/preview?date=${encodeURIComponent(date)}&amount=${Math.max(0, Math.round(amount))}`),
  undoPayment: (id: number, paymentId: number) => api.delete<{ success: boolean; status: string }>(`/loans/${id}/payments/${paymentId}`),
  remove: (id: number) => api.delete<{ success: boolean }>(`/loans/${id}`)
}
