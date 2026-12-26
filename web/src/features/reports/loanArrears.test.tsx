import { beforeEach, describe, expect, it, vi } from 'vitest'
import type * as Router from '@tanstack/react-router'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderWithApp } from '@/test/render'
import { api, http, HttpResponse, mockApi } from '@/test/msw'
import { todayIso } from '@/lib/format/dates'
import { translate } from '@/lib/i18n'
import { LoanArrearsTab } from './LoanArrearsTab'
import { arrearsCsvRows, arrearsSection, lastAsOf } from './loanArrears'
import type { LoanArrearsReport } from './types'

vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof Router>()),
  Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>
}))

const REPORT: LoanArrearsReport = {
  months: 3, as_of: todayIso(), open_loans: 151, defaulted_loans: 0, last_payment_entered: '2026-12-25',
  loans: [
    { id: 7, member_id: 3, member_name: 'Test Borrower', society_id: '01', phone: '0700000001', ledger_page: '42', last_payment_date: '2026-08-02', months_unpaid: 5, unpaid_since: '2026-08-10', oldest_part: null, principal_owed: 10000000, interest_owed: 1000000, fines_owed: 100000, guarantors: [{ full_name: 'Test Guarantor', society_id: '02', phone: null }] },
    { id: 8, member_id: 4, member_name: null, society_id: '03', phone: null, ledger_page: null, last_payment_date: null, months_unpaid: 4, unpaid_since: '2026-09-10', oldest_part: 4000, principal_owed: 5000000, interest_owed: 400000, fines_owed: 30000, guarantors: [] }
  ]
}
const asked: string[] = []
mockApi(http.get(api('/reports/loan-arrears'), ({ request }) => {
  asked.push(new URL(request.url).search)
  return HttpResponse.json(REPORT)
}))
const en = (k: Parameters<typeof translate>[1], v?: Record<string, string | number>) => translate('en', k, v)

describe('loan arrears list', () => {
  beforeEach(() => { asked.length = 0 })

  it('totals the arrears and prints phones and guarantors only when asked', () => {
    const plain = arrearsSection(REPORT, { phone: false, guarantors: false }, en, 'en')
    expect(plain.rows[0].slice(0, 4)).toEqual([1, '42', 'Test Borrower (01)', 5])
    expect(plain.footer?.slice(6)).toEqual(['14,000.00', '1,300.00', '15,300.00', '150,000.00'])
    expect(plain.rows[1][1]).toBe('—')
    expect(plain.rows[1][2]).toContain('Rs. 40.00 left of the month of 10 Sep 2026')
    expect(plain.note).toContain('no payment is recorded')
    expect(plain.rows[0]).toHaveLength(plain.headers.length)
    expect(plain.footer).toHaveLength(plain.headers.length)
    const full = arrearsSection(REPORT, { phone: true, guarantors: true }, en, 'en')
    expect(full.rows[0][2]).toBe('Test Borrower (01)\n0700000001\nGuarantors: Test Guarantor (02)')
  })

  it('exports plain numbers', () => {
    expect(arrearsCsvRows(REPORT, 'x')[0].slice(8, 12)).toEqual(['10000.00', '1000.00', '11000.00', '100000.00'])
  })

  it('asks for the chosen months and meeting date, and prints that list', async () => {
    const onPreview = vi.fn()
    renderWithApp(<LoanArrearsTab society={{ societyName: 'Test Society', address: null, phone: null }} onPreview={onPreview} />)
    await screen.findByText('Test Borrower')
    expect(asked[0]).toBe(`?months=3&as_of=${todayIso()}`)
    await userEvent.selectOptions(screen.getByRole('combobox'), '6')
    fireEvent.change(document.querySelector('input[type=date]')!, { target: { value: lastAsOf() } })
    await waitFor(() => expect(asked.at(-1)).toBe(`?months=6&as_of=${lastAsOf()}`))
    await screen.findByText('Test Borrower')
    await userEvent.click(screen.getByRole('button', { name: /print report/i }))
    expect(onPreview.mock.calls[0][0].html).toContain('Test Society')
    expect(onPreview.mock.calls[0][0].html).toContain('Test Borrower (01)')
    expect(onPreview.mock.calls[0][0].html).not.toContain('0700000001')
    // A past date is refused before asking the server
    const n = asked.length
    fireEvent.change(document.querySelector('input[type=date]')!, { target: { value: '2020-01-01' } })
    expect(await screen.findByText(/choose a date from today/i)).toBeInTheDocument()
    expect(asked).toHaveLength(n)
  })
})
