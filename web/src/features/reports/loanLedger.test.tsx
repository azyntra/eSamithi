import { describe, expect, it } from 'vitest'
import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { PrintLedgerDialog } from '@/features/loans/components/PrintLedgerDialog'
import { translate } from '@/lib/i18n'
import { api, http, HttpResponse, mockApi } from '@/test/msw'
import { renderWithApp } from '@/test/render'
import { ledgerFull, ledgerSummary } from './loanLedger'
import type { LoanLedgerLoan, LoanLedgerReport } from './types'

const loan = (o: Partial<LoanLedgerLoan>): LoanLedgerLoan => ({
  id: 1, society_id: '10', member_name: 'Ten', ledger_page: '42', date_issued: '2024-01-10', status: 'Active',
  principal_amount: 10000000, principal_owed: 10000000, interest_owed: 100000, fines_owed: 0, last_payment_date: '2026-11-20',
  opening: { date: '2026-10-10', principal: 10000000, interest: 0, fines: 0 },
  entries: [
    { kind: 'charge', date: '2026-11-10', interest: 200000, fines: 0, balance: { principal: 10000000, interest: 200000, fines: 0 } },
    { kind: 'payment', date: '2026-11-20', amount: 100000, bill_no: '5601', balance: { principal: 10000000, interest: 100000, fines: 0 } }
  ],
  ...o
})
const REPORT: LoanLedgerReport = { as_of: '2026-12-01', loans: [loan({}), loan({ id: 2, society_id: '2', member_name: 'Two', status: 'Defaulted', last_payment_date: null, entries: [] })] }
const en = (k: Parameters<typeof translate>[1], v?: Record<string, string | number>) => translate('en', k, v)

mockApi(http.get(api('/reports/loan-ledger'), () => HttpResponse.json(REPORT)), http.get(api('/settings'), () => HttpResponse.json({ society_name: 'Test Society' })))

describe('loan ledger print', () => {
  it('lists loans in membership number order with totals', () => {
    const [s] = ledgerSummary(REPORT, en, 'en')
    expect(s.rows.map((r) => r[1])).toEqual(['Two · Defaulted', 'Ten'])
    expect(s.footer?.slice(6)).toEqual(['200,000.00', '2,000.00', '0.00', '202,000.00'])
    for (const r of [...s.rows, s.footer!]) expect(r).toHaveLength(s.headers.length)
  })

  it('shows every entry with the balance after it', () => {
    const ten = ledgerFull(REPORT, en, 'en')[1]
    expect(ten.rows[1]).toEqual(['10 Nov 2026', 'Interest 2,000.00, fine 0.00', '', '2,000.00', '', '100,000.00', '2,000.00', '0.00', '102,000.00'])
    expect(ten.rows[2]).toEqual(['20 Nov 2026', 'Payment', '5601', '', '1,000.00', '100,000.00', '1,000.00', '0.00', '101,000.00'])
    expect(ten.footer?.slice(5)).toEqual(ten.rows[2].slice(5))
    expect(ten.widths?.reduce((a, b) => a + b)).toBe(100)
  })

  it('opens the print preview for the chosen form', async () => {
    renderWithApp(<PrintLedgerDialog open onOpenChange={() => {}} />)
    await userEvent.click(screen.getByRole('radio', { name: /every entry/i }))
    await userEvent.click(screen.getByRole('button', { name: /preview/i }))
    const frame = await screen.findByTitle('Loan ledger')
    expect(frame.getAttribute('srcdoc')).toContain('5601')
  })
})
