import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from './client'
import type { LoanDetail } from './hooks'

// Read-only officer views (docs/OFFICER-ROLES-REQUIREMENTS.md §6.3, §6.7,
// §6.11, release O2). The server decides what each officer may see; fields it
// leaves out are simply absent, and `can` says which groups to expect.

const BASE = '/me/officer'
const STALE_MS = 30_000

export interface OfficerMemberRow {
  id: number
  society_id: string
  full_name: string
  phone?: string | null
  owed?: number
  overdue?: boolean
  /** null while the society is still entering its history */
  fee_paid?: boolean | null
}

export interface OfficerMembersPage {
  can: { contact: boolean; money: boolean }
  members: OfficerMemberRow[]
  next_offset: number | null
}

export type MemberFilter = 'all' | 'arrears'

export function useOfficerMembers(q: string, filter: MemberFilter) {
  return useInfiniteQuery({
    queryKey: ['officer', 'members', q, filter],
    queryFn: async ({ pageParam }) => {
      const params: Record<string, string | number> = { offset: pageParam, limit: 30 }
      if (q.trim()) params.q = q.trim()
      if (filter !== 'all') params.filter = filter
      return (await api.get<OfficerMembersPage>(`${BASE}/members`, { params })).data
    },
    initialPageParam: 0,
    getNextPageParam: (last) => last.next_offset ?? undefined,
    staleTime: STALE_MS
  })
}

export interface OfficerMemberLoan {
  id: number
  status: string
  date_issued: string
  principal_amount: number
  principal_owed: number
  interest_owed: number
  fines_owed: number
}

export interface OfficerMemberSheet {
  can: { contact: boolean; money: boolean; loans: boolean }
  id: number
  society_id: string
  full_name: string
  date_of_joining: string | null
  is_active: boolean
  phone?: string | null
  loans?: OfficerMemberLoan[]
  membership_fee_paid?: boolean | null
  last_payments?: Array<{ id: string; date: string; amount: number; type_name: string; type_code: string | null }>
}

export function useOfficerMember(id: number) {
  return useQuery({
    queryKey: ['officer', 'member', id],
    queryFn: async () => (await api.get<OfficerMemberSheet>(`${BASE}/members/${id}`)).data,
    enabled: Number.isFinite(id) && id > 0,
    staleTime: STALE_MS
  })
}

export type LoanList = 'active' | 'arrears' | 'closed'

export interface OfficerLoanRow {
  id: number
  status: string
  principal_amount: number
  principal_owed: number
  interest_owed: number
  fines_owed: number
  date_issued: string
  member_name: string
  society_id: string
  last_payment_date: string | null
}

export interface OfficerLoansPage {
  list: LoanList
  count: number
  total_owed: number
  loans: OfficerLoanRow[]
  next_offset: number | null
}

export function useOfficerLoans(list: LoanList) {
  return useInfiniteQuery({
    queryKey: ['officer', 'loans', list],
    queryFn: async ({ pageParam }) => (await api.get<OfficerLoansPage>(`${BASE}/loans`, { params: { list, offset: pageParam, limit: 50 } })).data,
    initialPageParam: 0,
    getNextPageParam: (last) => last.next_offset ?? undefined,
    staleTime: STALE_MS
  })
}

export type OfficerLoanDetail = LoanDetail & { member_name: string; society_id: string; member_id: number }

export function useOfficerLoan(id: number) {
  return useQuery({
    queryKey: ['officer', 'loan', id],
    queryFn: async () => (await api.get<OfficerLoanDetail>(`${BASE}/loans/${id}`)).data,
    enabled: Number.isFinite(id) && id > 0,
    staleTime: STALE_MS
  })
}

export interface MonthFigures { year: number; month: number; income: number; expenses: number; net: number }

export interface SocietyMoney {
  wallets: Array<{ id: number; name: string; wallet_type: string; balance: number }>
  cash_total: number
  this_month: MonthFigures
  months: MonthFigures[]
  fixed_deposits: { count: number; total: number; next_maturity: string | null }
  arrears: { overdue_loans: number; overdue_owed: number; members_without_fee: number | null; can_open: boolean }
}

