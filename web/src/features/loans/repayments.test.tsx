import { describe, expect, it, vi } from 'vitest'
import type * as Router from '@tanstack/react-router'
import userEvent from '@testing-library/user-event'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { renderWithApp } from '@/test/render'
import { TooltipProvider } from '@/components/ui/tooltip'
import { api, http, HttpResponse, mockApi } from '@/test/msw'
import { compareSocietyIds } from '@/lib/members'
import { RepayLoanDialog } from './components/RepayLoanDialog'
import { LoanPage } from './LoanPage'
import { loanCheckRows, loanCheckTotals, staleEntrySince, type Loan, type LoanDetail } from './types'

// Paper bills entered late, with their real dates (server lib/loanAccrual.js)

vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof Router>()),
  Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
  useNavigate: () => () => {}
}))

const rs = (n: number) => Math.round(n * 100)
const LOAN: Loan = {
  id: 7, member_id: 3, principal_amount: rs(100000), principal_owed: rs(100000), interest_owed: rs(6000), fines_owed: rs(300),
  purpose: null, date_issued: '2024-07-02', status: 'Overdue', is_migrated: 1, last_accrual_date: '2026-11-19', disbursement_wallet_id: null,
  created_at: '2026-09-19', member_name: 'Test Borrower', member_society_id: '01',
  opening_principal: rs(100000), opening_interest: rs(2000), opening_fines: 0, opening_charge_date: '2026-09-19',
  payments_since_count: 1, payments_since_total: rs(2000), last_payment_date: '2026-10-17'
}
const DETAIL: LoanDetail = {
  ...LOAN,
  guarantors: [],
  payments: [
    { id: 41, loan_id: 7, date: '2026-10-17', amount: rs(2000), principal_paid: 0, interest_paid: rs(2000), fines_paid: 0, bill_no: '5601', in_opening: 0, wallet_id: 1, income_ledger_id: 90 },
    { id: 12, loan_id: 7, date: '2026-09-10', amount: rs(2000), principal_paid: 0, interest_paid: rs(2000), fines_paid: 0, bill_no: '5500', in_opening: 1, wallet_id: 1, income_ledger_id: 60 }
  ],
  adjustments: [
    { id: 3, date: '2026-11-10', interest_from: null, interest_to: null, fines_from: rs(100), fines_to: 0, reason: 'Book page 12', created_by_name: 'Office', created_at: '2026-12-08 10:00:00' }
  ]
}

const previews: string[] = []
const repaid: unknown[] = []
const undone: string[] = []
const corrected: unknown[] = []
const uncorrected: string[] = []
mockApi(
  http.get(api('/wallets'), () => HttpResponse.json([{ id: 1, name: 'CASH', wallet_type: 'Cash', balance: 0, is_active: 1 }])),
  http.get(api('/settings'), () => HttpResponse.json({ society_name: 'Test' })),
  http.get(api('/loans/7'), () => HttpResponse.json(DETAIL)),
  http.get(api('/loans/7/preview'), ({ request }) => {
    const url = new URL(request.url)
    const date = url.searchParams.get('date') ?? ''
    previews.push(`${date}:${url.searchParams.get('amount')}`)
    if (date < '2026-09-19') return HttpResponse.json({ error: "Payments dated before 2026-09-19 are already part of this loan's starting figures" }, { status: 400 })
    const amount = Number(url.searchParams.get('amount'))
    const part = url.searchParams.get('principal_part')
    const finePart = Number(url.searchParams.get('fine_part') ?? 0)
    // October: one month's interest owed, no fine yet
    if (part != null) {
      const interest = amount - Number(part) - finePart
      return HttpResponse.json({
        date,
        before: { principal_owed: rs(100000), interest_owed: rs(2000), fines_owed: 0 },
        allocation: { fines_paid: 0, interest_paid: Math.min(interest, rs(2000)), principal_paid: Number(part) },
        by_hand: true,
        later_payments: 0,
        error: interest > rs(2000) ? 'The interest part (Rs. 4,000.00) is more than the interest owed on 2026-10-17 (Rs. 2,000.00). Put more in capital.' : null
      })
    }
    return HttpResponse.json({
      date,
      before: { principal_owed: rs(100000), interest_owed: rs(2000), fines_owed: 0 },
      allocation: { fines_paid: 0, interest_paid: Math.min(amount, rs(2000)), principal_paid: 0 },
      later_payments: 1,
      error: null
    })
  }),
  http.post(api('/loans/7/repay'), async ({ request }) => {
    repaid.push(await request.json())
    return HttpResponse.json({ success: true, id: 50, allocation: { fines_paid: 0, interest_paid: 0, principal_paid: rs(10000) }, status: 'Active' })
  }),
  http.post(api('/loans/7/adjustments'), async ({ request }) => {
    corrected.push(await request.json())
    return HttpResponse.json({ success: true, id: 4, status: 'Overdue', principal_owed: rs(100000), interest_owed: rs(1500), fines_owed: 0, later_payments: 1 })
  }),
  http.delete(api('/loans/7/adjustments/:aid'), ({ params }) => {
    uncorrected.push(String(params.aid))
    return HttpResponse.json({ success: true, status: 'Overdue' })
  }),
  http.delete(api('/loans/7/payments/:pid'), ({ params }) => {
    undone.push(String(params.pid))
    return HttpResponse.json({ success: true, status: 'Overdue' })
  })
)

