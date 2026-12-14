import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { qk } from '@/lib/api/queryKeys'
import { loansApi } from './api'
import type { AdjustPayload, IssueLoanPayload, MigrateLoanPayload, RepayPayload, TopupPayload } from './types'

// GET /loans runs the accrual engine and writes, so it must not be refetched
// on every window focus (requirements §6.8).
export function useLoans() {
  return useQuery({ queryKey: qk.loans, queryFn: loansApi.list, staleTime: 60_000, refetchOnWindowFocus: false })
}
export function useLoan(id: number, enabled = true) {
  return useQuery({ queryKey: qk.loan(id), queryFn: () => loansApi.get(id), enabled: enabled && Number.isFinite(id) && id > 0, staleTime: 30_000, refetchOnWindowFocus: false })
}

// Loans move wallet money and generate ledger rows
function useInvalidateLoans() {
  const qc = useQueryClient()
  return (id?: number) =>
    Promise.all([
      qc.invalidateQueries({ queryKey: qk.loans }),
      qc.invalidateQueries({ queryKey: qk.dashboard }),
      qc.invalidateQueries({ queryKey: qk.wallets }),
      qc.invalidateQueries({ queryKey: qk.income() }),
      qc.invalidateQueries({ queryKey: ['member-statement'] }),
      ...(id ? [qc.invalidateQueries({ queryKey: qk.loan(id) }), qc.invalidateQueries({ queryKey: ['loan-preview', id] }), qc.invalidateQueries({ queryKey: ['topup-preview', id] })] : [])
    ])
}

export function useIssueLoan() {
  const invalidate = useInvalidateLoans()
  return useMutation({ mutationFn: (p: IssueLoanPayload) => loansApi.issue(p), onSuccess: () => invalidate() })
}
export function useMigrateLoan() {
  const invalidate = useInvalidateLoans()
  return useMutation({ mutationFn: (p: MigrateLoanPayload) => loansApi.migrate(p), onSuccess: () => invalidate() })
}
export function useRepayLoan(id: number) {
  const invalidate = useInvalidateLoans()
  return useMutation({ mutationFn: (p: RepayPayload) => loansApi.repay(id, p), onSuccess: () => invalidate(id) })
}
// The balance on the chosen date and the split, from the server's own engine
// (a backdated payment is split on that day's balance, not today's)
export function useRepayPreview(id: number, date: string, amount: number, enabled: boolean, principalPart: number | null = null, finePart: number | null = null) {
  return useQuery({
    queryKey: ['loan-preview', id, date, amount, principalPart, finePart],
    queryFn: () => loansApi.preview(id, date, amount, principalPart, finePart),
    enabled: enabled && id > 0 && /^\d{4}-\d{2}-\d{2}$/.test(date),
    staleTime: 10_000,
    placeholderData: keepPreviousData,
    retry: false
  })
}
export function useUndoPayment(id: number) {
  const invalidate = useInvalidateLoans()
  return useMutation({ mutationFn: (paymentId: number) => loansApi.undoPayment(id, paymentId), onSuccess: () => invalidate(id) })
}
// Balance corrections: the interest and/or fine set to the paper book's figure
export function useAdjustLoan(id: number) {
  const invalidate = useInvalidateLoans()
  return useMutation({ mutationFn: (p: AdjustPayload) => loansApi.adjust(id, p), onSuccess: () => invalidate(id) })
}
export function useUndoAdjustment(id: number) {
  const invalidate = useInvalidateLoans()
  return useMutation({ mutationFn: (adjustmentId: number) => loansApi.undoAdjustment(id, adjustmentId), onSuccess: () => invalidate(id) })
}
// Top-ups: more money on the same loan
export function useTopupPreview(id: number, date: string, amount: number, walletId: number | null, enabled: boolean) {
  return useQuery({
    queryKey: ['topup-preview', id, date, amount, walletId],
    queryFn: () => loansApi.topupPreview(id, date, amount, walletId),
    enabled: enabled && id > 0 && /^\d{4}-\d{2}-\d{2}$/.test(date),
    staleTime: 10_000,
    placeholderData: keepPreviousData,
    retry: false
  })
}
export function useTopupLoan(id: number) {
  const invalidate = useInvalidateLoans()
  return useMutation({ mutationFn: (p: TopupPayload) => loansApi.topup(id, p), onSuccess: () => invalidate(id) })
}
export function useUndoTopup(id: number) {
  const invalidate = useInvalidateLoans()
  return useMutation({ mutationFn: (topupId: number) => loansApi.undoTopup(id, topupId), onSuccess: () => invalidate(id) })
}
// The paper book page; no figure moves, so only the loan itself is refetched
export function useSetLedgerPage(id: number) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (page: string) => loansApi.setLedgerPage(id, page),
    onSuccess: () => Promise.all([qc.invalidateQueries({ queryKey: qk.loans }), qc.invalidateQueries({ queryKey: qk.loan(id) })])
  })
}
export function useDeleteLoan() {
  const qc = useQueryClient()
  const invalidate = useInvalidateLoans()
  return useMutation({
    mutationFn: (id: number) => loansApi.remove(id),
    onSuccess: async (_r, id) => {
      qc.removeQueries({ queryKey: qk.loan(id) })
      await invalidate()
    }
  })
}
