import { describe, expect, it, vi } from 'vitest'
import type * as Router from '@tanstack/react-router'
import userEvent from '@testing-library/user-event'
import { screen, waitFor, within } from '@testing-library/react'
import { renderWithApp } from '@/test/render'
import { TooltipProvider } from '@/components/ui/tooltip'
import { api, http, HttpResponse, mockApi } from '@/test/msw'
import { ExistingLoansPanel } from './components/ExistingLoansPanel'
import { LedgerPageDialog } from './components/LedgerPageDialog'
import { TopUpLoanDialog } from './components/TopUpLoanDialog'
import { LoanPage } from './LoanPage'
import { loanStatementHtml, loanTopupVoucherHtml } from './receipts'
import { loanHistory, type Loan, type LoanDetail, type LoanPayment, type LoanTopup } from './types'

// One loan, one balance: lending more on a loan that is still open, and the
// paper book page it is written on (docs/LOAN-TOP-UP-REQUIREMENTS.md)

vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof Router>()),
  Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
  useNavigate: () => () => {}
}))

const rs = (n: number) => Math.round(n * 100)
const pay = (over: Partial<LoanPayment>): LoanPayment => ({ id: 1, loan_id: 7, date: '2026-10-01', amount: rs(1000), principal_paid: 0, interest_paid: rs(1000), fines_paid: 0, bill_no: null, in_opening: 0, wallet_id: 1, income_ledger_id: 1, ...over }) as LoanPayment
const topup = (over: Partial<LoanTopup>): LoanTopup => ({ id: 5, date: '2026-11-10', amount: rs(30000), arrears_interest: rs(1400), arrears_fines: rs(100), cash_paid: rs(28500), wallet_id: 1, wallet_name: 'CASH', settlement_payment_id: 60, reference: 'V-9', notes: null, created_by_name: 'Office', created_at: '2026-11-10 10:00:00', ...over })

const LOAN: Loan = {
  id: 7, member_id: 3, principal_amount: rs(130000), principal_owed: rs(100000), interest_owed: 0, fines_owed: 0,
  purpose: 'House', date_issued: '2026-02-01', status: 'Active', is_migrated: 0, last_accrual_date: '2026-11-01', disbursement_wallet_id: 1,
  created_at: '2026-02-01', member_name: 'Test Borrower', member_society_id: '01', ledger_page: '12', topup_count: 1
}
const DETAIL = {
  ...LOAN,
  first_amount: rs(100000),
  guarantors: [
    { id: 11, full_name: 'Guarantor One', nic: null, phone: null },
    { id: 12, full_name: 'Guarantor Two', nic: null, phone: null }
  ],
  payments: [pay({ id: 60, date: '2026-11-10', amount: rs(1500), interest_paid: rs(1400), fines_paid: rs(100), settles_topup_id: 5 }), pay({ id: 41, date: '2026-10-01', bill_no: '5601' })],
  topups: [topup({})],
  ledger_pages: [{ id: 2, page_from: '7', page_to: '12', changed_by_name: 'Office', changed_at: '2026-11-10 10:00:00' }],
  adjustments: []
} as LoanDetail

const saved: Record<string, unknown>[] = []
const pages: unknown[] = []
const undone: string[] = []
mockApi(
  http.get(api('/wallets'), () => HttpResponse.json([{ id: 1, name: 'CASH', wallet_type: 'Cash', balance: rs(500000), is_active: 1 }])),
  http.get(api('/settings'), () => HttpResponse.json({ society_name: 'Test' })),
  http.get(api('/members/slim'), () => HttpResponse.json([])),
  http.get(api('/loans/7'), () => HttpResponse.json(DETAIL)),
  http.get(api('/loans/7/topup-preview'), ({ request }) => {
    const u = new URL(request.url)
    const amount = Number(u.searchParams.get('amount'))
    const below = amount > 0 && amount <= rs(1500)
    return HttpResponse.json({
      date: u.searchParams.get('date'),
      amount,
      before: { principal_owed: rs(70000), interest_owed: rs(1400), fines_owed: rs(100) },
      arrears: rs(1500),
      cash_to_member: amount - rs(1500),
      new_principal: rs(70000) + amount,
      next_charge: { date: '2027-01-01', amount: rs(2000) },
      headroom: rs(30000),
      later_payments: 0,
      error: below ? 'The top-up must be more than what is owed today' : null,
      error_code: below ? 'TOPUP_BELOW_ARREARS' : null
    })
  }),
  http.post(api('/loans/7/topups'), async ({ request }) => {
    saved.push((await request.json()) as Record<string, unknown>)
    return HttpResponse.json({ success: true, id: 5, cash_paid: rs(28500), status: 'Active' })
  }),
  http.delete(api('/loans/7/topups/:id'), ({ params }) => {
    undone.push(String(params.id))
    return HttpResponse.json({ success: true, status: 'Active' })
  }),
  http.put(api('/loans/7/ledger-page'), async ({ request }) => {
    pages.push(await request.json())
    return HttpResponse.json({ success: true, ledger_page: '45' })
  })
)

