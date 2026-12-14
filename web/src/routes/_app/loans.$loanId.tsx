import { createFileRoute } from '@tanstack/react-router'
import { LoanPage } from '@/features/loans/LoanPage'
import { int } from '@/lib/router/search'

export const Route = createFileRoute('/_app/loans/$loanId')({
  params: {
    parse: (raw) => ({ loanId: Number(raw.loanId) }),
    stringify: (p) => ({ loanId: String(p.loanId) })
  },
  // ?topup=<cents> opens the top-up window with that amount filled in
  validateSearch: (search: Record<string, unknown>): { topup?: number } => ({ topup: int(search.topup, 0) }),
  component: LoanRoute
})

function LoanRoute() {
  const { loanId } = Route.useParams()
  const { topup } = Route.useSearch()
  return <LoanPage loanId={Number(loanId)} topup={topup} />
}
