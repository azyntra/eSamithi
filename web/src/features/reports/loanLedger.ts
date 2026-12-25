import { formatRupees } from '@/lib/format/currency'
import { formatDate } from '@/lib/format/dates'
import type { Lang, TranslationKey } from '@/lib/i18n'
import { compareSocietyIds, memberLabel } from '@/lib/members'
import type { ReportSection } from './print'
import type { LoanLedgerLoan, LoanLedgerReport } from './types'

type T = (k: TranslationKey, vars?: Record<string, string | number>) => string

const owed = (l: LoanLedgerLoan) => l.principal_owed + l.interest_owed + l.fines_owed
const inOrder = (r: LoanLedgerReport) => [...r.loans].sort((a, b) => compareSocietyIds(a.society_id, b.society_id) || a.id - b.id)
const nameOf = (l: LoanLedgerLoan, t: T) => `${memberLabel({ full_name: l.member_name }, t('members.unnamed'))}${l.status === 'Defaulted' ? ` · ${t('lled.defaulted')}` : ''}`

/** One line for each loan, in membership number order. */
export function ledgerSummary(r: LoanLedgerReport, t: T, lang: Lang): ReportSection[] {
  const loans = inOrder(r)
  const sum = (pick: (l: LoanLedgerLoan) => number) => formatRupees(loans.reduce((s, l) => s + pick(l), 0))
  return [
    {
      title: `${t('lled.count', { count: loans.length })} · ${t('larr.rupees')}`,
      flow: true,
      headers: [t('reports.societyId'), t('reports.member'), t('lpg.label'), t('reports.issued'), t('lled.amount'), t('larr.lastPaid'), t('lled.capital'), t('reports.interest'), t('reports.fines'), t('reports.totalOwed')],
      align: ['left', 'left', 'left', 'left', 'right', 'left', 'right', 'right', 'right', 'right'],
      nowrap: [3, 4, 5, 6, 7, 8, 9],
      rows: loans.map((l) => [
        l.society_id ?? '',
        nameOf(l, t),
        l.ledger_page ?? '',
        formatDate(l.date_issued, lang),
        formatRupees(l.principal_amount),
        l.last_payment_date ? formatDate(l.last_payment_date, lang) : '—',
        formatRupees(l.principal_owed),
        formatRupees(l.interest_owed),
        formatRupees(l.fines_owed),
        formatRupees(owed(l))
      ]),
      footer: ['', t('common.total'), '', '', sum((l) => l.principal_amount), '', sum((l) => l.principal_owed), sum((l) => l.interest_owed), sum((l) => l.fines_owed), sum(owed)],
      note: loans.some((l) => !l.last_payment_date) ? t('larr.noPayment') : undefined
    }
  ]
}

/** A table for each loan, like its page in the paper book. */
export function ledgerFull(r: LoanLedgerReport, t: T, lang: Lang): ReportSection[] {
  return inOrder(r).map((l, i, all) => {
    const balance = (b: { principal: number; interest: number; fines: number }) => [b.principal, b.interest, b.fines, b.principal + b.interest + b.fines].map(formatRupees)
    const rows = l.entries.map((e) => {
      const added = e.kind === 'charge' ? (e.interest ?? 0) + (e.fines ?? 0) : e.kind === 'topup' ? (e.amount ?? 0) : 0
      const text = e.kind === 'charge' ? t('lled.charge', { interest: formatRupees(e.interest), fines: formatRupees(e.fines) }) : t(`lled.${e.kind}`)
      return [formatDate(e.date, lang), text, e.bill_no ?? '', added ? formatRupees(added) : '', e.kind === 'payment' ? formatRupees(e.amount) : '', ...balance(e.balance)]
    })
    return {
      title: [l.society_id, nameOf(l, t), l.ledger_page && t('larr.page', { page: l.ledger_page }), `${t('lled.amount')} ${formatRupees(l.principal_amount)}`, `${t('reports.issued')} ${formatDate(l.date_issued, lang)}`].filter(Boolean).join(' · '),
      // Keep a loan on one page unless it is too long for that
      flow: rows.length > 14,
      headers: [t('lled.date'), t('lled.entry'), t('lled.bill'), t('lled.added'), t('lled.paid'), t('lled.capital'), t('reports.interest'), t('reports.fines'), t('reports.totalOwed')],
      align: ['left', 'left', 'left', 'right', 'right', 'right', 'right', 'right', 'right'],
      widths: [10, 24, 9, 9, 9, 11, 9, 8, 11],
      nowrap: [0, 3, 4, 5, 6, 7, 8],
      rows: [[formatDate(l.opening.date, lang), t('lled.opening'), '', '', '', ...balance(l.opening)], ...rows],
      footer: ['', t('common.total'), '', '', '', ...balance({ principal: l.principal_owed, interest: l.interest_owed, fines: l.fines_owed })],
      note: i === all.length - 1 ? `${t('larr.rupees')}. ${t('lled.fullNote')}` : undefined
    }
  })
}
