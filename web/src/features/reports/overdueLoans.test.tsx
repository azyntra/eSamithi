import { expect, it, vi } from 'vitest'
import type * as Router from '@tanstack/react-router'
import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { api, http, HttpResponse, mockApi } from '@/test/msw'
import { renderWithApp } from '@/test/render'
import { ReportsPage } from './ReportsPage'

vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof Router>()),
  Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
  useNavigate: () => () => {}
}))
const loan = { id: 1, principal_owed: 10000000, interest_owed: 200000, fines_owed: 10000, date_issued: '2024-01-27', member_name: 'Test Borrower', society_id: '79', phone: null, ledger_page: '1452' }
mockApi(
  http.get(api('/settings'), () => HttpResponse.json({ society_name: 'Test Society' })),
  http.get(api('/reports/arrears'), () => HttpResponse.json({ overdueLoans: [loan, { ...loan, id: 2, member_name: 'No Page', ledger_page: null }], fdsMaturing: [], membersWithoutFee: [] }))
)

it('shows and prints the ledger page of overdue loans', async () => {
  renderWithApp(<ReportsPage tab="arrears" arrearsTab="overdue" usageFilter="all" year={2026} month={12} onChange={() => {}} />)
  const row = (await screen.findByText('Test Borrower')).closest('tr')!
  expect(within(row).getAllByRole('cell')[1]).toHaveTextContent('1452')
  expect(within(screen.getByText('No Page').closest('tr')!).getAllByRole('cell')[1]).toHaveTextContent('—')
  await userEvent.click(screen.getByRole('button', { name: /print report/i }))
  const doc = (await screen.findByTitle(/arrears/i)).getAttribute('srcdoc')!
  expect(doc).toContain('Ledger page')
  expect(doc).toContain('>1452</td>')
  expect(doc).toContain('landscape')
})