describe('topping up a loan', () => {
  it('shows what is settled, the cash to hand over and the new balance, then saves once', async () => {
    const onDone = vi.fn()
    renderWithApp(<TopUpLoanDialog loan={LOAN} onOpenChange={() => {}} onDone={onDone} />)
    await userEvent.type(screen.getByLabelText(/top-up amount/i), '30000')
    const summary = await screen.findByTestId('topup-summary')
    expect(summary).toHaveTextContent('Rs. 1,500.00')
    expect(summary).toHaveTextContent(/cash to give the member.*Rs. 28,500.00/i)
    expect(summary).toHaveTextContent('Rs. 100,000.00')
    await userEvent.selectOptions(await screen.findByLabelText(/pay out from wallet/i), '1')
    await userEvent.click(await screen.findByRole('button', { name: /top up and pay out Rs. 28,500.00/i }))
    await waitFor(() => expect(onDone).toHaveBeenCalled())
    expect(saved).toHaveLength(1)
    expect(saved[0]).toMatchObject({ amount: rs(30000), wallet_id: 1 })
    expect(saved[0].client_ref).toBeTruthy()
    // Guarantors untouched: the server keeps the loan's own
    expect(saved[0]).not.toHaveProperty('guarantor_ids')
  })

  it('cannot be confirmed when it does not cover what is owed', async () => {
    renderWithApp(<TopUpLoanDialog loan={LOAN} initialCents={rs(1000)} onOpenChange={() => {}} />)
    expect(await screen.findByText(/must be more than what is owed/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^top up loan$/i })).toBeDisabled()
  })
})

describe('loan page with top-ups', () => {
  it('shows one loan with its total, the top-up in the history, and undoes it', async () => {
    renderWithApp(<TooltipProvider><LoanPage loanId={7} /></TooltipProvider>)
    const row = await screen.findByTestId('topup-row')
    expect(row).toHaveTextContent('+ Rs. 30,000.00')
    expect(row).toHaveTextContent(/Rs. 28,500.00 paid to the member/i)
    expect(screen.getByText(/first loan Rs. 100,000.00 \+ 1 top-up/i)).toBeInTheDocument()
    // The settlement belongs to the top-up: marked, and not undone on its own
    const settled = screen.getByText(/settled from top-up/i).closest('tr')!
    expect(within(settled).queryByRole('button', { name: /undo/i })).toBeNull()
    await userEvent.click(within(row).getByRole('button', { name: /undo top-up/i }))
    await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: /undo top-up/i }))
    await waitFor(() => expect(undone).toEqual(['5']))
  })

  it('opens the top-up window with the amount a member asked for', async () => {
    renderWithApp(<TooltipProvider><LoanPage loanId={7} topup={rs(25000)} /></TooltipProvider>)
    expect(await screen.findByLabelText(/top-up amount/i)).toHaveValue('25,000.00')
  })
})

describe('a member who already has a loan', () => {
  it('is offered a top-up instead of a second loan', async () => {
    const onTopUp = vi.fn()
    renderWithApp(<ExistingLoansPanel loans={[LOAN]} memberId={3} maxLoanLimit={rs(150000)} onTopUp={onTopUp} topUpOnly isAdmin={false} />)
    expect(screen.getByText(/new money is added to that loan/i)).not.toHaveTextContent(/administrator/i)
    await userEvent.click(screen.getByRole('button', { name: /top up this loan/i }))
    expect(onTopUp).toHaveBeenCalledWith(LOAN)
  })
})

describe('ledger page', () => {
  it('moves the loan to a new page and lists the old ones', async () => {
    renderWithApp(<LedgerPageDialog loan={LOAN} onOpenChange={() => {}} />)
    expect(await screen.findByTestId('ledger-history')).toHaveTextContent('7 → 12')
    await userEvent.type(screen.getByLabelText(/new page number/i), '45')
    await userEvent.click(screen.getByRole('button', { name: /save/i }))
    await waitFor(() => expect(pages).toEqual([{ ledger_page: '45' }]))
  })
})

describe('loan history order and paper', () => {
  it('puts each top-up just above its own settlement', () => {
    const kinds = loanHistory(DETAIL.payments, DETAIL.topups).map((r) => (r.kind === 'topup' ? `t${r.topup.id}` : `p${r.payment.id}`))
    expect(kinds).toEqual(['t5', 'p60', 'p41'])
    expect(loanHistory([], [topup({ settlement_payment_id: null })])).toHaveLength(1)
  })

  it('prints the top-up voucher and lists the top-up on the statement', () => {
    expect(loanTopupVoucherHtml(DETAIL, topup({}), 'Test')).toContain('28,500.00')
    expect(loanStatementHtml(DETAIL, 'Test')).toContain('30,000.00')
  })
})