export function useSocietyMoney() {
  return useQuery({
    queryKey: ['officer', 'money'],
    queryFn: async () => (await api.get<SocietyMoney>(`${BASE}/money`)).data,
    staleTime: STALE_MS
  })
}

export interface CategoryTotal { name: string; code: string | null; entry_count: number; total: number }
export interface ReportSummary {
  income: CategoryTotal[]
  expenses: CategoryTotal[]
  totals: { income: number; expenses: number; net: number }
}
export interface MonthlyReport extends ReportSummary { year: number; month: number; from: string; to: string }
export interface AnnualReport extends ReportSummary {
  year: number
  position: { members: number; walletBalance: number; fdPrincipal: number; fdCount: number; loansOutstanding: number; activeLoans: number }
}
export interface ArrearsReport {
  overdueLoans: Array<{ id: number; principal_owed: number; interest_owed: number; fines_owed: number; date_issued: string; member_name: string; society_id: string; phone?: string | null }>
  fdsMaturing: Array<{ id: number; fd_number: string; bank_name: string; principal: number; maturity_date: string }>
  membersWithoutFee: Array<{ id: number; society_id: string; full_name: string; phone?: string | null }> | null
}

export function useMonthlyReport(year: number, month: number) {
  return useQuery({
    queryKey: ['officer', 'report', 'monthly', year, month],
    queryFn: async () => (await api.get<MonthlyReport>(`${BASE}/reports/monthly`, { params: { year, month } })).data,
    staleTime: STALE_MS
  })
}

export function useAnnualReport(year: number) {
  return useQuery({
    queryKey: ['officer', 'report', 'annual', year],
    queryFn: async () => (await api.get<AnnualReport>(`${BASE}/reports/annual`, { params: { year } })).data,
    staleTime: STALE_MS
  })
}

export function useArrearsReport(enabled = true) {
  return useQuery({
    queryKey: ['officer', 'report', 'arrears'],
    queryFn: async () => (await api.get<ArrearsReport>(`${BASE}/reports/arrears`)).data,
    enabled,
    staleTime: STALE_MS
  })
}

export interface OfficerAction {
  id: number
  action: string
  role: string | null
  role_name: { en: string; si: string } | null
  amount: number | null
  detail: string | null
  by_office: boolean
  by_name: string | null
  at: string
}

export function useOfficerActivity() {
  return useQuery({
    queryKey: ['officer', 'activity'],
    queryFn: async () => (await api.get<{ actions: OfficerAction[] }>(`${BASE}/activity`)).data,
    staleTime: STALE_MS
  })
}

export interface SocietyOfficer { role: { code: string; name_en: string; name_si: string }; full_name: string }

export function useSocietyOfficers() {
  return useQuery({
    queryKey: ['me', 'society-officers'],
    queryFn: async () => (await api.get<{ enabled: boolean; officers: SocietyOfficer[] }>('/me/society-officers')).data,
    staleTime: 10 * 60 * 1000
  })
}

// Puruka moderation (puruka.moderate): posts members reported, and posts
// taken down. Reporters stay anonymous here; the office sees their names.
export type PurukaModList = 'reported' | 'removed'

export interface PurukaModPost {
  id: number
  title: string
  price: number | null
  status: string
  report_count: number
  reasons: string[]
  seller_name: string
  seller_society_id: string
  created_at: string
}

export function usePurukaModeration(list: PurukaModList) {
  return useQuery({
    queryKey: ['officer', 'puruka', list],
    queryFn: async () => (await api.get<{ posts: PurukaModPost[] }>(`${BASE}/puruka`, { params: { list } })).data,
    staleTime: STALE_MS
  })
}

export function usePurukaModerate() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, verb }: { id: number; verb: 'remove' | 'restore' }) =>
      (await api.post<{ success: boolean; status: string }>(`${BASE}/puruka/${id}/${verb}`)).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['officer', 'puruka'] })
      void qc.invalidateQueries({ queryKey: ['officer', 'activity'] })
      void qc.invalidateQueries({ queryKey: ['puruka'] })
    }
  })
}