describe('recording a paper bill with its real date', () => {
  it('shows the balance and split on the chosen date, from the server', async () => {
    renderWithApp(<RepayLoanDialog loan={LOAN} onOpenChange={() => {}} />)
    fireEvent.change(screen.getByLabelText(/^date/i), { target: { value: '2026-10-17' } })
    await userEvent.type(screen.getByLabelText(/repayment amount/i), '2000')

    const balance = screen.getByTestId('repay-balance')
    await waitFor(() => expect(balance).toHaveTextContent(/balance on 17 oct 2026/i))
    // Today's figures (Rs. 300 fine) are replaced by the day's: no fine owed then
    await waitFor(() => expect(within(balance).getByText(/outstanding fine/i).nextSibling).toHaveTextContent('Rs. 0.00'))
    await waitFor(() => expect(screen.getByText(/payments dated after this one \(1\)/i)).toBeInTheDocument())
    await waitFor(() => expect(previews).toContain(`2026-10-17:${rs(2000)}`))
  })

  it('explains a date before the starting figures', async () => {
    renderWithApp(<RepayLoanDialog loan={LOAN} onOpenChange={() => {}} />)
    fireEvent.change(screen.getByLabelText(/^date/i), { target: { value: '2026-09-01' } })
    expect(await screen.findByText(/already part of this loan's starting figures/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /record repayment/i })).toBeDisabled()
  })
})

describe('splitting a repayment by hand', () => {
  it('takes all three parts as typed, makes the amount their total, and sends them', async () => {
    renderWithApp(<RepayLoanDialog loan={LOAN} onOpenChange={() => {}} />)
    fireEvent.change(screen.getByLabelText(/^date/i), { target: { value: '2026-10-17' } })
    await userEvent.type(screen.getByLabelText(/repayment amount/i), '2000')
    const split = await screen.findByTestId('repay-split')
    await userEvent.click(within(split).getByLabelText(/split by hand/i))

    // The boxes start from the automatic split; the amount becomes read-only
    const fine = within(split).getByLabelText(/to fine/i)
    const interest = within(split).getByLabelText(/to interest/i)
    const principal = within(split).getByLabelText(/to principal/i)
    await waitFor(() => expect(interest).toHaveValue('2,000.00'))
    expect(screen.getByLabelText(/repayment amount/i)).toHaveAttribute('readonly')

    // More interest than was owed: the server says why
    await userEvent.clear(interest)
    await userEvent.type(interest, '4000')
    expect(await within(split).findByText(/put more in capital/i)).toBeInTheDocument()
    expect(screen.getByLabelText(/repayment amount/i)).toHaveValue('4,000.00')

    // As on the paper bill: interest 2,000, principal 3,000, no fine
    await userEvent.clear(interest)
    await userEvent.type(interest, '2000')
    await userEvent.type(principal, '3000')
    await userEvent.type(fine, '0')
    await waitFor(() => expect(within(split).queryByText(/put more in capital/i)).not.toBeInTheDocument())
    expect(screen.getByLabelText(/repayment amount/i)).toHaveValue('5,000.00')

    await userEvent.selectOptions(screen.getByLabelText(/deposit to wallet/i), '1')
    await userEvent.click(screen.getByRole('button', { name: /record repayment/i }))
    await waitFor(() => expect(repaid).toHaveLength(1))
    expect(repaid[0]).toMatchObject({ amount: rs(5000), principal_part: rs(3000), fine_part: 0, date: '2026-10-17' })
  })
})

describe('the loan page', () => {
  it('shows the starting figures and undoes only payments entered since', async () => {
    renderWithApp(<TooltipProvider><LoanPage loanId={7} /></TooltipProvider>)
    expect(await screen.findByTestId('starting-figures')).toHaveTextContent(/starting figures on 19 sept? 2026: principal rs\. 100,000\.00, interest rs\. 2,000\.00, fine rs\. 0\.00/i)

    const undoButtons = screen.getAllByRole('button', { name: /^undo payment/i })
    expect(undoButtons).toHaveLength(1)
    await userEvent.click(undoButtons[0])
    const dialog = await screen.findByRole('alertdialog')
    expect(dialog).toHaveTextContent(/rs\. 2,000\.00 dated 17 oct 2026/i)
    await userEvent.click(within(dialog).getByRole('button', { name: /undo payment/i }))
    await waitFor(() => expect(undone).toEqual(['41']))
  })
})

describe('correcting interest and fine to the paper book', () => {
  it('opens from the pencil on the interest card, starts from the system figure, and saves only what changed', async () => {
    renderWithApp(<TooltipProvider><LoanPage loanId={7} /></TooltipProvider>)
    await userEvent.click(await screen.findByRole('button', { name: /^correct: outstanding interest/i }))
    const dialog = await screen.findByRole('dialog')
    const interest = within(dialog).getByLabelText(/outstanding interest/i)
    await waitFor(() => expect(interest).toHaveValue('2,000.00'))
    expect(within(dialog).getByLabelText(/outstanding fine/i)).toHaveValue('0.00')

    const save = within(dialog).getByRole('button', { name: /save correction/i })
    expect(save).toBeDisabled()
    await userEvent.clear(interest)
    await userEvent.type(interest, '1500')
    expect(save).toBeDisabled() // a reason is required
    await userEvent.type(within(dialog).getByLabelText(/reason/i), 'Book page 14')
    await userEvent.click(save)
    await waitFor(() => expect(corrected).toHaveLength(1))
    expect(corrected[0]).toEqual({ date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), interest_owed: rs(1500), reason: 'Book page 14' })
  })

  it('lists corrections with who entered them, and undoes one', async () => {
    renderWithApp(<TooltipProvider><LoanPage loanId={7} /></TooltipProvider>)
    const list = await screen.findByTestId('corrections')
    expect(list).toHaveTextContent(/balance corrections \(1\)/i)
    expect(list).toHaveTextContent(/book page 12/i)
    expect(list).toHaveTextContent(/office/i)
    await userEvent.click(within(list).getByRole('button', { name: /^undo correction/i }))
    const confirm = await screen.findByRole('alertdialog')
    await userEvent.click(within(confirm).getByRole('button', { name: /undo correction/i }))
    await waitFor(() => expect(uncorrected).toEqual(['3']))
  })

  it('opens from the repayment dialog on the date being entered', async () => {
    renderWithApp(<TooltipProvider><RepayLoanDialog loan={LOAN} onOpenChange={() => {}} /></TooltipProvider>)
    fireEvent.change(screen.getByLabelText(/^date/i), { target: { value: '2026-10-17' } })
    await waitFor(() => expect(screen.getByTestId('repay-balance')).toHaveTextContent(/balance on 17 oct 2026/i))
    await userEvent.click(within(screen.getByTestId('repay-balance')).getByRole('button', { name: /^correct: outstanding fine/i }))
    expect(await screen.findByLabelText(/as on date/i)).toHaveValue('2026-10-17')
  })
})

describe('loan helpers', () => {
  it('warns when no payment has been entered for over 35 days while loans are open', () => {
    expect(staleEntrySince([LOAN], '2026-12-07')).toBe('2026-10-17')
    expect(staleEntrySince([LOAN], '2026-11-21')).toBeNull()
    expect(staleEntrySince([{ ...LOAN, status: 'Paid' }], '2026-12-07')).toBeNull()
    expect(staleEntrySince([{ ...LOAN, last_payment_date: null }], '2026-12-07')).toBeNull()
  })

  it('lists loans for the treasurer in society ID order, in rupees', () => {
    const rows = loanCheckRows([{ ...LOAN, id: 9, member_society_id: '10' }, { ...LOAN, id: 8, member_society_id: '2' }, LOAN], compareSocietyIds)
    expect(rows.map((r) => r[0])).toEqual(['01', '2', '10'])
    expect(rows[0]).toEqual(['01', 'Test Borrower', '2024-07-02', '100000.00', '2026-09-19', '100000.00', '2000.00', '0.00', 1, '2000.00', '2026-10-17', 0, 0, '0.00', '0.00', '100000.00', '6000.00', '300.00', '106300.00', 'Overdue', ''])
  })

  it('adds up the loans not paid off, and the whole list when some are', () => {
    const label = (k: string, n: number) => `${k} ${n}`
    const paid = { ...LOAN, id: 9, status: 'Paid' as const, principal_owed: 0, interest_owed: 0, fines_owed: 0 }
    const [open, all] = loanCheckTotals([LOAN, { ...LOAN, id: 8 }, paid], label)
    expect(open).toEqual(['', 'open 2', '', '200000.00', '', '', '', '', '', '4000.00', '', '', '', '0.00', '0.00', '200000.00', '12000.00', '600.00', '212600.00', '', ''])
    expect([all![1], all![3], all![18]]).toEqual(['all 3', '300000.00', '212600.00'])
    expect(open).toHaveLength(loanCheckRows([LOAN], compareSocietyIds)[0]!.length)
    expect(loanCheckTotals([LOAN], label)).toHaveLength(1)
  })
})
