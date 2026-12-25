import { formatRupees } from '@/lib/format/currency'
import { formatDate, todayIso } from '@/lib/format/dates'
import type { Lang, TranslationKey } from '@/lib/i18n'
import { memberLabel } from '@/lib/members'
import type { ReportSection } from './print'
import type { LoanArrearsReport, LoanArrearsRow } from './types'

type T = (k: TranslationKey, vars?: Record<string, string | number>) => string

export const MONTH_CHOICES = [1, 2, 3, 4, 5, 6, 12]
export const DAYS_AHEAD = 62 // the server's limit (lib/loanArrears.js)

export const arrearsOf = (l: Pick<LoanArrearsRow, 'interest_owed' | 'fines_owed'>): number => l.interest_owed + l.fines_owed

export const lastAsOf = (today = todayIso()): string => new Date(Date.parse(today) + DAYS_AHEAD * 86_400_000).toISOString().slice(0, 10)
export const validAsOf = (date: string): boolean => date >= todayIso() && date <= lastAsOf()

const person = (g: LoanArrearsRow['guarantors'][number], unnamed: string) => `${memberLabel(g, unnamed)}${g.society_id ? ` (${g.society_id})` : ''}`

/** The A4 list for the meeting. Phone numbers and guarantors only when asked:
 *  a printed page is passed around. */
export function arrearsSection(r: LoanArrearsReport, opts: { phone: boolean; guarantors: boolean }, t: T, lang: Lang): ReportSection {
  const sum = (pick: (l: LoanArrearsRow) => number) => formatRupees(r.loans.reduce((s, l) => s + pick(l), 0))
  return {
    title: `${t('larr.summary', { count: r.loans.length, total: r.open_loans })} · ${t('larr.rupees')}`,
    flow: true,
    nowrap: [0, 2, 3, 4, 5, 6, 7, 8],
    headers: [t('larr.no'), t('reports.member'), t('larr.months'), t('larr.since'), t('larr.lastPaid'), t('larr.interest'), t('reports.fines'), t('larr.arrears'), t('larr.balance')],
    align: ['left', 'left', 'right', 'left', 'left', 'right', 'right', 'right', 'right'],
    rows: r.loans.map((l, i) => [
      i + 1,
      [
        `${memberLabel({ full_name: l.member_name }, t('members.unnamed'))}${l.society_id ? ` (${l.society_id})` : ''}`,
        l.ledger_page ? t('larr.page', { page: l.ledger_page }) : '',
        l.oldest_part != null ? t('larr.partPrint', { date: formatDate(l.unpaid_since, lang), amount: formatRupees(l.oldest_part) }) : '',
        opts.phone ? (l.phone ?? '') : '',
        opts.guarantors && l.guarantors.length ? t('larr.guarantors', { names: l.guarantors.map((g) => person(g, t('members.unnamed'))).join(', ') }) : ''
      ]
        .filter(Boolean)
        .join('\n'),
      l.months_unpaid,
      formatDate(l.unpaid_since, lang),
      l.last_payment_date ? formatDate(l.last_payment_date, lang) : '—',
      formatRupees(l.interest_owed),
      formatRupees(l.fines_owed),
      formatRupees(arrearsOf(l)),
      formatRupees(l.principal_owed)
    ]),
    footer: r.loans.length ? ['', t('common.total'), '', '', '', sum((l) => l.interest_owed), sum((l) => l.fines_owed), sum(arrearsOf), sum((l) => l.principal_owed)] : undefined,
    note: [t('larr.rule'), r.loans.some((l) => !l.last_payment_date) ? t('larr.noPayment') : '', r.defaulted_loans > 0 ? t('larr.defaulted', { n: r.defaulted_loans }) : ''].filter(Boolean).join(' ')
  }
}

/** For a spreadsheet: one row per loan, money as plain numbers. */
export function arrearsCsvRows(r: LoanArrearsReport, unnamed: string): (string | number)[][] {
  const rs = (cents: number) => (cents / 100).toFixed(2)
  return r.loans.map((l) => [
    l.society_id ?? '', l.member_name ?? '', l.phone ?? '', l.ledger_page ?? '', l.months_unpaid, l.unpaid_since, l.oldest_part == null ? '' : rs(l.oldest_part), l.last_payment_date ?? '',
    rs(l.interest_owed), rs(l.fines_owed), rs(arrearsOf(l)), rs(l.principal_owed), l.guarantors.map((g) => person(g, unnamed)).join('; ')
  ])
}
