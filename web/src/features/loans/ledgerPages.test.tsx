import { beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { api, http, HttpResponse, mockApi } from '@/test/msw'
import { renderWithApp } from '@/test/render'
import { LedgerPagesDialog } from './components/LedgerPagesDialog'
import { pageFromPurpose, pagesToSave, repeatedPages } from './ledgerPages'
import type { Loan } from './types'

const loan = (o: Partial<Loan>): Loan => ({
  id: 1, member_id: 1, principal_amount: 10000000, principal_owed: 10000000, interest_owed: 0, fines_owed: 0, purpose: null, date_issued: '2026-01-10', status: 'Active',
  is_migrated: 1, last_accrual_date: null, disbursement_wallet_id: null, created_at: '2026-01-10', member_name: 'Test One', member_society_id: '1', ledger_page: null, ...o
})
const LOANS = [
  loan({ id: 10, member_society_id: '10', member_name: 'Ten', purpose: 'Farming' }),
  loan({ id: 2, member_society_id: '2', member_name: 'Two', purpose: ' 1450 ' }),
  loan({ id: 3, member_society_id: '3', member_name: 'Three', purpose: '1463', ledger_page: '1604' })
]
const sent: [string, unknown][] = []
let failId = ''
mockApi(
  http.put(api('/loans/:id/ledger-page'), async ({ params, request }) => {
    if (params.id === failId) return HttpResponse.json({ error: 'Down' }, { status: 500 })
    sent.push([String(params.id), await request.json()])
    return HttpResponse.json({ success: true })
  })
)

describe('ledger pages for many loans', () => {
  beforeEach(() => { sent.length = 0; failId = '' })

  it('offers a purpose that is only a number, never over a saved page', () => {
    expect(LOANS.map(pageFromPurpose)).toEqual(['', '1450', ''])
    expect(pageFromPurpose(loan({ purpose: '2 cows' }))).toBe('')
    expect(pagesToSave(LOANS, {})).toEqual([{ id: 2, page: '1450' }])
    expect(pagesToSave(LOANS, { 2: ' ', 3: '' })).toEqual([])
    expect([...repeatedPages(LOANS, { 10: '1604 ' })]).toEqual(['1604'])
  })

  it('lists loans without a page in membership order and saves the numbers', async () => {
    const onOpenChange = vi.fn()
    renderWithApp(<LedgerPagesDialog open onOpenChange={onOpenChange} loans={LOANS} />)
    const boxes = () => screen.getAllByRole('textbox', { name: /^ledger page:/i })
    expect(boxes().map((b) => (b as HTMLInputElement).value)).toEqual(['1450', ''])
    await userEvent.type(boxes()[0], '{Enter}')
    expect(boxes()[1]).toHaveFocus()
    expect(sent).toHaveLength(0)
    await userEvent.type(boxes()[1], '1604')
    expect(screen.getByText(/more than one loan/i)).toBeInTheDocument()
    await userEvent.clear(boxes()[1])
    await userEvent.type(boxes()[1], '1610')
    await userEvent.click(screen.getByRole('button', { name: 'Save (2)' }))
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
    expect(sent.sort()).toEqual([['10', { ledger_page: '1610' }], ['2', { ledger_page: '1450' }]])
  })

  it('says how many were saved when one fails, and stays open', async () => {
    failId = '2'
    const onOpenChange = vi.fn()
    renderWithApp(<LedgerPagesDialog open onOpenChange={onOpenChange} loans={LOANS} />)
    await userEvent.click(screen.getByRole('button', { name: 'Save (1)' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Saved 0 of 1')
    expect(onOpenChange).not.toHaveBeenCalled()
  })
})
